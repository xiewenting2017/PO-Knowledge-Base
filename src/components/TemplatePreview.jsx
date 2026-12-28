import { getTemplateStats } from '../lib/kbTemplates'

// ============ 模板结构预览（弹窗与模板中心共用） ============
// 三列：阶段目录（含子节点）/ 业务分类 / 模板检查项；右上角展示默认专题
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

export default function TemplatePreview({ template, className = 'mt-6' }) {
  if (!template) return null
  const stats = getTemplateStats(template)
  const stages = template.stages || []
  const categories = template.categories || []
  const p0Modules = template.p0Modules || []
  const allP0Items = p0Modules.flatMap((m) => (m.items || []).map((it) => ({ module: m.title, title: it.title })))
  const childTotal = stages.reduce((sum, st) => sum + (st.children || []).length, 0)
  const defaultTopic = getDefaultTopicTitle(template)
  const defaultTopicText = defaultTopic ? `默认专题：${defaultTopic}` : '不预设默认专题'
  const checklistLabel = template.checklistName || '检查项'

  return (
    <div className={`${className} overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.03)]`}>
      <div key={template.id} className="tpl-preview-in">
        {/* 预览顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900">模板结构预览</span>
            <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-600">
              {template.name}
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

          {/* 检查项（按模板显示名称） */}
          <div className="min-w-0 md:pl-5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <span className="text-slate-400"><ShieldIcon /></span>
              {checklistLabel}
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none text-slate-500">{stats.p0ModuleCount}</span>
            </div>
            {allP0Items.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">不预设{checklistLabel}模块或检查项</p>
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
  )
}
