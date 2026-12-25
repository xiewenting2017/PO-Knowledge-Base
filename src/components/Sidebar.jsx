import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { navSections, stages } from '../data'
import { stageNoOfView, topicKeyOfView } from '../lib/viewUtils'
// 端切换器从数据库读取；platformMeta 仅用于副标题/搜索框的降级占位
import { platformMeta } from '../lib/platformData'
import { usePlatform } from '../App'
import { useTreeStore } from '../store/treeStore'
import { useConfirm } from '../store/confirmStore'
import PageState from './PageState'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  MeasuringStrategy,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  SearchIcon,
  GridIcon,
  FormIcon,
  AlertIcon,
  LayersIcon,
  FolderIcon,
  ChevronDownIcon,
  ClockIcon,
  TrashIcon,
  FileIcon,
} from './Icons'
import {
  fetchTreeNodes,
  fetchDeletedNodes,
  insertTreeNode,
  updateTreeNode,
  softDeleteTreeNode,
  restoreTreeNode,
  purgeTreeNode,
  fetchDeletedStageResources,
  restoreStageResource,
  purgeStageResource,
  removeFile,
  fetchNodeBadges,
  fetchP0Items,
  getCurrentUserId,
} from '../lib/supabase'
import { loadP0Checklist } from '../lib/p0Checklist'

const iconMap = {
  grid: GridIcon,
  form: FormIcon,
  alert: AlertIcon,
  layers: LayersIcon,
  folder: FolderIcon,
  clock: ClockIcon,
}

// 「一键创建并存入」成功后的默认目录引导：每次创建只出现一次（关闭后本次不再出现，不做永久静默）
const structGuideText = (name) => `已创建默认知识库与「${name}」，可点击改名，或在管理中心新建目录/分类。`

// ============ 输入对话框（替代不被支持的 window.prompt） ============
function PromptDialog({ open, title, description, placeholder, maxLength, onClose, onSubmit }) {
  const [text, setText] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    if (open) {
      setText('')
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open])

  if (!open) return null

  const submit = () => {
    const name = text.trim()
    if (!name) return
    onSubmit?.(name)
    onClose()
  }

  return (
    <div className="kb-dialog-overlay fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="kb-dialog-panel w-full max-w-lg rounded-2xl bg-white p-8 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-xl font-bold text-gray-900">{title}</h3>
        {description && <p className="mt-2 text-sm text-gray-500">{description}</p>}
        <input
          ref={inputRef}
          value={text}
          maxLength={maxLength}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') onClose()
          }}
          placeholder={placeholder}
          className="mt-6 h-12 w-full rounded-xl border border-gray-300 px-4 text-sm text-gray-900 outline-none transition-all placeholder:text-gray-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/20"
        />
        {maxLength ? (
          <div className="mt-1.5 text-right text-xs text-gray-400">
            {text.length}/{maxLength}
          </div>
        ) : null}
        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 transition-all hover:bg-gray-50 hover:text-gray-900"
          >
            取消
          </button>
          <button
            onClick={submit}
            disabled={!text.trim()}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-all enabled:hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  )
}

// 从 view 字符串解析出当前所属阶段（已抽到 ../lib/viewUtils 供测试）

// 把扁平列表组建成树
function buildTree(nodes) {
  const map = new Map()
  nodes.forEach((n) => map.set(n.id, { ...n, children: [] }))
  const roots = []
  map.forEach((node) => {
    if (node.parent_id && map.has(node.parent_id)) {
      map.get(node.parent_id).children.push(node)
    } else {
      roots.push(node)
    }
  })
  return roots.sort((a, b) => a.sort_order - b.sort_order)
}

// 当前已打开的目录「⋯」菜单关闭函数：保证同一时刻只存在一个菜单
let activeNodeMenuCloser = null

