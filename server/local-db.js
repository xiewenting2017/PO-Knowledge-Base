/**
 * 本地 SQLite 数据层（替代 Supabase）
 * ------------------------------------------------------------
 *  - 数据库文件：项目根目录 po-knowledge-base.db
 *  - 驱动：better-sqlite3（同步、无需额外服务）
 *  - 对外提供：
 *      1) 通用表查询/写入（供 /api/db 路由使用，语义对齐原 PostgREST 调用）
 *      2) 本地认证（kb_users / kb_sessions，scrypt 密码哈希）
 *      3) 本地文件存储（public/assets/storage/attachments，替代 Supabase Storage）
 * ------------------------------------------------------------
 */
import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// server/ 在项目根目录下，向上一级才是项目根
export const PROJECT_ROOT = path.resolve(__dirname, '..')
export const DB_FILE = path.join(PROJECT_ROOT, 'po-knowledge-base.db')
export const STORAGE_ROOT = path.join(PROJECT_ROOT, 'public', 'assets', 'storage')
export const BUCKET_DIR = path.join(STORAGE_ROOT, 'attachments')

// 确保存储目录存在
if (!fs.existsSync(BUCKET_DIR)) fs.mkdirSync(BUCKET_DIR, { recursive: true })

const db = new Database(DB_FILE)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

// 启动时自动补齐本地认证表（幂等）
function ensureAuthTables() {
  const authSql = path.join(PROJECT_ROOT, 'supabase', 'sqlite_auth.sql')
  if (fs.existsSync(authSql)) {
    try {
      db.exec(fs.readFileSync(authSql, 'utf-8'))
    } catch (e) {
      console.warn('[local-db] 初始化认证表失败:', e.message)
    }
  }
}
ensureAuthTables()

// 启动时幂等补齐业务表结构（如 kb_articles.embedding 预留字段）
function ensureSchemaMigrations() {
  try {
    const cols = db.prepare('PRAGMA table_info("kb_articles")').all().map((c) => c.name)
    if (!cols.includes('embedding')) {
      db.exec('ALTER TABLE kb_articles ADD COLUMN embedding TEXT')
    }
  } catch (e) {
    console.warn('[local-db] 补齐 kb_articles.embedding 失败:', e.message)
  }

  // kb_tree_nodes 增加 workspace_id 列并按 platform 回填（迁移到 PostgreSQL 后优先用此列）
  try {
    const cols = db.prepare('PRAGMA table_info("kb_tree_nodes")').all().map((c) => c.name)
    if (!cols.includes('workspace_id')) {
      db.exec('ALTER TABLE kb_tree_nodes ADD COLUMN workspace_id TEXT')
    }
    // 按 platform → kb_workspaces.id 回填空 workspace_id
    try {
      db.exec(`UPDATE kb_tree_nodes
               SET workspace_id = (
                 SELECT w.id FROM kb_workspaces w
                 WHERE w.user_id = kb_tree_nodes.user_id
                   AND w.platform = kb_tree_nodes.platform
                   AND (w.is_active IS NULL OR w.is_active = 1)
                 LIMIT 1
               )
               WHERE workspace_id IS NULL`)
    } catch (e) {
      console.warn('[local-db] 回填 kb_tree_nodes.workspace_id 失败:', e.message)
    }
  } catch (e) {
    console.warn('[local-db] 补齐 kb_tree_nodes.workspace_id 失败:', e.message)
  }

  // kb_stage_resources 增加 search_text 列，用于 AI 助手按正文/表格内容检索附件
  try {
    const cols = db.prepare('PRAGMA table_info("kb_stage_resources")').all().map((c) => c.name)
    if (!cols.includes('search_text')) {
      db.exec('ALTER TABLE kb_stage_resources ADD COLUMN search_text TEXT')
    }
  } catch (e) {
    console.warn('[local-db] 补齐 kb_stage_resources.search_text 失败:', e.message)
  }

  // kb_stage_resources 增加 tags 列，用于标记 P0 必查资源（与 kb_articles.tags 语义一致）
  try {
    const cols = db.prepare('PRAGMA table_info("kb_stage_resources")').all().map((c) => c.name)
    if (!cols.includes('tags')) {
      db.exec('ALTER TABLE kb_stage_resources ADD COLUMN tags TEXT')
    }
  } catch (e) {
    console.warn('[local-db] 补齐 kb_stage_resources.tags 失败:', e.message)
  }
}
ensureSchemaMigrations()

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
  'kb_users',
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

