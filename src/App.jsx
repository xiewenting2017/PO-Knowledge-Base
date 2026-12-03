import { useEffect, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import RichTextEditor from './components/RichTextEditor'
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
  getStageTopic,
  getTopicArticles,
  getArticleDetail,
  getStageForms,
  getAllForms,
  getTemplates,
  getP0Items,
  getAllEntries,
  searchEntries,
} from './data'
import {
  uploadFile,
  fetchArticles,
  insertArticle,
  updateArticle,
  deleteArticle,
  fetchAttachments,
  insertAttachment,
  deleteAttachment,
  fetchUserUploads,
  insertUserUpload,
  deleteUserUpload,
  fetchKbEntries,
  insertKbEntry,
  updateKbEntry,
  deleteKbEntry,
  fetchArticleById,
  insertKbArticle,
  updateKbArticle,
  htmlToPlainText,
  estimateReadTime,
} from './lib/supabase'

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

// 下载条目绑定的文件：优先直接使用 Supabase 公开 URL（不再做 Base64/本地拼接）
function downloadFile(entry) {
  const url = entry.fileUrl || entry.filePath || ''
  const a = document.createElement('a')
  a.href = url
  a.download = entry.fileName || entry.title || 'download'
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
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
  const statNav = { 'md 文件': 'overview', 篇正文: 'overview', 个表单: 'forms' }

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

      {/* 阶段 */}
      <section className="mt-8 pb-4">
        <div className="mb-1 flex items-baseline justify-between">
          <h3 className="text-base font-semibold text-gray-900">{stages.length} 个阶段</h3>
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

function StageView({ no, onOverview, onNavigate, extraForms = [], onAddForm, notify }) {
  const stage = stages.find((s) => s.no === no) || stages[0]
  const articleCount = stage.articles
  const subCount = stage.subtopics?.length || 0
  const p0Range = 'P0–P3'
  // 该阶段的 mock 表单 + 该阶段下用户上传的表单
  const stageForms = getStageForms(no)
  const uploadedStageForms = extraForms.filter(
    (f) => f.category === stage.title || f.stageNo === no
  )
  const allForms = [...uploadedStageForms, ...stageForms]

  // 本阶段内的上传状态
  const [stageUploadOpen, setStageUploadOpen] = useState(false)
  const [stageSelectedFile, setStageSelectedFile] = useState(null)
  const stageFileRef = useRef(null)

  const triggerStageFilePick = () => stageFileRef.current?.click()
  const onStageFileChange = (e) => {
    const f = e.target.files?.[0]
    if (f) setStageSelectedFile(f)
    e.target.value = ''
  }
  const submitStageUpload = async () => {
    if (!stageSelectedFile) return
    try {
      const ext = stageSelectedFile.name.split('.').pop() || 'bin'
      const objectPath = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      const { url } = await uploadFile(objectPath, stageSelectedFile)
      const row = await insertUserUpload({
        file_name: stageSelectedFile.name,
        file_url: url,
        file_type: fileTypeFromName(stageSelectedFile.name),
        category: stage.title,
        stage_no: no,
        object_path: objectPath,
      })
      onAddForm({
        id: row.id,
        title: stageSelectedFile.name.replace(/\.[^.]+$/, ''),
        category: stage.title,
        stageNo: no,
        updated: '今天',
        type: '上传',
        fileType: fileTypeFromName(stageSelectedFile.name),
        fileName: stageSelectedFile.name,
        fileUrl: url,
        objectPath,
        view: 'forms',
        downloadable: true,
      })
      setStageSelectedFile(null)
      setStageUploadOpen(false)
      notify?.(`已上传成功：${stageSelectedFile.name}（归入「${stage.title}」）`)
    } catch (err) {
      notify?.(`上传失败：${err.message}`)
    }
  }

  return (
    <div key={no} className="mt-2 pb-4">
      {/* 面包屑导航 */}
      <nav className="flex items-center gap-1.5 text-sm text-gray-400">
        <button
          onClick={onOverview}
          className="font-medium text-blue-600 transition hover:text-blue-700"
        >
          知识库
        </button>
        <span className="text-gray-300">/</span>
        <span className="text-gray-500">
          {stage.no} {stage.title}
        </span>
      </nav>

      {/* 阶段 Hero 横幅（渐变背景） */}
      <section className="relative mt-5 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 px-6 py-7">
        <div className="absolute right-8 top-1/2 -translate-y-1/2 select-none text-right opacity-60">
          <div className="text-4xl font-bold tabular-nums text-blue-300">{articleCount}</div>
          <div className="mt-1 text-xs text-blue-400">篇正文</div>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold tabular-nums text-white shadow-md">
            {stage.no}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
              阶段知识库
            </div>
            <h2 className="mt-1 text-2xl font-bold text-gray-900">{stage.title}</h2>
            <p className="mt-1 text-sm text-gray-500">{stage.desc}</p>
          </div>
        </div>
      </section>

      {/* 统计四卡 */}
      <section className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gray-200 bg-gray-100 md:grid-cols-4">
        {[
          { value: subCount, label: '知识专题' },
          { value: articleCount, label: '篇核心正文' },
          { value: allForms.length, label: '个配套表单' },
          { value: p0Range, label: '内容分级' },
        ].map((s) => (
          <div key={s.label} className="bg-white px-5 py-4">
            <div className="text-xl font-bold tabular-nums text-gray-900">{s.value}</div>
            <div className="mt-1 text-xs text-gray-400">{s.label}</div>
          </div>
        ))}
      </section>

      {/* 专题目录 */}
      <section className="mt-6">
        <h3 className="text-base font-semibold text-gray-900">专题目录</h3>
        <p className="mt-1 text-xs text-gray-400">选择一个专题，查看对应知识内容</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {stage.subtopics?.map((sub) => (
            <button
              key={sub.no}
              onClick={() => onNavigate(`topic:${no}:${sub.no}`)}
              className="group flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-5 py-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold tabular-nums text-blue-600">
                {sub.no}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-800">{sub.title}</div>
                <div className="mt-0.5 text-xs text-gray-400">{sub.desc}</div>
              </div>
              <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
            </button>
          ))}
        </div>
      </section>

      {/* 配套资源：就地展示表单 + 支持上传 */}
      <section className="mt-6 rounded-xl border border-blue-100 bg-blue-50/60 p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-blue-500">配套资源</div>
            <div className="mt-0.5 text-sm font-semibold text-gray-800">
              {allForms.length} 个可直接使用的模板与清单
            </div>
          </div>
          <button
            onClick={() => setStageUploadOpen((v) => !v)}
            className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
          >
            + 上传到本阶段
          </button>
        </div>

        {/* 上传面板 */}
        {stageUploadOpen && (
          <div className="mt-3 rounded-lg border border-blue-100 bg-white p-4">
            <input
              ref={stageFileRef}
              type="file"
              accept=".docx,.xlsx,.md"
              className="hidden"
              onChange={onStageFileChange}
            />
            {stageSelectedFile ? (
              <div className="flex items-center gap-3 rounded-lg border border-blue-100 bg-blue-50 px-4 py-2.5">
                <FileIcon className="h-4 w-4 text-blue-500" />
                <span className="flex-1 truncate text-sm text-gray-800">{stageSelectedFile.name}</span>
                <button
                  onClick={submitStageUpload}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  确认上传（归入「{stage.title}」）
                </button>
                <button
                  onClick={() => setStageSelectedFile(null)}
                  className="text-xs text-gray-400 hover:text-gray-600"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                onClick={triggerStageFilePick}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-blue-200 bg-blue-50/50 px-4 py-5 text-sm text-gray-500 transition hover:border-blue-300 hover:text-blue-600"
              >
                <UploadIcon className="h-4 w-4" />
                点击选择要上传的文档（.docx / .xlsx / .md）
              </button>
            )}
          </div>
        )}

        {/* 表单列表 */}
        <div className="mt-3 space-y-2">
          {allForms.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-200 bg-white py-8 text-center text-sm text-gray-400">
              本阶段暂无可下载的模板，点击右上角「上传到本阶段」添加
            </div>
          ) : (
            allForms.map((f) => (
              <div
                key={f.id}
                className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5 shadow-sm"
              >
                {(() => {
                  const meta = FILE_TYPE_META[f.fileType]
                  const TypeIcon = meta?.Icon || FileIcon
                  return <TypeIcon className={`h-4 w-4 shrink-0 ${meta?.iconClass || 'text-gray-300'}`} />
                })()}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-gray-800">{f.title}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400">
                    {f.type && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-600">{f.type}</span>
                    )}
                    {f.fileType && (
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium uppercase text-gray-500">{f.fileType}</span>
                    )}
                    <span>{f.updated}</span>
                  </div>
                </div>
                {f.downloadable && (
                  <button
                    onClick={() => downloadFile(f)}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    下载
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}

// 正文编辑弹窗
function ArticleEditor({ article, stageNo, topicNo, onSave, onCancel, notify }) {
  const [title, setTitle] = useState(article?.title || '')
  const [subtitle, setSubtitle] = useState(article?.subtitle || '')
  const [imageUrl, setImageUrl] = useState(article?.imageUrl || article?.image_url || '')
  const [content, setContent] = useState(article?.content || '')
  const [uploadingImage, setUploadingImage] = useState(false)
  const [attList, setAttList] = useState(article?.attachments || [])
  const [uploadingAtt, setUploadingAtt] = useState(false)
  const imageInputRef = useRef(null)
  const attInputRef = useRef(null)

  const handleImagePick = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingImage(true)
    try {
      const ext = file.name.split('.').pop() || 'png'
      const objectPath = `images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      const { url } = await uploadFile(objectPath, file)
      setImageUrl(url)
      notify?.(`图片已上传：${file.name}`)
    } catch (err) {
      notify?.(`图片上传失败：${err.message}`)
    } finally {
      setUploadingImage(false)
      e.target.value = ''
    }
  }

  const handleAttPick = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingAtt(true)
    try {
      const ext = file.name.split('.').pop() || 'bin'
      const objectPath = `attachments/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      const { url } = await uploadFile(objectPath, file)
      // 若正文已存在，直接写库；否则先暂存到本地列表，待保存正文后再落库
      let saved = null
      if (article?.id) {
        saved = await insertAttachment({
          article_id: article.id,
          file_name: file.name,
          file_url: url,
          file_type: fileTypeFromName(file.name),
          object_path: objectPath,
        })
      }
      setAttList((prev) => [...prev, saved || { file_name: file.name, file_url: url, file_type: fileTypeFromName(file.name), object_path: objectPath, _pending: true }])
      notify?.(`附件已上传：${file.name}`)
    } catch (err) {
      notify?.(`附件上传失败：${err.message}`)
    } finally {
      setUploadingAtt(false)
      e.target.value = ''
    }
  }

  const handleRemoveAtt = (idx) => {
    setAttList((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleSave = () => {
    if (!title.trim()) return
    onSave({
      title: title.trim(),
      subtitle: subtitle.trim(),
      imageUrl: imageUrl.trim(),
      content: content.trim(),
      attachments: attList,
      stageNo,
      topicNo,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h3 className="text-base font-semibold text-gray-900">
            {article ? '编辑正文' : '新增正文'}
          </h3>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto px-6 py-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">标题 *</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="请输入正文标题"
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">副标题</label>
            <input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="请输入副标题（可选）"
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">封面图片</label>
            <div className="flex gap-2">
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="输入图片 URL，或点击右侧上传本地图片"
                className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
              />
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={handleImagePick}
              />
              <button
                onClick={() => imageInputRef.current?.click()}
                disabled={uploadingImage}
                className="shrink-0 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-40"
              >
                {uploadingImage ? '上传中…' : '上传图片'}
              </button>
            </div>
            {imageUrl && (
              <div className="mt-2 relative">
                <img src={imageUrl} alt="封面预览" className="h-32 w-full rounded-lg object-cover" />
                <button
                  onClick={() => setImageUrl('')}
                  className="absolute right-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-xs text-white hover:bg-black/70"
                >
                  移除
                </button>
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">附件（可选）</label>
            <input
              ref={attInputRef}
              type="file"
              accept=".docx,.xlsx,.md,.pdf,.pptx,.zip"
              className="hidden"
              onChange={handleAttPick}
            />
            <button
              onClick={() => attInputRef.current?.click()}
              disabled={uploadingAtt}
              className="w-full rounded-lg border border-dashed border-gray-200 px-3 py-2.5 text-sm text-gray-500 transition hover:border-blue-300 hover:text-blue-600 disabled:opacity-40"
            >
              {uploadingAtt ? '上传中…' : '+ 上传附件（文档/表格/PDF 等）'}
            </button>
            {attList.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {attList.map((att, idx) => (
                  <li
                    key={idx}
                    className="flex items-center gap-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-1.5 text-xs text-gray-600"
                  >
                    <FileIcon className="h-3.5 w-3.5 text-gray-400" />
                    <span className="min-w-0 flex-1 truncate">{att.file_name}</span>
                    {att.file_url && (
                      <a
                        href={att.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline"
                      >
                        预览
                      </a>
                    )}
                    <button
                      onClick={() => handleRemoveAtt(idx)}
                      className="text-red-500 hover:underline"
                    >
                      移除
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">正文内容</label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={8}
              placeholder="请输入正文内容，支持多段落..."
              className="w-full resize-y rounded-lg border border-gray-200 px-3 py-2 text-sm leading-6 focus:border-blue-400 focus:outline-none"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
          <button
            onClick={onCancel}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-500 hover:bg-gray-50"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={!title.trim()}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

// 专题下级页面：点击专题目录卡片后进入，展示该专题的正文列表
function TopicView({
  stageNo,
  topicNo,
  onBack,
  onNavigate,
  notify,
}) {
  const info = getStageTopic(stageNo, topicNo)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingArticle, setEditingArticle] = useState(null)
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(false)

  // 从 Supabase 拉取本专题正文
  const reload = async () => {
    if (!info) return
    setLoading(true)
    try {
      const rows = await fetchArticles(stageNo, topicNo)
      // 拉取每篇正文的附件
      const withAtts = await Promise.all(
        rows.map(async (r) => ({ ...r, attachments: await fetchAttachments(r.id) }))
      )
      setArticles(withAtts)
    } catch (err) {
      notify?.(`加载正文失败：${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageNo, topicNo])

  if (!info) {
    return (
      <div className="mt-2">
        <BackLink onClick={onBack} />
        <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
          专题不存在或已被移除
        </div>
      </div>
    )
  }
  const { stage, topic } = info
  const mockArticles = getTopicArticles(stageNo, topicNo)
  // 合并：Supabase 真实正文排前面，mock 排后面
  const customArticles = articles.map((a) => ({
    ...a,
    category: '正文',
    group: `${stage.title} / ${topic.title}`,
    view: `article:${stageNo}:${topicNo}:custom:${a.id}`,
    updated: a.updated_at ? new Date(a.updated_at).toLocaleDateString('zh-CN') : '今天',
    isCustom: true,
    rawId: a.id,
  }))
  const allArticles = [...customArticles, ...mockArticles]

  const openAdd = () => {
    setEditingArticle(null)
    setEditorOpen(true)
  }
  const openEdit = (article) => {
    setEditingArticle(article)
    setEditorOpen(true)
  }
  const handleSave = async (data) => {
    try {
      if (editingArticle) {
        const updated = await updateArticle(editingArticle.rawId, {
          title: data.title,
          subtitle: data.subtitle,
          content: data.content,
          image_url: data.imageUrl,
        })
        // 处理新增/移除的附件
        const existingAtts = editingArticle.attachments || []
        const keptIds = new Set(data.attachments.map((a) => a.id).filter(Boolean))
        // 删除被移除的附件
        for (const oldAtt of existingAtts) {
          if (!keptIds.has(oldAtt.id)) {
            await deleteAttachment(oldAtt.id, oldAtt.object_path)
          }
        }
        // 新增的附件落库
        for (const att of data.attachments) {
          if (!att.id) {
            await insertAttachment({
              article_id: editingArticle.rawId,
              file_name: att.file_name,
              file_url: att.file_url,
              file_type: att.file_type,
              object_path: att.object_path,
            })
          }
        }
        notify?.(`已更新正文：${data.title}`)
      } else {
        const created = await insertArticle({
          title: data.title,
          subtitle: data.subtitle,
          content: data.content,
          image_url: data.imageUrl,
          stage_no: stageNo,
          topic_no: topicNo,
        })
        // 为新增的附件落库
        for (const att of data.attachments) {
          if (!att.id) {
            await insertAttachment({
              article_id: created.id,
              file_name: att.file_name,
              file_url: att.file_url,
              file_type: att.file_type,
              object_path: att.object_path,
            })
          }
        }
        notify?.(`已新增正文：${data.title}`)
      }
      setEditorOpen(false)
      setEditingArticle(null)
      reload()
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    }
  }
  const handleDelete = async (article) => {
    try {
      await deleteArticle(article.rawId)
      notify?.(`已删除正文：${article.title}`)
      reload()
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    }
  }

  return (
    <div key={`${stageNo}-${topicNo}`} className="mt-2 pb-4">
      {/* 面包屑：知识库 / 阶段 / 专题 */}
      <nav className="flex flex-wrap items-center gap-1.5 text-sm text-gray-400">
        <button onClick={onBack} className="font-medium text-blue-600 transition hover:text-blue-700">
          知识库
        </button>
        <span className="text-gray-300">/</span>
        <button
          onClick={onBack}
          className="text-gray-500 transition hover:text-blue-600"
        >
          {stage.no} {stage.title}
        </button>
        <span className="text-gray-300">/</span>
        <span className="font-medium text-gray-700">{topic.title}</span>
      </nav>

      {/* 专题 Hero 横幅 */}
      <section className="relative mt-5 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 px-6 py-6">
        <div className="absolute right-8 top-1/2 -translate-y-1/2 select-none text-right opacity-60">
          <div className="text-3xl font-bold tabular-nums text-blue-300">{allArticles.length}</div>
          <div className="mt-1 text-xs text-blue-400">篇正文</div>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-base font-bold tabular-nums text-white shadow-md">
            {topic.no}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
              {stage.title} · 专题
            </div>
            <h2 className="mt-1 text-xl font-bold text-gray-900">{topic.title}</h2>
            <p className="mt-0.5 text-xs text-gray-500">{allArticles.length} 篇正文 · 已完成评审</p>
          </div>
        </div>
      </section>

      {/* 统计卡（2 列） */}
      <section className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gray-200 bg-gray-100">
        {[
          { value: allArticles.length, label: '篇核心正文' },
          { value: '已完成评审', label: '评审状态' },
        ].map((s) => (
          <div key={s.label} className="bg-white px-5 py-3.5">
            <div className="text-lg font-bold tabular-nums text-gray-900">{s.value}</div>
            <div className="mt-0.5 text-xs text-gray-400">{s.label}</div>
          </div>
        ))}
      </section>

      {/* 正文列表 */}
      <section className="mt-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-gray-900">正文列表（{allArticles.length}）</h3>
          <button
            onClick={openAdd}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
          >
            + 新增正文
          </button>
        </div>
        <div className="mt-3 space-y-2">
          {allArticles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
              该专题下暂无正文，点击右上角「新增正文」添加
            </div>
          ) : (
            allArticles.map((a) => (
              <div
                key={a.id}
                onClick={() => onNavigate(a.view)}
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md"
              >
                <FileIcon className="h-4 w-4 shrink-0 text-gray-300" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-gray-800">{a.title}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-400">
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-500">正文</span>
                    {a.isCustom && <span className="rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-600">我的</span>}
                    <span className="truncate">{a.group}</span>
                  </div>
                </div>
                {a.isCustom && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        openEdit(a)
                      }}
                      className="shrink-0 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                    >
                      编辑
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDelete(a)
                      }}
                      className="shrink-0 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      删除
                    </button>
                  </>
                )}
                <span className="shrink-0 text-xs tabular-nums text-gray-400">{a.updated}</span>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 返回阶段 */}
      <button
        onClick={onBack}
        className="mt-6 inline-flex items-center gap-1 text-sm text-gray-500 transition hover:text-blue-600"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        返回「{stage.title}」
      </button>

      {/* 编辑弹窗 */}
      {editorOpen && (
        <ArticleEditor
          article={editingArticle}
          stageNo={stageNo}
          topicNo={topicNo}
          notify={notify}
          onSave={handleSave}
          onCancel={() => {
            setEditorOpen(false)
            setEditingArticle(null)
          }}
        />
      )}
    </div>
  )
}

// 正文详情页：点击正文条目后进入
// 通用可折叠卡片 wrapper（右侧边栏使用）
function CollapsibleCard({ title, titleClass = 'text-gray-400', icon, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-gray-50/60"
      >
        <div className="flex items-center gap-2">
          {icon}
          <span className={`text-xs font-bold uppercase tracking-wider ${titleClass}`}>
            {title}
          </span>
        </div>
        <ChevronDownIcon
          className={`h-4 w-4 text-gray-400 transition-transform duration-200 ${
            open ? '' : '-rotate-90'
          }`}
        />
      </button>
      <div
        className={`overflow-hidden transition-all duration-200 ease-in-out ${
          open ? 'max-h-[800px] opacity-100' : 'max-h-0 opacity-0'
        }`}
      >
        <div className="px-5 pb-5 pt-1">{children}</div>
      </div>
    </div>
  )
}

// Mock 文章详情数据（先写死，后续可接 Supabase）
const MOCK_ARTICLE = {
  stageNo: '00',
  stageTitle: '战略定位与规划',
  topicNo: '01',
  topicTitle: '产品定位与价值主张',
  articleNo: '00.01',
  title: '产品定位与价值主张',
  summary: '本文聚焦 B 端 SaaS 产品在早期阶段的定位方法论，回答"为谁解决什么问题"这一核心命题，并给出一套可落地的价值主张推导框架与模板。',
  isP0: true,
  updatedAt: '2026-11-28',
  wordCount: '3,420 字',
  readTime: '12 分钟阅读',
  reviewStatus: '已完成评审',
  sections: [
    {
      heading: 'OVERVIEW',
      title: '先说结论',
      paragraphs: [
        '在 B 端产品早期阶段，最容易出现的误区是"想要服务所有人"。一旦定位模糊，后续的功能优先级、销售话术、市场投放都会失去锚点，导致资源分散、增长停滞。',
        '本文给出一套"问题—人群—差异化"的三层定位推导法，配合现成模板，帮助你在 1 周内产出一版可被评审、可对外宣讲的产品定位与价值主张文档。',
      ],
      callout: {
        title: '核心判断',
        body: 'B 端产品的价值主张不是"功能列表"，而是"客户买完之后能省下多少钱、多赚多少钱、少踩多少坑"。所有定位都应围绕可量化的业务价值展开。',
      },
    },
    {
      heading: '01 · DEFINE',
      title: '定义问题与测算边界',
      paragraphs: [
        '在动笔写定位之前，先把要解决的问题定义清楚。常见的做法是从客户访谈记录、工单系统、销售反馈中提炼出高频痛点，并按"影响面 × 痛感强度 × 频次"三个维度打分排序。',
        '同时需要明确测算边界：我们服务的是哪一个行业、哪一类规模的企业、哪一个角色的使用者。边界越清晰，后续的差异化对比越容易落地。',
      ],
      callout: null,
    },
  ],
  toc: [
    { id: 'overview', label: 'OVERVIEW · 先说结论' },
    { id: 'define', label: '01 · DEFINE · 定义问题与测算边界' },
    { id: 'differentiate', label: '02 · DIFFERENTIATE · 差异化对比' },
    { id: 'template', label: '03 · TEMPLATE · 价值主张模板' },
  ],
  template: {
    name: '产品定位画布.xlsx',
    size: '12 KB',
  },
}

function ArticleView({ stageNo, topicNo, articleIdx, articleId, onBack, notify }) {
  // 优先使用 Mock 数据（按需求要求先写死还原截图）
  const detail = getArticleDetail(stageNo, topicNo, articleIdx)
  const fallbackArticle = MOCK_ARTICLE

  // 编辑模式状态
  const [isEditing, setIsEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [titleDraft, setTitleDraft] = useState(fallbackArticle.title)
  const [summaryDraft, setSummaryDraft] = useState(fallbackArticle.summary)
  const [contentDraft, setContentDraft] = useState(
    fallbackArticle.sections
      .map(
        (sec) => `
        <h2>${sec.heading === 'OVERVIEW' ? '先说结论' : sec.title}</h2>
        ${sec.paragraphs.map((p) => `<p>${p}</p>`).join('')}
        ${sec.callout ? `<blockquote><strong>${sec.callout.title}：</strong>${sec.callout.body}</blockquote>` : ''}
      `
      )
      .join('')
  )
  // 已从数据库加载的真实文章 id（首次保存后再 update）
  const [dbArticleId, setDbArticleId] = useState(articleId || null)
  // 实时统计：字数 / 阅读时间
  const [liveWordCount, setLiveWordCount] = useState(0)
  const [liveReadTime, setLiveReadTime] = useState('')

  // 计算字数与阅读时间（contentDraft 变化时实时更新）
  useEffect(() => {
    const plain = htmlToPlainText(contentDraft)
    const wc = plain.length
    setLiveWordCount(wc)
    setLiveReadTime(estimateReadTime(wc))
  }, [contentDraft])

  // 页面加载时：如果 articleId 存在，从 kb_articles 拉取真实数据
  useEffect(() => {
    if (!articleId) return
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const row = await fetchArticleById(articleId)
        if (cancelled || !row) return
        setTitleDraft(row.title || '')
        setSummaryDraft(row.summary || '')
        setContentDraft(row.content || '')
        setDbArticleId(row.id)
      } catch (err) {
        if (!cancelled) notify?.(`加载文章失败：${err.message}`)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [articleId])

  // 切换到编辑模式
  const enterEdit = () => {
    setIsEditing(true)
  }

  // 保存：update 到 kb_articles（首次则 insert）
  const handleSave = async () => {
    const title = titleDraft.trim()
    if (!title) {
      notify?.('标题不能为空')
      return
    }
    const wordCount = htmlToPlainText(contentDraft).length
    const payload = {
      topic_id: `${stageNo}-${topicNo}`,
      title,
      summary: summaryDraft.trim(),
      content: contentDraft,
      tags: fallbackArticle.isP0 ? 'P0' : null,
      word_count: wordCount,
    }
    setSaving(true)
    try {
      if (dbArticleId) {
        await updateKbArticle(dbArticleId, payload)
      } else {
        const row = await insertKbArticle(payload)
        setDbArticleId(row.id)
      }
      setIsEditing(false)
      notify?.(`已保存文章「${title}」（${wordCount} 字）`)
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  // 加载中的骨架
  if (loading) {
    return (
      <div className="mt-2 pb-4">
        <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
          正在加载文章…
        </div>
      </div>
    )
  }

  return (
    <div className="mt-2 pb-4">
      {/* 面包屑 */}
      <nav className="flex flex-wrap items-center gap-1.5 text-sm text-gray-400">
        <button onClick={onBack} className="font-medium text-blue-600 transition hover:text-blue-700">
          知识库
        </button>
        <span className="text-gray-300">/</span>
        <span className="text-gray-500">{fallbackArticle.stageNo} {fallbackArticle.stageTitle}</span>
        <span className="text-gray-300">/</span>
        <span className="text-gray-500">{fallbackArticle.topicTitle}</span>
        <span className="text-gray-300">/</span>
        <span className="font-medium text-gray-700">{fallbackArticle.articleNo}</span>
      </nav>

      {/* 头部信息区 */}
      <section className="mt-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {fallbackArticle.isP0 && (
              <span className="rounded bg-red-50 px-2 py-0.5 text-xs font-bold text-red-600 ring-1 ring-red-200">
                P0
              </span>
            )}
            <span className="text-xs font-medium tabular-nums text-gray-400">{fallbackArticle.articleNo}</span>
          </div>
          {/* 编辑 / 保存 按钮组 */}
          <div className="flex items-center gap-2">
            {isEditing ? (
              <>
                <button
                  onClick={() => setIsEditing(false)}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                >
                  取消
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </>
            ) : (
              <button
                onClick={enterEdit}
                className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-100"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                  <path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                编辑
              </button>
            )}
          </div>
        </div>

        {/* 标题（编辑模式可改） */}
        {isEditing ? (
          <input
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            className="mt-3 w-full border-b-2 border-blue-200 bg-transparent text-3xl font-bold leading-tight text-gray-900 outline-none focus:border-blue-500 md:text-4xl"
          />
        ) : (
          <h1 className="mt-3 text-3xl font-bold leading-tight text-gray-900 md:text-4xl">
            {titleDraft || fallbackArticle.title}
          </h1>
        )}

        {/* 摘要（编辑模式可改） */}
        {isEditing ? (
          <textarea
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            rows={3}
            className="mt-4 w-full max-w-3xl rounded-lg border border-gray-200 px-3 py-2 text-base leading-relaxed text-gray-500 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            placeholder="输入文章摘要…"
          />
        ) : (
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-gray-500">
            {summaryDraft || fallbackArticle.summary}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-400">
          <span>最近更新：{fallbackArticle.updatedAt}</span>
          <span>{liveWordCount > 0 ? `${liveWordCount.toLocaleString()} 字` : fallbackArticle.wordCount}</span>
          <span>{liveReadTime || fallbackArticle.readTime}</span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
            {fallbackArticle.reviewStatus}
          </span>
        </div>
      </section>

      {/* 双栏布局 */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
        {/* 左侧正文区（查看模式 / 编辑模式 切换） */}
        <div className="min-w-0 space-y-5">
          {isEditing ? (
            <RichTextEditor
              content={contentDraft}
              onChange={(html) => setContentDraft(html)}
              placeholder="在这里开始写作：支持标题、加粗、引用块、列表、代码块等格式…"
            />
          ) : (
            fallbackArticle.sections.map((sec, idx) => (
              <section
                key={idx}
                className="rounded-2xl border border-gray-200 bg-white px-7 py-6 shadow-sm"
              >
                {/* 小标题（OVERVIEW / 01 · DEFINE） */}
                <div className="text-[11px] font-bold uppercase tracking-[0.15em] text-gray-400">
                  {sec.heading}
                </div>
                {/* 大标题 */}
                <h2 className="mt-2 text-xl font-bold text-gray-900">
                  {sec.title}
                </h2>
                {/* 段落 */}
                <div className="mt-4 space-y-3">
                  {sec.paragraphs.map((p, i) => (
                    <p key={i} className="text-sm leading-7 text-gray-600">
                      {p}
                    </p>
                  ))}
                </div>
                {/* 核心判断引用块（蓝色左边框） */}
                {sec.callout && (
                  <blockquote className="mt-5 rounded-r-xl border-l-4 border-blue-500 bg-blue-50/50 px-5 py-4">
                    <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                      {sec.callout.title}
                    </div>
                    <p className="mt-2 text-sm font-semibold leading-relaxed text-gray-800">
                      {sec.callout.body}
                    </p>
                  </blockquote>
                )}
              </section>
            ))
          )}
        </div>

        {/* 右侧边栏 */}
        <aside className="min-w-0 space-y-5 lg:sticky lg:top-6 lg:self-start">
          {/* 本文目录（可折叠） */}
          <CollapsibleCard title="本文目录" titleClass="text-gray-400">
            <ul className="space-y-2">
              {fallbackArticle.toc.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="block rounded-lg border-l-2 border-transparent px-2 py-1.5 text-xs text-gray-500 transition hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-600"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </CollapsibleCard>

          {/* 配套模板（可折叠） */}
          <CollapsibleCard
            title="配套模板"
            titleClass="text-blue-500"
            icon={
              <span className="flex h-5 w-5 items-center justify-center rounded bg-emerald-100">
                <ExcelFileIcon className="h-3 w-3 text-emerald-600" />
              </span>
            }
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100">
                <ExcelFileIcon className="h-5 w-5 text-emerald-600" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-800">{fallbackArticle.template.name}</div>
                <div className="text-xs text-gray-400">{fallbackArticle.template.size}</div>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-gray-500">
              配套本文章节使用的可编辑模板，填写后可直接导出为评审文档。
            </p>
            <button className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-blue-700">
              <DownloadIcon className="h-4 w-4" />
              下载 Excel
            </button>
          </CollapsibleCard>
        </aside>
      </div>

      {/* 返回专题 */}
      <button
        onClick={onBack}
        className="mt-8 inline-flex items-center gap-1 text-sm text-gray-500 transition hover:text-blue-600"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        返回「{fallbackArticle.topicTitle}」
      </button>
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
  // 合并所有条目（mock + 上传），按标题去重：同名条目保留用户上传的版本
  const mergedForms = (() => {
    const all = [...getAllForms(), ...extraForms]
    const seen = new Map()
    for (const f of all) {
      const key = `${f.category}||${f.title}`
      const existing = seen.get(key)
      if (!existing) {
        seen.set(key, f)
      } else {
        // 同名同分类时，优先保留 type='上传' 的条目（用户上传的为主）
        if (f.type === '上传' && existing.type !== '上传') {
          seen.set(key, f)
        }
      }
    }
    return [...seen.values()]
  })()
  const forms = mergedForms.filter((f) => !hiddenIds.has(f.id))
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
    try {
      const ext = selectedFile.name.split('.').pop() || 'bin'
      const objectPath = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      const { url } = await uploadFile(objectPath, selectedFile)
      const row = await insertUserUpload({
        file_name: selectedFile.name,
        file_url: url,
        file_type: fileTypeFromName(selectedFile.name),
        category: scene,
        object_path: objectPath,
      })
      const entry = {
        id: row.id,
        title: selectedFile.name.replace(/\.[^.]+$/, ''),
        category: scene,
        updated: '今天',
        type: '上传',
        fileType: fileTypeFromName(selectedFile.name),
        fileName: selectedFile.name,
        fileUrl: url,
        objectPath,
        view: 'forms',
        downloadable: true,
      }
      onAddForm(entry)
      resetUpload()
      setUploadOpen(false)
      setToast(`已上传成功：${selectedFile.name}（已归入「${scene}」）`)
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
    // 上传条目（uuid）删除时调 Supabase 删 Storage + 数据库记录
    // 内置 mock 条目才需要持久化隐藏（因为刷新后 mock 数据会重新生成）
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    if (isUuid) {
      onDeleteForm(id)
    } else {
      setHiddenIds((prev) => {
        const next = new Set(prev).add(id)
        saveHiddenForms(next)
        return next
      })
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

// ============ 自定义节点详情页（node:xxx） ============
// Mock 专题目录数据（4 个对象）
const NODE_TOPICS_MOCK = [
  { id: 't1', title: '产品定位与价值主张', count: 4, status: '已完成评审' },
  { id: 't2', title: '产品路线图 Roadmap', count: 4, status: '已完成评审' },
  { id: 't3', title: '商业模式与定价', count: 3, status: '草稿中' },
  { id: 't4', title: '北极星指标体系', count: 2, status: '待补充' },
]

function NodeDetailView({ nodeId, onOverview, onNavigate, notify }) {
  // 从 fetchTreeNodes 中找到当前节点，提取 title / no / desc
  const [node, setNode] = useState(null)
  const [loading, setLoading] = useState(true)
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [uploadResourceName, setUploadResourceName] = useState('')
  const [uploadFile, setUploadFile] = useState(null)
  const fileRef = useRef(null)
  const [uploadedResources, setUploadedResources] = useState([])

  // 专题目录列表（初始化为 Mock 数据，可通过「新增专题」追加）
  const [topics, setTopics] = useState(NODE_TOPICS_MOCK)

  // 「新增专题」弹窗状态
  const [topicModalOpen, setTopicModalOpen] = useState(false)
  const [newTopicTitle, setNewTopicTitle] = useState('')
  const [newTopicCount, setNewTopicCount] = useState('1')
  const [newTopicStatus, setNewTopicStatus] = useState('待补充')
  const newTopicTitleRef = useRef(null)

  // 弹窗打开时自动聚焦专题名称输入框
  useEffect(() => {
    if (topicModalOpen) {
      setNewTopicTitle('')
      setNewTopicCount('1')
      setNewTopicStatus('待补充')
      setTimeout(() => newTopicTitleRef.current?.focus(), 0)
    }
  }, [topicModalOpen])

  // 提交「新增专题」
  const handleTopicSubmit = () => {
    const title = newTopicTitle.trim()
    if (!title) {
      notify?.('请输入专题名称')
      return
    }
    const count = Math.max(0, parseInt(newTopicCount, 10) || 0)
    const newTopic = {
      id: `t-${Date.now()}`,
      title,
      count,
      status: newTopicStatus,
    }
    setTopics((prev) => [...prev, newTopic])
    setTopicModalOpen(false)
    notify?.(`已新增专题「${title}」`)
  }

  // 根据 nodeId 拉取节点信息（mock：根据 ID 生成标题和编号）
  useEffect(() => {
    setLoading(true)
    // 模拟数据获取：实际项目中可替换为 fetchTreeNodes().then(nodes => ...)
    const mockNodeMap = {
      '00': { id: '00', name: '战略定位与规划', no: '00', desc: '产品定位、路线图、商业模式与北极星指标的顶层规划' },
      '01': { id: '01', name: '市场分析与需求获取', no: '01', desc: '市场规模、客户研究与竞品替代方案的输入沉淀' },
      '02': { id: '02', name: '需求管理与定义', no: '02', desc: '需求收集、澄清拆解、优先级评估与 PRD 撰写' },
    }
    // 如果 nodeId 是 UUID，使用默认模拟
    const fallbackNode = {
      id: nodeId,
      name: '自定义知识库目录',
      no: '00',
      desc: '自定义节点的顶层描述信息，可在右侧进行内容管理',
    }
    setTimeout(() => {
      setNode(mockNodeMap[nodeId] || fallbackNode)
      setLoading(false)
    }, 100)
  }, [nodeId])

  // 点击专题目录卡片 → Toast 提示
  const handleTopicClick = (topic) => {
    notify?.(`即将进入：${topic.title} 详情页`)
  }

  // 上传 Modal：选择文件
  const handleFileChange = (e) => {
    const f = e.target.files?.[0]
    if (f) setUploadFile(f)
    e.target.value = ''
  }

  // 上传 Modal：提交
  const handleUploadSubmit = () => {
    if (!uploadFile || !uploadResourceName.trim()) return
    const newResource = {
      id: Date.now(),
      name: uploadResourceName.trim(),
      fileName: uploadFile.name,
      fileType: fileTypeFromName(uploadFile.name),
      size: `${(uploadFile.size / 1024).toFixed(1)} KB`,
    }
    setUploadedResources((prev) => [newResource, ...prev])
    notify?.(`已上传：${newResource.name}`)
    setUploadModalOpen(false)
    setUploadResourceName('')
    setUploadFile(null)
  }

  if (loading) {
    return (
      <div className="mt-2 pb-4">
        <div className="py-12 text-center text-sm text-gray-400">正在加载节点详情…</div>
      </div>
    )
  }

  if (!node) {
    return (
      <div className="mt-2 pb-4">
        <div className="py-12 text-center text-sm text-gray-400">未找到该节点</div>
      </div>
    )
  }

  return (
    <div className="mt-2 pb-4">
      {/* 面包屑导航 */}
      <nav className="flex items-center gap-1.5 text-sm text-gray-400">
        <button
          onClick={onOverview}
          className="font-medium text-blue-600 transition hover:text-blue-700"
        >
          知识库
        </button>
        <span className="text-gray-300">/</span>
        <span className="text-gray-500">{node.name}</span>
      </nav>

      {/* 节点 Hero 横幅 */}
      <section className="relative mt-5 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 px-6 py-7">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold tabular-nums text-white shadow-md">
            {node.no}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
              节点知识库
            </div>
            <h2 className="mt-1 text-2xl font-bold text-gray-900">{node.name}</h2>
            <p className="mt-1 text-sm text-gray-500">{node.desc}</p>
          </div>
        </div>
      </section>

      {/* 专题目录：循环渲染 topics 数组，右侧带「新增专题」按钮 */}
      <section className="mt-6">
        <div className="flex items-end justify-between">
          <div>
            <h3 className="text-base font-semibold text-gray-900">专题目录</h3>
            <p className="mt-1 text-xs text-gray-400">选择一个专题，查看对应知识内容</p>
          </div>
          <button
            onClick={() => setTopicModalOpen(true)}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-100 hover:text-blue-700"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            新增专题
          </button>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {topics.map((topic) => (
            <button
              key={topic.id}
              onClick={() => handleTopicClick(topic)}
              className="group flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-5 py-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-800">{topic.title}</div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-400">
                  <span>{topic.count} 篇正文</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      topic.status === '已完成评审'
                        ? 'bg-emerald-50 text-emerald-600'
                        : topic.status === '草稿中'
                          ? 'bg-amber-50 text-amber-600'
                          : 'bg-gray-100 text-gray-500'
                    }`}
                  >
                    {topic.status}
                  </span>
                </div>
              </div>
              <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
            </button>
          ))}
        </div>
      </section>

      {/* 配套资源 */}
      <section className="mt-6 rounded-xl border border-blue-100 bg-blue-50/60 p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-blue-500">配套资源</div>
            <div className="mt-0.5 text-sm font-semibold text-gray-800">
              {uploadedResources.length} 个可直接使用的模板与清单
            </div>
          </div>
          <button
            onClick={() => setUploadModalOpen(true)}
            className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
          >
            + 上传到本阶段
          </button>
        </div>

        {/* 资源列表 / 空状态 */}
        <div className="mt-3 space-y-2">
          {uploadedResources.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-200 bg-white py-8 text-center text-sm text-gray-400">
              本阶段暂无可下载的模板，点击右上角「上传到本阶段」添加
            </div>
          ) : (
            uploadedResources.map((r) => (
              <div
                key={r.id}
                className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5 shadow-sm"
              >
                {(() => {
                  const meta = FILE_TYPE_META[r.fileType]
                  const TypeIcon = meta?.Icon || FileIcon
                  return <TypeIcon className={`h-4 w-4 shrink-0 ${meta?.iconClass || 'text-gray-300'}`} />
                })()}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-gray-800">{r.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400">
                    <span className="truncate">{r.fileName}</span>
                    <span>{r.size}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 上传 Modal */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setUploadModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">上传资源到本阶段</h3>

            {/* 资源名称输入 */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">资源名称</label>
              <input
                type="text"
                value={uploadResourceName}
                onChange={(e) => setUploadResourceName(e.target.value)}
                placeholder="请输入资源名称"
                className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {/* 选择文件 */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">上传文件</label>
              <input
                ref={fileRef}
                type="file"
                accept=".docx,.xlsx,.md"
                className="hidden"
                onChange={handleFileChange}
              />
              {uploadFile ? (
                <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2">
                  <FileIcon className="h-4 w-4 text-blue-500" />
                  <span className="flex-1 truncate text-sm text-gray-800">{uploadFile.name}</span>
                  <button
                    onClick={() => setUploadFile(null)}
                    className="text-xs text-gray-400 hover:text-gray-600"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => fileRef.current?.click()}
                  className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-blue-200 bg-blue-50/50 px-4 py-4 text-sm text-gray-500 transition hover:border-blue-300 hover:text-blue-600"
                >
                  <UploadIcon className="h-4 w-4" />
                  点击选择文件（.docx / .xlsx / .md）
                </button>
              )}
            </div>

            {/* 操作按钮 */}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => {
                  setUploadModalOpen(false)
                  setUploadResourceName('')
                  setUploadFile(null)
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleUploadSubmit}
                disabled={!uploadFile || !uploadResourceName.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                确认上传
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增专题 Modal */}
      {topicModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTopicModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">新增专题</h3>
            <p className="mt-1 text-xs text-gray-400">在当前节点下创建一个新的专题</p>

            {/* 专题名称 */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">
                专题名称 <span className="text-red-500">*</span>
              </label>
              <input
                ref={newTopicTitleRef}
                type="text"
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleTopicSubmit()
                  if (e.key === 'Escape') setTopicModalOpen(false)
                }}
                placeholder="例如：客户成功与交付"
                className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {/* 篇数 + 状态（同一行） */}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-gray-600">篇正文数量</label>
                <input
                  type="number"
                  min="0"
                  value={newTopicCount}
                  onChange={(e) => setNewTopicCount(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">初始状态</label>
                <select
                  value={newTopicStatus}
                  onChange={(e) => setNewTopicStatus(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  <option value="待补充">待补充</option>
                  <option value="草稿中">草稿中</option>
                  <option value="已完成评审">已完成评审</option>
                </select>
              </div>
            </div>

            {/* 操作按钮 */}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setTopicModalOpen(false)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleTopicSubmit}
                disabled={!newTopicTitle.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                确认新增
              </button>
            </div>
          </div>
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

// ============ 通用条目视图（待补充 / 元信息与规范 / 源料归档） ============
function KbEntryView({ entryType, title, desc, onOverview, notify }) {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [titleInput, setTitleInput] = useState('')
  const [contentInput, setContentInput] = useState('')
  const [linkInput, setLinkInput] = useState('')

  const reload = async () => {
    setLoading(true)
    try {
      const rows = await fetchKbEntries(entryType)
      setEntries(rows)
    } catch (err) {
      notify?.(`加载${title}失败：${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryType])

  const openAdd = () => {
    setEditing(null)
    setTitleInput('')
    setContentInput('')
    setLinkInput('')
    setEditorOpen(true)
  }
  const openEdit = (entry) => {
    setEditing(entry)
    setTitleInput(entry.title || '')
    setContentInput(entry.content || '')
    setLinkInput(entry.link_url || '')
    setEditorOpen(true)
  }
  const handleSave = async () => {
    if (!titleInput.trim()) return
    try {
      const payload = {
        title: titleInput.trim(),
        content: contentInput.trim(),
        link_url: linkInput.trim(),
      }
      if (editing) {
        await updateKbEntry(editing.id, payload)
        notify?.(`已更新：${payload.title}`)
      } else {
        await insertKbEntry({ ...payload, entry_type: entryType })
        notify?.(`已新增：${payload.title}`)
      }
      setEditorOpen(false)
      setEditing(null)
      reload()
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    }
  }
  const handleDelete = async (entry) => {
    try {
      await deleteKbEntry(entry.id)
      notify?.(`已删除：${entry.title}`)
      reload()
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    }
  }

  return (
    <div className="mt-2 pb-4">
      <BackLink onClick={onOverview} />
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">{title}</h2>
          {desc && <p className="mt-1 text-sm text-gray-500">{desc}</p>}
        </div>
        <button
          onClick={openAdd}
          className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
        >
          + 新增条目
        </button>
      </div>

      <div className="mt-5 space-y-2">
        {loading ? (
          <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
            正在加载…
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 bg-white py-12 text-center text-sm text-gray-400">
            暂无条目，点击右上角「新增条目」添加
          </div>
        ) : (
          entries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md"
            >
              <FileIcon className="h-4 w-4 shrink-0 text-gray-300" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-gray-800">
                  {entry.title}
                </div>
                {entry.content && (
                  <div className="mt-0.5 truncate text-xs text-gray-400">{entry.content}</div>
                )}
                {entry.link_url && (
                  <a
                    href={entry.link_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-0.5 inline-block text-xs text-blue-600 hover:underline"
                  >
                    {entry.link_url}
                  </a>
                )}
              </div>
              <button
                onClick={() => openEdit(entry)}
                className="shrink-0 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
              >
                编辑
              </button>
              <button
                onClick={() => handleDelete(entry)}
                className="shrink-0 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              >
                删除
              </button>
              <span className="shrink-0 text-xs tabular-nums text-gray-400">
                {entry.updated_at ? new Date(entry.updated_at).toLocaleDateString('zh-CN') : ''}
              </span>
            </div>
          ))
        )}
      </div>

      {/* 编辑弹窗 */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h3 className="text-base font-semibold text-gray-900">
                {editing ? '编辑条目' : '新增条目'}
              </h3>
              <button
                onClick={() => {
                  setEditorOpen(false)
                  setEditing(null)
                }}
                className="text-gray-400 hover:text-gray-600"
              >
                ✕
              </button>
            </div>
            <div className="max-h-[60vh] space-y-4 overflow-y-auto px-6 py-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">标题 *</label>
                <input
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="请输入标题"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">备注/正文</label>
                <textarea
                  value={contentInput}
                  onChange={(e) => setContentInput(e.target.value)}
                  rows={4}
                  placeholder="可选，写点备注或正文"
                  className="w-full resize-y rounded-lg border border-gray-200 px-3 py-2 text-sm leading-6 focus:border-blue-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">外部链接</label>
                <input
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="可选，粘贴一个相关 URL"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                onClick={() => {
                  setEditorOpen(false)
                  setEditing(null)
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-500 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleSave}
                disabled={!titleInput.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function RecentView({ onOverview, onNavigate, extraEntries = [] }) {
  // 用户上传的文档置顶，与「手边表单」数据互通
  const entries = [...extraEntries, ...getAllEntries()].slice(0, 50)
  return (
    <SimpleListView
      title="最近更新"
      desc="全库内容按更新时间汇总（含你上传的文档），点击可进入所属阶段或分类。"
      entries={entries}
      onOverview={onOverview}
      onNavigate={onNavigate}
    />
  )
}

function SearchView({ keyword, onNavigate, extraEntries = [] }) {
  const kw = keyword.trim().toLowerCase()
  // 先搜上传文档，再搜全库模拟数据
  const extraHits = extraEntries.filter((e) => e.title.toLowerCase().includes(kw))
  const results = [...extraHits, ...searchEntries(keyword)]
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
  if (view === 'pending') return '待补充'
  if (view === 'meta') return '元信息与规范'
  if (view === 'archive') return '源料归档'
  if (view.startsWith('article:')) {
    const [, stageNo, topicNo, articleIdx] = view.split(':')
    const detail = getArticleDetail(stageNo, topicNo, articleIdx)
    return detail?.title || '正文'
  }
  if (view.startsWith('topic:')) {
    const [, stageNo, topicNo] = view.split(':')
    const info = getStageTopic(stageNo, topicNo)
    return info?.topic?.title || '总览'
  }
  if (view.startsWith('stage:')) {
    const no = view.split(':')[1]
    return stages.find((s) => s.no === no)?.title || '总览'
  }
  if (view.startsWith('node:')) {
    return '自定义知识库'
  }
  return '总览'
}

export default function App() {
  const [view, setView] = useState('overview')
  const [search, setSearch] = useState('')
  const [uploadedForms, setUploadedForms] = useState([])
  const [appToast, setAppToast] = useState('')
  const mainRef = useRef(null)

  // 全局 toast 自动消失
  useEffect(() => {
    if (!appToast) return
    const t = setTimeout(() => setAppToast(''), 2600)
    return () => clearTimeout(t)
  }, [appToast])

  // 启动时从 Supabase 拉取所有用户上传的表单，恢复列表
  useEffect(() => {
    fetchUserUploads()
      .then((rows) => {
        const entries = rows.map((r) => ({
          id: r.id,
          title: r.file_name.replace(/\.[^.]+$/, ''),
          category: r.category || '未分类',
          updated: '已存档',
          type: '上传',
          fileType: fileTypeFromName(r.file_name),
          fileName: r.file_name,
          fileUrl: r.file_url,
          objectPath: r.object_path,
          view: 'forms',
          downloadable: true,
        }))
        setUploadedForms(entries)
      })
      .catch((err) => {
        setAppToast(`加载上传列表失败：${err.message}`)
      })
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
    if (view === 'pending')
      return (
        <KbEntryView
          entryType="pending"
          title="待补充"
          desc="尚未沉淀的空白专题或占位条目，后续可在此逐步补全。"
          onOverview={goOverview}
          notify={setAppToast}
        />
      )
    if (view === 'meta')
      return (
        <KbEntryView
          entryType="meta"
          title="元信息与规范"
          desc="知识库的字段定义、命名规范、更新流程与内容评审口径。"
          onOverview={goOverview}
          notify={setAppToast}
        />
      )
    if (view === 'archive')
      return (
        <KbEntryView
          entryType="archive"
          title="源料归档"
          desc="原始调研材料、会议纪要、外部报告等未结构化的资料归档区。"
          onOverview={goOverview}
          notify={setAppToast}
        />
      )
    if (view.startsWith('node:'))
      return (
        <NodeDetailView
          nodeId={view.split(':')[1]}
          onOverview={goOverview}
          onNavigate={navigate}
          notify={setAppToast}
        />
      )
    if (view === 'forms')
      return (
        <FormsView
          onOverview={goOverview}
          onNavigate={navigate}
          extraForms={uploadedForms}
          onAddForm={(f) => setUploadedForms((prev) => [f, ...prev])}
          onDeleteForm={async (id) => {
            const entry = uploadedForms.find((f) => f.id === id)
            try {
              await deleteUserUpload(id, entry?.objectPath)
            } catch (err) {
              setAppToast(`删除失败：${err.message}`)
            }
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
    if (view === 'recent') return <RecentView onOverview={goOverview} onNavigate={navigate} extraEntries={uploadedForms} />
    if (view.startsWith('stage:'))
      return (
        <StageView
          no={view.split(':')[1]}
          onOverview={goOverview}
          onNavigate={navigate}
          extraForms={uploadedForms}
          onAddForm={(f) => setUploadedForms((prev) => [f, ...prev])}
          notify={setAppToast}
        />
      )
    if (view.startsWith('topic:')) {
      const [, stageNo, topicNo] = view.split(':')
      return (
        <TopicView
          stageNo={stageNo}
          topicNo={topicNo}
          onBack={() => navigate(`stage:${stageNo}`)}
          onNavigate={navigate}
          notify={setAppToast}
        />
      )
    }
    if (view.startsWith('article:')) {
      const parts = view.split(':')
      const [, stageNo, topicNo, idxOrCustom, customId] = parts
      const isCustom = idxOrCustom === 'custom'
      const articleId = isCustom ? customId : null
      return (
        <ArticleView
          stageNo={stageNo}
          topicNo={topicNo}
          articleIdx={idxOrCustom}
          articleId={articleId}
          onBack={() => navigate(`topic:${stageNo}:${topicNo}`)}
          notify={setAppToast}
        />
      )
    }
    return <OverviewView onNavigate={navigate} />
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#f5f6f8] text-gray-900">
      <Sidebar
        activeView={view}
        onNavigate={navigate}
        search={search}
        onSearch={setSearch}
        notify={setAppToast}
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
            <SearchView keyword={search} onNavigate={navigate} extraEntries={uploadedForms} />
          ) : (
            renderView()
          )}
        </div>
      </main>

      {/* 全局 Toast */}
      {appToast && (
        <div className="fixed right-6 top-6 z-50 rounded-lg border border-blue-100 bg-white px-4 py-3 text-sm text-gray-700 shadow-lg">
          {appToast}
        </div>
      )}
    </div>
  )
}