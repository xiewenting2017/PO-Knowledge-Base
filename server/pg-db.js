/**
 * 本地 PostgreSQL 数据层（替代 Supabase / 原 better-sqlite3）
 * ------------------------------------------------------------
 *  - 连接：DATABASE_URL（.env），pg.Pool（最多 10 条连接，启动时预热 2 条）
 *  - 对外接口与 server/local-db.js 同名同语义，仅全部改为 async
 *  - 提供：
 *      1) 通用表查询/写入（供 /api/db 路由使用，语义对齐原 PostgREST 调用）
 *      2) 本地认证（kb_users / kb_sessions，scrypt 密码哈希）
 *      3) 本地文件存储（public/assets/storage/attachments，替代 Supabase Storage）
 * ------------------------------------------------------------
 */
import 'dotenv/config'
import pg from 'pg'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import { fileURLToPath } from 'url'

const { Pool } = pg
// BIGSERIAL(int8) 默认按字符串返回，这里还原成数字，保持与原 SQLite 返回结构一致
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)))
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// server/ 在项目根目录下，向上一级才是项目根
export const PROJECT_ROOT = path.resolve(__dirname, '..')
export const STORAGE_ROOT = path.join(PROJECT_ROOT, 'public', 'assets', 'storage')
export const BUCKET_DIR = path.join(STORAGE_ROOT, 'attachments')
export const DATABASE_URL = String(process.env.DATABASE_URL || '').trim()

if (!fs.existsSync(BUCKET_DIR)) fs.mkdirSync(BUCKET_DIR, { recursive: true })

// pg 的 Pool 只支持 max；min 2 通过启动预热 2 条连接来保持，空闲连接 30s 回收
export const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 8000,
  application_name: 'po-kb-server',
})

pool.on('error', (err) => {
  console.error('[pg-db] 空闲连接异常:', err.message)
})

async function warmPool() {
  if (!DATABASE_URL) {
    console.error('[pg-db] 未配置 DATABASE_URL，请检查 .env')
    return
  }
  try {
    await Promise.all([pool.query('SELECT 1'), pool.query('SELECT 1')])
    let info = 'unknown'
    try {
      const u = new URL(DATABASE_URL)
      info = `${u.hostname}:${u.port || 5432}${u.pathname}`
    } catch {}
    console.log(`[pg-db] 连接池就绪（预热 2 条，max 10）→ ${info}`)
  } catch (e) {
    console.error('[pg-db] 连接数据库失败:', e.message)
  }
}
warmPool()

/** 直接执行 SQL（供 server.js 内部只读查询使用） */
export function query(text, params = []) {
  return pool.query(text, params)
}

// 允许访问的表白名单（防止任意表名注入）
const ALLOWED_TABLES = new Set([
  'articles',
  'kb_workspaces',
  'kb_user_preferences',
  'kb_categories',
  'kb_tree_nodes',
  'kb_topics',
  'kb_articles',
  'kb_stage_resources',
  'kb_entries',
  'article_attachments',
  'kb_storage_purge_queue',
])

function assertTable(table) {
  if (!ALLOWED_TABLES.has(table)) {
    throw new Error(`Table not allowed: ${table}`)
  }
  return `"${table}"`
}

function assertColumn(col) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(col)) throw new Error(`Invalid column: ${col}`)
  return `"${col}"`
}

// 把前端传入的布尔/对象等值转换成 PostgreSQL 可存的值
function toSqlValue(v) {
  if (v === undefined) return null
  if (v === null) return null
  if (typeof v === 'boolean') return v
  if (typeof v === 'object') return JSON.stringify(v)
  return v
}

// 表列缓存（用于判断是否需要自动补 created_at / updated_at）
const columnCache = new Map()
async function getTableColumns(table) {
  if (columnCache.has(table)) return columnCache.get(table)
  const res = await pool.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [table],
  )
  const cols = res.rows.map((r) => r.column_name)
  columnCache.set(table, cols)
  return cols
}

// 自动给 INSERT 补上 created_at / updated_at（表里有该列且 payload 未提供时）
function withTimestamps(cols, item) {
  const out = { ...item }
  const now = new Date().toISOString()
  if (cols.includes('created_at') && (out.created_at === undefined || out.created_at === null)) out.created_at = now
  if (cols.includes('updated_at') && (out.updated_at === undefined || out.updated_at === null)) out.updated_at = now
  return out
}