// 把前端传入的布尔/对象等值转换成 SQLite 可存的值
function toSqlValue(v) {
  if (v === undefined) return null
  if (v === null) return null
  if (typeof v === 'boolean') return v ? 1 : 0
  if (typeof v === 'object') return JSON.stringify(v)
  return v
}

// 把 SQLite 行里的 0/1 还原成前端期望的 boolean（仅针对已知布尔列）
const BOOL_COLUMNS = new Set([
  'is_deleted',
  'is_system',
  'is_active',
])

// 把前端传入的日期字符串（ISO 或任意可解析）统一成 SQLite 的 'YYYY-MM-DD HH:MM:SS' 便于字符串比较
function toSqlDateTime(v) {
  if (typeof v !== 'string') return v
  if (!/^\d{4}-\d{2}-\d{2}T/.test(v)) return v
  const d = new Date(v)
  if (isNaN(d.getTime())) return v
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

// 自动给 INSERT 补上 created_at / updated_at（表里有该列且 payload 未提供时）
function withTimestamps(table, item) {
  const out = { ...item }
  let cols = []
  try { cols = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name) } catch {}
  const now = toSqlDateTime(new Date().toISOString())
  if (cols.includes('created_at') && (out.created_at === undefined || out.created_at === null)) out.created_at = now
  if (cols.includes('updated_at') && (out.updated_at === undefined || out.updated_at === null)) out.updated_at = now
  return out
}

function fromSqlRow(row) {
  if (!row) return row
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    if (BOOL_COLUMNS.has(k) && (v === 0 || v === 1)) out[k] = v === 1
    else out[k] = v
  }
  return out
}

/**
 * 解析 PostgREST 风格过滤条件：
 *   filters: [{ op: 'eq'|'neq'|'gt'|'gte'|'lt'|'lte'|'in'|'is'|'or', column, value }]
 *   or: 'is_deleted.is.null,is_deleted.eq.false' 这类字符串
 */
