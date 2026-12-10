/**
 * 全局统一的 Loading 指示器
 * ------------------------------------------------------------
 * 样式：白色圆角方块卡片（160×160），放置在内容区垂直偏下位置；
 *       卡片中央为 4 点顺时针旋转动画，下方显示固定文字「正在加载中」。
 * 用法：
 *   <LoadingDots />              // 页面级，160×160 卡片 + 顶部 35vh 偏移
 *   <LoadingDots compact />      // 同样 160×160 卡片，不额外下移（位置由父容器居中控制）
 */
export default function LoadingDots({ compact = false }) {
  // 4 个点的颜色（由深到浅，对应顺时针旋转时的视觉渐变）
  const DOTS = [
    { color: '#3b82f6', delay: '0s' },
    { color: '#60a5fa', delay: '0.15s' },
    { color: '#93c5fd', delay: '0.3s' },
    { color: '#bfdbfe', delay: '0.45s' },
  ]
  // 尺寸统一固定为 160×160，不做 compact 缩小，保持与全局样式一致
  const size = 40
  const dotSize = Math.round(size / 3)

  const inner = (
    <div
      className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-white shadow-sm"
      style={{ width: 160, height: 160 }}
    >
      {/* 旋转容器 */}
      <div
        className="relative"
        style={{
          width: size,
          height: size,
          animation: 'kb-loading-spin 2.4s linear infinite',
        }}
      >
        {DOTS.map((d, i) => {
          const positions = [
            { top: 0, left: 0 },
            { top: 0, right: 0 },
            { bottom: 0, left: 0 },
            { bottom: 0, right: 0 },
          ][i]
          return (
            <span
              key={i}
              className="absolute rounded-full"
              style={{
                width: dotSize,
                height: dotSize,
                backgroundColor: d.color,
                animation: `kb-loading-pulse 1.2s ease-in-out infinite`,
                animationDelay: d.delay,
                ...positions,
              }}
            />
          )
        })}
      </div>
      {/* 固定文字 */}
      <div className="text-xs text-gray-400">正在加载中</div>
    </div>
  )

  if (compact) return inner
  // 页面级：放置在内容区垂直居中附近（约 35vh 起，卡片中心约在视口 50% 位置）
  return (
    <div className="flex w-full justify-center pt-[35vh]">
      {inner}
    </div>
  )
}
