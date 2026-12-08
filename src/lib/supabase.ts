/**
 * Supabase 客户端初始化 + 数据访问封装
 * ------------------------------------------------------------
 *  建表 SQL（在 Supabase 控制台 → SQL Editor 中执行一次）：
 *
 *  -- 正文表
 *  create table articles (
 *    id          uuid primary key default gen_random_uuid(),
 *    title       text not null,
 *    subtitle    text,
 *    content     text,
 *    stage_no    text,
 *    topic_no    text,
 *    image_url   text,
 *    created_at   timestamptz default now(),
 *    updated_at   timestamptz default now()
 *  );
 *
 *  -- 正文附件表
 *  create table article_attachments (
 *    id          uuid primary key default gen_random_uuid(),
 *    article_id  uuid not null references articles(id) on delete cascade,
 *    file_name   text not null,
 *    file_url    text not null,
 *    file_type   text,
 *    object_path text not null,
 *    created_at   timestamptz default now()
 *  );
 *  create index idx_article_attachments_article on article_attachments(article_id);
 *
 *  -- 通用条目表：待补充 / 元信息与规范 / 源料归档 三个新页面共用
 *  -- entry_type 取值：pending / meta / archive
 *  create table kb_entries (
 *    id          uuid primary key default gen_random_uuid(),
 *    entry_type  text not null,
 *    title       text not null,
 *    content     text,
 *    link_url    text,
 *    created_at   timestamptz default now(),
 *    updated_at   timestamptz default now()
 *  );
 *  create index idx_kb_entries_type on kb_entries(entry_type, updated_at desc);
 *
 *  -- 左侧知识目录树节点（支持新增/编辑/删除/拖拽排序）
 *  -- parent_id 为 null 表示顶级节点；is_deleted=true 表示进回收站
 *  create table kb_tree_nodes (
 *    id          uuid primary key default gen_random_uuid(),
 *    parent_id   uuid references kb_tree_nodes(id) on delete cascade,
 *    name        text not null,
 *    node_type   text not null default 'dir',   -- dir / doc / form
 *    sort_order  int not null default 0,
 *    is_system   boolean not null default false,  -- 系统锁定节点（00-10 阶段）
 *    is_deleted  boolean not null default false,  -- 软删除（回收站）
 *    deleted_at  timestamptz,
 *    created_at  timestamptz default now(),
 *    updated_at  timestamptz default now()
 *  );
 *  create index idx_kb_tree_parent on kb_tree_nodes(parent_id, sort_order);
 *  create index idx_kb_tree_alive on kb_tree_nodes(is_deleted, parent_id);
 *
 *  -- 放开 anon 读写（未做登录，先保证能用；如需收窄请在 RLS 中自行配置）
 *  alter table articles enable row level security;
 *  alter table article_attachments enable row level security;
 *  alter table kb_entries enable row level security;
 *  alter table kb_tree_nodes enable row level security;
 *  create policy "anon all" on articles for all using (true) with check (true);
 *  create policy "anon all" on article_attachments for all using (true) with check (true);
 *  create policy "anon all" on kb_entries for all using (true) with check (true);
 *  create policy "anon all" on kb_tree_nodes for all using (true) with check (true);
 *
 *  -- ============================================================
 *  -- Storage 权限 SQL（bucket 名：attachments，anon 读写）
 *  -- 在 SQL Editor 整段执行即可，不用去 Storage UI 里手工点：
 *  -- ============================================================
 *
 *  -- 1) 开启 storage.objects 的 RLS（没开的话 policy 不生效）
 *  alter table storage.objects enable row level security;
 *
 *  -- 2) 已存在同名旧 policy 时先删掉，避免重复执行报错
 *  drop policy if exists "anon read attachments" on storage.objects;
 *  drop policy if exists "anon insert attachments" on storage.objects;
 *  drop policy if exists "anon update attachments" on storage.objects;
 *  drop policy if exists "anon delete attachments" on storage.objects;
 *
 *  -- 3) 读：允许匿名读取 attachments bucket 下的所有文件（Public bucket 也依赖这条 policy）
 *  create policy "anon read attachments" on storage.objects
 *    for select to anon
 *    using (bucket_id = 'attachments');
 *
 *  -- 4) 写：允许匿名上传到 images/、uploads/、attachments/ 三个子目录
 *  --    （前端约定的 object_path 前缀，和 src/App.jsx 里 uploadFile 调用保持一致）
 *  create policy "anon insert attachments" on storage.objects
 *    for insert to anon
 *    with check (
 *      bucket_id = 'attachments'
 *      and (
 *        name like 'images/%'
 *        or name like 'uploads/%'
 *        or name like 'attachments/%'
 *      )
 *    );
 *
 *  -- 5) 更新（覆盖同名文件）
 *  create policy "anon update attachments" on storage.objects
 *    for update to anon
 *    using (bucket_id = 'attachments')
 *    with check (bucket_id = 'attachments');
 *
 *  -- 6) 删除（删除正文/附件时同步清 Storage）
 *  create policy "anon delete attachments" on storage.objects
 *    for delete to anon
 *    using (bucket_id = 'attachments');
 *
 *  Bucket：控制台 → Storage → New bucket，名称填 attachments，勾选 Public。
 * ------------------------------------------------------------
 */
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
// 使用 Supabase 新密钥体系的变量名（sb_publishable_... 开头）
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
export const BUCKET_NAME = import.meta.env.VITE_SUPABASE_BUCKET?.trim() || 'attachments'

