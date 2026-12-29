/**
 * 本地 SQLite 数据访问封装（原 Supabase 客户端已替换）
 * ------------------------------------------------------------
 * 架构：
 *   浏览器 ──fetch──> Vite 代理(/api、/storage) ──> Express(8787) ──> better-sqlite3
 *   - 数据库：项目根目录 po-knowledge-base.db
 *   - 数据 API：/api/db/:table/{query|insert|update|delete|upsert}
 *   - 认证 API：/api/auth/{signup|signin|signout|user|update|reset-password}
 *   - 文件存储：/api/storage/{upload|remove} + /storage/attachments/<path>
 *
 * 导出函数名与返回值结构保持与原 Supabase 版完全一致，App.jsx / Sidebar.jsx 等无需改动。
 */
export const BUCKET_NAME = import.meta.env.VITE_STORAGE_BUCKET?.trim() || 'attachments'

// 本地 SQLite 模式始终视为「已配置」
export const isSupabaseConfigured = true

// ---- 请求层熔断（本地开发保持 8s 快速超时；公网放宽以兼容 Render 冷启动/跨境链路抖动） ----
const IS_LOCAL_DEV = typeof window !== 'undefined'
  && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname)
const REQUEST_TIMEOUT_MS = IS_LOCAL_DEV ? 8000 : 45000
const activeRequests = new Set()

export function abortAllRequests() {
  for (const ctrl of activeRequests) {
    try { ctrl.abort() } catch {}
  }
  activeRequests.clear()
}

// 写操作超时：insert/update/upsert/delete 提交后不能像查询一样被 8s 超时误杀；公网再放宽覆盖冷启动
const WRITE_TIMEOUT_MS = IS_LOCAL_DEV ? 30000 : 60000
// 认证请求超时：公网后端（Render）空闲休眠后首次冷启动可能超过 8s，登录/注册/找回密码需放宽等待并跳过全局中止
const AUTH_TIMEOUT_MS = 60000

function fetchWithTimeout(input, init = {}, { timeoutMs = REQUEST_TIMEOUT_MS, skipGlobalAbort = false } = {}) {
  const controller = new AbortController()
  const upstream = init.signal
  const onUpstreamAbort = () => controller.abort()
  if (upstream) {
    if (upstream.aborted) controller.abort()
    else upstream.addEventListener('abort', onUpstreamAbort, { once: true })
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  // 写操作不登记进 activeRequests：切后台的 abortAllRequests() 不应该取消已提交的写入
  if (!skipGlobalAbort) activeRequests.add(controller)
  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer)
    activeRequests.delete(controller)
    if (upstream) upstream.removeEventListener('abort', onUpstreamAbort)
  })
}

async function apiJson(url, { method = 'GET', body, token, timeoutMs, skipGlobalAbort = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const resp = await fetchWithTimeout(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }, { timeoutMs, skipGlobalAbort })
  let data = null
  try { data = await resp.json() } catch {}
  if (!resp.ok) {
    // 登录态失效：清空本地会话并通知 App 回登录页
    if (resp.status === 401) {
      try {
        setLocalAuth(null, null)
        emitAuth('SIGNED_OUT', null)
      } catch {}
    }
    const err = new Error(data?.error || `请求失败（${resp.status}）`)
    err.status = resp.status
    throw err
  }
  return data
}

// ============ 多端知识库平台 ============
let currentPlatform = 'B端'
let currentWorkspaceId: string | null = null
export function setPlatform(p) {
  currentPlatform = p || 'B端'
}
export function getPlatform() {
  return currentPlatform
}
export function setCurrentWorkspaceId(id) {
  currentWorkspaceId = id || null
}
export function getCurrentWorkspaceId() {
  return currentWorkspaceId
}

export function isColumnNotExistError(err) {
  return /column .*does not exist|PGRST204|no such column/i.test(err?.message || '')
}

export async function queryWithPlatformFallback(qBuilder) {
  let { data, error } = await qBuilder(true)
  if (error && isColumnNotExistError(error)) {
    const retry = await qBuilder(false)
    data = retry.data
    error = retry.error
  }
  return { data, error }
}

function friendlyError(err, fallback = '操作失败') {
  const msg = err?.message || err?.error_description || ''
  if (err?.name === 'AbortError' || /fetch failed|Failed to fetch|NetworkError|Network Error|aborted|abort|timeout/i.test(msg)) {
    return IS_LOCAL_DEV
      ? '本地服务请求失败：请确认已启动后端 npm run server（http://localhost:8787）'
      : '服务响应超时或网络波动，请稍后重试（首次访问需等待云端服务唤醒）'
  }
  return `${fallback}：${msg || '未知错误'}`
}

// 页面跳转 / HMR 热更新 / 切后台会主动中止在途请求（AbortError 或 net::ERR_ABORTED），
// 属于正常现象：识别出来后可跳过「接口错误」级别的日志，避免控制台被误导性 TypeError 刷屏。
export function isAbortedRequestError(err) {
  if (!err) return false
  const msg = String(err?.message || err?.error_description || '')
  return err?.name === 'AbortError' || /failed to fetch|networkerror|network error|aborted|abort/i.test(msg)
}

// ============ 极简本地「查询构造器」 ============
// 对齐原 PostgREST 链式调用语义：.from(table).select(...).eq(...).in(...).or(...).order(...).limit(...).single()/.maybeSingle()
// 以及 .insert()/.update()/.upsert()/.delete() + .select()/.single()
class LocalQuery {
  constructor(table, mode, payload = null, opts = {}) {
    this.table = table
    this.mode = mode // select | insert | update | delete | upsert
    this.payload = payload
    this.opts = opts
    this.filters = []
    this.orExpr = null
    this.orders = []
    this.limitVal = null
    this.offsetVal = null
    this.selectCols = '*'
    this.wantCount = false
    this.wantHead = false
    this.wantRows = false
    this.singleMode = null // 'single' | 'maybe'
    this.onConflict = 'id'
  }

  select(cols = '*', opts = {}) {
    this.selectCols = cols || '*'
    if (opts && opts.count === 'exact') this.wantCount = true
    if (opts && opts.head) this.wantHead = true
    if (this.mode !== 'select') this.wantRows = true
    return this
  }

  insert(rows) { this.mode = 'insert'; this.payload = rows; return this }
  update(values) { this.mode = 'update'; this.payload = values; return this }
  upsert(rows, opts = {}) { this.mode = 'upsert'; this.payload = rows; this.onConflict = opts.onConflict || 'id'; return this }
  delete() { this.mode = 'delete'; return this }

  eq(column, value) { this.filters.push({ op: 'eq', column, value }); return this }
  neq(column, value) { this.filters.push({ op: 'neq', column, value }); return this }
  gt(column, value) { this.filters.push({ op: 'gt', column, value }); return this }
  gte(column, value) { this.filters.push({ op: 'gte', column, value }); return this }
  lt(column, value) { this.filters.push({ op: 'lt', column, value }); return this }
  lte(column, value) { this.filters.push({ op: 'lte', column, value }); return this }
  in(column, values) { this.filters.push({ op: 'in', column, value: values }); return this }
  is(column, value) { this.filters.push({ op: 'is', column, value }); return this }
  or(expr) { this.orExpr = expr; return this }
  order(column, opts = {}) { this.orders.push({ column, ascending: opts.ascending !== false }); return this }
  limit(n) { this.limitVal = n; return this }
  range(from, to) { this.offsetVal = from; this.limitVal = to - from + 1; return this }
  single() { this.singleMode = 'single'; return this }
  maybeSingle() { this.singleMode = 'maybe'; return this }

  async run() {
    const token = getToken()
    // ===== 调试日志：打印实际执行的查询参数（仅 SELECT，临时排查用） =====
    if (this.mode === 'select') {
      console.log('[SQL]', {
        table: this.table,
        filters: this.filters,
        or: this.orExpr,
        order: this.orders,
        select: this.selectCols,
        limit: this.limitVal,
        offset: this.offsetVal,
        count: this.wantCount,
      })
    }
    try {
      if (this.mode === 'select') {
        const body = {
          filters: this.filters,
          or: this.orExpr,
          order: this.orders,
          limit: this.limitVal,
          offset: this.offsetVal,
          select: this.selectCols,
          count: this.wantCount,
          head: this.wantHead,
        }
        const res = await apiJson(`/api/db/${this.table}/query`, { method: 'POST', body, token })
        let rows = res.rows || []
        if (this.singleMode) {
          if (rows.length === 0) {
            if (this.singleMode === 'single') return { data: null, error: { message: '未找到记录' }, count: res.count ?? null }
            return { data: null, error: null, count: res.count ?? null }
          }
          return { data: rows[0], error: null, count: res.count ?? null }
        }
        return { data: rows, error: null, count: res.count ?? null }
      }

      if (this.mode === 'insert') {
        const res = await apiJson(`/api/db/${this.table}/insert`, { method: 'POST', body: { rows: this.payload }, token, skipGlobalAbort: true, timeoutMs: WRITE_TIMEOUT_MS })
        return this._wrapMutation(res.rows || [])
      }
      if (this.mode === 'update') {
        const res = await apiJson(`/api/db/${this.table}/update`, {
          method: 'POST', body: { values: this.payload, filters: this.filters, or: this.orExpr }, token, skipGlobalAbort: true, timeoutMs: WRITE_TIMEOUT_MS,
        })
        return this._wrapMutation(res.rows || [])
      }
      if (this.mode === 'upsert') {
        const res = await apiJson(`/api/db/${this.table}/upsert`, {
          method: 'POST', body: { rows: this.payload, onConflict: this.onConflict }, token, skipGlobalAbort: true, timeoutMs: WRITE_TIMEOUT_MS,
        })
        return this._wrapMutation(res.rows || [])
      }
      if (this.mode === 'delete') {
        const res = await apiJson(`/api/db/${this.table}/delete`, {
          method: 'POST', body: { filters: this.filters, or: this.orExpr }, token, skipGlobalAbort: true, timeoutMs: WRITE_TIMEOUT_MS,
        })
        return this._wrapMutation(res.rows || [])
      }
      return { data: null, error: null }
    } catch (e) {
      return { data: null, error: e, count: null }
    }
  }

  _wrapMutation(rows) {
    if (this.singleMode) {
      if (rows.length === 0) {
        if (this.singleMode === 'single') return { data: null, error: { message: '未找到记录' }, count: null }
        return { data: null, error: null, count: null }
      }
      return { data: rows[0], error: null, count: null }
    }
    if (this.wantRows) return { data: rows, error: null, count: null }
    return { data: null, error: null, count: null }
  }

  // 让 LocalQuery 可 await（thenable）
  then(resolve, reject) {
    return this.run().then(resolve, reject)
  }
}

// ============ 本地认证（替代 supabase.auth） ============
const TOKEN_KEY = 'kb_local_auth_token'
const USER_KEY = 'kb_local_auth_user'
const authListeners = new Set()

function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}
// 供组件复用：预览 <img>/<iframe>、流式接口需自行携带 token
export function getAuthToken() {
  return getToken()
}
function setLocalAuth(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
    else localStorage.removeItem(USER_KEY)
  } catch {}
}
function readLocalUser() {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}
function emitAuth(event, session) {
  for (const cb of authListeners) {
    try { cb(event, session) } catch {}
  }
}
function makeSession(user, token) {
  return { access_token: token, token_type: 'bearer', user }
}

