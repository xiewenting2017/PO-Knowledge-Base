// 当前 PostgreSQL 引用的本地附件 → Supabase Storage 私有 bucket。
// 默认仅 dry-run；真实上传：node upload-local-uploads-to-supabase-storage.mjs --execute --manifest-dir=<备份目录>
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LOCAL_ROOT = path.join(__dirname, 'public', 'assets', 'storage', 'attachments')
const execute = process.argv.includes('--execute')
const manifestDirArg = process.argv.find((arg) => arg.startsWith('--manifest-dir='))
const manifestDir = manifestDirArg ? path.resolve(manifestDirArg.slice('--manifest-dir='.length)) : ''
const SUPABASE_CONFIG_KEYS = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET']
const SIGNED_URL_EXPIRES_IN = 300

const MIME_BY_EXT = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

function normalizeStoragePath(value) {
  let clean = String(value || '').trim().replace(/\\/g, '/')
  clean = clean.replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+/, '')
  clean = clean.replace(/^storage\/attachments\//, '').replace(/^storage\//, '')
  if (!clean || clean.includes('..') || clean.includes('\0')) throw new Error(`非法存储路径：${value || '(empty)'}`)
  return clean
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function localFileFor(storagePath) {
  const full = path.resolve(LOCAL_ROOT, storagePath)
  if (!full.startsWith(path.resolve(LOCAL_ROOT) + path.sep)) throw new Error(`本地路径越界：${storagePath}`)
  return full
}

function listDiskFiles(dir = LOCAL_ROOT, prefix = '') {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? listDiskFiles(full, relative) : [relative]
  })
}

async function collectReferencedFiles(pool) {
  const sources = [
    {
      table: 'kb_stage_resources',
      sql: 'SELECT id, COALESCE(storage_path, file_url) AS storage_path FROM kb_stage_resources WHERE storage_path IS NOT NULL OR file_url IS NOT NULL',
    },
    {
      table: 'kb_articles',
      sql: 'SELECT id, COALESCE(attachment_path, attachment_url) AS storage_path FROM kb_articles WHERE attachment_path IS NOT NULL OR attachment_url IS NOT NULL',
    },
    {
      table: 'article_attachments',
      sql: 'SELECT id, COALESCE(object_path, file_url) AS storage_path FROM article_attachments WHERE object_path IS NOT NULL OR file_url IS NOT NULL',
    },
  ]
  const byPath = new Map()
  const invalidReferences = []
  for (const source of sources) {
    const { rows } = await pool.query(source.sql)
    for (const row of rows) {
      try {
        const storagePath = normalizeStoragePath(row.storage_path)
        if (!byPath.has(storagePath)) byPath.set(storagePath, { storagePath, sources: [] })
        byPath.get(storagePath).sources.push({ table: source.table, id: row.id })
      } catch (error) {
        invalidReferences.push({ table: source.table, id: row.id, error: error.message })
      }
    }
  }

  const files = [...byPath.values()].sort((a, b) => a.storagePath.localeCompare(b.storagePath)).map((file) => {
    const localFile = localFileFor(file.storagePath)
    const exists = fs.existsSync(localFile) && fs.statSync(localFile).isFile()
    const buffer = exists ? fs.readFileSync(localFile) : null
    return {
      ...file,
      localFile,
      exists,
      size: buffer?.length || 0,
      sha256: buffer ? sha256(buffer) : null,
      status: exists ? 'pending' : 'missing-local',
      verified: false,
    }
  })
  return { files, invalidReferences }
}

function writeManifest(manifest) {
  if (!manifestDir) return
  fs.mkdirSync(manifestDir, { recursive: true })
  const target = path.join(manifestDir, 'migration-manifest.json')
  fs.writeFileSync(target, JSON.stringify(manifest, null, 2), 'utf8')
}

async function ensurePrivateBucket(supabase, bucket) {
  const { data, error } = await supabase.storage.getBucket(bucket)
  if (error) {
    if (!/404|not found/i.test(`${error.statusCode || ''} ${error.message || ''}`)) throw error
    const { error: createError } = await supabase.storage.createBucket(bucket, { public: false })
    if (createError) throw createError
    return
  }
  if (data?.public) throw new Error(`bucket ${bucket} 当前为公开，已停止迁移；请先改为私有`)
}

