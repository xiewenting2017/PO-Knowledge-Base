import { useEffect, useState } from 'react'
import PageState from './PageState'
import TemplatePreview from './TemplatePreview'
import {
  adminListTemplates,
  adminCreateTemplate,
  adminUpdateTemplate,
  adminSetTemplateActive,
  adminDeleteTemplate,
} from '../lib/supabase'

// ============ 模板管理视图（仅 role=admin 可见） ============
// 列表：名称 / 行业 / 状态 / 是否推荐 / 排序 / 更新时间 / 操作
// 编辑：名称、描述、行业、目录树（含默认专题）、业务分类、检查项模块
// 删除：被工作区使用过 → 引导改为停用（不物理删除）；未使用 → 二次确认后物理删除

const INPUT_CLS = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
const LABEL_CLS = 'text-xs font-medium text-gray-600'

const emptyTopic = () => ({ title: '', description: '' })
const emptyChild = () => ({ name: '', description: '', topics: [] })
const emptyStage = () => ({ name: '', description: '', topics: [], children: [] })
const emptyCategory = () => ({ name: '', description: '' })
const emptyItem = () => ({ title: '', desc: '' })
const emptyModule = () => ({ title: '', desc: '', items: [] })

function toEditForm(row) {
  return {
    key: row?.id || '',
    name: row?.name || '',
    description: row?.description || '',
    industry: row?.industry || '',
    industryLabel: row?.industryLabel || '',
    badge: row?.badge || '',
    icon: row?.icon || '知',
    iconType: row?.iconType || 'layers',
    color: row?.color || '#2563eb',
    p0Enabled: row?.p0Enabled === true,
    checklistName: row?.checklistName || '检查项',
    checklistMode: row?.checklistMode || 'general',
    isRecommended: row?.isRecommended === true,
    sortOrder: row?.sortOrder ?? 999,
    workspacePreset: { ...(row?.workspacePreset || {}) },
    categories: (row?.categories || []).map((c) => ({ ...c })),
    stages: (row?.stages || []).map((s) => ({
      ...s,
      topics: (s.topics || []).map((t) => ({ ...t })),
      children: (s.children || []).map((c) => ({
        ...c,
        topics: (c.topics || []).map((t) => ({ ...t })),
      })),
    })),
    p0Modules: (row?.p0Modules || []).map((m) => ({
      ...m,
      items: (m.items || []).map((it) => ({ ...it })),
    })),
  }
}

// 保存前校验（必填校验；返回错误文案，空字符串表示通过）
function validateTemplateForm(form) {
  if (!form) return '表单数据异常'
  const name = String(form.name || '').trim()
  if (!name) return '模板名称不能为空'
  if (name.length > 40) return '模板名称不能超过 40 字'
  const description = String(form.description || '').trim()
  if (!description) return '模板描述不能为空'
  if (description.length > 200) return '模板描述不能超过 200 字'
  if (!String(form.industry || '').trim()) return '行业不能为空'
  if (!Array.isArray(form.stages) || form.stages.length === 0) return '目录树至少需要 1 个阶段目录'
  for (let i = 0; i < form.stages.length; i++) {
    const s = form.stages[i]
    const sn = String(s.name || '').trim()
    if (!sn) return `第 ${i + 1} 个阶段目录名称不能为空`
    for (let j = 0; j < (s.topics || []).length; j++) {
      if (!String(s.topics[j]?.title || '').trim()) return `阶段「${sn}」第 ${j + 1} 个默认专题标题不能为空`
    }
    for (let j = 0; j < (s.children || []).length; j++) {
      const c = s.children[j]
      const cn = String(c.name || '').trim()
      if (!cn) return `阶段「${sn}」第 ${j + 1} 个子节点名称不能为空`
      for (let k = 0; k < (c.topics || []).length; k++) {
        if (!String(c.topics[k]?.title || '').trim()) return `阶段「${sn}」子节点「${cn}」第 ${k + 1} 个默认专题标题不能为空`
      }
    }
  }
  for (let i = 0; i < (form.categories || []).length; i++) {
    if (!String(form.categories[i]?.name || '').trim()) return `第 ${i + 1} 个业务分类名称不能为空`
  }
  for (let i = 0; i < (form.p0Modules || []).length; i++) {
    const m = form.p0Modules[i]
    const mt = String(m.title || '').trim()
    if (!mt) return `第 ${i + 1} 个检查项模块标题不能为空`
    for (let j = 0; j < (m.items || []).length; j++) {
      if (!String(m.items[j]?.title || '').trim()) return `模块「${mt}」第 ${j + 1} 个检查项标题不能为空`
    }
  }
  return ''
}