function friendlyAuthError(err) {
  const msg = err?.message || ''
  if (/already registered|already been registered/i.test(msg)) return '该邮箱已被注册，请直接登录'
  if (/password should be at least|at least \d+ characters|must be at least \d+ characters/i.test(msg)) return '密码太短，至少需要 6 个字符'
  if (/invalid login credentials/i.test(msg)) return '邮箱或密码错误'
  if (/user not found/i.test(msg)) return '该邮箱尚未注册'
  if (/valid email|invalid email|Invalid email/i.test(msg)) return '请输入有效的邮箱地址'
  if (err?.name === 'AbortError' || /signal is aborted|aborted|abort|timeout/i.test(msg)) return '服务正在唤醒或网络较慢，请稍候重试'
  return `认证失败：${msg || '未知错误'}`
}

export async function signUpUser(email, password, name, options = {}) {
  try {
    const data = await apiJson('/api/auth/signup', { method: 'POST', body: { email, password, name }, timeoutMs: AUTH_TIMEOUT_MS, skipGlobalAbort: true })
    if (options.autoLogin !== false) {
      setLocalAuth(data.session?.access_token, data.user)
      emitAuth('SIGNED_IN', data.session)
    }
    return data
  } catch (e) {
    throw new Error(friendlyAuthError(e))
  }
}

export async function signInUser(email, password) {
  try {
    const data = await apiJson('/api/auth/signin', { method: 'POST', body: { email, password }, timeoutMs: AUTH_TIMEOUT_MS, skipGlobalAbort: true })
    setLocalAuth(data.session?.access_token, data.user)
    emitAuth('SIGNED_IN', data.session)
    return data
  } catch (e) {
    throw new Error(friendlyAuthError(e))
  }
}

export async function signOutUser() {
  const token = getToken()
  try {
    await apiJson('/api/auth/signout', { method: 'POST', body: {}, token })
  } catch {}
  setLocalAuth(null, null)
  emitAuth('SIGNED_OUT', null)
}

export async function getCurrentSession() {
  const token = getToken()
  let user = readLocalUser()
  if (!token || !user) return null
  // 每次页面加载都以 /api/auth/user 的返回为准刷新本地用户（含最新 menus），
  // 失败时才回落本地快照，避免菜单权限修改后仍使用旧缓存导致权限不生效
  try {
    const data = await apiJson('/api/auth/user', { token })
    if (!data?.user) return null
    user = data.user
    setLocalAuth(token, user)
  } catch {
    if (user.role === undefined || !Array.isArray(user.menus) || user.role === 'admin') return null
  }
  return makeSession(user, token)
}

export function onAuthStateChange(cb) {
  authListeners.add(cb)
  return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } }
}

export async function resetPasswordForEmail(email) {
  try {
    await apiJson('/api/auth/reset-password', { method: 'POST', body: { email }, timeoutMs: AUTH_TIMEOUT_MS, skipGlobalAbort: true })
  } catch (e) {
    throw new Error(friendlyAuthError(e))
  }
}

export async function updateUserProfile({ name }) {
  const token = getToken()
  try {
    const data = await apiJson('/api/auth/update', { method: 'POST', body: { name }, token })
    setLocalAuth(token, data.user)
    emitAuth('USER_UPDATED', makeSession(data.user, token))
    return data.user
  } catch (e) {
    throw new Error(friendlyAuthError(e))
  }
}

// ============================================================
// 管理员：用户管理（预置账号 + 白名单登录）
// 仅 role=admin 可调用；非管理员后端返回 403
// ============================================================
export async function adminListUsers() {
  const data = await apiJson('/api/admin/users', { token: getToken() })
  return data.users || []
}

export async function adminCreateUser({ email, password, name, role }) {
  const data = await apiJson('/api/admin/users', {
    method: 'POST',
    body: { email, password, name, role },
    token: getToken(),
  })
  return data.user
}

export async function adminUpdateUser(id, { email, name, role }) {
  const data = await apiJson(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: { email, name, role },
    token: getToken(),
  })
  return data.user
}

export async function adminResetUserPassword(id, password) {
  const data = await apiJson(`/api/admin/users/${encodeURIComponent(id)}/password`, {
    method: 'POST',
    body: { password },
    token: getToken(),
  })
  return data.user
}

