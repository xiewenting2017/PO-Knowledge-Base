/**
 * 知识库内容移动 / 复制（事务）
 * ------------------------------------------------------------
 *  - 同空间移动：仅改 parent/topic/category 归属，不复制文件
 *  - 跨空间移动：校验目标空间/目录/专题/分类归属，同一事务内更新 workspace_id + platform
 *  - 复制到我的空间：生成新 id 与独立存储文件，source_workspace_id / share_mode='copy'
 *  - 不改动 search_text / 正文内容 / P0 语义，不影响既有 AI 检索
 */
import crypto from 'crypto'
import path from 'path'
import { pool } from './pg-db.js'
import { storageCopy, normalizeStoragePath } from './storage-adapter.js'

function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

function newId() {
  return crypto.randomBytes(16).toString('hex')
}

function rand() {
  return Math.random().toString(36).slice(2, 10)
}

function isTrue(v) {
  return v === true || v === 't' || v === 'true'
}

/** 通用插入：过滤 undefined，列名均来自数据库可信行 */
async function insertRow(client, table, row) {
  const keys = Object.keys(row).filter((k) => row[k] !== undefined)
  const cols = keys.map((k) => `"${k}"`).join(', ')
  const holders = keys.map((_, i) => `$${i + 1}`).join(', ')
  const res = await client.query(`INSERT INTO "${table}" (${cols}) VALUES (${holders}) RETURNING *`, keys.map((k) => row[k]))
  return res.rows[0]
}

/** 复制行：去掉主键与时间戳，允许覆盖字段 */
function copyRowFields(source, overrides = {}) {
  const out = { ...source, ...overrides }
  delete out.id
  if ('created_at' in out) delete out.created_at
  if ('updated_at' in out) delete out.updated_at
  return out
}

async function withTransaction(fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
  }
}

async function assertOwnedWorkspace(client, workspaceId, userId) {
  const id = String(workspaceId || '').trim()
  if (!id) throw httpError(400, '缺少目标工作空间')
  const res = await client.query(
    'SELECT * FROM kb_workspaces WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
    [id, userId],
  )
  const ws = res.rows[0]
  if (!ws) throw httpError(403, '目标工作空间不存在或无权访问')
  return ws
}

async function assertOwnedNode(client, nodeId, ws, userId) {
  const id = String(nodeId || '').trim()
  if (!id) throw httpError(400, '缺少目标目录')
  const res = await client.query(
    `SELECT * FROM kb_tree_nodes
     WHERE id = $1 AND (user_id = $2 OR owner_id = $2)
       AND (workspace_id = $3 OR (workspace_id IS NULL AND platform = $4))
       AND COALESCE(is_deleted, false) = false`,
    [id, userId, ws.id, ws.platform],
  )
  const node = res.rows[0]
  if (!node) throw httpError(403, '目标目录不存在、已删除或不属于目标工作空间')
  return node
}

async function assertOwnedTopic(client, topicId, ws, userId) {
  const id = String(topicId || '').trim()
  if (!id) throw httpError(400, '缺少目标专题')
  const res = await client.query(
    `SELECT * FROM kb_topics
     WHERE id = $1 AND (user_id = $2 OR owner_id = $2)
       AND (workspace_id = $3 OR (workspace_id IS NULL AND platform = $4))
       AND COALESCE(is_deleted, false) = false`,
    [id, userId, ws.id, ws.platform],
  )
  const topic = res.rows[0]
  if (!topic) throw httpError(403, '目标专题不存在、已删除或不属于目标工作空间')
  return topic
}

async function assertOwnedArticle(client, articleId, userId) {
  const id = String(articleId || '').trim()
  if (!id) throw httpError(400, '缺少文章 ID')
  const res = await client.query(
    'SELECT * FROM kb_articles WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
    [id, userId],
  )
  const row = res.rows[0]
  if (!row || isTrue(row.is_deleted)) throw httpError(404, '文章不存在或无权访问')
  return row
}

async function resolveTargetCategory(client, ws, userId, targetCategoryId, fallbackName) {
  if (targetCategoryId) {
    const res = await client.query(
      'SELECT * FROM kb_categories WHERE id = $1 AND workspace_id = $2 AND (user_id = $3 OR user_id IS NULL)',
      [String(targetCategoryId), ws.id, userId],
    )
    const cat = res.rows[0]
    if (!cat) throw httpError(403, '目标分类不存在或不属于目标工作空间')
    return cat
  }
  const name = String(fallbackName || '其他分类') || '其他分类'
  const res = await client.query('SELECT * FROM kb_categories WHERE workspace_id = $1 AND name = $2 LIMIT 1', [ws.id, name])
  if (res.rows[0]) return res.rows[0]
  return { id: null, name: '其他分类' }
}

