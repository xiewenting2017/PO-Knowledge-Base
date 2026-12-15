// ============ 统一数据库服务层（dbService） ============
// 所有数据库操作的唯一入口，封装底层存储引擎（当前 SQLite，未来可切换至 PostgreSQL）
// 原则：
//   1. 禁止在页面组件中直接写 SQL，必须通过此模块调用
//   2. 统一导出方法名，便于未来迁移时只改此模块
//   3. 所有查询自动附加 user_id 和 platform 过滤条件
//   4. 所有删除操作采用软删除（is_deleted=true），物理删除仅在回收站彻底删除时执行

// --- 工作空间 ---
export {
  fetchWorkspaces,
  createWorkspace,
  updateWorkspace,
  deleteWorkspace,
  fetchGlobalDashboard,
} from '../lib/supabase'

// --- 目录树 ---
export {
  fetchTreeNodes,
  insertTreeNode,
  updateTreeNode,
  softDeleteTreeNode,
  restoreTreeNode,
  purgeTreeNode,
  fetchDeletedNodes,
  fetchNodeBadges,
} from '../lib/supabase'

// --- 专题 ---
export {
  fetchTopicsByStage,
  insertTopic,
  updateTopic,
  softDeleteTopic,
} from '../lib/supabase'

// --- 文章 ---
export {
  fetchArticlesByTopic,
  fetchArticleById,
  insertArticle,
  updateArticle,
  softDeleteArticle,
  insertAttachment,
} from '../lib/supabase'

// --- 阶段资源（文档上传） ---
export {
  fetchStageResources,
  insertStageResource,
  softDeleteStageResource,
  fetchDeletedStageResources,
  restoreStageResource,
  purgeStageResource,
} from '../lib/supabase'

// --- 用户偏好 ---
export {
  fetchUserPreference,
  saveActiveWorkspace,
} from '../lib/supabase'

// --- 用户认证 ---
export {
  signUpUser,
  signInUser,
  signOutUser,
  getCurrentSession,
  onAuthStateChange,
  getCurrentUserId,
  resetPasswordForEmail,
  updateUserProfile,
  isSupabaseConfigured,
} from '../lib/supabase'

// --- 系统工具 ---
export {
  abortAllRequests,
  runQueuedStorageCleanup,
  deleteOrphanContentRows,
  deleteOrphanStageResources,
  countWorkspaceAssets,
} from '../lib/supabase'