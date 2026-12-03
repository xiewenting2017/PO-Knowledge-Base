import { useEffect, useRef, useState } from 'react'
import { navSections, stages } from '../data'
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
} from './Icons'
import {
  fetchTreeNodes,
  fetchDeletedNodes,
  insertTreeNode,
  updateTreeNode,
  softDeleteTreeNode,
  restoreTreeNode,
  purgeTreeNode,
} from '../lib/supabase'

const iconMap = {
  grid: GridIcon,
  form: FormIcon,
  alert: AlertIcon,
  layers: LayersIcon,
  folder: FolderIcon,
  clock: ClockIcon,
}

// ============ 输入对话框（替代不被支持的 window.prompt） ============
function PromptDialog({ open, title, placeholder, onClose, onSubmit }) {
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') onClose()
          }}
          placeholder={placeholder}
          className="mt-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 transition hover:bg-gray-50"
          >
            取消
          </button>
          <button
            onClick={submit}
            disabled={!text.trim()}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  )
}

// 从 view 字符串解析出当前所属阶段
function stageNoOfView(view) {
  if (view?.startsWith('stage:')) return view.split(':')[1]
  return null
}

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

// ============ 通用确认对话框（替代不被支持的 window.confirm） ============
function ConfirmDialog({ open, tip, onClose, onConfirm }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm leading-relaxed text-gray-700">{tip}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 transition hover:bg-gray-50"
          >
            取消
          </button>
          <button
            onClick={() => { onConfirm?.(); onClose() }}
            className="rounded-lg bg-red-500 px-3 py-1.5 text-xs text-white transition hover:bg-red-600"
          >
            确认
          </button>
        </div>
      </div>
    </div>
  )
}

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
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [editing, setEditing] = useState(null) // null | 'rename' | 'new-child' | 'new-sibling'
  const [editText, setEditText] = useState(node.name)
  const [dragOver, setDragOver] = useState(false)
  const [confirmDeleteTip, setConfirmDeleteTip] = useState(null)
  const inputRef = useRef(null)

  const isActive = activeView === `node:${node.id}`
  const hasChildren = node.children?.length > 0
  const isExpanded = expanded.has(node.id)

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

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
    const tip = childCount > 0
      ? `确认删除「${node.name}」及其 ${childCount} 个子目录？删除后可在回收站恢复。`
      : `确认删除「${node.name}」？删除后可在回收站恢复。`
    setConfirmDeleteTip(tip)
  }

  // 真正执行软删除（由确认对话框触发）
  const doSoftDelete = async () => {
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

  return (
    <li>
      <div
        draggable={!locked}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`group flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
          dragOver ? 'bg-blue-50 ring-2 ring-blue-300' : ''
        } ${
          isActive
            ? 'bg-blue-50 font-medium text-blue-700'
            : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        }`}
      >
        {/* 展开箭头 */}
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
          <button
            onClick={() => onNavigate(`node:${node.id}`)}
            className="min-w-0 flex-1 truncate text-left"
          >
            {node.name}
          </button>
        )}

        {/* hover 时显示 ... 菜单 */}
        <div className="relative shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="flex h-5 w-5 items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700"
          >
            ⋯
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-6 z-50 w-36 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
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
                  onClick={handleDelete}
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
            </div>
          )}
        </div>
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
            />
          ))}
        </ul>
      )}

      {/* 删除确认对话框 */}
      <ConfirmDialog
        open={!!confirmDeleteTip}
        tip={confirmDeleteTip || ''}
        onClose={() => setConfirmDeleteTip(null)}
        onConfirm={doSoftDelete}
      />
    </li>
  )
}