/**
 * 解析 PostgREST 风格过滤条件（$n 占位符，起始序号可用 startIndex 控制）：
 *   filters: [{ op: 'eq'|'neq'|'gt'|'gte'|'lt'|'lte'|'in'|'is'|'like'|'ilike', column, value }]
 *   or: 'is_deleted.is.null,is_deleted.eq.false' 这类字符串
 */
function buildWhere(filters = [], orExpr = null, startIndex = 1) {
  const clauses = []
  const params = []
  const ph = () => `$${startIndex + params.length}`

  for (const f of filters) {
    if (!f || !f.column) continue
    const col = assertColumn(f.column)
    const op = String(f.op || 'eq').toLowerCase()
    const v = f.value

    if (op === 'eq') {
      if (v === null) clauses.push(`${col} IS NULL`)
      else { clauses.push(`${col} = ${ph()}`); params.push(toSqlValue(v)) }
    } else if (op === 'neq') {
      if (v === null) clauses.push(`${col} IS NOT NULL`)
      else { clauses.push(`${col} <> ${ph()}`); params.push(toSqlValue(v)) }
    } else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      const sqlOp = { gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]
      clauses.push(`${col} ${sqlOp} ${ph()}`); params.push(toSqlValue(v))
    } else if (op === 'in') {
      const arr = Array.isArray(v) ? v : []
      if (arr.length === 0) { clauses.push('1 = 0'); continue }
      // 必须逐个 push 参数后再取序号，否则多值 IN 会全部生成同一个 $n
      const holders = arr.map((x) => {
        params.push(toSqlValue(x))
        return `$${startIndex + params.length - 1}`
      })
      clauses.push(`${col} IN (${holders.join(',')})`)
    } else if (op === 'is') {
      if (v === null || v === 'null') clauses.push(`${col} IS NULL`)
      else if (v === true || v === 'true') clauses.push(`${col} IS TRUE`)
      else if (v === false || v === 'false') clauses.push(`${col} IS FALSE`)
      else clauses.push(`${col} IS NULL`)
    } else if (op === 'ilike') {
      clauses.push(`${col} ILIKE ${ph()}`); params.push(String(v))
    } else if (op === 'like') {
      clauses.push(`${col} LIKE ${ph()}`); params.push(String(v))
    }
  }

  // or 表达式：仅支持 a.is.null,a.eq.false 这种逗号分隔的 OR 组
  if (orExpr) {
    const parts = String(orExpr).split(',').map((s) => s.trim()).filter(Boolean)
    const orClauses = []
    for (const part of parts) {
      const segs = part.split('.')
      // 形如 column.is.null / column.eq.false / column.eq.xxx
      if (segs.length >= 3) {
        const col = assertColumn(segs[0])
        const op = segs[1]
        const val = segs.slice(2).join('.')
        if (op === 'is' && val === 'null') orClauses.push(`${col} IS NULL`)
        else if (op === 'eq' && val === 'false') orClauses.push(`${col} IS FALSE`)
        else if (op === 'eq' && val === 'true') orClauses.push(`${col} IS TRUE`)
        else if (op === 'eq') { orClauses.push(`${col} = ${ph()}`); params.push(val) }
      }
    }
    if (orClauses.length) clauses.push(`(${orClauses.join(' OR ')})`)
  }

  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

function buildOrder(order = []) {
  if (!Array.isArray(order) || order.length === 0) return ''
  const parts = []
  for (const o of order) {
    if (!o || !o.column) continue
    const col = assertColumn(o.column)
    const dir = o.ascending === false ? 'DESC' : 'ASC'
    parts.push(`${col} ${dir}`)
  }
  return parts.length ? `ORDER BY ${parts.join(', ')}` : ''
}

