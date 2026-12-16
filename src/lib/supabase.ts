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

// ---- 请求层熔断（沿用原逻辑：8s 超时 + 统一 abort） ----
const REQUEST_TIMEOUT_MS = 8000
const activeRequests = new Set()

export function abortAllRequests() {
  for (const ctrl of activeRequests) {
    try { ctrl.abort() } catch {}
  }
  activeRequests.clear()
}

function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController()
  const upstream = init.signal
  const onUpstreamAbort = () => controller.abort()
  if (upstream) {
    if (upstream.aborted) controller.abort()
    else upstream.addEventListener('abort', onUpstreamAbort, { once: true })
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  activeRequests.add(controller)
  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer)
    activeRequests.delete(controller)
    if (upstream) upstream.removeEventListener('abort', onUpstreamAbort)
  })
}

async function apiJson(url, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const resp = await fetchWithTimeout(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let data = null
  try { data = await resp.json() } catch {}
  if (!resp.ok) {
    const err = new Error(data?.error || `请求失败（${resp.status}）`)
    err.status = resp.status
    throw err
  }
  return data
}

// ============ 多端知识库平台 ============
let currentPlatform = 'B端'
export function setPlatform(p) {
  currentPlatform = p || 'B端'
}
export function getPlatform() {
  return currentPlatform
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
  if (/fetch failed|Failed to fetch|NetworkError|Network Error|aborted|abort/i.test(msg)) {
    return '本地服务请求失败：请确认已启动后端 npm run server（http://localhost:8787）'
  }
  return `${fallback}：${msg || '未知错误'}`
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
        const res = await apiJson(`/api/db/${this.table}/insert`, { method: 'POST', body: { rows: this.payload }, token })
        return this._wrapMutation(res.rows || [])
      }
      if (this.mode === 'update') {
        const res = await apiJson(`/api/db/${this.table}/update`, {
          method: 'POST', body: { values: this.payload, filters: this.filters, or: this.orExpr }, token,
        })
        return this._wrapMutation(res.rows || [])
      }
      if (this.mode === 'upsert') {
        const res = await apiJson(`/api/db/${this.table}/upsert`, {
          method: 'POST', body: { rows: this.payload, onConflict: this.onConflict }, token,
        })
        return this._wrapMutation(res.rows || [])
      }
      if (this.mode === 'delete') {
        const res = await apiJson(`/api/db/${this.table}/delete`, {
          method: 'POST', body: { filters: this.filters, or: this.orExpr }, token,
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
  return `认证失败：${msg || '未知错误'}`
}

export async function signUpUser(email, password, name, options = {}) {
  try {
    const data = await apiJson('/api/auth/signup', { method: 'POST', body: { email, password, name } })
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
    const data = await apiJson('/api/auth/signin', { method: 'POST', body: { email, password } })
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
  const user = readLocalUser()
  if (!token || !user) return null
  return makeSession(user, token)
}

export function onAuthStateChange(cb) {
  authListeners.add(cb)
  return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } }
}

export async function resetPasswordForEmail(email) {
  try {
    await apiJson('/api/auth/reset-password', { method: 'POST', body: { email } })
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

export async function getCurrentUserId() {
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
      await apiJson('/api/storage/remove', { method: 'POST', body: { paths: atts.map((a) => a.object_path) } })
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
    .eq('article_id', articleId).eq('user_id', uid).order('created_at', { ascending: false })
  if (error) return []
  return data || []
}

export async function insertAttachment(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('article_attachments').insert({ ...payload, user_id: uid }).select().single()
  if (error) throw new Error(friendlyError(error, '保存附件失败'))
  return data
}

export async function deleteAttachment(id, objectPath) {
  const uid = await getCurrentUserId()
  if (!uid) return
  if (objectPath) await removeFile(objectPath)
  await local.from('article_attachments').delete().eq('id', id).eq('user_id', uid)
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

export async function fetchTreeNodes(platform = currentPlatform) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_tree_nodes').select('*')
    .eq('user_id', uid).eq('platform', platform).eq('is_deleted', false).order('sort_order', { ascending: true })
  if (error) {
    console.error('[fetchTreeNodes]', error)
    return []
  }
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

export async function insertTreeNode(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_tree_nodes')
    .insert({ ...payload, platform: currentPlatform, user_id: uid }).select().single()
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
  const passthrough = [
    'title', 'summary', 'content', 'tags',
    'topic_id', 'word_count',
    'attachment_path', 'attachment_url', 'attachment_name',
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
    .insert({ ...row, platform: currentPlatform, user_id: uid, updated_at: new Date().toISOString() }).select().single()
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

export async function fetchAllStageResources() {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data: aliveNodes, error: nodeErr } = await local.from('kb_tree_nodes').select('id')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('is_deleted', false)
  if (nodeErr) {
    console.warn('[fetchAllStageResources] 拉取存活节点失败，降级返回空：', nodeErr.message)
    return []
  }
  const aliveNodeIds = (aliveNodes || []).map((n) => n.id)
  if (aliveNodeIds.length === 0) return []
  const { data, error } = await local.from('kb_stage_resources').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('is_deleted', false)
    .in('stage_no', aliveNodeIds).order('created_at', { ascending: false })
  if (error) return []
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
  const { data, error } = await local.from('kb_stage_resources').insert({
    platform: currentPlatform,
    user_id: uid,
    stage_no: payload.nodeId,
    name: payload.name,
    file_name: payload.fileName,
    file_type: payload.fileType,
    size: payload.size,
    file_url: payload.fileUrl || null,
    storage_path: payload.storagePath || null,
    category: payload.category || '其他分类',
  }).select().single()
  if (error) throw new Error(friendlyError(error, '上传资源失败'))
  return data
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

export async function fetchTopicsByStage(stageId) {
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await local.from('kb_topics').select('*')
    .eq('user_id', uid).eq('platform', currentPlatform).eq('stage_id', stageId).eq('is_deleted', false)
    .order('sort_order', { ascending: true })
  if (error) return []
  return data || []
}

export async function insertTopic(payload) {
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await local.from('kb_topics').insert({
    platform: currentPlatform,
    user_id: uid,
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

export async function updateTopic(topicId, payload) {
  const update = { updated_at: new Date().toISOString() }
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

export async function fetchNodeBadges(nodeIds) {
  if (!Array.isArray(nodeIds) || nodeIds.length === 0) return {}
  const uid = await getCurrentUserId()
  if (!uid) return {}
  const result = {}
  nodeIds.forEach((id) => (result[id] = { articleCount: 0, resourceCount: 0 }))

  const topicsByNode = {}
  try {
    const { data: topics } = await local.from('kb_topics').select('id, stage_id')
      .eq('user_id', uid).eq('platform', currentPlatform).in('stage_id', nodeIds)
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
        .eq('user_id', uid).eq('platform', currentPlatform).in('topic_id', allTopicIds)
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
      .eq('user_id', uid).eq('platform', currentPlatform).in('stage_no', nodeIds)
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
  if (!uid) return []
  const run = () => local.from('kb_workspaces').select('*')
    .eq('user_id', uid).order('sort_order', { ascending: true })
  let { data, error } = await run()
  // 页面跳转 / HMR 热更新 / 切后台会主动中断在途请求（AbortError 或 net::ERR_ABORTED），
  // 属瞬时可恢复失败：静默重试一次尽量拿回数据，再失败才按「加载失败」兜底。
  if (error && (error?.name === 'AbortError' || /failed to fetch|networkerror/i.test(error?.message || ''))) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    const retry = await run()
    data = retry.data
    error = retry.error
  }
  if (error) {
    if (isColumnNotExistError(error)) return []
    // 重试后仍被中断：不再打印误导性的“Failed to fetch”，但继续抛错，让上层按“加载失败”兜底并保留缓存工作空间。
    if (error?.name === 'AbortError' || /failed to fetch|networkerror/i.test(error?.message || '')) {
      throw new Error('请求已中断，稍后自动重试')
    }
    console.error('[fetchWorkspaces]', error)
    throw new Error(error.message || '查询 kb_workspaces 失败')
  }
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
  if (!uid) return []
  let q = local.from('kb_categories').select('*').eq('user_id', uid)
  if (workspaceId) q = q.eq('workspace_id', workspaceId)
  else if (platform) q = q.eq('platform', platform)
  q = q.order('sort_order', { ascending: true })
  const { data, error } = await q
  if (error) {
    if (isColumnNotExistError(error)) return []
    console.warn('[fetchCategories]', error.message)
    return []
  }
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
