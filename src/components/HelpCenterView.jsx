import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BookIcon, ChevronRightIcon } from './Icons'
import SearchClearButton from './SearchClearButton'
import {
  normalizeHelpItem,
  helpRowToModule,
  resolveHelpModules,
} from '../helpContent'
import { fetchHelpArticles, fetchAdminHelpArticles, saveHelpArticle, deleteHelpArticle } from '../lib/supabase'
import { getSignedFileUrl, uploadHelpMedia } from '../services/fileService'
import { useConfirm } from '../store/confirmStore'

// 撤销快照：仅保留最近一次保存前的旧版本，10 分钟有效
const UNDO_KEY = 'kb_help_edit_undo'
const UNDO_TTL = 10 * 60 * 1000

function readUndo() {
  try {
    const raw = sessionStorage.getItem(UNDO_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!data?.module || !data?.ts || Date.now() - Number(data.ts) > UNDO_TTL) {
      sessionStorage.removeItem(UNDO_KEY)
      return null
    }
    return data
  } catch {
    return null
  }
}

function writeUndo(module) {
  try {
    sessionStorage.setItem(UNDO_KEY, JSON.stringify({ ts: Date.now(), module }))
  } catch { /* 忽略：隐私模式不可写 */ }
}

function clearUndo() {
  try { sessionStorage.removeItem(UNDO_KEY) } catch { /* 忽略 */ }
}

// 帮助中心顶部搜索：按标题、步骤、说明、常见问题匹配
function matchKeyword(text, kw) {
  return String(text || '').toLowerCase().includes(kw)
}

function itemMatchesKeyword(item, kw) {
  if (!kw) return true
  return (
    matchKeyword(item?.title, kw) ||
    (item?.steps || []).some((s) => matchKeyword(s, kw)) ||
    matchKeyword(item?.image?.caption, kw) ||
    matchKeyword(item?.video?.caption, kw) ||
    matchKeyword(item?.video?.duration, kw) ||
    (item?.faqs || []).some((f) => matchKeyword(f?.q, kw) || matchKeyword(f?.a, kw))
  )
}

function moduleMatchesKeyword(m, kw) {
  if (!kw) return true
  return (
    matchKeyword(m?.title, kw) ||
    matchKeyword(m?.desc, kw) ||
    (m?.items || []).some((it) => itemMatchesKeyword(it, kw))
  )
}

// 视频：直链（.mp4/.webm/.ogg/.mov）用 video 播放，其余链接按嵌入地址用 iframe；不做文件上传
function isDirectVideoUrl(url) {
  return /\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(url || '')
}

// 本地上传限制（与后端 /api/admin/help/upload 保持一致）
const HELP_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
const HELP_VIDEO_ACCEPT = '.mp4,.webm,video/mp4,video/webm'
const HELP_IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp']
const HELP_VIDEO_EXTS = ['mp4', 'webm']
const HELP_IMAGE_MAX_MB = 10
const HELP_VIDEO_MAX_MB = 50
// 分辨率建议值：超过时仅提示，不拦截上传
const HELP_VIDEO_RECOMMEND_WIDTH = 1280
const HELP_VIDEO_RECOMMEND_HEIGHT = 720
// 时长硬上限：3 分钟
const HELP_VIDEO_MAX_DURATION_SEC = 180
// 点击播放后等待就绪的最长时间，超时提示重试
const VIDEO_READY_TIMEOUT_MS = 12000

function fileExt(name) {
  const s = String(name || '')
  const idx = s.lastIndexOf('.')
  return idx >= 0 ? s.slice(idx + 1).toLowerCase() : ''
}

// 上传前读取本地视频元数据（分辨率 + 时长）；失败返回 null
function probeVideoMeta(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    let done = false
    const finish = (val) => {
      if (done) return
      done = true
      clearTimeout(timer)
      v.removeAttribute('src')
      try { v.load() } catch { /* 忽略 */ }
      URL.revokeObjectURL(url)
      resolve(val)
    }
    const timer = setTimeout(() => finish(null), 5000)
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => finish({
      width: v.videoWidth,
      height: v.videoHeight,
      duration: Number.isFinite(Number(v.duration)) ? Number(v.duration) : 0,
    })
    v.onerror = () => finish(null)
    v.src = url
  })
}

// 从 video 元素绘制当前帧到 canvas；尺寸非法时返回 null
function drawVideoFrame(video, maxWidth = 640) {
  const w = video?.videoWidth || 0
  const h = video?.videoHeight || 0
  if (!w || !h) return null
  const scale = Math.min(1, maxWidth / w)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas
}

// 截取视频首帧：支持本地 File（上传时）或远程地址（首次展示兜底），失败返回空字符串
function captureVideoFirstFrame(source, { isFile = false, timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    if (!source) return resolve('')
    const video = document.createElement('video')
    let objectUrl = ''
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { video.removeAttribute('src'); video.load() } catch { /* 忽略 */ }
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      resolve(value)
    }
    const timer = setTimeout(() => finish(''), timeoutMs)
    const grab = () => {
      try {
        const canvas = drawVideoFrame(video)
        finish(canvas ? canvas.toDataURL('image/jpeg', 0.82) : '')
      } catch {
        finish('')
      }
    }
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.onloadeddata = () => {
      if (video.readyState >= 2) grab()
    }
    video.onloadedmetadata = () => {
      if (video.readyState >= 2) return
      try {
        video.currentTime = Math.min(0.1, (Number(video.duration) || 0.2) / 2)
      } catch {
        grab()
      }
    }
    video.onseeked = grab
    video.onerror = () => finish('')
    if (isFile) {
      objectUrl = URL.createObjectURL(source)
      video.src = objectUrl
    } else {
      // 远程地址需 CORS 允许才能绘制，不满足时会走 onerror / toDataURL 异常兜底
      video.crossOrigin = 'anonymous'
      video.src = String(source)
    }
  })
}