async function recalcTopicCount(client, topicId) {
  if (!topicId) return
  await client.query(
    `UPDATE kb_topics SET article_count = (
       SELECT COUNT(*) FROM kb_articles WHERE topic_id = $1 AND COALESCE(is_deleted, false) = false
     ) WHERE id = $1`,
    [topicId],
  )
}

async function copyAttachmentRow(client, att, targetArticle, sourceWorkspaceId, userId, copied) {
  const ext = path.extname(att.object_path || att.file_name || '') || ''
  const srcPath = att.object_path || ''
  let objectPath = srcPath
  let fileUrl = att.file_url
  if (srcPath) {
    try {
      const cleanSrc = normalizeStoragePath(srcPath)
      const dest = `attachments/${targetArticle.id}/${Date.now()}-${rand()}${ext}`
      const cp = await storageCopy(cleanSrc, dest)
      if (cp?.ok) {
        objectPath = cp.path
        fileUrl = cp.url
        copied.files += 1
      }
    } catch (e) {
      console.warn('[kb-copy] 附件文件复制失败，保留原路径:', e?.message)
    }
  }
  const row = copyRowFields(att, {
    id: newId(),
    article_id: targetArticle.id,
    object_path: objectPath,
    file_url: fileUrl,
    is_deleted: false,
    deleted_at: null,
    user_id: userId,
    workspace_id: targetArticle.workspace_id,
    owner_id: userId,
    source_workspace_id: sourceWorkspaceId || null,
    share_mode: 'copy',
  })
  const saved = await insertRow(client, 'article_attachments', row)
  copied.attachments += 1
  return saved
}

/** 复制单篇文章（含其正文附件）到目标专题 */
async function copyArticleInto(client, sourceArticle, targetWs, targetTopic, userId, copied) {
  const sourceWorkspaceId = sourceArticle.workspace_id || null
  const articleRow = copyRowFields(sourceArticle, {
    id: newId(),
    topic_id: targetTopic.id,
    user_id: userId,
    workspace_id: targetWs.id,
    platform: targetWs.platform,
    owner_id: userId,
    source_workspace_id: sourceWorkspaceId,
    share_mode: 'copy',
    ai_conversation_id: null,
  })
  const newArticle = await insertRow(client, 'kb_articles', articleRow)
  copied.articles += 1
  const atts = await client.query(
    'SELECT * FROM article_attachments WHERE article_id = $1 AND COALESCE(is_deleted, false) = false',
    [sourceArticle.id],
  )
  for (const att of atts.rows) {
    await copyAttachmentRow(client, att, newArticle, sourceWorkspaceId, userId, copied)
  }
  return newArticle
}

// ============================================================
// 移动
// ============================================================

/** 移动文章：同空间改 topic_id；跨空间同时改 workspace_id/platform，附件跟随 */
export async function moveArticle({ articleId, targetWorkspaceId, targetTopicId, userId }) {
  return withTransaction(async (client) => {
    const article = await assertOwnedArticle(client, articleId, userId)
    const targetWs = await assertOwnedWorkspace(client, targetWorkspaceId, userId)
    const targetTopic = await assertOwnedTopic(client, targetTopicId, targetWs, userId)
    const sourceTopicId = article.topic_id || null
    const sourceWorkspaceId = article.workspace_id || null

    await client.query(
      `UPDATE kb_articles
       SET topic_id = $1, workspace_id = $2, platform = $3, owner_id = $4, updated_at = now()
       WHERE id = $5`,
      [targetTopic.id, targetWs.id, targetWs.platform, userId, article.id],
    )
    const attRes = await client.query(
      'UPDATE article_attachments SET workspace_id = $1, owner_id = $2 WHERE article_id = $3',
      [targetWs.id, userId, article.id],
    )
    if (sourceTopicId && sourceTopicId !== targetTopic.id) await recalcTopicCount(client, sourceTopicId)
    await recalcTopicCount(client, targetTopic.id)

    return {
      ok: true,
      articleId: article.id,
      attachmentsMoved: attRes.rowCount || 0,
      source: { workspaceId: sourceWorkspaceId, topicId: sourceTopicId },
      target: { workspaceId: targetWs.id, topicId: targetTopic.id },
    }
  })
}