// ============ 回收站抽屉 ============
function RecycleBin({ onClose, notify, reloadTree }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [purgeTarget, setPurgeTarget] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      setItems(await fetchDeletedNodes())
    } catch (err) {
      notify?.(`加载回收站失败：${err.message}`)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h3 className="text-sm font-semibold text-gray-900">回收站</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-400">正在加载…</div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-400">回收站为空</div>
          ) : (
            <ul className="space-y-2">
              {items.map((n) => (
                <li key={n.id} className="flex items-center gap-2 rounded-lg border border-gray-100 px-3 py-2">
                  <FolderIcon className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="min-w-0 flex-1 truncate text-sm text-gray-700">{n.name}</span>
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
                    className="text-xs text-blue-600 hover:underline"
                  >
                    恢复
                  </button>
                  <button
                    onClick={() => setPurgeTarget(n)}
                    className="text-xs text-red-500 hover:underline"
                  >
                    彻底删除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 彻底删除确认对话框 */}
      <ConfirmDialog
        open={!!purgeTarget}
        tip={purgeTarget ? `彻底删除「${purgeTarget.name}」？不可恢复` : ''}
        onClose={() => setPurgeTarget(null)}
        onConfirm={async () => {
          if (!purgeTarget) return
          try {
            await purgeTreeNode(purgeTarget.id)
            notify?.(`已彻底删除「${purgeTarget.name}」`)
            load()
          } catch (err) {
            notify?.(`彻底删除失败：${err.message}`)
          }
        }}
      />
    </div>
  )
}

// ============ Sidebar 主组件 ============
export default function Sidebar({ activeView, onNavigate, search, onSearch, notify }) {
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [expandedStages, setExpandedStages] = useState(() => new Set())
  const [expandedTree, setExpandedTree] = useState(() => new Set())
  const [customNodes, setCustomNodes] = useState([])
  const [showRecycle, setShowRecycle] = useState(false)
  const [showNewRoot, setShowNewRoot] = useState(false)
  const kw = search.trim().toLowerCase()

  const activeStageNo = stageNoOfView(activeView)

  // 从 Supabase 拉取自定义树节点
  const reloadTree = async () => {
    try {
      const rows = await fetchTreeNodes()
      setCustomNodes(rows)
    } catch (err) {
      notify?.(`加载目录树失败：${err.message}`)
    }
  }
  useEffect(() => {
    reloadTree()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  const treeRoots = buildTree(customNodes)

  return (
    <aside className="flex h-full w-[260px] shrink-0 flex-col border-r border-gray-200 bg-white">
      {/* Logo */}
      <button
        onClick={() => onNavigate('overview')}
        className="flex items-center gap-2.5 px-5 pt-5 text-left"
      >
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-base font-bold text-white shadow-sm">
          知
        </div>
        <span className="text-[15px] font-semibold text-gray-900">产品知识库</span>
      </button>

      <p className="px-5 pb-4 pt-2 text-xs text-gray-400">
        192 篇正文 · 79 个表单 · 421 个文件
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
            placeholder="搜索全库 421 篇..."
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-9 pr-9 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded border border-gray-300 bg-gray-100 text-[11px] font-semibold text-gray-500">
            /
          </kbd>
        </div>
      </div>

      {/* 菜单 */}
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2 pb-4">
        {navSections.map((section, idx) => {
          const items = kw
            ? section.items.filter((it) => it.label.toLowerCase().includes(kw))
            : section.items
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
                              {stage?.tables != null && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                                    isActive
                                      ? 'bg-blue-100 text-blue-600'
                                      : 'bg-gray-100 text-gray-400'
                                  }`}
                                >
                                  表 {stage.tables}
                                </span>
                              )}
                            </span>
                          </div>
                          {isExpanded && stage?.subtopics && (
                            <ul className="mt-0.5 space-y-0.5 border-l border-gray-100 pl-6">
                              {stage.subtopics.map((sub) => (
                                <li key={sub.no}>
                                  <button
                                    onClick={() => onNavigate(`topic:${no}:${sub.no}`)}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
                                  >
                                    <span className="h-1 w-1 shrink-0 rounded-full bg-gray-300" />
                                    <span className="flex-1 truncate text-left">{sub.title}</span>
                                    <span className="shrink-0 text-[11px] tabular-nums text-gray-400">
                                      {sub.desc.split(' ')[0]}
                                    </span>
                                  </button>
                                </li>
                              ))}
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
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                              active
                                ? 'bg-blue-100 text-blue-600'
                                : 'bg-gray-100 text-gray-400 group-hover:bg-gray-200 group-hover:text-gray-500'
                            }`}
                          >
                            {item.count}
                          </span>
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
              onClick={() => toggleSection('我的目录')}
              className="flex w-full items-center justify-between px-3 pb-1 pt-3 text-left"
            >
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                我的目录
              </span>
              <ChevronDownIcon
                className={`h-3.5 w-3.5 text-gray-400 transition-transform ${
                  collapsed.has('我的目录') ? '-rotate-90' : ''
                }`}
              />
            </button>
            {!collapsed.has('我的目录') && (
              <div>
                {treeRoots.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-gray-400">
                    还没有自定义目录，点击底部「+ 新增知识库」
                  </div>
                ) : (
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
                      />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* 底部固定：新增知识库 + 回收站 */}
      <div className="border-t border-gray-200 px-4 pb-4 pt-4">
        <button
          onClick={() => setShowNewRoot(true)}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
            <path d="M12 5v14M5 12h14" strokeLinecap="round" />
          </svg>
          新增知识库
        </button>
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

      {/* 新增顶级目录输入对话框 */}
      <PromptDialog
        open={showNewRoot}
        title="新增知识库"
        placeholder="请输入顶级目录名称"
        onClose={() => setShowNewRoot(false)}
        onSubmit={async (name) => {
          try {
            await insertTreeNode({
              parent_id: null,
              name,
              node_type: 'dir',
              sort_order: 999,
            })
            notify?.(`已新增顶级目录「${name}」`)
            reloadTree()
          } catch (err) {
            notify?.(`新增失败：${err.message}`)
          }
        }}
      />
    </aside>
  )
}
