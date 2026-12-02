import { useEffect, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import {
  ArrowRightIcon,
  ClockIcon,
  ArrowLeftIcon,
  FileIcon,
  DownloadIcon,
  SearchIcon,
  ChevronDownIcon,
  WordFileIcon,
  ExcelFileIcon,
  MdFileIcon,
  UploadIcon,
  TrashIcon,
} from './components/Icons'
import {
  stats,
  formCategories,
  stages,
  getStageArticles,
  getAllForms,
  getTemplates,
  getP0Items,
  getAllEntries,
  searchEntries,
} from './data'

// ============ 小工具组件 ============
// 文件格式 → 图标与配色
const FILE_TYPE_META = {
  docx: { label: 'DOCX', Icon: WordFileIcon, iconClass: 'text-blue-600', badgeClass: 'bg-blue-50 text-blue-600' },
  xlsx: { label: 'XLSX', Icon: ExcelFileIcon, iconClass: 'text-emerald-600', badgeClass: 'bg-emerald-50 text-emerald-600' },
  md: { label: 'MD', Icon: MdFileIcon, iconClass: 'text-gray-700', badgeClass: 'bg-gray-100 text-gray-700' },
}

// 业务分类 → 强调色（用于概览卡片）
const CATEGORY_ACCENT = {
  市场与战略类: 'bg-indigo-500',
  需求与调研类: 'bg-blue-500',
  规划与设计类: 'bg-sky-500',
  研发与交付类: 'bg-emerald-500',
  运营与商业化类: 'bg-amber-500',
}

// 根据文件名推导 fileType（支持 docx/xlsx/md，其余返回 null）
function fileTypeFromName(name) {
  const ext = name.split('.').pop().toLowerCase()
  return ['docx', 'xlsx', 'md'].includes(ext) ? ext : null
}

// 下载条目绑定的文件：blob: 内存链接直接下载；静态资源链接做中文 encodeURIComponent 防 404
function downloadFile(entry) {
  const a = document.createElement('a')
  a.href = entry.filePath.startsWith('blob:')
    ? entry.filePath
    : `/assets/templates/${encodeURIComponent(entry.fileName)}`
  a.download = entry.fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

function BackLink({ onClick }) {
  return (
    <button
      onClick={onClick}
      className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 transition hover:text-blue-600"
    >
      <ArrowLeftIcon className="h-4 w-4" />
      返回总览
    </button>
  )
}

function EntryRow({ entry, onNavigate, onDelete }) {
  const isP0 = entry.category === 'P0 必查'
  const meta = FILE_TYPE_META[entry.fileType]
  const TypeIcon = meta ? meta.Icon : null
  return (
    <li>
      <div
        onClick={() => entry.view && onNavigate(entry.view)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && entry.view) onNavigate(entry.view)
        }}
        className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md"
      >
        {TypeIcon ? (
          <TypeIcon className={`h-4 w-4 shrink-0 ${meta.iconClass}`} />
        ) : (
          <FileIcon className="h-4 w-4 shrink-0 text-gray-300" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-gray-800">
            {entry.title}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-400">
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                isP0 ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-500'
              }`}
            >
              {entry.category}
            </span>
            {entry.type && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-600">
                {entry.type}
              </span>
            )}
            {meta && (
              <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}>
                {meta.label}
              </span>
            )}
            {entry.group && <span className="truncate">{entry.group}</span>}
          </div>
        </div>
        {entry.downloadable && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              downloadFile(entry)
            }}
            title={`下载 ${entry.fileName || entry.title}`}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            下载
          </button>
        )}
        {onDelete && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onDelete(entry)
            }}
            title={`删除 ${entry.title}`}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
          >
            <TrashIcon className="h-3.5 w-3.5" />
            删除
          </button>
        )}
        <span className="shrink-0 text-xs tabular-nums text-gray-400">
          {entry.updated}
        </span>
      </div>
    </li>
  )
}

function EntryList({ entries, onNavigate, onDelete, emptyText = '暂无内容' }) {
  if (!entries.length) {
    return (
      <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
        {emptyText}
      </div>
    )
  }
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <EntryRow key={e.id} entry={e} onNavigate={onNavigate} onDelete={onDelete} />
      ))}
    </ul>
  )
}

// 二次确认弹框
function ConfirmDialog({ open, title, desc, onCancel, onConfirm }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div
        className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-gray-500">{desc}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700"
          >
            确认删除
          </button>
        </div>
      </div>
    </div>
  )
}

// ============ 各视图 ============
function OverviewView({ onNavigate }) {
  const statNav = { 'md 文件': 'index', 篇正文: 'index', 个表单: 'forms' }

  return (
    <>
      {/* 主标题区 */}
      <section className="mt-5">
        <h2 className="text-[26px] font-bold leading-tight text-gray-900">
          B端产品知识库
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          按 B端产品全流程组织的个人知识资产库，覆盖从市场洞察到客户成功的关键链路，汇聚方法、模板与实战沉淀，让每一次产品决策都有据可依。
        </p>
      </section>

      {/* 第一排数据卡片 */}
      <section className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <div
            key={s.label}
            onClick={() => statNav[s.label] && onNavigate(statNav[s.label])}
            className={`rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
              statNav[s.label] ? 'cursor-pointer' : ''
            }`}
          >
            <div className="text-2xl font-bold tabular-nums text-gray-900">
              {s.value}
              {s.unit && (
                <span className="ml-0.5 text-sm font-medium text-gray-500">
                  {s.unit}
                </span>
              )}
            </div>
            <div className="mt-1 text-[13px] text-gray-500">{s.label}</div>
          </div>
        ))}
      </section>

      {/* 手边表单 */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold text-gray-900">手边表单</h3>
          <button
            onClick={() => onNavigate('forms')}
            className="group flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700"
          >
            全部 79 个
            <ArrowRightIcon className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
          {formCategories.map((f) => (
            <div
              key={f.label}
              onClick={() => onNavigate('forms')}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg font-bold text-white ${CATEGORY_ACCENT[f.label] || 'bg-gray-400'}`}>
                {f.count}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-gray-900">
                  {f.label}
                </div>
                <div className="truncate text-xs text-gray-400">{f.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 12 个阶段 */}
      <section className="mt-8 pb-4">
        <div className="mb-1 flex items-baseline justify-between">
          <h3 className="text-base font-semibold text-gray-900">12 个阶段</h3>
          <span className="text-xs text-gray-400">
            按工作流组织，点开即进入该阶段全部内容
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stages.map((s) => (
            <div
              key={s.no}
              onClick={() => onNavigate(`stage:${s.no}`)}
              className="group cursor-pointer rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <span className="text-lg font-bold tabular-nums leading-none text-gray-200 transition group-hover:text-blue-300">
                  {s.no}
                </span>
                <div className="flex shrink-0 gap-1.5">
                  <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-600">
                    {s.articles} 篇正文
                  </span>
                  <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600">
                    表 {s.tables}
                  </span>
                </div>
              </div>
              <h4 className="mt-3 text-sm font-semibold text-gray-900">
                {s.title}
              </h4>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">
                {s.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}

function StageView({ no, onOverview, onNavigate }) {
  const stage = stages.find((s) => s.no === no) || stages[0]
  const articles = getStageArticles(no)
  return (
    <div key={no} className="mt-2">
      <BackLink onClick={onOverview} />
      <div className="flex items-start gap-3">
        <span className="text-4xl font-bold tabular-nums text-gray-200">{stage.no}</span>
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-gray-900">{stage.title}</h2>
          <p className="mt-1 text-sm text-gray-500">{stage.desc}</p>
          <div className="mt-2 flex gap-1.5">
            <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-600">
              {stage.articles} 篇正文
            </span>
            <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600">
              表 {stage.tables}
            </span>
          </div>
        </div>
      </div>
      <div className="mt-5">
        <h3 className="mb-3 text-sm font-semibold text-gray-900">
          正文列表（{articles.length}）
        </h3>
        <EntryList entries={articles} onNavigate={onNavigate} />
      </div>
    </div>
  )
}

// 内置 mock 条目的删除状态持久化到 localStorage，刷新后仍然隐藏
const HIDDEN_FORMS_KEY = 'kb-hidden-forms'
function loadHiddenForms() {
  try {
    const arr = JSON.parse(localStorage.getItem(HIDDEN_FORMS_KEY) || '[]')
    return new Set(Array.isArray(arr) ? arr : [])
  } catch {
    return new Set()
  }
}
function saveHiddenForms(set) {
  try {
    localStorage.setItem(HIDDEN_FORMS_KEY, JSON.stringify([...set]))
  } catch {}
}

function FormsView({ onOverview, onNavigate, extraForms = [], onAddForm, onDeleteForm }) {
  const [hiddenIds, setHiddenIds] = useState(loadHiddenForms)
  const [pendingDelete, setPendingDelete] = useState(null)
  const allForms = [...getAllForms(), ...extraForms]
  const forms = allForms.filter((f) => !hiddenIds.has(f.id))
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [uploadOpen, setUploadOpen] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  const [scene, setScene] = useState(formCategories[0].label)
  const [toast, setToast] = useState('')
  const fileInputRef = useRef(null)
  const kw = query.trim().toLowerCase()

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2600)
    return () => clearTimeout(t)
  }, [toast])

  const grouped = formCategories.map((c) => ({
    ...c,
    items: forms
      .filter(
        (f) => f.category === c.label && (!kw || f.title.toLowerCase().includes(kw))
      )
      // 用户上传的条目（type='上传'）排在分组最前面，方便用户立即看到
      .sort((a, b) => {
        const aIsUpload = a.type === '上传' ? 0 : 1
        const bIsUpload = b.type === '上传' ? 0 : 1
        return aIsUpload - bIsUpload
      }),
  }))
  const visibleGroups = kw ? grouped.filter((g) => g.items.length > 0) : grouped
  const matchedTotal = grouped.reduce((s, g) => s + g.items.length, 0)

  const toggleCollapse = (label) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  const resetUpload = () => {
    setSelectedFile(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleFileChange = (e) => {
    const chosen = e.target.files && e.target.files[0]
    setSelectedFile(chosen || null)
  }

  const formatType = (name) => {
    const ft = fileTypeFromName(name)
    return ft ? ft.toUpperCase() : (name.split('.').pop() || '').toUpperCase()
  }

  const submitUpload = async () => {
    if (!selectedFile) return
    const fd = new FormData()
    fd.append('file', selectedFile)
    fd.append('category', scene)
    try {
      const res = await fetch('/api/upload', { method: 'POST', body: fd })
      if (!res.ok) throw new Error((await res.json()).error || '上传失败')
      const data = await res.json()
      const entry = {
        id: `upload-${data.fileName}`,
        title: data.fileName.replace(/\.[^.]+$/, ''),
        category: scene,
        updated: '今天',
        type: '上传',
        fileType: fileTypeFromName(data.fileName),
        fileName: data.fileName,
        filePath: data.path,
        view: 'forms',
        downloadable: true,
      }
      onAddForm(entry)
      resetUpload()
      setUploadOpen(false)
      setToast(`已上传成功：${data.fileName}（已归入「${scene}」）`)
      // 自动展开新条目所在的分组
      setCollapsed((prev) => {
        const next = new Set(prev)
        next.delete(scene)
        return next
      })
      // 延迟滚动到目标分组
      setTimeout(() => {
        const groups = document.querySelectorAll('button')
        for (const g of groups) {
          if (g.textContent.trim().startsWith(scene)) {
            g.scrollIntoView({ behavior: 'smooth', block: 'center' })
            break
          }
        }
      }, 300)
    } catch (err) {
      setToast(`上传失败：${err.message}`)
    }
  }

  const confirmDelete = () => {
    if (!pendingDelete) return
    const id = pendingDelete.id
    // 上传条目（upload-）删除时已调后端 DELETE 删磁盘文件，刷新后后端不再返回，不需要 localStorage 隐藏
    // 内置 mock 条目才需要持久化隐藏（因为刷新后 mock 数据会重新生成）
    if (!id.startsWith('upload-')) {
      setHiddenIds((prev) => {
        const next = new Set(prev).add(id)
        saveHiddenForms(next)
        return next
      })
    } else {
      // 上传条目只本地隐藏即可
      setHiddenIds((prev) => new Set(prev).add(id))
    }
    // 上传条目走后端 DELETE 删除磁盘文件
    if (id.startsWith('upload-')) {
      onDeleteForm(id)
    }
    setPendingDelete(null)
    setToast('已删除该表单')
  }

  return (
    <div className="mt-2 pb-4">
      <BackLink onClick={onOverview} />
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-gray-900">手边表单</h2>
        <button
          onClick={() => setUploadOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-blue-700"
        >
          <UploadIcon className="h-4 w-4" />
          上传文档
        </button>
      </div>
      <p className="mt-1 text-sm text-gray-500">按业务场景分组的高频表单，点击「下载」将下载该条目绑定的真实模板文件。</p>

      {uploadOpen && (
        <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label className="mb-1 block text-xs font-medium text-gray-500">选择文档（.docx / .xlsx / .md）</label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.xlsx,.md"
                onChange={handleFileChange}
                className="block w-full text-sm text-gray-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-blue-700"
              />
            </div>
            <div className="w-44">
              <label className="mb-1 block text-xs font-medium text-gray-500">所属业务场景</label>
              <select
                value={scene}
                onChange={(e) => setScene(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              >
                {formCategories.map((c) => (
                  <option key={c.label} value={c.label}>{c.label}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={submitUpload}
                disabled={!selectedFile}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                确认上传
              </button>
              <button
                onClick={() => { resetUpload(); setUploadOpen(false) }}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
            </div>
          </div>
          {selectedFile ? (
            <div className="mt-3 flex items-center gap-3 rounded-lg border border-blue-200 bg-white p-3">
              {(() => {
                const ft = fileTypeFromName(selectedFile.name)
                const meta = FILE_TYPE_META[ft]
                const Icon = meta ? meta.Icon : FileIcon
                return <Icon className={`h-5 w-5 shrink-0 ${meta ? meta.iconClass : 'text-gray-300'}`} />
              })()}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-gray-800">{selectedFile.name}</div>
                <div className="mt-0.5 text-xs text-gray-400">
                  {(selectedFile.size / 1024).toFixed(1)} KB · {formatType(selectedFile.name)} · 将归入「{scene}」
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-gray-400">尚未选择文件，请先点击上方「选择文档」按钮。</p>
          )}
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed right-6 top-6 z-50 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="确认删除该表单？"
        desc={pendingDelete ? `「${pendingDelete.title}」将从手边表单列表中移除，此操作仅影响当前页面，刷新后内置条目会恢复。` : ''}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />

      {/* 顶部概览 */}
      <section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-900">概览</h3>
          <span className="text-xs text-gray-400">共 {forms.length} 个表单</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {formCategories.map((c) => (
            <div
              key={c.label}
              className="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3"
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white shadow-sm ${CATEGORY_ACCENT[c.label] || 'bg-gray-400'}`}>
                {c.count}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-gray-900">{c.label}</span>
                <span className="mt-0.5 block text-xs leading-snug text-gray-400">{c.desc}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 搜索框 */}
      <div className="relative mt-5">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="在手边表单中搜索..."
          className="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-800 shadow-sm outline-none transition placeholder:text-gray-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
        />
      </div>
      {kw && (
        <p className="mt-2 text-xs text-gray-400">
          与「{query.trim()}」匹配{' '}
          <span className="font-semibold text-gray-900">{matchedTotal}</span> 个表单
        </p>
      )}

      {/* 分类分组（可收起/展开） */}
      {kw && matchedTotal === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
          没有找到匹配的表单，换个关键词试试。
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {visibleGroups.map((g) => {
            const isCollapsed = collapsed.has(g.label)
            return (
              <div key={g.label}>
                <button
                  onClick={() => toggleCollapse(g.label)}
                  className="group flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left"
                >
                  <ChevronDownIcon
                    className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${
                      isCollapsed ? '-rotate-90' : ''
                    }`}
                  />
                  <span className="text-sm font-semibold text-gray-900">{g.label}</span>
                  <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] tabular-nums text-gray-500">
                    {g.items.length}
                  </span>
                </button>
                {!isCollapsed && (
                  <div className="mt-2">
                    <EntryList entries={g.items} onNavigate={onNavigate} onDelete={setPendingDelete} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function SimpleListView({ title, desc, entries, onOverview, onNavigate, badge }) {
  return (
    <div className="mt-2 pb-4">
      <BackLink onClick={onOverview} />
      <h2 className="text-xl font-bold text-gray-900">{title}</h2>
      {desc && <p className="mt-1 text-sm text-gray-500">{desc}</p>}
      <div className="mt-5">
        <EntryList entries={entries} onNavigate={onNavigate} />
      </div>
    </div>
  )
}

function IndexView({ onOverview, onNavigate }) {
  return (
    <div className="mt-2 pb-4">
      <BackLink onClick={onOverview} />
      <h2 className="text-xl font-bold text-gray-900">库索引与总目录</h2>
      <p className="mt-1 text-sm text-gray-500">
        全书 12 个阶段的索引，点击任意阶段查看其全部内容。
      </p>
      <ul className="mt-5 space-y-2">
        {stages.map((s) => (
          <li key={s.no}>
            <button
              onClick={() => onNavigate(`stage:${s.no}`)}
              className="group flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md"
            >
              <span className="text-lg font-bold tabular-nums text-gray-200 group-hover:text-blue-300">
                {s.no}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-800">
                  {s.title}
                </div>
                <div className="mt-0.5 text-xs text-gray-400">{s.desc}</div>
              </div>
              <span className="shrink-0 text-xs text-gray-400">
                {s.articles} 篇正文
              </span>
              <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function RecentView({ onOverview, onNavigate }) {
  const entries = getAllEntries().slice(0, 50)
  return (
    <SimpleListView
      title="最近更新"
      desc="全库内容按更新时间汇总（模拟数据），点击可进入所属阶段或分类。"
      entries={entries}
      onOverview={onOverview}
      onNavigate={onNavigate}
    />
  )
}

function SearchView({ keyword, onNavigate }) {
  const results = searchEntries(keyword)
  return (
    <div className="mt-2 pb-4">
      <h2 className="text-xl font-bold text-gray-900">搜索结果</h2>
      <p className="mt-1 text-sm text-gray-500">
        找到 <span className="font-semibold text-gray-900">{results.length}</span>{' '}
        条与「{keyword.trim()}」相关的内容
      </p>
      <div className="mt-5">
        <EntryList entries={results} onNavigate={onNavigate} emptyText="没有找到相关内容，换个关键词试试。" />
      </div>
    </div>
  )
}

// ============ 视图标题 ============
function titleFor(view) {
  if (view === 'overview') return '总览'
  if (view === 'recent') return '最近更新'
  if (view === 'forms') return '手边表单'
  if (view === 'p0') return 'P0 必查'
  if (view === 'templates') return '高频模板'
  if (view === 'index') return '库索引与总目录'
  if (view.startsWith('stage:')) {
    const no = view.split(':')[1]
    return stages.find((s) => s.no === no)?.title || '总览'
  }
  return '总览'
}

export default function App() {
  const [view, setView] = useState('overview')
  const [search, setSearch] = useState('')
  const [uploadedForms, setUploadedForms] = useState([])
  const mainRef = useRef(null)

  // 启动时从后端拉取 public/assets/templates 里已有的真实文件，恢复列表
  useEffect(() => {
    fetch('/api/templates')
      .then((r) => r.json())
      .then((list) => {
        if (!Array.isArray(list)) return
        const entries = list.map((f) => ({
          id: `upload-${f.name}`,
          title: f.name.replace(/\.[^.]+$/, ''),
          category: f.category || '未分类',
          updated: '已存档',
          type: '上传',
          fileType: fileTypeFromName(f.name),
          fileName: f.name,
          filePath: `/assets/templates/${f.name}`,
          view: 'forms',
          downloadable: true,
        }))
        setUploadedForms(entries)
      })
      .catch(() => {})
  }, [])

  const searching = search.trim().length > 0

  const navigate = (v) => {
    setSearch('')
    setView(v)
  }

  const goOverview = () => navigate('overview')

  const pageTitle = searching ? '搜索结果' : titleFor(view)

  // 切换视图时主内容滚动回顶部
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [view, searching])

  const renderView = () => {
    if (view === 'overview') return <OverviewView onNavigate={navigate} />
    if (view === 'forms')
      return (
        <FormsView
          onOverview={goOverview}
          onNavigate={navigate}
          extraForms={uploadedForms}
          onAddForm={(f) => setUploadedForms((prev) => [f, ...prev])}
          onDeleteForm={(id) => {
            const fileName = id.replace(/^upload-/, '')
            fetch(`/api/templates/${encodeURIComponent(fileName)}`, { method: 'DELETE' }).catch(() => {})
            setUploadedForms((prev) => prev.filter((f) => f.id !== id))
          }}
        />
      )
    if (view === 'p0')
      return (
        <SimpleListView
          title="P0 必查"
          desc="优先必查的高风险项，涉及需求、上线、合规与客诉红线，随时可查。"
          entries={getP0Items()}
          onOverview={goOverview}
          onNavigate={navigate}
        />
      )
    if (view === 'templates')
      return (
        <SimpleListView
          title="高频模板"
          desc="日常高频复用的文档与流程模板，按需取用。"
          entries={getTemplates()}
          onOverview={goOverview}
          onNavigate={navigate}
        />
      )
    if (view === 'index') return <IndexView onOverview={goOverview} onNavigate={navigate} />
    if (view === 'recent') return <RecentView onOverview={goOverview} onNavigate={navigate} />
    if (view.startsWith('stage:'))
      return (
        <StageView no={view.split(':')[1]} onOverview={goOverview} onNavigate={navigate} />
      )
    return <OverviewView onNavigate={navigate} />
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#f5f6f8] text-gray-900">
      <Sidebar
        activeView={view}
        onNavigate={navigate}
        search={search}
        onSearch={setSearch}
      />

      {/* 主内容区（独立滚动） */}
      <main ref={mainRef} className="scrollbar-thin min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1200px] px-6 py-6 xl:px-10">
          {/* 顶部栏 */}
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold text-gray-900">{pageTitle}</h1>
            <button
              onClick={() => navigate('recent')}
              className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm shadow-sm transition ${
                view === 'recent' && !searching
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:shadow'
              }`}
            >
              <ClockIcon className="h-4 w-4" />
              最近更新
            </button>
          </div>

          {searching ? (
            <SearchView keyword={search} onNavigate={navigate} />
          ) : (
            renderView()
          )}
        </div>
      </main>
    </div>
  )
}