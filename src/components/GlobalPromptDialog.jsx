import { useEffect, useRef, useState } from 'react'
import { useConfirmStore } from '../store/confirmStore'

// 全局统一输入弹窗：挂载一次即全局可用（配合 usePrompt() 唤起）。
// 外观与 GlobalConfirmDialog 完全一致：居中 + 毛玻璃遮罩 + 大圆角白卡 + 阴影 + 缩放/淡入淡出动画。
export default function GlobalPromptDialog() {
  const state = useConfirmStore((s) => s.promptState)
  const closePrompt = useConfirmStore((s) => s.closePrompt)

  const [text, setText] = useState('')
  const inputRef = useRef(null)

  // 弹窗打开时：用 initialValue 填充输入框，并自动聚焦
  useEffect(() => {
    if (state?.open) {
      setText(state.initialValue || '')
      const t = setTimeout(() => inputRef.current?.focus(), 50)
      return () => clearTimeout(t)
    }
  }, [state?.open, state?.initialValue])

  // Esc 关闭（取消）
  useEffect(() => {
    if (!state?.open) return
    const onKey = (e) => {
      if (e.key === 'Escape') closePrompt(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state?.open, closePrompt])

  if (!state) return null

  // 提交：trim 后非空才 resolve；空文本不允许提交（按钮禁用）
  const submit = () => {
    const v = text.trim()
    if (!v) return
    closePrompt(v)
  }

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm transition-opacity duration-200 ${
        state.open ? 'opacity-100' : 'opacity-0'
      }`}
      onClick={() => closePrompt(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl transition-all duration-200 ${
          state.open ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题 + 描述 */}
        <h3 className="text-base font-semibold leading-snug text-gray-900">{state.title}</h3>
        {state.desc && <p className="mt-1.5 text-sm leading-relaxed text-gray-500">{state.desc}</p>}

        {/* 输入框 */}
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') closePrompt(null)
          }}
          placeholder={state.placeholder}
          maxLength={state.maxLength || undefined}
          className="mt-5 h-11 w-full rounded-lg border border-gray-200 px-3 text-sm text-gray-900 outline-none transition-all placeholder:text-gray-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
        />
        {state.maxLength && (
          <div className="mt-1 text-right text-xs text-gray-400">
            {text.length}/{state.maxLength}
          </div>
        )}

        {/* 右下角按钮组 */}
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={() => closePrompt(null)}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50"
          >
            {state.cancelText}
          </button>
          <button
            onClick={submit}
            disabled={!text.trim()}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition enabled:hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500"
          >
            {state.confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}
