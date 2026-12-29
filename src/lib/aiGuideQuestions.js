// AI 助手初始引导问题：候选池 + 运行时按当前工作区状态抽取
// 仅用于前端引导区展示哪几条问题，不涉及 RAG / 后端接口 / 数据库 / P0 自查语义

// 数据失败或上下文全空时的兜底：沿用原有 3 条固定问题（key 会被既有快捷回答 builder 识别）
export const FALLBACK_GUIDE_QUESTIONS = [
  { key: 'next', text: '下一步怎么做？', iconKey: 'compass' },
  { key: 'tree', text: '查看知识库目录', iconKey: 'folder' },
  { key: 'forms', text: '手边表单有哪些？', iconKey: 'file' },
]

// 规则 1：无工作区 / 空库
const POOL_EMPTY_WORKSPACE = [
  { key: 'guide-first-kb', text: '如何创建第一个知识库？', iconKey: 'book' },
  { key: 'guide-first-upload', text: '先上传一份资料试试', iconKey: 'upload' },
  { key: 'guide-template', text: '系统模板怎么用？', iconKey: 'layers' },
]

// 规则 2：有工作区但无目录 / 文章（检查项那条按工作区 checklist_name 拼接）
const POOL_EMPTY_CONTENT = [
  { key: 'guide-create-dir', text: '如何创建阶段目录？', iconKey: 'folder' },
  { key: 'guide-upload-form', text: '怎么上传配套表单？', iconKey: 'upload' },
]

// 规则 3：有目录 / 文章
const POOL_HAS_CONTENT = [
  { key: 'guide-must-read', text: '当前阶段有哪些必读？', iconKey: 'book' },
  { key: 'guide-recent', text: '最近更新了什么？', iconKey: 'clock' },
]

// 规则 4：有手边表单（第一条复用既有 forms key，走既有手边表单回答）
const FORM_ITEM = { key: 'forms', text: '手边表单有哪些？', iconKey: 'file' }
const POOL_HAS_RESOURCE = [
  { key: 'guide-upload-resource', text: '怎么上传配套资源？', iconKey: 'upload' },
  { key: 'guide-category', text: '如何按业务场景分类？', iconKey: 'layers' },
]

function checklistStartItem(name) {
  return { key: 'guide-checklist-start', text: `${name}怎么开始？`, iconKey: 'shield' }
}

function checklistPendingItem(name) {
  return { key: 'guide-checklist-pending', text: `${name}还有哪些未完成？`, iconKey: 'shield' }
}

function checklistBasisItem(name) {
  // 名称未自定义（默认「检查项」）时使用规则原文案，自定义名称带书名号包裹，避免拼出歧义
  const text = name === '检查项' ? '怎么确认检查依据？' : `怎么确认「${name}」依据？`
  return { key: 'guide-checklist-basis', text, iconKey: 'shield' }
}

function dedupeByKey(items) {
  const seen = new Set()
  const result = []
  items.forEach((it) => {
    if (!it || seen.has(it.key)) return
    seen.add(it.key)
    result.push(it)
  })
  return result
}

function shuffle(arr) {
  const next = arr.slice()
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function withQuery(items) {
  return items.map((it) => ({ ...it, query: it.text }))
}

// 按上下文生成 2~4 条引导问题（实际取 3 条，候选不足时按实际数量返回）
// ctx: { failed, workspaceCount, nodeCount, articleCount, resourceCount,
//        checklistEnabled, checklistName, checklistPending }
// lastKeys: 上次展示的 key 列表，用于避免连续两次完全相同
export function generateGuideQuestions(ctx = {}, lastKeys = []) {
  if (ctx.failed) return withQuery(FALLBACK_GUIDE_QUESTIONS)

  const workspaceCount = Number(ctx.workspaceCount || 0)
  if (workspaceCount <= 0) return withQuery(POOL_EMPTY_WORKSPACE)

  const name = String(ctx.checklistName || '').trim() || '检查项'
  const nodeCount = Number(ctx.nodeCount || 0)
  const articleCount = Number(ctx.articleCount || 0)
  const resourceCount = Number(ctx.resourceCount || 0)
  const hasResources = resourceCount > 0
  const hasChecklistPending = !!ctx.checklistEnabled && Number(ctx.checklistPending || 0) > 0

  const pool = []
  if (nodeCount === 0 && articleCount === 0) {
    pool.push(...POOL_EMPTY_CONTENT, checklistStartItem(name))
  } else {
    pool.push(...POOL_HAS_CONTENT)
    if (hasResources) pool.push(FORM_ITEM)
    if (hasChecklistPending) pool.push(checklistPendingItem(name))
  }
  if (hasResources) pool.push(...POOL_HAS_RESOURCE)
  if (hasChecklistPending) pool.push(checklistPendingItem(name), checklistBasisItem(name))

  const unique = dedupeByKey(pool)
  if (unique.length === 0) return withQuery(FALLBACK_GUIDE_QUESTIONS)

  const target = Math.min(3, unique.length)
  const lastSet = new Set(Array.isArray(lastKeys) ? lastKeys : [])
  const isSameAsLast = (list) => list.length > 0 && list.length === lastSet.size && list.every((it) => lastSet.has(it.key))

  let picked = []
  for (let attempt = 0; attempt < 8; attempt += 1) {
    picked = shuffle(unique).slice(0, target)
    if (!isSameAsLast(picked)) break
  }
  if (isSameAsLast(picked)) {
    if (unique.length > target) {
      // 池子里还有没出现过的候选：保留前 target-1 条，换入一条上次没展示的
      const base = picked.slice(0, target - 1)
      const rest = unique.filter((it) => !base.some((b) => b.key === it.key))
      const fresh = shuffle(rest).find((it) => !lastSet.has(it.key)) || rest[0]
      picked = [...base, fresh]
    } else {
      // 候选池就只有这几条：只换顺序，不再重复同一排列
      picked = shuffle(picked)
    }
  }

  return withQuery(picked)
}

// 「操作指引类」引导问题：未命中知识库时可提示去帮助中心查看操作步骤（不本地硬编码业务答案）
export const HELP_GUIDE_KEYS = new Set([
  'guide-first-kb',
  'guide-first-upload',
  'guide-template',
  'guide-create-dir',
  'guide-upload-form',
  'guide-checklist-start',
  'guide-upload-resource',
  'guide-category',
])

export function isHelpGuideKey(key) {
  return HELP_GUIDE_KEYS.has(String(key || ''))
}

// 「上次展示的 3 条」记录：仅当前标签页会话内有效，按用户 + 工作区隔离
const LAST_KEYS_PREFIX = 'kb_ai_guide_last_'

function lastKeysStorageKey(userId, platform) {
  return `${LAST_KEYS_PREFIX}${userId || 'anonymous'}_${platform || 'default'}`
}

export function loadLastGuideKeys(userId, platform) {
  try {
    const raw = sessionStorage.getItem(lastKeysStorageKey(userId, platform))
    const parsed = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : []
  } catch {
    return []
  }
}

export function saveLastGuideKeys(userId, platform, keys = []) {
  try {
    sessionStorage.setItem(lastKeysStorageKey(userId, platform), JSON.stringify(Array.isArray(keys) ? keys.slice(0, 4) : []))
  } catch {
    // 隐私模式 / 配额满：静默降级
  }
}
