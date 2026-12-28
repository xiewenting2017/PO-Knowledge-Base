// ============ 统一文件存储服务（fileService） ============
// 隐藏底层是本地磁盘还是云端 Storage 的细节
// 所有组件通过此模块上传/删除文件，不直接操作 Storage
// 未来迁移到 PostgreSQL/Supabase 时，只需替换本模块的内部实现

const TOKEN_KEY = 'kb_local_auth_token'
const REQUEST_TIMEOUT_MS = 8000
// 上传是写操作：图片可能较大且要经后端转存到存储层，8 秒容易被误判超时并中断，
// 从而出现「客户端已 abort、存储对象已写入、数据库没有记录」的半条数据。
const UPLOAD_TIMEOUT_MS = 60000

// 获取本地登录 token
function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}

// 带超时的 fetch（超时时间可按调用传入）
function fetchWithTimeout(input, init = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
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
  const resp = await fetchWithTimeout(
    '/api/storage/upload',
    { method: 'POST', headers, body: form },
    UPLOAD_TIMEOUT_MS,
  ).catch((err) => {
    // 上传只有超时会 abort，这里转成明确的超时错误，避免把 AbortError 当成「操作取消」静默掉
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(`图片上传超时（${UPLOAD_TIMEOUT_MS / 1000} 秒），请检查网络后重试`)
      timeoutErr.name = 'TimeoutError'
      throw timeoutErr
    }
    throw err
  })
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

// ============ 附件在线编辑：读取/保存/撤销/恢复/导出编辑后文件 ============
const EDIT_REQUEST_TIMEOUT_MS = 30000

function editAuthHeaders(extra = {}) {
  const token = getToken()
  const headers = { ...extra }
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

async function editRequestJson(url, init = {}, fallback = '操作失败') {
  const resp = await fetchWithTimeout(url, init, EDIT_REQUEST_TIMEOUT_MS)
  let data = null
  try { data = await resp.json() } catch {}
  if (!resp.ok) throw new Error(friendlyError(data?.error ? new Error(data.error) : null, fallback))
  return data
}

// 读取编辑状态：GET /api/files/:id/edit
export async function fetchResourceEdit(id) {
  if (!id) throw new Error('缺少文件 ID')
  return editRequestJson(`/api/files/${encodeURIComponent(id)}/edit`, {
    method: 'GET',
    headers: editAuthHeaders(),
  }, '读取编辑状态失败')
}

// 保存编辑：PUT /api/files/:id/edit
export async function saveResourceEdit(id, editedContent) {
  if (!id) throw new Error('缺少文件 ID')
  return editRequestJson(`/api/files/${encodeURIComponent(id)}/edit`, {
    method: 'PUT',
    headers: editAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ editedContent }),
  }, '保存编辑失败')
}

// 撤销上次保存：POST /api/files/:id/edit/undo
export async function undoResourceEdit(id) {
  if (!id) throw new Error('缺少文件 ID')
  return editRequestJson(`/api/files/${encodeURIComponent(id)}/edit/undo`, {
    method: 'POST',
    headers: editAuthHeaders({ 'Content-Type': 'application/json' }),
    body: '{}',
  }, '撤销编辑失败')
}

// 恢复原文件：POST /api/files/:id/edit/reset
export async function resetResourceEdit(id) {
  if (!id) throw new Error('缺少文件 ID')
  return editRequestJson(`/api/files/${encodeURIComponent(id)}/edit/reset`, {
    method: 'POST',
    headers: editAuthHeaders({ 'Content-Type': 'application/json' }),
    body: '{}',
  }, '恢复原文件失败')
}

function parseDownloadFileName(disposition, fallback = 'download') {
  const value = String(disposition || '')
  const star = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)
  if (star?.[1]) {
    try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')) } catch {}
  }
  const plain = value.match(/filename\s*=\s*"?([^";]+)"?/i)
  return plain?.[1]?.trim() || fallback
}

// 导出编辑后文件：GET /api/files/:id/export
export async function exportEditedResource(id, fallbackName = 'download') {
  if (!id) throw new Error('缺少文件 ID')
  const resp = await fetchWithTimeout(`/api/files/${encodeURIComponent(id)}/export`, {
    method: 'GET',
    headers: editAuthHeaders(),
  }, EDIT_REQUEST_TIMEOUT_MS)
  if (!resp.ok) {
    let data = null
    try { data = await resp.json() } catch {}
    throw new Error(friendlyError(data?.error ? new Error(data.error) : null, '下载编辑后文件失败'))
  }
  const blob = await resp.blob()
  const fileName = parseDownloadFileName(resp.headers.get('Content-Disposition'), fallbackName)
  return { blob, fileName }
}

// 帮助中心媒体上传（仅管理员）：专用接口 /api/admin/help/upload
// - kind: 'image' | 'video'；支持进度回调 onProgress(0-100)
// - 图片 ≤10MB、视频 ≤50MB 由前后端统一校验，上传超时放宽到 10 分钟
const HELP_UPLOAD_TIMEOUT_MS = 600000

// 上传失败后探测后端健康状态，用于区分「后端未启动」和「上传连接中断」
async function probeBackendHealth() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  try {
    const resp = await fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
    return resp.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export function uploadHelpMedia(file, { kind = 'image', onProgress } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('未选择文件'))
    const form = new FormData()
    form.append('file', file)
    form.append('kind', kind)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/admin/help/upload')
    const token = getToken()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.timeout = HELP_UPLOAD_TIMEOUT_MS
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)))
      }
    }
    xhr.onload = () => {
      let data = null
      try { data = JSON.parse(xhr.responseText || 'null') } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data?.path) {
        if (typeof onProgress === 'function') onProgress(100)
        resolve({ path: data.path, url: data.url || '', signedUrl: data.signedUrl || '' })
      } else {
        const rawText = String(xhr.responseText || '').trim().slice(0, 200)
        let msg = data?.error
        if (!msg) {
          if (xhr.status === 413) msg = '视频文件过大，超过服务器允许的上传上限，请压缩或裁剪后重试'
          else if (xhr.status === 401) msg = '登录已过期，请重新登录后再上传'
          else if (xhr.status === 403) msg = '仅管理员可上传帮助中心媒体'
          else if (xhr.status === 503) msg = '当前环境未启用文件上传（UPLOADS_ENABLED=false）'
          else if (xhr.status >= 500) msg = `上传服务异常（HTTP ${xhr.status}），请确认后端服务正常运行（npm run server）后重试`
          else if (rawText && !rawText.startsWith('<')) msg = `上传失败：${rawText}`
          else msg = `上传失败（HTTP ${xhr.status}），请稍后重试`
        }
        reject(new Error(msg))
      }
    }
    xhr.onerror = async () => {
      // 连接失败：探测后端健康状态，区分「后端未启动」和「上传中途连接中断」
      const healthy = await probeBackendHealth()
      if (!healthy) {
        reject(new Error('无法连接到上传服务：后端服务未启动或端口 8787 不可达，请先执行 npm run server 后重试'))
      } else {
        reject(new Error('上传连接中断：后端服务在线，但上传过程被中断（可能文件过大、代理或网络断开），请重试或压缩视频'))
      }
    }
    xhr.ontimeout = () => reject(new Error(`上传超时（${HELP_UPLOAD_TIMEOUT_MS / 1000 / 60} 分钟），请压缩视频或检查网络后重试`))
    xhr.onabort = () => reject(new Error('上传已取消'))
    xhr.send(form)
  })
}