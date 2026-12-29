// ============ 知识库模板幂等初始化器 ============
// 复用现有业务接口写入：工作区由调用方创建/复用，本模块写入分类/目录/专题/P0 模块。
// 幂等策略：全部「先查后建」，按业务自然键去重，只补缺不覆盖；唯一约束冲突时回读复用。
// 依赖顺序：业务分类 / 顶层目录 → 子目录 → 默认专题 → P0 模块与检查项（父先子后）。

import {
  fetchTreeNodes,
  insertTreeNode,
  fetchCategories,
  insertCategory,
  fetchTopicsByStage,
  insertTopic,
  getCurrentUserId,
  recordTemplateUsage,
} from './supabase'
import { getKbTemplate } from './kbTemplates'
import { applyTemplateP0Modules } from './p0Checklist'

const norm = (s) => String(s || '').trim().toLowerCase()

function makeSummary(template) {
  return {
    templateId: template?.id || '',
    templateName: template?.name || '',
    isBlank: !!template?.isBlank,
    nodes: { created: 0, skipped: 0 },
    categories: { created: 0, skipped: 0 },
    topics: { created: 0, skipped: 0 },
    p0Groups: { created: 0, skipped: 0 },
    p0Items: { created: 0, skipped: 0 },
  }
}

// 业务分类：按 name 去重补齐
async function ensureCategories(workspace, platform, categories, summary) {
  if (!Array.isArray(categories) || categories.length === 0) return
  let rows = (await fetchCategories(workspace.id, platform)) || []
  const byName = new Map(rows.map((c) => [norm(c.name), c]))
  for (const cat of categories) {
    const name = String(cat?.name || '').trim()
    if (!name) continue
    const key = norm(name)
    if (byName.has(key)) {
      summary.categories.skipped += 1
      continue
    }
    try {
      const created = await insertCategory({
        name,
        description: cat.description || '',
        icon: cat.icon || '📁',
        color: cat.color || '#eff6ff',
        sortOrder: cat.sortOrder ?? 999,
        platform,
        workspaceId: workspace.id,
      })
      if (created) byName.set(key, created)
      summary.categories.created += 1
    } catch (err) {
      // 并发 / 唯一约束冲突：回读复用，仍找不到才抛出
      rows = (await fetchCategories(workspace.id, platform)) || []
      const hit = rows.find((c) => norm(c.name) === key)
      if (!hit) throw err
      byName.set(key, hit)
      summary.categories.skipped += 1
    }
  }
}

// 目录节点：按 (parent_id, name) 去重补齐，返回可复用的节点对象
async function ensureNode({ workspace, platform, nodes, parentId, spec, sortOrder, summary }) {
  const name = String(spec?.name || '').trim()
  if (!name) return null
  const sameParent = (a) => (a || null) === (parentId || null)
  const hit = nodes.find((n) => sameParent(n.parent_id) && norm(n.name) === norm(name))
  if (hit) {
    summary.nodes.skipped += 1
    return hit
  }
  const payload = {
    parent_id: parentId || null,
    name,
    description: spec.description || '',
    node_type: 'dir',
    sort_order: sortOrder ?? 999,
    workspaceId: workspace.id,
  }
  try {
    const created = await insertTreeNode(payload, platform)
    if (created) nodes.push(created)
    summary.nodes.created += 1
    return created
  } catch (err) {
    // 并发重复创建：重新拉取，命中即复用
    const retried = (await fetchTreeNodes(platform, workspace.id)) || []
    const retriedHit = retried.find((n) => sameParent(n.parent_id) && norm(n.name) === norm(name))
    if (!retriedHit) throw err
    nodes.push(retriedHit)
    summary.nodes.skipped += 1
    return retriedHit
  }
}

// 默认专题：挂在指定节点下，按 (stage_id, title) 去重补齐
async function ensureTopics({ platform, node, topics, summary }) {
  if (!node?.id || !Array.isArray(topics) || topics.length === 0) return
  let rows = (await fetchTopicsByStage(node.id, platform)) || []
  const byTitle = new Map(rows.map((t) => [norm(t.title), t]))
  for (const topic of topics) {
    const title = String(topic?.title || '').trim()
    if (!title) continue
    const key = norm(title)
    if (byTitle.has(key)) {
      summary.topics.skipped += 1
      continue
    }
    try {
      const created = await insertTopic({
        stageId: node.id,
        platform,
        title,
        description: topic.description || '',
        sortOrder: topic.sortOrder ?? 999,
        status: topic.status || '待补充',
      })
      if (created) byTitle.set(key, created)
      summary.topics.created += 1
    } catch (err) {
      rows = (await fetchTopicsByStage(node.id, platform)) || []
      const hit = rows.find((t) => norm(t.title) === key)
      if (!hit) throw err
      byTitle.set(key, hit)
      summary.topics.skipped += 1
    }
  }
}