/** 通用查询：返回 { rows, count } */
export async function dbSelect(table, opts = {}) {
  const t = assertTable(table)
  const { filters = [], or = null, order = [], limit = null, offset = null, select = '*', count = false, head = false } = opts
  const { where, params } = buildWhere(filters, or)
  const orderSql = buildOrder(order)

  let countVal = null
  if (count) {
    const cRes = await pool.query(`SELECT COUNT(*)::int AS c FROM ${t} ${where}`, params)
    countVal = cRes.rows[0] ? cRes.rows[0].c : 0
  }
  if (head) return { rows: [], count: countVal }

  let cols = '*'
  if (select && select !== '*' && typeof select === 'string') {
    cols = select.split(',').map((s) => assertColumn(s.trim())).join(', ')
  }
  const qp = [...params]
  let sql = `SELECT ${cols} FROM ${t} ${where} ${orderSql}`
  if (limit !== null && limit !== undefined) { sql += ` LIMIT $${qp.length + 1}`; qp.push(Number(limit)) }
  if (offset !== null && offset !== undefined) { sql += ` OFFSET $${qp.length + 1}`; qp.push(Number(offset)) }

  if (['kb_articles', 'kb_stage_resources', 'kb_tree_nodes', 'kb_topics'].includes(table)) {
    console.log('[dbSelect] 检索SQL:', { table, sql, params: qp })
  }

  const res = await pool.query(sql, qp)
  return { rows: res.rows, count: countVal }
}

/** 插入：payload 可为对象或对象数组；返回插入后的行（数组） */
export async function dbInsert(table, payload) {
  const t = assertTable(table)
  const list = Array.isArray(payload) ? payload : [payload]
  const cols = await getTableColumns(table)
  const client = await pool.connect()
  const inserted = []
  try {
    await client.query('BEGIN')
    for (const raw of list) {
      const item = withTimestamps(cols, raw || {})
      const keys = Object.keys(item).filter((k) => item[k] !== undefined)
      if (keys.length === 0) throw new Error('insert 缺少字段')
      const colSql = keys.map(assertColumn).join(', ')
      const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ')
      const vals = keys.map((k) => toSqlValue(item[k]))
      const res = await client.query(`INSERT INTO ${t} (${colSql}) VALUES (${placeholders}) RETURNING *`, vals)
      inserted.push(res.rows[0] || null)
    }
    await client.query('COMMIT')
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
  }
  return inserted
}

/** 更新：返回更新后的行（数组） */
export async function dbUpdate(table, payload, filters = [], orExpr = null) {
  const t = assertTable(table)
  const keys = Object.keys(payload || {}).filter((k) => payload[k] !== undefined)
  if (keys.length === 0) return []
  const setVals = keys.map((k) => toSqlValue(payload[k]))
  const setSql = keys.map((k, i) => `${assertColumn(k)} = $${i + 1}`).join(', ')
  const { where, params } = buildWhere(filters, orExpr, keys.length + 1)
  const sql = `UPDATE ${t} SET ${setSql} ${where} RETURNING *`.replace(/\s+/g, ' ').trim()
  const res = await pool.query(sql, [...setVals, ...params])
  return res.rows
}

/** 删除：返回被删除的行（用于 .delete().select() 判断是否命中） */
export async function dbDelete(table, filters = [], orExpr = null) {
  const t = assertTable(table)
  const { where, params } = buildWhere(filters, orExpr)
  const res = await pool.query(`DELETE FROM ${t} ${where} RETURNING *`, params)
  return res.rows
}

/** upsert：按 onConflict 列（默认 id）插入或更新 */
export async function dbUpsert(table, payload, onConflict = 'id') {
  const t = assertTable(table)
  const list = Array.isArray(payload) ? payload : [payload]
  const conflictColsArr = String(onConflict).split(',').map((s) => s.trim()).filter(Boolean)
  const conflictSql = conflictColsArr.map(assertColumn).join(', ')
  const colsMeta = await getTableColumns(table)
  const out = []
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    for (const rawItem of list) {
      const item = withTimestamps(colsMeta, rawItem || {})
      const keys = Object.keys(item).filter((k) => item[k] !== undefined)
      if (keys.length === 0) continue
      const colSql = keys.map(assertColumn).join(', ')
      const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ')
      const vals = keys.map((k) => toSqlValue(item[k]))
      const updates = keys.filter((k) => !conflictColsArr.includes(k))
      const updateSql = updates.length
        ? `DO UPDATE SET ${updates.map((k) => `${assertColumn(k)} = EXCLUDED.${assertColumn(k)}`).join(', ')}`
        : 'DO NOTHING'
      const sql = `INSERT INTO ${t} (${colSql}) VALUES (${placeholders}) ON CONFLICT (${conflictSql}) ${updateSql} RETURNING *`
      const res = await client.query(sql, vals)
      out.push(res.rows[0] || null)
    }
    await client.query('COMMIT')
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
  }
  return out
}

