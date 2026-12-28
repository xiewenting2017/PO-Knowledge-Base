import TemplateSelectorContent from './TemplateSelectorContent'

// ============ 行业知识库模板选择页（内嵌页面，非弹窗） ============
// 空账号首次进入时作为总览内容直接展示；创建逻辑仍走 App.handleCreateWorkspace，不涉及初始化与接口改动。
export default function TemplateSelectorPage({ busy = false, onApply }) {
  return (
    <section className="flex flex-1 flex-col overflow-y-auto rounded-2xl bg-gradient-to-b from-[#f5f8ff] via-[#f8fafc] to-[#f8fafc]">
      <div className="mx-auto w-full max-w-[1120px] px-6 py-7 md:px-8">
        {/* 顶部 Banner */}
        <div className="relative overflow-hidden rounded-2xl border border-[#e4ecfb] bg-gradient-to-r from-[#eef4ff] via-[#f3f7ff] to-[#e7f0ff] px-7 py-7">
          {/* 右侧装饰插画 */}
          <svg
            aria-hidden="true"
            viewBox="0 0 300 150"
            className="pointer-events-none absolute right-8 top-1/2 hidden h-[150px] w-[300px] -translate-y-1/2 md:block"
          >
            <defs>
              <pattern id="tpl-dots" width="14" height="14" patternUnits="userSpaceOnUse">
                <circle cx="1.5" cy="1.5" r="1" fill="#c7d9f8" />
              </pattern>
            </defs>
            <rect x="20" y="18" width="220" height="112" fill="url(#tpl-dots)" opacity="0.55" />
            <g transform="rotate(-6 170 75)">
              <rect x="120" y="24" width="78" height="98" rx="8" fill="#ffffff" stroke="#bfd4fb" strokeWidth="1.5" />
              <rect x="140" y="40" width="38" height="8" rx="4" fill="#dbe8ff" />
              <rect x="140" y="58" width="42" height="5" rx="2.5" fill="#dbe8ff" />
              <rect x="140" y="71" width="34" height="5" rx="2.5" fill="#e6efff" />
              <rect x="140" y="84" width="40" height="5" rx="2.5" fill="#e6efff" />
              <rect x="140" y="97" width="26" height="5" rx="2.5" fill="#eef4ff" />
            </g>
            <g transform="rotate(12 210 80)">
              <rect x="178" y="34" width="66" height="86" rx="8" fill="#e8f1ff" stroke="#cfe0fc" strokeWidth="1.5" />
              <path d="M196 58l14 7-14 7-14-7 14-7z" fill="none" stroke="#9dbcf7" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M190 72l10 5 10-5" fill="none" stroke="#9dbcf7" strokeWidth="1.6" strokeLinecap="round" />
            </g>
            <path d="M72 76v14M65 83h14" stroke="#a9c4f5" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M246 40v10M241 45h10" stroke="#a9c4f5" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="262" cy="102" r="3" fill="#c7d9f8" />
            <circle cx="56" cy="112" r="2.5" fill="#c7d9f8" />
          </svg>

          <div className="relative z-10 max-w-[520px]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-medium text-blue-600">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
              新建知识库
            </span>
            <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-tight text-slate-900">
              选择你的知识库模板
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              从行业预设开始，或创建空白知识库，搭建适合团队的知识结构。
            </p>
          </div>
        </div>

        {/* 模板卡片 + 结构预览 + 底部操作 */}
        <div className="mt-7">
          <TemplateSelectorContent mode="create" busy={busy} onApply={onApply} />
        </div>
      </div>
    </section>
  )
}
