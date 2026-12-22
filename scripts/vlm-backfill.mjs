// ============================================================
// 历史图片附件正文回填（VLM：qwen3-vl-flash）
// 用法：
//   node scripts/vlm-backfill.mjs --dry-run        # 只打印计划，不写库
//   node scripts/vlm-backfill.mjs --limit 5        # 最多处理 5 张
//   node scripts/vlm-backfill.mjs                  # 全量处理
// 说明：
//   - 只处理「图片附件 + search_text 为空」的记录，已有正文的一律跳过 → 幂等，可重复执行
//   - 取图走本地后端 GET /api/files/:id，写入前会调 POST /api/ai/describe-image（后端读 .env 的 VLM_*）
//   - 前置条件：后端已启动（默认 http://127.0.0.1:8787），且 .env 已配置 VLM_API_KEY / VLM_BASE_URL
//   - 不打印任何密钥；只打印 id / 文件名 / 状态
// ============================================================
import 'dotenv/config'
import pg from 'pg'

const args = process.argv.slice(2)
const DRY_RUN = args.includes('--dry-run')
const limitIdx = args.indexOf('--limit')
const LIMIT = limitIdx >= 0 ? Number(args[limitIdx + 1]) || 0 : 0
const baseIdx = args.indexOf('--base')
const BASE = baseIdx >= 0 ? String(args[baseIdx + 1] || '').replace(/\/+$/, '') : 'http://127.0.0.1:8787'

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']
const imgExt = (row) => {
  const name = String(row.file_name || '').toLowerCase()
  if (name.includes('.')) return name.split('.').pop()
  return String(row.file_type || '').toLowerCase().replace(/^\./, '')
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: false })
await client.connect()

const { rows } = await client.query(
  `SELECT id, user_id, name, file_name, file_type, search_text
   FROM kb_stage_resources
   WHERE (is_deleted IS NULL OR is_deleted = FALSE)
     AND (search_text IS NULL OR btrim(search_text) = '')
   ORDER BY created_at ASC`,
)
const targets = rows.filter((r) => IMAGE_EXTS.includes(imgExt(r)))
const picked = LIMIT > 0 ? targets.slice(0, LIMIT) : targets

console.log(`[vlm-backfill] 待处理图片附件：${picked.length} 张（候选 ${targets.length} 张，空正文记录 ${rows.length} 条）`)
if (DRY_RUN) {
  for (const r of picked) console.log(`  [dry-run] ${r.id} | ${r.file_name || r.name}`)
  console.log('[vlm-backfill] dry-run 结束，未写库')
  await client.end()
  process.exit(0)
}

// 每个用户取一个有效会话 token（/api/files 需要鉴权）
const tokenCache = new Map()
async function tokenOf(userId) {
  if (tokenCache.has(userId)) return tokenCache.get(userId)
  const s = await client.query(`SELECT token FROM kb_sessions WHERE user_id = $1 LIMIT 1`, [userId])
  const token = s.rows[0]?.token || ''
  tokenCache.set(userId, token)
  return token
}

let ok = 0
let skipped = 0
let failed = 0
for (const r of picked) {
  const label = `${r.id} | ${r.file_name || r.name}`
  const token = await tokenOf(r.user_id)
  if (!token) {
    console.log(`  SKIP  ${label} | 无有效会话，跳过`)
    skipped++
    continue
  }
  try {
    const fileResp = await fetch(`${BASE}/api/files/${r.id}?token=${encodeURIComponent(token)}`)
    if (!fileResp.ok) throw new Error(`读取文件失败 HTTP ${fileResp.status}`)
    const buf = Buffer.from(await fileResp.arrayBuffer())
    const ext = imgExt(r)
    const mimeType = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
      webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
    }[ext] || 'image/png'

    const descResp = await fetch(`${BASE}/api/ai/describe-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ base64: buf.toString('base64'), mimeType }),
    })
    const desc = await descResp.json().catch(() => null)
    if (!desc?.ok || !desc?.text) throw new Error(desc?.error || 'VLM 未返回内容')

    const text = `[图片] ${String(desc.text).trim()}`
    const upd = await client.query(
      `UPDATE kb_stage_resources SET search_text = $1 WHERE id = $2 AND (search_text IS NULL OR btrim(search_text) = '')`,
      [text, r.id],
    )
    if (!upd.rowCount) {
      console.log(`  SKIP  ${label} | 已被其他流程写入，跳过`)
      skipped++
    } else {
      console.log(`  OK    ${label} | 写入 ${text.length} 字`)
      ok++
    }
  } catch (e) {
    console.log(`  FAIL  ${label} | ${e?.message || e}`)
    failed++
  }
}

console.log(`[vlm-backfill] 完成：成功 ${ok}，跳过 ${skipped}，失败 ${failed}`)
await client.end()
