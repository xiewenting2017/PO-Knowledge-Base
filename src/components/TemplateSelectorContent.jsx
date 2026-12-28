import { useEffect, useState } from 'react'
import {
  KB_TEMPLATES,
  getTemplateStats,
  DEFAULT_TEMPLATE_ID,
  BLANK_TEMPLATE_ID,
} from '../lib/kbTemplates'

// ============ 模板选择核心内容（卡片单选 + 三列结构预览 + 底部操作） ============
// 供内嵌页面 TemplateSelectorPage 与管理中心弹窗 TemplatePickerModal 共用。
// mode = 'create'     ：新用户首次创建知识库（使用此模板 / 创建空白知识库）
// mode = 'supplement' ：对已有工作空间套用模板补充目录（只补缺，不覆盖）

function TemplateIcon({ type, color }) {
  const stroke = color || '#2563eb'
  if (type === 'bag') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
        <path d="M6 8h12l1 12H5L6 8z" />
        <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
      </svg>
    )
  }
  if (type === 'doc') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
        <path d="M7 3h7l4 4v14H7V3z" />
        <path d="M14 3v4h4" />
        <path d="M10 12h5M10 16h5" />
      </svg>
    )
  }
  // layers（默认 / 产品研发）
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
      <path d="M12 4l8 4-8 4-8-4 8-4z" />
      <path d="M4 12l8 4 8-4" />
      <path d="M4 16l8 4 8-4" />
    </svg>
  )
}

const FolderIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
    <path d="M3.5 7.5a1.5 1.5 0 0 1 1.5-1.5h4l1.8 2h8.2a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-10z" />
  </svg>
)

const TagIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
    <path d="M4 5.5V11l8.5 8.5a1.5 1.5 0 0 0 2.1 0l4.4-4.4a1.5 1.5 0 0 0 0-2.1L10.5 4.5H5a1 1 0 0 0-1 1z" />
    <circle cx="8" cy="8" r="1" />
  </svg>
)

const ShieldIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
    <path d="M12 3.5l7 2.5v5c0 4.2-2.8 7.3-7 9-4.2-1.7-7-4.8-7-9v-5l7-2.5z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
)

const InfoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <circle cx="12" cy="7.8" r="0.6" fill="currentColor" />
  </svg>
)

function getDefaultTopicTitle(template) {
  const stages = template?.stages || []
  for (const stage of stages) {
    if (stage.topics?.[0]?.title) return stage.topics[0].title
    for (const child of stage.children || []) {
      if (child.topics?.[0]?.title) return child.topics[0].title
    }
  }
  return ''
}

