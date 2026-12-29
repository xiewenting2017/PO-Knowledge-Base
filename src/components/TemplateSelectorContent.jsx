import { useEffect, useState } from 'react'
import {
  getEnabledTemplates,
  getModalTemplates,
  hasMoreTemplates,
  DEFAULT_TEMPLATE_ID,
  BLANK_TEMPLATE_ID,
} from '../lib/kbTemplates'
import TemplatePreview from './TemplatePreview'

// ============ 模板选择核心内容（弹窗卡片单选 + 结构预览 + 底部操作） ============
// 供创建弹窗与管理中心「套用模板」弹窗共用。
// mode = 'create'     ：弹窗按 is_recommended + sort_order 取前 5 个启用模板（不足用其他启用模板补齐）
//                       + 1 个通用空白（空白固定第 6 张），可跳转模板中心
// mode = 'supplement' ：对已有工作空间套用模板（同步名称与检查项配置；已有内容时由上层提示是否清空替换）

export function TemplateIcon({ type, color }) {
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
  if (type === 'book') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
        <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 1 4 17.5v-12z" />
        <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 0 1.5-1.5v-12z" />
      </svg>
    )
  }
  if (type === 'flask') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
        <path d="M9.5 3h5" />
        <path d="M10 3v6l-5 9.5A1.5 1.5 0 0 0 6.3 21h11.4a1.5 1.5 0 0 0 1.3-2.5L14 9V3" />
        <path d="M7.5 15h9" />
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

const InfoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <circle cx="12" cy="7.8" r="0.6" fill="currentColor" />
  </svg>
)

export default function TemplateSelectorContent({
  mode = 'create',
  busy = false,
  error = '',
  onApply,
  onOpenTemplateCenter,
}) {
  const isCreate = mode === 'create'
  const templates = isCreate
    ? getModalTemplates()
    : getEnabledTemplates()
  // 启用模板超过 5 个（弹窗只能放下 5 个 + 1 个空白）时显示「查看更多模板」入口
  const showMoreLink = isCreate && Boolean(onOpenTemplateCenter) && hasMoreTemplates()
  const [selectedId, setSelectedId] = useState(DEFAULT_TEMPLATE_ID)
  const selected = templates.find((t) => t.id === selectedId) || templates[0] || null

  // 切换模式时回到默认模板
  useEffect(() => {
    setSelectedId((prev) => (
      templates.some((t) => t.id === prev) ? prev : (templates[0]?.id || DEFAULT_TEMPLATE_ID)
    ))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  if (!selected) return null

  return (
    <div>
      {/* 选择模板标题 + 查看更多模板入口 */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-slate-900">选择模板</h2>
          <p className="mt-1 text-xs text-slate-500">
            {isCreate
              ? `推荐模板优先展示，最多 6 张卡片${showMoreLink ? '；更多模板可前往模板中心查看' : ''}。`
              : '选择需要套用的模板；空间名称与检查项配置会同步更新，已有内容将先提示是否清空替换。'}
          </p>
        </div>
        {showMoreLink && (
          <button
            type="button"
            onClick={() => !busy && onOpenTemplateCenter()}
            disabled={busy}
            className="shrink-0 whitespace-nowrap pt-0.5 text-xs font-medium text-blue-600 transition hover:text-blue-700 disabled:opacity-50"
          >
            查看更多模板 →
          </button>
        )}
      </div>

      {/* 模板卡片（单选，最多 2 行） */}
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
      <TemplatePreview template={selected} />

      {/* 底部提示与操作 */}
      <div className="mt-6">
        {error && <p className="mb-2 text-xs text-red-500">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <InfoIcon />
            {isCreate
              ? '当前为预制模板，创建后目录、分类、专题与检查项均可改名、增删、移动。'
              : '套用模板会同步更新空间名称；如空间已有目录、文章等内容，会先提示确认替换。'}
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