// dataURL → Blob，用于把截取的首帧转成可上传的图片文件
function dataUrlToBlob(dataUrl) {
  const [head, body] = String(dataUrl || '').split(',')
  const mime = /data:([^;]+)/.exec(head || '')?.[1] || 'image/jpeg'
  const bin = atob(body || '')
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

// 首次展示时截取的第一帧按视频地址缓存（'' 表示已尝试且失败），避免重复解码
const videoFirstFrameCache = new Map()

// 帮助中心视频播放器：未点击时不挂载 video（不预下载），点击后才加载并展示加载中 / 失败重试
function HelpVideoPlayer({ src, poster, title, className = '', compact = false, onRequestUrl }) {
  const videoRef = useRef(null)
  const timerRef = useRef(null)
  const [started, setStarted] = useState(false)
  const [status, setStatus] = useState('idle') // idle | loading | ready | error
  const [currentSrc, setCurrentSrc] = useState(src || '')
  const [attempt, setAttempt] = useState(0)
  const [framePoster, setFramePoster] = useState(() => (src ? videoFirstFrameCache.get(src) || '' : ''))

  useEffect(() => {
    setCurrentSrc(src || '')
    setFramePoster(src ? videoFirstFrameCache.get(src) || '' : '')
  }, [src])
  useEffect(() => () => clearTimeout(timerRef.current), [])

  // 没有 poster 时展示前截取第一帧；截取失败保持空，由浅色渐变占位兜底
  useEffect(() => {
    if (started || poster || framePoster || !currentSrc) return
    if (videoFirstFrameCache.has(currentSrc)) {
      const cached = videoFirstFrameCache.get(currentSrc)
      if (cached) setFramePoster(cached)
      return
    }
    videoFirstFrameCache.set(currentSrc, '')
    let alive = true
    captureVideoFirstFrame(currentSrc)
      .then((frame) => {
        if (!frame) return
        videoFirstFrameCache.set(currentSrc, frame)
        if (alive) setFramePoster(frame)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [started, poster, framePoster, currentSrc])

  const armTimeout = () => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      setStatus((s) => (s === 'loading' ? 'error' : s))
    }, VIDEO_READY_TIMEOUT_MS)
  }

  const start = () => {
    if (!currentSrc) return
    clearTimeout(timerRef.current)
    setStarted(true)
    setStatus('loading')
    armTimeout()
  }

  const handleReady = () => {
    clearTimeout(timerRef.current)
    setStatus('ready')
    try { videoRef.current?.play?.().catch(() => {}) } catch { /* 忽略 */ }
  }

  const handleError = () => {
    clearTimeout(timerRef.current)
    setStatus('error')
  }

  const retry = async () => {
    clearTimeout(timerRef.current)
    setStatus('loading')
    setAttempt((a) => a + 1)
    armTimeout()
    if (typeof onRequestUrl === 'function') {
      try {
        const fresh = await onRequestUrl()
        if (fresh) setCurrentSrc(fresh)
      } catch { /* 保留当前地址，等待超时提示 */ }
    }
  }

  const cover = poster || framePoster

  if (!started) {
    return (
      <button
        type="button"
        onClick={start}
        title={title || '播放视频'}
        aria-label={title || '播放视频'}
        className={`group relative block overflow-hidden ${className}`}
      >
        {cover ? (
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="block h-full w-full bg-gradient-to-br from-blue-50 via-white to-slate-100" />
        )}
        <span
          className={`absolute inset-0 flex flex-col items-center justify-center transition ${
            cover ? 'bg-slate-900/20 group-hover:bg-slate-900/35' : 'bg-transparent'
          }`}
        >
          <span
            className={`flex items-center justify-center rounded-full shadow ${
              compact ? 'h-8 w-8' : 'h-10 w-10'
            } ${cover ? 'bg-white/90 text-blue-600' : 'bg-blue-600 text-white'}`}
          >
            <svg viewBox="0 0 24 24" className={`ml-0.5 fill-current ${compact ? 'h-4 w-4' : 'h-5 w-5'}`} aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
          <span className={`mt-1.5 text-[11px] ${cover ? 'text-white/90' : 'text-slate-500'}`}>
            点击播放视频
          </span>
        </span>
      </button>
    )
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <video
        key={attempt}
        ref={videoRef}
        src={currentSrc}
        poster={cover || undefined}
        preload="metadata"
        playsInline
        autoPlay
        controls
        onCanPlay={handleReady}
        onLoadedData={handleReady}
        onError={handleError}
        className="h-full w-full bg-slate-900 object-contain"
      />
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">
          视频加载中…
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70">
          <button
            type="button"
            onClick={retry}
            className="rounded-lg bg-white/90 px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-white"
          >
            加载失败，点击重试
          </button>
        </div>
      )}
    </div>
  )
}

// 帮助中心自存媒体（help/ 前缀）需换签名地址后展示；外部 http(s) 链接直接使用
function toHelpStoragePath(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (raw.startsWith('help/')) return raw
  if (raw.startsWith('/storage/attachments/help/')) return raw.slice('/storage/attachments/'.length)
  return ''
}

// 仅管理员编辑：返回可编辑草稿（深拷贝，避免输入时污染只读列表）
function toDraft(mod) {
  return {
    id: mod.id,
    title: mod.title || '',
    desc: mod.desc || '',
    items: (mod.items || []).map((it, i) => normalizeHelpItem(it, `${mod.id}-${i}`)),
    sortOrder: mod.sortOrder || 0,
    mediaUrl: mod.mediaUrl || '',
    isPublished: mod.isPublished !== false,
  }
}

function draftToPayload(draft) {
  const items = (draft.items || []).map((it, i) => {
    const steps = (it.steps || []).map((s) => String(s || '').trim()).filter(Boolean)
    const faqs = (it.faqs || [])
      .map((f) => ({ q: String(f.q || '').trim(), a: String(f.a || '').trim() }))
      .filter((f) => f.q || f.a)
    return {
      id: it.id || `${draft.id}-${i}`,
      title: String(it.title || '').trim(),
      steps,
      image: {
        src: String(it.image?.src || '').trim(),
        alt: String(it.image?.alt || '').trim(),
        caption: String(it.image?.caption || '').trim(),
      },
      video: {
        url: String(it.video?.url || '').trim(),
        poster: String(it.video?.poster || '').trim(),
        duration: String(it.video?.duration || '').trim(),
        caption: String(it.video?.caption || '').trim(),
      },
      faqs,
      sort: Number.isFinite(Number(it.sort)) ? Math.trunc(Number(it.sort)) : 0,
    }
  })
  // 模块级媒体字段镜像首个条目，便于后续按列查询
  const first = items[0] || {}
  return {
    module_key: draft.id,
    title: String(draft.title || '').trim(),
    content: { desc: String(draft.desc || '').trim(), items },
    media_url: draft.mediaUrl || '',
    screenshot_url: first.image?.src || '',
    video_url: first.video?.url || '',
    poster_url: first.video?.poster || '',
    video_caption: first.video?.caption || '',
    video_duration: first.video?.duration || '',
    sort_order: Number.isFinite(Number(draft.sortOrder)) ? Math.trunc(Number(draft.sortOrder)) : 0,
    is_published: draft.isPublished !== false,
  }
}