export default function TemplateSelectorContent({
  mode = 'create',
  busy = false,
  error = '',
  onApply,
}) {
  const templates = mode === 'supplement'
    ? KB_TEMPLATES.filter((t) => !t.isBlank)
    : KB_TEMPLATES
  const [selectedId, setSelectedId] = useState(DEFAULT_TEMPLATE_ID)
  const selected = templates.find((t) => t.id === selectedId) || templates[0] || null
  const stats = getTemplateStats(selected)

  // 切换模式时回到默认模板
  useEffect(() => {
    setSelectedId((prev) => (
      templates.some((t) => t.id === prev) ? prev : (templates[0]?.id || DEFAULT_TEMPLATE_ID)
    ))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  if (!selected) return null

  const stages = selected.stages || []
  const categories = selected.categories || []
  const p0Modules = selected.p0Modules || []
  const allP0Items = p0Modules.flatMap((m) => (m.items || []).map((it) => ({ module: m.title, title: it.title })))
  const childTotal = stages.reduce((sum, st) => sum + (st.children || []).length, 0)
  const defaultTopic = getDefaultTopicTitle(selected)
  const defaultTopicText = defaultTopic ? `默认专题：${defaultTopic}` : '不预设默认专题'
  const isCreate = mode === 'create'

  return (
    <div>
      {/* 选择模板标题 */}
      <div>
        <h2 className="text-[15px] font-semibold text-slate-900">选择模板</h2>
        <p className="mt-1 text-xs text-slate-500">选择一张卡片，下方会显示相应的目录、业务分类和 P0 检查项。</p>
      </div>

      {/* 模板卡片（单选） */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
        {templates.map((tpl) => {
          const active = selected.id === tpl.id
          return (
            <button
              key={tpl.id}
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
              <div className="mt-3.5 text-sm font-semibold text-slate-900">{tpl.name}</div>
              <p
                className="mt-1.5 text-xs leading-5 text-slate-500"
                style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
              >
                {tpl.description}
              </p>
            </button>
          )
        })}
      </div>

      {/* 模板结构预览 */}
      <div className="mt-6 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div key={selected.id} className="tpl-preview-in">
          {/* 预览顶栏 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">模板结构预览</span>
              <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-600">
                {selected.name}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <InfoIcon />
              {defaultTopicText}
            </span>
          </div>

          {/* 三列预览 */}
          <div className="grid grid-cols-1 gap-5 px-5 py-4 md:grid-cols-3 md:gap-0 md:divide-x md:divide-slate-100">
            {/* 阶段目录 */}
            <div className="min-w-0 md:pr-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <span className="text-slate-400"><FolderIcon /></span>
                阶段目录
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none text-slate-500">{stats.stageCount}</span>
              </div>
              {stages.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">不预设目录或子节点</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {stages.slice(0, 4).map((stage, idx) => {
                    const firstChild = stage.children?.[0]?.name || ''
                    return (
                      <div key={stage.name} className="flex min-w-0 items-center gap-1.5 text-xs">
                        <span className="w-4 shrink-0 text-[11px] tabular-nums text-slate-300">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate text-slate-600">{stage.name}</span>
                        {firstChild && (
                          <>
                            <span className="shrink-0 text-slate-300">›</span>
                            <span className="truncate text-slate-400">{firstChild}</span>
                          </>
                        )}
                      </div>
                    )
                  })}
                  {stages.length > 4 && (
                    <p className="pt-0.5 text-[10px] text-slate-400">
                      共 {stages.length} 个阶段 · {childTotal} 个子节点
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* 业务分类 */}
            <div className="min-w-0 md:px-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <span className="text-slate-400"><TagIcon /></span>
                业务分类
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none text-slate-500">{stats.categoryCount}</span>
              </div>
              {categories.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">不预设业务分类</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {categories.slice(0, 6).map((cat) => (
                    <span
                      key={cat.name}
                      className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-1 text-[11px] leading-none text-slate-500"
                    >
                      {cat.name}
                    </span>
                  ))}
                  {categories.length > 6 && (
                    <span className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-1 text-[11px] leading-none text-slate-400">
                      +{categories.length - 6}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* P0 检查项 */}
            <div className="min-w-0 md:pl-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <span className="text-slate-400"><ShieldIcon /></span>
                P0 检查项
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none text-slate-500">{stats.p0ModuleCount}</span>
              </div>
              {allP0Items.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">不预设 P0 模块或检查项</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {allP0Items.slice(0, 2).map((item) => (
                    <div key={`${item.module}-${item.title}`} className="flex min-w-0 items-start gap-1.5 text-xs">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-[3px] h-3 w-3 shrink-0 text-slate-400">
                        <path d="M5 13l4 4L19 7" />
                      </svg>
                      <span className="min-w-0 leading-5">
                        <span className="font-medium text-slate-600">{item.module}</span>
                        <span className="ml-1.5 text-slate-400">{item.title}</span>
                      </span>
                    </div>
                  ))}
                  {allP0Items.length > 2 && (
                    <p className="pt-0.5 text-[10px] text-slate-400">
                      共 {p0Modules.length} 个模块 · {allP0Items.length} 项检查
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 底部提示与操作 */}
      <div className="mt-6">
        {error && <p className="mb-2 text-xs text-red-500">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <InfoIcon />
            {isCreate
              ? '当前为预制模板，创建后目录、分类、专题与 P0 均可改名、增删、移动。'
              : '只补充缺失项，不覆盖也不修改已有内容。'}
          </p>
          <div className="flex items-center gap-2.5">
            {isCreate && (
              <button
                type="button"
                onClick={() => !busy && onApply?.(BLANK_TEMPLATE_ID)}
                disabled={busy}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                创建空白知识库
              </button>
            )}
            <button
              type="button"
              onClick={() => !busy && onApply?.(selected.id)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? '创建中...' : isCreate ? '使用此模板' : '套用到此空间'}
              {!busy && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