export async function adminSetUserActive(id, isActive) {
  const data = await apiJson(`/api/admin/users/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: { is_active: isActive },
    token: getToken(),
  })
  return data.user
}

export async function adminDeleteUser(id) {
  return apiJson(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token: getToken(),
  })
}

// ============================================================
// 角色菜单权限配置（仅系统管理员）
// ============================================================
export async function adminGetMenuPermissions() {
  return apiJson('/api/admin/menus', { token: getToken() })
}

export async function adminUpdateRoleMenus(role, menus) {
  const token = getToken()
  const data = await apiJson('/api/admin/menus', {
    method: 'PUT',
    body: { role, menus },
    token,
    skipGlobalAbort: true,
    timeoutMs: WRITE_TIMEOUT_MS,
  })
  // 保存成功后同步刷新本地用户缓存（含最新 menus），并通知监听者，让当前会话立即生效
  try {
    const latest = await apiJson('/api/auth/user', { token })
    if (latest?.user) {
      setLocalAuth(token, latest.user)
      emitAuth('USER_UPDATED', makeSession(latest.user, token))
    }
  } catch {}
  return data
}

// ============================================================
// 内容移动 / 复制到我的空间
// ============================================================
async function kbMovePost(path, payload) {
  return apiJson(path, {
    method: 'POST',
    body: payload || {},
    token: getToken(),
    skipGlobalAbort: true,
    timeoutMs: WRITE_TIMEOUT_MS,
  })
}

export async function moveKbArticle(payload) { return kbMovePost('/api/kb/move/article', payload) }
export async function moveKbResource(payload) { return kbMovePost('/api/kb/move/resource', payload) }
export async function moveKbTopic(payload) { return kbMovePost('/api/kb/move/topic', payload) }
export async function moveKbAttachment(payload) { return kbMovePost('/api/kb/move/attachment', payload) }
export async function copyKbContent(payload) { return kbMovePost('/api/kb/copy', payload) }

// ============================================================
// 帮助中心（kb_help_articles）
// 读：所有登录用户；写：仅管理员（后端 requireAdmin 校验）
// ============================================================
export async function fetchHelpArticles() {
  const data = await apiJson('/api/help/articles', { token: getToken() })
  return data.articles || []
}

// 管理员：获取全部帮助模块（含未发布）
export async function fetchAdminHelpArticles() {
  const data = await apiJson('/api/admin/help/articles', { token: getToken() })
  return data.articles || []
}

export async function saveHelpArticle(payload) {
  const data = await apiJson('/api/admin/help/articles', {
    method: 'POST',
    body: payload,
    token: getToken(),
  })
  return data.article
}

// 管理员：删除帮助模块（含其中条目）
export async function deleteHelpArticle(moduleKey) {
  await apiJson(`/api/admin/help/articles/${encodeURIComponent(moduleKey)}`, {
    method: 'DELETE',
    token: getToken(),
  })
}

// ============================================================
// 知识库模板（kb_templates / kb_template_usages）
// 读：所有登录用户；写：仅管理员（后端 requireAdmin 校验）
// ============================================================
export async function fetchKbTemplates() {
  const data = await apiJson('/api/templates', { token: getToken() })
  return data.templates || []
}

export async function recordTemplateUsage({ templateKey, workspaceId, action } = {}) {
  await apiJson('/api/templates/usage', {
    method: 'POST',
    body: { templateKey, workspaceId, action },
    token: getToken(),
    skipGlobalAbort: true,
  })
}

export async function adminListTemplates() {
  const data = await apiJson('/api/admin/templates', { token: getToken() })
  return data.templates || []
}

export async function adminCreateTemplate(payload) {
  const data = await apiJson('/api/admin/templates', {
    method: 'POST',
    body: payload,
    token: getToken(),
  })
  return data.template
}

export async function adminUpdateTemplate(templateKey, patch) {
  const data = await apiJson(`/api/admin/templates/${encodeURIComponent(templateKey)}`, {
    method: 'POST',
    body: patch,
    token: getToken(),
  })
  return data.template
}

export async function adminSetTemplateActive(templateKey, isActive) {
  const data = await apiJson(`/api/admin/templates/${encodeURIComponent(templateKey)}/status`, {
    method: 'POST',
    body: { isActive },
    token: getToken(),
  })
  return data.template
}

export async function adminDeleteTemplate(templateKey) {
  const data = await apiJson(`/api/admin/templates/${encodeURIComponent(templateKey)}`, {
    method: 'DELETE',
    token: getToken(),
  })
  return data
}

// ============================================================
// Auth 后端切换开关（local / supabase）
// 当前默认 local：本地 SQLite 认证（kb_users 表）。
// 迁移到线上 Supabase 时，把 AUTH_BACKEND 改为 'supabase'，
// 所有 getCurrentUserId / signIn / signUp 等调用会自动切换到 Supabase Auth。
// ============================================================
export const AUTH_BACKEND = (() => {
  try {
    return (import.meta.env.VITE_AUTH_BACKEND || 'local').toLowerCase()
  } catch {
    return 'local'
  }
})()

// 判断当前是否走 Supabase Auth（用于路由层分支）
export function isSupabaseAuth() {
  return AUTH_BACKEND === 'supabase'
}

// 统一用户 ID 格式：本地为 hex(32)，线上为 UUID。
// 迁移时若需要校验格式，用此 helper。
export function isUuid(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
}

export async function getCurrentUserId() {
  if (AUTH_BACKEND === 'supabase') {
    // 迁移到线上后：从 Supabase Auth session 取 user.id（标准 UUID）
    // const { data: { user } } = await supabase.auth.getUser()
    // return user?.id ?? null
    return null // 骨架：尚未接入 @supabase/supabase-js
  }
  const user = readLocalUser()
  return user?.id ?? null
}

// ============ Storage（本地文件存储，委托给 fileService） ============
// 为保持向后兼容，此处 re-export fileService 的实现，新代码请直接从 fileService 导入

export async function uploadFile(path, file) {
  const { uploadFile: doUpload } = await import('../services/fileService')
  return doUpload(path, file)
}

export async function removeFile(path) {
  const { deleteFile } = await import('../services/fileService')
  return deleteFile(path)
}

// ============ 回收站彻底删除后：静默清理本地物理文件 ============
const STORAGE_CLEANUP_KEY = 'kb_storage_cleanup_last_run'
const STORAGE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000

export async function runQueuedStorageCleanup() {
  try {
    const now = Date.now()
    const last = Number(localStorage.getItem(STORAGE_CLEANUP_KEY) || 0)
    if (last && now - last < STORAGE_CLEANUP_INTERVAL_MS) return
    localStorage.setItem(STORAGE_CLEANUP_KEY, String(now))

    const { data: rows } = await local.from('kb_storage_purge_queue')
      .select('id, storage_path')
      .is('purged_at', null)
      .order('id', { ascending: true })
      .limit(50)
    if (!rows?.length) return

    for (const row of rows) {
      const path = (row.storage_path || '').replace(/^\/+/, '')
      if (!path) {
        await local.from('kb_storage_purge_queue').update({ purged_at: new Date().toISOString() }).eq('id', row.id)
        continue
      }
      const { ok } = await removeFile(path)
      if (!ok) continue
      await local.from('kb_storage_purge_queue').update({ purged_at: new Date().toISOString() }).eq('id', row.id)
    }
  } catch (err) {
    console.warn('[storage-cleanup] skipped:', err?.message)
  }
}

// 本地查询入口（替代原 supabase 客户端）
const local = {
  from: (table) => new LocalQuery(table, 'select'),
}

// ============ articles（旧版正文表） ============

export async function fetchArticles(stageNo, topicNo) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  let q = local.from('articles').select('*').eq('user_id', uid).order('updated_at', { ascending: false })
  if (stageNo !== undefined) q = q.eq('stage_no', stageNo)
  if (topicNo !== undefined) q = q.eq('topic_no', topicNo)
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error, '加载正文失败'))
  return data || []
}

export async function insertArticle(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('articles').insert({ ...payload, user_id: uid }).select().single()
  if (error) throw new Error(friendlyError(error, '新增正文失败'))
  return data
}

export async function updateArticle(id, payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('articles')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新正文失败'))
  return data
}

export async function deleteArticle(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  try {
    const { data: atts } = await local.from('article_attachments').select('object_path').eq('article_id', id).eq('user_id', uid)
    if (atts?.length) {
      await apiJson('/api/storage/remove', { method: 'POST', body: { paths: atts.map((a) => a.object_path) }, token: getToken() })
    }
  } catch { /* 忽略 */ }
  const { error } = await local.from('articles').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除正文失败'))
}

// ============ article_attachments ============

export async function fetchAttachments(articleId) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('article_attachments').select('*')
    .eq('article_id', articleId).eq('user_id', uid)
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
  if (error) return []
  return data || []
}

export async function insertAttachment(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('article_attachments').insert({
    ...payload,
    user_id: uid,
    owner_id: uid,
    workspace_id: currentWorkspaceId,
  }).select().single()
  if (error) throw new Error(friendlyError(error, '保存附件失败'))
  return data
}

// 回填解析正文（重试解析用）
export async function updateAttachment(id, patch) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('article_attachments')
    .update({ ...patch }).eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新附件失败'))
  return data
}

// 软删除：仅置 is_deleted，Storage 文件保留，便于回收站恢复
export async function deleteAttachment(id, objectPath) {
  const uid = await getCurrentUserId()
  if (!uid) return
  await local.from('article_attachments')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', uid)
  // objectPath 保留参数以兼容旧调用；软删除不动物理文件
  void objectPath
}

// ============ kb_entries ============

export async function fetchKbEntries(entryType) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_entries').select('*')
    .eq('entry_type', entryType).eq('user_id', uid).order('updated_at', { ascending: false })
  if (error) return []
  return data || []
}

export async function insertKbEntry(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_entries').insert({ ...payload, user_id: uid }).select().single()
  if (error) throw new Error(friendlyError(error, '新增失败'))
  return data
}

export async function updateKbEntry(id, payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_entries')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新失败'))
  return data
}

export async function deleteKbEntry(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await local.from('kb_entries').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除失败'))
}

// ============ kb_tree_nodes ============

// 按 platform 关联（platform 存的是工作空间名称，如「B端知识库」）。
// 注意：kb_tree_nodes 已回填 workspace_id，但为了与既有数据兼容，
// 这里仍然优先用 platform 字符串精确匹配，避免某些历史行 workspace_id 为空时查不到。
export async function fetchTreeNodes(platform = currentPlatform, workspaceId = null) {
  const uid = await getCurrentUserId()
  console.log('[fetchTreeNodes] 入参:', { uid, platform, workspaceId })
  if (!uid) return []
  // 始终用 platform 精确匹配（不再用 workspace_id 过滤）
  const { data, error } = await local.from('kb_tree_nodes').select('*')
    .eq('user_id', uid).eq('platform', platform).eq('is_deleted', false)
    .order('sort_order', { ascending: true }).order('created_at', { ascending: true })
  if (error) {
    // 页面重载 / HMR 热更新 / 切后台导致的中断属正常现象，不打印成接口错误
    if (isAbortedRequestError(error)) return []
    console.error('[fetchTreeNodes]', error)
    return []
  }
  console.log('[fetchTreeNodes] 结果行数:', data?.length || 0, data?.map((n) => ({ name: n.name, parent_id: n.parent_id, platform: n.platform })))
  return data || []
}

export async function fetchDeletedNodes() {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_tree_nodes').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('is_deleted', true).order('deleted_at', { ascending: false })
  if (error) return []
  return data || []
}

export async function insertTreeNode(payload, platform = null) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { workspaceId, ...rest } = payload
  const wsId = workspaceId || null
  // platform 默认取当前端；显式传入时用于「刚创建、尚未切换完成」的工作空间，避免节点写到旧端
  const { data, error } = await local.from('kb_tree_nodes')
    .insert({ ...rest, platform: platform || currentPlatform, workspace_id: wsId || currentWorkspaceId, user_id: uid, owner_id: uid }).select().single()
  if (error) throw new Error(friendlyError(error, '新增节点失败'))
  return data
}

export async function updateTreeNode(id, payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_tree_nodes')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新节点失败'))
  return data
}

export async function softDeleteTreeNode(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const allNodes = await fetchTreeNodes()
  const toDelete = new Set([id])
  let changed = true
  while (changed) {
    changed = false
    for (const n of allNodes) {
      if (n.parent_id && toDelete.has(n.parent_id) && !toDelete.has(n.id)) {
        toDelete.add(n.id)
        changed = true
      }
    }
  }
  const nodeIds = [...toDelete]
  const nowIso = new Date().toISOString()
  const { error: resErr } = await local.from('kb_stage_resources')
    .update({ is_deleted: true, deleted_at: nowIso }).in('stage_no', nodeIds).eq('user_id', uid)
  if (resErr) console.warn('[softDeleteTreeNode] 级联软删除 kb_stage_resources 失败：', resErr.message)
  const { error } = await local.from('kb_tree_nodes')
    .update({ is_deleted: true, deleted_at: nowIso }).in('id', nodeIds).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除节点失败'))
}

export async function restoreTreeNode(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error: resErr } = await local.from('kb_stage_resources')
    .update({ is_deleted: false, deleted_at: null }).eq('stage_no', id).eq('user_id', uid).eq('is_deleted', true)
  if (resErr) console.warn('[restoreTreeNode] 级联恢复 kb_stage_resources 失败：', resErr.message)
  const { error } = await local.from('kb_tree_nodes')
    .update({ is_deleted: false, deleted_at: null }).eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '恢复节点失败'))
}

export async function purgeTreeNode(id) {
  const uid = await getCurrentUserId()
  if (!uid) return
  const { data: record, error: fetchErr } = await local.from('kb_tree_nodes')
    .select('id, is_deleted').eq('id', id).eq('user_id', uid).single()
  if (fetchErr || !record) {
    console.warn('[kb_tree_nodes purge] 记录不存在或查询失败，已跳过：', fetchErr?.message)
    return
  }
  if (record.is_deleted !== true) {
    console.warn('[kb_tree_nodes purge] 记录未处于已删除状态（is_deleted != true），已阻止彻底删除')
    return
  }
  const { error } = await local.from('kb_tree_nodes').delete().eq('id', id).eq('is_deleted', true).eq('user_id', uid)
  if (error) console.warn('[kb_tree_nodes purge]', error.message)
}

// ============ kb_articles ============

export async function fetchArticleById(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_articles').select('*')
    .eq('id', id).eq('user_id', uid).eq('platform', currentPlatform).single()
  if (error) throw new Error(friendlyError(error, '加载文章失败'))
  return data
}

export async function fetchArticlesByTopic(topicId) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  let q = local.from('kb_articles').select('id, title, summary, tags, word_count, updated_at')
    .eq('user_id', uid).eq('platform', currentPlatform).order('updated_at', { ascending: false })
  if (topicId) q = q.eq('topic_id', topicId)
  const { data, error } = await q
  if (error) return []
  return data || []
}

function mapKbArticlePayload(payload) {
  if (!payload) return {}
  const out = {}
  if (payload.topicId !== undefined) out.topic_id = payload.topicId
  if (payload.wordCount !== undefined) out.word_count = payload.wordCount
  if (payload.attachmentPath !== undefined) out.attachment_path = payload.attachmentPath
  if (payload.attachmentUrl !== undefined) out.attachment_url = payload.attachmentUrl
  if (payload.attachmentName !== undefined) out.attachment_name = payload.attachmentName
  if (payload.aiConversationId !== undefined) out.ai_conversation_id = payload.aiConversationId
  const passthrough = [
    'title', 'summary', 'content', 'tags',
    'topic_id', 'word_count',
    'attachment_path', 'attachment_url', 'attachment_name',
    'ai_conversation_id',
  ]
  for (const k of passthrough) {
    if (payload[k] !== undefined) out[k] = payload[k]
  }
  return out
}

export async function insertKbArticle(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const row = mapKbArticlePayload(payload)
  const { data, error } = await local.from('kb_articles')
    .insert({ ...row, platform: currentPlatform, workspace_id: currentWorkspaceId, user_id: uid, owner_id: uid, updated_at: new Date().toISOString() }).select().single()
  if (error) throw new Error(friendlyError(error, '新增文章失败'))
  return data
}

export async function updateKbArticle(id, payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const row = mapKbArticlePayload(payload)
  const { data, error } = await local.from('kb_articles')
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新文章失败'))
  return data
}

export async function deleteKbArticle(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await local.from('kb_articles').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除文章失败'))
}

export function htmlToPlainText(html) {
  if (!html) return ''
  const text = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
  return text.replace(/\s+/g, ' ').trim()
}

export function estimateReadTime(wordCount) {
  if (!wordCount || wordCount <= 0) return '1 分钟阅读'
  const minutes = Math.max(1, Math.round(wordCount / 300))
  return `${minutes} 分钟阅读`
}

// ============ 配套资源（kb_stage_resources） ============

export async function fetchStageResources(nodeId) {
  if (!nodeId) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_stage_resources').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('stage_no', nodeId).eq('is_deleted', false)
    .order('created_at', { ascending: false })
  if (error) return []
  return data ?? []
}

// 文本笔记（无原文件的资源）预览：只取正文，不碰文件字段
export async function fetchStageResourceText(id: string) {
  if (!id) return ''
  const { data, error } = await local.from('kb_stage_resources').select('id, search_text').eq('id', id).single()
  if (error) return ''
  return String(data?.search_text || '')
}

export async function fetchAllStageResources(workspaceId = null) {
  const uid = await getCurrentUserId()
  console.log('[fetchAllStageResources] 入参:', { uid, platform: currentPlatform, workspaceId })
  if (!uid) return []
  // 始终用 platform 精确匹配（与 fetchTreeNodes 保持一致）
  const { data: aliveNodes, error: nodeErr } = await local.from('kb_tree_nodes').select('id')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('is_deleted', false)
  if (nodeErr) {
    console.warn('[fetchAllStageResources] 拉取存活节点失败，降级返回空：', nodeErr.message)
    return []
  }
  const aliveNodeIds = (aliveNodes || []).map((n) => n.id)
  console.log('[fetchAllStageResources] 存活节点数:', aliveNodeIds.length)
  if (aliveNodeIds.length === 0) return []
  const { data, error } = await local.from('kb_stage_resources').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform)
    .or('is_deleted.is.null,is_deleted.eq.false')
    .in('stage_no', aliveNodeIds).order('created_at', { ascending: false })
  if (error) return []
  console.log('[fetchAllStageResources] 结果行数:', data?.length || 0)
  return data ?? []
}

export async function fetchDeletedStageResources() {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_stage_resources').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('is_deleted', true)
    .order('deleted_at', { ascending: false })
  if (error) return []
  return data ?? []
}

export async function insertStageResource(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const platform = payload.platform || currentPlatform
  const searchText = payload.searchText != null ? String(payload.searchText) : null
  console.log('[insertStageResource] 写入 kb_stage_resources:', {
    platform,
    user_id: uid,
    name: payload.name,
    file_name: payload.fileName,
    category: payload.category || '其他分类',
    file_type: payload.fileType,
    search_text_长度: searchText ? searchText.length : 0,
  })
  const { data, error } = await local.from('kb_stage_resources').insert({
    platform,
    user_id: uid,
    workspace_id: currentWorkspaceId,
    owner_id: uid,
    stage_no: payload.nodeId,
    name: payload.name,
    file_name: payload.fileName,
    file_type: payload.fileType,
    size: payload.size,
    file_url: payload.fileUrl || null,
    storage_path: payload.storagePath || null,
    category: payload.category || '其他分类',
    search_text: searchText,
    tags: payload.tags || null,
    ai_conversation_id: payload.aiConversationId || null,
  }).select().single()
  if (error) throw new Error(friendlyError(error, '上传资源失败'))
  return data
}

// 按 AI 会话 ID 查已绑定的文章与资源：同一会话后续存入默认追加到同一篇
export async function findConversationBinding(conversationId: string) {
  if (!conversationId) return null
  const uid = await getCurrentUserId()
  if (!uid) return null
  try {
    const { data: articles } = await local.from('kb_articles').select('*')
      .eq('user_id', uid).eq('platform', currentPlatform)
      .eq('ai_conversation_id', conversationId)
      .or('is_deleted.is.null,is_deleted.eq.false')
      .order('updated_at', { ascending: false }).limit(1)
    const { data: resources } = await local.from('kb_stage_resources').select('*')
      .eq('user_id', uid).eq('platform', currentPlatform)
      .eq('ai_conversation_id', conversationId)
      .or('is_deleted.is.null,is_deleted.eq.false')
      .order('created_at', { ascending: false }).limit(1)
    const article = (articles || [])[0] || null
    const resource = (resources || [])[0] || null
    if (!article && !resource) return null
    return { article, resource }
  } catch (err) {
    if (!isAbortedRequestError(err)) console.warn('[会话绑定] 查询失败:', err)
    return null
  }
}

// 更新已入库资源：只改正文 / 名称 / 分类 / 目录 / P0 标记，不动文件本身
export async function updateStageResource(id: string, payload: {
  name?: string
  category?: string
  nodeId?: string
  searchText?: string | null
  tags?: string | null
}) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const update: Record<string, unknown> = {}
  if (payload.name != null) update.name = payload.name
  if (payload.category != null) update.category = payload.category
  if (payload.nodeId != null) update.stage_no = payload.nodeId
  if (payload.searchText !== undefined) update.search_text = payload.searchText == null ? null : String(payload.searchText)
  if (payload.tags !== undefined) update.tags = payload.tags || null
  const { data, error } = await local
    .from('kb_stage_resources')
    .update(update)
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新资源失败'))
  return data
}

// ============ 入库重复检测（同一问题反复存入时避免堆重复条目 / 重复文章） ============

// 归一化：全角转半角、去「扩展建议：」前缀、合并空白、小写、去结尾标点
function normalizeDupKey(text) {
  return String(text || '')
    .replace(/\u3000/g, ' ')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/^扩展建议[:：]\s*/i, '')
    .replace(/[【】]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[。．.，,、；;：:!?！？"'“”‘’()（）\[\]\-\s]+$/, '')
}

// 问句相似：完全相同 / 互相包含（较短方 ≥ 8 字）/ 字符二元组 Jaccard ≥ 0.6
function isSimilarQuestion(a, b) {
  // 中文问句里空格不影响语义，比对时统一去掉，避免「如何做 P0 自查 / 如何做P0自查」被判成不同问题
  const squash = (s: string) => normalizeDupKey(s).replace(/\s+/g, '')
  const x = squash(a)
  const y = squash(b)
  if (!x || !y) return false
  if (x === y) return true
  if (x.length >= 8 && y.length >= 8 && (x.includes(y) || y.includes(x))) return true
  if (x.length < 6 || y.length < 6) return false
  const grams = (s: string) => {
    const set = new Set<string>()
    for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2))
    return set
  }
  const gx = grams(x)
  const gy = grams(y)
  if (!gx.size || !gy.size) return false
  let inter = 0
  gx.forEach((g) => { if (gy.has(g)) inter += 1 })
  return inter / (gx.size + gy.size - inter) >= 0.6
}

// 资源正文里取「【用户提问】」段，作为问句比对键
function extractResourceQuestion(searchText) {
  const hit = String(searchText || '').match(/【用户提问】\s*([\s\S]*?)(?:\n\s*\n|【|$)/)
  return hit ? hit[1] : ''
}

/**
 * 存入前查重：当前工作空间内「同名称」或「相似提问」的已有条目。
 * 只返回仍存在（未删除）的资源，并附带同名专题文章（替换时同步更新正文用）。
 */
export async function findDuplicateSaveTarget({ name, question, excludeResourceId = '' }) {
  const uid = await getCurrentUserId()
  if (!uid) return null
  const nameKey = normalizeDupKey(name)
  const questionKey = normalizeDupKey(question || name)
  if (!nameKey && !questionKey) return null
  try {
    const resources = (await fetchAllStageResources()) || []
    const alive = resources.filter((r) => r.id !== excludeResourceId)
    let resource = alive.find((r) => normalizeDupKey(r.name) === nameKey) || null
    let reason = resource ? 'sameName' : ''
    if (!resource && questionKey) {
      resource = alive.find((r) => isSimilarQuestion(
        extractResourceQuestion(r.search_text) || r.name,
        questionKey,
      )) || null
      if (resource) reason = 'similarQuestion'
    }
    if (!resource) return null

    // 同名专题文章：替换时只更新正文，不再新增一篇
    let article = null
    const { data: nodes } = await local.from('kb_tree_nodes').select('id')
      .eq('user_id', uid).eq('platform', currentPlatform).eq('is_deleted', false)
    const nodeIds = (nodes || []).map((n) => n.id)
    if (nodeIds.length > 0) {
      const { data: topics } = await local.from('kb_topics').select('id')
        .eq('user_id', uid).eq('platform', currentPlatform)
        .or('is_deleted.is.null,is_deleted.eq.false')
        .in('stage_id', nodeIds)
      const topicIds = (topics || []).map((t) => t.id)
      if (topicIds.length > 0) {
        const { data: articles } = await local.from('kb_articles')
          .select('id, title, topic_id, word_count, summary')
          .eq('user_id', uid).eq('platform', currentPlatform).in('topic_id', topicIds)
        const articleKey = normalizeDupKey(resource.name)
        article = (articles || []).find((a) => normalizeDupKey(a.title) === articleKey) || null
      }
    }
    return { reason, resource, article }
  } catch (err) {
    if (!isAbortedRequestError(err)) console.warn('[入库重复检测] 检测失败，按新条目继续:', err)
    return null
  }
}

// 图片扩展名（走 VLM 视觉理解，其余格式走本地解析）
const VLM_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']
const VLM_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

// File → 纯 base64（不含 data: 前缀），供后端 /api/ai/describe-image 使用
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
    reader.onload = () => {
      const s = String(reader.result || '')
      resolve(s.includes(',') ? s.slice(s.indexOf(',') + 1) : s)
    }
    reader.readAsDataURL(file)
  })
}

// 图片走 VLM 生成检索用描述；失败/未配置一律返回 ''（不阻断上传）
async function describeImageViaVlm(file: File, ext: string): Promise<string> {
  try {
    const base64 = await fileToBase64(file)
    const resp = await fetch('/api/ai/describe-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
      body: JSON.stringify({ base64, mimeType: VLM_MIME_BY_EXT[ext] || 'image/png' }),
    })
    if (!resp.ok) {
      console.warn('[extractResourceText] 图片理解接口返回异常，仅按文件名检索：', resp.status)
      return ''
    }
    const data = await resp.json()
    if (!data?.ok || !data?.text) {
      console.warn('[extractResourceText] 图片理解失败，仅按文件名检索：', data?.error || 'EMPTY_RESULT')
      return ''
    }
    return `[图片] ${String(data.text).trim()}`
  } catch (e: any) {
    console.warn('[extractResourceText] 图片理解调用失败，仅按文件名检索：', e?.message || e)
    return ''
  }
}

// 单文件正文抽取超时兜底：损坏/超大 PDF、PPT 不能把上传流程卡死
const EXTRACT_TIMEOUT_MS = 20000
function withExtractTimeout<T>(task: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} 正文抽取超时（${EXTRACT_TIMEOUT_MS / 1000} 秒）`)),
      EXTRACT_TIMEOUT_MS,
    )
    task.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (err) => { clearTimeout(timer); reject(err) },
    )
  })
}