// 配置是否完整（未填密钥时导出一个带提示的状态，便于 UI 弹 Toast）
export const isSupabaseConfigured = Boolean(url && publishableKey)

export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey)
  : null

// 统一错误文案：把 Supabase / 网络异常转成友好中文
function friendlyError(err, fallback = '操作失败') {
  if (!isSupabaseConfigured) {
    return '尚未配置 Supabase：请在项目根目录 .env 中填写 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY'
  }
  const msg = err?.message || err?.error_description || ''
  if (/fetch failed|Failed to fetch|NetworkError|Network Error/i.test(msg)) {
    return '网络请求失败，请检查网络连接后重试'
  }
  // 仅当 HTTP 状态码明确是 401/403 且消息里有 "JWT"/"api key"/"invalid (token|api key)" 等明确认证措辞时，才提示密钥问题
  // 避免误把 "primary key"、"foreign key"、"Row Level Security" 等无关报错归类成密钥问题
  if (
    (err?.status === 401 || err?.status === 403) &&
    /\b(JWT|api key|invalid token|invalid api key|invalid character|malformed)\b/i.test(msg)
  ) {
    return 'Supabase 密钥无效或未填写正确，请检查 .env 中的 VITE_SUPABASE_PUBLISHABLE_KEY'
  }
  return `${fallback}：${msg || '未知错误'}`
}

// ============ Storage ============

/** 上传文件到 attachments bucket，返回 { url, path } */
export async function uploadFile(path, file) {
  if (!supabase) throw new Error(friendlyError(null, '上传失败'))
  const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  })
  if (error) throw new Error(friendlyError(error, '上传失败'))
  const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path)
  return { url: data.publicUrl, path }
}

/** 删除 bucket 中的对象。返回 { ok, error }，让调用方能判断 Storage 文件是否真的删掉了 */
export async function removeFile(path) {
  if (!supabase) return { ok: false, error: 'Supabase 未初始化' }
  if (!path) return { ok: false, error: '缺少 storage path' }
  const { error } = await supabase.storage.from(BUCKET_NAME).remove([path])
  if (error) {
    console.warn('[removeFile] failed:', error.message, 'path=', path)
    return { ok: false, error: error.message }
  }
  return { ok: true, error: null }
}

// ============ articles ============

/** 拉取某专题下的正文列表 */
export async function fetchArticles(stageNo, topicNo) {
  if (!supabase) throw new Error(friendlyError(null, '加载失败'))
  let q = supabase
    .from('articles')
    .select('*')
    .order('updated_at', { ascending: false })
  if (stageNo !== undefined) q = q.eq('stage_no', stageNo)
  if (topicNo !== undefined) q = q.eq('topic_no', topicNo)
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error, '加载正文失败'))
  return data || []
}

/** 新增正文 */
export async function insertArticle(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const { data, error } = await supabase
    .from('articles')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增正文失败'))
  return data
}

/** 更新正文 */
export async function updateArticle(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const { data, error } = await supabase
    .from('articles')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新正文失败'))
  return data
}