/** 移动资源：同空间改 stage_no/category；跨空间同时改 workspace_id/platform，文件不复制 */
export async function moveResource({ resourceId, targetWorkspaceId, targetNodeId, targetCategoryId, userId }) {
  return withTransaction(async (client) => {
    const id = String(resourceId || '').trim()
    if (!id) throw httpError(400, '缺少资源 ID')
    const res = await client.query(
      'SELECT * FROM kb_stage_resources WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
      [id, userId],
    )
    const resource = res.rows[0]
    if (!resource || isTrue(resource.is_deleted)) throw httpError(404, '资源不存在或无权访问')

    const targetWs = await assertOwnedWorkspace(client, targetWorkspaceId, userId)
    const node = await assertOwnedNode(client, targetNodeId, targetWs, userId)
    const cat = await resolveTargetCategory(client, targetWs, userId, targetCategoryId, resource.category)
    const sourceWorkspaceId = resource.workspace_id || null
    const sourceNodeId = resource.stage_no || null

    await client.query(
      `UPDATE kb_stage_resources
       SET stage_no = $1, category = $2, category_id = $3, workspace_id = $4, platform = $5, owner_id = $6
       WHERE id = $7`,
      [node.id, cat.name, cat.id, targetWs.id, targetWs.platform, userId, resource.id],
    )

    return {
      ok: true,
      resourceId: resource.id,
      source: { workspaceId: sourceWorkspaceId, nodeId: sourceNodeId },
      target: { workspaceId: targetWs.id, nodeId: node.id, categoryId: cat.id, category: cat.name },
    }
  })
}

/** 移动专题：级联移动其下全部文章与文章附件（含软删除文章，保持数据完整） */
export async function moveTopic({ topicId, targetWorkspaceId, targetNodeId, userId }) {
  return withTransaction(async (client) => {
    const id = String(topicId || '').trim()
    if (!id) throw httpError(400, '缺少专题 ID')
    const res = await client.query(
      'SELECT * FROM kb_topics WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
      [id, userId],
    )
    const topic = res.rows[0]
    if (!topic || topic.is_deleted === true) throw httpError(404, '专题不存在或无权访问')

    const targetWs = await assertOwnedWorkspace(client, targetWorkspaceId, userId)
    const node = await assertOwnedNode(client, targetNodeId, targetWs, userId)
    const sourceWorkspaceId = topic.workspace_id || null
    const sourceNodeId = topic.stage_id || null

    await client.query(
      `UPDATE kb_topics
       SET stage_id = $1, workspace_id = $2, platform = $3, owner_id = $4, updated_at = now()
       WHERE id = $5`,
      [node.id, targetWs.id, targetWs.platform, userId, topic.id],
    )
    const artRes = await client.query(
      'UPDATE kb_articles SET workspace_id = $1, platform = $2, owner_id = $3, updated_at = now() WHERE topic_id = $4',
      [targetWs.id, targetWs.platform, userId, topic.id],
    )
    const attRes = await client.query(
      `UPDATE article_attachments att
       SET workspace_id = $1, owner_id = $2
       FROM kb_articles a
       WHERE att.article_id = a.id AND a.topic_id = $3`,
      [targetWs.id, userId, topic.id],
    )

    return {
      ok: true,
      topicId: topic.id,
      articlesMoved: artRes.rowCount || 0,
      attachmentsMoved: attRes.rowCount || 0,
      source: { workspaceId: sourceWorkspaceId, nodeId: sourceNodeId },
      target: { workspaceId: targetWs.id, nodeId: node.id },
    }
  })
}

/** 移动正文附件：挂载到当前用户另一篇已存在文章下 */
export async function moveAttachment({ attachmentId, targetArticleId, userId }) {
  return withTransaction(async (client) => {
    const id = String(attachmentId || '').trim()
    if (!id) throw httpError(400, '缺少附件 ID')
    const res = await client.query(
      'SELECT * FROM article_attachments WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
      [id, userId],
    )
    const att = res.rows[0]
    if (!att || isTrue(att.is_deleted)) throw httpError(404, '附件不存在或无权访问')
    const targetArticle = await assertOwnedArticle(client, targetArticleId, userId)

    await client.query(
      'UPDATE article_attachments SET article_id = $1, workspace_id = $2, owner_id = $3 WHERE id = $4',
      [targetArticle.id, targetArticle.workspace_id || null, userId, att.id],
    )
    return {
      ok: true,
      attachmentId: att.id,
      source: { articleId: att.article_id, workspaceId: att.workspace_id || null },
      target: { articleId: targetArticle.id, workspaceId: targetArticle.workspace_id || null },
    }
  })
}

// ============================================================
// 复制到我的空间
// ============================================================