// ============ 单个树节点行（含 hover 菜单 / 内联编辑 / 拖拽） ============
function TreeNodeRow({
  node,
  depth,
  activeView,
  onNavigate,
  notify,
  reload,
  expanded,
  toggleExpand,
  sortable = false, // 是否启用 dnd-kit sortable（仅顶层节点）
  badge = null, // { articleCount, resourceCount } | null（当前节点的角标）
  badgesMap = {}, // 透传给子节点，让子节点也能拿到自己的角标
  guide = null, // 「一键创建并存入」默认目录引导：{ nodeId, name, onDismiss } | null
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [editing, setEditing] = useState(null) // null | 'rename' | 'new-child' | 'new-sibling'
  const [editText, setEditText] = useState(node.name)
  const [dragOver, setDragOver] = useState(false)
  const confirm = useConfirm()
  const inputRef = useRef(null)
  const menuBtnRef = useRef(null)
  const menuRef = useRef(null)
  const [menuPos, setMenuPos] = useState(null) // 「⋯」下拉菜单的 fixed 坐标（Portal 到 body）
  const rowRef = useRef(null)
  const [guidePos, setGuidePos] = useState(null) // 引导气泡的 fixed 坐标（Portal 到 body，避免被目录树滚动区裁切）

  // dnd-kit sortable（仅顶层节点启用）
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: node.id,
    disabled: !sortable,
  })
  const dndStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  // 高亮：当前就是这个节点，或者当前位于该节点的下级专题/文章页
  //   node:{uuid}                          → 节点详情页
  //   topic:{uuid}:{topicId}               → 该节点下的专题页
  //   article:{uuid}:{topicId}:custom:{id} → 该节点下的文章页
  const nodePrefix = `node:${node.id}`
  const topicPrefix = `topic:${node.id}:`
  const articlePrefix = `article:${node.id}:`
  const isActive =
    activeView === nodePrefix ||
    activeView?.startsWith(topicPrefix) ||
    activeView?.startsWith(articlePrefix)

  const hasChildren = node.children?.length > 0
  const isExpanded = expanded.has(node.id)
  // 本行是否为一键创建后的引导目标：高亮 + 右侧手指气泡
  const isGuided = !!guide && String(guide.nodeId) === String(node.id)

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  // 引导气泡定位：跟随本行的实际位置（目录树滚动 / 窗口缩放时同步校准）
  useEffect(() => {
    if (!isGuided) {
      setGuidePos(null)
      return
    }
    let raf = 0
    let tries = 0
    const update = () => {
      const rect = rowRef.current?.getBoundingClientRect()
      if (!rect) return false
      setGuidePos({ top: rect.top + rect.height / 2, left: rect.right + 18 })
      return true
    }
    // 节点可能晚于引导事件挂载（树加载中）时，逐帧重试直到测到位置
    const tick = () => {
      if (update()) return
      if (tries >= 60) return
      tries += 1
      raf = requestAnimationFrame(tick)
    }
    tick()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [isGuided, node.id, guide?.name])

  // 内联保存
  const commitEdit = async () => {
    const name = editText.trim()
    if (!name) {
      notify?.('名称不能为空')
      return
    }
    try {
      if (editing === 'rename') {
        await updateTreeNode(node.id, { name })
        notify?.(`已重命名为「${name}」`)
      } else if (editing === 'new-child') {
        await insertTreeNode({
          parent_id: node.id,
          name,
          node_type: 'dir',
          sort_order: node.children?.length || 0,
        })
        notify?.(`已新增子目录「${name}」`)
      } else if (editing === 'new-sibling') {
        await insertTreeNode({
          parent_id: node.parent_id,
          name,
          node_type: 'dir',
          sort_order: 999,
        })
        notify?.(`已新增同级目录「${name}」`)
      }
      setEditing(null)
      reload()
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    }
  }

  // 删除（软删除 + 二次确认）
  const handleDelete = async () => {
    setMenuOpen(false)
    const childCount = node.children?.length || 0
    const ok = await confirm({
      title: `确定删除目录「${node.name}」？`,
      desc: childCount > 0
        ? `该目录下还有 ${childCount} 个子目录，删除后将一并移入回收站，可随时恢复。`
        : '删除后将移入回收站，可随时恢复。',
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok) return
    try {
      await softDeleteTreeNode(node.id)
      notify?.(`已删除「${node.name}」（已移入回收站）`)
      reload()
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    }
  }

  // 拖拽处理
  const onDragStart = (e) => {
    e.dataTransfer.setData('text/plain', node.id)
    e.dataTransfer.effectAllowed = 'move'
  }
  const onDragOver = (e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOver(true)
  }
  const onDragLeave = () => setDragOver(false)
  const onDrop = async (e) => {
    e.preventDefault()
    setDragOver(false)
    const draggedId = e.dataTransfer.getData('text/plain')
    if (!draggedId || draggedId === node.id) return
    // 不允许把节点拖进自己的子树（避免环）
    let isDescendant = false
    const walk = (n) => {
      if (n.id === draggedId) isDescendant = true
      n.children?.forEach(walk)
    }
    walk(node)
    if (isDescendant) {
      notify?.('不能把节点拖进自己的子目录')
      return
    }
    try {
      await updateTreeNode(draggedId, { parent_id: node.id, sort_order: 999 })
      notify?.(`已移动到「${node.name}」下`)
      reload()
    } catch (err) {
      notify?.(`移动失败：${err.message}`)
    }
  }

  // 系统节点（is_system=true）只允许"新增子目录"，不允许重命名/删除/同级新增
  const locked = node.is_system

  // 目录菜单：点击外部 / Esc / 滚动 / 缩放 / 路由切换时关闭，并保证只存在一个菜单
  useEffect(() => {
    if (!menuOpen) return
    const close = () => setMenuOpen(false)
    activeNodeMenuCloser = close
    const onDocMouseDown = (e) => {
      const target = e.target
      if (menuRef.current?.contains(target)) return
      if (menuBtnRef.current?.contains(target)) return
      close()
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') close()
    }
    const onScrollOrResize = () => close()
    document.addEventListener('mousedown', onDocMouseDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
      if (activeNodeMenuCloser === close) activeNodeMenuCloser = null
    }
  }, [menuOpen, menuPos])

  // 路由切换（节点/专题/文章）时收起菜单
  useEffect(() => {
    setMenuOpen(false)
  }, [activeView])

  // 外部触发重命名（如 AI 助手「去修改目录名称」派发 kb-open-rename-node）：直接打开该目录的重命名输入框
  useEffect(() => {
    const onOpenRename = (e) => {
      if (String(e?.detail?.nodeId || '') !== String(node.id)) return
      if (locked) return
      setEditing('rename')
      setEditText(node.name)
    }
    window.addEventListener('kb-open-rename-node', onOpenRename)
    return () => window.removeEventListener('kb-open-rename-node', onOpenRename)
  }, [node.id, node.name, locked])

  return (
    <li ref={setNodeRef} style={dndStyle}>
      <div
        ref={rowRef}
        {...(sortable ? attributes : {})}
        {...(sortable ? listeners : {})}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`group flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
          dragOver ? 'bg-blue-50 ring-2 ring-blue-300' : ''
        } ${
          isActive
            ? 'bg-blue-50 font-medium text-blue-700'
            : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        } ${isGuided ? 'kb-node-guide-pulse' : ''}`}
      >
        {/* 拖拽手柄（仅顶层节点）— 始终占位，hover 仅改透明度，避免宽度抖动 */}
        {sortable ? (
          <span
            className="flex h-4 w-3 shrink-0 cursor-grab items-center justify-center text-gray-300 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing"
            title="拖动排序"
          >
            <svg viewBox="0 0 12 12" fill="currentColor" className="h-3 w-3">
              <circle cx="4" cy="2" r="1" /><circle cx="8" cy="2" r="1" />
              <circle cx="4" cy="6" r="1" /><circle cx="8" cy="6" r="1" />
              <circle cx="4" cy="10" r="1" /><circle cx="8" cy="10" r="1" />
            </svg>
          </span>
        ) : (
          <span className="h-4 w-3 shrink-0" aria-hidden="true" />
        )}

        {/* 展开箭头：仅当有子节点时渲染；叶子节点用等宽透明占位，保证文字对齐 */}
        {hasChildren ? (
          <button
            onClick={() => toggleExpand(node.id)}
            className="flex h-4 w-4 shrink-0 items-center justify-center"
          >
            <ChevronDownIcon
              className={`h-3.5 w-3.5 text-gray-400 transition-transform ${
                isExpanded ? '' : '-rotate-90'
              }`}
            />
          </button>
        ) : (
          <span className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}

        <FolderIcon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-600' : 'text-gray-400'}`} />

        {/* 名称区（普通态 / 内联编辑态） */}
        {editing ? (
          <input
            ref={inputRef}
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitEdit()
              if (e.key === 'Escape') setEditing(null)
            }}
            onBlur={commitEdit}
            placeholder="请输入目录名称"
            className="min-w-0 flex-1 rounded-md border border-blue-400 px-2 py-0.5 text-sm outline-none"
          />
        ) : (
          <div className="group/name relative min-w-0 flex-1">
            <button
              onClick={() => onNavigate(`node:${node.id}`)}
              className="block w-full truncate text-left"
            >
              {node.name}
            </button>
            {/* 悬停时显示完整名称的黑色 tooltip（下方弹出，hover 仅切透明度，不引发布局） */}
            <div className="pointer-events-none absolute left-0 top-full z-50 mt-1 whitespace-nowrap rounded-md bg-gray-900 px-2.5 py-1.5 text-xs text-white shadow-lg opacity-0 transition-opacity duration-150 group-hover/name:opacity-100">
              {node.name}
            </div>
          </div>
        )}

        {/* 数据角标：文章数 + 附件数（来自 badgesMap 聚合查询） */}
        {badge && (badge.articleCount > 0 || badge.resourceCount > 0) && (
          <span className="flex shrink-0 items-center gap-1">
            {badge.articleCount > 0 && (
              <span
                title={`共 ${badge.articleCount} 篇文章`}
                className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gray-100/80 px-1 text-[10px] font-medium tabular-nums leading-none text-gray-500 ring-1 ring-gray-200/60"
              >
                {badge.articleCount}
              </span>
            )}
            {badge.resourceCount > 0 && (
              <span
                title={`共 ${badge.resourceCount} 个附件`}
                className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-blue-50 px-1 text-[10px] font-medium tabular-nums leading-none text-blue-600 ring-1 ring-blue-100"
              >
                {badge.resourceCount}
              </span>
            )}
          </span>
        )}

        {/* hover 时显示 ... 菜单 — 始终占位，仅透明度切换；隐藏时不拦截鼠标 */}
        <div className="relative shrink-0 opacity-0 transition-opacity group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto">
          <button
            ref={menuBtnRef}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              if (!menuOpen) {
                // 打开本菜单前先关闭其他目录已打开的菜单
                activeNodeMenuCloser?.()
                const rect = menuBtnRef.current?.getBoundingClientRect()
                if (rect) {
                  const menuWidth = 144 // w-36 = 9rem
                  const menuHeight = 152 // 预留最大项数高度
                  const gap = 4
                  const spaceBelow = window.innerHeight - rect.bottom
                  const showAbove = spaceBelow < menuHeight + gap
                  const top = showAbove ? rect.top - menuHeight - gap : rect.bottom + gap
                  let left = rect.right - menuWidth
                  if (left < 8) left = 8
                  if (left + menuWidth > window.innerWidth - 8) left = window.innerWidth - menuWidth - 8
                  setMenuPos({ top, left })
                }
              }
              setMenuOpen((v) => !v)
            }}
            className="flex h-5 w-5 items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700"
          >
            ⋯
          </button>
          {menuOpen && menuPos && createPortal(
            <div
              ref={menuRef}
              className="fixed z-[9999] w-36 rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
              style={{ top: menuPos.top, left: menuPos.left }}
            >
              {!locked && (
                <button
                  onClick={() => {
                    setEditing('new-sibling')
                    setEditText('')
                    setMenuOpen(false)
                  }}
                  className="block w-full px-3 py-1.5 text-left text-xs text-gray-600 hover:bg-gray-50"
                >
                  新增同级目录
                </button>
              )}
              <button
                onClick={() => {
                  setEditing('new-child')
                  setEditText('')
                  setMenuOpen(false)
                  toggleExpand(node.id)
                }}
                className="block w-full px-3 py-1.5 text-left text-xs text-gray-600 hover:bg-gray-50"
              >
                新增子目录
              </button>
              {!locked && (
                <button
                  onClick={() => {
                    setEditing('rename')
                    setEditText(node.name)
                    setMenuOpen(false)
                  }}
                  className="block w-full px-3 py-1.5 text-left text-xs text-gray-600 hover:bg-gray-50"
                >
                  重命名
                </button>
              )}
              {!locked && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handleDelete()
                  }}
                  className="block w-full px-3 py-1.5 text-left text-xs text-red-600 hover:bg-red-50"
                >
                  删除
                </button>
              )}
              {locked && (
                <div className="block px-3 py-1.5 text-left text-[11px] text-gray-400">
                  系统目录，已锁定
                </div>
              )}
            </div>,
            document.body
          )}
        </div>

        {/* 一键创建并存入后的轻量引导：Portal 到 body 并用 fixed 定位（避免被目录树滚动区裁切）。
            外层 pointer-events-none，不挡目录点击；仅气泡内按钮可点。 */}
        {isGuided && guidePos && createPortal(
          <div
            data-struct-guide
            className="pointer-events-none fixed z-[80] w-[320px] -translate-y-1/2"
            style={{ top: guidePos.top, left: guidePos.left }}
          >
            <div className="kb-guide-in pointer-events-auto relative rounded-xl border border-blue-100 bg-white px-4 py-3.5 shadow-[0_8px_24px_rgba(37,99,235,0.14)]">
              {/* 指向左侧「默认目录」行的箭头：与卡片同底色同描边，向右压过边框 1px 消除接缝 */}
              <svg
                viewBox="0 0 11 20"
                width="11"
                height="20"
                aria-hidden="true"
                className="absolute top-1/2 -left-[10px] -translate-y-1/2"
              >
                <path d="M11 0 L0 10 L11 20" fill="#ffffff" stroke="#dbeafe" strokeWidth="1" />
              </svg>
              <div className="flex items-start gap-1.5">
                {/* 朝左的小手：与左侧三角一起指向「默认目录」这一行 */}
                <span className="kb-hand-nudge mt-0 shrink-0" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-6 w-6 text-blue-500"
                    style={{ transform: 'rotate(-90deg)' }}
                  >
                    <path d="M9 11V6.5a1.5 1.5 0 0 1 3 0V11" />
                    <path d="M12 11V9.5a1.5 1.5 0 0 1 3 0V11" />
                    <path d="M15 11V9a1.5 1.5 0 0 1 3 0v6a5 5 0 0 1-5 5h-2a4 4 0 0 1-4-4v-3a1.5 1.5 0 0 1 3 0v1" />
                  </svg>
                </span>
                <p className="text-sm leading-6 text-gray-600">{structGuideText(guide.name || node.name)}</p>
              </div>
              <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-gray-100 pt-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    guide.onDismiss?.()
                  }}
                  className="rounded-lg px-2 py-1 text-[13px] text-gray-500 transition hover:bg-gray-50 hover:text-gray-700"
                >
                  知道了
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    guide.onDismiss?.()
                    // 复用侧边栏已有的重命名入口：直接打开该目录的重命名输入框
                    window.dispatchEvent(new CustomEvent('kb-open-rename-node', { detail: { nodeId: node.id } }))
                  }}
                  className="rounded-lg bg-blue-600 px-2.5 py-1 text-[13px] font-medium text-white transition hover:bg-blue-700"
                >
                  去改名
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>

      {/* 子节点 */}
      {isExpanded && hasChildren && (
        <ul className="mt-0.5 space-y-0.5 border-l border-gray-100 pl-5">
          {node.children.map((child) => (
            <TreeNodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              activeView={activeView}
              onNavigate={onNavigate}
              notify={notify}
              reload={reload}
              expanded={expanded}
              toggleExpand={toggleExpand}
              badge={badgesMap?.[child.id]}
              badgesMap={badgesMap}
              guide={guide}
            />
          ))}
        </ul>
      )}

      </li>
  )
}

