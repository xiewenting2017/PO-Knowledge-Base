// ============================================================
// upload-local-uploads-to-supabase-storage.mjs
// 把 local-uploads/ 目录下的附件批量上传到 Supabase Storage。
// 当前为迁移脚本骨架：读取 DB 中所有 storage_path，检查本地文件是否存在，
// 然后逐文件调用 Supabase Storage SDK 上传。
//
// 前置条件（复制 .env.example 为 .env 并填入）：
//   SUPABASE_URL=https://xxxx.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=eyJ...
//   SUPABASE_STORAGE_BUCKET=attachments
//
// 用法：
//   node upload-local-uploads-to-supabase-storage.mjs
// ============================================================
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DB_FILE = path.join(__dirname, 'po-knowledge-base.db')
const LOCAL_UPLOADS_DIR = path.join(__dirname, 'local-uploads')

// ---- 从 .env 读取 Supabase 配置（骨架阶段不强制安装 @supabase/supabase-js） ----
function loadEnv() {
  try {
    const txt = fs.readFileSync(path.join(__dirname, '.env'), 'utf-8')
    return txt.split('\n').reduce((acc, line) => {
      const m = line.match(/^([A-Z_]+)=(.*)$/)
      if (m) acc[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
      return acc
    }, {})
  } catch {
    return {}
  }
}

const env = loadEnv()
const SUPABASE_URL = env.SUPABASE_URL || process.env.SUPABASE_URL || ''
const SUPABASE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const BUCKET = env.SUPABASE_STORAGE_BUCKET || process.env.SUPABASE_STORAGE_BUCKET || 'attachments'

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.warn('[skip] 未配置 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY，仅做本地文件清单预览')
}

// ---- 收集所有需要上传的文件 ----
const db = new Database(DB_FILE, { readonly: true })

// 从 kb_stage_resources 和 kb_articles 取所有 storage_path / attachment_path
const paths = new Set()
for (const row of db.prepare(`SELECT storage_path FROM kb_stage_resources WHERE storage_path IS NOT NULL AND is_deleted = 0`).all()) {
  if (row.storage_path) paths.add(row.storage_path)
}
for (const row of db.prepare(`SELECT attachment_path FROM kb_articles WHERE attachment_path IS NOT NULL AND is_deleted = 0`).all()) {
  if (row.attachment_path) paths.add(row.attachment_path)
}
for (const row of db.prepare(`SELECT object_path FROM article_attachments WHERE object_path IS NOT NULL`).all()) {
  if (row.object_path) paths.add(row.object_path)
}
db.close()

const files = [...paths].map((p) => {
  const localFile = path.join(LOCAL_UPLOADS_DIR, p)
  return {
    storagePath: p,
    localFile,
    exists: fs.existsSync(localFile),
    size: fs.existsSync(localFile) ? fs.statSync(localFile).size : 0,
  }
})

const existing = files.filter((f) => f.exists)
const missing = files.filter((f) => !f.exists)

console.log('========================================')
console.log('  本地附件 → Supabase Storage 迁移清单')
console.log('========================================')
console.log(`  待上传文件: ${existing.length}`)
console.log(`  本地缺失:   ${missing.length}`)
if (missing.length) {
  console.log('\n  缺失文件预览:')
  missing.slice(0, 10).forEach((f) => console.log(`    - ${f.storagePath}`))
  if (missing.length > 10) console.log(`    ... 共 ${missing.length} 个`)
}

// ---- 实际上传（骨架：需要安装 @supabase/supabase-js 后启用） ----
if (SUPABASE_URL && SUPABASE_KEY && existing.length > 0) {
  console.log('\n[upload] Supabase 配置已就绪，骨架阶段暂不执行真实上传。')
  console.log('[upload] 安装 @supabase/supabase-js 后，取消下方注释并逐文件 upload。')
  console.log('[upload] 目标 bucket:', BUCKET)
  // 示例代码（启用时取消注释）：
  // const { createClient } = await import('@supabase/supabase-js')
  // const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
  // for (const f of existing) {
  //   const buf = fs.readFileSync(f.localFile)
  //   const { error } = await supabase.storage.from(BUCKET).upload(f.storagePath, buf, {
  //     upsert: true,
  //     contentType: 'application/octet-stream',
  //   })
  //   if (error) console.error(`  [fail] ${f.storagePath}: ${error.message}`)
  //   else console.log(`  [ok]   ${f.storagePath}`)
  // }
} else {
  console.log('\n[info] 未执行实际上传（仅预览清单）')
}