/** 删除正文（连带删除其 Storage 附件） */
export async function deleteArticle(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  // 先取附件路径
  try {
    const { data: atts } = await supabase
      .from('article_attachments')
      .select('object_path')
      .eq('article_id', id)
    if (atts?.length) {
      await supabase.storage.from(BUCKET_NAME).remove(atts.map((a) => a.object_path))
    }
  } catch { /* 忽略 */ }
  const { error } = await supabase.from('articles').delete().eq('id', id)
  if (error) throw new Error(friendlyError(error, '删除正文失败'))
}

// ============ article_attachments ============

/** 拉取某正文的附件列表 */
export async function fetchAttachments(articleId) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('article_attachments')
    .select('*')
    .eq('article_id', articleId)
    .order('created_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 写入一条附件记录 */
export async function insertAttachment(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存附件失败'))
  const { data, error } = await supabase
    .from('article_attachments')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '保存附件失败'))
  return data
}

/** 删除附件（含 Storage 文件） */
export async function deleteAttachment(id, objectPath) {
  if (!supabase) return
  if (objectPath) await removeFile(objectPath)
  await supabase.from('article_attachments').delete().eq('id', id)
}

// ============ kb_entries（待补充 / 元信息 / 源料归档） ============

/** 拉取某一类条目（entryType: 'pending' | 'meta' | 'archive'） */
export async function fetchKbEntries(entryType) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_entries')
    .select('*')
    .eq('entry_type', entryType)
    .order('updated_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 新增一条条目 */
export async function insertKbEntry(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const { data, error } = await supabase
    .from('kb_entries')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增失败'))
  return data
}

/** 更新一条条目 */
export async function updateKbEntry(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const { data, error } = await supabase
    .from('kb_entries')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新失败'))
  return data
}

/** 删除一条条目 */
export async function deleteKbEntry(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const { error } = await supabase.from('kb_entries').delete().eq('id', id)
  if (error) throw new Error(friendlyError(error, '删除失败'))
}

// ============ kb_tree_nodes（左侧知识目录树） ============

/** 拉取所有未删除的树节点 */
export async function fetchTreeNodes() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .select('*')
    .eq('is_deleted', false)
    .order('sort_order', { ascending: true })
  if (error) return []
  return data || []
}