function buildWhere(filters = [], orExpr = null) {
  const clauses = []
  const params = []

  for (const f of filters) {
    if (!f || !f.column) continue
    const col = assertColumn(f.column)
    const op = String(f.op || 'eq').toLowerCase()
    const v = f.value

    if (op === 'eq') {
      if (v === null) clauses.push(`${col} IS NULL`)
      else { clauses.push(`${col} = ?`); params.push(toSqlValue(toSqlDateTime(v))) }
    } else if (op === 'neq') {
      if (v === null) clauses.push(`${col} IS NOT NULL`)
      else { clauses.push(`${col} != ?`); params.push(toSqlValue(toSqlDateTime(v))) }
    } else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      const sqlOp = { gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]
      clauses.push(`${col} ${sqlOp} ?`); params.push(toSqlValue(toSqlDateTime(v)))
    } else if (op === 'in') {
      const arr = Array.isArray(v) ? v : []
      if (arr.length === 0) { clauses.push('0 = 1'); continue }
      clauses.push(`${col} IN (${arr.map(() => '?').join(',')})`)
      arr.forEach((x) => params.push(toSqlValue(x)))
    } else if (op === 'is') {
      if (v === null || v === 'null') clauses.push(`${col} IS NULL`)
      else if (v === true || v === 'true') clauses.push(`${col} = 1`)
      else if (v === false || v === 'false') clauses.push(`${col} = 0`)
      else clauses.push(`${col} IS ?`)
    } else if (op === 'ilike') {
      clauses.push(`${col} LIKE ? COLLATE NOCASE`); params.push(String(v).replace(/%/g, '%'))
    } else if (op === 'like') {
      clauses.push(`${col} LIKE ?`); params.push(String(v))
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
        else if (op === 'eq' && val === 'false') orClauses.push(`${col} = 0`)
        else if (op === 'eq' && val === 'true') orClauses.push(`${col} = 1`)
        else if (op === 'eq') { orClauses.push(`${col} = ?`); params.push(val) }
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
export function dbSelect(table, opts = {}) {
  const t = assertTable(table)
  const { filters = [], or = null, order = [], limit = null, offset = null, select = '*', count = false, head = false } = opts
  const { where, params } = buildWhere(filters, or)
  const orderSql = buildOrder(order)

  let countVal = null
  if (count) {
    const cRow = db.prepare(`SELECT COUNT(*) AS c FROM ${t} ${where}`).get(...params)
    countVal = cRow ? cRow.c : 0
  }
  if (head) return { rows: [], count: countVal }

  let cols = '*'
  if (select && select !== '*' && typeof select === 'string') {
    cols = select.split(',').map((s) => assertColumn(s.trim())).join(', ')
  }
  let sql = `SELECT ${cols} FROM ${t} ${where} ${orderSql}`
  if (limit !== null && limit !== undefined) { sql += ' LIMIT ?'; params.push(Number(limit)) }
  if (offset !== null && offset !== undefined) { sql += ' OFFSET ?'; params.push(Number(offset)) }

  if (['kb_articles', 'kb_stage_resources', 'kb_tree_nodes', 'kb_topics'].includes(table)) {
    console.log('[dbSelect] 检索SQL:', { table, sql, params })
  }

  const rows = db.prepare(sql).all(...params).map(fromSqlRow)
  return { rows, count: countVal }
}

/** 插入：payload 可为对象或对象数组；返回插入后的行（数组） */
export function dbInsert(table, payload) {
  const t = assertTable(table)
  const list = Array.isArray(payload) ? payload : [payload]
  const inserted = []
  const run = db.transaction((items) => {
    for (const raw of items) {
      const item = withTimestamps(table, raw || {})
      const keys = Object.keys(item).filter((k) => item[k] !== undefined)
      if (keys.length === 0) throw new Error('insert 缺少字段')
      const cols = keys.map(assertColumn).join(', ')
      const placeholders = keys.map(() => '?').join(', ')
      const vals = keys.map((k) => toSqlValue(item[k]))
      const info = db.prepare(`INSERT INTO ${t} (${cols}) VALUES (${placeholders})`).run(...vals)
      const rowid = info.lastInsertRowid
      // 优先按 id 取回；无 id 列（如自增主键表）按 rowid
      const hasId = db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'id')
      let row
      if (hasId && item.id !== undefined) row = db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(item.id)
      else if (hasId) row = db.prepare(`SELECT * FROM ${t} WHERE rowid = ?`).get(rowid)
      else row = db.prepare(`SELECT * FROM ${t} WHERE rowid = ?`).get(rowid)
      inserted.push(fromSqlRow(row))
    }
  })
  run(list)
  return inserted
}

/** 更新：返回更新后的行（数组） */
export function dbUpdate(table, payload, filters = [], orExpr = null) {
  const t = assertTable(table)
  const keys = Object.keys(payload || {}).filter((k) => payload[k] !== undefined)
  if (keys.length === 0) return []
  const setSql = keys.map((k) => `${assertColumn(k)} = ?`).join(', ')
  const setVals = keys.map((k) => toSqlValue(payload[k]))
  const { where, params } = buildWhere(filters, orExpr)
  const sql = `UPDATE ${t} SET ${setSql} ${where}`
  db.prepare(sql).run(...setVals, ...params)

  // 回读受影响的行：按过滤条件再查一次
  const { rows } = dbSelect(table, { filters, or: orExpr })
  return rows
}

/** 删除：返回被删除的行（用于 .delete().select() 判断是否命中） */
export function dbDelete(table, filters = [], orExpr = null) {
  const t = assertTable(table)
  const { where, params } = buildWhere(filters, orExpr)
  const before = db.prepare(`SELECT * FROM ${t} ${where}`).all(...params).map(fromSqlRow)
  db.prepare(`DELETE FROM ${t} ${where}`).run(...params)
  return before
}

/** upsert：按 onConflict 列（默认 id / user_id）插入或更新 */
export function dbUpsert(table, payload, onConflict = 'id') {
  const t = assertTable(table)
  const list = Array.isArray(payload) ? payload : [payload]
  const conflictCols = String(onConflict).split(',').map((s) => assertColumn(s.trim())).join(', ')
  const out = []
  const run = db.transaction((items) => {
    for (const rawItem of items) {
      const item = withTimestamps(table, rawItem || {})
      const keys = Object.keys(item).filter((k) => item[k] !== undefined)
      if (keys.length === 0) continue
      const cols = keys.map(assertColumn).join(', ')
      const placeholders = keys.map(() => '?').join(', ')
      const vals = keys.map((k) => toSqlValue(item[k]))
      const updates = keys.filter((k) => !conflictCols.includes(assertColumn(k)))
      const updateSql = updates.length
        ? `DO UPDATE SET ${updates.map((k) => `${assertColumn(k)} = excluded.${assertColumn(k)}`).join(', ')}`
        : 'DO NOTHING'
      const sql = `INSERT INTO ${t} (${cols}) VALUES (${placeholders}) ON CONFLICT(${conflictCols}) ${updateSql}`
      db.prepare(sql).run(...vals)
      // 回读
      const conflictColsArr = String(onConflict).split(',').map((s) => s.trim())
      const conflictFilters = conflictColsArr.map((c) => ({ op: 'eq', column: c, value: item[c] }))
      const { rows } = dbSelect(table, { filters: conflictFilters })
      out.push(rows[0] || null)
    }
  })
  run(list)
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
    created_at: row.created_at,
  }
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  db.prepare('INSERT INTO kb_sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt)
  return { token, expiresAt }
}

export function authSignUp(email, password, name) {
  const e = String(email || '').trim().toLowerCase()
  if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Invalid email')
  if (!password || String(password).length < 6) throw new Error('Password should be at least 6 characters')
  const exists = db.prepare('SELECT id FROM kb_users WHERE email = ?').get(e)
  if (exists) throw new Error('User already registered')
  const newId = crypto.randomBytes(16).toString('hex')
  db.prepare('INSERT INTO kb_users (id, email, password_hash, name) VALUES (?, ?, ?, ?)').run(newId, e, hashPassword(password), name || '')
  const row = db.prepare('SELECT * FROM kb_users WHERE id = ?').get(newId)
  const { token, expiresAt } = createSession(row.id)
  return {
    user: publicUser(row),
    session: { access_token: token, token_type: 'bearer', expires_at: expiresAt, user: publicUser(row) },
  }
}

export function authSignIn(email, password) {
  const e = String(email || '').trim().toLowerCase()
  const row = db.prepare('SELECT * FROM kb_users WHERE email = ?').get(e)
  if (!row || !verifyPassword(password, row.password_hash)) throw new Error('Invalid login credentials')
  const { token, expiresAt } = createSession(row.id)
  return {
    user: publicUser(row),
    session: { access_token: token, token_type: 'bearer', expires_at: expiresAt, user: publicUser(row) },
  }
}

export function authSignOut(token) {
  if (token) db.prepare('DELETE FROM kb_sessions WHERE token = ?').run(token)
  return { ok: true }
}

export function authGetUser(token) {
  if (!token) return null
  const row = db.prepare(`
    SELECT u.* FROM kb_sessions s JOIN kb_users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?
  `).get(token, new Date().toISOString())
  return publicUser(row)
}

export function authUpdateUser(token, patch = {}) {
  const user = authGetUser(token)
  if (!user) throw new Error('Not authenticated')
  if (patch.name !== undefined) {
    db.prepare('UPDATE kb_users SET name = ?, updated_at = datetime(\'now\') WHERE id = ?').run(patch.name || '', user.id)
  }
  const row = db.prepare('SELECT * FROM kb_users WHERE id = ?').get(user.id)
  return publicUser(row)
}

export function authResetPassword(email) {
  const e = String(email || '').trim().toLowerCase()
  const row = db.prepare('SELECT id FROM kb_users WHERE email = ?').get(e)
  if (!row) throw new Error('User not found')
  // 本地模式无邮件服务：仅返回成功，提示用户联系管理员或重新注册
  return { ok: true, message: '本地模式不支持邮件重置，请联系管理员或使用新邮箱注册' }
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

export { db }
