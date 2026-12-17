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
  authSignUp,
  authSignIn,
  authSignOut,
  authGetUser,
  authUpdateUser,
  authResetPassword,
  storageSave,
  storageRemove,
  BUCKET_DIR,
  STORAGE_ROOT,
  PROJECT_ROOT,
  db,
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
    console.error(`[API] /api/db/${req.params.table}/query 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// 插入：POST /api/db/:table/insert  body: { rows: {...} | [...] }
app.post('/api/db/:table/insert', (req, res) => {
  try {
    const rows = dbInsert(req.params.table, req.body?.rows ?? req.body)
    res.json({ rows })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/insert 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// 更新：POST /api/db/:table/update  body: { values, filters, or }
app.post('/api/db/:table/update', (req, res) => {
  try {
    const rows = dbUpdate(req.params.table, req.body?.values || {}, req.body?.filters || [], req.body?.or || null)
    res.json({ rows })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/update 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// 删除：POST /api/db/:table/delete  body: { filters, or }
app.post('/api/db/:table/delete', (req, res) => {
  try {
    const rows = dbDelete(req.params.table, req.body?.filters || [], req.body?.or || null)
    res.json({ rows })
  } catch (e) {
    console.error(`[API] /api/db/${req.params.table}/delete 错误:`, e.message, e.stack)
    res.status(500).json({ error: e.message, stack: e.stack })
  }
})

// upsert：POST /api/db/:table/upsert  body: { rows, onConflict }
app.post('/api/db/:table/upsert', (req, res) => {
  try {
    const rows = dbUpsert(req.params.table, req.body?.rows ?? req.body, req.body?.onConflict || 'id')
    res.json({ rows })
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
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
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

app.get('/api/files/:id', (req, res) => {
  try {
    const id = String(req.params.id || '').trim()
    const row = db.prepare('SELECT * FROM kb_stage_resources WHERE id = ?').get(id)
    if (!row) return res.status(404).json({ error: '文件记录不存在' })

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

// ============ AI RAG 问答（DeepSeek / OpenAI 兼容协议） ============
// 接口：POST /api/ai/rag-answer
// 请求体：{ question: string, sources: Array<{ title, summary, content? }> }
// 说明：API Key 只在后端 .env 中读取，绝不暴露给前端。
// 行为：
//   1) sources 为空 → 不调用 LLM，直接返回「知识库中未找到相关信息」
//   2) 取 top 5 片段拼 system prompt，调用 {LLM_BASE_URL}/chat/completions，8s 超时
//   3) 超时/报错 → 友好兜底文案，保留 sources 让前端仍能渲染来源卡片
app.post('/api/ai/rag-answer', async (req, res) => {
  try {
    const question = String(req?.body?.question || '').trim()
    const rawSources = Array.isArray(req?.body?.sources) ? req.body.sources : []
    const sources = rawSources.slice(0, 5)

    if (!question) {
      return res.status(400).json({ error: '缺少 question' })
    }

    // 无检索结果：不调 LLM，直接兜底
    if (sources.length === 0) {
      return res.json({
        content: '知识库中未找到相关信息',
        sources: [],
        fallback: true,
      })
    }

    const apiKey = process.env.LLM_API_KEY
    const baseUrl = (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '')
    const model = process.env.LLM_MODEL || 'deepseek-chat'
    const llmUrl = `${baseUrl}/chat/completions`

    if (!apiKey) {
      // Key 为空：明确报错日志 + 可区分的错误码，不再静默 fallback
      console.error('[ai/rag-answer] LLM_API_KEY 未加载，请检查 .env 是否配置且后端已重启')
      return res.json({
        content: 'LLM 未配置（后端缺少 LLM_API_KEY）',
        sources,
        fallback: true,
        errorCode: 'LLM_KEY_MISSING',
      })
    }

    console.error('[ai/rag-answer] 发起 LLM 请求:', {
      url: llmUrl,
      model,
      keyMasked: apiKey ? `${apiKey.slice(0, 3)}***${apiKey.slice(-4)} (len=${apiKey.length})` : '(empty)',
      sourcesCount: sources.length,
    })

    // 拼装检索片段（每条编号 [1]..[5]，供模型引用）
    const contextText = sources
      .map((s, i) => {
        const idx = i + 1
        const title = String(s?.title || '').trim()
        const summary = String(s?.summary || '').trim()
        const content = String(s?.content || '').trim()
        const body = content || summary || title
        return `[${idx}] ${title}\n${body}`
      })
      .join('\n\n')

    const systemPrompt = [
      '你是产品知识库的问答助手。严格遵守以下规则：',
      '【内容规则】',
      '1. 只能依据下方「参考资料」回答，不得编造资料以外的事实或数字。',
      '2. 参考资料没有答案时，直接回复：知识库中未找到相关信息。',
      '【排版规则】',
      '3. 先用 1-2 句话给出结论/总览（一段正文，不用列表）。',
      '4. 再用短列表分点，每点格式必须为「- **小标题**：简短说明」，每条不超过 40 字，不要把字段全量堆在一行。',
      '5. 最多 5 个要点；信息多时归类合并，不要超过 5 条。',
      '6. 只在关键结论或段落末尾标一次引用 [编号]，不要每个词后面都标。',
      '7. 不要输出 Markdown 表格、代码块、标题井号；除了 **加粗** 与 - 列表外，不要用其他 Markdown 语法。',
      '',
      '【参考资料】',
      contextText,
    ].join('\n')

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000) // 15 秒超时

    let llmResp
    try {
      llmResp = await fetch(llmUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: question },
          ],
          temperature: 0.2,
          stream: false,
        }),
        signal: controller.signal,
      })
    } catch (e) {
      clearTimeout(timer)
      const isTimeout = e?.name === 'AbortError'
      console.error('[ai/rag-answer] LLM fetch 异常:', {
        errName: e?.name,
        errMessage: e?.message,
        errCause: e?.cause?.message || e?.cause?.code || null,
        isTimeout,
        url: llmUrl,
        model,
      })
      return res.json({
        content: isTimeout
          ? '抱歉，小知思考超时了，你可以换个关键词再试一次。'
          : '抱歉，小知暂时无法回答，请稍后再试。',
        sources,
        fallback: true,
        errorCode: isTimeout ? 'LLM_TIMEOUT' : 'LLM_FETCH_FAILED',
      })
    }
    clearTimeout(timer)

    if (!llmResp.ok) {
      const errText = await llmResp.text().catch(() => '')
      let parsedErr = null
      try {
        parsedErr = JSON.parse(errText)?.error || null
      } catch {
        parsedErr = null
      }
      console.error('[ai/rag-answer] LLM 非 200:', {
        status: llmResp.status,
        statusText: llmResp.statusText,
        deepseekError: parsedErr,
        rawBodyHead: errText?.slice(0, 500),
        url: llmUrl,
        model,
      })
      return res.json({
        content: '抱歉，小知暂时无法回答，请稍后再试。',
        sources,
        fallback: true,
        errorCode: 'LLM_NON_200',
        httpStatus: llmResp.status,
      })
    }

    const data = await llmResp.json()
    const content = data?.choices?.[0]?.message?.content?.trim() || '知识库中未找到相关信息'

    return res.json({
      content,
      sources,
      fallback: false,
    })
  } catch (e) {
    console.error('[ai/rag-answer] 异常:', e)
    return res.status(500).json({ error: e?.message || 'rag-answer failed' })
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
