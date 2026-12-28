// 搜索框统一清除按钮：灰底圆形 ×，所有搜索框（全局搜索 / 手边表单 / 帮助中心等）必须复用本组件
// 规范见 UI_SKILL.md 第 8 节
export default function SearchClearButton({ onClick, className = '', label = '清空搜索' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-200 text-gray-500 transition hover:bg-gray-300 hover:text-gray-700 ${className}`}
    >
      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  )
}
