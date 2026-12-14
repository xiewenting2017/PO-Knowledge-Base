import { useEffect } from 'react'
import { useConfirmStore } from '../store/confirmStore'

// 全局统一二次确认弹窗：挂载一次即全局可用（配合 useConfirm() 唤起）。
// 外观对标高端 SaaS：居中 + 毛玻璃遮罩 + 大圆角白卡 + 阴影 + 图标 + 右下按钮组 + 缩放/淡入淡出动画。
export default function GlobalConfirmDialog() {
  const state = useConfirmStore((s) => s.confirmState)
  const close = useConfirmStore((s) => s.closeConfirm)

  // Esc 关闭（取消）
  useEffect(() => {
    if (!state?.open) return
    const onKey = (e) => {
      if (e.key === 'Escape') close(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state?.open, close])

  if (!state) return null

  const isDanger = state.variant !== 'primary'

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm transition-opacity duration-200 ${
        state.open ? 'opacity-100' : 'opacity-0'
      }`}
      onClick={() => close(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl transition-all duration-200 ${
          state.open ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex gap-4">
          {/* 警示/信息图标 */}
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
              isDanger ? 'bg-red-50 text-red-500' : 'bg-blue-50 text-blue-600'
            }`}
          >
            {isDanger ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                <line x1="10" y1="11" x2="10" y2="17" />
                <line x1="14" y1="11" x2="14" y2="17" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            )}
          </div>

          {/* 标题 + 描述 */}
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-snug text-gray-900">{state.title}</h3>
            {state.desc && <p className="mt-1.5 text-sm leading-relaxed text-gray-500">{state.desc}</p>}
          </div>
        </div>

        {/* 右下角按钮组 */}
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={() => close(false)}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50"
          >
            {state.cancelText}
          </button>
          <button
            onClick={() => close(true)}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition ${
              isDanger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {state.confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}