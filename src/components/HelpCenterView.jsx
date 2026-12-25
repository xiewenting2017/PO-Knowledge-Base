import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BookIcon, ChevronRightIcon } from './Icons'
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
const HELP_VIDEO_MAX_MB = 100

function fileExt(name) {
  const s = String(name || '')
  const idx = s.lastIndexOf('.')
  return idx >= 0 ? s.slice(idx + 1).toLowerCase() : ''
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
  const isAdmin = user?.role === 'admin'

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
  // 新增帮助模块弹窗（仅管理员）
  const [newOpen, setNewOpen] = useState(false)
  const [newForm, setNewForm] = useState({ title: '', desc: '', sortOrder: 0, isPublished: true })
  const [newError, setNewError] = useState('')
  const [newSaving, setNewSaving] = useState(false)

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
    }))
    if (editing) editing.items.forEach((it) => {
      collect(it.image?.src)
      collect(it.video?.url)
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
    if (id === active?.id) return
    routerNavigate(`/help?module=${id}`, { replace: true })
  }

  const openEdit = () => {
    if (!isAdmin || !active) return
    setEditError('')
    setUploadErrors({})
    setUploadingKey('')
    setUploadPct(0)
    setEditing(toDraft(active))
  }

  const closeEdit = () => {
    if (saving || uploadingKey) return
    setEditing(null)
    setEditError('')
    setUploadErrors({})
  }

  const openNewModule = () => {
    if (!isAdmin) return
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
      setUploadingKey('')
      setUploadPct(0)
      setEditing(toDraft(nextModule))
    } catch (e) {
      setNewError(`新增失败：${e?.message || '请稍后重试'}`)
    } finally {
      setNewSaving(false)
    }
  }

  // 管理员本地上传帮助媒体：前端先校验格式/大小，上传失败仅提示错误、保留表单全部内容
  const handleUpload = async (idx, kind, file) => {
    const key = `${idx}-${kind}`
    if (!file || uploadingKey) return
    const ext = fileExt(file.name)
    if (kind === 'image') {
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
    }
    setUploadErrors((m) => ({ ...m, [key]: '' }))
    setUploadingKey(key)
    setUploadPct(0)
    try {
      const res = await uploadHelpMedia(file, { kind, onProgress: (p) => setUploadPct(p) })
      rememberSigned(res.path, res.signedUrl)
      setEditing((d) => {
        if (!d) return d
        return {
          ...d,
          items: d.items.map((it, i) => {
            if (i !== idx) return it
            return kind === 'image'
              ? { ...it, image: { ...it.image, src: res.path } }
              : { ...it, video: { ...it.video, url: res.path } }
          }),
        }
      })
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

      {/* 保存 / 撤销提示 */}
      {notice && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-2.5">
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

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* 左侧模块导航 */}
        <nav className="h-fit rounded-2xl border border-gray-200 bg-white p-2">
          {modules.map((m) => {
            const selected = m.id === active.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => selectModule(m.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  selected
                    ? 'bg-blue-50 font-medium text-blue-600'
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
          {isAdmin && (
            <button
              type="button"
              onClick={openNewModule}
              className="mt-1 flex w-full items-center justify-center rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs font-medium text-gray-500 transition hover:border-blue-300 hover:text-blue-600"
            >
              + 新增帮助模块
            </button>
          )}
        </nav>

        {/* 右侧内容区 */}
        <div className="min-w-0">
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
                {active.desc && <p className="mt-1 text-xs leading-relaxed text-gray-600">{active.desc}</p>}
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
            {active.items.map((item, idx) => (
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
                  <ol className="mt-3 space-y-2">
                    {item.steps.map((step, i) => (
                      <li key={i} className="flex gap-2.5 text-xs leading-relaxed text-gray-600">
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
                          <video
                            src={mediaView(item.video.url).url}
                            poster={item.video.poster || undefined}
                            controls
                            className="w-full rounded-xl border border-gray-200 bg-black"
                          />
                        ) : (
                          <iframe
                            src={mediaView(item.video.url).url}
                            title={item.video.caption || item.title}
                            allowFullScreen
                            className="aspect-video w-full rounded-xl border border-gray-200 bg-black"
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

                {/* 常见问题 */}
                {item.faqs?.length > 0 && (
                  <div className="mt-4 border-t border-gray-100 pt-3">
                    <div className="text-xs font-semibold text-gray-700">常见问题</div>
                    <div className="mt-2 space-y-2">
                      {item.faqs.map((faq, i) => (
                        <div key={i} className="rounded-lg bg-gray-50 px-3 py-2">
                          <p className="text-xs font-medium text-gray-700">{faq.q}</p>
                          <p className="mt-1 text-xs leading-relaxed text-gray-500">{faq.a}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      </div>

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
                            }}
                            className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-500 transition hover:bg-red-50 disabled:opacity-50"
                          >
                            删除
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-gray-400">支持 mp4/webm，≤{HELP_VIDEO_MAX_MB}MB，不做转码；也可手动粘贴外部链接</p>
                      {uploadErrors[`${idx}-video`] && (
                        <p className="mt-1 text-[11px] text-red-500">{uploadErrors[`${idx}-video`]}</p>
                      )}
                      {item.video?.url ? (
                        mediaSrc(item.video.url) && (toHelpStoragePath(item.video.url) || isDirectVideoUrl(item.video.url)) && (
                          <video
                            src={mediaSrc(item.video.url)}
                            controls
                            className="mt-2 max-h-32 rounded-lg border border-gray-200 bg-black"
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
