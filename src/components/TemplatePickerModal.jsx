import { useEffect } from 'react'
import TemplateSelectorContent from './TemplateSelectorContent'

// ============ 知识库模板选择弹窗（管理中心「套用模板」入口保留弹窗形式） ============
// 内部复用 TemplateSelectorContent：精简卡片单选 + 三列结构预览 + 底部套用按钮
export default function TemplatePickerModal({
  open,
  mode = 'supplement',
  workspace = null,
  busy = false,
  onClose,
  onApply,
  onOpenTemplateCenter,
}) {
  // Esc 关闭
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  if (!open) return null

  const isCreate = mode === 'create'

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-4"
      onClick={() => !busy && onClose?.()}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-gray-900">
              {isCreate ? '选择你的知识库模板' : '套用模板'}
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              {isCreate
                ? '从行业预设开始，或创建空白知识库，搭建适合团队的知识结构。'
                : `目标空间：${workspace?.name || workspace?.platform || '当前工作空间'}。套用后空间名称会同步更新；如已有内容，会先提示是否清空替换。`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => !busy && onClose?.()}
            disabled={busy}
            aria-label="关闭"
            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* 内容区：复用精简版模板选择内容 */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <TemplateSelectorContent mode={mode} busy={busy} onApply={onApply} onOpenTemplateCenter={onOpenTemplateCenter} />
        </div>
      </div>
    </div>
  )
}
