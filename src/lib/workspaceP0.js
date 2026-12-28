// 工作区级 P0 必查开关判定
// 规则：
// 1. kb_workspaces.p0_enabled 为明确 true/false 时直接采用；
// 2. 老工作区字段为 NULL 时，按「是否有 P0 数据或产品研发模板」兜底判断：
//    - 新建产品研发模板工作区默认 platform 为 tpl-product-rd
//    - 已有 P0 数据（自动汇入 tags='P0' 数量 / localStorage 自定义模块与检查项）
//    - 否则视为未启用
import { loadP0Checklist } from './p0Checklist'

export function resolveWorkspaceP0Enabled(workspace, hints = {}) {
  if (!workspace) return false
  if (workspace.p0_enabled === true) return true
  if (workspace.p0_enabled === false) return false

  // 老工作区：字段为空时按模板标识与已有 P0 数据兜底
  if (workspace.platform === 'tpl-product-rd') return true

  const autoCount = Number(hints.autoCount || 0)
  let customCount = Number(hints.customCount || 0)
  if (customCount === 0) {
    try {
      const data = loadP0Checklist(hints.userId, workspace.platform)
      customCount = (data?.customItems?.length || 0) + (data?.groups?.length || 0)
    } catch {
      customCount = 0
    }
  }
  return autoCount > 0 || customCount > 0
}