// ============ 本地认证（替代 Supabase Auth） ============

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored || '').split(':')
    if (scheme !== 'scrypt' || !salt || !hash) return false
    const calc = crypto.scryptSync(String(password), salt, 64).toString('hex')
    const a = Buffer.from(calc, 'hex')
    const b = Buffer.from(hash, 'hex')
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function publicUser(row) {
  if (!row) return null
  return {
    id: row.id,
    email: row.email,
    user_metadata: { name: row.name || '' },
    role: row.role || 'user',
    is_active: row.is_active !== false,
    created_at: row.created_at,
  }
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  await pool.query(
    'INSERT INTO kb_sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
    [token, userId, expiresAt],
  )
  return { token, expiresAt }
}

export async function authSignUp(email, password, name) {
  const e = String(email || '').trim().toLowerCase()
  if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Invalid email')
  if (!password || String(password).length < 6) throw new Error('Password should be at least 6 characters')
  const exists = await pool.query('SELECT id FROM kb_users WHERE lower(email) = $1', [e])
  if (exists.rowCount > 0) throw new Error('User already registered')
  const newId = crypto.randomBytes(16).toString('hex')
  const res = await pool.query(
    'INSERT INTO kb_users (id, email, password_hash, name) VALUES ($1, $2, $3, $4) RETURNING *',
    [newId, e, hashPassword(password), name || ''],
  )
  const row = res.rows[0]
  const { token, expiresAt } = await createSession(row.id)
  return {
    user: publicUser(row),
    session: { access_token: token, token_type: 'bearer', expires_at: expiresAt, user: publicUser(row) },
  }
}

export async function authSignIn(email, password) {
  const e = String(email || '').trim().toLowerCase()
  const res = await pool.query('SELECT * FROM kb_users WHERE lower(email) = $1', [e])
  const row = res.rows[0]
  if (!row || !verifyPassword(password, row.password_hash)) throw new Error('Invalid login credentials')
  // 停用账号不允许登录（管理员在用户管理里关闭）
  if (row.is_active === false) throw new Error('该账号已停用，请联系管理员')
  const { token, expiresAt } = await createSession(row.id)
  return {
    user: publicUser(row),
    session: { access_token: token, token_type: 'bearer', expires_at: expiresAt, user: publicUser(row) },
  }
}

export async function authSignOut(token) {
  if (token) await pool.query('DELETE FROM kb_sessions WHERE token = $1', [token])
  return { ok: true }
}

export async function authGetUser(token) {
  if (!token) return null
  const res = await pool.query(
    `SELECT u.* FROM kb_sessions s JOIN kb_users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > now() AND u.is_active = TRUE`,
    [token],
  )
  return publicUser(res.rows[0])
}

export async function authUpdateUser(token, patch = {}) {
  const user = await authGetUser(token)
  if (!user) throw new Error('Not authenticated')
  if (patch.name !== undefined) {
    await pool.query(
      'UPDATE kb_users SET name = $1, updated_at = now() WHERE id = $2',
      [patch.name || '', user.id],
    )
  }
  const res = await pool.query('SELECT * FROM kb_users WHERE id = $1', [user.id])
  return publicUser(res.rows[0])
}

export async function authResetPassword(email) {
  const e = String(email || '').trim().toLowerCase()
  const res = await pool.query('SELECT id FROM kb_users WHERE lower(email) = $1', [e])
  if (res.rowCount === 0) throw new Error('User not found')
  // 本地模式无邮件服务：仅返回成功，提示用户联系管理员或重新注册
  return { ok: true, message: '本地模式不支持邮件重置，请联系管理员或使用新邮箱注册' }
}

// ============ 管理员：用户管理（仅 admin 可调用，接口层已鉴权） ============