// pptx 正文在 zip 包内的 ppt/slides/slideN.xml 的 <a:t> 节点里
function decodeXmlEntities(text: string): string {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&')
}

async function extractPptxText(file: File): Promise<string> {
  const mod: any = await import('jszip')
  const JSZip = mod.default || mod
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const numOf = (p: string, re: RegExp) => Number(p.match(re)?.[1] || 0)
  const slideNames = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => numOf(a, /slide(\d+)\.xml/) - numOf(b, /slide(\d+)\.xml/))
  // 备注页：讲者备注里的文字同样属于正文，一并提取
  const notesMap = new Map<number, string>()
  for (const p of Object.keys(zip.files)) {
    if (!/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(p)) continue
    const xml = await zip.files[p].async('string')
    const noteText = Array.from(String(xml).matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
      .map((m) => decodeXmlEntities(m[1])).join(' ').replace(/\s+/g, ' ').trim()
    if (noteText) notesMap.set(numOf(p, /notesSlide(\d+)\.xml/), noteText)
  }
  const chunks: string[] = []
  for (const name of slideNames) {
    const slideNo = numOf(name, /slide(\d+)\.xml/)
    const xml = await zip.files[name].async('string')
    const texts = Array.from(String(xml).matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map((m) => decodeXmlEntities(m[1]))
    const line = texts.join(' ').replace(/\s+/g, ' ').trim()
    const note = notesMap.get(slideNo) || ''
    if (line && note) chunks.push(`${line}\n备注：${note}`)
    else if (line) chunks.push(line)
    else if (note) chunks.push(`备注：${note}`)
  }
  return chunks.join('\n')
}

// PDF 逐页抽文本；扫描件没有文本层时返回空串，按「未解析正文」处理，不假装解析成功
// 同时统计总页数与无文本页数，供前端提示「部分页为扫描件、未 OCR」
async function extractPdfDetail(file: File): Promise<{ text: string; pages: number; emptyPages: number }> {
  const pdfjs: any = await import('pdfjs-dist')
  // @ts-ignore Vite 的 ?url 后缀由构建工具处理
  const workerMod: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  if (workerMod?.default) pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default
  const data = new Uint8Array(await file.arrayBuffer())
  const doc = await pdfjs.getDocument({ data }).promise
  const pages: string[] = []
  let emptyPages = 0
  const total = doc.numPages || 0
  try {
    for (let i = 1; i <= total; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const line = (content.items || [])
        .map((it: any) => (it && typeof it.str === 'string' ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (line) pages.push(line)
      else emptyPages += 1
    }
  } finally {
    try { await doc.destroy() } catch {}
  }
  return { text: pages.join('\n'), pages: total, emptyPages }
}

async function extractPdfText(file: File): Promise<string> {
  return (await extractPdfDetail(file)).text
}

// 工作簿 → 逐行纯文本（xlsx / xls / csv 共用）
function workbookToLines(XLSX: any, wb: any): string {
  const lines: string[] = []
  for (const sheetName of wb.SheetNames || []) {
    const ws = wb.Sheets[sheetName]
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
    const sheetLines: string[] = []
    for (const row of rows) {
      const line = (row || []).map((c) => (c == null ? '' : String(c))).join(' ').trim()
      if (line) sheetLines.push(line)
    }
    // 标注工作表名，避免多 sheet 内容混在一起无法区分
    if (sheetLines.length) lines.push(`[${sheetName}]`, ...sheetLines)
  }
  return lines.join('\n')
}

// csv 先按文本解码再交给 SheetJS：直接读 ArrayBuffer 会按 latin1 解析，中文变成乱码。
// 优先 UTF-8（含 BOM），非法 UTF-8 时回落 GBK（Excel 在中文 Windows 导出的常见编码）。
async function readCsvText(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '')
  } catch {
    try {
      return new TextDecoder('gbk').decode(buf)
    } catch {
      return new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '')
    }
  }
}

