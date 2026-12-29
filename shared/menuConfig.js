/**
 * 角色与菜单权限单一事实来源（后端路由校验 + 前端导航/路由守卫共用）
 * 注意：仅放纯常量与纯函数，不依赖任何运行时环境。
 */

export const MENU_KEYS = [
  'dashboard',
  'handform',
  'checklist',
  'recent',
  'knowledge',
  'templates',
  'user_management',
  'workspace_management',
  'category_management',
  'menu_permissions',
  'system_settings',
  'help',
]

export const MENU_ITEMS = [
  { key: 'dashboard', label: '总览', view: 'overview', path: '/' },
  { key: 'handform', label: '手边表单', view: 'forms', path: '/forms' },
  { key: 'checklist', label: '检查项/P0必查', view: 'p0', path: '/p0' },
  { key: 'recent', label: '最近更新', view: 'recent', path: '/recent' },
  { key: 'knowledge', label: '我的知识库', view: 'knowledge', path: '' },
  { key: 'templates', label: '模板管理', view: 'admin-templates', path: '/admin/templates' },
  { key: 'user_management', label: '用户管理', view: 'admin-users', path: '/admin/users' },
  { key: 'workspace_management', label: '工作空间管理', view: 'admin-workspaces', path: '/admin/workspaces' },
  { key: 'category_management', label: '表单分类管理', view: 'admin-categories', path: '/admin/categories' },
  { key: 'menu_permissions', label: '菜单权限管理', view: 'admin-menu-permissions', path: '/admin/menu-permissions' },
  { key: 'system_settings', label: '系统设置', view: 'admin-system', path: '/admin/system' },
  { key: 'help', label: '帮助中心', view: 'help', path: '/help' },
]

export const MENU_LABELS = MENU_ITEMS.reduce((acc, item) => {
  acc[item.key] = item.label
  return acc
}, {})

export const MENU_KEY_SET = new Set(MENU_KEYS)

export const ROLES = {
  super_admin: { label: '系统管理员', description: '拥有全部菜单与管理能力' },
  template_admin: { label: '模板管理员', description: '可管理模板，不包含系统管理菜单' },
  user: { label: '普通用户', description: '仅使用知识库基础功能' },
}

export const ROLE_KEYS = ['super_admin', 'template_admin', 'user']
export const ROLE_LABELS = ROLE_KEYS.reduce((acc, key) => {
  acc[key] = ROLES[key].label
  return acc
}, {})

// 仅这两种角色可配置菜单（super_admin 固定全量，不可编辑）
export const CONFIGURABLE_ROLES = ['template_admin', 'user']

// 仅 super_admin 可拥有的菜单（不允许分配给其他角色，防止权限提升）
export const SUPER_ADMIN_ONLY_MENUS = ['menu_permissions', 'system_settings']

export const DEFAULT_ROLE_MENUS = {
  super_admin: [...MENU_KEYS],
  template_admin: ['dashboard', 'handform', 'checklist', 'recent', 'knowledge', 'templates', 'help'],
  user: ['dashboard', 'handform', 'checklist', 'recent', 'knowledge', 'help'],
}

/** 兼容历史 role 值：admin → super_admin */
export function normalizeRole(role) {
  const r = String(role || '').trim().toLowerCase()
  if (r === 'admin' || r === 'super_admin') return 'super_admin'
  if (r === 'template_admin') return 'template_admin'
  return 'user'
}

/** 将任意菜单数组规范化为去重、按 MENU_KEYS 顺序排列的数组（过滤非法 key） */
export function normalizeMenuList(menus) {
  const set = new Set(Array.isArray(menus) ? menus.map((m) => String(m || '').trim()) : [])
  return MENU_KEYS.filter((k) => set.has(k))
}

/** 某角色最终可见菜单：super_admin 固定全量，其余按配置（缺省用默认值） */
export function resolveMenusForRole(role, configuredMenus) {
  const r = normalizeRole(role)
  if (r === 'super_admin') return [...MENU_KEYS]
  const base = Array.isArray(configuredMenus) ? configuredMenus : DEFAULT_ROLE_MENUS[r] || []
  return normalizeMenuList(base).filter((k) => !SUPER_ADMIN_ONLY_MENUS.includes(k))
}

/** 过滤不可分配给非 super_admin 的菜单 key（用于保存配置时清洗） */
export function sanitizeGrantableMenus(menus) {
  return normalizeMenuList(menus).filter((k) => !SUPER_ADMIN_ONLY_MENUS.includes(k))
}
