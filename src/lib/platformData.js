// ============ 端配置（从 kb_workspaces 表动态读取） ============
// 不再写死任何端数据，全部由 fetchWorkspaces() 动态返回。
// 这里只保留空的降级 meta，防止数据库暂时不可用时页面崩溃。

export const PLATFORMS = [] // 不再写死，动态从数据库读取

// 空的 Mock 统计（避免页面报错）
export const PLATFORM_STATS = {}

export function platformMeta(key) {
  // 降级返回空 meta，避免页面崩溃
  return PLATFORM_STATS[key] || {
    title: key || '产品知识库',
    subtitle: '',
    searchPlaceholder: '搜索...',
    overview: { desc: '' },
  }
}