function toPayload(form) {
  return {
    name: String(form.name || '').trim(),
    description: String(form.description || '').trim(),
    industry: String(form.industry || '').trim(),
    industryLabel: String(form.industryLabel || '').trim() || String(form.industry || '').trim(),
    badge: form.badge || '',
    icon: form.icon || '知',
    iconType: form.iconType || 'layers',
    color: form.color || '#2563eb',
    p0Enabled: form.p0Enabled === true,
    checklistName: String(form.checklistName || '').trim() || '检查项',
    checklistMode: form.checklistMode === 'p0' ? 'p0' : 'general',
    isRecommended: form.isRecommended === true,
    sortOrder: Number.isFinite(Number(form.sortOrder)) ? Math.trunc(Number(form.sortOrder)) : 999,
    workspacePreset: form.workspacePreset || {},
    categories: (form.categories || []).map((c, i) => ({
      name: String(c.name || '').trim(),
      description: String(c.description || '').trim(),
      icon: c.icon || '📁',
      color: c.color || '#eff6ff',
      sortOrder: i,
    })),
    stages: (form.stages || []).map((s, i) => ({
      name: String(s.name || '').trim(),
      description: String(s.description || '').trim(),
      sortOrder: i,
      topics: (s.topics || []).map((t, j) => ({
        title: String(t.title || '').trim(),
        description: String(t.description || '').trim(),
        sortOrder: j,
      })),
      children: (s.children || []).map((c, j) => ({
        name: String(c.name || '').trim(),
        description: String(c.description || '').trim(),
        sortOrder: j,
        topics: (c.topics || []).map((t, k) => ({
          title: String(t.title || '').trim(),
          description: String(t.description || '').trim(),
          sortOrder: k,
        })),
      })),
    })),
    p0Modules: (form.p0Modules || []).map((m) => ({
      title: String(m.title || '').trim(),
      desc: String(m.desc || '').trim(),
      items: (m.items || []).map((it) => ({
        title: String(it.title || '').trim(),
        desc: String(it.desc || '').trim(),
      })),
    })),
  }
}

function formToPreview(form) {
  return {
    id: form.key || 'preview',
    name: form.name || '未命名模板',
    description: form.description || '',
    checklistName: form.checklistName || '检查项',
    categories: toPayload(form).categories,
    stages: toPayload(form).stages,
    p0Modules: toPayload(form).p0Modules,
  }
}

