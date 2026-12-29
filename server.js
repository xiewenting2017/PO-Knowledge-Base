import express from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import 'dotenv/config'
import {
  dbSelect,
  dbInsert,
  dbUpdate,
  dbDelete,
  dbUpsert,
  authSignIn,
  authSignOut,
  authGetUser,
  authUpdateUser,
  authResetPassword,
  adminListUsers,
  adminCreateUser,
  adminUpdateUser,
  adminResetPassword,
  adminSetUserActive,
  adminDeleteUser,
  listHelpArticles,
  listAllHelpArticles,
  upsertHelpArticle,
  deleteHelpArticle,
  listActiveTemplates,
  adminListTemplates,
  recordTemplateUsage,
  adminCreateTemplate,
  adminUpdateTemplate,
  adminSetTemplateActive,
  adminDeleteTemplate,
  adminGetMenuPermissionConfig,
  adminUpdateRoleMenus,
  USER_OWNED_TABLES,
  BUCKET_DIR,
  STORAGE_ROOT,
  PROJECT_ROOT,
  query,
} from './server/pg-db.js'
import {
  moveArticle,
  moveResource,
  moveTopic,
  moveAttachment,
  copyContent,
} from './server/kb-move.js'
import {
  STORAGE_DRIVER,
  isSupabaseStorage,
  normalizeStoragePath,
  storageSave,
  storageRemove,
  createSignedFileUrl,
} from './server/storage-adapter.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
// Render 等平台通过 PORT 注入端口，本地默认 8787
const PORT = Number(process.env.PORT) || 8787
// 文件上传总开关：默认关闭（Render 磁盘非持久，Storage 接入后再开）
const UPLOADS_ENABLED = String(process.env.UPLOADS_ENABLED || 'false').toLowerCase() === 'true'
const TEMPLATES_DIR = path.join(__dirname, 'public', 'assets', 'templates')
const IMAGES_DIR = path.join(__dirname, 'public', 'assets', 'images')
const META_FILE = path.join(TEMPLATES_DIR, 'templates-meta.json')

// 确保目录存在
if (!fs.existsSync(TEMPLATES_DIR)) {
  fs.mkdirSync(TEMPLATES_DIR, { recursive: true })
}
if (!fs.existsSync(IMAGES_DIR)) {
  fs.mkdirSync(IMAGES_DIR, { recursive: true })
}

// multer 解析 multipart filename 时按 latin1 解码，中文会变乱码（如 SWOTåææ£.docx）
// 典型特征：文件名里同时含有 â/å/æ/ç/è 这类 latin1 高位字符，且还原 utf8 后出现中日韩统一表意文字
function looksLikeMojibake(name) {
  // 必须含有 latin1 高位（0x80-0xFF）字符，否则本身就是正常名字
  if (!/[À-ÿ]/.test(name)) return false
  // 用 latin1 还原成字节，再按 utf8 解码
  let recovered
  try {
    recovered = Buffer.from(name, 'latin1').toString('utf8')
  } catch {
    return false
  }
  // 还原结果必须包含中日韩统一表意文字（说明原本是中文名），且与原名字不同
  return recovered !== name && /[一-鿿]/.test(recovered)
}

function normalizeFilename(raw) {
  if (!raw) return raw
  try {
    return Buffer.from(raw, 'latin1').toString('utf8')
  } catch {
    return raw
  }
}

// 启动时自动扫描模板目录，修复历史乱码文件（重命名 + 同步 meta）
function repairMojibakeFiles() {
  let files
  try {
    files = fs.readdirSync(TEMPLATES_DIR)
  } catch {
    return
  }
  const meta = readMeta()
  let changed = false
  for (const f of files) {
    if (f === 'templates-meta.json' || f.startsWith('.')) continue
    // 仅处理检测到乱码特征的文件，正确中文名跳过，避免二次破坏
    if (!looksLikeMojibake(f)) continue
    const fixed = normalizeFilename(f)
    const src = path.join(TEMPLATES_DIR, f)
    const dst = path.join(TEMPLATES_DIR, fixed)
    if (fs.existsSync(dst)) {
      fs.unlinkSync(src) // 已存在正确文件，直接删除乱码副本
      delete meta[f]
      changed = true
      console.log(`[server] 已删除乱码重复文件: ${f}（正确文件 ${fixed} 已存在）`)
      continue
    }
    fs.renameSync(src, dst)
    const entry = meta[f]
    delete meta[f]
    meta[fixed] = entry || { category: '未分类', uploadedAt: null }
    changed = true
    console.log(`[server] 已修复乱码文件: ${f} -> ${fixed}`)
  }
  if (changed) writeMeta(meta)
}

// 读取元信息（每个上传文件的所属分类）
function readMeta() {
  try {
    return JSON.parse(fs.readFileSync(META_FILE, 'utf-8'))
  } catch {
    return {}
  }
}
function writeMeta(meta) {
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf-8')
}

// 跨域白名单：ALLOWED_ORIGINS（逗号分隔），不再全开 *
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean)
const ALLOW_ALL_ORIGINS = ALLOWED_ORIGINS.includes('*')

app.use((req, res, next) => {
  const origin = req.headers.origin
  const matched = !!origin && (ALLOW_ALL_ORIGINS || ALLOWED_ORIGINS.includes(origin))
  if (matched) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.setHeader('Access-Control-Max-Age', '600')
  }
  if (req.method === 'OPTIONS') {
    // 预检：非白名单来源直接拒绝；无 Origin（curl / 健康检查）照常放行
    if (origin && !matched) return res.sendStatus(403)
    return res.sendStatus(204)
  }
  next()
})

app.use(express.json({ limit: '20mb' }))

// 健康检查（公开，供 Render 探活）
app.get('/api/health', (req, res) => res.json({ ok: true }))

app.use('/assets/templates', express.static(TEMPLATES_DIR))
app.use('/assets/images', express.static(IMAGES_DIR))
// 本地模式保留静态附件访问；Supabase 私有 bucket 统一走鉴权后的 signed URL。
if (!isSupabaseStorage()) app.use('/storage/attachments', express.static(BUCKET_DIR))

// ============================================================
// 统一鉴权：业务接口必须携带登录 token（kb_sessions），公开接口显式白名单
// 放行：/api/health、/api/auth/{signup,signin,signout,user,reset-password}、静态资源
// 保护：/api/db/*、/api/ai/*、/api/files/*、/api/storage/*、/api/upload*、/api/templates*、/api/auth/update
// ============================================================
const PROTECTED_PATHS = [
  '/api/db',
  '/api/ai',
  '/api/files',
  '/api/storage',
  '/api/upload',
  '/api/upload-image',
  '/api/templates',
  '/api/auth/update',
  '/api/admin',
  '/api/help',
  '/api/kb',
]

