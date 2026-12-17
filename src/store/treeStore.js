import { create } from 'zustand'
import { fetchTreeNodes, fetchNodeBadges } from '../lib/supabase'

// ============ 目录树全局状态（Zustand） ============
// 左侧「我的知识库」与右侧总览「X 个阶段」共用这一份数据，
// 任何一处增删改后调用 loadTree，两处都会自动联动刷新，无需手动 F5。

// --- 请求锁 + 极简缓存 ---
// 切换端时：1) token 拦截旧请求晚回包覆盖 2) platform → data 缓存秒出
let loadToken = 0
const treeCache = new Map() // platform → { treeNodes, badgesMap }
const CACHE_TTL = 5 * 60 * 1000 // 5 分钟
const CACHE_TIMESTAMP = new Map()

export const useTreeStore = create((set, get) => ({
  treeNodes: [], // kb_tree_nodes 顶层+子节点（已按当前端过滤、sort_order 升序）
  badgesMap: {}, // { [nodeId]: { articleCount, resourceCount } }
  loading: false,

  loadTree: async (platform, workspaceId = null) => {
    if (!platform) return []
    const token = ++loadToken
    const cacheKey = workspaceId ? `${platform}:${workspaceId}` : platform

    // 1) 缓存命中 + 未过期：直接秒出，不发请求
    const cached = treeCache.get(cacheKey)
    const cachedAt = CACHE_TIMESTAMP.get(cacheKey) || 0
    if (cached && (Date.now() - cachedAt < CACHE_TTL)) {
      set({ treeNodes: cached.treeNodes, badgesMap: cached.badgesMap })
      return cached.treeNodes
    }

    set({ loading: true })
    try {
      const rows = (await fetchTreeNodes(platform, workspaceId)) || []
      // 请求锁：旧请求直接丢弃
      if (token !== loadToken) return []

      let badgesMap = {}
      const nodeIds = rows.map((n) => n.id).filter(Boolean)
      if (nodeIds.length > 0) {
        badgesMap = await fetchNodeBadges(nodeIds, platform)
        if (token !== loadToken) return []
      }

      // 只缓存非空结果。空结果（rows.length === 0）不写缓存，
      // 避免「一次查空 → 缓存 5 分钟」挡住后续数据库已写入数据的正确请求。
      if (rows.length > 0) {
        treeCache.set(cacheKey, { treeNodes: rows, badgesMap })
        CACHE_TIMESTAMP.set(cacheKey, Date.now())
      }

      set({ treeNodes: rows, badgesMap, loading: false })
      return rows
    } catch (err) {
      if (token === loadToken) set({ loading: false })
      throw err
    }
  },

  // 注入缓存快照（二次登录秒出后写入，避免重新请求）
  hydrate: (treeNodes, badgesMap) => {
    set({ treeNodes: treeNodes || [], badgesMap: badgesMap || {} })
  },

  // 手动失效缓存（增删改节点后调用，下次 loadTree 重新拉）
  invalidateTreeCache: (platform) => {
    if (platform) {
      treeCache.delete(platform)
      CACHE_TIMESTAMP.delete(platform)
    } else {
      treeCache.clear()
      CACHE_TIMESTAMP.clear()
    }
  },

  // 乐观更新：新增节点后本地立即追加到扁平 treeNodes（不碰缓存），
  // 渲染层 buildTree 会自动按 parent_id 挂到正确位置，实现「秒建」。
  // 后续后台 loadTree 拉回真实数据会整体覆盖，修正为服务器最终值。
  optimisticAppendNode: (node) => {
    if (!node?.id) return
    set((state) => ({ treeNodes: [...state.treeNodes, node] }))
  },

  // 拖拽排序的乐观更新：顶层节点松手瞬间，本地立即按新顺序重写 sort_order，
  // 让左侧目录与右侧「知识阶段」卡片同步秒变，无需等待网络回包。
  applyRootSortOrder: (orderedIds) => {
    const rankMap = new Map((orderedIds || []).map((id, i) => [id, i]))
    set((state) => ({
      treeNodes: state.treeNodes.map((n) =>
        rankMap.has(n.id) ? { ...n, sort_order: rankMap.get(n.id) } : n
      ),
    }))
  },

  // 乐观更新单个节点的角标计数（上传/删除配套资源后立即调用，避免等到切换端或 F5 才刷新）。
  // delta 形如 { resourceCount: 1 } 或 { resourceCount: -1 }，内部夹取为非负。
  updateNodeBadge: (nodeId, delta = {}) => {
    if (!nodeId) return
    set((state) => {
      const cur = state.badgesMap[nodeId] || { articleCount: 0, resourceCount: 0 }
      return {
        badgesMap: {
          ...state.badgesMap,
          [nodeId]: {
            articleCount: Math.max(0, (cur.articleCount || 0) + (delta.articleCount || 0)),
            resourceCount: Math.max(0, (cur.resourceCount || 0) + (delta.resourceCount || 0)),
          },
        },
      }
    })
  },

  // 退出登录时调用：清空所有缓存 + 重置内存状态，防止下一个登录账号看到上一个账号的残留数据
  resetAll: () => {
    loadToken++ // 使任何在途/挂起的请求 token 失效，回包直接丢弃
    treeCache.clear()
    CACHE_TIMESTAMP.clear()
    set({ treeNodes: [], badgesMap: {}, loading: false })
  },
}))
