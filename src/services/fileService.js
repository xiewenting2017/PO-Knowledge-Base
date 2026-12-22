// ============ 统一文件存储服务（fileService） ============
// 隐藏底层是本地磁盘还是云端 Storage 的细节
// 所有组件通过此模块上传/删除文件，不直接操作 Storage
// 未来迁移到 PostgreSQL/Supabase 时，只需替换本模块的内部实现

const TOKEN_KEY = 'kb_local_auth_token'
const REQUEST_TIMEOUT_MS = 8000

// 获取本地登录 token
function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}

// 带超时的 fetch
function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

// 统一错误友好提示
function friendlyError(err, fallback = '操作失败') {
  const msg = err?.message || ''
  if (/fetch failed|Failed to fetch|NetworkError|aborted|abort/i.test(msg)) {
    return '本地服务请求失败：请确认已启动后端 npm run server（http://localhost:8787）'
  }
  return `${fallback}：${msg || '未知错误'}`
}

// 上传文件到存储层
// 参数：objectPath — 相对路径，如 "stage-resources/123456-abc.docx"
//       file       — File/Blob 对象
// 返回：{ url, path } — url 为可访问的 URL，path 为存储相对路径
export async function uploadFile(objectPath, file) {
  const form = new FormData()
  form.append('file', file)
  form.append('objectPath', objectPath)
  const token = getToken()
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  const resp = await fetchWithTimeout('/api/storage/upload', { method: 'POST', headers, body: form })
  let data = null
  try { data = await resp.json() } catch {}
  if (!resp.ok) throw new Error(friendlyError(data?.error ? new Error(data.error) : null, '上传失败'))
  return { url: data.url, path: data.path || objectPath }
}

// 按当前登录用户获取短期访问地址；本地模式由后端返回原逻辑 URL。
export async function getSignedFileUrl(path) {
  if (!path) throw new Error('缺少 storage path')
  const token = getToken()
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const resp = await fetchWithTimeout('/api/storage/sign', {
    method: 'POST',
    headers,
    body: JSON.stringify({ path }),
  })
  let data = null
  try { data = await resp.json() } catch {}
  if (!resp.ok) throw new Error(friendlyError(data?.error ? new Error(data.error) : null, '获取文件访问地址失败'))
  if (!data?.url) throw new Error('获取文件访问地址失败：未返回文件地址')
  return data.url
}

// 删除存储层文件
// 参数：path — 存储相对路径
// 返回：{ ok, error }
export async function deleteFile(path) {
  if (!path) return { ok: false, error: '缺少 storage path' }
  try {
    const token = getToken()
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const resp = await fetchWithTimeout('/api/storage/remove', {
      method: 'POST',
      headers,
      body: JSON.stringify({ paths: [path] }),
    })
    let data = null
    try { data = await resp.json() } catch {}
    if (!resp.ok) return { ok: false, error: '删除失败' }
    return { ok: true, error: null }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

// 生成安全的文件路径（ASCII 格式，避免中文/空格）
// 参数：category — 分类前缀，如 "stage-resources"、"attachments"、"images"
//       fileName — 原始文件名
// 返回：安全的存储路径
export function generateSafePath(category, fileName) {
  const ext = (fileName.split('.').pop() || 'bin').toLowerCase()
  const rand = Math.random().toString(36).slice(2, 8)
  return `${category}/${Date.now()}-${rand}.${ext}`
}