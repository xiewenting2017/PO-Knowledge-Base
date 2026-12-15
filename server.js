import express from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import {
  dbSelect,
  dbInsert,
  dbUpdate,
  dbDelete,
  dbUpsert,
  authSignUp,
  authSignIn,
  authSignOut,
  authGetUser,
  authUpdateUser,
  authResetPassword,
  storageSave,
  storageRemove,
  BUCKET_DIR,
} from './server/local-db.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
const PORT = 8787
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

// 允许前端跨域（Vite dev server 跑在 5173）
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

app.use(express.json({ limit: '20mb' }))
app.use('/assets/templates', express.static(TEMPLATES_DIR))
app.use('/assets/images', express.static(IMAGES_DIR))
// 本地存储（替代 Supabase Storage）：/storage/attachments/<objectPath>
app.use('/storage/attachments', express.static(BUCKET_DIR))

// ============================================================
// 本地 SQLite 数据 API（替代 Supabase PostgREST）
// ============================================================

// 通用查询：POST /api/db/:table/query
app.post('/api/db/:table/query', (req, res) => {
  try {
    const result = dbSelect(req.params.table, req.body || {})
    res.json(result)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 插入：POST /api/db/:table/insert  body: { rows: {...} | [...] }
app.post('/api/db/:table/insert', (req, res) => {
  try {
    const rows = dbInsert(req.params.table, req.body?.rows ?? req.body)
    res.json({ rows })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 更新：POST /api/db/:table/update  body: { values, filters, or }
app.post('/api/db/:table/update', (req, res) => {
  try {
    const rows = dbUpdate(req.params.table, req.body?.values || {}, req.body?.filters || [], req.body?.or || null)
    res.json({ rows })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 删除：POST /api/db/:table/delete  body: { filters, or }
app.post('/api/db/:table/delete', (req, res) => {
  try {
    const rows = dbDelete(req.params.table, req.body?.filters || [], req.body?.or || null)
    res.json({ rows })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// upsert：POST /api/db/:table/upsert  body: { rows, onConflict }
app.post('/api/db/:table/upsert', (req, res) => {
  try {
    const rows = dbUpsert(req.params.table, req.body?.rows ?? req.body, req.body?.onConflict || 'id')
    res.json({ rows })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// ============================================================
// 本地认证 API（替代 Supabase Auth）
// ============================================================

function bearerToken(req) {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7).trim() : ''
}

app.post('/api/auth/signup', (req, res) => {
  try {
    const { email, password, name } = req.body || {}
    res.json(authSignUp(email, password, name))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/signin', (req, res) => {
  try {
    const { email, password } = req.body || {}
    res.json(authSignIn(email, password))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/signout', (req, res) => {
  try {
    res.json(authSignOut(bearerToken(req)))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.get('/api/auth/user', (req, res) => {
  try {
    res.json({ user: authGetUser(bearerToken(req)) })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/update', (req, res) => {
  try {
    res.json({ user: authUpdateUser(bearerToken(req), req.body || {}) })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

app.post('/api/auth/reset-password', (req, res) => {
  try {
    res.json(authResetPassword(req.body?.email))
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// ============================================================
// 本地文件存储 API（替代 Supabase Storage）
// ============================================================

const storageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
})

// 上传：POST /api/storage/upload  multipart: file + objectPath
app.post('/api/storage/upload', storageUpload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '未收到文件' })
    const objectPath = req.body?.objectPath || req.file.originalname
    const saved = storageSave(objectPath, req.file.buffer)
    res.json(saved)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 删除：POST /api/storage/remove  body: { paths: [...] }
app.post('/api/storage/remove', (req, res) => {
  try {
    const paths = Array.isArray(req.body?.paths) ? req.body.paths : [req.body?.path].filter(Boolean)
    const results = paths.map((p) => ({ path: p, ...storageRemove(p) }))
    res.json({ ok: results.every((r) => r.ok), results })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// 列出已有模板文件（含每个文件的所属分类元信息）
app.get('/api/templates', (req, res) => {
  fs.readdir(TEMPLATES_DIR, (err, files) => {
    if (err) return res.status(500).json({ error: err.message })
    const meta = readMeta()
    const list = files
      .filter((f) => !f.startsWith('.') && f !== 'templates-meta.json')
      .map((name) => ({
        name,
        category: meta[name]?.category || '',
        uploadedAt: meta[name]?.uploadedAt || null,
      }))
    res.json(list)
  })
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
    const ok = /\.(docx|xlsx|md)$/i.test(normalizeFilename(file.originalname))
    cb(ok ? null : new Error('仅支持 .docx / .xlsx / .md'), ok)
  },
})

app.post('/api/upload', upload.single('file'), (req, res) => {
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
app.post('/api/upload-image', imageUpload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '未收到图片' })
  res.json({
    url: `/assets/images/${req.file.filename}`,
    size: req.file.size,
  })
})

// 删除模板文件（同时清理元信息）
app.delete('/api/templates/:name', (req, res) => {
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

// 启动时自动修复历史乱码文件
repairMojibakeFiles()

app.listen(PORT, () => {
  console.log(`[server] 上传服务已启动: http://localhost:${PORT}`)
  console.log(`[server] 模板目录: ${TEMPLATES_DIR}`)
})
