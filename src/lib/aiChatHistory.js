// AI 助手「历史询问」快照：把完整会话（用户 + 助手）压缩后存入 localStorage，
// 点击历史时直接回放，不再重新发起检索 / 要求重传图片。
// 只做纯数据转换，不涉及 VLM / RAG 请求链路。

export const HISTORY_LIMIT = 30 // 最多保留 30 条历史
export const MAX_MESSAGES_PER_SESSION = 60 // 单条历史最多保存 60 条消息
const MAX_RESULTS = 12 // 单条回答最多保存 12 个来源卡片
const MAX_SUMMARY_CHARS = 300 // 来源摘要截断长度
const MAX_TEXT_CHARS = 8000 // 资源正文截断长度

// 读取历史（结构不合法时退回空数组）
export function readChatHistory(key, limit = HISTORY_LIMIT) {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.slice(0, limit) : []
  } catch {
    return []
  }
}

// 写入历史：超配额时先丢缩略图，再逐条淘汰最旧记录，避免整段历史写失败
export function writeChatHistory(key, list) {
  let next = (Array.isArray(list) ? list : []).slice(0, HISTORY_LIMIT)
  if (tryWrite(key, next)) return next

  next = next.map((item) => ({ ...item }))
  for (let i = next.length - 1; i >= 0; i -= 1) {
    if (next[i]?.thumbnail) {
      next[i].thumbnail = ''
      if (tryWrite(key, next)) return next
    }
  }
  while (next.length > 1) {
    next = next.slice(0, next.length - 1)
    if (tryWrite(key, next)) return next
  }
  return next
}

function tryWrite(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

// 生成压缩缩略图（长边 240px，JPEG 0.72）：原图 base64 可能有数 MB，不能直接落 localStorage
export function makeThumbnail(dataUrl, maxSide = 240, quality = 0.72) {
  return new Promise((resolve) => {
    if (!dataUrl) return resolve('')
    try {
      const img = new Image()
      img.onload = () => {
        try {
          const width = img.naturalWidth || img.width || maxSide
          const height = img.naturalHeight || img.height || maxSide
          const scale = Math.min(1, maxSide / Math.max(width, height))
          const w = Math.max(1, Math.round(width * scale))
          const h = Math.max(1, Math.round(height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) return resolve('')
          // 透明 PNG 转 JPEG 需要白底，否则透明区域会变黑
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, w, h)
          ctx.drawImage(img, 0, 0, w, h)
          resolve(canvas.toDataURL('image/jpeg', quality))
        } catch {
          resolve('')
        }
      }
      img.onerror = () => resolve('')
      img.src = dataUrl
    } catch {
      resolve('')
    }
  })
}

// 序列化消息：剥离 File、原图 base64 等不可持久化 / 体积过大的字段
export function serializeMessages(messages) {
  const list = (Array.isArray(messages) ? messages : []).slice(-MAX_MESSAGES_PER_SESSION)
  return list.map((m) => {
    const item = {
      role: m.role === 'user' ? 'user' : 'ai',
      content: String(m.content || ''),
    }
    if (m.id) item.id = String(m.id)
    if (m.kind) item.kind = m.kind
    if (m.fileName) item.fileName = String(m.fileName)
    if (m.fileType) item.fileType = String(m.fileType)
    // 图片会话：只记录「这里原本有图」，恢复时用条目级缩略图回填
    if (m.imageThumbnail || m.imageUrl || m.fileName) item.hasImage = true
    if (m.imageStatus) item.imageStatus = m.imageStatus
    if (m.summary) item.summary = String(m.summary)
    if (m.description) item.description = String(m.description)
    if (m.fullDescription) item.fullDescription = String(m.fullDescription)
    if (m.saveError) item.saveError = String(m.saveError)
    if (m.saved) item.saved = serializeSaved(m.saved)
    // RAG 回答标记 + 扩展建议（非知识库内容，单独存放，不与来源卡片混用）
    if (m.ragAnswer) item.ragAnswer = true
    if (m.expansion) item.expansion = String(m.expansion)
    if (m.expansionLabel) item.expansionLabel = String(m.expansionLabel)
    if (Array.isArray(m.results) && m.results.length) item.results = trimResults(m.results)
    return item
  })
}

// 已入库状态只需保留能驱动按钮 / 卡片展示的字段
function serializeSaved(saved) {
  const out = {}
  const keys = ['resourceId', 'nodeId', 'workspaceId', 'platform', 'name', 'category', 'isP0',
    'topicId', 'articleId', 'fileType', 'fileName', 'fileUrl', 'storagePath', 'label', 'expansionOnly']
  if (saved?.appended) out.appended = true
  keys.forEach((k) => {
    const v = saved?.[k]
    if (v !== undefined && v !== null && v !== '') out[k] = v
  })
  if (saved?.searchText) out.searchText = String(saved.searchText).slice(0, MAX_TEXT_CHARS)
  if (saved?.segments) out.segments = { ...saved.segments }
  return out
}

// 来源卡片瘦身：只留渲染所需字段，摘要截断，避免历史把 localStorage 写满
function trimResults(results) {
  return results.slice(0, MAX_RESULTS).map((r) => {
    if (!r || typeof r !== 'object') return r
    const out = {}
    const keys = ['type', 'id', 'nodeId', 'articleId', 'topicId', 'stageId', 'title', 'category',
      'fileName', 'fileType', 'fileUrl', 'sourceType', 'temporary', 'previewUrl']
    keys.forEach((k) => {
      const v = r?.[k]
      if (v !== undefined && v !== null && v !== '') out[k] = v
    })
    if (r.summary) out.summary = String(r.summary).slice(0, MAX_SUMMARY_CHARS)
    return out
  })
}

// 反序列化：用条目级缩略图 / 已入库文件地址回填图片消息
export function hydrateMessages(messages, item = {}) {
  return (Array.isArray(messages) ? messages : []).map((m) => {
    const next = { ...m }
    delete next.hasImage
    if (m.hasImage) {
      next.imageThumbnail = item.thumbnail || ''
      next.imageUrl = item.imageUrl || ''
      next.fileName = m.fileName || item.imageName || item.title || '图片'
      next.fileType = m.fileType || item.imageType || 'image/png'
    }
    return next
  })
}

// 图片条目上的「已存入」摘要（历史列表展示用）
export function buildSavedSummary(messages) {
  const list = Array.isArray(messages) ? messages : []
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const saved = list[i]?.saved
    if (saved) return { saved: true, label: saved.label || '', imageUrl: saved.fileUrl || '' }
  }
  return { saved: false, label: '', imageUrl: '' }
}