async function extractDocxText(file: File): Promise<string> {
  const mod = await import('mammoth')
  const mammoth = mod && (mod.extractRawText ? mod : mod.default || mod)
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
  return (result && (result.value ?? result)) || ''
}

// xls（BIFF）同样由 SheetJS 读取，无需额外依赖
async function extractSheetText(file: File): Promise<string> {
  const XLSX: any = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  return workbookToLines(XLSX, wb)
}

async function extractCsvText(file: File): Promise<string> {
  const XLSX: any = await import('xlsx')
  const wb = XLSX.read(await readCsvText(file), { type: 'string' })
  return workbookToLines(XLSX, wb)
}

// 抽取上传文件的正文/表格/纯文本，写入 kb_stage_resources.search_text，
// 让 AI 助手能按内容（而非仅文件名）检索到 docx/xlsx/xls/csv/md/txt/pdf/pptx/图片 附件。
// 所有解析分支统一 20s 超时兜底：超时/失败只影响正文索引，不阻断上传。
// 旧二进制格式（doc/ppt）不做解析，返回空串 → 仅作附件保存，前端标注「未解析正文」。
// 解析失败原因（供前端展示，不写库）：UNSUPPORTED_LEGACY / NO_TEXT_LAYER / TIMEOUT / VLM_UNAVAILABLE / PARSE_ERROR
export type ExtractFailReason = '' | 'UNSUPPORTED_LEGACY' | 'NO_TEXT_LAYER' | 'TIMEOUT' | 'VLM_UNAVAILABLE' | 'PARSE_ERROR'

// stats：pdf 的总页数 / 无文本页数，供前端提示「部分页未 OCR」；其他格式为空
export type ExtractStats = { pages?: number; emptyPages?: number }
export type ExtractResult = { text: string; ok: boolean; reason: ExtractFailReason; stats?: ExtractStats }

export async function extractResourceTextDetailed(file): Promise<ExtractResult> {
  const fail = (reason: ExtractFailReason): ExtractResult => ({ text: '', ok: false, reason })
  try {
    const name = file?.name || ''
    const ext = (name.split('.').pop() || '').toLowerCase()
    let text = ''
    let stats: ExtractStats | undefined
    if (ext === 'md' || ext === 'txt') text = await withExtractTimeout(file.text(), '文本')
    // 仅图片走 VLM（qwen3-vl-flash），文档仍走 mammoth / xlsx 本地解析
    else if (VLM_IMAGE_EXTS.includes(ext)) text = await describeImageViaVlm(file, ext)
    else if (ext === 'docx') text = await withExtractTimeout(extractDocxText(file), 'DOCX')
    else if (ext === 'xlsx' || ext === 'xls') text = await withExtractTimeout(extractSheetText(file), '表格')
    else if (ext === 'csv') text = await withExtractTimeout(extractCsvText(file), 'CSV')
    else if (ext === 'pdf') {
      const detail = await withExtractTimeout(extractPdfDetail(file), 'PDF')
      text = detail.text
      stats = { pages: detail.pages, emptyPages: detail.emptyPages }
    }
    else if (ext === 'pptx') text = await withExtractTimeout(extractPptxText(file), 'PPTX')
    // doc / ppt 等旧二进制格式：不解析正文，仅存附件
    else return fail('UNSUPPORTED_LEGACY')

    text = String(text || '').trim()
    if (text) return { text, ok: true, reason: '', stats }
    // 解析流程正常结束但结果为空：按格式区分真实原因，便于前端提示
    if (VLM_IMAGE_EXTS.includes(ext)) return { ...fail('VLM_UNAVAILABLE'), stats }
    if (ext === 'pdf') return { ...fail('NO_TEXT_LAYER'), stats }
    return { ...fail('PARSE_ERROR'), stats }
  } catch (e) {
    console.warn('[extractResourceText] 解析失败，跳过正文索引：', e?.message || e)
    return fail(String(e?.message || '').includes('超时') ? 'TIMEOUT' : 'PARSE_ERROR')
  }
}

// 兼容旧调用：只返回正文，失败为空串
export async function extractResourceText(file) {
  const result = await extractResourceTextDetailed(file)
  return result.text
}

export async function softDeleteStageResource(id) {
  if (!id) return { ok: false, error: '缺少资源 id' }
  const uid = await getCurrentUserId()
  if (!uid) return { ok: false, error: '登录已过期，请重新登录' }
  const { error } = await local.from('kb_stage_resources')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() }).eq('id', id).eq('user_id', uid)
  if (error) {
    console.warn('[kb_stage_resources softDelete]', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true, mode: 'soft' }
}

export async function restoreStageResource(id) {
  if (!id) return { ok: false, error: '缺少资源 id' }
  const uid = await getCurrentUserId()
  if (!uid) return { ok: false, error: '登录已过期，请重新登录' }
  const { error } = await local.from('kb_stage_resources')
    .update({ is_deleted: false, deleted_at: null }).eq('id', id).eq('user_id', uid)
  if (error) {
    console.warn('[kb_stage_resources restore]', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

export async function purgeStageResource(id, storagePath) {
  if (!id) return
  const uid = await getCurrentUserId()
  if (!uid) return
  const { data: record, error: fetchErr } = await local.from('kb_stage_resources')
    .select('id, is_deleted').eq('id', id).eq('user_id', uid).single()
  if (fetchErr || !record) {
    console.warn('[kb_stage_resources purge] 记录不存在或查询失败，已跳过：', fetchErr?.message)
    return
  }
  if (record.is_deleted !== true) {
    console.warn('[kb_stage_resources purge] 记录未处于已删除状态（is_deleted != true），已阻止彻底删除')
    return
  }
  if (storagePath) await removeFile(storagePath)
  const { error } = await local.from('kb_stage_resources').delete()
    .eq('id', id).eq('user_id', uid).eq('is_deleted', true)
  if (error) console.warn('[kb_stage_resources purge]', error.message)
}

// ============ kb_topics ============

export async function fetchTopicsByStage(stageId, platform = null) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_topics').select('*')
    .eq('user_id', uid).eq('platform', platform || currentPlatform).eq('stage_id', stageId).eq('is_deleted', false)
    .order('sort_order', { ascending: true })
  if (error) return []
  return data || []
}

export async function insertTopic(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_topics').insert({
    platform: payload.platform || currentPlatform,
    user_id: uid,
    workspace_id: currentWorkspaceId,
    owner_id: uid,
    title: payload.title,
    description: payload.description || null,
    stage_id: payload.stageId,
    article_count: payload.articleCount ?? 0,
    status: payload.status || '待补充',
    sort_order: payload.sortOrder ?? 999,
  }).select().single()
  if (error) throw new Error(friendlyError(error, '新增专题失败'))
  return data
}

export async function updateTopic(topicId, payload) {  const update = { updated_at: new Date().toISOString() }
  if (payload.title !== undefined) update.title = payload.title
  if (payload.description !== undefined) update.description = payload.description
  if (payload.status !== undefined) update.status = payload.status
  if (payload.articleCount !== undefined) update.article_count = payload.articleCount
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_topics').update(update)
    .eq('id', topicId).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新专题失败'))
  return data
}

// 按真实文章数重算并回写 kb_topics.article_count（幂等，不做 +1 累加，避免计数漂移）
export async function syncTopicArticleCount(topicId) {
  if (!topicId) return 0
  const uid = await getCurrentUserId()
  if (!uid) return 0
  const { data, error } = await local.from('kb_articles').select('id').eq('user_id', uid).eq('topic_id', topicId)
  if (error) return 0
  const count = (data || []).length
  try {
    await updateTopic(topicId, { articleCount: count })
  } catch (err) {
    console.warn('[syncTopicArticleCount] 回写计数失败:', err?.message || err)
  }
  return count
}

export async function softDeleteTopic(topicId) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error: updateErr } = await local.from('kb_topics')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() }).eq('id', topicId).eq('user_id', uid)
  if (!updateErr) return { ok: true, softDeleted: true }
  const { error: delErr } = await local.from('kb_topics').delete().eq('id', topicId).eq('user_id', uid)
  if (delErr) throw new Error(friendlyError(delErr, '删除专题失败'))
  return { ok: true, softDeleted: false }
}

export async function fetchArticlesByTopicId(topicId) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_articles').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('topic_id', topicId)
    .order('updated_at', { ascending: false })
  if (error) {
    console.warn('[kb_articles fetch]', error.message)
    return []
  }
  return data || []
}

