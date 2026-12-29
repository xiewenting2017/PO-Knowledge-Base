import { useEffect, useMemo, useState } from 'react'
import {
  getTemplateCenterTemplates,
  getTemplateIndustries,
  DEFAULT_TEMPLATE_ID,
  BLANK_TEMPLATE_ID,
} from '../lib/kbTemplates'
import { TemplateIcon } from './TemplateSelectorContent'
import TemplatePreview from './TemplatePreview'

// ============ 模板中心（全页视图：搜索 + 行业筛选 + 全部模板 + 结构预览） ============
// 从创建弹窗「查看更多模板 →」进入；选中后仍走 App.handleCreateWorkspace 同一初始化流程。
function buildSearchText(tpl) {
  const parts = [
    tpl.name,
    tpl.description,
    tpl.badge,
    tpl.industryLabel,
    tpl.checklistName,
  ]
  ;(tpl.stages || []).forEach((s) => {
    parts.push(s.name)
    ;(s.children || []).forEach((c) => parts.push(c.name))
  })
  ;(tpl.categories || []).forEach((c) => parts.push(c.name))
  ;(tpl.p0Modules || []).forEach((m) => {
    parts.push(m.title)
    ;(m.items || []).forEach((it) => parts.push(it.title))
  })
  return parts.filter(Boolean).join(' ').toLowerCase()
}

export default function TemplateSelectorPage({
  busy = false,
  onApply,
  onBack,
  onCreated,
}) {
  const templates = getTemplateCenterTemplates()
  const industries = getTemplateIndustries(templates)
  const [keyword, setKeyword] = useState('')
  const [industry, setIndustry] = useState('all')
  const [selectedId, setSelectedId] = useState(DEFAULT_TEMPLATE_ID)

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return templates.filter((tpl) => {
      if (industry !== 'all' && (tpl.industry || 'general') !== industry) return false
      if (!kw) return true
      return buildSearchText(tpl).includes(kw)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword, industry, templates.length])

  // 当前选中模板被筛选掉时，自动切到结果中的第一个模板
  useEffect(() => {
    if (filtered.length === 0) return
    if (!filtered.some((t) => t.id === selectedId)) {
      setSelectedId(filtered[0].id)
    }
  }, [filtered, selectedId])

  const selected = filtered.find((t) => t.id === selectedId) || filtered[0] || null
  const hasFilter = keyword.trim().length > 0 || industry !== 'all'

  const resetFilter = () => {
    setKeyword('')
    setIndustry('all')
  }

  const applyTemplate = async (templateId) => {
    if (busy) return
    const ok = await onApply?.(templateId)
    if (ok) onCreated?.()
  }

  const Card = ({ tpl }) => {
    const active = selected?.id === tpl.id
    return (
      <button
        type="button"
        onClick={() => !busy && setSelectedId(tpl.id)}
        disabled={busy}
        aria-pressed={active}
        className={`group relative flex min-h-[142px] flex-col rounded-xl border p-5 text-left transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${
          active
            ? 'border-blue-600 bg-gradient-to-b from-[#f4f8ff] to-[#eef4ff] shadow-[0_6px_18px_rgba(37,99,235,0.10)]'
            : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-slate-50/60'
        }`}
      >
        <div className="flex items-start justify-between">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${tpl.color || '#2563eb'}14` }}
          >
            <TemplateIcon type={tpl.iconType} color={tpl.color} />
          </span>
          {active ? (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                <path d="M5 13l4 4L19 7" />
              </svg>
            </span>
          ) : (
            <span className="h-5 w-5 rounded-full border border-slate-300 bg-white transition group-hover:border-blue-300" />
          )}
        </div>
        <div className="mt-3.5 flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">{tpl.name}</span>
          {tpl.industryLabel && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none text-slate-500">
              {tpl.industryLabel}
            </span>
          )}
        </div>
        <p
          className="mt-1.5 text-xs leading-5 text-slate-500"
          style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {tpl.description}
        </p>
      </button>
    )
  }

  return (
    <section className="flex flex-1 flex-col overflow-y-auto rounded-2xl bg-gradient-to-b from-[#f5f8ff] via-[#f8fafc] to-[#f8fafc]">
      <div className="mx-auto w-full max-w-[1120px] px-6 py-7 md:px-8">
        {/* 顶部标题与返回 */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => !busy && onBack?.()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-blue-600 disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                <path d="M15 6l-6 6 6 6" />
              </svg>
              返回
            </button>
            <h1 className="mt-2 text-[26px] font-bold leading-tight tracking-tight text-slate-900">模板中心</h1>
            <p className="mt-1.5 text-sm text-slate-500">
              浏览全部预制模板，支持搜索与行业筛选；选中模板后可在下方预览结构并直接创建知识库。
            </p>
          </div>
        </div>

        {/* 搜索 + 行业筛选 */}
        <div className="mt-5 rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-[360px]">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="M16 16l4 4" />
                </svg>
              </span>
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索模板名称、行业、阶段或分类"
                disabled={busy}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-9 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white disabled:opacity-60"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  disabled={busy}
                  aria-label="清空搜索"
                  className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 transition hover:text-slate-600 disabled:opacity-50"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => !busy && setIndustry('all')}
                disabled={busy}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  industry === 'all'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:text-blue-600'
                }`}
              >
                全部
              </button>
              {industries.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => !busy && setIndustry(item.key)}
                  disabled={busy}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    industry === item.key
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:text-blue-600'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 全部模板列表 */}
        <div className="mt-5 flex items-center justify-between">
          <span className="text-xs text-slate-500">共 {filtered.length} 个模板</span>
        </div>
        {filtered.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4 4" />
              </svg>
            </span>
            <p className="mt-3 text-sm font-medium text-slate-700">未找到匹配的模板</p>
            <p className="mt-1 text-xs text-slate-400">换个关键词或行业筛选试试</p>
            {hasFilter && (
              <button
                type="button"
                onClick={resetFilter}
                className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
              >
                重置筛选
              </button>
            )}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
            {filtered.map((tpl) => (
              <Card key={tpl.id} tpl={tpl} />
            ))}
          </div>
        )}

        {/* 选中模板结构预览 */}
        {selected && <TemplatePreview template={selected} className="mt-5" />}

        {/* 底部操作（与弹窗同一初始化流程） */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 pb-2">
          <p className="text-xs text-slate-400">当前为预制模板，创建后目录、分类、专题与检查项均可改名、增删、移动。</p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => applyTemplate(BLANK_TEMPLATE_ID)}
              disabled={busy}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            >
              创建空白知识库
            </button>
            <button
              type="button"
              onClick={() => selected && applyTemplate(selected.id)}
              disabled={busy || !selected}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? '创建中...' : '使用此模板'}
              {!busy && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