// 对外返回的用户行：绝不包含 password_hash
function adminUserRow(row) {
  if (!row) return null
  return {
    id: row.id,
    email: row.email,
    name: row.name || '',
    role: row.role || 'user',
    is_active: row.is_active !== false,
    created_at: row.created_at,
  }
}

function normalizeRole(role) {
  return String(role || '').toLowerCase() === 'admin' ? 'admin' : 'user'
}

/** 用户列表（不含密码哈希） */
export async function adminListUsers() {
  const res = await pool.query(
    `SELECT id, email, name, role, is_active, created_at
     FROM kb_users ORDER BY created_at ASC`,
  )
  return res.rows.map(adminUserRow)
}

/** 新增预置账号 */
export async function adminCreateUser({ email, password, name, role } = {}) {
  const e = String(email || '').trim().toLowerCase()
  if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('请输入有效的邮箱地址')
  if (!password || String(password).length < 6) throw new Error('密码至少需要 6 位')
  const exists = await pool.query('SELECT id FROM kb_users WHERE lower(email) = $1', [e])
  if (exists.rowCount > 0) throw new Error('该邮箱已存在，请直接使用')
  const newId = crypto.randomBytes(16).toString('hex')
  const res = await pool.query(
    `INSERT INTO kb_users (id, email, password_hash, name, role, is_active)
     VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING *`,
    [newId, e, hashPassword(password), name || '', normalizeRole(role)],
  )
  return adminUserRow(res.rows[0])
}

/** 重置密码（由管理员代设初始密码，不存明文、不回传） */
export async function adminResetPassword(userId, password) {
  const id = String(userId || '').trim()
  if (!id) throw new Error('缺少用户 ID')
  if (!password || String(password).length < 6) throw new Error('密码至少需要 6 位')
  const res = await pool.query(
    'UPDATE kb_users SET password_hash = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [hashPassword(password), id],
  )
  if (res.rowCount === 0) throw new Error('用户不存在')
  return adminUserRow(res.rows[0])
}

/** 启用 / 停用：停用时同步删除该用户全部 session，使其立即失效 */
export async function adminSetUserActive(userId, isActive, operatorId) {
  const id = String(userId || '').trim()
  if (!id) throw new Error('缺少用户 ID')
  const nextActive = Boolean(isActive)
  if (!nextActive && id === String(operatorId || '')) throw new Error('不能停用当前登录的管理员账号')
  const res = await pool.query(
    'UPDATE kb_users SET is_active = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [nextActive, id],
  )
  if (res.rowCount === 0) throw new Error('用户不存在')
  if (!nextActive) await pool.query('DELETE FROM kb_sessions WHERE user_id = $1', [id])
  return adminUserRow(res.rows[0])
}

// ============ 帮助中心（kb_help_articles） ============
// 仅通过专用接口读写：该表不加入 ALLOWED_TABLES，避免普通用户经通用 /api/db 绕过管理员校验
function normalizeHelpRow(row) {
  if (!row) return null
  let content = row.content
  if (typeof content === 'string') {
    try { content = JSON.parse(content) } catch { content = {} }
  }
  return {
    id: row.id,
    module_key: row.module_key,
    title: row.title,
    content: content && typeof content === 'object' && !Array.isArray(content) ? content : {},
    media_url: row.media_url || '',
    screenshot_url: row.screenshot_url || '',
    video_url: row.video_url || '',
    poster_url: row.poster_url || '',
    video_caption: row.video_caption || '',
    video_duration: row.video_duration || '',
    sort_order: Number(row.sort_order) || 0,
    is_published: row.is_published !== false,
    updated_by: row.updated_by || '',
    updated_at: row.updated_at,
    created_at: row.created_at,
  }
}

/** 已发布的帮助模块列表（按 sort_order 升序） */
export async function listHelpArticles() {
  const res = await pool.query(
    `SELECT id, module_key, title, content, media_url, screenshot_url, video_url, poster_url, video_caption, video_duration,
            sort_order, is_published, updated_by, updated_at, created_at
     FROM kb_help_articles
     WHERE is_published = TRUE
     ORDER BY sort_order ASC, created_at ASC`,
  )
  return res.rows.map(normalizeHelpRow)
}