export async function fetchStageStats(stageId) {
  const fallback = { topicCount: 0, articleCount: 0, resourceCount: 0, tagCounts: {} }
  if (!stageId) return fallback
  const uid = await getCurrentUserId()
  if (!uid) return fallback
  let topicCount = 0
  let articleCount = 0
  let resourceCount = 0
  const tagCounts = {}
  try {
    const { data: topics } = await local.from('kb_topics').select('id')
      .eq('user_id', uid).eq('stage_id', stageId).eq('platform', currentPlatform)
      .or('is_deleted.is.null,is_deleted.eq.false')
    const topicIds = (topics || []).map((t) => t.id)
    topicCount = topicIds.length

    if (topicIds.length > 0) {
      const { data: articles } = await local.from('kb_articles').select('tags')
        .eq('user_id', uid).eq('platform', currentPlatform).in('topic_id', topicIds)
      articleCount = articles?.length || 0
      const LEVEL_RE = /^P([0-3])$/i
      ;(articles || []).forEach((a) => {
        const tags = a.tags
        let tagList = []
        if (Array.isArray(tags)) tagList = tags
        else if (typeof tags === 'string' && tags.trim()) tagList = tags.split(/[,，\s]+/)
        tagList.forEach((tag) => {
          if (!tag) return
          const t = tag.trim().toUpperCase()
          if (LEVEL_RE.test(t)) tagCounts[t] = (tagCounts[t] || 0) + 1
        })
      })
    }

    const { data: resources } = await local.from('kb_stage_resources').select('id')
      .eq('user_id', uid).eq('stage_no', stageId).eq('platform', currentPlatform)
      .or('is_deleted.is.null,is_deleted.eq.false')
    resourceCount = resources?.length || 0
  } catch (e) {
    console.warn('[fetchStageStats]', e.message)
  }
  return { topicCount, articleCount, resourceCount, tagCounts }
}

export async function fetchNodeBadges(nodeIds, platform = currentPlatform) {
  if (!Array.isArray(nodeIds) || nodeIds.length === 0) return {}
  const uid = await getCurrentUserId()
  if (!uid) return {}
  const result = {}
  nodeIds.forEach((id) => (result[id] = { articleCount: 0, resourceCount: 0 }))

  const topicsByNode = {}
  try {
    const { data: topics } = await local.from('kb_topics').select('id, stage_id')
      .eq('user_id', uid).eq('platform', platform).in('stage_id', nodeIds)
      .or('is_deleted.is.null,is_deleted.eq.false')
    ;(topics || []).forEach((t) => {
      if (!topicsByNode[t.stage_id]) topicsByNode[t.stage_id] = []
      topicsByNode[t.stage_id].push(t.id)
    })
  } catch (e) {
    console.warn('[fetchNodeBadges topics]', e.message)
  }

  const allTopicIds = Object.values(topicsByNode).flat()
  if (allTopicIds.length > 0) {
    try {
      const { data: articles } = await local.from('kb_articles').select('topic_id')
        .eq('user_id', uid).eq('platform', platform).in('topic_id', allTopicIds)
      const topicToNode = {}
      Object.entries(topicsByNode).forEach(([nodeId, tids]) => tids.forEach((tid) => (topicToNode[tid] = nodeId)))
      ;(articles || []).forEach((a) => {
        const nodeId = topicToNode[a.topic_id]
        if (nodeId) result[nodeId].articleCount += 1
      })
    } catch (e) {
      console.warn('[fetchNodeBadges articles]', e.message)
    }
  }

  try {
    const { data: resources } = await local.from('kb_stage_resources').select('stage_no')
      .eq('user_id', uid).eq('platform', platform).in('stage_no', nodeIds)
      .or('is_deleted.is.null,is_deleted.eq.false')
    ;(resources || []).forEach((r) => {
      if (result[r.stage_no]) result[r.stage_no].resourceCount += 1
    })
  } catch (e) {
    console.warn('[fetchNodeBadges resources]', e.message)
  }

  return result
}

export async function fetchKbArticleById(articleId) {
  const uid = await getCurrentUserId()
  if (!uid) return null
  const { data, error } = await local.from('kb_articles').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('id', articleId).single()
  if (error) {
    console.warn('[kb_article fetch]', error.message)
    return null
  }
  return data
}

// ============ 知识库关键词检索（AI 助手） ============
// 在当前工作空间内，对 kb_topics（名称/描述）+ kb_articles（标题/摘要/正文）
// + kb_stage_resources（名称/文件名/分类）+ kb_tree_nodes（目录名/描述）做关键词包含匹配，
// 返回所有命中结果（article / resource / topic / dir），按相关度降序。
// 支持 1-2 字短关键词模糊检索（如「战略」「SWOT」「方法」「定位」）：字段只要 LIKE「%关键词%」即命中，
// 不做整句精确匹配；长句先剥离「帮我/查询/有哪些」等语气词再 OR 包含匹配。
// 预留：后续接入嵌入模型后，可在此替换为 sqlite-vec 语义检索，返回结构保持不变。
const SEARCH_FILLERS = [
  '帮我', '帮忙', '请问', '麻烦', '请', '查询', '查一下', '查', '搜索', '检索', '找一下', '找',
  '看一下', '看看', '了解一下', '了解', '介绍', '介绍一下', '告诉我', '给我', '显示', '列出',
  '一下', '在做', '做的', '如何', '怎么', '怎样', '为什么', '什么', '哪些', '有哪些', '有什么',
  '有没有', '是否', '是', '的', '时候', '时', '呢', '吗', '么', '呀', '啊', '吧',
]
function escapeRegExpChars(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
const SEARCH_FILLER_RE = new RegExp(
  SEARCH_FILLERS.slice().sort((a, b) => b.length - a.length).map(escapeRegExpChars).join('|'),
  'g',
)

function extractSearchKeywords(raw) {
  const q = String(raw || '').toLowerCase().trim()
  if (!q) return []
  const seen = new Set()
  const add = (t) => { const v = String(t || '').trim(); if (v) seen.add(v) }
  const segs = q.split(/[\s,，、。.!！?？;；:：“”"'()（）\[\]【】《》<>/\\]+/).filter(Boolean)
  for (const s of segs) {
    // 按语气/疑问/辅助词切开，剥离「帮我/查询/有哪些」等，只保留业务关键词
    s.split(SEARCH_FILLER_RE).map((p) => p.trim()).filter(Boolean).forEach(add)
  }
  // 剥离后为空（纯语气词/助词输入）时退回原始片段，避免空检索
  if (seen.size === 0) segs.forEach(add)
  return [...seen]
}

function fieldMatchScore(text, q, keywords) {
  const f = String(text || '').toLowerCase()
  if (!f) return 0
  let score = 0
  for (const k of keywords) {
    if (k && f.includes(k)) score += k.length + 1
  }
  // 反向命中：字段本身是问句里的完整短语（如目录名「战略定位与规划」）
  if (f.length >= 2 && q.includes(f)) score += f.length * 3
  return score
}

export async function searchKnowledgeBase(queryText, platform = currentPlatform, workspaceId = null) {
  const uid = await getCurrentUserId()
  const q = String(queryText || '').trim()
  console.log('[searchKnowledgeBase] 入参:', { uid, platform, workspaceId, 模块currentPlatform: currentPlatform, query: q })
  if (!uid || !q) return []

  const keywords = extractSearchKeywords(q)
  console.log('[searchKnowledgeBase] 提取关键词:', keywords)

  // local.from(...) 是 thenable，用 Promise.resolve 包成真 Promise 以便 .catch 兜底
  const [articlesRes, resourcesRes, treeRes, topicsRes] = await Promise.all([
    Promise.resolve(local.from('kb_articles').select('*').eq('user_id', uid).eq('platform', platform))
      .catch((e) => { console.warn('[searchKnowledgeBase articles]', e?.message); return { data: [] } }),
    Promise.resolve(local.from('kb_stage_resources').select('*')
      .eq('user_id', uid).eq('platform', platform)
      .or('is_deleted.is.null,is_deleted.eq.false'))
      .catch((e) => { console.warn('[searchKnowledgeBase resources]', e?.message); return { data: [] } }),
    Promise.resolve(local.from('kb_tree_nodes').select('*')
      .eq('user_id', uid).eq('platform', platform).eq('is_deleted', false))
      .catch((e) => { console.warn('[searchKnowledgeBase tree]', e?.message); return { data: [] } }),
    Promise.resolve(local.from('kb_topics').select('*')
      .eq('user_id', uid).eq('platform', platform)
      .or('is_deleted.is.null,is_deleted.eq.false'))
      .catch((e) => { console.warn('[searchKnowledgeBase topics]', e?.message); return { data: [] } }),
  ])

  const articles = (articlesRes?.data || []).filter((a) => a?.is_deleted !== true)
  const resources = (resourcesRes?.data || []).filter((r) => r?.is_deleted !== true)
  const treeNodes = (treeRes?.data || []).filter((n) => n?.is_deleted !== true)
  const topics = topicsRes?.data || []
  console.log('[searchKnowledgeBase] 各表检索行数:', {
    kb_articles: articles.length,
    kb_stage_resources: resources.length,
    kb_tree_nodes: treeNodes.length,
    kb_topics: topics.length,
  })
  console.log('[searchKnowledgeBase] kb_stage_resources 行明细:', resources.map((r) => ({
    id: r.id,
    name: r.name,
    file_name: r.file_name,
    category: r.category,
    has_search_text: !!r.search_text,
    search_text_len: (r.search_text || '').length,
  })))

  // topic_id → stage_id（用于构造文章跳转路由：article:stage_id:topic_id:custom:article_id）
  const stageByTopic = {}
  topics.forEach((t) => { if (t?.id) stageByTopic[t.id] = t.stage_id })

  const results = []

  for (const t of topics) {
    const score =
      fieldMatchScore(t.name, q, keywords) * 3 +
      fieldMatchScore(t.description, q, keywords) * 2
    if (score <= 0) continue
    results.push({
      type: 'topic',
      id: `topic-${t.id}`,
      title: t.name || '未命名专题',
      summary: t.description || '',
      stageNo: t.stage_id,
      topicId: t.id,
      category: '专题',
      score,
    })
  }

  for (const n of treeNodes) {
    const score = fieldMatchScore(`${n.name || ''} ${n.description || ''}`, q, keywords)
    if (score <= 0) continue
    results.push({
      type: 'dir',
      id: `dir-${n.id}`,
      nodeId: n.id,
      title: n.name || '未命名目录',
      summary: n.description || '知识库目录',
      category: '目录',
      score,
    })
  }

  for (const a of articles) {
    const plainContent = htmlToPlainText(a.content)
    const score =
      fieldMatchScore(a.title, q, keywords) * 3 +
      fieldMatchScore(a.summary, q, keywords) * 2 +
      fieldMatchScore(plainContent, q, keywords) * 1
    if (score <= 0) continue
    results.push({
      type: 'article',
      id: a.id,
      title: a.title || '未命名文章',
      summary: a.summary || plainContent.slice(0, 80),
      content: plainContent.slice(0, 800), // 正文片段（截断控 token），供 AI RAG 喂给 LLM
      stageNo: a.topic_id ? stageByTopic[a.topic_id] || null : null,
      topicId: a.topic_id || null,
      articleId: a.id,
      score,
    })
  }

  for (const r of resources) {
    const score =
      fieldMatchScore(r.name, q, keywords) * 3 +
      fieldMatchScore(r.file_name, q, keywords) * 2 +
      fieldMatchScore(r.category, q, keywords) * 1 +
      fieldMatchScore(r.search_text, q, keywords) * 1
    if (score <= 0) continue
    results.push({
      type: 'resource',
      id: r.id,
      title: r.name || r.file_name || '未命名资源',
      summary: r.file_name || r.name || '',
      category: r.category || '其他分类',
      fileName: r.file_name || r.name || 'download',
      fileType: r.file_type || '',
      fileUrl: r.file_url || r.storage_path || '',
      content: (r.search_text || '').slice(0, 800), // 附件正文索引片段（无正文时为空字符串，不伪造）
      score,
    })
  }

  results.sort((x, y) => y.score - x.score)
  console.log('[searchKnowledgeBase] 命中结果:', results.map((r) => ({ type: r.type, title: r.title, score: r.score })))
  console.log('[searchKnowledgeBase] 命中的资源附件:', results.filter((r) => r.type === 'resource').map((r) => ({ title: r.title, fileName: r.fileName, score: r.score })))
  return results
}

export async function fetchOverviewStats() {
  const fallback = {
    articleCount: 0, topicCount: 0, resourceCount: 0, recentResourceCount: 0,
    archivedNodeCount: 0, categoryCounts: {}, stageStats: {},
  }
  const uid = await getCurrentUserId()
  if (!uid) return fallback
  const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000

  // 注意：local.from(...) 返回的是 thenable（LocalQuery），不是真正的 Promise，
  // 没有 .catch 方法。这里用 Promise.resolve(...) 包一层，转成真 Promise 再 .catch。
  const [articlesResult, topicsResult, resourcesResult] = await Promise.all([
    Promise.resolve(local.from('kb_articles').select('topic_id, updated_at').eq('user_id', uid).eq('platform', currentPlatform))
      .catch((e) => { console.warn('[fetchOverviewStats articles]', e?.message); return { data: null } }),
    Promise.resolve(local.from('kb_topics').select('id, stage_id, updated_at').eq('user_id', uid).eq('platform', currentPlatform)
      .or('is_deleted.is.null,is_deleted.eq.false'))
      .catch((e) => { console.warn('[fetchOverviewStats topics]', e?.message); return { data: null } }),
    Promise.resolve(local.from('kb_stage_resources').select('category, stage_no, created_at, is_deleted').eq('user_id', uid).eq('platform', currentPlatform))
      .catch((e) => { console.warn('[fetchOverviewStats resources]', e?.message); return { data: null } }),
  ])

  const articles = articlesResult?.data ?? []
  const topics = topicsResult?.data ?? []
  const resources = (resourcesResult?.data ?? []).filter((r) => r.is_deleted !== true)

  const stageStats = {}
  const ensureStage = (no) => {
    if (!no) return null
    if (!stageStats[no]) stageStats[no] = { articles: 0, resources: 0 }
    return stageStats[no]
  }
  const topicToStage = {}
  topics.forEach((t) => { if (t.id && t.stage_id) topicToStage[t.id] = t.stage_id })
  articles.forEach((a) => {
    const no = topicToStage[a.topic_id]
    const s = ensureStage(no)
    if (s) s.articles += 1
  })
  const categoryCounts = {}
  let recentResourceCount = 0
  resources.forEach((r) => {
    const cat = r.category || '其他分类'
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1
    const s = ensureStage(r.stage_no)
    if (s) s.resources += 1
    const t = r.updated_at || r.created_at
    if (t && new Date(t).getTime() >= monthAgo) recentResourceCount += 1
  })
  const stageNos = new Set()
  Object.keys(stageStats).forEach((no) => {
    if (stageStats[no].articles > 0 || stageStats[no].resources > 0) stageNos.add(no)
  })
  topics.forEach((t) => { if (t.stage_id) stageNos.add(t.stage_id) })

  return {
    articleCount: articles.length,
    topicCount: topics.length,
    resourceCount: resources.length,
    recentResourceCount,
    archivedNodeCount: stageNos.size,
    categoryCounts,
    stageStats,
  }
}

// ============================================================
// 管理中心：工作空间 + 表单分类
// ============================================================

export async function fetchGlobalDashboard(platform) {
  const uid = await getCurrentUserId()
  if (!uid) return { workspaceCount: 0, categoryCount: 0, resourceCount: 0, articleCount: 0, topicCount: 0 }
  const accountLevel = (table) => local.from(table).select('id', { count: 'exact', head: true }).eq('user_id', uid)
  const workspaceLevel = (table, excludeDeleted = false) => {
    let q = local.from(table).select('id', { count: 'exact', head: true }).eq('user_id', uid)
    if (platform) q = q.eq('platform', platform)
    if (excludeDeleted) q = q.or('is_deleted.is.null,is_deleted.eq.false')
    return q
  }
  const [wsRes, catRes, resRes, artRes, topicRes] = await Promise.all([
    accountLevel('kb_workspaces'),
    accountLevel('kb_categories'),
    workspaceLevel('kb_stage_resources', true),
    workspaceLevel('kb_articles'),
    workspaceLevel('kb_topics', true),
  ])
  return {
    workspaceCount: wsRes.count || 0,
    categoryCount: catRes.count || 0,
    resourceCount: resRes.count || 0,
    articleCount: artRes.count || 0,
    topicCount: topicRes.count || 0,
  }
}

export async function fetchWorkspaces() {
  const uid = await getCurrentUserId()
  console.log('[fetchWorkspaces] 当前 user_id:', uid)
  if (!uid) return []
  const run = () => local.from('kb_workspaces').select('*')
    .eq('user_id', uid).order('sort_order', { ascending: true })
  let { data, error } = await run()
  // 页面跳转 / HMR 热更新 / 切后台会主动中断在途请求（AbortError 或 net::ERR_ABORTED），
  // 属瞬时可恢复失败：静默重试一次尽量拿回数据，再失败才按「加载失败」兜底。
  if (error && isAbortedRequestError(error)) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    const retry = await run()
    data = retry.data
    error = retry.error
  }
  if (error) {
    if (isColumnNotExistError(error)) return []
    // 重试后仍被中断：不再打印误导性的“Failed to fetch”，但继续抛错，让上层按“加载失败”兜底并保留缓存工作空间。
    if (isAbortedRequestError(error)) {
      throw new Error('请求已中断，稍后自动重试')
    }
    console.error('[fetchWorkspaces]', error)
    throw new Error(error.message || '查询 kb_workspaces 失败')
  }
  console.log('[fetchWorkspaces] 结果行数:', data?.length || 0, data?.map((w) => ({ id: w.id, platform: w.platform, name: w.name })))
  return data || []
}

export async function insertWorkspace(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_workspaces').insert({
    user_id: uid,
    platform: payload.platform,
    name: payload.name,
    description: payload.description || null,
    icon: payload.icon || '知',
    color: payload.color || '#2563eb',
    sort_order: payload.sortOrder ?? 999,
    is_active: payload.isActive ?? true,
    p0_enabled: payload.p0Enabled ?? false,
    checklist_name: payload.checklistName || null,
    checklist_mode: payload.checklistMode || null,
  }).select().single()
  if (error) throw new Error(friendlyError(error, '新增工作空间失败'))
  return data
}