export default function AdminTemplatesView({ user, notify, onNavigate, onTemplatesChanged }) {
  const canManage = Array.isArray(user?.menus)
    ? user.menus.includes('templates')
    : user?.role === 'super_admin' || user?.role === 'admin'
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [editor, setEditor] = useState(null)
  const [editorErr, setEditorErr] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [sortDraft, setSortDraft] = useState({})

  const load = async () => {
    setLoading(true)
    try {
      setTemplates(await adminListTemplates())
    } catch (e) {
      notify?.(`加载模板失败：${e.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!canManage) {
      setLoading(false)
      return
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage])

  const refreshAfterChange = async () => {
    await load()
    await onTemplatesChanged?.()
  }

  const openCreate = () => {
    setEditor(toEditForm(null))
    setEditorErr('')
  }

  const openEdit = (row) => {
    setEditor(toEditForm(row))
    setEditorErr('')
  }

  const closeEditor = () => {
    if (submitting) return
    setEditor(null)
    setEditorErr('')
  }

  const handleSave = async () => {
    if (submitting || !editor) return
    const err = validateTemplateForm(editor)
    if (err) {
      setEditorErr(err)
      return
    }
    setEditorErr('')
    setSubmitting(true)
    try {
      const payload = toPayload(editor)
      if (editor.key) {
        await adminUpdateTemplate(editor.key, payload)
        notify?.('模板已保存')
      } else {
        await adminCreateTemplate(payload)
        notify?.('模板已新增')
      }
      setEditor(null)
      await refreshAfterChange()
    } catch (e) {
      // 保存失败：保留表单内容与弹窗，仅在弹窗内提示
      setEditorErr(`保存失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleQuickPatch = async (row, patch, okMsg) => {
    if (submitting) return
    setSubmitting(true)
    try {
      await adminUpdateTemplate(row.id, patch)
      notify?.(okMsg)
      await refreshAfterChange()
    } catch (e) {
      notify?.(`操作失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleRecommend = async (row) => {
    if (row.isRecommended) {
      // 取消推荐 = 只改推荐标记，避免触发必填校验失败（用直接保存接口仍走全量合并校验，已有数据必然合法）
      await handleQuickPatch(row, { isRecommended: false }, `已取消推荐「${row.name}」`)
    } else {
      await handleQuickPatch(row, { isRecommended: true }, `已设为推荐「${row.name}」`)
    }
  }

  const handleToggleActive = async (row) => {
    if (submitting) return
    const next = !row.isActive
    setSubmitting(true)
    try {
      await adminSetTemplateActive(row.id, next)
      notify?.(next ? `已启用「${row.name}」` : `已停用「${row.name}」，不影响已初始化的工作区`)
      await refreshAfterChange()
    } catch (e) {
      notify?.(`操作失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const commitSort = async (row) => {
    const raw = sortDraft[row.id]
    if (raw === undefined) return
    const num = Number(raw)
    if (!Number.isFinite(num)) {
      notify?.('排序必须是数字')
      return
    }
    if (Math.trunc(num) === Number(row.sortOrder)) return
    await handleQuickPatch(row, { sortOrder: Math.trunc(num) }, `已更新「${row.name}」排序为 ${Math.trunc(num)}`)
  }

  const handleDeleteClick = (row) => {
    if (submitting) return
    setDeleteTarget(row)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget || submitting) return
    const row = deleteTarget
    setSubmitting(true)
    try {
      if ((row.usedCount || 0) > 0) {
        // 已被工作区使用过：改为停用，不物理删除
        await adminSetTemplateActive(row.id, false)
        notify?.(`模板「${row.name}」已被 ${row.usedCount} 个工作区使用，已改为停用（不影响已初始化数据）`)
        setDeleteTarget(null)
        await refreshAfterChange()
        return
      }
      await adminDeleteTemplate(row.id)
      notify?.(`模板「${row.name}」已删除`)
      setDeleteTarget(null)
      await refreshAfterChange()
    } catch (e) {
      notify?.(`删除失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const fmtTime = (v) => {
    if (!v) return '—'
    const d = new Date(v)
    if (Number.isNaN(d.getTime())) return '—'
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }

  // ---------- 结构编辑器辅助 ----------
  const updateForm = (patch) => setEditor((e) => (e ? { ...e, ...patch } : e))
  const updateStages = (fn) => setEditor((e) => (e ? { ...e, stages: fn(e.stages || []) } : e))
  const updateCategories = (fn) => setEditor((e) => (e ? { ...e, categories: fn(e.categories || []) } : e))
  const updateModules = (fn) => setEditor((e) => (e ? { ...e, p0Modules: fn(e.p0Modules || []) } : e))

  const renderTopics = (topics, onTopicsChange, ownerLabel) => (
    <div className="mt-2">
      <div className="flex items-center justify-between">
        <span className={LABEL_CLS}>默认专题</span>
        <button
          type="button"
          onClick={() => onTopicsChange([...(topics || []), emptyTopic()])}
          className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
        >
          + 默认专题
        </button>
      </div>
      {(topics || []).length === 0 ? (
        <p className="mt-1 text-[11px] text-gray-400">不预设默认专题</p>
      ) : (
        <div className="mt-1.5 space-y-1.5">
          {(topics || []).map((t, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                value={t.title || ''}
                onChange={(e) => {
                  const next = (topics || []).map((it, i) => (i === idx ? { ...it, title: e.target.value } : it))
                  onTopicsChange(next)
                }}
                placeholder={`${ownerLabel}默认专题 ${idx + 1} 标题（必填）`}
                className={INPUT_CLS}
              />
              <button
                type="button"
                onClick={() => onTopicsChange((topics || []).filter((_, i) => i !== idx))}
                className="shrink-0 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              >
                删除
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  if (!canManage) {
    return (
      <section className="mt-2">
        <PageState type="empty" title="无权访问" description="模板管理仅管理员可见。" />
      </section>
    )
  }

  return (
    <section className="mt-2">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-base font-semibold text-gray-900">模板列表</h3>
        <button
          onClick={openCreate}
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
        >
          新增模板
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <PageState type="loading" />
        ) : templates.length === 0 ? (
          <PageState type="empty" title="暂无模板" description="点击右上角「新增模板」创建第一个模板。" />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="px-4 py-3 font-medium">名称</th>
                <th className="px-4 py-3 font-medium">行业</th>
                <th className="px-4 py-3 font-medium">状态</th>
                <th className="px-4 py-3 font-medium">是否推荐</th>
                <th className="px-4 py-3 font-medium">排序</th>
                <th className="px-4 py-3 font-medium">更新时间</th>
                <th className="px-4 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {templates.map((row) => {
                const sortVal = sortDraft[row.id] !== undefined ? sortDraft[row.id] : String(row.sortOrder ?? 999)
                return (
                  <tr key={row.id} className="align-top">
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{row.name}</div>
                      <div className="mt-0.5 max-w-[280px] truncate text-xs text-gray-400" title={row.description}>{row.description}</div>
                      {row.usedCount > 0 && (
                        <div className="mt-0.5 text-[11px] text-gray-400">已被 {row.usedCount} 个工作区使用</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      <div>{row.industryLabel || '通用'}</div>
                      <div className="text-[11px] text-gray-400">{row.industry}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${row.isActive ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-400'}`}>
                        {row.isActive ? '启用中' : '已停用'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${row.isRecommended ? 'bg-blue-50 text-blue-600' : 'bg-gray-100 text-gray-400'}`}>
                        {row.isRecommended ? '推荐' : '未推荐'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        value={sortVal}
                        disabled={submitting}
                        onChange={(e) => setSortDraft((d) => ({ ...d, [row.id]: e.target.value }))}
                        onBlur={() => commitSort(row)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            e.currentTarget.blur()
                          }
                        }}
                        className="w-20 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
                      />
                    </td>
                    <td className="px-4 py-3 text-gray-500">{fmtTime(row.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(row)}
                          disabled={submitting}
                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleRecommend(row)}
                          disabled={submitting}
                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40"
                        >
                          {row.isRecommended ? '取消推荐' : '设为推荐'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(row)}
                          disabled={submitting}
                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40"
                        >
                          {row.isActive ? '停用' : '启用'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteClick(row)}
                          disabled={submitting}
                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* ===== 新增 / 编辑模板弹窗 ===== */}
      {editor && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-4" onClick={closeEditor}>
          <div
            className="flex max-h-[90vh] w-full max-w-[900px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-gray-900">{editor.key ? '编辑模板' : '新增模板'}</h3>
                <p className="mt-1 text-xs text-gray-500">名称、描述、行业、目录树为必填；保存失败会保留当前表单内容。</p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                disabled={submitting}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
                aria-label="关闭"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                  <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {editorErr && (
                <div className="mb-4 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">
                  {editorErr}
                </div>
              )}

              {/* 基础信息 */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLS}>名称 *</label>
                  <input
                    value={editor.name}
                    onChange={(e) => updateForm({ name: e.target.value })}
                    placeholder="模板名称（最多 40 字）"
                    className={`mt-1.5 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>行业标识 *</label>
                  <input
                    value={editor.industry}
                    onChange={(e) => updateForm({ industry: e.target.value })}
                    placeholder="如 product / ecommerce / finance"
                    className={`mt-1.5 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>行业名称</label>
                  <input
                    value={editor.industryLabel}
                    onChange={(e) => updateForm({ industryLabel: e.target.value })}
                    placeholder="展示用行业名称，留空默认同行业标识"
                    className={`mt-1.5 ${INPUT_CLS}`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>检查项名称</label>
                  <input
                    value={editor.checklistName}
                    onChange={(e) => updateForm({ checklistName: e.target.value })}
                    placeholder="如 P0 必查 / 检查项"
                    className={`mt-1.5 ${INPUT_CLS}`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLS}>描述 *</label>
                  <textarea
                    value={editor.description}
                    onChange={(e) => updateForm({ description: e.target.value })}
                    rows={2}
                    placeholder="模板适用场景说明（最多 200 字）"
                    className={`mt-1.5 resize-y ${INPUT_CLS}`}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                  <label className="inline-flex items-center gap-2 text-xs text-gray-600">
                    <input
                      type="checkbox"
                      checked={editor.isRecommended}
                      onChange={(e) => updateForm({ isRecommended: e.target.checked })}
                    />
                    设为推荐
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-gray-600">
                    <input
                      type="checkbox"
                      checked={editor.p0Enabled}
                      onChange={(e) => updateForm({ p0Enabled: e.target.checked })}
                    />
                    默认启用检查项
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-gray-600">
                    排序
                    <input
                      type="number"
                      value={editor.sortOrder}
                      onChange={(e) => updateForm({ sortOrder: e.target.value })}
                      className="w-24 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                    />
                  </label>
                </div>
              </div>

              {/* 目录树 */}
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-gray-900">目录树 *</h4>
                    <p className="mt-0.5 text-[11px] text-gray-400">阶段目录 → 子节点；每个节点可配置默认专题（预览顶栏取第一个默认专题）。</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateStages((list) => [...list, emptyStage()])}
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                  >
                    + 新增阶段
                  </button>
                </div>
                {(editor.stages || []).length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-400">
                    暂无阶段目录，点击「+ 新增阶段」添加
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {(editor.stages || []).map((stage, si) => (
                      <div key={si} className="rounded-xl border border-gray-200 bg-gray-50/40 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-gray-600">阶段 {si + 1}</span>
                          <button
                            type="button"
                            onClick={() => updateStages((list) => list.filter((_, i) => i !== si))}
                            className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                          >
                            删除阶段
                          </button>
                        </div>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <input
                            value={stage.name || ''}
                            onChange={(e) => updateStages((list) => list.map((s, i) => (i === si ? { ...s, name: e.target.value } : s)))}
                            placeholder="阶段名称（必填）"
                            className={INPUT_CLS}
                          />
                          <input
                            value={stage.description || ''}
                            onChange={(e) => updateStages((list) => list.map((s, i) => (i === si ? { ...s, description: e.target.value } : s)))}
                            placeholder="阶段描述（选填）"
                            className={INPUT_CLS}
                          />
                        </div>
                        {renderTopics(
                          stage.topics,
                          (next) => updateStages((list) => list.map((s, i) => (i === si ? { ...s, topics: next } : s))),
                          '阶段',
                        )}

                        {/* 子节点 */}
                        <div className="mt-3 rounded-lg border border-gray-200 bg-white p-2.5">
                          <div className="flex items-center justify-between">
                            <span className={LABEL_CLS}>子节点</span>
                            <button
                              type="button"
                              onClick={() => updateStages((list) => list.map((s, i) => (i === si ? { ...s, children: [...(s.children || []), emptyChild()] } : s)))}
                              className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                            >
                              + 子节点
                            </button>
                          </div>
                          {(stage.children || []).length === 0 ? (
                            <p className="mt-1 text-[11px] text-gray-400">暂无子节点</p>
                          ) : (
                            <div className="mt-2 space-y-2">
                              {(stage.children || []).map((child, ci) => (
                                <div key={ci} className="rounded-md border border-gray-100 bg-gray-50/60 p-2">
                                  <div className="flex items-center gap-2">
                                    <input
                                      value={child.name || ''}
                                      onChange={(e) => updateStages((list) => list.map((s, i) => (i === si ? { ...s, children: (s.children || []).map((c, j) => (j === ci ? { ...c, name: e.target.value } : c)) } : s)))}
                                      placeholder="子节点名称（必填）"
                                      className={INPUT_CLS}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => updateStages((list) => list.map((s, i) => (i === si ? { ...s, children: (s.children || []).filter((_, j) => j !== ci) } : s)))}
                                      className="shrink-0 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                                    >
                                      删除
                                    </button>
                                  </div>
                                  {renderTopics(
                                    child.topics,
                                    (next) => updateStages((list) => list.map((s, i) => (i === si ? { ...s, children: (s.children || []).map((c, j) => (j === ci ? { ...c, topics: next } : c)) } : s))),
                                    '子节点',
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 业务分类 */}
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-gray-900">业务分类</h4>
                  <button
                    type="button"
                    onClick={() => updateCategories((list) => [...list, emptyCategory()])}
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                  >
                    + 新增分类
                  </button>
                </div>
                {(editor.categories || []).length === 0 ? (
                  <p className="mt-2 text-[11px] text-gray-400">不预设业务分类</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {(editor.categories || []).map((cat, ci) => (
                      <div key={ci} className="flex items-center gap-2">
                        <input
                          value={cat.name || ''}
                          onChange={(e) => updateCategories((list) => list.map((c, i) => (i === ci ? { ...c, name: e.target.value } : c)))}
                          placeholder="业务分类名称（必填）"
                          className={INPUT_CLS}
                        />
                        <button
                          type="button"
                          onClick={() => updateCategories((list) => list.filter((_, i) => i !== ci))}
                          className="shrink-0 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        >
                          删除
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 检查项模块 */}
              <div className="mt-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-gray-900">{editor.checklistName || '检查项'}模块</h4>
                    <p className="mt-0.5 text-[11px] text-gray-400">仅作为模板初始化的预置内容写入，不影响 P0 自查既有逻辑。</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateModules((list) => [...list, emptyModule()])}
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                  >
                    + 新增模块
                  </button>
                </div>
                {(editor.p0Modules || []).length === 0 ? (
                  <p className="mt-2 text-[11px] text-gray-400">不预设检查项模块</p>
                ) : (
                  <div className="mt-2 space-y-3">
                    {(editor.p0Modules || []).map((mod, mi) => (
                      <div key={mi} className="rounded-xl border border-gray-200 bg-gray-50/40 p-3">
                        <div className="flex items-center gap-2">
                          <input
                            value={mod.title || ''}
                            onChange={(e) => updateModules((list) => list.map((m, i) => (i === mi ? { ...m, title: e.target.value } : m)))}
                            placeholder="模块标题（必填）"
                            className={INPUT_CLS}
                          />
                          <button
                            type="button"
                            onClick={() => updateModules((list) => list.filter((_, i) => i !== mi))}
                            className="shrink-0 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                          >
                            删除模块
                          </button>
                        </div>
                        <input
                          value={mod.desc || ''}
                          onChange={(e) => updateModules((list) => list.map((m, i) => (i === mi ? { ...m, desc: e.target.value } : m)))}
                          placeholder="模块说明（选填）"
                          className={`mt-2 ${INPUT_CLS}`}
                        />
                        <div className="mt-2 rounded-lg border border-gray-200 bg-white p-2.5">
                          <div className="flex items-center justify-between">
                            <span className={LABEL_CLS}>检查项</span>
                            <button
                              type="button"
                              onClick={() => updateModules((list) => list.map((m, i) => (i === mi ? { ...m, items: [...(m.items || []), emptyItem()] } : m)))}
                              className="rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                            >
                              + 新增检查项
                            </button>
                          </div>
                          {(mod.items || []).length === 0 ? (
                            <p className="mt-1 text-[11px] text-gray-400">暂无检查项</p>
                          ) : (
                            <div className="mt-2 space-y-1.5">
                              {(mod.items || []).map((it, ii) => (
                                <div key={ii} className="flex items-center gap-2">
                                  <input
                                    value={it.title || ''}
                                    onChange={(e) => updateModules((list) => list.map((m, i) => (i === mi ? { ...m, items: (m.items || []).map((x, j) => (j === ii ? { ...x, title: e.target.value } : x)) } : m)))}
                                    placeholder="检查项标题（必填）"
                                    className={INPUT_CLS}
                                  />
                                  <input
                                    value={it.desc || ''}
                                    onChange={(e) => updateModules((list) => list.map((m, i) => (i === mi ? { ...m, items: (m.items || []).map((x, j) => (j === ii ? { ...x, desc: e.target.value } : x)) } : m)))}
                                    placeholder="检查项说明（选填）"
                                    className={INPUT_CLS}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateModules((list) => list.map((m, i) => (i === mi ? { ...m, items: (m.items || []).filter((_, j) => j !== ii) } : m)))}
                                    className="shrink-0 rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                                  >
                                    删除
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 结构预览 */}
              <TemplatePreview template={formToPreview(editor)} className="mt-6" />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                type="button"
                onClick={closeEditor}
                disabled={submitting}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={submitting}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? '保存中…' : '保存模板'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 删除 / 停用二次确认弹窗 ===== */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          onClick={() => !submitting && setDeleteTarget(null)}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {(deleteTarget.usedCount || 0) > 0 ? (
              <>
                <h3 className="text-base font-semibold text-gray-900">改为停用「{deleteTarget.name}」？</h3>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  该模板已被 <span className="font-semibold">{deleteTarget.usedCount}</span> 个工作区使用，
                  为避免影响这些工作区已初始化的目录、分类、专题与检查项，不能物理删除。
                </p>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  停用后模板不再出现在创建弹窗与模板中心，已初始化的工作区数据不受影响，后续也可随时重新启用。
                </p>
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold text-gray-900">确定删除模板「{deleteTarget.name}」？</h3>
                <p className="mt-2 text-sm leading-6 text-gray-600">该模板尚未被任何工作区使用，删除后不可恢复。</p>
              </>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={submitting}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={submitting}
                className="rounded-lg bg-red-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? '处理中…' : (deleteTarget.usedCount || 0) > 0 ? '确认停用' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
