// 视图字符串解析工具（供 Sidebar 树节点高亮使用）

/**
 * 从 view 字符串解析出当前所属的阶段编号
 * 支持的格式：
 *   - stage:00          → '00'
 *   - topic:00:01       → '00'
 *   - article:00:01:0   → '00'
 *   - node:uuid         → null（自定义节点不属于任何阶段）
 *   - overview / null   → null
 */
export function stageNoOfView(view) {
  if (!view) return null
  if (view.startsWith('stage:')) return view.split(':')[1]
  if (view.startsWith('topic:')) return view.split(':')[1]
  if (view.startsWith('article:')) return view.split(':')[1]
  return null
}

/**
 * 从 view 字符串解析出当前所属的专题 key（格式：'{stageNo}:{topicNo}'）
 * 支持的格式：
 *   - topic:00:01        → '00:01'
 *   - article:00:01:0    → '00:01'
 *   - stage:00 / 其它    → null
 */
export function topicKeyOfView(view) {
  if (!view) return null
  if (view.startsWith('topic:')) {
    const parts = view.split(':')
    return `${parts[1]}:${parts[2]}`
  }
  if (view.startsWith('article:')) {
    const parts = view.split(':')
    return `${parts[1]}:${parts[2]}`
  }
  return null
}