export async function updateWorkspace(id, payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const update = {}
  if (payload.platform !== undefined) update.platform = payload.platform
  if (payload.name !== undefined) update.name = payload.name
  if (payload.description !== undefined) update.description = payload.description
  if (payload.icon !== undefined) update.icon = payload.icon
  if (payload.color !== undefined) update.color = payload.color
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  if (payload.isActive !== undefined) update.is_active = payload.isActive
  if (payload.p0Enabled !== undefined) update.p0_enabled = payload.p0Enabled
  if (payload.checklistName !== undefined) update.checklist_name = payload.checklistName || null
  if (payload.checklistMode !== undefined) update.checklist_mode = payload.checklistMode || null
  const { data, error } = await local.from('kb_workspaces').update(update)
    .eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新工作空间失败'))
  return data
}

export async function deleteWorkspace(id, platform) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_workspaces').delete()
    .eq('id', id).eq('user_id', uid).select()
  if (error) throw new Error(friendlyError(error, '删除工作空间失败'))
  if (!data || data.length === 0) throw new Error('工作空间不存在或已被删除')
}

// 清空指定工作空间下的全部业务内容（用于管理中心「套用模板」确认替换）
// 按依赖顺序清理：文章 → 阶段资源 → 专题 → 目录节点 → 业务分类；按 user_id + platform / workspace_id 隔离，不影响其他空间。
export async function clearWorkspaceContent(workspaceId, platform) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  if (!platform) throw new Error('缺少工作空间标识，无法清空内容')

  const platformTables = [
    { table: 'kb_articles', label: '文章' },
    { table: 'kb_stage_resources', label: '资源' },
    { table: 'kb_topics', label: '专题' },
    { table: 'kb_tree_nodes', label: '目录' },
  ]
  for (const { table, label } of platformTables) {
    const { error } = await local.from(table).delete()
      .eq('user_id', uid).eq('platform', platform)
    if (error) throw new Error(friendlyError(error, `清空${label}失败`))
  }
  if (workspaceId) {
    const { error: catErr } = await local.from('kb_categories').delete()
      .eq('user_id', uid).eq('workspace_id', workspaceId)
    if (catErr) throw new Error(friendlyError(catErr, '清空业务分类失败'))
  }
}

export async function deleteOrphanTreeNodes() {
  const uid = await getCurrentUserId()
  if (!uid) return
  const { data: wsRows, error: wsErr } = await local.from('kb_workspaces').select('platform').eq('user_id', uid)
  if (wsErr || !Array.isArray(wsRows)) return
  const existPlatforms = new Set(wsRows.map((w) => w.platform).filter(Boolean))
  const { data: treeRows, error: treeErr } = await local.from('kb_tree_nodes').select('platform').eq('user_id', uid)
  if (treeErr || !Array.isArray(treeRows)) return
  const orphanPlatforms = [...new Set(treeRows.map((n) => n.platform).filter(Boolean))]
    .filter((p) => !existPlatforms.has(p))
  if (orphanPlatforms.length === 0) return
  const { error: delErr } = await local.from('kb_tree_nodes').delete()
    .eq('user_id', uid).in('platform', orphanPlatforms)
  if (delErr) console.error('[deleteOrphanTreeNodes] 清理幽灵目录节点失败', delErr)
}

export async function deleteOrphanContentRows() {
  const uid = await getCurrentUserId()
  if (!uid) return
  const { data: wsRows, error: wsErr } = await local.from('kb_workspaces').select('platform').eq('user_id', uid)
  if (wsErr || !Array.isArray(wsRows)) return
  const existPlatforms = new Set(wsRows.map((w) => w.platform).filter(Boolean))
  const [resRes, topicRes] = await Promise.all([
    local.from('kb_stage_resources').select('platform').eq('user_id', uid),
    local.from('kb_topics').select('platform').eq('user_id', uid),
  ])
  if (resRes.error || !Array.isArray(resRes.data)) return
  if (topicRes.error || !Array.isArray(topicRes.data)) return
  const orphanPlatforms = [...new Set([
    ...resRes.data.map((r) => r.platform),
    ...topicRes.data.map((r) => r.platform),
  ].filter(Boolean))].filter((p) => !existPlatforms.has(p))
  if (orphanPlatforms.length === 0) return
  const [resDelErr, topicDelErr] = await Promise.all([
    local.from('kb_stage_resources').delete().eq('user_id', uid).in('platform', orphanPlatforms).then(({ error }) => error),
    local.from('kb_topics').delete().eq('user_id', uid).in('platform', orphanPlatforms).then(({ error }) => error),
  ])
  if (resDelErr) console.error('[deleteOrphanContentRows] 清理 kb_stage_resources 失败', resDelErr)
  if (topicDelErr) console.error('[deleteOrphanContentRows] 清理 kb_topics 失败', topicDelErr)
}