/** 全部帮助模块列表（含未发布，仅管理员使用） */
export async function listAllHelpArticles() {
  const res = await pool.query(
    `SELECT id, module_key, title, content, media_url, screenshot_url, video_url, poster_url, video_caption, video_duration,
            sort_order, is_published, updated_by, updated_at, created_at
     FROM kb_help_articles
     ORDER BY sort_order ASC, created_at ASC`,
  )
  return res.rows.map(normalizeHelpRow)
}

/** 管理员保存帮助模块（按 module_key upsert），写入 updated_by / updated_at */
export async function upsertHelpArticle({
  module_key,
  title,
  content,
  media_url,
  screenshot_url,
  video_url,
  poster_url,
  video_caption,
  video_duration,
  sort_order,
  is_published,
} = {}, operatorId) {
  const key = String(module_key || '').trim()
  if (!/^[a-z0-9_-]{1,40}$/i.test(key)) throw new Error('非法的模块标识')
  const t = String(title || '').trim()
  if (!t) throw new Error('标题不能为空')
  if (t.length > 80) throw new Error('标题不能超过 80 字')
  const payload = content && typeof content === 'object' && !Array.isArray(content) ? content : {}
  const payloadText = JSON.stringify(payload)
  if (payloadText.length > 200000) throw new Error('内容过大（上限 200KB）')
  const clip = (v) => String(v || '').trim().slice(0, 1000)
  const media = clip(media_url)
  const screenshot = clip(screenshot_url)
  const video = clip(video_url)
  const poster = clip(poster_url)
  const videoCap = String(video_caption || '').trim().slice(0, 200)
  const videoDur = String(video_duration || '').trim().slice(0, 40)
  const order = Number.isFinite(Number(sort_order)) ? Math.trunc(Number(sort_order)) : 0
  const published = is_published !== false
  const res = await pool.query(
    `INSERT INTO kb_help_articles
       (module_key, title, content, media_url, screenshot_url, video_url, poster_url, video_caption, video_duration, sort_order, is_published, updated_by, updated_at)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
     ON CONFLICT (module_key) DO UPDATE SET
       title = EXCLUDED.title,
       content = EXCLUDED.content,
       media_url = EXCLUDED.media_url,
       screenshot_url = EXCLUDED.screenshot_url,
       video_url = EXCLUDED.video_url,
       poster_url = EXCLUDED.poster_url,
       video_caption = EXCLUDED.video_caption,
       video_duration = EXCLUDED.video_duration,
       sort_order = EXCLUDED.sort_order,
       is_published = EXCLUDED.is_published,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()
     RETURNING *`,
    [key, t, payloadText, media || null, screenshot || null, video || null, poster || null, videoCap || null, videoDur || null, order, published, operatorId || null],
  )
  return normalizeHelpRow(res.rows[0])
}

/** 管理员删除帮助模块（按 module_key） */
export async function deleteHelpArticle(moduleKey) {
  const key = String(moduleKey || '').trim()
  if (!/^[a-z0-9_-]{1,40}$/i.test(key)) throw new Error('非法的模块标识')
  const res = await pool.query('DELETE FROM kb_help_articles WHERE module_key = $1 RETURNING id', [key])
  return res.rowCount > 0
}

// ============ 本地文件存储（替代 Supabase Storage） ============

export function safeStoragePath(objectPath) {
  const clean = String(objectPath || '').replace(/^\/+/, '').replace(/\\/g, '/')
  if (!clean || clean.includes('..')) throw new Error('非法存储路径')
  const full = path.join(BUCKET_DIR, clean)
  if (!full.startsWith(BUCKET_DIR)) throw new Error('非法存储路径')
  return full
}

export function storageSave(objectPath, buffer) {
  const full = safeStoragePath(objectPath)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, buffer)
  return { path: objectPath, url: `/storage/attachments/${objectPath.replace(/^\/+/, '')}` }
}

export function storageRemove(objectPath) {
  try {
    const full = safeStoragePath(objectPath)
    if (fs.existsSync(full)) fs.unlinkSync(full)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

export function storageExists(objectPath) {
  try { return fs.existsSync(safeStoragePath(objectPath)) } catch { return false }
}