async function requireAuth(req, res, next) {
  // <img>/<iframe> 无法设置请求头，允许 /api/files 通过 ?token= 传参
  const token = bearerToken(req) || String(req.query?.token || '').trim()
  if (!token) return res.status(401).json({ error: '未登录或登录已过期' })
  try {
    const user = await authGetUser(token)
    if (!user) return res.status(401).json({ error: '未登录或登录已过期' })
    req.authUser = user
    req.authToken = token
    next()
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
}

app.use((req, res, next) => {
  if (!PROTECTED_PATHS.some((p) => req.path === p || req.path.startsWith(`${p}/`))) return next()
  return requireAuth(req, res, next)
})

// 菜单权限校验：必须已通过 requireAuth，且当前用户菜单包含指定 key
function requireMenu(menuKey) {
  return (req, res, next) => {
    const menus = Array.isArray(req.authUser?.menus) ? req.authUser.menus : []
    if (!menus.includes(menuKey)) {
      return res.status(403).json({ error: '无权限访问该功能', code: 'FORBIDDEN_MENU', menu: menuKey })
    }
    next()
  }
}

// 仅系统管理员（数据/人员管理类敏感操作）
function requireSuperAdmin(req, res, next) {
  if (req.authUser?.role !== 'super_admin') {
    return res.status(403).json({ error: '仅系统管理员可访问', code: 'FORBIDDEN_ROLE' })
  }
  next()
}

// 通用 /api/db 的归属隔离：普通用户只能读写自己的数据
function effectiveUserId(req) {
  return String(req.authUser?.id || '')
}

function enforceOwnedFilters(table, filters = [], userId) {
  if (!USER_OWNED_TABLES.has(table)) return filters
  return [...(Array.isArray(filters) ? filters : []), { op: 'eq', column: 'user_id', value: userId }]
}

function enforceOwnedRows(table, rows, userId) {
  if (!USER_OWNED_TABLES.has(table)) return rows
  const list = Array.isArray(rows) ? rows : [rows]
  return list.map((r) => ({ ...(r || {}), user_id: userId }))
}

// 兼容旧调用名（避免其它位置引用报错）
function requireAdmin(req, res, next) {
  return requireSuperAdmin(req, res, next)
}

// ============================================================
// 本地 SQLite 数据 API（替代 Supabase PostgREST）
// ============================================================

// 通用查询：POST /api/db/:table/query
app.post('/api/db/:table/query', async (req, res) => {
  try {
    const body = { ...(req.body || {}) }
    body.filters = enforceOwnedFilters(req.params.table, body.filters, effectiveUserId(req))
    const result = await dbSelect(req.params.table, body)
    res.json(result)
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/query 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// 插入：POST /api/db/:table/insert  body: { rows: {...} | [...] }
app.post('/api/db/:table/insert', async (req, res) => {
  try {
    const uid = effectiveUserId(req)
    const rawRows = req.body?.rows ?? req.body
    const rows = USER_OWNED_TABLES.has(req.params.table) ? enforceOwnedRows(req.params.table, rawRows, uid) : rawRows
    if (USER_OWNED_TABLES.has(req.params.table) && !Array.isArray(rawRows)) {
      const out = await dbInsert(req.params.table, rows[0])
      return res.json({ rows: out })
    }
    const out = await dbInsert(req.params.table, rows)
    res.json({ rows: out })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/insert 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// 更新：POST /api/db/:table/update  body: { values, filters, or }
app.post('/api/db/:table/update', async (req, res) => {
  try {
    const uid = effectiveUserId(req)
    const values = { ...(req.body?.values || {}) }
    if (USER_OWNED_TABLES.has(req.params.table)) values.user_id = uid
    const filters = enforceOwnedFilters(req.params.table, req.body?.filters, uid)
    const rows = await dbUpdate(req.params.table, values, filters, req.body?.or || null)
    res.json({ rows })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/update 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// 删除：POST /api/db/:table/delete  body: { filters, or }
app.post('/api/db/:table/delete', async (req, res) => {
  try {
    const filters = enforceOwnedFilters(req.params.table, req.body?.filters, effectiveUserId(req))
    const rows = await dbDelete(req.params.table, filters, req.body?.or || null)
    res.json({ rows })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/delete 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// upsert：POST /api/db/:table/upsert  body: { rows, onConflict }
app.post('/api/db/:table/upsert', async (req, res) => {
  try {
    const uid = effectiveUserId(req)
    const rawRows = req.body?.rows ?? req.body
    const rows = USER_OWNED_TABLES.has(req.params.table) ? enforceOwnedRows(req.params.table, rawRows, uid) : rawRows
    // onConflictRows 保持原结构（单对象或数组）
    const upsertPayload = USER_OWNED_TABLES.has(req.params.table) && !Array.isArray(rawRows) ? rows[0] : rows
    const out = await dbUpsert(req.params.table, upsertPayload, req.body?.onConflict || 'id')
    res.json({ rows: out })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/upsert 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// ============================================================
// 本地认证 API（替代 Supabase Auth）
// ============================================================

function bearerToken(req) {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7).trim() : ''
}

app.post('/api/auth/signup', async (req, res) => {
  // 公开注册已关闭：账号一律由管理员在「用户管理」中预置
  res.status(403).json({ error: '当前仅支持管理员预置账号' })
})

app.post('/api/auth/signin', async (req, res) => {
  try {
    const { email, password } = req.body || {}
    res.json(await authSignIn(email, password))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/signout', async (req, res) => {
  try {
    res.json(await authSignOut(bearerToken(req)))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.get('/api/auth/user', async (req, res) => {
  try {
    res.json({ user: await authGetUser(bearerToken(req)) })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/update', async (req, res) => {
  try {
    res.json({ user: await authUpdateUser(bearerToken(req), req.body || {}) })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    res.json(await authResetPassword(req.body?.email))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// ============================================================
// 管理员：用户管理（预置账号 + 白名单登录）
// 全部接口先经统一鉴权（requireAuth），再做 admin 角色校验
// ============================================================

// 列表：GET /api/admin/users
app.get('/api/admin/users', requireMenu('user_management'), async (req, res) => {
  try {
    res.json({ users: await adminListUsers() })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// 新增：POST /api/admin/users  body: { email, password, name, role }
app.post('/api/admin/users', requireMenu('user_management'), async (req, res) => {
  try {
    const role = String(req.body?.role || 'user')
    if (role !== 'user' && req.authUser?.role !== 'super_admin') {
      return res.status(403).json({ error: '仅系统管理员可创建管理员账号' })
    }
    const user = await adminCreateUser(req.body || {})
    res.json({ user })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 编辑用户：POST /api/admin/users/:id  body: { email, name, role }
app.post('/api/admin/users/:id', requireMenu('user_management'), async (req, res) => {
  try {
    const user = await adminUpdateUser(req.params.id, req.body || {}, req.authUser?.id, req.authUser?.role)
    res.json({ user })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 重置密码：POST /api/admin/users/:id/password  body: { password }
app.post('/api/admin/users/:id/password', requireMenu('user_management'), async (req, res) => {
  try {
    const user = await adminResetPassword(req.params.id, req.body?.password)
    res.json({ user })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 启用 / 停用：POST /api/admin/users/:id/status  body: { is_active }
app.post('/api/admin/users/:id/status', requireMenu('user_management'), async (req, res) => {
  try {
    const user = await adminSetUserActive(req.params.id, req.body?.is_active, req.authUser?.id)
    res.json({ user })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 删除用户：DELETE /api/admin/users/:id（名下已有工作空间时拒绝并提示改用停用）
app.delete('/api/admin/users/:id', requireMenu('user_management'), async (req, res) => {
  try {
    const user = await adminDeleteUser(req.params.id, req.authUser?.id)
    res.json({ ok: true, user })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 菜单权限矩阵：GET/PUT /api/admin/menus（仅系统管理员）
app.get('/api/admin/menus', requireSuperAdmin, async (req, res) => {
  try {
    res.json(await adminGetMenuPermissionConfig())
  } catch (e) {
    console.error('[API] /api/admin/menus 错误:', e.message)
    res.status(500).json({ error: e.message })
  }
})

app.put('/api/admin/menus', requireSuperAdmin, async (req, res) => {
  try {
    const result = await adminUpdateRoleMenus(req.body?.role, req.body?.menus, req.authUser?.id)
    res.json(result)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// ============================================================
// 知识库模板：登录用户只读启用模板 + 记录使用；管理员模板管理（requireAdmin）
// ============================================================

app.get('/api/templates', async (req, res) => {
  try {
    res.json({ templates: await listActiveTemplates() })
  } catch (e) {
    console.error('[API] /api/templates 错误:', e.message)
    res.status(500).json({ error: e.message })
  }
})

// 记录模板使用（创建 / 套用成功后调用），用于管理员删除保护
app.post('/api/templates/usage', async (req, res) => {
  try {
    await recordTemplateUsage(req.body || {}, req.authUser?.id)
    res.json({ ok: true })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.get('/api/admin/templates', requireMenu('templates'), async (req, res) => {
  try {
    res.json({ templates: await adminListTemplates() })
  } catch (e) {
    console.error('[API] /api/admin/templates 错误:', e.message)
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/admin/templates', requireMenu('templates'), async (req, res) => {
  try {
    const template = await adminCreateTemplate(req.body || {}, req.authUser?.id)
    res.json({ template })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/admin/templates/:key/status', requireMenu('templates'), async (req, res) => {
  try {
    const template = await adminSetTemplateActive(req.params.key, req.body?.isActive === true, req.authUser?.id)
    res.json({ template })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/admin/templates/:key', requireMenu('templates'), async (req, res) => {
  try {
    const template = await adminUpdateTemplate(req.params.key, req.body || {}, req.authUser?.id)
    res.json({ template })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.delete('/api/admin/templates/:key', requireMenu('templates'), async (req, res) => {
  try {
    const result = await adminDeleteTemplate(req.params.key)
    if (!result.deleted) {
      return res.status(409).json({
        error: `该模板已被 ${result.usedCount} 个工作区使用，不能物理删除，请改为停用`,
        deleted: false,
        usedCount: result.usedCount,
      })
    }
    res.json({ ok: true, deleted: true })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// ============================================================
// 帮助中心：所有登录用户只读已发布内容；仅管理员可保存
// ============================================================

// 列表：GET /api/help/articles
app.get('/api/help/articles', requireMenu('help'), async (req, res) => {
  try {
    res.json({ articles: await listHelpArticles() })
  } catch (e) {
    console.error('[API] /api/help/articles 错误:', e.message)
    res.status(500).json({ error: e.message })
  }
})

// 管理员获取全部帮助模块（含未发布）：GET /api/admin/help/articles
app.get('/api/admin/help/articles', requireSuperAdmin, async (req, res) => {
  try {
    res.json({ articles: await listAllHelpArticles() })
  } catch (e) {
    console.error('[API] /api/admin/help/articles 错误:', e.message)
    res.status(500).json({ error: e.message })
  }
})

// 删除帮助模块：DELETE /api/admin/help/articles/:key
app.delete('/api/admin/help/articles/:key', requireSuperAdmin, async (req, res) => {
  try {
    const ok = await deleteHelpArticle(req.params.key)
    if (!ok) return res.status(404).json({ error: '模块不存在或已被删除' })
    res.json({ ok: true })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 保存：POST /api/admin/help/articles  body: { module_key, title, content, media_url, poster_url, sort_order, is_published }
app.post('/api/admin/help/articles', requireSuperAdmin, async (req, res) => {
  try {
    const article = await upsertHelpArticle(req.body || {}, req.authUser?.id)
    res.json({ article })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 帮助中心媒体上传：POST /api/admin/help/upload  multipart: file + kind(image|video)
// 仅管理员可调用；复用 Supabase Storage（attachments bucket）的 help/ 前缀；不做转码
// 视频上限按 Supabase Storage 默认全局 50MB 对齐，前后端保持一致
const HELP_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp'])
const HELP_VIDEO_EXTS = new Set(['mp4', 'webm'])
const HELP_IMAGE_MAX_MB = 10
const HELP_VIDEO_MAX_MB = 50
const HELP_UPLOAD_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
}
const helpMediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: HELP_VIDEO_MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = (path.extname(normalizeFilename(file.originalname || '')) || '').replace(/^\./, '').toLowerCase()
    if (!HELP_IMAGE_EXTS.has(ext) && !HELP_VIDEO_EXTS.has(ext)) {
      return cb(new Error('仅支持 jpg/png/webp 图片或 mp4/webm 视频'))
    }
    // 记录扩展名，供超限错误按图片/视频给出准确上限文案
    req.helpUploadExt = ext
    cb(null, true)
  },
})

app.post('/api/admin/help/upload', requireSuperAdmin, (req, res, next) => {
  helpMediaUpload.single('file')(req, res, (err) => {
    if (!err) return next()
    if (err.code === 'LIMIT_FILE_SIZE') {
      const isImageFile = HELP_IMAGE_EXTS.has(req.helpUploadExt || '')
      const msg = isImageFile
        ? `图片不能超过 ${HELP_IMAGE_MAX_MB}MB，请压缩后重试`
        : `视频不能超过 ${HELP_VIDEO_MAX_MB}MB，请压缩或裁剪后重试`
      return res.status(400).json({ error: msg })
    }
    return res.status(400).json({ error: err.message || '文件上传失败' })
  })
}, async (req, res) => {
  try {
    if (!UPLOADS_ENABLED) return res.status(503).json({ error: '当前环境未启用文件上传' })
    if (!req.file) return res.status(400).json({ error: '未收到文件' })
    const kind = String(req.body?.kind || '').trim().toLowerCase()
    const ext = (path.extname(normalizeFilename(req.file.originalname || '')) || '').replace(/^\./, '').toLowerCase()
    const isImage = HELP_IMAGE_EXTS.has(ext)
    const isVideo = HELP_VIDEO_EXTS.has(ext)
    if (!isImage && !isVideo) return res.status(400).json({ error: '仅支持 jpg/png/webp 图片或 mp4/webm 视频' })
    if (kind && kind !== 'image' && kind !== 'video') return res.status(400).json({ error: '上传类型不正确' })
    if (kind === 'image' && !isImage) return res.status(400).json({ error: '上传图片仅支持 jpg/png/webp' })
    if (kind === 'video' && !isVideo) return res.status(400).json({ error: '上传视频仅支持 mp4/webm' })
    if (isImage && req.file.size > HELP_IMAGE_MAX_MB * 1024 * 1024) {
      return res.status(400).json({ error: `图片不能超过 ${HELP_IMAGE_MAX_MB}MB，请压缩后重试` })
    }
    if (isVideo && req.file.size > HELP_VIDEO_MAX_MB * 1024 * 1024) {
      return res.status(400).json({ error: `视频不能超过 ${HELP_VIDEO_MAX_MB}MB，请压缩或裁剪后重试` })
    }
    const rand = Math.random().toString(36).slice(2, 10)
    const objectPath = `help/${Date.now()}-${rand}.${ext}`
    const saved = await storageSave(objectPath, req.file.buffer, HELP_UPLOAD_MIME[ext] || req.file.mimetype)
    let signedUrl = ''
    try {
      signedUrl = (await createSignedFileUrl(saved.path)).url
    } catch (signErr) {
      console.warn('[help-upload] 生成预览签名失败:', signErr?.message)
    }
    res.json({ path: saved.path, url: saved.url, signedUrl })
  } catch (e) {
    const raw = String(e?.message || '')
    // 存储层超限（如 Supabase 返回 payload too large / exceeded maximum allowed size）转成明确提示
    if (/maximum allowed size|exceeded|payload too large|entity too large|413/i.test(raw)) {
      const isImageFile = HELP_IMAGE_EXTS.has(req.helpUploadExt || '')
      const limitMb = isImageFile ? HELP_IMAGE_MAX_MB : HELP_VIDEO_MAX_MB
      const sizeMb = req.file?.size ? (req.file.size / 1024 / 1024).toFixed(1) : ''
      const label = isImageFile ? '图片' : '视频'
      return res.status(400).json({
        error: `${label}超过存储上限 ${limitMb}MB${sizeMb ? `（当前 ${sizeMb}MB）` : ''}，请压缩或裁剪后重试`,
      })
    }
    res.status(400).json({ error: e.message })
  }
})

// ============================================================
// 本地文件存储 API（替代 Supabase Storage）
// ============================================================

// 知识库附件格式策略（与前端 accept 同一口径）：
// - pdf/docx/doc/xlsx/xls/csv/md/txt/pptx/ppt 走正文解析（doc/ppt 仅作附件保存）
// - 图片类覆盖封面图 / 正文图片 / 富文本插图的既有上传入口
// - 其余格式允许作为附件上传（不解析正文），仅拦截可执行 / 脚本类文件
const STORAGE_BLOCKED_EXTS = new Set([
  'exe', 'com', 'bat', 'cmd', 'msi', 'scr', 'vbs', 'vbe', 'js', 'jse',
  'ps1', 'sh', 'dll', 'jar', 'hta', 'reg', 'apk',
])
const STORAGE_UPLOAD_MAX_MB = 20

const storageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: STORAGE_UPLOAD_MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = (path.extname(normalizeFilename(file.originalname || '')) || '').replace(/^\./, '').toLowerCase()
    if (STORAGE_BLOCKED_EXTS.has(ext)) {
      return cb(new Error(`不支持上传可执行文件（.${ext}）`))
    }
    cb(null, true)
  },
})

// 上传：POST /api/storage/upload  multipart: file + objectPath
// multer 的错误（超限 / 格式不允许）需要在路由内转成 JSON，否则会落到默认 HTML 错误页
app.post('/api/storage/upload', (req, res, next) => {
  storageUpload.single('file')(req, res, (err) => {
    if (!err) return next()
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? `文件不能超过 ${STORAGE_UPLOAD_MAX_MB}MB，请压缩后重试`
      : (err.message || '文件上传失败')
    return res.status(400).json({ error: msg })
  })
}, async (req, res) => {
  // 客户端在等待响应期间断开（超时 / 关闭弹窗 / 切后台）时，前端不会再去写数据库，
  // 此时刚写入存储的对象必须清理，否则会留下「存储有对象、库里无记录」的半条数据。
  let clientGone = false
  res.on('close', () => { if (!res.writableEnded) clientGone = true })
  try {
    if (!UPLOADS_ENABLED) return res.status(503).json({ error: '当前环境未启用文件上传' })
    if (!req.file) return res.status(400).json({ error: '未收到文件' })
    const objectPath = req.body?.objectPath || req.file.originalname
    const saved = await storageSave(objectPath, req.file.buffer, req.file.mimetype)
    if (clientGone) {
      try { await storageRemove(saved.path || objectPath) } catch (cleanupErr) {
        console.warn('[storage] 客户端已断开，清理上传对象失败:', cleanupErr?.message)
      }
      return
    }
    res.json(saved)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 删除：POST /api/storage/remove  body: { paths: [...] }
app.post('/api/storage/remove', async (req, res) => {
  try {
    const paths = Array.isArray(req.body?.paths) ? req.body.paths : [req.body?.path].filter(Boolean)
    const results = []
    for (const p of paths) results.push({ path: p, ...await storageRemove(p) })
    res.json({ ok: results.every((r) => r.ok), results })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 获取短期访问地址：按当前登录用户校验附件归属，signed URL 不写入数据库。
app.post('/api/storage/sign', async (req, res) => {
  try {
    const storagePath = normalizeStoragePath(req.body?.path)
    // 帮助中心媒体（help/ 前缀）为全局只读内容：登录用户均可获取短期访问地址
    if (storagePath.startsWith('help/')) return res.json(await createSignedFileUrl(storagePath))
    const userId = String(req.authUser?.id || '')
    const { rows } = await query(
      `SELECT 1 FROM kb_stage_resources WHERE user_id = $1 AND storage_path = $2
       UNION ALL
       SELECT 1 FROM kb_articles WHERE user_id = $1 AND attachment_path = $2
       UNION ALL
       SELECT 1 FROM article_attachments WHERE user_id = $1 AND object_path = $2
       LIMIT 1`,
      [userId, storagePath],
    )
    if (!rows.length) return res.status(404).json({ error: '文件记录不存在或无权访问' })
    res.json(await createSignedFileUrl(storagePath))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 预览：GET /api/files/:id —— 按 kb_stage_resources 记录返回真实文件流 + 正确 Content-Type
const FILE_MIME_BY_EXT = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
}
// 把 kb_stage_resources 记录里的 storage_path / file_url 映射为真实物理文件路径：
// 兼容相对路径、绝对 URL、/storage/attachments 前缀、中文/空格 URL 编码不一致、历史遗留目录等
function resolveStoredFile(row) {
  const relCandidates = []
  const pushRel = (p) => {
    const s = String(p || '').trim().replace(/\\/g, '/').replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+/, '')
    if (!s) return
    const variants = [s]
    try {
      const decoded = decodeURIComponent(s)
      if (decoded !== s) variants.push(decoded)
    } catch {}
    for (const v of variants) {
      const stripped = v.replace(/^storage\/attachments\//, '').replace(/^storage\//, '')
      if (stripped && !relCandidates.includes(stripped)) relCandidates.push(stripped)
    }
  }
  if (row.storage_path) pushRel(row.storage_path)
  if (row.file_url) pushRel(row.file_url)

  const roots = [
    BUCKET_DIR, // public/assets/storage/attachments
    STORAGE_ROOT, // public/assets/storage
    path.join(PROJECT_ROOT, 'local-uploads'),
    path.join(PROJECT_ROOT, 'public', 'uploads'),
  ]
  for (const rel of relCandidates) {
    for (const root of roots) {
      const full = path.resolve(root, rel)
      if (!full.startsWith(path.resolve(root) + path.sep)) continue
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return full
      } catch {}
      // 中文/空格编码不一致：在目标目录内按 basename（URL 解码后）兜底匹配
      try {
        const dir = path.dirname(full)
        if (!fs.existsSync(dir)) continue
        const base = path.basename(full)
        const decodedBase = (() => {
          try { return decodeURIComponent(base) } catch { return base }
        })()
        const match = fs.readdirSync(dir).find((n) => {
          if (n === base || n === decodedBase) return true
          try { return decodeURIComponent(n) === decodedBase } catch { return false }
        })
        if (match) {
          const hit = path.join(dir, match)
          if (fs.statSync(hit).isFile()) return hit
        }
      } catch {}
    }
  }
  // 最后兜底：在附件目录内递归按文件名（含 URL 解码后）匹配，解决目录层级/文件名编码漂移
  const baseNames = relCandidates.map((r) => path.basename(r)).filter(Boolean)
  for (const base of baseNames) {
    const decodedBase = (() => {
      try { return decodeURIComponent(base) } catch { return base }
    })()
    const stack = [BUCKET_DIR]
    while (stack.length) {
      const dir = stack.pop()
      let entries = []
      try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
      for (const ent of entries) {
        const full = path.join(dir, ent.name)
        if (ent.isDirectory()) { stack.push(full); continue }
        if (ent.name === base || ent.name === decodedBase) return full
      }
    }
  }
  return ''
}

app.get('/api/files/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim()
    const supabaseMode = isSupabaseStorage()
    const uid = String(req.authUser?.id || '')
    const { rows } = await query(
      'SELECT * FROM kb_stage_resources WHERE id = $1 AND (user_id = $2 OR owner_id = $2 OR $3 = TRUE)',
      [id, uid, req.authUser?.role === 'super_admin'],
    )
    const row = rows[0]
    if (!row) return res.status(404).json({ error: '文件记录不存在或无权访问' })

    if (supabaseMode) {
      const signed = await createSignedFileUrl(row.storage_path || row.file_url)
      return res.redirect(302, signed.url)
    }

    const full = resolveStoredFile(row)
    if (!full) {
      console.warn('[api/files] 文件不存在:', {
        id,
        name: row.name,
        file_name: row.file_name,
        file_url: row.file_url,
        storage_path: row.storage_path,
      })
      return res.status(404).json({ error: '文件不存在，请重新上传' })
    }

    const name = row.file_name || path.basename(full) || 'file'
    const ext = (String(name).split('.').pop() || path.extname(full).slice(1)).toLowerCase()
    res.setHeader('Content-Type', FILE_MIME_BY_EXT[ext] || 'application/octet-stream')
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`)
    fs.createReadStream(full).pipe(res)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ============ 附件在线编辑：持久化编辑结构 + 导出编辑后文件 ============
// 说明：
//   - 原始文件仍保留在 Storage，不覆盖 file_url / storage_path
//   - edited_content 存编辑后的表格/文本 JSON；search_text 同步更新，供现有检索使用
//   - edit_history 保存最近 5 版快照，支持撤销；original_search_text 支持恢复原文件
const EDIT_MAX_JSON_BYTES = 5 * 1024 * 1024
const EDIT_MAX_ROWS = 5000
const EDIT_MAX_COLS = 200
const EDIT_MAX_CELLS = 50000
const EDIT_MAX_TEXT_LENGTH = 2 * 1024 * 1024
const EDIT_HISTORY_LIMIT = 5

function stageResourceFileName(row) {
  return String(row?.file_name || row?.name || 'file')
}

function stageResourceExt(row) {
  const fileName = String(row?.file_name || '').trim()
  if (fileName.includes('.')) return fileName.split('.').pop().toLowerCase().replace(/^\./, '')
  const name = String(row?.name || '').trim()
  if (name.includes('.')) return name.split('.').pop().toLowerCase().replace(/^\./, '')
  return String(row?.file_type || '').toLowerCase().replace(/^\./, '')
}

function editableKindFromExt(ext) {
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx'
  if (ext === 'csv') return 'csv'
  if (ext === 'md' || ext === 'txt') return 'text'
  return ''
}

function parseJsonValue(value) {
  if (value == null || value === '') return null
  if (typeof value === 'object') return value
  try { return JSON.parse(String(value)) } catch { return null }
}

function parseEditHistory(value) {
  const parsed = parseJsonValue(value)
  return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') : []
}

function normalizeEditedContent(raw, row) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('编辑内容格式错误')
  const ext = stageResourceExt(row)
  const kind = editableKindFromExt(ext)
  if (!kind) throw new Error('该文件类型不支持在线编辑')
  if (raw.kind && raw.kind !== kind) throw new Error('编辑内容类型与文件类型不一致')

  const base = {
    version: 1,
    kind,
    fileExt: ext,
    fileName: stageResourceFileName(row),
    updatedAt: new Date().toISOString(),
  }
  if (kind === 'text') {
    if (typeof raw.text !== 'string') throw new Error('正文内容格式错误')
    if (raw.text.length > EDIT_MAX_TEXT_LENGTH) throw new Error('正文内容过大，请精简后保存')
    return { ...base, sheets: [], text: raw.text }
  }

  const rawSheets = Array.isArray(raw.sheets) && raw.sheets.length ? raw.sheets : [{ name: 'Sheet1', rows: [] }]
  if (rawSheets.length > 20) throw new Error('工作表数量过多，最多支持 20 个')
  let totalCells = 0
  const sheets = rawSheets.map((sheet, si) => {
    if (!sheet || typeof sheet !== 'object' || Array.isArray(sheet)) throw new Error('工作表内容格式错误')
    const rawRows = Array.isArray(sheet.rows) ? sheet.rows : []
    if (rawRows.length > EDIT_MAX_ROWS) throw new Error(`表格行数过多，最多支持 ${EDIT_MAX_ROWS} 行`)
    const rows = rawRows.map((r) => {
      if (!Array.isArray(r)) throw new Error('表格行格式错误')
      if (r.length > EDIT_MAX_COLS) throw new Error(`表格列数过多，最多支持 ${EDIT_MAX_COLS} 列`)
      totalCells += r.length
      return r.map((c) => (c == null ? '' : String(c)))
    })
    if (totalCells > EDIT_MAX_CELLS) throw new Error(`表格内容过大，最多支持 ${EDIT_MAX_CELLS} 个单元格`)
    return { name: String(sheet.name || `Sheet${si + 1}`).slice(0, 80), rows }
  })
  return { ...base, sheets, text: null }
}

function buildEditedSearchText(content) {
  if (!content) return ''
  if (content.kind === 'text') return String(content.text || '').trim()
  const sheets = Array.isArray(content.sheets) ? content.sheets : []
  return sheets
    .map((sheet) => (Array.isArray(sheet?.rows) ? sheet.rows : [])
      .map((row) => (Array.isArray(row) ? row : []).map((c) => (c == null ? '' : String(c))).join('\t'))
      .join('\n'))
    .filter((t) => t.trim())
    .join('\n\n')
    .trim()
}

function editedExportStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function safeEditedBaseName(row, content) {
  const raw = String(content?.fileName || stageResourceFileName(row) || 'file')
  const noExt = raw.replace(/\.[^.]+$/, '') || 'file'
  return noExt.replace(/[\\/:*?"<>|]/g, '_')
}

function buildEditedCsv(content) {
  const rows = Array.isArray(content?.sheets?.[0]?.rows) ? content.sheets[0].rows : []
  const escapeCell = (cell) => {
    const s = cell == null ? '' : String(cell)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return rows.map((row) => (Array.isArray(row) ? row : []).map(escapeCell).join(',')).join('\r\n')
}

async function buildEditedXlsxBuffer(content) {
  const mod = await import('exceljs')
  const ExcelJS = mod.default || mod
  const wb = new ExcelJS.Workbook()
  const sheets = Array.isArray(content?.sheets) && content.sheets.length ? content.sheets : [{ name: 'Sheet1', rows: [] }]
  const usedNames = new Set()
  sheets.forEach((sheet, index) => {
    let name = String(sheet?.name || `Sheet${index + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${index + 1}`
    let candidate = name
    let suffix = 1
    while (usedNames.has(candidate.toLowerCase())) {
      const trimmed = name.slice(0, 31 - String(suffix).length - 1)
      candidate = `${trimmed}(${suffix})`
      suffix += 1
    }
    usedNames.add(candidate.toLowerCase())
    const ws = wb.addWorksheet(candidate)
    const rows = Array.isArray(sheet?.rows) ? sheet.rows : []
    rows.forEach((row) => ws.addRow(Array.isArray(row) ? row : []))
  })
  const arrayBuffer = await wb.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer)
}

async function loadStageResourceForRequest(id, req) {
  const uid = String(req.authUser?.id || '')
  const { rows } = await query(
    'SELECT * FROM kb_stage_resources WHERE id = $1 AND (user_id = $2 OR owner_id = $2)',
    [id, uid],
  )
  return rows[0] || null
}

function withOwnerFilter(req, params) {
  return {
    clause: ` AND user_id = $${params.length + 1}`,
    params: [...params, String(req.authUser?.id || '')],
  }
}

function editStateResponse(row) {
  const content = parseJsonValue(row?.edited_content)
  const history = parseEditHistory(row?.edit_history)
  return {
    hasEdits: !!content,
    editedContent: content,
    editedAt: row?.edited_at || null,
    searchText: row?.search_text || '',
    canUndo: history.length > 0,
    historyCount: history.length,
  }
}

// 读取编辑状态：GET /api/files/:id/edit
app.get('/api/files/:id/edit', async (req, res) => {
  try {
    const row = await loadStageResourceForRequest(String(req.params.id || '').trim(), req)
    if (!row) return res.status(404).json({ error: '文件记录不存在或无权访问' })
    res.json(editStateResponse(row))
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// 保存编辑：PUT /api/files/:id/edit  body: { editedContent }
app.put('/api/files/:id/edit', async (req, res) => {
  try {
    const row = await loadStageResourceForRequest(String(req.params.id || '').trim(), req)
    if (!row) return res.status(404).json({ error: '文件记录不存在或无权访问' })

    let content
    try {
      content = normalizeEditedContent(req.body?.editedContent, row)
    } catch (err) {
      return res.status(400).json({ error: err.message })
    }
    const contentJson = JSON.stringify(content)
    if (Buffer.byteLength(contentJson, 'utf8') > EDIT_MAX_JSON_BYTES) {
      return res.status(413).json({ error: '编辑内容过大，请精简后保存' })
    }

    const searchText = buildEditedSearchText(content)
    const prevContent = parseJsonValue(row.edited_content)
    const prevSearchText = row.search_text == null ? '' : String(row.search_text)
    const history = parseEditHistory(row.edit_history)
    history.push({
      editedContent: prevContent,
      editedAt: row.edited_at || null,
      searchText: prevSearchText,
      savedAt: new Date().toISOString(),
    })
    const nextHistory = history.slice(-EDIT_HISTORY_LIMIT)
    const originalSearchText = row.original_search_text != null ? row.original_search_text : prevSearchText
    const now = new Date().toISOString()

    const { clause, params } = withOwnerFilter(req, [
      contentJson,
      now,
      JSON.stringify(nextHistory),
      originalSearchText,
      searchText || null,
      row.id,
    ])
    const { rows } = await query(
      `UPDATE kb_stage_resources
       SET edited_content = $1, edited_at = $2, edit_history = $3, original_search_text = $4, search_text = $5
       WHERE id = $6${clause}
       RETURNING id, edited_at, search_text`,
      params,
    )
    res.json({
      ok: true,
      id: rows[0]?.id || row.id,
      hasEdits: true,
      editedContent: content,
      editedAt: rows[0]?.edited_at || now,
      searchText: rows[0]?.search_text || '',
      canUndo: nextHistory.length > 0,
      historyCount: nextHistory.length,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// 撤销上次保存：POST /api/files/:id/edit/undo
app.post('/api/files/:id/edit/undo', async (req, res) => {
  try {
    const row = await loadStageResourceForRequest(String(req.params.id || '').trim(), req)
    if (!row) return res.status(404).json({ error: '文件记录不存在或无权访问' })

    const history = parseEditHistory(row.edit_history)
    if (!history.length) return res.status(400).json({ error: '没有可撤销的编辑版本' })

    const snapshot = history.pop()
    const prevContent = snapshot.editedContent == null ? null : JSON.stringify(snapshot.editedContent)
    const prevSearchText = snapshot.searchText == null ? null : String(snapshot.searchText)
    const prevEditedAt = snapshot.editedAt || null
    const { clause, params } = withOwnerFilter(req, [
      prevContent,
      prevEditedAt,
      JSON.stringify(history),
      prevSearchText,
      row.id,
    ])
    const { rows } = await query(
      `UPDATE kb_stage_resources
       SET edited_content = $1, edited_at = $2, edit_history = $3, search_text = $4
       WHERE id = $5${clause}
       RETURNING *`,
      params,
    )
    const updated = rows[0] || { ...row, edited_content: prevContent, edited_at: prevEditedAt, edit_history: JSON.stringify(history), search_text: prevSearchText }
    res.json({ ok: true, ...editStateResponse(updated) })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// 恢复原文件：POST /api/files/:id/edit/reset
app.post('/api/files/:id/edit/reset', async (req, res) => {
  try {
    const row = await loadStageResourceForRequest(String(req.params.id || '').trim(), req)
    if (!row) return res.status(404).json({ error: '文件记录不存在或无权访问' })

    const history = parseEditHistory(row.edit_history)
    const prevContent = parseJsonValue(row.edited_content)
    if (prevContent) {
      history.push({
        editedContent: prevContent,
        editedAt: row.edited_at || null,
        searchText: row.search_text == null ? '' : String(row.search_text),
        savedAt: new Date().toISOString(),
      })
    }
    const nextHistory = history.slice(-EDIT_HISTORY_LIMIT)
    const originalSearchText = row.original_search_text != null
      ? row.original_search_text
      : (row.search_text == null ? null : String(row.search_text))
    const { clause, params } = withOwnerFilter(req, [
      JSON.stringify(nextHistory),
      originalSearchText || null,
      row.id,
    ])
    const { rows } = await query(
      `UPDATE kb_stage_resources
       SET edited_content = NULL, edited_at = NULL, edit_history = $1, search_text = $2
       WHERE id = $3${clause}
       RETURNING *`,
      params,
    )
    const updated = rows[0] || { ...row, edited_content: null, edited_at: null, edit_history: JSON.stringify(nextHistory), search_text: originalSearchText || null }
    res.json({ ok: true, ...editStateResponse(updated) })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// 导出编辑后文件：GET /api/files/:id/export
app.get('/api/files/:id/export', async (req, res) => {
  try {
    const row = await loadStageResourceForRequest(String(req.params.id || '').trim(), req)
    if (!row) return res.status(404).json({ error: '文件记录不存在或无权访问' })

    const content = parseJsonValue(row.edited_content)
    if (!content) return res.status(409).json({ error: '尚未保存编辑内容，请先编辑并保存' })

    const kind = content.kind || editableKindFromExt(stageResourceExt(row))
    let buffer
    let outExt
    let contentType
    if (kind === 'xlsx') {
      buffer = await buildEditedXlsxBuffer(content)
      outExt = 'xlsx'
      contentType = FILE_MIME_BY_EXT.xlsx
    } else if (kind === 'csv') {
      buffer = Buffer.from(`\uFEFF${buildEditedCsv(content)}`, 'utf8')
      outExt = 'csv'
      contentType = FILE_MIME_BY_EXT.csv
    } else if (kind === 'text') {
      buffer = Buffer.from(String(content.text || ''), 'utf8')
      outExt = content.fileExt === 'md' ? 'md' : (content.fileExt === 'txt' ? 'txt' : (stageResourceExt(row) || 'txt'))
      contentType = outExt === 'md' ? FILE_MIME_BY_EXT.md : FILE_MIME_BY_EXT.txt
    } else {
      return res.status(400).json({ error: '该文件类型不支持导出编辑后文件' })
    }

    const outName = `${safeEditedBaseName(row, content)}_已编辑_${editedExportStamp()}.${outExt}`
    res.setHeader('Content-Type', contentType)
    res.setHeader('Content-Length', buffer.length)
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(outName)}`)
    res.end(buffer)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ============ AI RAG 问答（DeepSeek / OpenAI 兼容协议） ============
// 接口：POST /api/ai/rag-answer
// 请求体：{ question: string, user_id: string, platform: string, stream?: boolean, sources?: 临时图片来源[],
//          history?: {role:'user'|'assistant', content:string}[], imageContext?: {fileName, description},
//          expand?: boolean, kbAnswer?: string }
//   - expand=true  ：额外生成【扩展建议】通用经验段（默认关闭，仅用户显式触发）
//   - kbAnswer     ：点击某条回答的「扩展回答」时传入该回答正文，后端只生成扩展段，不重复检索/生成知识库段
//   - user_id + platform 共同锁定「当前用户 + 当前工作空间」
//   - history / imageContext 为多轮对话可选字段：追问时按规则重写检索 query，并把 history 一并送 LLM
//   - stream=true  ：SSE 流式返回（{type:'token'} / {type:'done'} / {type:'fallback'}）
//   - stream=false ：一次性 JSON（评测脚本 rag-eval.mjs 使用）
// 说明：API Key 只在后端 .env 中读取，绝不暴露给前端。
// 行为：
//   1) 服务端按 user_id+platform 检索 kb_articles + kb_stage_resources，top 5 片段，1s 内完成
//   2) top 片段得分低于阈值（MIN_TOP_SCORE=6）或无命中 → 不调 LLM，直接返回「知识库中未找到相关信息」（有效临时图片除外）
//   3) 拼 system prompt（强制只依据资料、每条结论标注 [n] 来源），调用 {LLM_BASE_URL}/chat/completions
//      stream: true，整体 8s 超时（首字超时与总超时均受此约束）
//   4) LLM 输出若未包含任何 [n] 引用，或引用编号超出 1..N → 强制替换为拒答文案；
//      输出中只要含拒答句，一律收敛为唯一一句「知识库中未找到相关信息。」，丢弃所有延伸解释
//   5) 控制台打印：检索片段数、检索耗时、LLM 首字耗时、LLM 总耗时、总耗时、引用编号集合
//   6) 短关键词 / 仅文件名 / 无明确问句的查询，若命中附件 → 直接返回「为你找到以下相关资料：」+ 附件来源，
//      fallback: true、keywordQuery: true，不调用 LLM

// ---- RAG 检索辅助（与前端 searchKnowledgeBase 同一打分口径，服务端独立实现，不依赖前端） ----
const RAG_FILLERS = [
  '帮我', '帮忙', '请问', '麻烦', '请', '查询', '查一下', '查', '搜索', '检索', '找一下', '找',
  '看一下', '看看', '了解一下', '了解', '介绍', '介绍一下', '告诉我', '给我', '显示', '列出',
  '一下', '在做', '做的', '如何', '怎么', '怎样', '为什么', '为啥', '什么', '哪些', '有哪些', '有什么',
  '有没有', '是否', '是不是', '的', '时候', '时', '呢', '吗', '么', '呀', '啊', '吧',
  // RAG 专用补充：剥离动词/疑问/助词，让关键词回归业务词（与前端 FILLERS 独立，不影响前端卡片检索）
  // 注意：不得加入业务实体词（如「谁付钱」「区别」「重要性」），否则会把可检索词误剥离
  '分哪几个', '哪几个', '哪些个', '阶段', '方面', '哪些方面', '内容', '包含', '包括',
  '主要看', '看什么', '看哪些', '看', '指什么', '指的是', '意思', '含义', '什么意思',
  '为什么', '为啥', '原因', '重要', '衡量', '判断', '评估', '评价', '指标', '维度',
  '应该', '该怎么', '怎么写', '如何写', '写法', '写', '怎么做', '如何做', '做法',
  '差异', '不同', '对比', '比较', '是什么',
  '一般', '通常', '大概', '大概有', '都有', '都包括', '具有', '具备',
]
function ragEscapeRegExp(s) { return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
const RAG_FILLER_RE = new RegExp(
  RAG_FILLERS.slice().sort((a, b) => b.length - a.length).map(ragEscapeRegExp).join('|'),
  'g',
)
function ragExtractKeywords(raw) {
  const q = String(raw || '').toLowerCase().trim()
  if (!q) return []
  const seen = new Set()
  const add = (t) => { const v = String(t || '').trim(); if (v) seen.add(v) }
  const segs = q.split(/[\s,，、。.!！?？;；:：“”"'()（）\[\]【】《》<>/\\]+/).filter(Boolean)
  for (const s of segs) {
    s.split(RAG_FILLER_RE).map((p) => p.trim()).filter(Boolean).forEach(add)
  }
  if (seen.size === 0) segs.forEach(add)

  // n-gram 扩展：对 >=4 字的长词，补出 2-3 字滑窗子串，避免长串因标点/括号打断而无法命中正文
  // （如「存量市场和增量市场」→ 补「存量」「增量」「市场」「存量市场」等子串）
  const expanded = new Set(seen)
  for (const kw of seen) {
    if (kw.length >= 4) {
      for (let n = 2; n <= 3; n++) {
        for (let i = 0; i + n <= kw.length; i++) {
          expanded.add(kw.slice(i, i + n))
        }
      }
    }
  }
  return [...expanded]
}
function ragFieldScore(text, q, keywords) {
  const f = String(text || '').toLowerCase()
  if (!f) return 0
  let score = 0
  for (const k of keywords) {
    if (k && f.includes(k)) score += k.length + 1
  }
  if (f.length >= 2 && q.includes(f)) score += f.length * 3
  return score
}
function ragHtmlToPlain(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|li|h\d|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const RAG_TOP_K = 5
const RAG_MIN_TOP_SCORE = 3      // top 片段得分低于此值 → 判为低相关，拒答（单关键词命中正文即可过）
const RAG_LLM_TIMEOUT_MS = 8000  // 整体 8s 超时（含首字）
// 硬拦截文案：检索片段为空 / 全部片段无有效正文时原样返回该句，且不调用 LLM
const RAG_NO_ANSWER_TEXT = '知识库中未找到相关信息。'
// 拒答句识别键（忽略句末标点差异），用于把模型输出里的拒答句收敛成唯一一句
const RAG_NO_ANSWER_KEY = '知识库中未找到相关信息'

// 片段是否具备可用的正文（kb_stage_resources.search_text 可能为空，此时只有标题/文件名，不能作为回答依据）
function ragHasBody(s) {
  return String(s?.content ?? s?.textContent ?? '').trim().length > 0
}

// ---- 短关键词 / 仅文件名查询判定：命中附件时走纯检索模式，不调 LLM ----
// 疑问词/问句标记：出现任一项即视为「明确问题」，必须走 LLM
const RAG_QUESTION_WORDS = [
  '怎么', '怎样', '如何', '为什么', '为啥', '什么', '哪些', '哪个', '哪几', '多少', '几个',
  '是否', '能否', '能不能', '可不可以', '有没有', '区别', '异同', '对比', '比较', '吗', '呢', '？', '?',
]
// 动作词：出现任一项说明是「让我做某事」，不算纯关键词
const RAG_ACTION_WORDS = [
  '写', '做', '建', '创建', '新增', '生成', '整理', '列出', '补充', '修改', '删除',
  '上传', '下载', '导出', '评审', '拆分', '设计', '绘制', '制作', '评估',
]
// 资源意图词：想找文件/资料，而不是问内容
const RAG_RESOURCE_WORDS = [
  '表格', '文件', '附件', '模板', '清单', '文档', 'excel', 'xlsx', 'xls', 'word', 'doc', 'pdf', 'sheet', '资料', '材料',
]
// 内容型疑问词：问的是内容本身，需要模型作答（「吗/呢/？/?」不算，只表示疑问语气）
const RAG_CONTENT_QUESTION_WORDS = [
  '哪些', '哪个', '什么', '怎么', '怎样', '如何', '为什么', '为啥', '是否', '能否', '能不能',
  '可不可以', '有没有', '多少', '几个', '区别', '异同', '对比', '比较', '含义', '意思',
]
const RAG_FILE_EXT_RE = /\.(xlsx?|docx?|pptx?|pdf|md|txt|csv|png|jpe?g|zip)$/i

// 是否带「找文件/资料」的资源意图
function ragHasResourceIntent(raw) {
  const q = String(raw || '').toLowerCase()
  return RAG_RESOURCE_WORDS.some((w) => q.includes(w))
}
// 是否在问内容本身（需要模型作答）
function ragAsksContent(raw) {
  const q = String(raw || '')
  return RAG_CONTENT_QUESTION_WORDS.some((w) => q.includes(w))
}

// 判定「短关键词 / 仅文件名 / 无明确问句」：true 表示可以只把命中的附件列给用户，不必让模型作答
function ragIsKeywordQuery(question) {
  const raw = String(question || '').trim()
  if (!raw) return false
  const noSpace = raw.replace(/\s+/g, '')
  if (ragHasResourceIntent(raw) && !ragAsksContent(raw)) return true // 要文件、不问内容 → 纯附件
  if (ragAsksContent(raw)) return false                             // 问内容 → 交给模型
  if (RAG_QUESTION_WORDS.some((w) => raw.includes(w))) return false // 其余疑问语气 → 明确问题
  if (RAG_ACTION_WORDS.some((w) => raw.includes(w))) return false   // 有动作词 → 当作任务
  if (noSpace.length <= 8) return true                              // 短关键词：需求池 / 需求分析 / 波特五力
  return RAG_FILE_EXT_RE.test(noSpace) && noSpace.length <= 40      // 仅文件名：需求池.xlsx
}

// ---- 多轮对话：历史清洗 + 追问检索 query 重写（规则拼接，不额外调 LLM） ----
const RAG_HISTORY_MAX = 10               // 最多接收 10 条历史
const RAG_HISTORY_SEND = 6               // 送 LLM 的最近 6 条
const RAG_HISTORY_ITEM_MAX_CHARS = 500   // 单条历史截断，避免 prompt 膨胀
// 指代词 / 承接词：命中或问题过短即视为追问，需要结合上文检索
const RAG_FOLLOWUP_WORDS = ['那', '这', '它', '上面', '刚才', '前面', '还有', '呢', '再', '继续']

function ragNormalizeHistory(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
    .map((m) => ({ role: m.role, content: String(m.content).trim().slice(0, RAG_HISTORY_ITEM_MAX_CHARS) }))
    // 拒答句不含任何上下文信息，留在历史里会诱导模型继续拒答 → 直接丢弃
    .filter((m) => !(m.role === 'assistant' && m.content.includes(RAG_NO_ANSWER_KEY)))
    .slice(-RAG_HISTORY_MAX)
}

function ragIsFollowUp(question) {
  const q = String(question || '').trim()
  if (!q) return false
  if (q.replace(/\s+/g, '').length <= 12) return true
  return RAG_FOLLOWUP_WORDS.some((w) => q.includes(w))
}

// 追问时把「当前问题 + 上一轮用户问题 + 图片文件名」拼成检索 query，其余情况原样返回
function ragRewriteQuery(question, history, imageContext) {
  const q = String(question || '').trim()
  if (!ragIsFollowUp(q) || !Array.isArray(history) || history.length === 0) return q
  const lastUser = [...history].reverse().find((m) => m.role === 'user' && String(m.content || '').trim())
  const parts = [q]
  if (lastUser) parts.push(String(lastUser.content).trim())
  const imgName = String(imageContext?.fileName || '').trim()
  if (imgName && !parts.join(' ').includes(imgName)) parts.push(imgName)
  return parts.join(' ')
}

// 服务端检索：kb_articles + kb_stage_resources，按 user_id+platform 过滤，返回 top 片段（含 score）
async function ragRetrieve(user_id, platform, question) {
  const t0 = Date.now()
  const keywords = ragExtractKeywords(question)
  const q = String(question || '').toLowerCase().trim()
  const results = []

  if (user_id && platform && keywords.length) {
    let articles = []
    let resources = []
    try {
      articles = (await query(
        `SELECT id, title, summary, content, topic_id FROM kb_articles
         WHERE user_id = $1 AND platform = $2 AND (is_deleted IS NULL OR is_deleted = FALSE)`,
        [user_id, platform],
      )).rows
    } catch (e) { console.warn('[ragRetrieve articles]', e?.message) }
    try {
      resources = (await query(
        `SELECT id, name, file_name, file_type, file_url, storage_path, category, search_text FROM kb_stage_resources
         WHERE user_id = $1 AND platform = $2 AND (is_deleted IS NULL OR is_deleted = FALSE)`,
        [user_id, platform],
      )).rows
    } catch (e) { console.warn('[ragRetrieve resources]', e?.message) }

    // 批量关联 kb_topics：article 结果需要 stage_id（跳转路由 article:{stageNo}:{topicId}:custom:{articleId}）
    // 只在有关键词命中且文章非空时查一次，避免空跑
    const topicIds = [...new Set(articles.map((a) => a.topic_id).filter(Boolean))]
    let topicMap = {}
    if (topicIds.length > 0) {
      try {
        const placeholders = topicIds.map((_, i) => `$${i + 1}`).join(',')
        const topics = (await query(
          `SELECT id, stage_id FROM kb_topics WHERE id IN (${placeholders})`,
          topicIds,
        )).rows
        ;(topics || []).forEach((t) => { topicMap[t.id] = t.stage_id })
      } catch (e) { console.warn('[ragRetrieve topics]', e?.message) }
    }

    for (const a of articles) {
      const plain = ragHtmlToPlain(a.content)
      const score =
        ragFieldScore(a.title, q, keywords) * 3 +
        ragFieldScore(a.summary, q, keywords) * 2 +
        ragFieldScore(plain, q, keywords) * 1
      if (score <= 0) continue
      results.push({
        type: 'article',
        id: a.id,
        articleId: a.id,
        topicId: a.topic_id || null,
        stageNo: a.topic_id ? (topicMap[a.topic_id] || null) : null,
        title: a.title || '未命名文章',
        summary: a.summary || plain.slice(0, 80),
        content: plain.slice(0, 800),
        score,
      })
    }
    for (const r of resources) {
      const score =
        ragFieldScore(r.name, q, keywords) * 3 +
        ragFieldScore(r.file_name, q, keywords) * 2 +
        ragFieldScore(r.category, q, keywords) * 1 +
        ragFieldScore(r.search_text, q, keywords) * 1
      if (score <= 0) continue
      results.push({
        type: 'resource',
        id: r.id,
        title: r.name || r.file_name || '未命名资源',
        summary: r.file_name || r.name || '',
        category: r.category || '其他分类',
        fileName: r.file_name || r.name || '',   // 供前端在线预览取扩展名判断格式
        fileType: r.file_type || '',
        fileUrl: r.file_url || r.storage_path || '',
        // 是否具备可检索正文：前端来源卡片据此标注「未解析正文」
        hasContent: String(r.search_text || '').trim().length > 0,
        content: String(r.search_text || '').slice(0, 800),
        score,
      })
    }
  }

  results.sort((x, y) => y.score - x.score)
  const top = results.slice(0, RAG_TOP_K)
  const elapsed = Date.now() - t0
  return { top, allCount: results.length, elapsed }
}

// 校验 LLM 输出：必须包含至少一个落在 1..N 的 [n] 引用，否则视为「来源不匹配」→ 强制拒答
function ragValidateCitations(content, sourceCount) {
  const text = String(content || '')
  const nums = []
  const re = /\[(\d{1,2})\]/g
  let m
  while ((m = re.exec(text)) !== null) nums.push(Number(m[1]))
  if (nums.length === 0) return { ok: false, nums }
  const inRange = nums.filter((n) => n >= 1 && n <= sourceCount)
  return { ok: inRange.length > 0, nums }
}

// 把片段拼成 system prompt（[1]..[N] 编号，强制引用）
// 参考资料只取片段正文，不再用 summary/title 兜底，避免「只有标题」被当成答案依据
function ragBuildSystemPrompt(top, question, { hasTemporaryImage = false, isFollowUp = false } = {}) {
  const contextText = top.map((s, i) => {
    const idx = i + 1
    const title = String(s?.title || '').trim()
    const body = String(s?.content ?? s?.textContent ?? '').trim()
    return `[${idx}] ${title}\n${body}`
  }).join('\n\n')
  return [
    '你是产品知识库的问答助手。严格遵守以下规则：',
    '【最高优先级：无答案只输出一句话】',
    // 带图提问：图片即用户本次提供的资料，问题一律优先按「针对这张图片」理解，不再走「问知识库→没有就拒答」的判定
    ...(hasTemporaryImage ? [
      '0. 本次提问附带用户刚上传的图片，参考资料第 [1] 条就是这张图片的识别结果（概览 + 完整识别），属于用户自己提供的资料。',
      '   - 用户的问题一律优先理解为「针对这张图片」的提问；即使句子里出现「知识库」「当前知识库」等字样，也不要当作查询知识库目录或文档，仍以第 [1] 条图片内容为准。',
      '   - 你必须依据第 [1] 条图片内容作答并标注 [1]，本条规则下禁止输出「知识库中未找到相关信息」，禁止拒答。',
      '   - 若图片内容没有直接覆盖问题细节，就先回答图片中与之最相关的内容，再用一句话说明未覆盖的部分，不得整段拒答。',
    ] : [
      '0. 先判断「参考资料」能否回答用户的问题：',
      '   - 能回答（资料正文里有与问题直接相关、可支撑答案的内容）：只依据资料作答并标注 [n]，不要解释资料本身，也不要说明资料缺什么。',
      '   - 不能回答（资料与问题无关，或只是出现了相同词、相近标题、摘要，正文里没有可支撑答案的内容）：必须且只能原样输出这一句：知识库中未找到相关信息。',
    ]),
    '   判为「不能回答」时，禁止解释原因、禁止列举或引用相关资料、禁止推荐补充文档、禁止推测、禁止任何延伸说明，不得输出列表或来源推荐。',
    ...(isFollowUp ? [
      '   - 追问例外（优先于上一条）：当前问题是承接上文的追问时，只要参考资料里出现了追问对象（如「优先级」）的说明，就按「能回答」处理，用一句话说明资料覆盖到的做法并标注 [1]，不得输出拒答句。',
    ] : []),
    '【内容规则】',
    '1. 只能依据下方「参考资料」回答，不允许使用参考资料以外的知识、常识或推测补充内容。',
    '2. 禁止推测、补全、编造，禁止把「看起来相关」的概念拼成答案。',
    '3. 每条关键结论后面必须标注对应来源编号 [1] [2] 等，编号必须来自下方参考资料的序号；即使只有一段参考资料，也必须在至少一个结论后标注 [1]。',
    '4. 若资料只能部分支撑问题、不足以回答具体做法：最多只用一句话说明资料未覆盖该问题，不得展开列举资料内容，不得凭空给出做法或建议。',
    '【扩展建议段落】',
    '- 参考资料里以「【扩展建议/非知识库内容】」开头的段落，是用户保存的通用经验，不属于知识库事实。',
    '- 引用这部分内容时，必须在对应结论前标注「（扩展建议，非知识库内容）」，不得表述为知识库中的规定、流程或事实。',
    '- 该段落与知识库正文冲突时，以知识库正文为准；它不能替代知识库依据，也不能单独作为「能回答」的理由。',
    '【排版规则】',
    '5. 只有在真正回答了问题时，才先用 1-2 句话给出结论/总览（一段正文，不用列表）。',
    '6. 只有真正回答了问题时，才用短列表分点，每点格式必须为「- **小标题**：简短说明」，每条不超过 40 字。',
    '7. 最多 5 个要点；信息多时归类合并，不要超过 5 条。',
    '8. 只在关键结论或段落末尾标一次引用 [编号]，不要每个词后面都标。',
    '9. 不要输出 Markdown 表格、代码块、标题井号；除了 **加粗** 与 - 列表外，不要用其他 Markdown 语法。',
    '【对话历史规则】',
    '10. 若用户当前问题是追问（如「那负责人呢」），结合「对话历史」理解指代与上文；但事实依据仍只能来自下方「参考资料」，历史里助手的回答不得当作资料来源。',
    ...(isFollowUp ? [
      '11. 当前问题是承接上文的追问：若参考资料覆盖了追问点的部分内容（例如只列出字段、没有给出方法），按规则 4 用一句话说明覆盖到哪、未覆盖什么，并标注 [1]；不要直接输出「知识库中未找到相关信息」。',
    ] : []),
    '',
    '【参考资料】',
    contextText,
  ].join('\n')
}

// ---- 扩展回答：知识库依据之外、由用户显式触发的通用经验补充 ----
// 只在 expand=true 时生成；输出必须剥掉引用编号，且绝不进入 sources，避免混淆「知识库依据」
const RAG_EXPANSION_LABEL = '非知识库内容，仅供参考'
const RAG_EXPANSION_TIMEOUT_MS = 8000

function ragBuildExpansionPrompt(kbAnswer) {
  return [
    '你是产品经理的问答助手。用户已经拿到一段「知识库回答」，现在请你补充一段【扩展建议】。',
    '【扩展建议规则】',
    '1. 这是脱离知识库的通用产品/业务经验补充，禁止声称来自知识库、文档或资料。',
    '2. 严禁输出任何引用编号（如 [1]），严禁出现文件名、链接、资料来源；严禁编造具体数字与案例。',
    '3. 不得与「知识库回答」冲突；若你的经验与回答不一致，以知识库回答为准，并说明差异点。',
    '4. 当知识库回答为「知识库中未找到相关信息。」时，直接给通用经验建议，不要重复该句。',
    '5. 排版：先用 1 句话总结补充方向，再用最多 4 条短列表，每点格式为「- **小标题**：简短说明」，每条不超过 40 字。',
    '6. 不要输出 Markdown 表格、代码块、标题井号，也不要输出【扩展建议】这类标题。',
    '',
    '【知识库回答】',
    String(kbAnswer || '').trim() || '知识库中未找到相关信息。',
  ].join('\n')
}

// 生成扩展建议；任何失败都返回 { ok:false }，不影响知识库回答本身
async function ragGenerateExpansion({ question, kbAnswer, history }) {
  const apiKey = process.env.LLM_API_KEY
  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
  const model = process.env.LLM_MODEL || 'deepseek-chat'
  if (!apiKey) {
    console.error('[ai/rag-answer] 扩展建议未生成：LLM_API_KEY 未配置')
    return { ok: false, reason: 'LLM_KEY_MISSING' }
  }
  const t0 = Date.now()
  const r = await ragCallLlm({
    apiKey,
    llmUrl: `${baseUrl}/chat/completions`,
    model,
    systemPrompt: ragBuildExpansionPrompt(kbAnswer),
    question,
    history: (history || []).slice(-2),
    stream: false,
    timeoutMs: RAG_EXPANSION_TIMEOUT_MS,
  })
  if (!r.ok) {
    console.warn('[ai/rag-answer] 扩展建议失败:', { reason: r.reason, 耗时ms: Date.now() - t0 })
    return { ok: false, reason: r.reason }
  }
  // 兜底净化：剥掉模型可能带出的标题/引用编号，扩展段不得伪造引用
  const text = String(r.content || '')
    .replace(/【扩展建议】/g, '')
    .replace(/\[\d{1,2}\]/g, '')
    .trim()
  if (!text) return { ok: false, reason: 'EMPTY' }
  console.log('[ai/rag-answer] 扩展建议完成:', { 字数: text.length, 耗时ms: Date.now() - t0 })
  return { ok: true, text }
}

// 调用 DeepSeek（OpenAI 兼容），支持 stream；通过 onToken 回调逐 token 吐出
async function ragCallLlm({ apiKey, llmUrl, model, systemPrompt, question, history, stream, onToken, timeoutMs }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let firstTokenAt = null
  try {
    const resp = await fetch(llmUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...((history || []).slice(-RAG_HISTORY_SEND)),
          { role: 'user', content: question },
        ],
        temperature: 0.2,
        stream,
      }),
      signal: controller.signal,
    })
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '')
      let parsedErr = null
      try { parsedErr = JSON.parse(errText)?.error || null } catch { parsedErr = null }
      console.error('[ai/rag-answer] LLM 非 200:', {
        status: resp.status, deepseekError: parsedErr, rawBodyHead: errText?.slice(0, 300), model,
      })
      clearTimeout(timer)
      return { ok: false, reason: 'NON_200', httpStatus: resp.status, content: '' }
    }

    if (!stream) {
      const data = await resp.json()
      clearTimeout(timer)
      return { ok: true, content: data?.choices?.[0]?.message?.content?.trim() || '', firstTokenAt: Date.now() }
    }

    // SSE 流：逐行解析 data: {...} / data: [DONE]
    const reader = resp.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let full = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '')
        buffer = buffer.slice(idx + 1)
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        try {
          const json = JSON.parse(payload)
          const delta = json?.choices?.[0]?.delta?.content || ''
          if (delta) {
            if (firstTokenAt === null) firstTokenAt = Date.now()
            full += delta
            if (onToken) onToken(delta)
          }
        } catch { /* 忽略心跳/半行 */ }
      }
    }
    clearTimeout(timer)
    return { ok: true, content: full.trim(), firstTokenAt }
  } catch (e) {
    clearTimeout(timer)
    const isTimeout = e?.name === 'AbortError'
    console.error('[ai/rag-answer] LLM fetch 异常:', {
      errName: e?.name, errMessage: e?.message, isTimeout, model,
    })
    return { ok: false, reason: isTimeout ? 'TIMEOUT' : 'FETCH_FAILED', content: '' }
  }
}

// ============ 文章「AI 一键整理」：多轮问答 / 扩展内容 → 结构化正文 ============
// 独立于 RAG 检索主链路（不改 /api/ai/rag-answer）；失败时返回 ok:false，由前端降级为本地规则整理
const AI_ORGANIZE_TIMEOUT_MS = 20000
const AI_ORGANIZE_PROMPT = [
  '你是产品经理的知识库编辑助手。用户会把一篇由多轮「用户提问 + 扩展建议」沉淀的文章交给你，请整理成结构化正文。',
  '【整理规则】',
  '1. 只能使用原文已有的信息，禁止编造新的事实、数字、案例或来源。',
  '2. 保留每一轮的用户提问；把多轮内容按主题合并去重，形成清晰的小节。',
  '3. 来自「扩展建议/非知识库内容」的部分必须保留「非知识库内容」标注，不能与知识库事实混写。',
  '4. 只输出 HTML 片段，仅允许 <h2> <h3> <p> <ul> <li> <ol> <strong> <blockquote>；不要输出 <html> <body> <script> <style>，不要输出 Markdown 代码块。',
  '5. 结构建议：先用 <h2>核心结论</h2> 给 2-4 条要点，再用 <h2>分轮问答整理</h2> 按轮次或主题展开（<h3>问题：…</h3> + 要点列表）。',
  '6. 保持原文语言（中文）。',
].join('\n')

function stripOrganizeHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

app.post('/api/ai/organize-article', async (req, res) => {
  const title = String(req.body?.title || '').trim()
  const content = String(req.body?.content || '').trim()
  if (!content) return res.status(400).json({ ok: false, reason: 'EMPTY_CONTENT' })
  const apiKey = process.env.LLM_API_KEY
  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
  const model = process.env.LLM_MODEL || 'deepseek-chat'
  if (!apiKey) {
    console.error('[ai/organize-article] 整理未执行：LLM_API_KEY 未配置')
    return res.json({ ok: false, reason: 'LLM_KEY_MISSING' })
  }
  const t0 = Date.now()
  const question = `文章标题：${title || '未命名'}\n\n文章正文：\n${content.slice(0, 12000)}`
  const r = await ragCallLlm({
    apiKey,
    llmUrl: `${baseUrl}/chat/completions`,
    model,
    systemPrompt: AI_ORGANIZE_PROMPT,
    question,
    history: [],
    stream: false,
    timeoutMs: AI_ORGANIZE_TIMEOUT_MS,
  })
  if (!r.ok) {
    console.warn('[ai/organize-article] 整理失败:', { reason: r.reason, 耗时ms: Date.now() - t0 })
    return res.json({ ok: false, reason: r.reason || 'LLM_FAILED' })
  }
  // 剥掉模型可能包裹的代码块围栏与危险标签/事件属性
  let contentHtml = String(r.content || '').trim()
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '')
    .trim()
  const searchText = stripOrganizeHtml(contentHtml)
  if (!searchText) {
    console.warn('[ai/organize-article] 整理结果为空:', { 耗时ms: Date.now() - t0 })
    return res.json({ ok: false, reason: 'EMPTY' })
  }
  const summary = searchText.slice(0, 120)
  console.log('[ai/organize-article] 整理完成:', { 原始字数: content.length, 整理后字数: searchText.length, 耗时ms: Date.now() - t0 })
  return res.json({
    ok: true,
    mode: 'llm',
    contentHtml,
    searchText,
    summary,
    wordCount: searchText.length,
  })
})

// ============ 图片视觉理解（VLM，OpenAI 兼容；与 DeepSeek RAG 主链路完全独立） ============
// 环境变量仅后端读取：VLM_API_KEY / VLM_BASE_URL / VLM_MODEL
const VLM_DEFAULT_MODEL = 'qwen3-vl-flash'
const VLM_TIMEOUT_MS = 20000
// 单张图片 base64 上限 8MB，超过直接拒绝，避免 VLM 侧超限
const VLM_MAX_BASE64_LEN = 8 * 1024 * 1024
// 一次调用输出两段：【概览】用于对话区展示（精简、有重点），【完整识别】用于入库检索与折叠查看
const VLM_PROMPT = [
  '请阅读这张图片，严格按下面两段格式输出纯文本（不要 Markdown 表格、不要代码块、不要标题井号）：',
  '',
  '【概览】',
  '1. 第一行用 1 句话概括图片主题；',
  '2. 接着用 3-5 条「- 要点」写出核心信息，每条不超过 30 字；',
  '3. 如能看出用户痛点或优化机会，用「- 痛点：」「- 优化：」各最多 3 条，每条不超过 30 字；',
  '4. 概览部分禁止逐字抄录全文，只提炼重点；看不清或不确定的内容不要写，严禁编造。',
  '',
  '【完整识别】',
  '5. 原样抄录图片中所有可见文字，不要改写、翻译或省略（供知识库全文检索使用）；',
  '6. 如果有表格，说明表头、行列结构以及每行的关键信息；',
  '7. 如果有流程、箭头、层级关系，说明各节点及先后/从属关系；',
  '8. 只描述看得见的内容，看不清或不确定的不要编造。',
].join('\n')

// 按标记把模型输出切成「概览 / 完整识别」；模型没按格式输出时兜底：前 6 行当概览，全文当完整识别
function vlmSplitSummary(rawText) {
  const raw = String(rawText || '').trim()
  if (raw.includes('【完整识别】')) {
    const [head, ...rest] = raw.split('【完整识别】')
    const summary = head.replace('【概览】', '').trim()
    const detail = rest.join('【完整识别】').trim()
    if (summary && detail) return { summary, detail }
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return { summary: lines.slice(0, 6).join('\n'), detail: raw }
}

// 调用 VLM 描述图片；任何异常都不抛出，统一返回 { ok:false, error }
async function vlmDescribeImage({ base64, mimeType }) {
  const apiKey = process.env.VLM_API_KEY
  const baseUrl = (process.env.VLM_BASE_URL || '').replace(/\/+$/, '')
  const model = process.env.VLM_MODEL || VLM_DEFAULT_MODEL
  if (!apiKey || !baseUrl) {
    console.warn('[ai/describe-image] VLM 未配置，跳过图片理解（检查 .env 的 VLM_API_KEY / VLM_BASE_URL）')
    return { ok: false, error: 'VLM_NOT_CONFIGURED' }
  }
  if (!base64 || typeof base64 !== 'string') return { ok: false, error: 'NO_IMAGE' }
  if (base64.length > VLM_MAX_BASE64_LEN) return { ok: false, error: 'IMAGE_TOO_LARGE' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), VLM_TIMEOUT_MS)
  const t0 = Date.now()
  // OpenAI 兼容路径：base 已带 /v1 时不再重复拼接
  const chatUrl = /\/v\d+$/.test(baseUrl) ? `${baseUrl}/chat/completions` : `${baseUrl}/v1/chat/completions`
  try {
    const resp = await fetch(chatUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: VLM_PROMPT },
            { type: 'image_url', image_url: { url: `data:${mimeType || 'image/png'};base64,${base64}` } },
          ],
        }],
      }),
      signal: controller.signal,
    })
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '')
      console.warn('[ai/describe-image] VLM 非 200:', { status: resp.status, model, bodyHead: errText?.slice(0, 300) })
      clearTimeout(timer)
      // 模型名在该网关不可用时给出明确错误码，便于排查 .env 的 VLM_MODEL
      if (resp.status === 404 && /model_not_found|Model not exist/i.test(errText)) {
        return { ok: false, error: 'VLM_MODEL_NOT_FOUND', httpStatus: resp.status }
      }
      return { ok: false, error: 'VLM_FAILED', httpStatus: resp.status }
    }
    const data = await resp.json()
    const rawText = String(data?.choices?.[0]?.message?.content || '').trim()
    clearTimeout(timer)
    if (!rawText) {
      console.warn('[ai/describe-image] VLM 返回空内容:', { model, 耗时ms: Date.now() - t0 })
      return { ok: false, error: 'EMPTY_RESULT' }
    }
    // text 仍为完整识别内容（入库 search_text / 检索召回语义不变），summary 为对话区默认展示的精简概览
    const { summary, detail } = vlmSplitSummary(rawText)
    console.log('[ai/describe-image] VLM 成功:', {
      model, 总字数: rawText.length, 概览字数: summary.length, 完整字数: detail.length, 耗时ms: Date.now() - t0,
    })
    return { ok: true, text: detail, summary, model }
  } catch (e) {
    clearTimeout(timer)
    const isTimeout = e?.name === 'AbortError'
    console.warn('[ai/describe-image] VLM 调用异常:', { errName: e?.name, errMessage: e?.message, model, 耗时ms: Date.now() - t0 })
    return { ok: false, error: isTimeout ? 'VLM_TIMEOUT' : 'VLM_FAILED' }
  }
}

// 图片理解：POST /api/ai/describe-image  body: { base64, mimeType }
// 失败一律返回 200 + { ok:false }，不阻断上传流程
app.post('/api/ai/describe-image', async (req, res) => {
  try {
    const base64 = String(req?.body?.base64 || '').trim()
    const mimeType = String(req?.body?.mimeType || 'image/png').trim()
    if (!base64) return res.status(400).json({ ok: false, error: 'MISSING_BASE64' })
    if (base64.length > VLM_MAX_BASE64_LEN) {
      return res.status(413).json({ ok: false, error: 'IMAGE_TOO_LARGE' })
    }
    const r = await vlmDescribeImage({ base64, mimeType })
    return res.json(r.ok ? { ok: true, text: r.text, summary: r.summary, model: r.model } : { ok: false, error: r.error })
  } catch (e) {
    console.error('[ai/describe-image] 异常:', e?.message || e)
    return res.json({ ok: false, error: 'VLM_FAILED' })
  }
})

app.post('/api/ai/rag-answer', async (req, res) => {
  const tTotal0 = Date.now()
  try {
    const question = String(req?.body?.question || '').trim()
    // 检索范围以登录身份为准，避免用 body.user_id 越权检索他人知识库
    const user_id = String(req?.authUser?.id || req?.body?.user_id || '').trim()
    const platform = String(req?.body?.platform || '').trim()
    const wantStream = req?.body?.stream === true
    // 扩展回答：默认关闭，仅用户点击「扩展回答」/打开开关时才生成
    const wantExpand = req?.body?.expand === true
    const kbAnswerInput = String(req?.body?.kbAnswer || '').trim().slice(0, 1500)
    // 多轮对话：history 只取 role/content，imageContext 只取文件名 + VLM 描述；缺省即等价单轮问答
    const history = ragNormalizeHistory(req?.body?.history)
    const imageContext = {
      fileName: String(req?.body?.imageContext?.fileName || '').trim().slice(0, 255),
      description: String(req?.body?.imageContext?.description || '').trim().slice(0, 4000),
    }
    const isFollowUp = ragIsFollowUp(question) && history.length > 0

    // 仅接收 AI 助手本次上传的临时图片；后端重建字段，不信任客户端传入的检索结果或持久化文件信息
    const rawTemporaryImage = Array.isArray(req?.body?.sources)
      ? req.body.sources.find((s) => s?.sourceType === 'temporary-image' && s?.temporary === true && String(s?.content || '').trim())
      : null
    let temporaryImage = null
    if (rawTemporaryImage) {
      const fileName = String(rawTemporaryImage.fileName || rawTemporaryImage.title || '上传图片').trim().slice(0, 255)
      temporaryImage = {
        type: 'resource',
        sourceType: 'temporary-image',
        temporary: true,
        id: String(rawTemporaryImage.id || `temp-image-${Date.now()}`).trim().slice(0, 120),
        title: fileName,
        summary: fileName,
        category: '临时图片',
        fileName,
        fileType: String(rawTemporaryImage.fileType || '').trim().slice(0, 100),
        fileUrl: '',
        content: String(rawTemporaryImage.content || '').trim().slice(0, 4000),
        score: RAG_MIN_TOP_SCORE,
      }
    } else if (imageContext.description) {
      // 同一会话内对图片的追问（本轮没再传图）：沿用上一次的临时描述，保证 [1] 引用仍指向该图片
      temporaryImage = {
        type: 'resource',
        sourceType: 'temporary-image',
        temporary: true,
        id: `temp-image-session`,
        title: imageContext.fileName || '上传图片',
        summary: imageContext.fileName || '上传图片',
        category: '临时图片',
        fileName: imageContext.fileName || '上传图片',
        fileType: '',
        fileUrl: '',
        content: imageContext.description,
        score: RAG_MIN_TOP_SCORE,
      }
    }

    if (!question) return res.status(400).json({ error: '缺少 question' })

    // 0) 仅扩展模式：点击某条回答的「扩展回答」时，只生成【扩展建议】
    //    知识库段与来源卡片沿用前端已展示内容，不重复检索、不重复生成，也不改动检索评分
    if (wantExpand && kbAnswerInput) {
      const exp = await ragGenerateExpansion({ question, kbAnswer: kbAnswerInput, history })
      const payload = {
        content: '',
        sources: [],
        fallback: false,
        refused: false,
        expansion: exp.ok ? exp.text : '',
        expansionLabel: RAG_EXPANSION_LABEL,
        ...(exp.ok ? {} : { expansionFallback: true }),
      }
      console.log('[ai/rag-answer] 仅扩展模式:', { 成功: exp.ok, reason: exp.reason || null, 历史条数: history.length })
      if (wantStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.write(`data: ${JSON.stringify({ type: 'done', ...payload })}\n\n`)
        return res.end()
      }
      return res.json(payload)
    }

    if (!user_id || !platform) {
      return res.status(400).json({ error: '缺少 user_id 或 platform（每次提问必须按当前用户+工作空间独立检索）' })
    }

    // 1) 服务端检索（1s 内完成）；追问时用重写后的 query 检索；临时图片仅加入本次上下文，不参与检索评分、不写数据库
    const retrievalQuery = ragRewriteQuery(question, history, imageContext)
    const { top: retrievedTop, allCount, elapsed: retrieveMs } = await ragRetrieve(user_id, platform, retrievalQuery)
    const top = temporaryImage ? [temporaryImage, ...retrievedTop].slice(0, RAG_TOP_K) : retrievedTop
    console.log('[ai/rag-answer] 检索:', {
      user_id, platform, question, 检索query: retrievalQuery, 追问: isFollowUp, 历史条数: history.length,
      片段数: top.length, 命中总数: allCount, 检索耗时ms: retrieveMs, 临时图片: !!temporaryImage,
    })

    // 2) 纯附件检索模式：不调 LLM，直接返回命中的附件卡片
    //    触发条件（任一）：① 短关键词 / 仅文件名 / 资源意图询问（如「你有需求池的表格吗」）
    //                    ② 命中里没有任何有效正文、只剩附件（标题/文件名命中）
    //    用 top 而不是 usable：正文为空的附件也应能作为卡片展示
    const resourceHits = top.filter((s) => s.type === 'resource')
    const hasUsableBody = top.some(ragHasBody)
    const attachmentOnlyHits = resourceHits.length > 0 && !hasUsableBody
    if (!temporaryImage && resourceHits.length > 0 && (ragIsKeywordQuery(question) || attachmentOnlyHits)) {
      console.log('[ai/rag-answer] 纯附件检索模式', {
        question, 附件命中: resourceHits.length, 仅附件命中: attachmentOnlyHits,
      })
      const sources = resourceHits.map((s) => ({ ...s, sourceType: 'attachment', hasContent: ragHasBody(s) }))
      const payload = { content: '为你找到以下相关资料：', sources, fallback: true, keywordQuery: true }
      if (wantStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.write(`data: ${JSON.stringify({ type: 'done', ...payload })}\n\n`)
        return res.end()
      }
      return res.json(payload)
    }

    // 3) 硬拦截：无命中 / 低相关 / 所有片段都没有有效正文 → 不调 LLM，直接返回未找到
    //    附件（kb_stage_resources）的 search_text 可能为空，只有标题/文件名时不得作为回答依据
    //    sources 为空，或 sources 的 content / search_text 全部为空 → 一律只返回固定文案，不做任何延伸
    const usable = top.filter(ragHasBody)
    if ((!temporaryImage && (top.length === 0 || top[0].score < RAG_MIN_TOP_SCORE)) || usable.length === 0) {
      console.log('[ai/rag-answer] 无有效正文/低相关 → 直接未找到', {
        topScore: top[0]?.score || 0, 片段数: top.length, 有正文片段数: usable.length,
      })
      // 知识库段固定为拒答句；用户显式开启扩展时才额外生成通用建议（不带引用、不带来源）
      let expansion = ''
      let expansionFallback = false
      if (wantExpand) {
        const exp = await ragGenerateExpansion({ question, kbAnswer: RAG_NO_ANSWER_TEXT, history })
        expansion = exp.ok ? exp.text : ''
        expansionFallback = !exp.ok
      }
      const payload = {
        content: RAG_NO_ANSWER_TEXT,
        sources: [],
        fallback: false,
        refused: true,
        ...(wantExpand ? { expansion, expansionLabel: RAG_EXPANSION_LABEL, expansionFallback } : {}),
      }
      if (wantStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.write(`data: ${JSON.stringify({ type: 'done', ...payload })}\n\n`)
        return res.end()
      }
      return res.json(payload)
    }

    const apiKey = process.env.LLM_API_KEY
    const baseUrl = (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
    const model = process.env.LLM_MODEL || 'deepseek-chat'
    const llmUrl = `${baseUrl}/chat/completions`

    if (!apiKey) {
      console.error('[ai/rag-answer] LLM_API_KEY 未加载，请检查 .env 是否配置且后端已重启')
      const payload = { content: 'LLM 未配置（后端缺少 LLM_API_KEY）', sources: usable, fallback: true, errorCode: 'LLM_KEY_MISSING' }
      if (wantStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.write(`data: ${JSON.stringify({ type: 'fallback', ...payload })}\n\n`)
        return res.end()
      }
      return res.json(payload)
    }

    const systemPrompt = ragBuildSystemPrompt(usable, question, { hasTemporaryImage: !!temporaryImage, isFollowUp })

    // SSE 响应头（流式分支）
    if (wantStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Connection', 'keep-alive')
    }

    let firstTokenAt = null
    const llmT0 = Date.now()
    const r = await ragCallLlm({
      apiKey, llmUrl, model, systemPrompt, question, history,
      stream: wantStream,
      onToken: (delta) => {
        if (firstTokenAt === null) firstTokenAt = Date.now()
        res.write(`data: ${JSON.stringify({ type: 'token', text: delta })}\n\n`)
      },
      timeoutMs: RAG_LLM_TIMEOUT_MS,
    })
    const llmMs = Date.now() - llmT0

    // 失败兜底（超时/网络/非200）
    if (!r.ok) {
      const friendly = r.reason === 'TIMEOUT'
        ? '抱歉，小知思考超时了，你可以换个关键词再试一次。'
        : '抱歉，小知暂时无法回答，请稍后再试。'
      console.log('[ai/rag-answer] LLM 失败 → 兜底', { reason: r.reason, llmMs })
      const payload = { content: friendly, sources: usable, fallback: true, errorCode: r.reason }
      if (wantStream) {
        res.write(`data: ${JSON.stringify({ type: 'fallback', ...payload })}\n\n`)
        return res.end()
      }
      return res.json(payload)
    }

    // 3) 引用校验：无引用或超出范围 → 强制拒答
    //    拒答时不回传任何来源卡片（未找到就只显示未找到，不挂无关资料）
    const valid = ragValidateCitations(r.content, usable.length)
    let finalContent = r.content
    let refused = false
    if (!valid.ok) {
      finalContent = RAG_NO_ANSWER_TEXT
      refused = true
      console.warn('[ai/rag-answer] 引用校验未通过 → 强制拒答', { 引用编号: valid.nums, 片段数: usable.length })
    }
    // 4) 拒答收敛：模型只要输出了拒答句（哪怕后面还夹带解释/列举），一律只保留这一句固定文案
    if (!refused && String(finalContent || '').includes(RAG_NO_ANSWER_KEY)) {
      finalContent = RAG_NO_ANSWER_TEXT
      refused = true
      console.warn('[ai/rag-answer] 输出含拒答句 → 收敛为固定文案', { 原文长度: String(r.content || '').length })
    }
    // 5) 来源收敛：只回传正文里真正出现过的 [n] 对应片段，避免挂出未引用文章造成「乱加附件」
    //    临时图片同属 [1] 等编号来源，与文章走同一套过滤规则；拒答时不展示任何来源卡片
    const citedIndexes = new Set(valid.nums.filter((n) => n >= 1 && n <= usable.length))
    const finalSources = refused ? [] : usable.filter((_, idx) => citedIndexes.has(idx + 1))
    console.log('[ai/rag-answer] 来源收敛:', {
      全部片段数: usable.length, 引用编号: [...citedIndexes], 展示来源数: finalSources.length,
    })

    const totalMs = Date.now() - tTotal0
    console.log('[ai/rag-answer] 完成:', {
      片段数: usable.length,
      检索耗时ms: retrieveMs,
      首字耗时ms: firstTokenAt ? firstTokenAt - llmT0 : null,
      LLM总耗时ms: llmMs,
      总耗时ms: totalMs,
      引用编号: valid.nums,
      强制拒答: refused,
    })

    // 6) 扩展建议：仅在用户显式开启时，在知识库段定稿后再生成，避免与知识库依据混淆
    let expansion = ''
    let expansionFallback = false
    if (wantExpand) {
      const exp = await ragGenerateExpansion({ question, kbAnswer: finalContent, history })
      expansion = exp.ok ? exp.text : ''
      expansionFallback = !exp.ok
    }

    if (wantStream) {
      res.write(`data: ${JSON.stringify({ type: 'done', content: finalContent, sources: finalSources, fallback: false, refused, ...(wantExpand ? { expansion, expansionLabel: RAG_EXPANSION_LABEL, expansionFallback } : {}) })}\n\n`)
      return res.end()
    }
    return res.json({ content: finalContent, sources: finalSources, fallback: false, refused, ...(wantExpand ? { expansion, expansionLabel: RAG_EXPANSION_LABEL, expansionFallback } : {}) })
  } catch (e) {
    console.error('[ai/rag-answer] 异常:', e)
    return res.status(500).json({ error: e?.message || 'rag-answer failed' })
  }
})

// 上传文件到 public/assets/templates
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, TEMPLATES_DIR),
  filename: (req, file, cb) => {
    // multer 解析出的 originalname 是 latin1 乱码，先规范化为正确的中文名再落盘
    cb(null, normalizeFilename(file.originalname))
  },
})
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: (req, file, cb) => {
    const ok = /\.(docx|doc|xlsx|xls|csv|md|txt|pdf|pptx|ppt|png|jpe?g|webp)$/i.test(normalizeFilename(file.originalname))
    cb(ok ? null : new Error('仅支持文档 / 表格 / PDF / PPT / 文本 / 图片格式'), ok)
  },
})

// 上传开关守卫：必须排在 multer 之前，否则关闭状态下文件仍会先落盘，留下孤儿文件
function requireUploadsEnabled(req, res, next) {
  // 旧模板 / 旧图片接口仅保留本地模式；Supabase 阶段不写入 Render 临时磁盘。
  if (!UPLOADS_ENABLED || isSupabaseStorage()) return res.status(503).json({ error: '当前环境未启用文件上传' })
  next()
}

app.post('/api/upload', requireUploadsEnabled, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '未收到文件' })
  const category = req.body.category || '未分类'
  // req.file.filename 已经是规范化后的正确中文名
  const savedName = req.file.filename
  // 写入元信息，供刷新后恢复列表
  const meta = readMeta()
  meta[savedName] = { category, uploadedAt: new Date().toISOString() }
  writeMeta(meta)
  res.json({
    fileName: savedName,
    path: `/assets/templates/${encodeURIComponent(savedName)}`,
    size: req.file.size,
    category,
  })
})

// 图片上传（正文封面图等）—— 存到 public/assets/images
const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, IMAGES_DIR),
    filename: (req, file, cb) => {
      // 用时间戳 + 随机串避免重名，保留原扩展名
      const ext = (path.extname(file.originalname) || '.png').toLowerCase()
      cb(null, `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`)
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const ok = /\.(png|jpe?g|gif|webp|svg)$/i.test(file.originalname)
    cb(ok ? null : new Error('仅支持 .png / .jpg / .gif / .webp / .svg'), ok)
  },
})
app.post('/api/upload-image', requireUploadsEnabled, imageUpload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '未收到图片' })
  res.json({
    url: `/assets/images/${req.file.filename}`,
    size: req.file.size,
  })
})

// 删除模板文件（同时清理元信息）
app.delete('/api/templates/:name', requireMenu('templates'), (req, res) => {
  const name = decodeURIComponent(req.params.name)
  const filePath = path.join(TEMPLATES_DIR, name)
  if (!filePath.startsWith(TEMPLATES_DIR)) return res.status(400).json({ error: '非法路径' })
  fs.unlink(filePath, (err) => {
    if (err) return res.status(404).json({ error: '文件不存在' })
    const meta = readMeta()
    delete meta[name]
    writeMeta(meta)
    res.json({ ok: true })
  })
})

// ============================================================
// 知识库内容移动 / 复制到我的空间（需 knowledge 菜单权限 + 数据归属校验）
// ============================================================
const requireKnowledge = requireMenu('knowledge')

app.post('/api/kb/move/article', requireKnowledge, async (req, res) => {
  try {
    const result = await moveArticle({ ...(req.body || {}), userId: effectiveUserId(req) })
    res.json(result)
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message })
  }
})

app.post('/api/kb/move/resource', requireKnowledge, async (req, res) => {
  try {
    const result = await moveResource({ ...(req.body || {}), userId: effectiveUserId(req) })
    res.json(result)
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message })
  }
})

app.post('/api/kb/move/topic', requireKnowledge, async (req, res) => {
  try {
    const result = await moveTopic({ ...(req.body || {}), userId: effectiveUserId(req) })
    res.json(result)
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message })
  }
})

app.post('/api/kb/move/attachment', requireKnowledge, async (req, res) => {
  try {
    const result = await moveAttachment({ ...(req.body || {}), userId: effectiveUserId(req) })
    res.json(result)
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message })
  }
})

app.post('/api/kb/copy', requireKnowledge, async (req, res) => {
  try {
    const result = await copyContent({ ...(req.body || {}), userId: effectiveUserId(req) })
    res.json(result)
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message })
  }
})

// 分享结构预留：本期只开放「复制到我的空间」，引用共享 / 权限继承后续接入 kb_content_shares
app.post('/api/kb/shares', requireKnowledge, (req, res) => {
  res.status(501).json({ error: '本期仅支持「复制到我的空间」，引用共享与权限继承暂未开放' })
})

// 启动时自动修复历史乱码文件
repairMojibakeFiles()

const serverInstance = app.listen(PORT, () => {
  console.log(`[server] 上传服务已启动: http://localhost:${PORT}`)
  console.log(`[server] 文件存储后端: ${STORAGE_DRIVER}`)
  console.log(`[server] 模板目录: ${TEMPLATES_DIR}`)
})
// 大视频上传 + 转存 Storage 耗时较长，服务端请求超时放宽到 10 分钟（与前端上传超时一致）
serverInstance.requestTimeout = 600000