export async function deleteOrphanStageResources() {
  const uid = await getCurrentUserId()
  if (!uid) return
  const { data: aliveNodes, error: nodeErr } = await local.from('kb_tree_nodes').select('id')
    .eq('user_id', uid).eq('is_deleted', false)
  if (nodeErr || !Array.isArray(aliveNodes)) {
    console.warn('[deleteOrphanStageResources] 拉取存活节点失败，已放弃：', nodeErr?.message)
    return
  }
  const aliveIds = aliveNodes.map((n) => n.id)
  const { data: allResources, error: resErr } = await local.from('kb_stage_resources').select('id, stage_no').eq('user_id', uid)
  if (resErr || !Array.isArray(allResources)) {
    console.warn('[deleteOrphanStageResources] 拉取附件失败，已放弃：', resErr?.message)
    return
  }
  const orphanIds = allResources.filter((r) => !aliveIds.includes(r.stage_no)).map((r) => r.id)
  if (orphanIds.length === 0) return
  const { error: delErr } = await local.from('kb_stage_resources').delete().eq('user_id', uid).in('id', orphanIds)
  if (delErr) {
    console.warn('[deleteOrphanStageResources] 清理孤儿附件失败：', delErr.message)
  } else {
    console.log(`[deleteOrphanStageResources] 已清理 ${orphanIds.length} 条孤儿附件`)
  }
}

export async function countWorkspaceAssets(platform) {
  const empty = { nodeCount: 0, articleCount: 0, resourceCount: 0 }
  const uid = await getCurrentUserId()
  if (!uid) return empty
  const [nodeRes, articleRes, resourceRes] = await Promise.all([
    local.from('kb_tree_nodes').select('id', { count: 'exact', head: true })
      .eq('user_id', uid).eq('platform', platform).eq('is_deleted', false),
    local.from('kb_articles').select('id', { count: 'exact', head: true })
      .eq('user_id', uid).eq('platform', platform),
    local.from('kb_stage_resources').select('id', { count: 'exact', head: true })
      .eq('user_id', uid).eq('platform', platform).eq('is_deleted', false),
  ])
  return {
    nodeCount: nodeRes.count ?? 0,
    articleCount: articleRes.count ?? 0,
    resourceCount: resourceRes.count ?? 0,
  }
}

// ============ P0 必查清单（自动汇入区） ============

// 拉取所有打了 tags='P0' 的文章，关联 topics/tree_nodes 带出所属阶段/分类
export async function fetchP0Articles() {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_articles')
    .select('id, title, topic_id, tags, updated_at, attachment_url, attachment_name')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('tags', 'P0')
    .or('is_deleted.is.null,is_deleted.eq.false')
  if (error) {
    console.warn('[fetchP0Articles]', error.message)
    return []
  }
  const articles = data || []
  if (articles.length === 0) return []

  // 批量关联 topics 取 stage_id 和标题
  const topicIds = [...new Set(articles.map((a) => a.topic_id).filter(Boolean))]
  let topicMap = {}
  if (topicIds.length > 0) {
    const { data: topics } = await local.from('kb_topics').select('id, stage_id, title').in('id', topicIds)
    ;(topics || []).forEach((t) => { topicMap[t.id] = t })
  }
  // 批量关联 tree_nodes 取节点名作为阶段名
  const stageIds = [...new Set(Object.values(topicMap).map((t) => t.stage_id).filter(Boolean))]
  let nodeMap = {}
  if (stageIds.length > 0) {
    const { data: nodes } = await local.from('kb_tree_nodes').select('id, name').in('id', stageIds)
    ;(nodes || []).forEach((n) => { nodeMap[n.id] = n.name })
  }

  return articles.map((a) => {
    const topic = topicMap[a.topic_id]
    const stageName = topic?.stage_id ? nodeMap[topic.stage_id] || null : null
    return {
      id: a.id,
      type: 'article',
      title: a.title,
      category: stageName || topic?.title || '未分类',
      stageId: topic?.stage_id || null,
      topicId: a.topic_id,
      view: topic?.stage_id && a.topic_id ? `article:${topic.stage_id}:${a.topic_id}:custom:${a.id}` : null,
      updatedAt: a.updated_at,
      fileName: a.attachment_name || null,
      fileUrl: a.attachment_url || null,
    }
  })
}

// 拉取所有打了 tags='P0' 的资源
export async function fetchP0StageResources() {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_stage_resources')
    .select('id, name, file_name, file_type, category, stage_no, file_url, tags, created_at')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('tags', 'P0')
    .or('is_deleted.is.null,is_deleted.eq.false')
  if (error) {
    console.warn('[fetchP0StageResources]', error.message)
    return []
  }
  const resources = data || []
  if (resources.length === 0) return []

  // 关联 tree_nodes 取节点名作为阶段名
  const nodeIds = [...new Set(resources.map((r) => r.stage_no).filter(Boolean))]
  let nodeMap = {}
  if (nodeIds.length > 0) {
    const { data: nodes } = await local.from('kb_tree_nodes').select('id, name').in('id', nodeIds)
    ;(nodes || []).forEach((n) => { nodeMap[n.id] = n.name })
  }

  return resources.map((r) => ({
    id: r.id,
    type: 'resource',
    title: r.name || r.file_name || '未命名资源',
    category: r.category || nodeMap[r.stage_no] || '未分类',
    stageId: r.stage_no,
    fileUrl: r.file_url,
    fileName: r.file_name || null,
    fileType: r.file_type,
    updatedAt: r.created_at,
  }))
}

// ============ P0 自动汇入统一列表（文章 + 资源，同源合并） ============
// 类型按真实文件来源判定：图片 / 表格 / 附件 / 文章
const P0_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'avif']
const P0_SHEET_EXTS = ['xlsx', 'xls', 'csv']

function p0FileBase(filePath) {
  const clean = String(filePath || '').split('?')[0]
  return clean.split('/').pop() || ''
}

function p0FileExt(fileName) {
  const base = p0FileBase(fileName)
  const i = base.lastIndexOf('.')
  return i >= 0 ? base.slice(i + 1).toLowerCase() : ''
}

// 真实来源类型：文件名/URL 扩展名优先，file_type（扩展名或 MIME）兜底
export function p0KindOf(fileName, fileUrl, fileType) {
  const ext = p0FileExt(fileName) || p0FileExt(fileUrl)
  const type = String(fileType || '').toLowerCase()
  if (P0_IMAGE_EXTS.includes(ext) || type.startsWith('image/')) return 'image'
  if (
    P0_SHEET_EXTS.includes(ext) ||
    ['xlsx', 'xls', 'csv'].includes(type) ||
    type.includes('spreadsheet') ||
    type.includes('ms-excel')
  ) return 'sheet'
  if (ext || type) return 'attachment'
  return fileUrl ? 'attachment' : 'article'
}

// 图片识别入库且选了专题时，会同时写一条资源（图片）和一篇专题笔记（文章），
// 两者附件地址相同，这里按附件文件名合并成一条，避免同一份内容在 P0 清单里出现两次。
export async function fetchP0Items() {
  const [articles, resources] = await Promise.all([fetchP0Articles(), fetchP0StageResources()])
  const items = articles.map((a) => ({
    ...a,
    key: `auto:${a.id}`,
    aliasKeys: [],
    kind: p0KindOf(a.fileName, a.fileUrl, null),
  }))
  resources.forEach((r) => {
    const twin = items.find(
      (it) => it.fileUrl && r.fileUrl && p0FileBase(it.fileUrl) === p0FileBase(r.fileUrl),
    )
    if (twin) {
      twin.aliasKeys.push(`auto:${r.id}`)
      if (!twin.fileName) twin.fileName = r.fileName || null
      if (!twin.fileUrl) twin.fileUrl = r.fileUrl || null
      // 合并后按最终字段重算类型，避免图片/表格被文章行覆盖成「文章」
      twin.kind = p0KindOf(twin.fileName, twin.fileUrl, r.fileType)
      return
    }
    items.push({
      ...r,
      key: `auto:${r.id}`,
      aliasKeys: [],
      kind: p0KindOf(r.fileName, r.fileUrl, r.fileType),
    })
  })
  return items
}

export async function fetchUserPreference() {
  const uid = await getCurrentUserId()
  if (!uid) return null
  const { data, error } = await local.from('kb_user_preferences')
    .select('user_id, active_workspace_id, updated_at').eq('user_id', uid).maybeSingle()
  if (error) {
    if (/does not exist|schema cache|PGRST205|42P01|no such table/i.test(error?.message || '')) return null
    console.warn('[fetchUserPreference]', error)
    return null
  }
  return data
}

export async function saveActiveWorkspace(activeWorkspaceId) {
  if (!activeWorkspaceId) return
  const uid = await getCurrentUserId()
  if (!uid) return
  const { error } = await local.from('kb_user_preferences').upsert(
    { user_id: uid, active_workspace_id: activeWorkspaceId, updated_at: new Date().toISOString() },
    { onConflict: 'user_id' }
  )
  if (error) console.warn('[saveActiveWorkspace]', error)
}

export async function fetchCategories(workspaceId, platform) {
  const uid = await getCurrentUserId()
  console.log('[fetchCategories] user_id:', uid, 'workspaceId:', workspaceId, 'platform:', platform)
  if (!uid) return []
  // 分类严格按 workspace_id 定位（kb_categories 有 workspace_id 外键）：
  // 不再回退到 platform 字符串匹配，避免与历史 platform 值（工作空间名称）误匹配。
  if (!workspaceId) return []
  const { data, error } = await local.from('kb_categories').select('*')
    .eq('user_id', uid).eq('workspace_id', workspaceId)
    .order('sort_order', { ascending: true }).order('created_at', { ascending: true })
  if (error) {
    if (isColumnNotExistError(error)) return []
    console.warn('[fetchCategories]', error.message)
    return []
  }
  console.log('[fetchCategories] 结果行数:', data?.length || 0)
  return data || []
}

export async function insertCategory(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  if (!payload.workspaceId) {
    throw new Error('请先创建或选择一个工作空间，然后再添加分类。')
  }
  const body = {
    user_id: uid,
    platform: payload.platform || currentPlatform,
    workspace_id: payload.workspaceId,
    name: payload.name,
    description: payload.description || null,
    icon: payload.icon || '📁',
    color: payload.color || '#eff6ff',
    sort_order: payload.sortOrder ?? 999,
    is_active: payload.isActive ?? true,
  }
  const { data, error } = await local.from('kb_categories').insert(body).select().single()
  if (error) throw new Error(friendlyError(error, '新增分类失败'))
  return data
}

export async function updateCategory(id, payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const update = {}
  if (payload.platform !== undefined) update.platform = payload.platform
  if (payload.name !== undefined) update.name = payload.name
  if (payload.description !== undefined) update.description = payload.description
  if (payload.icon !== undefined) update.icon = payload.icon
  if (payload.color !== undefined) update.color = payload.color
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  if (payload.isActive !== undefined) update.is_active = payload.isActive
  const { data, error } = await local.from('kb_categories').update(update)
    .eq('id', id).eq('user_id', uid).select().single()
  if (error) throw new Error(friendlyError(error, '更新分类失败'))
  return data
}

export async function deleteCategory(id) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await local.from('kb_categories').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除分类失败'))
}