export async function copyContent({ type, id, targetWorkspaceId, targetTopicId, targetArticleId, targetNodeId, targetCategoryId, userId }) {
  const kind = String(type || '').trim().toLowerCase()

  if (kind === 'article') {
    return withTransaction(async (client) => {
      const article = await assertOwnedArticle(client, id, userId)
      const targetWs = await assertOwnedWorkspace(client, targetWorkspaceId, userId)
      const targetTopic = await assertOwnedTopic(client, targetTopicId, targetWs, userId)
      const copied = { articles: 0, attachments: 0, files: 0 }
      const newArticle = await copyArticleInto(client, article, targetWs, targetTopic, userId, copied)
      await recalcTopicCount(client, targetTopic.id)
      return { ok: true, type: 'article', article: newArticle, copied }
    })
  }

  if (kind === 'resource') {
    return withTransaction(async (client) => {
      const resId = String(id || '').trim()
      const res = await client.query(
        'SELECT * FROM kb_stage_resources WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
        [resId, userId],
      )
      const resource = res.rows[0]
      if (!resource || isTrue(resource.is_deleted)) throw httpError(404, '资源不存在或无权访问')

      const targetWs = await assertOwnedWorkspace(client, targetWorkspaceId, userId)
      const node = await assertOwnedNode(client, targetNodeId, targetWs, userId)
      const cat = await resolveTargetCategory(client, targetWs, userId, targetCategoryId, resource.category)
      const sourceWorkspaceId = resource.workspace_id || null
      const newResourceId = newId()
      let storagePath = resource.storage_path
      let fileUrl = resource.file_url
      const srcPath = resource.storage_path || ''
      if (srcPath) {
        try {
          const cleanSrc = normalizeStoragePath(srcPath)
          const ext = path.extname(srcPath) || ''
          const dest = `stage-resources/${newResourceId}${ext}`
          const cp = await storageCopy(cleanSrc, dest)
          if (cp?.ok) {
            storagePath = cp.path
            fileUrl = cp.url
          }
        } catch (e) {
          console.warn('[kb-copy] 资源文件复制失败，保留原路径:', e?.message)
        }
      }
      const row = copyRowFields(resource, {
        id: newResourceId,
        stage_no: node.id,
        user_id: userId,
        workspace_id: targetWs.id,
        platform: targetWs.platform,
        owner_id: userId,
        category: cat.name,
        category_id: cat.id,
        storage_path: storagePath,
        file_url: fileUrl,
        is_deleted: false,
        deleted_at: null,
        source_workspace_id: sourceWorkspaceId,
        share_mode: 'copy',
        ai_conversation_id: null,
      })
      const saved = await insertRow(client, 'kb_stage_resources', row)
      return { ok: true, type: 'resource', resource: saved }
    })
  }

  if (kind === 'topic') {
    return withTransaction(async (client) => {
      const topicId = String(id || '').trim()
      const res = await client.query(
        'SELECT * FROM kb_topics WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
        [topicId, userId],
      )
      const topic = res.rows[0]
      if (!topic || topic.is_deleted === true) throw httpError(404, '专题不存在或无权访问')

      const targetWs = await assertOwnedWorkspace(client, targetWorkspaceId, userId)
      const node = await assertOwnedNode(client, targetNodeId, targetWs, userId)
      const sourceWorkspaceId = topic.workspace_id || null
      const newTopicRow = copyRowFields(topic, {
        id: newId(),
        stage_id: node.id,
        user_id: userId,
        workspace_id: targetWs.id,
        platform: targetWs.platform,
        owner_id: userId,
        source_workspace_id: sourceWorkspaceId,
        share_mode: 'copy',
        article_count: 0,
      })
      const newTopic = await insertRow(client, 'kb_topics', newTopicRow)
      const copied = { articles: 0, attachments: 0, files: 0 }
      const arts = await client.query(
        'SELECT * FROM kb_articles WHERE topic_id = $1 AND COALESCE(is_deleted, false) = false',
        [topic.id],
      )
      for (const article of arts.rows) {
        await copyArticleInto(client, article, targetWs, newTopic, userId, copied)
      }
      await recalcTopicCount(client, newTopic.id)
      return { ok: true, type: 'topic', topic: newTopic, copied }
    })
  }

  if (kind === 'attachment') {
    return withTransaction(async (client) => {
      const attId = String(id || '').trim()
      const res = await client.query(
        'SELECT * FROM article_attachments WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
        [attId, userId],
      )
      const att = res.rows[0]
      if (!att || isTrue(att.is_deleted)) throw httpError(404, '附件不存在或无权访问')
      const targetArticle = await assertOwnedArticle(client, targetArticleId || att.article_id, userId)
      const copied = { articles: 0, attachments: 0, files: 0 }
      const saved = await copyAttachmentRow(client, att, targetArticle, att.workspace_id || null, userId, copied)
      return { ok: true, type: 'attachment', attachment: saved, copied }
    })
  }

  throw httpError(400, '不支持的复制类型')
}
