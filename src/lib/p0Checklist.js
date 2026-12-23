// ============ P0 自查清单本地持久化 ============
// 用途：自定义检查项 + 勾选状态 + 模块归类关系持久化到 localStorage（按用户 ID + 工作空间隔离）
// 模块结构：初始为空，完全由用户新增。不预置任何默认模块。
// 不预置任何检查项常量，组内条目完全由用户自定义增删改排序。

const STORAGE_PREFIX = 'kb_p0_checklist_'

// 旧版默认模块 key（用于清理历史数据）
const LEGACY_DEFAULT_KEYS = ['scope', 'design', 'launch']

export const DEFAULT_CHECKLIST = {
  customItems: [], // [{ id, group, title, desc, sort, createdAt }]
  groups: [],       // 模块列表（完全由用户创建，初始为空）
  assignments: {}, // { 'auto:articleId' | 'auto:resourceId': 'groupKey' } 自动项 -> 模块归类关系
  checked: {},     // { 'auto:xxx' | 'custom:xxx': true }
}

function storageKey(userId, platform) {
  return `${STORAGE_PREFIX}${userId || 'anonymous'}_${platform || 'default'}`
}

function genId() {
  return `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function loadP0Checklist(userId, platform) {
  try {
    const raw = localStorage.getItem(storageKey(userId, platform))
    if (!raw) return { ...DEFAULT_CHECKLIST }
    const parsed = JSON.parse(raw)
    // 清理旧版默认模块（isCustom === false 的项），确保首次进入是空白
    let groups = Array.isArray(parsed.groups) ? parsed.groups.filter((g) => g.isCustom !== false) : []
    // 同时清理旧默认模块下的归类关系和自定义项
    const legacyKeys = new Set([...LEGACY_DEFAULT_KEYS, ...groups.filter((g) => g.isCustom === false).map((g) => g.key)])
    // 移除遗留模块（双保险）
    groups = groups.filter((g) => !legacyKeys.has(g.key))

    // 归类关系只保留指向当前仍存在模块的项，避免模块被删除后条目
    // 同时不出现在模块与自动汇入中、却仍被顶部统计计入
    const validGroupKeys = new Set(groups.map((g) => g.key))
    const assignments = parsed.assignments && typeof parsed.assignments === 'object' ? { ...parsed.assignments } : {}
    Object.keys(assignments).forEach((k) => {
      if (legacyKeys.has(assignments[k]) || !validGroupKeys.has(assignments[k])) delete assignments[k]
    })

    const customItems = Array.isArray(parsed.customItems)
      ? parsed.customItems.filter((c) => !legacyKeys.has(c.group))
      : []

    // 清理已删除自定义项的勾选状态
    const checked = parsed.checked && typeof parsed.checked === 'object' ? { ...parsed.checked } : {}
    const validCustomIds = new Set(customItems.map((c) => c.id))
    Object.keys(checked).forEach((k) => {
      if (k.startsWith('custom:') && !validCustomIds.has(k.replace('custom:', ''))) delete checked[k]
    })

    return { customItems, groups, assignments, checked }
  } catch {
    return { ...DEFAULT_CHECKLIST }
  }
}

export function saveP0Checklist(userId, platform, data) {
  try {
    localStorage.setItem(storageKey(userId, platform), JSON.stringify(data))
  } catch {
    // 隐私模式/配额满：静默降级
  }
}

export function clearP0Checklist(userId, platform) {
  try {
    localStorage.removeItem(storageKey(userId, platform))
  } catch {}
}

// ============ 自定义项 CRUD ============

export function upsertCustomItem(userId, platform, item) {
  const data = loadP0Checklist(userId, platform)
  if (item.id) {
    // 更新已有
    const idx = data.customItems.findIndex((c) => c.id === item.id)
    if (idx >= 0) {
      data.customItems[idx] = { ...data.customItems[idx], ...item }
    } else {
      data.customItems.push({ ...item, id: item.id, createdAt: item.createdAt || new Date().toISOString() })
    }
  } else {
    // 新增：同组内 sort 取最大值 + 1
    const groupItems = data.customItems.filter((c) => c.group === item.group)
    const maxSort = groupItems.reduce((m, c) => Math.max(m, c.sort || 0), -1)
    data.customItems.push({
      id: genId(),
      group: item.group,
      title: item.title,
      desc: item.desc || '',
      link: item.link || '',
      sort: maxSort + 1,
      createdAt: new Date().toISOString(),
    })
  }
  saveP0Checklist(userId, platform, data)
  return data
}

export function deleteCustomItem(userId, platform, itemId) {
  const data = loadP0Checklist(userId, platform)
  data.customItems = data.customItems.filter((c) => c.id !== itemId)
  // 同时清理该自定义项的勾选状态
  delete data.checked[`custom:${itemId}`]
  saveP0Checklist(userId, platform, data)
  return data
}

export function reorderCustomItems(userId, platform, orderedIds) {
  const data = loadP0Checklist(userId, platform)
  const idSet = new Set(orderedIds)
  orderedIds.forEach((id, idx) => {
    const item = data.customItems.find((c) => c.id === id)
    if (item) item.sort = idx
  })
  data.customItems
    .filter((c) => !idSet.has(c.id))
    .forEach((c, i) => { c.sort = orderedIds.length + i })
  saveP0Checklist(userId, platform, data)
  return data
}

// ============ 模块（groups）CRUD ============

// 新增模块
export function addGroup(userId, platform, { title, desc }) {
  const data = loadP0Checklist(userId, platform)
  data.groups.push({
    key: genId(),
    title: title.trim(),
    desc: (desc || '').trim(),
    isCustom: true,
  })
  saveP0Checklist(userId, platform, data)
  return data
}

// 重命名模块
export function renameGroup(userId, platform, groupKey, { title, desc }) {
  const data = loadP0Checklist(userId, platform)
  const idx = data.groups.findIndex((g) => g.key === groupKey)
  if (idx < 0) return data
  data.groups[idx] = {
    ...data.groups[idx],
    title: title.trim(),
    desc: (desc || '').trim(),
  }
  saveP0Checklist(userId, platform, data)
  return data
}

// 删除模块（所有模块都可删）
// 删除时：① 移除模块本身 ② 清理该模块下所有自动项归类关系（自动项回到自动汇入区）③ 删除该模块下所有自定义检查项
export function deleteGroup(userId, platform, groupKey) {
  const data = loadP0Checklist(userId, platform)
  // 移除模块
  data.groups = data.groups.filter((g) => g.key !== groupKey)
  // 清理归类关系
  Object.keys(data.assignments).forEach((k) => {
    if (data.assignments[k] === groupKey) delete data.assignments[k]
  })
  // 删除该模块下所有自定义项 + 对应勾选状态
  const removedCustomIds = data.customItems
    .filter((c) => c.group === groupKey)
    .map((c) => c.id)
  data.customItems = data.customItems.filter((c) => c.group !== groupKey)
  removedCustomIds.forEach((id) => delete data.checked[`custom:${id}`])
  saveP0Checklist(userId, platform, data)
  return data
}

// ============ 自动项归类 ============

// 把自动项归入指定模块
export function assignItem(userId, platform, itemKey, groupKey) {
  const data = loadP0Checklist(userId, platform)
  data.assignments[itemKey] = groupKey
  saveP0Checklist(userId, platform, data)
  return data
}

// 取消归类（自动项回到自动汇入区）
export function unassignItem(userId, platform, itemKey) {
  const data = loadP0Checklist(userId, platform)
  delete data.assignments[itemKey]
  saveP0Checklist(userId, platform, data)
  return data
}

// ============ 勾选状态 ============

export function toggleChecked(userId, platform, key) {
  const data = loadP0Checklist(userId, platform)
  if (data.checked[key]) {
    delete data.checked[key]
  } else {
    data.checked[key] = true
  }
  saveP0Checklist(userId, platform, data)
  return data
}

// ============ 角标计数（供侧边栏） ============
// 总数 = 自动汇入项（文章+资源，由调用方传入） + 自定义项总数
export function getP0BadgeCount(userId, platform, autoCount = 0) {
  const data = loadP0Checklist(userId, platform)
  return autoCount + data.customItems.length
}
