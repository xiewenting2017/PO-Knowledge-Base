import { useState } from 'react'
import { navSections } from '../data'
import {
  SearchIcon,
  GridIcon,
  FormIcon,
  AlertIcon,
  LayersIcon,
  BookIcon,
  FolderIcon,
  ChevronDownIcon,
} from './Icons'

const iconMap = {
  grid: GridIcon,
  form: FormIcon,
  alert: AlertIcon,
  layers: LayersIcon,
  book: BookIcon,
  folder: FolderIcon,
}

export default function Sidebar({ activeView, onNavigate, search, onSearch }) {
  const [collapsed, setCollapsed] = useState(() => new Set())
  const kw = search.trim().toLowerCase()

  const toggleSection = (title) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(title)) next.delete(title)
      else next.add(title)
      return next
    })
  }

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

      {/* 统计小字 */}
      <p className="px-5 pb-4 pt-2 text-xs text-gray-400">
        192 篇正文 · 79 个表单 · 421 个文件
      </p>

      {/* 搜索框 */}
      <div className="px-4 pb-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="搜索全库 421 篇..."
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-9 pr-9 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded border border-gray-200 bg-white text-[11px] font-medium text-gray-400">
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
      </nav>
    </aside>
  )
}