// 套用模板：workspace 必须已存在（新建流程由调用方先创建；补充流程直接传入目标空间）
// 返回 { template, summary }
export async function applyKbTemplate({ templateId, workspace, includeP0 = true, action = 'create' } = {}) {
  const template = getKbTemplate(templateId)
  if (!template) throw new Error('模板不存在或已停用')
  const summary = makeSummary(template)
  if (template.isBlank) return { template, summary }
  const platform = workspace?.platform
  if (!workspace?.id || !platform) throw new Error('缺少目标知识空间信息')

  // 1) 业务分类
  await ensureCategories(workspace, platform, template.categories, summary)

  // 2) 阶段目录（顶层 + 子节点）
  const nodes = (await fetchTreeNodes(platform, workspace.id)) || []
  const stages = template.stages || []
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i]
    const stageNode = await ensureNode({
      workspace, platform, nodes,
      parentId: null,
      spec: stage,
      sortOrder: stage.sortOrder ?? i,
      summary,
    })
    if (!stageNode) continue
    // 顶层节点的默认专题
    await ensureTopics({ platform, node: stageNode, topics: stage.topics, summary })
    // 子节点
    const children = stage.children || []
    for (let j = 0; j < children.length; j++) {
      const child = children[j]
      const childNode = await ensureNode({
        workspace, platform, nodes,
        parentId: stageNode.id,
        spec: child,
        sortOrder: child.sortOrder ?? j,
        summary,
      })
      if (!childNode) continue
      await ensureTopics({ platform, node: childNode, topics: child.topics, summary })
    }
  }

  // 3) P0 模块与检查项（写入现有 localStorage 结构，语义不变）
  if (includeP0 && Array.isArray(template.p0Modules) && template.p0Modules.length > 0) {
    try {
      const userId = await getCurrentUserId()
      if (userId) {
        const res = applyTemplateP0Modules(userId, platform, template.p0Modules)
        summary.p0Groups.created += res.groupsCreated
        summary.p0Groups.skipped += res.groupsSkipped
        summary.p0Items.created += res.itemsCreated
        summary.p0Items.skipped += res.itemsSkipped
      }
    } catch (err) {
      console.warn('[applyKbTemplate] 初始化 P0 模块失败:', err)
    }
  }

  // 记录模板使用（用于管理员删除模板时的保护判断），失败不影响初始化结果
  if (workspace?.id) {
    try {
      await recordTemplateUsage({ templateKey: template.id, workspaceId: workspace.id, action })
    } catch (err) {
      console.warn('[applyKbTemplate] 记录模板使用失败:', err)
    }
  }

  return { template, summary }
}

// 统计结果 → 提示文案
export function buildTemplateResultMessage(result) {
  if (!result) return '工作空间已创建'
  const { templateName, checklistName, summary, templateError } = result
  if (templateError) {
    return `知识库已创建，但模板初始化失败：${templateError}（可在管理中心「套用模板」重新补充）`
  }
  if (!summary || summary.isBlank) return '知识库已创建'
  const parts = []
  if (summary.nodes?.created > 0) parts.push(`目录 ${summary.nodes.created} 个`)
  if (summary.categories?.created > 0) parts.push(`业务分类 ${summary.categories.created} 个`)
  if (summary.topics?.created > 0) parts.push(`专题 ${summary.topics.created} 个`)
  if ((summary.p0Groups?.created || 0) > 0 || (summary.p0Items?.created || 0) > 0) {
    parts.push(`${checklistName || '检查项'}模块 ${summary.p0Groups.created} 个、检查项 ${summary.p0Items.created} 项`)
  }
  if (parts.length === 0) return `「${templateName || '所选'}」模板内容已存在，无需重复补充`
  return `已按「${templateName || '所选'}」模板初始化：新增 ${parts.join('、')}`
}