// ============ 回收站「7 天自动彻底删除」倒计时 ============
const AUTO_PURGE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

// 根据 deleted_at 计算自动彻底删除的剩余天数；超过 7 天则进入「即将彻底删除」兜底态
function PurgeCountdown({ deletedAt }) {
  if (!deletedAt) return null
  const deleted = new Date(deletedAt).getTime()
  if (Number.isNaN(deleted)) return null
  const remaining = AUTO_PURGE_DAYS * DAY_MS - (Date.now() - deleted)
  if (remaining <= 0) {
    return (
      <span className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-500">
        即将彻底删除
      </span>
    )
  }
  const days = Math.ceil(remaining / DAY_MS)
  return <span className="shrink-0 text-xs text-gray-400">还剩 {days} 天自动彻底删除</span>
}

// ============ 回收站抽屉 ============
function RecycleBin({ onClose, notify, reloadTree }) {
  const [tab, setTab] = useState('nodes') // 'nodes' | 'docs'
  const [nodes, setNodes] = useState([])
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const confirm = useConfirm()

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const [deletedNodes, deletedDocs] = await Promise.all([
        fetchDeletedNodes(),
        fetchDeletedStageResources(),
      ])
      setNodes(deletedNodes)
      setDocs(deletedDocs)
    } catch (err) {
      setError(err.message || '加载回收站失败')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [])

  const handlePurgeNode = async (n) => {
    try {
      await purgeTreeNode(n.id)
      notify?.(`已彻底删除「${n.name}」`)
      load()
    } catch (err) {
      notify?.(`彻底删除失败：${err.message}`)
    }
  }

  const handlePurgeDoc = async (d) => {
    try {
      await purgeStageResource(d.id, d.storage_path)
      notify?.(`已彻底删除「${d.name || d.file_name}」`)
      load()
    } catch (err) {
      notify?.(`彻底删除失败：${err.message}`)
    }
  }

  // 彻底删除（二次确认后执行）
  const confirmPurgeNode = async (n) => {
    const ok = await confirm({
      title: `彻底删除「${n.name}」？`,
      desc: '将同时删除云端文件，不可恢复。',
      confirmText: '彻底删除',
      variant: 'danger',
    })
    if (!ok) return
    await handlePurgeNode(n)
  }

  const confirmPurgeDoc = async (d) => {
    const ok = await confirm({
      title: `彻底删除「${d.name || d.file_name}」？`,
      desc: '将同时删除云端文件，不可恢复。',
      confirmText: '彻底删除',
      variant: 'danger',
    })
    if (!ok) return
    await handlePurgeDoc(d)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between px-8 pb-5 pt-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50">
              <TrashIcon className="h-6 w-6 text-blue-500" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-gray-900">回收站</h3>
              <p className="mt-0.5 text-sm text-gray-400">集中查看和管理已删除的内容</p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 transition hover:text-gray-600">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 提示条 */}
        <div className="mx-8 flex items-center gap-2 rounded-xl bg-blue-50/60 px-4 py-3">
          <svg className="h-4 w-4 shrink-0 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="text-sm text-gray-500">
            彻底删除后，内容将无法恢复
          </p>
        </div>

        {/* Tab 切换 */}
        <div className="mt-4 flex gap-6 border-b border-gray-100 px-8">
          <button
            onClick={() => setTab('nodes')}
            className={`flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition ${
              tab === 'nodes'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-gray-400 hover:text-gray-600'
            }`}
          >
            已删除目录
            <span className={`rounded-md px-1.5 py-0.5 text-xs ${tab === 'nodes' ? 'bg-blue-50 text-blue-600' : 'bg-gray-100 text-gray-400'}`}>
              {nodes.length}
            </span>
          </button>
          <button
            onClick={() => setTab('docs')}
            className={`flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition ${
              tab === 'docs'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-gray-400 hover:text-gray-600'
            }`}
          >
            已删除文档
            <span className={`rounded-md px-1.5 py-0.5 text-xs ${tab === 'docs' ? 'bg-blue-50 text-blue-600' : 'bg-gray-100 text-gray-400'}`}>
              {docs.length}
            </span>
          </button>
        </div>

        {/* 内容区 */}
        <div className="max-h-[50vh] flex-1 overflow-y-auto px-8 py-5">
          {loading ? (
            <PageState type="loading" compact />
          ) : error ? (
            <PageState type="error" compact description={error} onRetry={load} />
          ) : tab === 'nodes' ? (
            nodes.length === 0 ? (
              <PageState type="empty" compact title="回收站为空" />
            ) : (
              <>
                <div className="overflow-hidden rounded-xl border border-gray-100">
                  {nodes.map((n, i) => (
                    <div key={n.id} className={`flex items-center gap-4 px-5 py-4 ${i !== nodes.length - 1 ? 'border-b border-gray-50' : ''}`}>
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gray-50">
                        <FolderIcon className="h-5 w-5 text-gray-400" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-gray-800">{n.name}</p>
                        <p className="mt-0.5 text-xs text-gray-400">目录 · 示例内容</p>
                      </div>
                      <PurgeCountdown deletedAt={n.deleted_at} />
                      <button
                        onClick={async () => {
                          try {
                            await restoreTreeNode(n.id)
                            notify?.(`已恢复「${n.name}」`)
                            load()
                            reloadTree()
                          } catch (err) {
                            notify?.(`恢复失败：${err.message}`)
                          }
                        }}
                        className="rounded-lg border border-blue-100 px-4 py-1.5 text-sm font-medium text-blue-600 transition hover:bg-blue-50"
                      >
                        恢复
                      </button>
                      <button
                        onClick={() => confirmPurgeNode(n)}
                        className="rounded-lg border border-red-100 bg-red-50/50 px-4 py-1.5 text-sm font-medium text-red-500 transition hover:bg-red-50"
                      >
                        彻底删除
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )
          ) : docs.length === 0 ? (
            <PageState type="empty" compact title="没有已删除的文档" />
          ) : (
            <>
              <div className="overflow-hidden rounded-xl border border-gray-100">
                {docs.map((d, i) => (
                  <div key={d.id} className={`flex items-center gap-4 px-5 py-4 ${i !== docs.length - 1 ? 'border-b border-gray-50' : ''}`}>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gray-50">
                      <FileIcon className="h-5 w-5 text-gray-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-800">{d.name || d.file_name}</p>
                      <p className="mt-0.5 text-xs text-gray-400">文档 · 示例内容</p>
                    </div>
                    <PurgeCountdown deletedAt={d.deleted_at} />
                    <button
                      onClick={async () => {
                        try {
                          await restoreStageResource(d.id)
                          notify?.(`已恢复「${d.name || d.file_name}」`)
                          load()
                        } catch (err) {
                          notify?.(`恢复失败：${err.message}`)
                        }
                      }}
                      className="rounded-lg border border-blue-100 px-4 py-1.5 text-sm font-medium text-blue-600 transition hover:bg-blue-50"
                    >
                      恢复
                    </button>
                    <button
                      onClick={() => confirmPurgeDoc(d)}
                      className="rounded-lg border border-red-100 bg-red-50/50 px-4 py-1.5 text-sm font-medium text-red-500 transition hover:bg-red-50"
                    >
                      彻底删除
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 底部 */}
        <div className="flex items-center justify-end border-t border-gray-100 bg-gray-50/50 px-8 py-4">
          <button
            onClick={onClose}
            className="rounded-lg bg-blue-600 px-6 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  )
}

// ============ 多端知识库切换（从 kb_workspaces 动态读取） ============
export function PlatformSwitcher({ onHome }) {
  const { currentPlatform, setCurrentPlatform, workspaces } = usePlatform()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  // 完全从数据库读取，不再写死
  const list = (workspaces || [])
    .filter((w) => w.is_active)
    .map((w) => ({ key: w.platform, id: w.id, label: w.name, icon: w.icon, color: w.color }))

  // 当前选中端（取数据库里的）
  const currentW = (workspaces || []).find((w) => w.platform === currentPlatform)
  const title = currentW?.name || '产品知识库'
  const iconBg = currentW?.color || '#2563eb'
  const iconText = currentW?.icon || '知'

  // 点击外部关闭下拉
  useEffect(() => {
    if (!open) return
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  // 新用户「白板」：无任何激活工作空间时，不展示下拉框，只显示占位文案
  if (list.length === 0) {
    return (
      <div className="relative px-3 pt-3">
        <div className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-base font-bold text-gray-400">
            —
          </div>
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-gray-400">
            暂无工作空间
          </span>
        </div>
      </div>
    )
  }

  return (
    <div ref={ref} className="relative px-3 pt-3">
      <div
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 transition hover:bg-gray-100"
      >
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold text-white shadow-sm"
          style={{ backgroundColor: iconBg }}
        >
          {iconText}
        </div>
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-gray-900">
          {title}
        </span>
        <ChevronDownIcon
          className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </div>

      {open && (
        <div className="absolute left-3 right-3 top-full z-50 mt-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
          {list.map((p) => {
            const active = p.key === currentPlatform
            return (
              <button
                key={p.key}
                onClick={() => {
                  setCurrentPlatform(p.key, p.id)
                  setOpen(false)
                  onHome?.()
                }}
                className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition hover:bg-gray-50 ${
                  active ? 'font-medium text-blue-600' : 'text-gray-700'
                }`}
              >
                {p.label}
                {active && (
                  <svg className="h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ============ Sidebar 主组件 ============
export default function Sidebar({ activeView, onNavigate, search, onSearch, notify, formCount, overviewStats, refreshSignal, switching = false }) {
  const { currentPlatform, currentWorkspace, workspaces, createWorkspace } = usePlatform()
  // /help 路由下主菜单默认收起：进入帮助中心时自动收起，离开后自动恢复原展开状态
  const isHelpView = activeView === 'help' || String(activeView || '').startsWith('help:')
  const [helpMenuOpen, setHelpMenuOpen] = useState(false)
  useEffect(() => {
    if (isHelpView) setHelpMenuOpen(false)
  }, [isHelpView])
  const menuCollapsed = isHelpView && !helpMenuOpen
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [expandedStages, setExpandedStages] = useState(() => new Set())
  const [expandedTree, setExpandedTree] = useState(() => new Set())
  const treeNodes = useTreeStore((s) => s.treeNodes)
  const treeLoading = useTreeStore((s) => s.loading)
  const badgesMap = useTreeStore((s) => s.badgesMap)
  const loadTree = useTreeStore((s) => s.loadTree)
  const invalidateTreeCache = useTreeStore((s) => s.invalidateTreeCache)
  const optimisticAppendNode = useTreeStore((s) => s.optimisticAppendNode)
  const applyRootSortOrder = useTreeStore((s) => s.applyRootSortOrder)
  const [showRecycle, setShowRecycle] = useState(false)
  const [showNewRoot, setShowNewRoot] = useState(false)
  const [showNewWorkspace, setShowNewWorkspace] = useState(false)
  const [wsForm, setWsForm] = useState({ platform: '', name: '', description: '' })
  const [wsSaving, setWsSaving] = useState(false)
  // P0 角标：自动汇入项数（DB 中 tags='P0' 的文章+资源） + 自定义项数（localStorage）
  const [p0AutoCount, setP0AutoCount] = useState(0)
  const [p0CustomCount, setP0CustomCount] = useState(0)
  // 新手引导气泡：有工作空间但还没有任何知识库目录时提示点击「新增知识库」
  const [showNewbieTip, setShowNewbieTip] = useState(false)
  // 一键创建并存入成功后的默认目录引导：{ nodeId, name } | null（只出现一次）
  const [structGuide, setStructGuide] = useState(null)
  // 小屏（目录树放不下气泡）：改用顶部 toast 指引
  const [structGuideToast, setStructGuideToast] = useState(false)
  const kw = search.trim().toLowerCase()

  // dnd-kit 传感器：PointerSensor 加 5px 延迟，避免和点击展开冲突
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const activeStageNo = stageNoOfView(activeView)
  const activeTopicKey = topicKeyOfView(activeView)

  // 拉取目录树：写入 Zustand store，左侧目录与右侧总览共用同一份数据
  // 请求锁由 store 内部处理（token + 缓存），此处不需要再加锁
  const reloadTree = async () => {
    try {
      invalidateTreeCache(currentPlatform)
      await loadTree(currentPlatform)
    } catch (err) {
      notify?.(`加载目录树失败：${err.message}`)
    }
  }

  const submitCreateWorkspace = async () => {
    if (wsSaving) return
    setWsSaving(true)
    try {
      await createWorkspace({
        platform: wsForm.platform.trim(),
        name: wsForm.name.trim(),
        description: wsForm.description.trim(),
      })
      setShowNewWorkspace(false)
      notify?.('工作空间已创建')
    } catch (err) {
      notify?.(`创建空间失败：${err.message}`)
    } finally {
      setWsSaving(false)
    }
  }

  // 仅 mount 时拉一次；refreshSignal 和 activeView 变化时不再重复拉
  useEffect(() => {
    reloadTree()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 加载 P0 角标数：自动汇入项（DB tags='P0' 的文章+资源） + 自定义项（localStorage）
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const uid = await getCurrentUserId()
        if (!uid) return
        const items = await fetchP0Items()
        if (cancelled) return
        setP0AutoCount(items?.length || 0)
        const cl = loadP0Checklist(uid, currentPlatform)
        setP0CustomCount(cl.customItems.length)
      } catch { /* 静默降级，角标回退到写死的 18 */ }
    })()
    return () => { cancelled = true }
  }, [currentPlatform, refreshSignal])

  // refreshSignal 变化（切换端成功 / 增删文件）时刷新一次角标
  useEffect(() => {
    if (refreshSignal) reloadTree()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal])

  // 快捷键：按 / 聚焦搜索框
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault()
        document.getElementById('sidebar-search-input')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggleSection = (title) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(title)) next.delete(title)
      else next.add(title)
      return next
    })
  }
  const toggleStage = (no) => {
    setExpandedStages((prev) => {
      const next = new Set(prev)
      if (next.has(no)) next.delete(no)
      else next.add(no)
      return next
    })
  }
  const toggleTree = (id) => {
    setExpandedTree((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // ============ 一键创建并存入成功：默认目录轻量引导 ============
  // 只出现一次：关闭后本次不再出现；不做永久静默，避免误点一下以后都看不到引导
  const dismissStructGuide = () => {
    setStructGuide(null)
    setStructGuideToast(false)
  }

  useEffect(() => {
    let fallbackTimer = 0
    const onGuide = (e) => {
      const nodeId = String(e?.detail?.nodeId || '')
      if (!nodeId) return
      const name = String(e?.detail?.name || '').trim() || '默认目录'
      // 展开「我的知识库」分组，避免目录被折叠看不到
      setCollapsed((prev) => {
        if (!prev.has('我的知识库')) return prev
        const next = new Set(prev)
        next.delete('我的知识库')
        return next
      })
      // 沿 parent_id 展开父链，保证引导目标可见
      const chain = []
      let cursor = treeNodes.find((n) => String(n.id) === nodeId)
      let guard = 0
      while (cursor?.parent_id && guard < 20) {
        chain.push(cursor.parent_id)
        cursor = treeNodes.find((n) => String(n.id) === String(cursor.parent_id))
        guard += 1
      }
      if (chain.length) {
        setExpandedTree((prev) => {
          const next = new Set(prev)
          chain.forEach((id) => next.add(id))
          return next
        })
      }
      // 小屏改为顶部 toast 指引，避免气泡超出可视区域
      setStructGuideToast(window.matchMedia('(max-width: 1023px)').matches)
      setStructGuide({ nodeId, name })
      // 兜底：目录旁气泡最终没能渲染出来（树未加载 / 当前工作区为空 / 被折叠）时，
      // 改用顶部 toast，保证同一条引导一定可见
      window.clearTimeout(fallbackTimer)
      fallbackTimer = window.setTimeout(() => {
        if (!document.querySelector('[data-struct-guide]')) setStructGuideToast(true)
      }, 1200)
    }
    window.addEventListener('kb-guide-new-default-node', onGuide)
    return () => {
      window.clearTimeout(fallbackTimer)
      window.removeEventListener('kb-guide-new-default-node', onGuide)
    }
  }, [treeNodes])

  // 不阻塞任何操作：气泡本身 pointer-events-none，只有按钮可点；
  // 仅「知道了 / 去改名 / 点击外部区域 / Esc」会关闭
  useEffect(() => {
    if (!structGuide) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') dismissStructGuide()
    }
    // 点击引导框以外的区域即关闭（气泡与顶部 toast 共用 data-struct-guide 标记）
    const onPointerDown = (e) => {
      if (e.target?.closest?.('[data-struct-guide]')) return
      dismissStructGuide()
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown, true)
    }
  }, [structGuide])

  // 渲染强拦截：currentWorkspace 为空（工作空间已被删除或尚未创建）时，目录树无条件清空，
  // 绝不允许渲染任何残留的幽灵节点。有工作空间时才用 store 的 treeNodes 正常建树。
  const treeRoots = currentWorkspace ? buildTree(treeNodes) : []

  // ============ 新手引导气泡（左侧确实无目录且数据已加载完毕时提示） ============
  // 第一步：新用户登录、还没有任何工作空间（workspaces.length === 0，左上角「暂无工作空间」）时，
  //         不显示气泡，把注意力留给右侧主视觉的大按钮「开始创建空间」。
  // 第二步：创建了第一个工作空间（workspaces.length > 0）但左侧目录依然为空（treeNodes 为空）、
  //         且不在加载中 / 切换 Loading 中时，才显示「还没有知识库」气泡。
  // 删除守卫：删除当前工作空间会瞬间把 currentWorkspace 置空并清空目录树，必须连同
  //         currentWorkspace 不存在一起拦截，避免把「删除残影」误判成新手引导气泡。
  // 数据守卫：若左侧目录为空但「手边表单」仍有文件（formCount > 0），说明工作空间并非
  //         「一丁点数据都没有」，此时显示「还没有知识库」会很违和，必须拦截。
  useEffect(() => {
    if (treeLoading || switching || !currentWorkspace || treeNodes.length > 0 || workspaces.length === 0) {
      setShowNewbieTip(false)
      return
    }
    if (formCount && formCount > 0) {
      setShowNewbieTip(false)
      return
    }
    // 数据加载完毕且确认为空：延迟 500ms 平滑淡入
    const t = setTimeout(() => setShowNewbieTip(true), 500)
    return () => clearTimeout(t)
  }, [treeLoading, switching, currentWorkspace, treeNodes.length, workspaces.length, formCount])

  // 气泡的消失只由两个交互触发，全部内联在「+ 新增知识库」按钮上：
  //   1) onMouseEnter —— 鼠标真实悬停到按钮边缘即平滑淡出（opacity:0 + pointer-events:none）
  //   2) onClick —— 点击按钮即关闭（并打开新增弹窗）
  // 不再有任何 setTimeout 自动隐藏、也不再响应 Click Outside。

  // ============ dnd-kit 顶层节点拖拽排序 ============
  const handleDragEnd = async (event) => {
    const { active, over } = event
    if (!over || active.id === over.id) return

    // 仅顶层之间拖动（如果 over 不是顶层则忽略）
    const activeIdx = treeRoots.findIndex((n) => n.id === active.id)
    const overIdx = treeRoots.findIndex((n) => n.id === over.id)
    if (activeIdx < 0 || overIdx < 0) return

    const reordered = arrayMove(treeRoots, activeIdx, overIdx)
    // 用新顺序给每个顶层节点重排 sort_order = 新数组下标（0, 1, 2...）
    const updates = reordered.map((node, idx) => ({
      id: node.id,
      sort_order: idx,
    }))

    // 乐观更新：松手瞬间先本地重写 store 里的 sort_order，
    // 左侧目录与右侧「知识阶段」卡片同步秒变，再落库 + 后台回源校准。
    applyRootSortOrder(reordered.map((n) => n.id))

    // 持久化到 Supabase
    try {
      for (const u of updates) {
        await updateTreeNode(u.id, { sort_order: u.sort_order })
      }
      // 取被拖动节点的新位置编号，做更具体的反馈
      const movedNode = reordered[overIdx]
      const positionText = overIdx + 1
      notify?.(`排序成功：「${movedNode.name}」已移到第 ${positionText} 位`)
    } catch (err) {
      notify?.(`排序保存失败：${err.message}`)
    } finally {
      // 重新拉取目录树（写入 Zustand store，左侧树 + 右侧总览自动联动）
      await reloadTree()
    }
  }

  // 帮助中心下主菜单收起：只保留展开按钮，展开后恢复完整菜单
  if (menuCollapsed) {
    return (
      <aside className="flex h-full w-[56px] shrink-0 flex-col items-center border-r border-gray-200 bg-white py-3">
        <button
          type="button"
          onClick={() => setHelpMenuOpen(true)}
          title="展开主菜单"
          aria-label="展开主菜单"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-800"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="9" y1="3" x2="9" y2="21" />
          </svg>
        </button>
      </aside>
    )
  }

  return (
    <aside className="flex h-full w-[260px] shrink-0 flex-col border-r border-gray-200 bg-white">
      {isHelpView && (
        <div className="flex justify-end px-3 pt-2">
          <button
            type="button"
            onClick={() => setHelpMenuOpen(false)}
            title="收起主菜单"
            aria-label="收起主菜单"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
            </svg>
          </button>
        </div>
      )}
      {/* Logo + 多端切换 */}
      <PlatformSwitcher onHome={() => onNavigate('overview')} />

      <p className="px-5 pb-4 pt-2 text-xs text-gray-400">
        {platformMeta(currentPlatform).subtitle}
      </p>

      {/* 搜索框 */}
      <div className="px-4 pb-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            id="sidebar-search-input"
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={platformMeta(currentPlatform).searchPlaceholder}
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-9 pr-9 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          />
          {search.trim() && (
            <button
              onClick={() => onSearch('')}
              className="absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-gray-200 text-gray-500 transition hover:bg-gray-300 hover:text-gray-700"
            >
              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* 菜单 */}
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2 pb-4">
        {navSections.map((section, idx) => {
          // 用真实数据库统计覆盖写死的角标数字
          const overrideCount = (it) => {
            if (it.view === 'forms' && formCount != null) return formCount
            // 最近更新：无工作空间/统计未就绪时一律显示 0，避免回落到 data.js 的占位数字 50
            if (it.view === 'recent') return overviewStats?.recentResourceCount || 0
            if (overviewStats) {
              if (it.view === 'overview') return (overviewStats.resourceCount || 0) + (overviewStats.articleCount || 0)
            }
            if (it.view === 'p0') return p0AutoCount + p0CustomCount
            return it.count
          }
          const items = kw
            ? section.items.filter((it) => it.label.toLowerCase().includes(kw))
            : section.items.map((it) => ({ ...it, count: overrideCount(it) }))
          if (items.length === 0) return null

          const isCollapsed = section.title && collapsed.has(section.title)

          return (
            <div key={idx} className="mb-1">
              {section.title ? (
                <button
                  onClick={() => toggleSection(section.title)}
                  className="flex w-full items-center justify-between px-3 pb-1 pt-3 text-left"
                >
                  <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                    {section.title}
                  </span>
                  <ChevronDownIcon
                    className={`h-3.5 w-3.5 text-gray-400 transition-transform ${
                      isCollapsed ? '-rotate-90' : ''
                    }`}
                  />
                </button>
              ) : null}

              {!isCollapsed && (
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    // 阶段项（stage:xx）支持展开下级专题
                    if (item.view?.startsWith('stage:')) {
                      const no = item.view.split(':')[1]
                      const stage = stages.find((s) => s.no === no)
                      const isActive = activeStageNo === no
                      const isExpanded = expandedStages.has(no)
                      return (
                        <li key={item.label}>
                          <div
                            className={`group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                              isActive
                                ? 'bg-blue-50 font-medium text-blue-700'
                                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                            }`}
                          >
                            <button
                              onClick={() => toggleStage(no)}
                              aria-label={isExpanded ? '收起下级目录' : '展开下级目录'}
                              className="flex h-4 w-4 shrink-0 items-center justify-center"
                            >
                              <ChevronDownIcon
                                className={`h-3.5 w-3.5 text-gray-400 transition-transform ${
                                  isExpanded ? '' : '-rotate-90'
                                }`}
                              />
                            </button>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold tabular-nums ${
                                isActive
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-gray-100 text-gray-500 group-hover:bg-gray-200'
                              }`}
                            >
                              {no}
                            </span>
                            <button
                              onClick={() => onNavigate(item.view)}
                              className="flex min-w-0 flex-1 items-center text-left"
                            >
                              <span className="flex-1 truncate">{item.label.replace(/^\d+\s*/, '')}</span>
                            </button>
                            <span className="flex shrink-0 items-center gap-1">
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                                  isActive
                                    ? 'bg-blue-100 text-blue-600'
                                    : 'bg-gray-100 text-gray-400'
                                }`}
                              >
                                {item.count}
                              </span>
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                                  isActive
                                    ? 'bg-blue-100 text-blue-600'
                                    : 'bg-gray-100 text-gray-400'
                                }`}
                              >
                                表 {overviewStats?.stageStats?.[no]?.resources ?? stage?.tables ?? 0}
                              </span>
                            </span>
                          </div>
                          {isExpanded && stage?.subtopics && (
                            <ul className="mt-0.5 space-y-0.5 border-l border-gray-100 pl-6">
                              {stage.subtopics.map((sub) => {
                                const topicKey = `${no}:${sub.no}`
                                const isTopicActive = activeTopicKey === topicKey
                                return (
                                  <li key={sub.no}>
                                    <button
                                      onClick={() => onNavigate(`topic:${no}:${sub.no}`)}
                                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                                        isTopicActive
                                          ? 'bg-blue-50 font-medium text-blue-700'
                                          : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                                      }`}
                                    >
                                      <span
                                        className={`h-1 w-1 shrink-0 rounded-full ${
                                          isTopicActive ? 'bg-blue-500' : 'bg-gray-300'
                                        }`}
                                      />
                                      <span className="flex-1 truncate text-left">{sub.title}</span>
                                      <span className="shrink-0 text-[11px] tabular-nums text-gray-400">
                                        {sub.desc.split(' ')[0]}
                                      </span>
                                    </button>
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                        </li>
                      )
                    }

                    const Icon = iconMap[item.icon]
                    const active = item.view === activeView
                    return (
                      <li key={item.label}>
                        <button
                          onClick={() => onNavigate(item.view)}
                          className={`group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                            active
                              ? 'bg-blue-50 font-medium text-blue-700'
                              : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-blue-600' : 'text-gray-400 group-hover:text-gray-500'
                            }`}
                          />
                          <span className="flex-1 truncate text-left">{item.label}</span>
                          {item.view !== 'overview' && (
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                                active
                                  ? 'bg-blue-100 text-blue-600'
                                  : 'bg-gray-100 text-gray-400 group-hover:bg-gray-200 group-hover:text-gray-500'
                              }`}
                            >
                              {item.count}
                            </span>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })}

        {/* ============ 自定义知识目录树（Supabase 持久化） ============ */}
        {!kw && (
          <div className="mb-1">
            <button
              onClick={() => toggleSection('我的知识库')}
              className="flex w-full items-center justify-between px-3 pb-1 pt-3 text-left"
            >
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                我的知识库
              </span>
              <ChevronDownIcon
                className={`h-3.5 w-3.5 text-gray-400 transition-transform ${
                  collapsed.has('我的知识库') ? '-rotate-90' : ''
                }`}
              />
            </button>
            {!collapsed.has('我的知识库') && (
              <div>
                {treeRoots.length === 0 ? null : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={treeRoots.map((n) => n.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <ul className="space-y-0.5">
                        {treeRoots.map((node) => (
                          <TreeNodeRow
                            key={node.id}
                            node={node}
                            depth={0}
                            activeView={activeView}
                            onNavigate={onNavigate}
                            notify={notify}
                            reload={reloadTree}
                            expanded={expandedTree}
                            toggleExpand={toggleTree}
                            sortable
                            badge={badgesMap[node.id]}
                            badgesMap={badgesMap}
                            guide={!structGuideToast && structGuide ? { ...structGuide, onDismiss: dismissStructGuide } : null}
                          />
                        ))}
                      </ul>
                    </SortableContext>
                  </DndContext>
                )}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* 底部固定：新增知识库 + 回收站 */}
      <div className="border-t border-gray-200 px-4 pb-4 pt-4">
        <div className="relative">
          <button
            onMouseEnter={() => setShowNewbieTip(false)}
            onClick={() => {
              // 还没有任何工作空间时，禁止直接建知识库目录，改为引导先创建空间
              if (!workspaces || workspaces.length === 0) {
                setWsForm({ platform: currentPlatform, name: '', description: '' })
                setShowNewWorkspace(true)
              } else {
                setShowNewRoot(true)
              }
              setShowNewbieTip(false)
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            新增知识库
          </button>

          {/* 新手引导气泡：外层定位垂直居中，内层做淡入+上浮+缩放动画 */}
          <div
            className="absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2"
          >
            <div
              className={`transition-all ease-out ${
                showNewbieTip
                  ? 'duration-[400ms] translate-y-0 scale-100 opacity-100'
                  : 'pointer-events-none duration-[300ms] translate-y-2 scale-95 opacity-0'
              }`}
            >
              <div className="relative flex w-[300px] animate-[kb-tip-nudge_2.5s_ease-in-out_infinite] items-center gap-4 rounded-xl bg-white px-5 py-4 shadow-[0_0_24px_rgba(37,99,235,0.15)] before:absolute before:top-1/2 before:-left-[6px] before:z-10 before:h-3 before:w-3 before:-translate-y-1/2 before:rotate-45 before:bg-white before:content-['']">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-blue-600">
                  <FolderIcon className="h-6 w-6" />
                </div>
                <div className="leading-tight">
                  <p className="text-[15px] font-bold text-gray-900">还没有知识库</p>
                  <p className="mt-1 text-[13px] text-gray-500">点击按钮，创建你的第1个知识库。</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <button
          onClick={() => setShowRecycle(true)}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white py-1.5 text-xs text-gray-500 transition hover:bg-gray-50 hover:text-gray-700"
        >
          <TrashIcon className="h-3.5 w-3.5" />
          回收站
        </button>
      </div>

      {showRecycle && (
        <RecycleBin
          onClose={() => setShowRecycle(false)}
          notify={notify}
          reloadTree={reloadTree}
        />
      )}

      {/* 小屏兜底：目录旁放不下气泡时，改为顶部 toast 指引（同一一次性引导） */}
      {structGuideToast && structGuide && createPortal(
        <div
          data-struct-guide
          className="kb-guide-in fixed left-1/2 top-4 z-[80] w-[calc(100%-32px)] max-w-[420px] -translate-x-1/2 rounded-xl border border-blue-100 bg-white px-4 py-3 shadow-[0_8px_24px_rgba(37,99,235,0.14)]"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 shrink-0">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 text-blue-500">
                <path d="M9 11V6.5a1.5 1.5 0 0 1 3 0V11" />
                <path d="M12 11V9.5a1.5 1.5 0 0 1 3 0V11" />
                <path d="M15 11V9a1.5 1.5 0 0 1 3 0v6a5 5 0 0 1-5 5h-2a4 4 0 0 1-4-4v-3a1.5 1.5 0 0 1 3 0v1" />
              </svg>
            </span>
            <p className="text-sm leading-6 text-gray-600">{structGuideText(structGuide.name)}</p>
          </div>
          <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-gray-100 pt-2">
            <button
              type="button"
              onClick={dismissStructGuide}
              className="rounded-lg px-2 py-1 text-[13px] text-gray-500 transition hover:bg-gray-50 hover:text-gray-700"
            >
              知道了
            </button>
            <button
              type="button"
              onClick={() => {
                const nodeId = structGuide.nodeId
                dismissStructGuide()
                window.dispatchEvent(new CustomEvent('kb-open-rename-node', { detail: { nodeId } }))
              }}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[13px] font-medium text-blue-600 transition hover:bg-blue-50"
            >
              去改名
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* 无工作空间时：先创建空间的弹窗 */}
      {showNewWorkspace && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30" onClick={() => !wsSaving && setShowNewWorkspace(false)}>
          <div className="w-[420px] rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">新建工作空间</h3>
            <p className="mt-1 text-xs text-gray-500">创建空间后，才能在其中新建知识库目录。</p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs text-gray-500">平台标识（如 B端 / C端 / 小程序端）</label>
                <input
                  value={wsForm.platform}
                  onChange={(e) => setWsForm({ ...wsForm, platform: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && submitCreateWorkspace()}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  placeholder="B端"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">显示名</label>
                <input
                  value={wsForm.name}
                  onChange={(e) => setWsForm({ ...wsForm, name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && submitCreateWorkspace()}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  placeholder="产品知识库"
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">描述</label>
                <textarea
                  value={wsForm.description}
                  onChange={(e) => setWsForm({ ...wsForm, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  rows={2}
                  placeholder="一句话描述这个知识库"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setShowNewWorkspace(false)}
                disabled={wsSaving}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                onClick={submitCreateWorkspace}
                disabled={wsSaving || !wsForm.platform.trim() || !wsForm.name.trim()}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {wsSaving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增顶级目录输入对话框 */}
      <PromptDialog
        open={showNewRoot}
        title="新增知识库"
        description="创建一个新的知识空间，开始沉淀你的业务资产。"
        placeholder="请输入知识库名称（例如：B端产品知识库）"
        maxLength={20}
        onClose={() => setShowNewRoot(false)}
        onSubmit={async (name) => {
          try {
            const created = await insertTreeNode({
              parent_id: null,
              name,
              node_type: 'dir',
              sort_order: 999,
            })
            // 乐观更新：先本地追加，顶层节点瞬间可见（buildTree 自动按 parent_id 挂载）
            optimisticAppendNode(created)
            notify?.(`已新增顶级目录「${name}」`)
            // 后台静默同步：不阻塞 UI，拉真实数据覆盖临时节点（reloadTree 内部已失效缓存）
            reloadTree()
          } catch (err) {
            notify?.(`新增失败：${err.message}`)
          }
        }}
      />
    </aside>
  )
}
