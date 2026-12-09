/**
 * 全局统一的页面状态组件（加载中 / 空状态 / 错误状态）
 * ------------------------------------------------------------
 * 统一接管所有页面的三种展示态，避免散落的 Loading / 暂无 / 失败文案：
 *   - type="loading"：复用蓝色 4 点旋转动画（LoadingDots）
 *   - type="empty"  ：空状态（默认「暂无数据」，可传 title/description 自定义）
 *   - type="error"  ：错误状态（默认「加载失败」，可传 onRetry 展示重试按钮）
 *
 * 用法：
 *   <PageState type="loading" />                          // 页面级加载
 *   <PageState type="loading" compact />                  // 抽屉/小区域加载
 *   <PageState type="loading" mask />                     // 半透明白色遮罩，固定居中，阻止误点
 *   <PageState type="empty" title="暂无专题" description="点击右上角新建" />
 *   <PageState type="error" description={err.message} onRetry={load} />
 *
 * Icon：可选，覆盖默认图标（empty 默认 Folder，error 默认 Alert）。
 */
import LoadingDots from './LoadingDots'
import { FolderIcon, AlertIcon } from './Icons'

export default function PageState({
  type = 'loading',
  icon: Icon = null,
  title,
  description,
  compact = false,
  onRetry = null,
  mask = false,
}) {
  // 加载态：复用品牌蓝色动画；mask 为 true 时叠加半透明白色遮罩
  if (type === 'loading') {
    // 无论是否 mask，loading 动画都必须视觉居中
    if (mask) {
      return (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-white/70 backdrop-blur-[2px]">
          <LoadingDots compact={compact} />
        </div>
      )
    }
    return (
      <div className="flex w-full items-center justify-center py-12">
        <LoadingDots compact={compact} />
      </div>
    )
  }

  const isError = type === 'error'
  const IconNode = Icon || (isError ? AlertIcon : FolderIcon)
  const defaultTitle = isError ? '加载失败' : '暂无数据'
  const titleText = title || defaultTitle

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-white text-center ${
        compact ? 'px-4 py-6' : 'px-6 py-12'
      }`}
    >
      {IconNode && (
        <div
          className={`flex items-center justify-center rounded-full ${
            isError ? 'bg-red-50 text-red-400' : 'bg-blue-50 text-blue-400'
          } ${compact ? 'h-10 w-10' : 'h-12 w-12'}`}
        >
          <IconNode className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
        </div>
      )}
      <div
        className={`font-medium text-gray-500 ${compact ? 'mt-2 text-sm' : 'mt-3 text-sm'}`}
      >
        {titleText}
      </div>
      {description && (
        <div className="mt-1 max-w-md text-xs leading-relaxed text-gray-400">
          {description}
        </div>
      )}
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-4 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
        >
          重新加载
        </button>
      )}
    </div>
  )
}