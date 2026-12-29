import { createClient } from '@supabase/supabase-js'
import {
  storageSave as localStorageSave,
  storageRemove as localStorageRemove,
  storageCopy as localStorageCopy,
} from './pg-db.js'

const SUPABASE_CONFIG_KEYS = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_STORAGE_BUCKET']
const configuredKeys = SUPABASE_CONFIG_KEYS.filter((key) => String(process.env[key] || '').trim())
if (configuredKeys.length > 0 && configuredKeys.length < SUPABASE_CONFIG_KEYS.length) {
  throw new Error('[storage] Supabase Storage 配置不完整，请同时配置 SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY、SUPABASE_STORAGE_BUCKET')
}

export const STORAGE_DRIVER = configuredKeys.length === SUPABASE_CONFIG_KEYS.length ? 'supabase' : 'local'
export const isSupabaseStorage = () => STORAGE_DRIVER === 'supabase'

const supabase = isSupabaseStorage()
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null
const bucket = String(process.env.SUPABASE_STORAGE_BUCKET || '').trim()
const SIGNED_URL_EXPIRES_IN = 300

export function normalizeStoragePath(value) {
  let clean = String(value || '').trim().replace(/\\/g, '/')
  clean = clean.replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+/, '')
  clean = clean.replace(/^storage\/attachments\//, '').replace(/^storage\//, '')
  if (!clean || clean.includes('..') || clean.includes('\0')) throw new Error('非法存储路径')
  return clean
}

function logicalFileUrl(path) {
  return `/storage/attachments/${path}`
}

function assertSupabaseDocumentUpload(path) {
  if (!path.startsWith('stage-resources/') && !path.startsWith('attachments/') && !path.startsWith('help/')) {
    throw new Error('Supabase 模式本期仅开放手边表单、附件和帮助中心媒体上传')
  }
}

export async function storageSave(objectPath, buffer, contentType) {
  const path = normalizeStoragePath(objectPath)
  if (!isSupabaseStorage()) return localStorageSave(path, buffer)

  assertSupabaseDocumentUpload(path)
  const { error } = await supabase.storage.from(bucket).upload(path, buffer, {
    contentType: contentType || 'application/octet-stream',
    upsert: false,
  })
  if (error) throw new Error(`Supabase Storage 上传失败：${error.message}`)
  return { url: logicalFileUrl(path), path }
}

export async function storageRemove(objectPath) {
  const path = normalizeStoragePath(objectPath)
  if (!isSupabaseStorage()) return localStorageRemove(path)

  const { error } = await supabase.storage.from(bucket).remove([path])
  if (error) return { ok: false, error: `Supabase Storage 删除失败：${error.message}` }
  return { ok: true }
}

export async function storageCopy(sourcePath, destPath) {
  const from = normalizeStoragePath(sourcePath)
  const to = normalizeStoragePath(destPath)
  if (!isSupabaseStorage()) return localStorageCopy(from, to)

  const { error } = await supabase.storage.from(bucket).copy(from, to)
  if (error) return { ok: false, error: `Supabase Storage 复制失败：${error.message}` }
  return { ok: true, path: to, url: logicalFileUrl(to) }
}

export async function createSignedFileUrl(objectPath) {
  const path = normalizeStoragePath(objectPath)
  if (!isSupabaseStorage()) return { url: logicalFileUrl(path), path, expiresIn: null }

  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, SIGNED_URL_EXPIRES_IN)
  if (error || !data?.signedUrl) {
    throw new Error(`Supabase Storage 签名失败：${error?.message || '未返回 signed URL'}`)
  }
  return { url: data.signedUrl, path, expiresIn: SIGNED_URL_EXPIRES_IN }
}