async function downloadBySignedUrl(supabase, bucket, storagePath) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(storagePath, SIGNED_URL_EXPIRES_IN)
  if (error || !data?.signedUrl) throw error || new Error('未返回 signed URL')
  const signedUrl = data.signedUrl.startsWith('http')
    ? data.signedUrl
    : new URL(data.signedUrl, process.env.SUPABASE_URL).toString()
  const response = await fetch(signedUrl)
  if (!response.ok) throw new Error(`signed URL 下载失败：HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

async function main() {
  if (execute && !manifestDir) throw new Error('真实迁移必须提供 --manifest-dir=<备份目录>')
  if (!String(process.env.DATABASE_URL || '').trim()) throw new Error('缺少 DATABASE_URL')
  if (execute) {
    const missing = SUPABASE_CONFIG_KEYS.filter((key) => !String(process.env[key] || '').trim())
    if (missing.length) throw new Error(`Supabase Storage 配置不完整：${missing.join('、')}`)
  }

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000 })
  const manifest = {
    mode: execute ? 'execute' : 'dry-run',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    localRoot: LOCAL_ROOT,
    bucket: String(process.env.SUPABASE_STORAGE_BUCKET || 'attachments').trim(),
    referencedCount: 0,
    diskFileCount: 0,
    files: [],
    unreferencedLocalFiles: [],
    invalidReferences: [],
  }

  try {
    const { files, invalidReferences } = await collectReferencedFiles(pool)
    const referencedPaths = new Set(files.map((file) => file.storagePath))
    const unreferencedLocalFiles = listDiskFiles().filter((storagePath) => !referencedPaths.has(storagePath)).map((storagePath) => {
      const buffer = fs.readFileSync(localFileFor(storagePath))
      return { storagePath, size: buffer.length, sha256: sha256(buffer) }
    })
    manifest.files = files
    manifest.unreferencedLocalFiles = unreferencedLocalFiles
    manifest.invalidReferences = invalidReferences
    manifest.referencedCount = files.length
    manifest.diskFileCount = listDiskFiles().length

    const missing = files.filter((file) => !file.exists)
    console.log('========================================')
    console.log(`模式: ${execute ? '真实迁移' : 'dry-run（未上传）'}`)
    console.log(`数据库引用文件: ${files.length}`)
    console.log(`本地物理文件: ${manifest.diskFileCount}`)
    console.log(`引用文件本地缺失: ${missing.length}`)
    console.log(`未关联本地文件（跳过）: ${unreferencedLocalFiles.length}`)
    console.log(`非法数据库引用: ${invalidReferences.length}`)
    files.forEach((file) => console.log(`  [${file.exists ? 'ready' : 'missing'}] ${file.storagePath} (${file.size} bytes)`))
    unreferencedLocalFiles.forEach((file) => console.log(`  [skip-unreferenced] ${file.storagePath}`))
    writeManifest(manifest)

    if (!execute) return
    if (missing.length) throw new Error('存在数据库引用但本地缺失的文件，已停止迁移')
    if (invalidReferences.length) throw new Error('存在非法数据库引用，已停止迁移')
    if (!files.length) throw new Error('没有可迁移的数据库引用文件')

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const bucket = manifest.bucket
    await ensurePrivateBucket(supabase, bucket)

    let uploaded = 0
    let skipped = 0
    let failed = 0
    for (const file of files) {
      try {
        const ext = (file.storagePath.split('.').pop() || '').toLowerCase()
        const { error } = await supabase.storage.from(bucket).upload(file.storagePath, fs.readFileSync(file.localFile), {
          contentType: MIME_BY_EXT[ext] || 'application/octet-stream',
          upsert: false,
        })
        if (error) {
          if (!/already exists|duplicate|409/i.test(`${error.statusCode || ''} ${error.message || ''}`)) throw error
          file.status = 'skipped-existing'
          skipped += 1
        } else {
          file.status = 'uploaded'
          uploaded += 1
        }

        const remoteBuffer = await downloadBySignedUrl(supabase, bucket, file.storagePath)
        file.remoteSize = remoteBuffer.length
        file.remoteSha256 = sha256(remoteBuffer)
        if (file.remoteSha256 !== file.sha256) throw new Error('远端与本地 SHA-256 不一致')
        file.verified = true
        console.log(`  [verified] ${file.storagePath}`)
      } catch (error) {
        file.status = 'failed'
        file.error = error.message
        failed += 1
        console.error(`  [failed] ${file.storagePath}: ${error.message}`)
      }
      writeManifest(manifest)
    }

    manifest.summary = { uploaded, skipped, verified: files.filter((file) => file.verified).length, failed }
    console.log('========================================')
    console.log(`上传: ${uploaded}；已存在并校验: ${skipped}；signed URL 校验通过: ${manifest.summary.verified}；失败: ${failed}`)
    if (failed) throw new Error(`${failed} 个文件迁移或校验失败，本地与备份文件均未删除`)
  } finally {
    manifest.finishedAt = new Date().toISOString()
    writeManifest(manifest)
    await pool.end()
  }
}

main().catch((error) => {
  console.error(`[migration] ${error.message}`)
  process.exitCode = 1
})
