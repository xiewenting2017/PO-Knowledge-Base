// 工作区检查项显示名称与模式解析（仅影响展示名称，不改底层检查项数据、模块、勾选、进度、自动汇入逻辑）
import { resolveWorkspaceP0Enabled } from './workspaceP0'

export const CHECKLIST_NAME_MAX = 20
export const DEFAULT_CHECKLIST_NAMES = {
  p0: 'P0 必查',
  general: '检查项',
}

// 规范化用户输入：去首尾空格并按字符截断至 20 字；空值返回 ''
export function normalizeChecklistName(value) {
  const chars = Array.from(String(value ?? '').trim())
  return chars.slice(0, CHECKLIST_NAME_MAX).join('')
}

// 检查项模式：显式 checklist_mode 优先；老工作区按模板平台与历史 P0 数据兜底
export function resolveChecklistMode(workspace, hints = {}) {
  if (!workspace) return 'general'
  if (workspace.checklist_mode === 'p0' || workspace.checklist_mode === 'general') {
    return workspace.checklist_mode
  }
  const platform = workspace.platform || ''
  if (platform === 'tpl-product-rd') return 'p0'
  if (platform === 'tpl-ecommerce-ops' || platform === 'tpl-blank') return 'general'
  // 更老的 B/C 端等自定义平台工作区：已启用（显式开启或存在 P0 数据）按原 P0 语义
  if (workspace.p0_enabled === true || resolveWorkspaceP0Enabled(workspace, hints)) return 'p0'
  return 'general'
}

// 检查项显示名称：自定义非空优先（最多 20 字），空值按模式回退默认名称
export function resolveChecklistName(workspace, hints = {}) {
  const custom = normalizeChecklistName(workspace?.checklist_name)
  if (custom) return custom
  return DEFAULT_CHECKLIST_NAMES[resolveChecklistMode(workspace, hints)] || DEFAULT_CHECKLIST_NAMES.general
}

// 模板默认检查项模式：模板平台优先，手动/老工作区沿用当前模式（兼容 DB 行 snake_case 与表单 camelCase）
export function getTemplateDefaultChecklistMode(workspace) {
  const platform = workspace?.platform || ''
  if (platform === 'tpl-product-rd') return 'p0'
  if (platform === 'tpl-ecommerce-ops' || platform === 'tpl-blank') return 'general'
  const mode = workspace?.checklist_mode ?? workspace?.checklistMode
  if (mode === 'p0' || mode === 'general') return mode
  return resolveChecklistMode(workspace)
}

// 模板默认检查项名称（用于「重置为模板默认名称」与默认占位提示）
export function getTemplateDefaultChecklistName(workspace, hints = {}) {
  const mode = getTemplateDefaultChecklistMode(workspace)
  return DEFAULT_CHECKLIST_NAMES[mode] || DEFAULT_CHECKLIST_NAMES.general
}