/** 拉取回收站中的节点 */
export async function fetchDeletedNodes() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .select('*')
    .eq('is_deleted', true)
    .order('deleted_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 新增节点 */
export async function insertTreeNode(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增节点失败'))
  return data
}

/** 更新节点（重命名 / 改父 / 改顺序） */
export async function updateTreeNode(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新节点失败'))
  return data
}

/** 软删除（进回收站）：把节点及其所有后代 is_deleted 置 true */
export async function softDeleteTreeNode(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  // 先递归找出所有后代节点 id
  const allNodes = await fetchTreeNodes()
  const toDelete = new Set([id])
  let changed = true
  while (changed) {
    changed = false
    for (const n of allNodes) {
      if (n.parent_id && toDelete.has(n.parent_id) && !toDelete.has(n.id)) {
        toDelete.add(n.id)
        changed = true
      }
    }
  }
  const { error } = await supabase
    .from('kb_tree_nodes')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .in('id', [...toDelete])
  if (error) throw new Error(friendlyError(error, '删除节点失败'))
}

/** 回收站恢复 */
export async function restoreTreeNode(id) {
  if (!supabase) throw new Error(friendlyError(null, '恢复失败'))
  const { error } = await supabase
    .from('kb_tree_nodes')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', id)
  if (error) throw new Error(friendlyError(error, '恢复节点失败'))
}

/** 彻底删除（回收站里用）
 * 强校验：只有当 is_deleted=true 时才执行 DELETE，防止误删正常节点。
 */
export async function purgeTreeNode(id) {
  if (!supabase) return
  // 强校验：先查这条记录是否真的处于已删除状态
  const { data: record, error: fetchErr } = await supabase
    .from('kb_tree_nodes')
    .select('id, is_deleted')
    .eq('id', id)
    .single()
  if (fetchErr || !record) {
    console.warn('[kb_tree_nodes purge] 记录不存在或查询失败，已跳过：', fetchErr?.message)
    return
  }
  if (record.is_deleted !== true) {
    console.warn('[kb_tree_nodes purge] 记录未处于已删除状态（is_deleted != true），已阻止彻底删除')
    return
  }
  // 校验通过：附加 is_deleted=true 条件做双重保险
  const { error } = await supabase
    .from('kb_tree_nodes')
    .delete()
    .eq('id', id)
    .eq('is_deleted', true)
  if (error) console.warn('[kb_tree_nodes purge]', error.message)
}

// ============ kb_articles（富文本文章） ============

/** 按文章 id 拉取单条文章 */
export async function fetchArticleById(id) {
  if (!supabase) throw new Error(friendlyError(null, '加载失败'))
  const { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw new Error(friendlyError(error, '加载文章失败'))
  return data
}

/** 按专题 id 拉取文章列表 */
export async function fetchArticlesByTopic(topicId) {
  if (!supabase) return []
  let q = supabase
    .from('kb_articles')
    .select('id, title, summary, tags, word_count, updated_at')
    .order('updated_at', { ascending: false })
  if (topicId) q = q.eq('topic_id', topicId)
  const { data, error } = await q
  if (error) return []
  return data || []
}

/**
 * 把前端的驼峰字段映射成 kb_articles 表的蛇形列名，
 * 同时直接透传已经是蛇形的字段（兼容旧调用方）。
 */
function mapKbArticlePayload(payload) {
  if (!payload) return {}
  const out = {}
  // 驼峰 → 蛇形
  if (payload.topicId !== undefined)     out.topic_id     = payload.topicId
  if (payload.wordCount !== undefined)   out.word_count   = payload.wordCount
  if (payload.attachmentPath !== undefined) out.attachment_path = payload.attachmentPath
  if (payload.attachmentUrl !== undefined)  out.attachment_url  = payload.attachmentUrl
  if (payload.attachmentName !== undefined) out.attachment_name = payload.attachmentName
  // 蛇形直接透传
  const passthrough = [
    'title', 'summary', 'content', 'tags',
    'topic_id', 'word_count',
    'attachment_path', 'attachment_url', 'attachment_name',
  ]
  for (const k of passthrough) {
    if (payload[k] !== undefined) out[k] = payload[k]
  }
  return out
}

/** 新增文章 */
export async function insertKbArticle(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const row = mapKbArticlePayload(payload)
  let { data, error } = await supabase
    .from('kb_articles')
    .insert({ ...row, updated_at: new Date().toISOString() })
    .select()
    .single()
  // 老表没有 attachment_* 列 → 降级：去掉附件字段再插一次
  if (error && /attachment_(path|url|name)/i.test(error.message || '')) {
    const slim = { ...row }
    delete slim.attachment_path
    delete slim.attachment_url
    delete slim.attachment_name
    ;({ data, error } = await supabase
      .from('kb_articles')
      .insert({ ...slim, updated_at: new Date().toISOString() })
      .select()
      .single())
  }
  if (error) throw new Error(friendlyError(error, '新增文章失败'))
  return data
}

/** 更新文章（标题 / 摘要 / 富文本 / 标签 / 字数） */
export async function updateKbArticle(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const row = mapKbArticlePayload(payload)
  let { data, error } = await supabase
    .from('kb_articles')
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  // 老表没有 attachment_* 列 → 降级：去掉附件字段再 update 一次
  if (error && /attachment_(path|url|name)/i.test(error.message || '')) {
    const slim = { ...row }
    delete slim.attachment_path
    delete slim.attachment_url
    delete slim.attachment_name
    ;({ data, error } = await supabase
      .from('kb_articles')
      .update({ ...slim, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single())
  }
  if (error) throw new Error(friendlyError(error, '更新文章失败'))
  return data
}

/** 删除文章 */
export async function deleteKbArticle(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const { error } = await supabase.from('kb_articles').delete().eq('id', id)
  if (error) throw new Error(friendlyError(error, '删除文章失败'))
}

/** 工具：从 HTML 中提取纯文本并计算字数（中文按字符计，英文按词计取折中：字符数） */
export function htmlToPlainText(html) {
  if (!html) return ''
  // 去掉 HTML 标签 + 解码常见实体
  const text = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
  return text.replace(/\s+/g, ' ').trim()
}

/** 估算阅读时间：按 300 字/分钟 */
export function estimateReadTime(wordCount) {
  if (!wordCount || wordCount <= 0) return '1 分钟阅读'
  const minutes = Math.max(1, Math.round(wordCount / 300))
  return `${minutes} 分钟阅读`
}

// ============================================================
// 配套资源（kb_stage_resources）
// ============================================================

/** 按节点 ID 查询配套资源列表（只取未删除的）
 * 容错：如果 is_deleted 列尚未在数据库中创建，降级为不带该条件查询
 */
export async function fetchStageResources(nodeId) {
  if (!supabase || !nodeId) return []
  // 优先用带 is_deleted 过滤的查询
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .select('*')
    .eq('stage_no', nodeId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
  // 如果 is_deleted 列不存在（PGRST204），降级为不带该条件
  if (error && /column .*is_deleted.* does not exist|PGRST204/i.test(error.message)) {
    console.warn('[fetchStageResources] is_deleted 列不存在，降级查询（请运行迁移 SQL）')
    const fallback = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('stage_no', nodeId)
      .order('created_at', { ascending: false })
    data = fallback.data
    error = fallback.error
  }
  if (error) return []
  return data ?? []
}

/** 查询所有节点上传的配套资源（用于在手边表单页全局展示，只取未删除的）
 * 容错：如果 is_deleted 列尚未在数据库中创建，降级为不带该条件查询
 */
export async function fetchAllStageResources() {
  if (!supabase) return []
  // 优先用带 is_deleted 过滤的查询
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .select('*')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
  // 如果 is_deleted 列不存在（PGRST204），降级为不带该条件
  if (error && /column .*is_deleted.* does not exist|PGRST204/i.test(error.message)) {
    console.warn('[fetchAllStageResources] is_deleted 列不存在，降级查询（请运行迁移 SQL）')
    const fallback = await supabase
      .from('kb_stage_resources')
      .select('*')
      .order('created_at', { ascending: false })
    data = fallback.data
    error = fallback.error
  }
  if (error) return []
  return data ?? []
}

/** 查询所有已删除的配套资源（用于回收站展示）
 * 容错：如果 deleted_at 列不存在，按 created_at 排序
 */
export async function fetchDeletedStageResources() {
  if (!supabase) return []
  // 优先按 deleted_at 排序
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .select('*')
    .eq('is_deleted', true)
    .order('deleted_at', { ascending: false })
  // 如果 deleted_at 列不存在，降级为按 created_at 排序
  if (error && /column .*deleted_at.* does not exist|Could not find the 'deleted_at'/i.test(error.message)) {
    console.warn('[fetchDeletedStageResources] deleted_at 列不存在，降级为按 created_at 排序')
    const fallback = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('is_deleted', true)
      .order('created_at', { ascending: false })
    data = fallback.data
    error = fallback.error
  }
  if (error) {
    console.warn('[fetchDeletedStageResources] 查询失败：', error.message)
    return []
  }
  return data ?? []
}

/** 新增配套资源
 * 容错：如果新列（file_url / storage_path / category / is_deleted）尚未在数据库中创建，
 * 降级为只插入核心字段（stage_no / name / file_name / file_type / size），避免上传失败。
 */
export async function insertStageResource(payload) {
  if (!supabase) throw new Error(friendlyError(null, '上传失败'))
  // 优先完整插入
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .insert({
      stage_no: payload.nodeId,
      name: payload.name,
      file_name: payload.fileName,
      file_type: payload.fileType,
      size: payload.size,
      file_url: payload.fileUrl || null,
      storage_path: payload.storagePath || null,
      category: payload.category || '其他分类',
    })
    .select()
    .single()
  // 如果是因为列不存在（PGRST204），降级为只插入核心字段
  if (error && /column .*(file_url|storage_path|category).* does not exist|PGRST204/i.test(error.message)) {
    console.warn('[insertStageResource] 新列不存在，降级为核心字段插入（请运行迁移 SQL）')
    const fallback = await supabase
      .from('kb_stage_resources')
      .insert({
        stage_no: payload.nodeId,
        name: payload.name,
        file_name: payload.fileName,
        file_type: payload.fileType,
        size: payload.size,
      })
      .select()
      .single()
    data = fallback.data
    error = fallback.error
  }
  if (error) throw new Error(friendlyError(error, '上传资源失败'))
  return data
}

/** 软删除配套资源（只改 DB 标记，不删 Storage 文件）
 * 容错：如果 deleted_at 列不存在，只更新 is_deleted（不设置 deleted_at）
 */
export async function softDeleteStageResource(id) {
  if (!supabase || !id) return { ok: false, error: 'Supabase 未初始化' }

  // 优先完整软删除（is_deleted + deleted_at）
  let { error } = await supabase
    .from('kb_stage_resources')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', id)

  // 如果 deleted_at 列不存在，降级为只更新 is_deleted
  if (error && /column .*deleted_at.* does not exist|Could not find the 'deleted_at'/i.test(error.message)) {
    console.warn('[softDeleteStageResource] deleted_at 列不存在，降级为只更新 is_deleted')
    const fallback = await supabase
      .from('kb_stage_resources')
      .update({ is_deleted: true })
      .eq('id', id)
    if (fallback.error) {
      console.warn('[softDeleteStageResource fallback is_deleted only]', fallback.error.message)
      return { ok: false, error: fallback.error.message }
    }
    return { ok: true, mode: 'soft' }
  }

  // 如果是 is_deleted 列不存在 → 明确报错，绝不默默物理删除
  if (error && /column .*is_deleted.* does not exist|Could not find the 'is_deleted'/i.test(error.message)) {
    console.error('[softDeleteStageResource] is_deleted 列不存在，请先执行数据库迁移 SQL')
    return {
      ok: false,
      error: '数据库缺少 is_deleted 列，无法软删除。请先在 Supabase SQL Editor 执行迁移 SQL',
    }
  }

  if (error) {
    console.warn('[kb_stage_resources softDelete]', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true, mode: 'soft' }
}

/** 恢复配套资源（从回收站恢复）
 * 容错：如果 deleted_at 列不存在，只更新 is_deleted=false
 */
export async function restoreStageResource(id) {
  if (!supabase || !id) return { ok: false, error: 'Supabase 未初始化' }
  // 优先完整恢复
  let { error } = await supabase
    .from('kb_stage_resources')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', id)
  // 如果 deleted_at 列不存在，降级为只更新 is_deleted
  if (error && /column .*deleted_at.* does not exist|Could not find the 'deleted_at'/i.test(error.message)) {
    const fallback = await supabase
      .from('kb_stage_resources')
      .update({ is_deleted: false })
      .eq('id', id)
    if (fallback.error) {
      console.warn('[restoreStageResource fallback]', fallback.error.message)
      return { ok: false, error: fallback.error.message }
    }
    return { ok: true }
  }
  if (error) {
    console.warn('[kb_stage_resources restore]', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/** 彻底删除配套资源（同时删 Storage 物理文件 + DB 记录）
 * 强校验：只有当 is_deleted=true 时才执行，防止误删正常文件。
 * 容错：如果 is_deleted 列不存在，降级为直接按 id 删除（不做状态校验）。
 */
export async function purgeStageResource(id, storagePath) {
  if (!supabase || !id) return
  // 强校验：先查这条记录是否真的处于已删除状态
  const { data: record, error: fetchErr } = await supabase
    .from('kb_stage_resources')
    .select('id, is_deleted')
    .eq('id', id)
    .single()

  // 如果是因为 is_deleted 列不存在（PGRST204），降级为直接删除
  let skipCheck = false
  if (fetchErr && /column .*is_deleted.* does not exist|PGRST204/i.test(fetchErr.message)) {
    console.warn('[purgeStageResource] is_deleted 列不存在，跳过状态校验直接删除（请运行迁移 SQL）')
    skipCheck = true
  } else if (fetchErr || !record) {
    console.warn('[kb_stage_resources purge] 记录不存在或查询失败，已跳过：', fetchErr?.message)
    return
  } else if (record.is_deleted !== true) {
    console.warn('[kb_stage_resources purge] 记录未处于已删除状态（is_deleted != true），已阻止彻底删除')
    return
  }

  // 校验通过：先删 Storage 物理文件
  if (storagePath) {
    await removeFile(storagePath)
  }
  // 再删 DB 记录
  let deleteQuery = supabase.from('kb_stage_resources').delete().eq('id', id)
  // 只有列存在时才附加双重保险条件
  if (!skipCheck) {
    deleteQuery = deleteQuery.eq('is_deleted', true)
  }
  const { error } = await deleteQuery
  if (error) console.warn('[kb_stage_resources purge]', error.message)
}

// ============================================================
// kb_topics（专题表）+ kb_articles（文章表）
// 建表 SQL（在 Supabase SQL Editor 执行一次）：
//
// create table kb_topics (
//   id            uuid primary key default gen_random_uuid(),
//   stage_id      text not null,              -- 阶段编号，如 '00'
//   title         text not null,
//   article_count integer default 0,
//   status        text default '已完成评审',
//   sort_order    integer default 999,
//   created_at    timestamptz default now(),
//   updated_at    timestamptz default now()
// );
// create index idx_kb_topics_stage on kb_topics(stage_id);
//
// create table kb_articles (
//   id          uuid primary key default gen_random_uuid(),
//   topic_id    uuid not null references kb_topics(id) on delete cascade,
//   title       text not null,
//   summary     text,
//   content     text,                       -- HTML 格式
//   tags        text,
//   word_count  integer default 0,
//   updated_at  timestamptz default now(),
//   created_at  timestamptz default now()
// );
// create index idx_kb_articles_topic on kb_articles(topic_id, updated_at desc);
// ============================================================

/** 根据 stageId 查询专题列表（一级页面用） */
export async function fetchTopicsByStage(stageId) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_topics')
    .select('*')
    .eq('stage_id', stageId)
    // 兼容老表：如果没有 is_deleted 列就忽略；有则过滤掉已软删除
    .or('is_deleted.is.null,is_deleted.eq.false')
    .order('sort_order', { ascending: true })
  if (error) {
    // 降级：is_deleted 列可能还不存在，直接不带过滤再查一次
    const retry = await supabase
      .from('kb_topics')
      .select('*')
      .eq('stage_id', stageId)
      .order('sort_order', { ascending: true })
    if (retry.error) console.warn('[kb_topics fetch]', retry.error.message)
    return retry.data || []
  }
  return data || []
}

/** 新增专题 */
export async function insertTopic(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增专题失败'))
  const { data, error } = await supabase
    .from('kb_topics')
    .insert({
      title: payload.title,
      description: payload.description || null,
      stage_id: payload.stageId,
      article_count: payload.articleCount ?? 0,
      status: payload.status || '待补充',
      sort_order: payload.sortOrder ?? 999,
    })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增专题失败'))
  return data
}

/** 更新专题（重命名 / 改描述 / 改状态 / 篇数） */
export async function updateTopic(topicId, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新专题失败'))
  const update = { updated_at: new Date().toISOString() }
  if (payload.title !== undefined) update.title = payload.title
  if (payload.description !== undefined) update.description = payload.description
  if (payload.status !== undefined) update.status = payload.status
  if (payload.articleCount !== undefined) update.article_count = payload.articleCount
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  const { data, error } = await supabase
    .from('kb_topics')
    .update(update)
    .eq('id', topicId)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新专题失败'))
  return data
}

/** 软删除专题（标记 is_deleted=true）；若表无此列则降级为物理删除 */
export async function softDeleteTopic(topicId) {
  if (!supabase) throw new Error(friendlyError(null, '删除专题失败'))
  const { error: updateErr } = await supabase
    .from('kb_topics')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', topicId)
  if (!updateErr) return { ok: true, softDeleted: true }
  // 表没有 is_deleted 列 → 降级物理删除
  const { error: delErr } = await supabase.from('kb_topics').delete().eq('id', topicId)
  if (delErr) throw new Error(friendlyError(delErr, '删除专题失败'))
  return { ok: true, softDeleted: false }
}

/** 根据 topicId 查询文章列表（二级页面用） */
export async function fetchArticlesByTopicId(topicId) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('topic_id', topicId)
    .order('updated_at', { ascending: false })
  if (error) {
    console.warn('[kb_articles fetch]', error.message)
    return []
  }
  return data || []
}

/**
 * 聚合查询：一次性返回某个 stage 节点的统计信息。
 *
 * 返回：{
 *   topicCount,      // 该 stage 下专题总数
 *   articleCount,    // 该 stage 下文章总数（按 topic 反查）
 *   resourceCount,  // 该 stage 下附件总数
 *   tagCounts: { P0: n, P1: n, ... } // 按 tags 字段分组统计（内容分级）
 * }
 */
export async function fetchStageStats(stageId) {
  const fallback = { topicCount: 0, articleCount: 0, resourceCount: 0, tagCounts: {} }
  if (!supabase || !stageId) return fallback

  let topicCount = 0
  let articleCount = 0
  let resourceCount = 0
  const tagCounts = {}

  try {
    // 1) 专题数 + 拿 topicIds
    const { data: topics } = await supabase
      .from('kb_topics')
      .select('id')
      .eq('stage_id', stageId)
      .or('is_deleted.is.null,is_deleted.eq.false')
    const topicIds = (topics || []).map((t) => t.id)
    topicCount = topicIds.length

    // 2) 文章数 + tags 分布（只统计 P0-P3 这四个标准分级）
    if (topicIds.length > 0) {
      const { data: articles } = await supabase
        .from('kb_articles')
        .select('tags')
        .in('topic_id', topicIds)
      articleCount = articles?.length || 0
      const LEVEL_RE = /^P([0-3])$/i // 只认 P0/P1/P2/P3，大小写不敏感
      ;(articles || []).forEach((a) => {
        const tags = a.tags
        let tagList = []
        if (Array.isArray(tags)) {
          tagList = tags
        } else if (typeof tags === 'string' && tags.trim()) {
          tagList = tags.split(/[,，\s]+/)
        }
        tagList.forEach((tag) => {
          if (!tag) return
          const t = tag.trim().toUpperCase()
          if (LEVEL_RE.test(t)) {
            tagCounts[t] = (tagCounts[t] || 0) + 1
          }
        })
      })
    }

    // 3) 附件数
    const { data: resources } = await supabase
      .from('kb_stage_resources')
      .select('id')
      .eq('stage_no', stageId)
      .or('is_deleted.is.null,is_deleted.eq.false')
    resourceCount = resources?.length || 0
  } catch (e) {
    console.warn('[fetchStageStats]', e.message)
  }

  return { topicCount, articleCount, resourceCount, tagCounts }
}

/**
 * 聚合查询：一次性返回所有自定义 tree node 的文章数 & 附件数。
 * 避免左侧每个节点发 2 次请求（共 N 节点 → 2N 次）。
 *
 * 数据模型：
 *   kb_tree_nodes.id (uuid)
 *     ├─ kb_topics.stage_id = nodeId  → 该节点下有哪些专题
 *     │    └─ kb_articles.topic_id = topic.id → 每篇文章归属专题
 *     └─ kb_stage_resources.stage_no = nodeId → 附件直接挂在节点上
 *
 * 返回：{ [nodeId]: { articleCount, resourceCount } }
 */
export async function fetchNodeBadges(nodeIds) {
  if (!supabase || !Array.isArray(nodeIds) || nodeIds.length === 0) return {}
  const result = {}
  nodeIds.forEach((id) => (result[id] = { articleCount: 0, resourceCount: 0 }))

  // 1) 拉所有 topics（按 stage_id in nodeIds）
  let topicsByNode = {}
  try {
    const { data: topics } = await supabase
      .from('kb_topics')
      .select('id, stage_id')
      .in('stage_id', nodeIds)
    ;(topics || []).forEach((t) => {
      if (!topicsByNode[t.stage_id]) topicsByNode[t.stage_id] = []
      topicsByNode[t.stage_id].push(t.id)
    })
  } catch (e) {
    console.warn('[fetchNodeBadges topics]', e.message)
  }

  const allTopicIds = Object.values(topicsByNode).flat()

  // 2) 一次拉所有 articles（按 topic_id in allTopicIds）
  if (allTopicIds.length > 0) {
    try {
      const { data: articles } = await supabase
        .from('kb_articles')
        .select('topic_id')
        .in('topic_id', allTopicIds)
      // 建 topicId → nodeId 反查表
      const topicToNode = {}
      Object.entries(topicsByNode).forEach(([nodeId, tids]) => {
        tids.forEach((tid) => (topicToNode[tid] = nodeId))
      })
      ;(articles || []).forEach((a) => {
        const nodeId = topicToNode[a.topic_id]
        if (nodeId) result[nodeId].articleCount += 1
      })
    } catch (e) {
      console.warn('[fetchNodeBadges articles]', e.message)
    }
  }

  // 3) 一次拉所有 resources（按 stage_no in nodeIds）
  try {
    const { data: resources } = await supabase
      .from('kb_stage_resources')
      .select('stage_no')
      .in('stage_no', nodeIds)
      .or('is_deleted.is.null,is_deleted.eq.false')
    ;(resources || []).forEach((r) => {
      if (result[r.stage_no]) result[r.stage_no].resourceCount += 1
    })
  } catch (e) {
    console.warn('[fetchNodeBadges resources]', e.message)
  }

  return result
}

/** 根据 articleId 查询单条文章（三级页面用，查 kb_articles 表） */
export async function fetchKbArticleById(articleId) {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('id', articleId)
    .single()
  if (error) {
    console.warn('[kb_article fetch]', error.message)
    return null
  }
  return data
}