// 帮助中心页面：左侧按模块导航，右侧展示条目的文字步骤 / 截图 / 短视频 / 常见问题
// - 所有登录用户只读；仅 role=admin 显示「编辑」，保存走 /api/admin/help/articles（后端 requireAdmin）
// - 内容以 kb_help_articles 表为准，接口失败 / 表为空时回退静态 HELP_MODULES
export default function HelpCenterView({ user } = {}) {
  const location = useLocation()
  const routerNavigate = useNavigate()
  const confirm = useConfirm()
  const isAdmin = user?.role === 'super_admin'

  const [modules, setModules] = useState(() => resolveHelpModules(null))
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [notice, setNotice] = useState(null)
  const [undoSnap, setUndoSnap] = useState(() => readUndo())
  // 帮助中心自存媒体（help/ 前缀）的短期签名地址缓存：path -> signedUrl
  const [signedUrls, setSignedUrls] = useState({})
  const signedRef = useRef(new Map())
  const pendingRef = useRef(new Set())
  // 上传状态：仅允许单个文件上传中，按「条目下标-kind」定位进度与错误
  const [uploadingKey, setUploadingKey] = useState('')
  const [uploadPct, setUploadPct] = useState(0)
  const [uploadErrors, setUploadErrors] = useState({})
  // 非阻断上传提示（如分辨率超过建议 720p）
  const [uploadWarnings, setUploadWarnings] = useState({})
  // 新增帮助模块弹窗（仅管理员）
  const [newOpen, setNewOpen] = useState(false)
  const [newForm, setNewForm] = useState({ title: '', desc: '', sortOrder: 0, isPublished: true })
  const [newError, setNewError] = useState('')
  const [newSaving, setNewSaving] = useState(false)
  // 窄屏（< lg）模块导航抽屉开关
  const [navOpen, setNavOpen] = useState(false)
  // 顶部搜索关键词
  const [query, setQuery] = useState('')
  const keyword = query.trim().toLowerCase()
  // 常见问题折叠状态：key 为「条目 id-下标」，默认全部收起
  const [openFaqs, setOpenFaqs] = useState({})
  const toggleFaq = (key) => setOpenFaqs((m) => ({ ...m, [key]: !m[key] }))

  const rememberSigned = (path, signedUrl) => {
    if (!path || !signedUrl) return
    signedRef.current.set(path, signedUrl)
    setSignedUrls((m) => (m[path] === signedUrl ? m : { ...m, [path]: signedUrl }))
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        // 管理员读取全部模块（含未发布），普通用户仅读取已发布模块
        const rows = await (isAdmin ? fetchAdminHelpArticles() : fetchHelpArticles())
        if (alive && Array.isArray(rows) && rows.length > 0) setModules(resolveHelpModules(rows))
      } catch (e) {
        console.warn('[HelpCenter] 加载在线帮助失败，使用本地兜底内容:', e?.message || e)
      }
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(t)
  }, [notice])

  // 解析帮助媒体（help/ 前缀）的签名地址：只读展示与编辑弹窗预览共用
  useEffect(() => {
    const paths = new Set()
    const collect = (value) => {
      const p = toHelpStoragePath(value)
      if (p) paths.add(p)
    }
    modules.forEach((m) => (m.items || []).forEach((it) => {
      collect(it.image?.src)
      collect(it.video?.url)
      collect(it.video?.poster)
    }))
    if (editing) editing.items.forEach((it) => {
      collect(it.image?.src)
      collect(it.video?.url)
      collect(it.video?.poster)
    })
    paths.forEach((p) => {
      if (signedRef.current.has(p) || pendingRef.current.has(p)) return
      pendingRef.current.add(p)
      getSignedFileUrl(p)
        .then((url) => {
          signedRef.current.set(p, url)
          setSignedUrls((m) => ({ ...m, [p]: url }))
        })
        .catch((e) => {
          console.warn('[HelpCenter] 解析帮助媒体地址失败:', p, e?.message || e)
          signedRef.current.set(p, '__ERR__')
          setSignedUrls((m) => ({ ...m, [p]: '__ERR__' }))
        })
        .finally(() => pendingRef.current.delete(p))
    })
  }, [modules, editing])

  // 展示用地址：help/ 前缀取签名地址（加载中 pending=true），外部链接原样返回
  const mediaView = (value) => {
    const raw = String(value || '').trim()
    if (!raw) return { url: '', pending: false }
    const p = toHelpStoragePath(raw)
    if (!p) return { url: raw, pending: false }
    const cached = signedUrls[p] ?? signedRef.current.get(p) ?? ''
    if (cached === '__ERR__') return { url: '', pending: false }
    return { url: cached, pending: !cached }
  }
  const mediaSrc = (value) => mediaView(value).url

  const params = new URLSearchParams(location.search || '')
  const activeId = params.get('module')
  const active = modules.find((m) => m.id === activeId) || modules[0]

  const selectModule = (id) => {
    setNavOpen(false)
    if (id === active?.id) return
    routerNavigate(`/help?module=${id}`, { replace: true })
  }

  const openEdit = () => {
    if (!isAdmin || !active) return
    setEditError('')
    setUploadErrors({})
    setUploadWarnings({})
    setUploadingKey('')
    setUploadPct(0)
    setEditing(toDraft(active))
  }

  const closeEdit = () => {
    if (saving || uploadingKey) return
    setEditing(null)
    setEditError('')
    setUploadErrors({})
    setUploadWarnings({})
  }

  const openNewModule = () => {
    if (!isAdmin) return
    setNavOpen(false)
    const maxOrder = modules.reduce((max, m) => Math.max(max, Number(m.sortOrder) || 0), -1)
    setNewForm({ title: '', desc: '', sortOrder: maxOrder + 1, isPublished: true })
    setNewError('')
    setNewOpen(true)
  }

  const closeNewModule = () => {
    if (newSaving) return
    setNewOpen(false)
    setNewError('')
  }

  // 新增帮助模块：自动生成 module_key，保存成功后进入列表并自动打开编辑弹窗继续维护条目
  const submitNewModule = async () => {
    if (newSaving) return
    const title = String(newForm.title || '').trim()
    if (!title) return setNewError('模块名称不能为空')
    if (title.length > 80) return setNewError('模块名称不能超过 80 字')
    setNewSaving(true)
    setNewError('')
    try {
      const moduleKey = `custom-${Date.now().toString(36)}`
      const payload = {
        module_key: moduleKey,
        title,
        content: { desc: String(newForm.desc || '').trim(), items: [] },
        media_url: '',
        screenshot_url: '',
        video_url: '',
        poster_url: '',
        video_caption: '',
        video_duration: '',
        sort_order: Number.isFinite(Number(newForm.sortOrder)) ? Math.trunc(Number(newForm.sortOrder)) : 0,
        is_published: newForm.isPublished !== false,
      }
      const saved = await saveHelpArticle(payload)
      const nextModule = helpRowToModule(saved || payload)
      setModules((list) => [...list.filter((m) => m.id !== moduleKey), nextModule].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)))
      setNewOpen(false)
      routerNavigate(`/help?module=${moduleKey}`, { replace: true })
      setNotice({ text: `已新增帮助模块「${title}」，可继续添加帮助条目` })
      setEditError('')
      setUploadErrors({})
      setUploadWarnings({})
      setUploadingKey('')
      setUploadPct(0)
      setEditing(toDraft(nextModule))
    } catch (e) {
      setNewError(`新增失败：${e?.message || '请稍后重试'}`)
    } finally {
      setNewSaving(false)
    }
  }

  // 管理员本地上传帮助媒体：硬限制格式/大小/时长，分辨率仅作建议提示，上传失败保留表单内容
  const handleUpload = async (idx, kind, file) => {
    const key = `${idx}-${kind}`
    if (!file || uploadingKey) return
    const ext = fileExt(file.name)
    if (kind === 'image' || kind === 'poster') {
      if (!HELP_IMAGE_EXTS.includes(ext)) {
        setUploadErrors((m) => ({ ...m, [key]: '仅支持 jpg/png/webp 图片' }))
        return
      }
      if (file.size > HELP_IMAGE_MAX_MB * 1024 * 1024) {
        setUploadErrors((m) => ({ ...m, [key]: `图片不能超过 ${HELP_IMAGE_MAX_MB}MB，请压缩后重试` }))
        return
      }
    } else {
      if (!HELP_VIDEO_EXTS.includes(ext)) {
        setUploadErrors((m) => ({ ...m, [key]: '仅支持 mp4/webm 视频' }))
        return
      }
      if (file.size > HELP_VIDEO_MAX_MB * 1024 * 1024) {
        setUploadErrors((m) => ({ ...m, [key]: `视频不能超过 ${HELP_VIDEO_MAX_MB}MB，请压缩后重试` }))
        return
      }
      const meta = await probeVideoMeta(file)
      if (!meta || !meta.width || !meta.height) {
        setUploadErrors((m) => ({ ...m, [key]: '无法读取视频信息，请确认文件为可正常播放的 mp4/webm' }))
        return
      }
      if (meta.duration > HELP_VIDEO_MAX_DURATION_SEC) {
        const m = Math.floor(meta.duration / 60)
        const s = Math.round(meta.duration % 60)
        setUploadErrors((m) => ({ ...m, [key]: `视频时长不能超过 3 分钟（当前 ${m} 分 ${s} 秒），请裁剪后重试` }))
        return
      }
      const overRecommended = Math.max(meta.width, meta.height) > HELP_VIDEO_RECOMMEND_WIDTH
        || Math.min(meta.width, meta.height) > HELP_VIDEO_RECOMMEND_HEIGHT
      setUploadWarnings((m) => ({
        ...m,
        [key]: overRecommended
          ? `当前 ${meta.width}×${meta.height} 超过 720p，建议压缩到 720p 以减少加载时间（已允许继续上传）`
          : '',
      }))
    }
    setUploadErrors((m) => ({ ...m, [key]: '' }))
    setUploadingKey(key)
    setUploadPct(0)
    const needAutoPoster = kind === 'video' && !String(editing?.items?.[idx]?.video?.poster || '').trim()
    try {
      const res = await uploadHelpMedia(file, { kind: kind === 'poster' ? 'image' : kind, onProgress: (p) => setUploadPct(p) })
      rememberSigned(res.path, res.signedUrl)
      setEditing((d) => {
        if (!d) return d
        return {
          ...d,
          items: d.items.map((it, i) => {
            if (i !== idx) return it
            if (kind === 'image') return { ...it, image: { ...it.image, src: res.path } }
            if (kind === 'poster') return { ...it, video: { ...it.video, poster: res.path } }
            return { ...it, video: { ...it.video, url: res.path } }
          }),
        }
      })
      // 视频上传成功后若尚未设置封面，自动截取第一帧作为封面图并上传；失败则静默降级为浅色占位
      if (needAutoPoster) {
        try {
          const frame = await captureVideoFirstFrame(file, { isFile: true })
          if (frame) {
            const posterFile = new File([dataUrlToBlob(frame)], `help-poster-${Date.now()}.jpg`, { type: 'image/jpeg' })
            const posterRes = await uploadHelpMedia(posterFile, { kind: 'image' })
            rememberSigned(posterRes.path, posterRes.signedUrl)
            setEditing((d) => {
              if (!d) return d
              return {
                ...d,
                items: d.items.map((it, i) => {
                  if (i !== idx || String(it.video?.poster || '').trim()) return it
                  return { ...it, video: { ...it.video, poster: posterRes.path } }
                }),
              }
            })
          }
        } catch (frameErr) {
          console.warn('[HelpCenter] 自动截取视频首帧失败，保留浅色占位:', frameErr?.message || frameErr)
        }
      }
    } catch (e) {
      setUploadErrors((m) => ({ ...m, [key]: e?.message || '上传失败，请重试' }))
    } finally {
      setUploadingKey('')
      setUploadPct(0)
    }
  }

  const updateDraftItem = (idx, patch) => {
    setEditing((d) => (d ? { ...d, items: d.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) } : d))
  }

  const addDraftItem = () => {
    setEditing((d) => {
      if (!d) return d
      const maxSort = d.items.reduce((max, it) => Math.max(max, Number(it.sort) || 0), 0)
      return {
        ...d,
        items: [
          ...d.items,
          normalizeHelpItem({ title: '新条目', steps: [''], image: {}, video: {}, faqs: [], sort: maxSort + 1 }, `${d.id}-${Date.now()}`),
        ],
      }
    })
  }

  const removeDraftItem = (idx) => {
    setEditing((d) => (d ? { ...d, items: d.items.filter((_, i) => i !== idx) } : d))
  }

  // 查看态直接删除条目：二次确认后立即保存模块（保留撤销快照）
  const handleDeleteItem = async (idx) => {
    if (!isAdmin || !active || saving || uploadingKey) return
    const item = active.items?.[idx]
    if (!item) return
    const itemName = item.title || '未命名条目'
    const ok = await confirm({
      title: '删除帮助条目',
      desc: `确定删除条目「${itemName}」？删除后立即生效，可通过「撤销本次修改」恢复。`,
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok) return
    const prev = active
    const draft = toDraft(active)
    draft.items = draft.items.filter((_, i) => i !== idx)
    const payload = draftToPayload(draft)
    setSaving(true)
    try {
      const saved = await saveHelpArticle(payload)
      const nextModule = saved ? helpRowToModule(saved) : { ...active, ...draft }
      setModules((list) =>
        list
          .map((m) => (m.id === payload.module_key ? nextModule : m))
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
      )
      const snap = { ts: Date.now(), module: prev }
      writeUndo(prev)
      setUndoSnap(snap)
      setNotice({ text: `已删除条目「${itemName}」` })
    } catch (e) {
      setNotice({ text: `删除失败：${e?.message || '请稍后重试'}` })
    } finally {
      setSaving(false)
    }
  }

  // 删除整个帮助模块：二次确认后从数据库删除，并切到剩余的第一个模块
  const handleDeleteModule = async () => {
    if (!isAdmin || !active || saving || uploadingKey) return
    const name = active.title || '未命名模块'
    const ok = await confirm({
      title: '删除帮助模块',
      desc: `确定删除模块「${name}」及其中全部条目？删除后不可恢复。`,
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok) return
    setSaving(true)
    try {
      await deleteHelpArticle(active.id)
      const rest = modules.filter((m) => m.id !== active.id)
      setModules(rest)
      // 被删模块的撤销快照一并清理，避免误恢复
      const snap = readUndo()
      if (snap?.module?.id === active.id) {
        clearUndo()
        setUndoSnap(null)
      }
      setNotice({ text: `已删除帮助模块「${name}」` })
      if (rest.length > 0) routerNavigate(`/help?module=${rest[0].id}`, { replace: true })
      else routerNavigate('/help', { replace: true })
    } catch (e) {
      setNotice({ text: `删除失败：${e?.message || '请稍后重试'}` })
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    if (!editing || saving || uploadingKey) return
    const payload = draftToPayload(editing)
    if (!payload.title) return setEditError('模块标题不能为空')
    // 保存前保留旧版本快照（仅最近一次，10 分钟内可撤销）
    const prev = modules.find((m) => m.id === payload.module_key)
    setSaving(true)
    setEditError('')
    try {
      const saved = await saveHelpArticle(payload)
      const nextModule = saved ? helpRowToModule(saved) : { ...prev, ...editing }
      setModules((list) => list.map((m) => (m.id === payload.module_key ? nextModule : m)).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)))
      if (prev) {
        const snap = { ts: Date.now(), module: prev }
        writeUndo(prev)
        setUndoSnap(snap)
      }
      setEditing(null)
      setNotice({ text: `已保存「${payload.title}」，普通用户刷新后即可看到最新内容` })
    } catch (e) {
      setEditError(`保存失败：${e?.message || '请稍后重试'}`)
    } finally {
      setSaving(false)
    }
  }

  const handleUndo = async () => {
    if (saving) return
    const snap = readUndo() || undoSnap
    if (!snap?.module) return
    const old = snap.module
    setSaving(true)
    try {
      const saved = await saveHelpArticle({
        module_key: old.id,
        title: old.title,
        content: { desc: old.desc || '', items: old.items || [] },
        media_url: old.mediaUrl || '',
        screenshot_url: old.items?.[0]?.image?.src || '',
        video_url: old.items?.[0]?.video?.url || '',
        poster_url: old.items?.[0]?.video?.poster || '',
        video_caption: old.items?.[0]?.video?.caption || '',
        video_duration: old.items?.[0]?.video?.duration || '',
        sort_order: old.sortOrder || 0,
        is_published: old.isPublished !== false,
      })
      const nextModule = saved ? helpRowToModule(saved) : old
      setModules((list) => list.map((m) => (m.id === old.id ? nextModule : m)).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)))
      clearUndo()
      setUndoSnap(null)
      setNotice({ text: `已撤销「${old.title}」的最近一次修改` })
    } catch (e) {
      setNotice({ text: `撤销失败：${e?.message || '请稍后重试'}` })
    } finally {
      setSaving(false)
    }
  }

  // 左侧模块列表（不含底部新增按钮）：桌面固定导航与窄屏抽屉共用
  const renderModuleList = () => {
    const shownModules = keyword ? modules.filter((m) => moduleMatchesKeyword(m, keyword)) : modules
    if (shownModules.length === 0) {
      return <p className="px-3 py-4 text-center text-xs text-gray-400">未找到相关模块</p>
    }
    return (
      <>
        {shownModules.map((m) => {
          const selected = m.id === active.id
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => selectModule(m.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-3 text-left text-sm font-semibold transition ${
                selected
                  ? 'bg-blue-50 text-blue-600'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{m.title}</span>
              {isAdmin && m.isPublished === false && (
                <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-400">未发布</span>
              )}
              <ChevronRightIcon className={`h-4 w-4 shrink-0 ${selected ? 'text-blue-500' : 'text-gray-300'}`} />
            </button>
          )
        })}
      </>
    )
  }

  // 「+ 新增帮助模块」按钮：固定在左侧导航底部，不随模块列表滚动
  const addModuleButton = isAdmin ? (
    <button
      type="button"
      onClick={openNewModule}
      className="mt-1 flex w-full shrink-0 items-center justify-center rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-medium text-gray-500 transition hover:border-blue-300 hover:text-blue-600"
    >
      + 新增帮助模块
    </button>
  ) : null

  if (!active) {
    return (
      <div className="mt-2 pb-4">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
            <BookIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-xl font-bold text-gray-900">帮助中心</h2>
            <p className="mt-0.5 text-sm text-gray-500">按模块查看使用说明，各页面的「查看使用指南」都会定位到这里。</p>
          </div>
        </div>
        <div className="mt-5 rounded-2xl border border-gray-200 bg-white px-6 py-10 text-center text-sm text-gray-400">
          暂无帮助内容
        </div>
      </div>
    )
  }

  // 搜索时右侧只展示命中的条目；保留原始下标，避免删除条目时错位
  const keywordModuleHit = !!keyword && (matchKeyword(active.title, keyword) || matchKeyword(active.desc, keyword))
  const visibleItems = active.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !keyword || keywordModuleHit || itemMatchesKeyword(item, keyword))

  return (
    <div className="relative flex h-[calc(100dvh-66px-3rem)] flex-col overflow-hidden">
      {/* 顶部标题区（固定）：样式与颜色对齐 P0 自查顶部横幅 */}
      <div className="relative shrink-0 overflow-hidden rounded-3xl border-2 border-[#ffffff] bg-gradient-to-br from-blue-50 via-white to-blue-100/60 px-8 py-11 [box-shadow:0_0_28px_rgba(37,99,235,0.08)]">
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNavOpen(true)}
                className="shrink-0 rounded-lg border border-blue-100 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-blue-50 lg:hidden"
              >
                模块列表
              </button>
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-gray-900">帮助中心</h2>
            <p className="mt-1.5 text-sm text-gray-500">查找操作指南，快速解决使用中的常见问题。</p>
            <div className="mt-4 flex w-full max-w-[460px] items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 shadow-[0_4px_14px_rgba(37,99,235,0.08)]">
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-gray-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索问题，例如「图片」或「角色」"
                className="min-w-0 flex-1 bg-transparent text-sm text-gray-700 outline-none placeholder:text-gray-400"
              />
              {query && <SearchClearButton onClick={() => setQuery('')} />}
            </div>
          </div>
          {/* 右侧装饰：帮助中心专用插画 */}
          <div className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 md:block">
            <img src="/assets/images/help-art.png" alt="" className="h-[200px] w-auto opacity-90" />
          </div>
        </div>
      </div>

      {/* 保存 / 撤销提示 */}
      {notice && (
        <div className="mt-3 flex shrink-0 items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-2.5">
          <span className="text-xs text-blue-700">{notice.text}</span>
          <div className="flex shrink-0 items-center gap-2">
            {isAdmin && undoSnap && readUndo() && (
              <button
                type="button"
                onClick={handleUndo}
                disabled={saving}
                className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50 disabled:opacity-50"
              >
                {saving ? '处理中…' : '撤销本次修改'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs text-blue-400 transition hover:text-blue-600"
            >
              知道了
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 flex min-h-0 flex-1 gap-6">
        {/* 左侧模块导航：桌面固定宽度，列表独立滚动，新增按钮固定在底部；窄屏收进抽屉 */}
        <nav className="hidden w-[240px] shrink-0 flex-col overflow-hidden rounded-2xl bg-white p-2 lg:flex">
          <div className="scrollbar-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto">{renderModuleList()}</div>
          {addModuleButton}
        </nav>

        {/* 右侧帮助内容区：唯一主滚动区 */}
        <div className="scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto px-1 pb-6 pt-5 [scroll-padding-top:1.25rem] [scroll-padding-bottom:1.5rem]">
          <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-blue-100/50 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-gray-900">{active.title}</h3>
                  {isAdmin && active.isPublished === false && (
                    <span className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 text-[10px] text-gray-500 ring-1 ring-gray-200">
                      未发布（仅管理员可见）
                    </span>
                  )}
                </div>
                {active.desc && <p className="mt-1 text-sm leading-relaxed text-gray-600">{active.desc}</p>}
              </div>
              {isAdmin && (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={openEdit}
                    className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteModule}
                    disabled={saving}
                    className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-500 transition hover:bg-red-50 disabled:opacity-50"
                  >
                    删除模块
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-4">
            {keyword && visibleItems.length === 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-400">
                未找到相关内容，换个关键词试试
              </div>
            )}
            {visibleItems.map(({ item, index: idx }) => (
              <section key={item.id} className="rounded-2xl border border-gray-200 bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <h4 className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{item.title}</h4>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(idx)}
                      disabled={saving}
                      className="shrink-0 text-xs text-red-500 transition hover:text-red-600 disabled:opacity-50"
                    >
                      删除条目
                    </button>
                  )}
                </div>

                {/* 文字步骤 */}
                {item.steps?.length > 0 && (
                  <ol className="mt-4 space-y-3">
                    {item.steps.map((step, i) => (
                      <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-gray-600">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-[11px] font-semibold text-blue-600">
                          {i + 1}
                        </span>
                        <span className="pt-0.5">{step}</span>
                      </li>
                    ))}
                  </ol>
                )}

                {/* 截图区：有 src 展示图片（help/ 路径换签名地址），未填写时不展示占位 */}
                {item.image?.src && (
                  <div className="mt-4">
                    {mediaView(item.image.src).url ? (
                      <figure>
                        <img
                          src={mediaView(item.image.src).url}
                          alt={item.image.alt || item.title}
                          className="w-full rounded-xl border border-gray-200 object-contain"
                        />
                        {item.image.caption && (
                          <figcaption className="mt-1.5 text-center text-[11px] text-gray-400">{item.image.caption}</figcaption>
                        )}
                      </figure>
                    ) : (
                      <div className="flex items-center justify-center rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-4 py-8 text-xs text-gray-400">
                        {mediaView(item.image.src).pending ? '图片加载中…' : '图片加载失败，请检查链接或重新上传'}
                      </div>
                    )}
                  </div>
                )}

                {/* 短视频区：本地上传/直链（mp4/webm）用 video 播放，其它外部链接用 iframe 嵌入；未填写时不展示占位 */}
                {item.video?.url && (
                  <div className="mt-3">
                    {mediaView(item.video.url).url ? (
                      <figure>
                        {toHelpStoragePath(item.video.url) || isDirectVideoUrl(item.video.url) ? (
                          <HelpVideoPlayer
                            src={mediaView(item.video.url).url}
                            poster={item.video.poster ? mediaSrc(item.video.poster) : ''}
                            title={item.video.caption || item.title}
                            className="mx-auto aspect-video w-full max-w-[640px] rounded-xl border border-gray-200 bg-slate-900"
                            onRequestUrl={async () => {
                              const p = toHelpStoragePath(item.video.url)
                              if (!p) return mediaView(item.video.url).url
                              try {
                                const fresh = await getSignedFileUrl(p)
                                rememberSigned(p, fresh)
                                return fresh
                              } catch {
                                return mediaView(item.video.url).url
                              }
                            }}
                          />
                        ) : (
                          <iframe
                            src={mediaView(item.video.url).url}
                            title={item.video.caption || item.title}
                            allowFullScreen
                            className="mx-auto aspect-video w-full max-w-[640px] rounded-xl border border-gray-200 bg-slate-900"
                          />
                        )}
                        {(item.video.caption || item.video.duration) && (
                          <figcaption className="mt-1.5 text-center text-[11px] text-gray-400">
                            {item.video.caption}
                            {item.video.duration ? `${item.video.caption ? ' · ' : ''}${item.video.duration}` : ''}
                          </figcaption>
                        )}
                      </figure>
                    ) : (
                      <div className="flex items-center justify-center rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-4 py-3 text-xs text-gray-400">
                        {mediaView(item.video.url).pending ? '视频加载中…' : '视频加载失败，请检查链接或重新上传'}
                      </div>
                    )}
                  </div>
                )}

                {/* 常见问题：可折叠 FAQ 手风琴，默认只显示问题行 */}
                {item.faqs?.length > 0 && (
                  <div className="mt-5">
                    <div className="text-[15px] font-bold text-gray-900">常见问题</div>
                    <div className="mt-3 space-y-3">
                      {item.faqs.map((faq, i) => {
                        const key = `${item.id}-${i}`
                        const open = !!openFaqs[key]
                        return (
                          <div
                            key={key}
                            className="overflow-hidden rounded-xl border border-gray-200 bg-white transition hover:border-blue-200 hover:bg-blue-50/40"
                          >
                            <button
                              type="button"
                              onClick={() => toggleFaq(key)}
                              aria-expanded={open}
                              className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
                            >
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-50 text-[11px] font-bold text-blue-600">Q</span>
                              <span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{faq.q}</span>
                              <ChevronRightIcon className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-90' : ''}`} />
                            </button>
                            {open && (
                              <div className="border-t border-gray-100 py-3 pl-11 pr-4 text-[13px] leading-relaxed text-gray-500">
                                {faq.a}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      </div>

      {/* 窄屏模块导航抽屉 */}
      {navOpen && (
        <div className="absolute inset-0 z-30 flex lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setNavOpen(false)} />
          <nav className="relative z-10 flex h-full w-64 max-w-[80%] flex-col overflow-hidden rounded-r-2xl border-r border-gray-200 bg-white p-2 shadow-xl">
            <div className="flex shrink-0 items-center justify-between px-3 py-2">
              <span className="text-xs font-semibold text-gray-500">帮助模块</span>
              <button
                type="button"
                onClick={() => setNavOpen(false)}
                className="text-xs text-gray-400 transition hover:text-gray-600"
              >
                关闭
              </button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto">{renderModuleList()}</div>
            {addModuleButton}
          </nav>
        </div>
      )}

      {/* 管理员编辑弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={closeEdit}>
          <div
            className="flex max-h-[86vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <h3 className="text-base font-semibold text-gray-900">编辑帮助模块</h3>
              <button
                type="button"
                onClick={closeEdit}
                className="rounded-lg px-2 py-1 text-xs text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
              >
                关闭
              </button>
            </div>

            <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {editError && (
                <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">{editError}</div>
              )}

              <div>
                <label className="text-xs font-medium text-gray-600">模块标题</label>
                <input
                  type="text"
                  value={editing.title}
                  onChange={(e) => setEditing((d) => ({ ...d, title: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-gray-600">模块简介</label>
                <textarea
                  rows={2}
                  value={editing.desc}
                  onChange={(e) => setEditing((d) => ({ ...d, desc: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-gray-600">排序</label>
                  <input
                    type="number"
                    value={editing.sortOrder ?? 0}
                    onChange={(e) => setEditing((d) => ({ ...d, sortOrder: e.target.value === '' ? 0 : Number(e.target.value) }))}
                    className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600">是否发布</label>
                  <label className="mt-1.5 flex h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={editing.isPublished !== false}
                      onChange={(e) => setEditing((d) => ({ ...d, isPublished: e.target.checked }))}
                      className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs text-gray-600">{editing.isPublished !== false ? '已发布（所有用户可见）' : '未发布（仅管理员可见）'}</span>
                  </label>
                </div>
              </div>

              {editing.items.map((item, idx) => (
                <div key={item.id} className="rounded-xl border border-gray-200 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-gray-700">条目 {idx + 1}</span>
                      <label className="flex items-center gap-1 text-[11px] text-gray-400">
                        排序
                        <input
                          type="number"
                          value={item.sort ?? 0}
                          onChange={(e) => updateDraftItem(idx, { sort: e.target.value === '' ? 0 : Number(e.target.value) })}
                          className="w-16 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDraftItem(idx)}
                      className="text-xs text-red-500 transition hover:text-red-600"
                    >
                      删除条目
                    </button>
                  </div>

                  <div className="mt-3">
                    <label className="text-xs text-gray-500">条目标题</label>
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => updateDraftItem(idx, { title: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>

                  <div className="mt-3">
                    <label className="text-xs text-gray-500">文字步骤（每行一步）</label>
                    <textarea
                      rows={4}
                      value={(item.steps || []).join('\n')}
                      onChange={(e) => updateDraftItem(idx, { steps: e.target.value.split('\n') })}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs text-gray-500">截图链接</label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="text"
                          value={item.image?.src || ''}
                          onChange={(e) => updateDraftItem(idx, { image: { ...item.image, src: e.target.value } })}
                          placeholder="上传后自动回填，也可粘贴链接"
                          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                        <label
                          className={`shrink-0 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-50 ${
                            uploadingKey ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                          }`}
                        >
                          {uploadingKey === `${idx}-image` ? `上传中 ${uploadPct}%` : '上传图片'}
                          <input
                            type="file"
                            accept={HELP_IMAGE_ACCEPT}
                            className="hidden"
                            disabled={!!uploadingKey}
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              e.target.value = ''
                              if (f) handleUpload(idx, 'image', f)
                            }}
                          />
                        </label>
                      </div>
                      <p className="mt-1 text-[11px] text-gray-400">支持 jpg/png/webp，≤{HELP_IMAGE_MAX_MB}MB；也可手动粘贴外部链接</p>
                      {uploadErrors[`${idx}-image`] && (
                        <p className="mt-1 text-[11px] text-red-500">{uploadErrors[`${idx}-image`]}</p>
                      )}
                      {item.image?.src ? (
                        <div className="mt-2">
                          {mediaSrc(item.image.src) ? (
                            <img src={mediaSrc(item.image.src)} alt="" className="h-20 rounded-lg border border-gray-200 object-contain" />
                          ) : (
                            <span className="text-[11px] text-gray-400">图片预览加载中…</span>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 flex items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/60 px-4 py-4 text-xs text-gray-400">
                          截图待补充
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="text-xs text-gray-500">截图说明</label>
                      <input
                        type="text"
                        value={item.image?.caption || ''}
                        onChange={(e) => updateDraftItem(idx, { image: { ...item.image, caption: e.target.value } })}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs text-gray-500">视频链接（本地上传或 .mp4/.webm 直链 / 嵌入链接）</label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="text"
                          value={item.video?.url || ''}
                          onChange={(e) => updateDraftItem(idx, { video: { ...item.video, url: e.target.value } })}
                          placeholder="上传后自动回填，也可粘贴链接"
                          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                        <label
                          className={`shrink-0 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-50 ${
                            uploadingKey ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                          }`}
                        >
                          {uploadingKey === `${idx}-video` ? `上传中 ${uploadPct}%` : '上传视频'}
                          <input
                            type="file"
                            accept={HELP_VIDEO_ACCEPT}
                            className="hidden"
                            disabled={!!uploadingKey}
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              e.target.value = ''
                              if (f) handleUpload(idx, 'video', f)
                            }}
                          />
                        </label>
                        {item.video?.url && (
                          <button
                            type="button"
                            disabled={!!uploadingKey}
                            onClick={() => {
                              updateDraftItem(idx, { video: { ...item.video, url: '' } })
                              setUploadErrors((m) => ({ ...m, [`${idx}-video`]: '' }))
                              setUploadWarnings((m) => ({ ...m, [`${idx}-video`]: '' }))
                            }}
                            className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-500 transition hover:bg-red-50 disabled:opacity-50"
                          >
                            删除
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-gray-400">支持 mp4/webm，≤{HELP_VIDEO_MAX_MB}MB，时长 ≤3 分钟；建议 720p（超过仍可上传，但加载较慢）；也可手动粘贴外部链接</p>
                      {uploadErrors[`${idx}-video`] && (
                        <p className="mt-1 text-[11px] text-red-500">{uploadErrors[`${idx}-video`]}</p>
                      )}
                      {uploadWarnings[`${idx}-video`] && (
                        <p className="mt-1 text-[11px] text-amber-600">{uploadWarnings[`${idx}-video`]}</p>
                      )}
                      {item.video?.url ? (
                        mediaSrc(item.video.url) && (toHelpStoragePath(item.video.url) || isDirectVideoUrl(item.video.url)) && (
                          <HelpVideoPlayer
                            src={mediaSrc(item.video.url)}
                            poster={item.video.poster ? mediaSrc(item.video.poster) : ''}
                            title={item.video.caption || item.title}
                            compact
                            className="mt-2 h-24 w-40 rounded-lg border border-gray-200 bg-slate-100"
                          />
                        )
                      ) : (
                        <div className="mt-2 flex items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/60 px-4 py-3 text-xs text-gray-400">
                          短视频待补充
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="text-xs text-gray-500">视频时长</label>
                      <input
                        type="text"
                        value={item.video?.duration || ''}
                        onChange={(e) => updateDraftItem(idx, { video: { ...item.video, duration: e.target.value } })}
                        placeholder="如 01:20"
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  <div className="mt-3">
                    <label className="text-xs text-gray-500">视频封面图（poster_url，可选）</label>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        type="text"
                        value={item.video?.poster || ''}
                        onChange={(e) => updateDraftItem(idx, { video: { ...item.video, poster: e.target.value } })}
                        placeholder="上传封面或粘贴图片链接"
                        className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                      <label
                        className={`shrink-0 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-50 ${
                          uploadingKey ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                        }`}
                      >
                        {uploadingKey === `${idx}-poster` ? `上传中 ${uploadPct}%` : '上传封面'}
                        <input
                          type="file"
                          accept={HELP_IMAGE_ACCEPT}
                          className="hidden"
                          disabled={!!uploadingKey}
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            e.target.value = ''
                            if (f) handleUpload(idx, 'poster', f)
                          }}
                        />
                      </label>
                      {item.video?.poster && (
                        <button
                          type="button"
                          disabled={!!uploadingKey}
                          onClick={() => {
                            updateDraftItem(idx, { video: { ...item.video, poster: '' } })
                            setUploadErrors((m) => ({ ...m, [`${idx}-poster`]: '' }))
                          }}
                          className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-500 transition hover:bg-red-50 disabled:opacity-50"
                        >
                          删除
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-gray-400">建议 16:9 截图（jpg/png/webp，≤{HELP_IMAGE_MAX_MB}MB）；不填时自动截取视频首帧，截取失败显示浅色占位</p>
                    {uploadErrors[`${idx}-poster`] && (
                      <p className="mt-1 text-[11px] text-red-500">{uploadErrors[`${idx}-poster`]}</p>
                    )}
                  </div>

                  <div className="mt-3">
                    <label className="text-xs text-gray-500">视频说明</label>
                    <input
                      type="text"
                      value={item.video?.caption || ''}
                      onChange={(e) => updateDraftItem(idx, { video: { ...item.video, caption: e.target.value } })}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>

                  <div className="mt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500">常见问题</span>
                      <button
                        type="button"
                        onClick={() => updateDraftItem(idx, { faqs: [...(item.faqs || []), { q: '', a: '' }] })}
                        className="text-xs font-medium text-blue-600 transition hover:text-blue-800"
                      >
                        + 添加问题
                      </button>
                    </div>
                    <div className="mt-2 space-y-2">
                      {(item.faqs || []).map((faq, fi) => (
                        <div key={fi} className="rounded-lg bg-gray-50 p-2.5">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={faq.q}
                              onChange={(e) =>
                                updateDraftItem(idx, {
                                  faqs: item.faqs.map((f, i) => (i === fi ? { ...f, q: e.target.value } : f)),
                                })
                              }
                              placeholder="问题"
                              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                            />
                            <button
                              type="button"
                              onClick={() => updateDraftItem(idx, { faqs: item.faqs.filter((_, i) => i !== fi) })}
                              className="shrink-0 text-xs text-red-500 transition hover:text-red-600"
                            >
                              删除
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={faq.a}
                            onChange={(e) =>
                              updateDraftItem(idx, {
                                faqs: item.faqs.map((f, i) => (i === fi ? { ...f, a: e.target.value } : f)),
                              })
                            }
                            placeholder="回答"
                            className="mt-1.5 w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addDraftItem}
                className="w-full rounded-lg border border-dashed border-gray-300 py-2 text-xs font-medium text-gray-500 transition hover:border-blue-300 hover:text-blue-600"
              >
                + 新增条目
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
              <button
                type="button"
                onClick={closeEdit}
                disabled={saving || !!uploadingKey}
                className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !!uploadingKey}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? '保存中…' : uploadingKey ? '上传中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 管理员新增帮助模块弹窗 */}
      {isAdmin && newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={closeNewModule}>
          <div
            className="w-full max-w-lg rounded-xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <h3 className="text-base font-semibold text-gray-900">新增帮助模块</h3>
              <button
                type="button"
                onClick={closeNewModule}
                className="rounded-lg px-2 py-1 text-xs text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
              >
                关闭
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              {newError && (
                <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">{newError}</div>
              )}

              <div>
                <label className="text-xs font-medium text-gray-600">模块名称</label>
                <input
                  type="text"
                  value={newForm.title}
                  maxLength={80}
                  onChange={(e) => setNewForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="例如：回收站与恢复说明"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-gray-600">描述</label>
                <textarea
                  rows={2}
                  value={newForm.desc}
                  onChange={(e) => setNewForm((f) => ({ ...f, desc: e.target.value }))}
                  placeholder="简要说明该模块介绍的内容"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-gray-600">排序</label>
                  <input
                    type="number"
                    value={newForm.sortOrder}
                    onChange={(e) => setNewForm((f) => ({ ...f, sortOrder: e.target.value === '' ? 0 : Number(e.target.value) }))}
                    className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600">是否发布</label>
                  <label className="mt-1.5 flex h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={newForm.isPublished !== false}
                      onChange={(e) => setNewForm((f) => ({ ...f, isPublished: e.target.checked }))}
                      className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs text-gray-600">{newForm.isPublished !== false ? '已发布（所有用户可见）' : '未发布（仅管理员可见）'}</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
              <button
                type="button"
                onClick={closeNewModule}
                disabled={newSaving}
                className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={submitNewModule}
                disabled={newSaving}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {newSaving ? '创建中…' : '创建'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
