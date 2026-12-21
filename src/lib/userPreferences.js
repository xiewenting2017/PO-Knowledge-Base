// ============ 用户偏好本地持久化 ============
// 用途：ProfileView 保存的 头像颜色 / 个人简介 / 显示 AI 知识助手 开关
// 持久化方案：localStorage（按用户 ID 分 key），多账号互不污染。
// 预留：syncToServer() 为将来把偏好同步到 kb_user_preferences 扩展字段的接口，
//       当前为空 stub，不发起任何网络请求。

const STORAGE_PREFIX = 'kb_user_prefs_'

// 默认值：与 ProfileView 初始 useState 保持一致
export const DEFAULT_PREFS = {
  bio: '',
  avatarColor: 'blue',
  showAiAssistant: true,
}

function storageKey(userId) {
  return `${STORAGE_PREFIX}${userId || 'anonymous'}`
}

export function loadUserPreferences(userId) {
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw)
    // 兼容旧数据：缺失字段用默认值补齐
    return { ...DEFAULT_PREFS, ...parsed }
  } catch {
    // localStorage 不可用（隐私模式）或 JSON 损坏：静默降级为默认值
    return { ...DEFAULT_PREFS }
  }
}

export function saveUserPreferences(userId, prefs) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(prefs))
  } catch {
    // 写入失败（隐私模式/配额满）：静默降级，不影响保存主流程
  }
}

export function clearUserPreferences(userId) {
  try {
    localStorage.removeItem(storageKey(userId))
  } catch {}
}

// 预留：未来同步到服务端 kb_user_preferences 时在此实现。
// 当前不发起任何网络请求。
export async function syncToServer(_userId, _prefs) {
  // no-op reserved
}
