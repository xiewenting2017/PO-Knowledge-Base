import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import Sidebar, { PlatformSwitcher } from './components/Sidebar'
import HelpCenterView from './components/HelpCenterView'
import GlobalConfirmDialog from './components/GlobalConfirmDialog'
import GlobalPromptDialog from './components/GlobalPromptDialog'
import RichTextEditor from './components/RichTextEditor'
import PageState from './components/PageState'
import SearchClearButton from './components/SearchClearButton'
import LoadingDots from './components/LoadingDots'
import {
  ArrowRightIcon,
  ClockIcon,
  ArrowLeftIcon,
  FileIcon,
  FolderIcon,
  BookIcon,
  DownloadIcon,
  EyeIcon,
  SearchIcon,
  ChevronDownIcon,
  WordFileIcon,
  ExcelFileIcon,
  MdFileIcon,
  UploadIcon,
  TrashIcon,
  LayersIcon,
  ShieldIcon,
  ClipboardIcon,
  GaugeIcon,
  CheckCircleIcon,
  PlusIcon,
  ChevronRightIcon,
  XIcon,
  MoreIcon,
  InboxIcon,
  InfoIcon,
} from './components/Icons'
import {
  stages,
  getStageTopic,
  getTopicArticles,
  getArticleDetail,
  getTemplates,
} from './data'
import {
  fetchResourceEdit,
  saveResourceEdit,
  undoResourceEdit,
  resetResourceEdit,
  exportEditedResource,
} from './services/fileService'
import {
  articleContentToHtml,
  markdownLiteToHtml,
  htmlToEditableText,
} from './lib/articleContent'
import {
  uploadFile,
  removeFile,
  fetchArticles,
  insertArticle,
  updateArticle,
  deleteArticle,
  fetchAttachments,
  insertAttachment,
  updateAttachment,
  deleteAttachment,
  fetchKbEntries,
  insertKbEntry,
  updateKbEntry,
  deleteKbEntry,
  fetchArticleById,
  insertKbArticle,
  updateKbArticle,
  deleteKbArticle,
  htmlToPlainText,
  estimateReadTime,
  fetchStageResources,
  fetchStageResourceText,
  fetchAllStageResources,
  insertStageResource,
  updateStageResource,
  findDuplicateSaveTarget,
  findConversationBinding,
  extractResourceText,
  extractResourceTextDetailed,
  softDeleteStageResource,
  restoreStageResource,
  fetchDeletedStageResources,
  purgeStageResource,
  fetchArticlesByTopicId,
  fetchKbArticleById,
  searchKnowledgeBase,
  getCurrentUserId,
  fetchTreeNodes,
  insertTreeNode,
  fetchTopicsByStage,
  syncTopicArticleCount,
  fetchStageStats,
  fetchOverviewStats,
  insertTopic,
  updateTopic,
  softDeleteTopic,
  setPlatform,
  fetchWorkspaces,
  insertWorkspace,
  updateWorkspace,
  deleteWorkspace,
  clearWorkspaceContent,
  deleteOrphanTreeNodes,
  deleteOrphanContentRows,
  deleteOrphanStageResources,
  countWorkspaceAssets,
  fetchCategories,
  insertCategory,
  updateCategory,
  deleteCategory,
  fetchGlobalDashboard,
  isSupabaseConfigured,
  signInUser,
  signOutUser,
  getCurrentSession,
  getAuthToken,
  onAuthStateChange,
  resetPasswordForEmail,
  updateUserProfile,
  adminListUsers,
  adminCreateUser,
  adminUpdateUser,
  adminResetUserPassword,
  adminSetUserActive,
  adminDeleteUser,
  adminGetMenuPermissions,
  adminUpdateRoleMenus,
  moveKbArticle,
  moveKbResource,
  moveKbTopic,
  moveKbAttachment,
  copyKbContent,
  setCurrentWorkspaceId,
  fetchUserPreference,
  saveActiveWorkspace,
  runQueuedStorageCleanup,
  fetchP0Items,
  isAbortedRequestError,
  fetchKbTemplates,
} from './lib/supabase'
import { PLATFORMS, PLATFORM_STATS, platformMeta } from './lib/platformData'
import { ROLE_LABELS, MENU_ITEMS, MENU_LABELS, ROLE_KEYS } from '../shared/menuConfig.js'
import { useTreeStore } from './store/treeStore'
import { useConfirm } from './store/confirmStore'
import { loadUserPreferences, saveUserPreferences } from './lib/userPreferences'
import TemplatePickerModal from './components/TemplatePickerModal'
import TemplateSelectorPage from './components/TemplateSelectorPage'
import AdminTemplatesView from './components/AdminTemplatesView'
import { applyKbTemplate, buildTemplateResultMessage } from './lib/templateInit'
import { getKbTemplate, isTemplateP0Enabled, setRuntimeTemplates, clearRuntimeTemplates } from './lib/kbTemplates'
import { resolveWorkspaceP0Enabled } from './lib/workspaceP0'
import { resolveChecklistName, resolveChecklistMode, normalizeChecklistName, CHECKLIST_NAME_MAX, DEFAULT_CHECKLIST_NAMES, getTemplateDefaultChecklistMode, getTemplateDefaultChecklistName } from './lib/checklistDisplay'
import { generateGuideQuestions, loadLastGuideKeys, saveLastGuideKeys, isHelpGuideKey } from './lib/aiGuideQuestions'
import {
  HISTORY_LIMIT,
  readChatHistory,
  writeChatHistory,
  makeThumbnail,
  serializeMessages,
  hydrateMessages,
  buildSavedSummary,
} from './lib/aiChatHistory'
import {
  loadP0Checklist,
  saveP0Checklist,
  upsertCustomItem,
  deleteCustomItem,
  toggleChecked,
  getP0BadgeCount,
  addGroup,
  renameGroup,
  deleteGroup,
  assignItem,
  clearP0Checklist,
} from './lib/p0Checklist'

// ============ 多端知识库平台全局状态（B端 / C端 / 小程序端） ============
const PlatformContext = createContext({
  currentPlatform: 'B端',
  setCurrentPlatform: () => {},
  workspaces: [], // kb_workspaces 表的工作空间列表（动态）
  currentWorkspace: null, // 当前激活的工作空间对象（workspaces 中匹配 currentPlatform 的那条）
  createWorkspace: async () => null, // 新建工作空间（无空间时侧边栏「新增知识库」会引导到此）
})
export const usePlatform = () => useContext(PlatformContext)

// ============ 小工具组件 ============
// 文件格式 → 图标与配色
const FILE_TYPE_META = {
  docx: { label: 'DOCX', Icon: WordFileIcon, iconClass: 'text-blue-600', badgeClass: 'bg-blue-50 text-blue-600' },
  doc: { label: 'DOC', Icon: WordFileIcon, iconClass: 'text-blue-500', badgeClass: 'bg-blue-50 text-blue-500' },
  xlsx: { label: 'XLSX', Icon: ExcelFileIcon, iconClass: 'text-emerald-600', badgeClass: 'bg-emerald-50 text-emerald-600' },
  xls: { label: 'XLS', Icon: ExcelFileIcon, iconClass: 'text-emerald-600', badgeClass: 'bg-emerald-50 text-emerald-600' },
  csv: { label: 'CSV', Icon: ExcelFileIcon, iconClass: 'text-emerald-500', badgeClass: 'bg-emerald-50 text-emerald-500' },
  md: { label: 'MD', Icon: MdFileIcon, iconClass: 'text-gray-700', badgeClass: 'bg-gray-100 text-gray-700' },
  txt: { label: 'TXT', Icon: MdFileIcon, iconClass: 'text-gray-600', badgeClass: 'bg-gray-100 text-gray-600' },
  pdf: { label: 'PDF', Icon: FileIcon, iconClass: 'text-red-500', badgeClass: 'bg-red-50 text-red-500' },
  pptx: { label: 'PPTX', Icon: FileIcon, iconClass: 'text-orange-500', badgeClass: 'bg-orange-50 text-orange-500' },
  ppt: { label: 'PPT', Icon: FileIcon, iconClass: 'text-orange-400', badgeClass: 'bg-orange-50 text-orange-400' },
  png: { label: 'IMG', Icon: FileIcon, iconClass: 'text-violet-500', badgeClass: 'bg-violet-50 text-violet-500' },
  jpg: { label: 'IMG', Icon: FileIcon, iconClass: 'text-violet-500', badgeClass: 'bg-violet-50 text-violet-500' },
  jpeg: { label: 'IMG', Icon: FileIcon, iconClass: 'text-violet-500', badgeClass: 'bg-violet-50 text-violet-500' },
  webp: { label: 'IMG', Icon: FileIcon, iconClass: 'text-violet-500', badgeClass: 'bg-violet-50 text-violet-500' },
  gif: { label: 'IMG', Icon: FileIcon, iconClass: 'text-violet-500', badgeClass: 'bg-violet-50 text-violet-500' },
  note: { label: '笔记', Icon: MdFileIcon, iconClass: 'text-amber-600', badgeClass: 'bg-amber-50 text-amber-600' },
}

// 附件上传统一约束（前端 accept / 校验 / 提示文案共用同一份配置）
const UPLOAD_MAX_MB = 20
const UPLOAD_ACCEPT_EXTS = [
  'pdf', 'docx', 'doc', 'xlsx', 'xls', 'csv', 'md', 'txt', 'pptx', 'ppt',
  'png', 'jpg', 'jpeg', 'webp',
]
const UPLOAD_ACCEPT = UPLOAD_ACCEPT_EXTS.map((e) => `.${e}`).join(',')
// 明确禁止上传的可执行 / 脚本类型（与后端保持一致）
const BLOCKED_UPLOAD_EXTS = [
  'exe', 'com', 'bat', 'cmd', 'msi', 'scr', 'vbs', 'vbe', 'js', 'jse',
  'ps1', 'sh', 'dll', 'jar', 'hta', 'reg', 'apk',
]

// ============ 目录面包屑（真实父链） ============
// 历史数据里可能出现 '--' / '自定义节点' 这类兜底占位名，一律不直接展示
const NODE_NAME_PLACEHOLDERS = ['--', '-', '自定义节点', '未命名', 'undefined', 'null']
function nodeDisplayName(node) {
  const name = String(node?.name ?? node?.title ?? '').trim()
  if (!name || NODE_NAME_PLACEHOLDERS.includes(name)) return '未命名节点'
  return name
}
// 沿 parent_id 向上回溯完整父链（根 → 当前节点）。
// 父节点缺失 / 已删除时自然截止，不补断链占位；Set 防止脏数据成环导致死循环。
function buildNodePath(nodes, nodeId) {
  if (!nodeId || !Array.isArray(nodes) || !nodes.length) return []
  const map = new Map(nodes.filter(Boolean).map((n) => [n.id, n]))
  const path = []
  const seen = new Set()
  let cur = map.get(nodeId)
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    path.unshift(cur)
    cur = cur.parent_id ? map.get(cur.parent_id) : null
  }
  return path
}
// 能抽取正文、供 AI 助手按内容检索的格式（doc/ppt 仅作附件保存）
const TEXT_EXTRACT_EXTS = ['pdf', 'docx', 'xlsx', 'xls', 'csv', 'md', 'txt', 'pptx', 'png', 'jpg', 'jpeg', 'webp']
// 该文件是否具备正文解析能力（决定是否展示「重新解析」入口）
function canExtractText(name) {
  const ext = String(name || '').split('.').pop().toLowerCase()
  return TEXT_EXTRACT_EXTS.includes(ext)
}
// 解析失败原因 → 用户可读文案（失败不阻断上传，只影响 AI 检索）
const EXTRACT_FAIL_TEXT = {
  UNSUPPORTED_LEGACY: '老版 doc/ppt 格式不支持正文解析，仅作附件保存',
  NO_TEXT_LAYER: 'PDF 没有可提取的文本层（扫描件），暂无法提取正文',
  TIMEOUT: '正文解析超时（20 秒），可稍后点击「重新解析」重试',
  VLM_UNAVAILABLE: '图片理解服务不可用（未配置或调用失败），仅按文件名检索',
  PARSE_ERROR: '文件正文解析失败，可稍后点击「重新解析」重试',
}
// 图片识别 Tab 只收图片（走 VLM）；知识问答 Tab 收文档 + 图片（图片经 VLM 解析成正文后参与问答）
const IMAGE_UPLOAD_EXTS = ['png', 'jpg', 'jpeg', 'webp']
const DOC_UPLOAD_EXTS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'md', 'txt', 'ppt', 'pptx']
const ATTACH_MAX_BYTES = 20 * 1024 * 1024
const ATTACH_MAX_MB = 20
// 图片识别 Tab 的文件选择框：仅 JPG / PNG / WebP
const IMAGE_ONLY_ACCEPT = 'image/png,image/jpeg,image/webp'
// 知识问答 Tab 的附件选择框：文档 + 图片
const QA_ATTACH_ACCEPT = '.pdf,.docx,.xlsx,.pptx,.md,.txt,.csv,image/png,image/jpeg,image/webp'
// 知识问答附件允许的扩展名（文档 + 图片）
const QA_ATTACH_EXTS = [...DOC_UPLOAD_EXTS, ...IMAGE_UPLOAD_EXTS]
// 注入提问的附件正文上限，避免超长文本拖慢/超出模型上下文
const DOC_PROMPT_LIMIT = 12000
// 对话区展示的正文上限：超出部分折叠，避免一次渲染几十万字卡顿
const DOC_PREVIEW_LIMIT = 20000
function fileExtOf(name) {
  return String(name || '').split('.').pop().toLowerCase()
}
// 知识问答附件校验：文档 + JPG / PNG / WebP 图片，20MB 上限
function validateQaAttachFile(file) {
  if (!file) return '请选择文件'
  if (!QA_ATTACH_EXTS.includes(fileExtOf(file?.name))) return '仅支持 PDF / Word / Excel / PPT / TXT / MD / CSV 与 JPG / PNG / WebP 图片'
  if (file.size > ATTACH_MAX_BYTES) return `文件不能超过 ${ATTACH_MAX_MB}MB，请压缩后重试`
  return ''
}
// 文档正文 → 对话区内容（默认全量展示，仅在极长时截断兜底）
function buildDocSummary(text) {
  const t = String(text || '').trim()
  if (!t) return ''
  return t.length > DOC_PREVIEW_LIMIT ? `${t.slice(0, DOC_PREVIEW_LIMIT)}…（内容过长，仅展示前 ${DOC_PREVIEW_LIMIT} 字）` : t
}
// 附件真实类型标签：表格 / 图片 / 演示 / 文档 / 附件（来源卡片展示，避免统一显示为「附件」）
const RESOURCE_TYPE_BY_EXT = {
  xlsx: '表格', xls: '表格', csv: '表格',
  png: '图片', jpg: '图片', jpeg: '图片', webp: '图片', gif: '图片',
  pptx: '演示', ppt: '演示',
  pdf: '文档', docx: '文档', doc: '文档', md: '文档', txt: '文档',
}
function resourceTypeLabel(name, fileType) {
  // 扩展建议入库没有附件文件，类型由 file_type 承载（不按空文件名误判为「附件」）
  if (fileType === 'note') return '笔记（扩展建议）'
  const ext = String(name || '').split('.').pop().toLowerCase()
  return RESOURCE_TYPE_BY_EXT[ext] || '附件'
}

// 文章正文 HTML 兜底格式化：仅针对「商业模式画布」里被拍平的「九大模块」一段。
// 该段原本应是「右侧（市场与收入）/ 中间（核心）/ 左侧（能力与成本）」三个分组下的 9 个模块列表，
// 但入库时被降级成了单个 <p> 内嵌多个 <strong> 小标题、所有模块内容粘成一坨。
// 这里识别这种段落并拆成 <h4> 小节 + <ul> 列表；其他段落原样返回，绝不改动。
function repairBmcModulesHtml(html) {
  const source = String(html || '')
  if (!source) return source
  // 三段标志性小标题同时存在才触发，避免误伤其他文章
  const hasRight = source.includes('右侧（市场与收入）')
  const hasMiddle = source.includes('中间（核心）')
  const hasLeft = source.includes('左侧（能力与成本）')
  if (!hasRight || !hasMiddle || !hasLeft) return source

  // 定位「拍平段」：含三段小标题的那个 <p>...</p>
  const pRe = /<p>([\s\S]*?)<\/p>/g
  let matched = null
  let m
  while ((m = pRe.exec(source)) !== null) {
    const body = m[1]
    if (body.includes('右侧（市场与收入）') && body.includes('中间（核心）') && body.includes('左侧（能力与成本）')) {
      matched = { full: m[0], body, index: m.index }
      break
    }
  }
  if (!matched) return source

  // 从 <strong>区域模块核心问题右侧（市场与收入）</strong>... 这种拍平文本里，
  // 按三个 <strong> 分组标记切成 3 段，每段再按「模块名 + 描述」拆成列表项。
  // 模块名固定为 9 个（商业模式画布标准九模块），按出现顺序匹配；描述为其后紧跟的中文文本。
  const GROUP_MARKERS = [
    { key: 'right', title: '右侧（市场与收入）' },
    { key: 'middle', title: '中间（核心）' },
    { key: 'left', title: '左侧（能力与成本）' },
  ]
  // 每个分组下的模块名（按九模块标准定义），用于把「模块名描述」粘在一起的文本切开
  const GROUP_MODULES = {
    right: ['客户细分', '渠道通路', '客户关系', '收入来源'],
    middle: ['价值主张'],
    left: ['核心资源', '关键活动', '重要合作', '成本结构'],
  }

  // 把 <strong>右侧（市场与收入）</strong> 这种标记换成占位，方便按 <strong> 切分
  const body = matched.body
  // 先把 <strong>区域模块核心问题右侧（市场与收入）</strong> 里的前缀「区域模块核心问题」剥掉，
  // 让分组标题更干净；其他 <strong> 不动。
  const cleanedBody = body.replace(/<strong>区域模块核心问题右侧（市场与收入）<\/strong>/, '<strong>右侧（市场与收入）</strong>')

  // 按 <strong>...</strong> 切分（保留捕获的小标题），把文本切成片段
  const parts = cleanedBody.split(/(<strong>[\s\S]*?<\/strong>)/g).filter(Boolean)
  // 组装分组：遇到「右侧/中间/左侧」<strong> 就开新组，之后的普通文本归该组
  const groups = []
  let currentGroup = null
  for (const seg of parts) {
    const sm = seg.match(/^<strong>([\s\S]*?)<\/strong>$/)
    if (sm) {
      const label = sm[1].trim()
      const marker = GROUP_MARKERS.find((g) => label.includes(g.title))
      if (marker) {
        currentGroup = { ...marker, text: '' }
        groups.push(currentGroup)
      }
      // 其他 <strong>（旧版没有，先兼容）直接丢掉，避免重复
      continue
    }
    if (currentGroup) currentGroup.text += seg
  }

  // 对每个分组，按模块名切片，生成 <ul><li><strong>模块名</strong>：描述</li></ul>
  const buildList = (group) => {
    const modules = GROUP_MODULES[group.key] || []
    let text = group.text
    const items = []
    // 依次在 text 中定位每个模块名，截出该模块的描述
    let cursor = 0
    const positions = []
    for (const name of modules) {
      const idx = text.indexOf(name, cursor)
      if (idx < 0) continue
      positions.push({ name, start: idx })
      cursor = idx + name.length
    }
    for (let i = 0; i < positions.length; i++) {
      const { name, start } = positions[i]
      const end = i + 1 < positions.length ? positions[i + 1].start : text.length
      const desc = text.slice(start + name.length, end).trim()
      items.push({ name, desc })
    }
    if (!items.length) return ''
    return `<ul>${items.map((it) => `<li><strong>${it.name}</strong>${it.desc ? `：${it.desc}` : ''}</li>`).join('')}</ul>`
  }

  const replacementHtml = groups
    .map((g) => `<h4>${g.title}</h4>${buildList(g)}`)
    .join('')

  return source.slice(0, matched.index) + replacementHtml + source.slice(matched.index + matched.full.length)
}

// 文章正文统一渲染入口（详情页 / 目录提取 / 一键整理共用）：
// 已存 HTML 原样走画布兜底；存量压平的纯文本 / Markdown 先转 HTML 再走兜底，保证 **加粗**、换行、列表、轮次分段正常
function renderArticleContentHtml(raw) {
  return repairBmcModulesHtml(articleContentToHtml(raw))
}

// 极简行内 Markdown 渲染：仅处理 **加粗** 与行首列表标记，避免引入重型依赖。
// 返回 React 节点数组；其他字符原样保留，换行由外层 whitespace-pre-wrap 处理。
function renderInlineMarkdown(text) {
  const str = String(text ?? '').trim()
  if (!str) return str
  // 1) 行首列表标记（- / * / 数字.）→ 小圆点 + 缩进
  const listMatch = str.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/)
  let body = str
  let listBullet = false
  if (listMatch) {
    body = listMatch[1]
    listBullet = true
  }
  // 2) 行内 **加粗** → <strong>（用惰性匹配，避免贪婪吞掉多对 **）
  const parts = body.split(/(\*\*[^*]+?\*\*)/g)
  const nodes = parts.map((seg, i) => {
    if (!seg) return null
    if (/^\*\*[^*]+?\*\*$/.test(seg)) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {seg.slice(2, -2)}
        </strong>
      )
    }
    return <span key={i}>{seg}</span>
  })
  if (listBullet) {
    return (
      <span className="flex">
        <span className="mr-2 select-none text-slate-400">•</span>
        <span className="min-w-0">{nodes}</span>
      </span>
    )
  }
  return nodes
}

// 业务分类 → 强调色（用于概览卡片）
const CATEGORY_ACCENT = {
  市场与战略类: 'bg-indigo-500',
  需求与调研类: 'bg-blue-500',
  规划与设计类: 'bg-sky-500',
  研发与交付类: 'bg-emerald-500',
  运营与商业化类: 'bg-amber-500',
}
const CATEGORY_DESC = {
  市场与战略类: '市场洞察、竞品分析与商业化战略',
  需求与调研类: '需求采集、用户调研与竞品分析',
  规划与设计类: '产品规划、方案设计与原型规范',
  研发与交付类: '研发协同、测试验收与发布上线',
  运营与商业化类: '数据运营、增长与客户成功',
  其他分类: '未指定业务场景的上传文件',
}
const CATEGORY_PALETTE = ['bg-indigo-500', 'bg-blue-500', 'bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-violet-500', 'bg-teal-500', 'bg-rose-500']

// === 未登录深链回跳 ===
// 未登录访问深链时先把目标路径暂存下来，登录成功后回到该页面而不是总览。
// 用 localStorage（跨标签页共享，避免登录发生在另一个标签页时读不到）+ 30 分钟时效。
const RETURN_TO_KEY = 'kb_return_to'
const RETURN_TO_TTL = 30 * 60 * 1000
// 仅允许回跳到应用内真实可解析的路由，避免回跳到登录页或非法地址
const APP_ROUTE_PREFIXES = ['/stage/', '/topic/', '/article/', '/node/']
const APP_ROUTE_PATHS = ['/forms', '/p0', '/pending', '/recent', '/admin', '/admin/users', '/profile', '/help']
function isAppRoutePath(path) {
  if (!path || !path.startsWith('/') || path.startsWith('//')) return false
  return APP_ROUTE_PREFIXES.some((p) => path.startsWith(p)) || APP_ROUTE_PATHS.includes(path)
}
function saveReturnTo(path) {
  try {
    localStorage.setItem(RETURN_TO_KEY, JSON.stringify({ path, ts: Date.now() }))
  } catch { /* 忽略：隐私模式不可写，退化为回总览 */ }
}
// 取出即作废（只回跳一次），超时或非法路径返回空串
function consumeReturnTo() {
  try {
    const raw = localStorage.getItem(RETURN_TO_KEY)
    localStorage.removeItem(RETURN_TO_KEY)
    if (!raw) return ''
    const { path, ts } = JSON.parse(raw)
    if (!isAppRoutePath(path)) return ''
    if (!ts || Date.now() - Number(ts) > RETURN_TO_TTL) return ''
    return path
  } catch {
    return ''
  }
}
function clearReturnTo() {
  try { localStorage.removeItem(RETURN_TO_KEY) } catch { /* 忽略 */ }
}

// === 二次登录「秒出」持久缓存（按 user.id + platform 隔离） ===
// 退出登录再切回原账号时，先用这份 localStorage 快照秒出页面，再后台静默拉最新覆盖。
const SNAPSHOT_PREFIX = 'kb_snapshot_'
function readSnapshot(userId, platform) {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_PREFIX}${userId}_${platform}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
function writeSnapshot(userId, platform, data) {
  try {
    localStorage.setItem(`${SNAPSHOT_PREFIX}${userId}_${platform}`, JSON.stringify(data))
  } catch {
    // localStorage 不可用（隐私模式）时静默降级
  }
}

// 把数据库统计出的 categoryCounts 转成「手边表单」分类卡片数组
// 以「实际有资源的分类」为准生成卡片：有资源但尚未配置到 kb_categories 时，
// 用其分类名（含 category 为空时归入的「其他分类」）兜底展示，避免附件被右侧面板丢弃；
// 同时保留动态分类配置（含 0 计数的空分类）作为入口。
function buildCategoryCards(categoryCounts, dynamicCats) {
  const cc = categoryCounts || {}
  const catMeta = {}
  ;(dynamicCats || []).forEach((c) => { if (c?.name) catMeta[c.name] = c })

  const orderedKeys = []
  Object.keys(cc).forEach((key) => { if (key && (cc[key] || 0) > 0 && !orderedKeys.includes(key)) orderedKeys.push(key) })
  ;(dynamicCats || []).forEach((c) => { if (c?.name && !orderedKeys.includes(c.name)) orderedKeys.push(c.name) })

  return orderedKeys.map((key, i) => {
    const meta = catMeta[key]
    return {
      label: key,
      count: cc[key] || 0,
      desc: CATEGORY_DESC[key] || meta?.description || '上传的配套资源',
      accent: CATEGORY_ACCENT[key] || CATEGORY_PALETTE[i % CATEGORY_PALETTE.length],
    }
  })
}

// 根据文件名推导 fileType（覆盖可解析正文与仅存附件的常见知识库格式）
function fileTypeFromName(name) {
  const ext = (name.split('.').pop() || '').toLowerCase()
  return UPLOAD_ACCEPT_EXTS.includes(ext) ? ext : null
}

// 把 ISO 时间戳格式化成「今天 / 昨天 / N 天前 / YYYY-MM-DD」
function formatDate(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    const now = new Date()
    const startOfDay = (dt) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime()
    const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000)
    if (diffDays <= 0) return '今天'
    if (diffDays === 1) return '昨天'
    if (diffDays < 30) return `${diffDays} 天前`
    return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '-')
  } catch {
    return ''
  }
}

// 给请求加超时兜底：后台休眠/网络假死会让 Supabase 请求一直 pending，
// 超过 ms 毫秒立即 reject，避免 await 永不返回导致全局 Loading 无法被 finally 复位。
function withTimeout(promise, ms = 8000, label = '请求') {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时（${ms}ms）`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// 仅 Storage 管理的附件需要 signed URL；静态模板和外部链接继续直接访问。
function entryStoragePath(entry, url) {
  const explicitPath = entry.storagePath || entry.objectPath || entry.attachmentPath || ''
  if (explicitPath) return explicitPath
  const isStorageUrl = url.startsWith('/storage/attachments/')
    || /^https?:\/\/[^/]+\/storage\/attachments\//.test(url)
    || /^(stage-resources|attachments)\//.test(url)
  return isStorageUrl ? url : ''
}

async function resolveFileAccessUrl(entry, url) {
  const storagePath = entryStoragePath(entry, url)
  if (!storagePath) return url
  const { getSignedFileUrl } = await import('./services/fileService')
  return getSignedFileUrl(storagePath)
}

async function openFileInNewTab(entry) {
  const originalUrl = entry.fileUrl || entry.filePath || ''
  if (!originalUrl) return
  const popup = window.open('about:blank', '_blank')
  try {
    const url = await resolveFileAccessUrl(entry, originalUrl)
    if (popup) {
      popup.opener = null
      popup.location.href = url
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  } catch (err) {
    popup?.close()
    console.error('[openFileInNewTab]', err)
    window.open(originalUrl, '_blank', 'noopener,noreferrer')
  }
}

// 下载条目绑定的文件：先 fetch 成 blob 再触发下载，确保 download 属性生效（跨域时浏览器会忽略 download 属性）
async function downloadFile(entry) {
  const originalUrl = entry.fileUrl || entry.filePath || ''
  if (!originalUrl) return
  let url = originalUrl

  // 确保文件名带后缀：优先用 fileName（已带后缀），否则用 name + fileType 拼接
  let fileName = entry.fileName || entry.title || entry.name || 'download'
  if (!/\.[a-zA-Z0-9]+$/.test(fileName)) {
    // 如果没有后缀，根据 fileType 补上
    const ext = entry.fileType ? `.${entry.fileType.toLowerCase()}` : ''
    fileName = fileName + ext
  }

  try {
    // 第一步：按需换取 signed URL，再 fetch 下载为 blob（跨域请求）
    url = await resolveFileAccessUrl(entry, originalUrl)
    const resp = await fetch(url)
    if (!resp.ok) throw new Error(`下载失败：${resp.status}`)
    const blob = await resp.blob()

    // 第二步：创建 blob URL（同源，download 属性生效）
    const blobUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)

    // 第三步：释放 blob URL
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
  } catch (err) {
    console.error('[downloadFile]', err)
    // 降级方案：直接打开 URL
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

// 下载编辑后的文件：走后端导出接口，拿到 blob 后触发下载；失败向上抛出由调用方提示
async function downloadEditedFile(entry) {
  if (!entry?.id) throw new Error('缺少文件 ID，无法下载编辑后文件')
  const fallbackName = entry.fileName || entry.title || entry.name || 'download'
  const { blob, fileName } = await exportEditedResource(entry.id, fallbackName)
  const blobUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = blobUrl
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}

// 取真实文件扩展名（优先 fileName，其次 fileType）
function resolveFileExt(fileName, fileType) {
  const nameExt = (fileName || '').includes('.')
    ? (fileName || '').split('.').pop().toLowerCase().replace(/^\./, '')
    : ''
  const typeExt = (fileType || '').toLowerCase().replace(/^\./, '')
  return nameExt || typeExt
}

// 可在线编辑的类型：xlsx/xls -> xlsx，csv -> csv，md/txt -> text
function editableKindOf(fileName, fileType) {
  const ext = resolveFileExt(fileName, fileType)
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx'
  if (ext === 'csv') return 'csv'
  if (ext === 'md' || ext === 'txt') return 'text'
  return ''
}

// 根据真实文件名后缀判断预览方式（file_type 只做图标分类，未必等于扩展名）
// 优先从 fileName 取扩展名并转小写；fileName 缺失时回退到 fileType（兼容 docx/DOCX/带点/空值）
function previewKind(fileName, fileType) {
  const ext = resolveFileExt(fileName, fileType)
  if (!ext) return 'unsupported'
  if (ext === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image'
  if (ext === 'docx') return 'docx'
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx'
  if (ext === 'csv') return 'csv'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'md' || ext === 'txt') return 'text'
  // 文本笔记（扩展建议等无原文件资源）：file_type 直接标记为 note，按正文渲染
  if (ext === 'note') return 'note'
  return 'unsupported'
}

// 规整可编辑表格数据：保证首个 sheet 非空、每行列数一致，便于直接渲染输入框
function normalizeEditableSheets(rawSheets) {
  const list = Array.isArray(rawSheets) && rawSheets.length
    ? rawSheets.map((sheet, si) => ({
        name: String(sheet?.name || `Sheet${si + 1}`),
        rows: Array.isArray(sheet?.rows)
          ? sheet.rows.map((row) => (Array.isArray(row) ? row.map((c) => (c == null ? '' : String(c))) : []))
          : [],
      }))
    : [{ name: 'Sheet1', rows: [] }]
  if (!list[0].rows.length) list[0].rows = [['']]
  const colCount = Math.max(1, ...list[0].rows.map((row) => row.length))
  list[0].rows = list[0].rows.map((row) => {
    const nextRow = row.slice()
    while (nextRow.length < colCount) nextRow.push('')
    return nextRow
  })
  return list
}

// 在线预览弹窗：通过 /api/files/:id 拉取真实文件流，按类型渲染。
// 用 createPortal 挂到 body，避免被带 transform（hover 上浮）的卡片祖先改变 fixed 定位基准。
function FilePreviewModal({ resource, onClose }) {
  const confirm = useConfirm()
  const name = resource?.name || resource?.title || resource?.fileName || '文件'
  // 临时图片（尚未入库）或文章附件（直链）直接用可访问 URL 预览，不请求 /api/files/:id
  const directPreviewUrl = resource?.previewUrl || ''
  const kindByName = previewKind(resource?.fileName || '', resource?.fileType || '')
  // 有直链时优先按扩展名判断预览方式；扩展名无法识别（如临时图片只有 mime）再回退为图片
  const kind = kindByName === 'unsupported' && directPreviewUrl ? 'image' : kindByName
  // 文本笔记没有原文件：不请求文件流，也不提供下载
  const isNoteKind = kind === 'note'
  const hasDownloadableFile = !isNoteKind && !!(directPreviewUrl || resource?.fileUrl || resource?.id)
  // <img>/<iframe> 无法携带请求头，token 走查询参数
  const src = directPreviewUrl || `/api/files/${resource?.id}?token=${encodeURIComponent(getAuthToken())}`
  // 在线编辑：仅对已入库的 kb_stage_resources 表格/文本资源开放
  const editKind = editableKindOf(resource?.fileName || '', resource?.fileType || '')
  const isEditable = !isNoteKind && !!resource?.id && !!editKind && (kind === 'xlsx' || kind === 'csv' || kind === 'text')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [docHtml, setDocHtml] = useState('')
  const [rows, setRows] = useState(null)
  const [baseSheets, setBaseSheets] = useState(null)
  const [text, setText] = useState('')
  const [noteText, setNoteText] = useState('')

  // 在线编辑状态
  const [savedEdit, setSavedEdit] = useState(null) // { content, editedAt, canUndo, historyCount }
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(null) // 表格：{ kind, sheets }；文本：{ kind:'text', text }
  const [saving, setSaving] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [editError, setEditError] = useState('')
  const [editNotice, setEditNotice] = useState('')

  const activeEdit = savedEdit && savedEdit.resourceId === resource?.id ? savedEdit : null
  const editedContent = activeEdit?.content || null
  const hasEdits = !!editedContent
  const editedRows = editedContent && editedContent.kind !== 'text' && Array.isArray(editedContent.sheets)
    ? (editedContent.sheets[0]?.rows || [])
    : null
  const displayRows = editedRows || rows || []
  const displayText = editedContent?.kind === 'text' ? String(editedContent.text || '') : text

  // 打开资源时重置编辑相关状态
  useEffect(() => {
    setSavedEdit(null)
    setEditing(false)
    setDraft(null)
    setEditError('')
    setEditNotice('')
  }, [resource?.id])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    setDocHtml('')
    setRows(null)
    setBaseSheets(null)
    setText('')
    setNoteText('')

    // 没有选中文件：不渲染弹窗（见下方 return null），也不发起任何请求
    if (!resource) {
      setLoading(false)
      return () => {}
    }
    // 文本笔记：直接用调用方带来的正文，缺失时按 id 读完整 search_text（不碰文件接口）
    if (kind === 'note') {
      const inline = String(resource?.content || '').trim()
      if (inline) {
        setNoteText(inline)
        setLoading(false)
        return () => {}
      }
      if (!resource?.id) {
        setLoading(false)
        setError('该笔记没有可预览的正文')
        return () => {}
      }
      ;(async () => {
        try {
          const t = await fetchStageResourceText(resource.id)
          if (alive) setNoteText(t || '')
        } catch (e) {
          if (alive) setError(e?.message || '正文加载失败，请稍后重试')
        } finally {
          if (alive) setLoading(false)
        }
      })()
      return () => { alive = false }
    }
    if (!resource?.id && !directPreviewUrl) {
      setLoading(false)
      setError('缺少文件信息，无法预览')
      return () => {}
    }
    // pdf / 图片 / 不支持格式：直接交给 iframe / img / 兜底渲染，无需提前 fetch
    if (kind === 'pdf' || kind === 'image' || kind === 'unsupported') {
      setLoading(false)
      return () => {}
    }

    ;(async () => {
      try {
        const resp = await fetch(src)
        if (!resp.ok) throw new Error(`加载失败（HTTP ${resp.status}）`)
        if (kind === 'docx') {
          const buf = await resp.arrayBuffer()
          if (!buf || buf.byteLength === 0) throw new Error('文件内容为空，无法解析')
          const mod = await import('mammoth')
          const mammothMod = mod.convertToHtml ? mod : mod.default || mod
          let result
          try {
            result = await mammothMod.convertToHtml({ arrayBuffer: buf })
          } catch (mammothErr) {
            // mammoth 转换失败（非合法 docx/zip 损坏等）→ 返回具体错误，不降级为「格式不支持」
            const detail = mammothErr?.message || mammothErr?.reason || '文档解析失败，文件可能损坏或不是有效的 .docx'
            throw new Error(`DOCX 解析失败：${detail}`)
          }
          if (alive) setDocHtml(result.value || '<p class="text-gray-400">该文档没有可预览的内容</p>')
        } else if (kind === 'xlsx') {
          const XLSX = await import('xlsx')
          const buf = await resp.arrayBuffer()
          const wb = XLSX.read(buf, { type: 'array' })
          // 读取全部 sheet 的行列数据，供在线编辑保存时保留完整工作簿结构
          const allSheets = (wb.SheetNames || []).map((sheetName, si) => {
            const ws = wb.Sheets[sheetName]
            const sheetRows = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) : []
            return {
              name: sheetName || `Sheet${si + 1}`,
              rows: sheetRows.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? '' : String(c))) : [])),
            }
          })
          if (!allSheets.length) allSheets.push({ name: 'Sheet1', rows: [] })
          if (alive) {
            setBaseSheets(allSheets)
            setRows(allSheets[0].rows || [])
          }
        } else if (kind === 'csv') {
          const XLSX = await import('xlsx')
          const raw = await resp.text()
          const wb = XLSX.read(raw, { type: 'string', raw: true })
          const ws = wb.Sheets[wb.SheetNames[0]]
          const csvRows = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false }) : []
          const normalized = csvRows.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? '' : String(c))) : []))
          if (alive) {
            setRows(normalized)
            setBaseSheets([{ name: 'Sheet1', rows: normalized }])
          }
        } else if (kind === 'text') {
          const t = await resp.text()
          if (alive) setText(t)
        } else if (kind === 'pptx') {
          // PPTX 为 zip 包，复用正文抽取逻辑按页提取文字（不含图片与版式）
          const buf = await resp.arrayBuffer()
          if (!buf || buf.byteLength === 0) throw new Error('文件内容为空，无法解析')
          const t = await extractResourceText(new File([buf], name.endsWith('.pptx') ? name : `${name}.pptx`))
          if (alive) setText(t || '')
        }
      } catch (e) {
        if (alive) setError(e?.message || '预览失败，请稍后重试或下载查看')
      } finally {
        if (alive) setLoading(false)
      }
    })()

    return () => {
      alive = false
    }
  }, [resource, kind, src])

  // 读取后端已保存的编辑状态（仅已入库的表格/文本资源）
  useEffect(() => {
    let alive = true
    if (!resource?.id || !isEditable) return () => { alive = false }
    ;(async () => {
      try {
        const res = await fetchResourceEdit(resource.id)
        if (!alive || !res) return
        setSavedEdit({
          resourceId: resource.id,
          content: res.editedContent || null,
          editedAt: res.editedAt || null,
          canUndo: !!res.canUndo,
          historyCount: res.historyCount || 0,
        })
      } catch (e) {
        if (alive) console.warn('[FilePreviewModal] 读取编辑状态失败:', e?.message || e)
      }
    })()
    return () => { alive = false }
  }, [resource?.id, isEditable])

  const applyEditResponse = (res) => {
    setSavedEdit({
      resourceId: resource?.id || null,
      content: res?.editedContent || null,
      editedAt: res?.editedAt || null,
      canUndo: !!res?.canUndo,
      historyCount: res?.historyCount || 0,
    })
  }

  const startEdit = () => {
    if (!isEditable) return
    setEditError('')
    setEditNotice('')
    if (editKind === 'text') {
      setDraft({ kind: 'text', text: displayText || '' })
    } else {
      const sourceSheets = editedContent && Array.isArray(editedContent.sheets) && editedContent.sheets.length
        ? editedContent.sheets
        : (baseSheets && baseSheets.length ? baseSheets : [{ name: 'Sheet1', rows: displayRows }])
      setDraft({ kind: editKind, sheets: normalizeEditableSheets(sourceSheets) })
    }
    setEditing(true)
  }

  const cancelEdit = () => {
    setEditing(false)
    setDraft(null)
    setEditError('')
  }

  const handleSaveEdit = async () => {
    if (saving || !resource?.id || !draft) return
    setSaving(true)
    setEditError('')
    setEditNotice('')
    try {
      const ext = resolveFileExt(resource?.fileName, resource?.fileType)
      const payload = draft.kind === 'text'
        ? { version: 1, kind: 'text', fileExt: ext, fileName: name, sheets: [], text: draft.text || '' }
        : { version: 1, kind: draft.kind, fileExt: ext, fileName: name, sheets: draft.sheets, text: null }
      const res = await saveResourceEdit(resource.id, payload)
      applyEditResponse(res)
      setEditing(false)
      setDraft(null)
      setEditNotice('已保存编辑内容，可点击「下载编辑后文件」获取新版本')
    } catch (e) {
      setEditError(e?.message || '保存编辑失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const handleUndoEdit = async () => {
    if (undoing || resetting || !resource?.id) return
    setUndoing(true)
    setEditError('')
    setEditNotice('')
    try {
      const res = await undoResourceEdit(resource.id)
      applyEditResponse(res)
      setEditing(false)
      setDraft(null)
      setEditNotice(res?.hasEdits ? '已撤销到上一版本' : '已撤销，当前为原文件')
    } catch (e) {
      setEditError(e?.message || '撤销失败，请稍后重试')
    } finally {
      setUndoing(false)
    }
  }

  const handleResetEdit = async () => {
    if (resetting || undoing || !resource?.id) return
    const ok = await confirm({
      title: '恢复原文件',
      desc: '将放弃当前编辑内容并恢复为原始文件，原始文件不受影响。',
      confirmText: '恢复原文件',
      variant: 'danger',
    })
    if (!ok) return
    setResetting(true)
    setEditError('')
    setEditNotice('')
    try {
      const res = await resetResourceEdit(resource.id)
      applyEditResponse(res)
      setEditing(false)
      setDraft(null)
      setEditNotice('已恢复原文件')
    } catch (e) {
      setEditError(e?.message || '恢复原文件失败，请稍后重试')
    } finally {
      setResetting(false)
    }
  }

  const handleDownloadEdited = async () => {
    if (!resource?.id) return
    setEditError('')
    try {
      await downloadEditedFile({ id: resource.id, fileName: resource?.fileName || name })
    } catch (e) {
      setEditError(e?.message || '下载编辑后文件失败，请稍后重试')
    }
  }

  const draftRows = draft && draft.kind !== 'text' ? (draft.sheets?.[0]?.rows || []) : []
  const draftColCount = Math.max(1, ...draftRows.map((row) => (Array.isArray(row) ? row.length : 0)))

  const updateDraftCell = (rowIndex, colIndex, value) => {
    setDraft((prev) => {
      if (!prev || prev.kind === 'text') return prev
      const sheets = prev.sheets.map((sheet, si) => {
        if (si !== 0) return sheet
        const nextRows = sheet.rows.map((row, ri) => {
          if (ri !== rowIndex) return row
          const nextRow = Array.isArray(row) ? row.slice() : []
          while (nextRow.length <= colIndex) nextRow.push('')
          nextRow[colIndex] = value
          return nextRow
        })
        return { ...sheet, rows: nextRows }
      })
      return { ...prev, sheets }
    })
  }

  const addDraftRow = () => {
    setDraft((prev) => {
      if (!prev || prev.kind === 'text') return prev
      const colCount = Math.max(1, ...(prev.sheets?.[0]?.rows || []).map((row) => (Array.isArray(row) ? row.length : 0)))
      const sheets = prev.sheets.map((sheet, si) => (
        si === 0 ? { ...sheet, rows: [...(sheet.rows || []), Array(colCount).fill('')] } : sheet
      ))
      return { ...prev, sheets }
    })
  }

  const removeDraftRow = (rowIndex) => {
    setDraft((prev) => {
      if (!prev || prev.kind === 'text') return prev
      const currentRows = prev.sheets?.[0]?.rows || []
      if (currentRows.length <= 1) return prev
      const sheets = prev.sheets.map((sheet, si) => (
        si === 0 ? { ...sheet, rows: currentRows.filter((_, idx) => idx !== rowIndex) } : sheet
      ))
      return { ...prev, sheets }
    })
  }

  // 未选中文件时不渲染：避免一个空的「文件」弹窗常驻页面，且关闭按钮无效
  if (!resource) return null

  let body = null
  if (error) {
    body = (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 text-center">
        <svg className="h-10 w-10 text-red-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
        <div className="text-sm font-medium text-gray-700">预览失败</div>
        <div className="text-xs text-gray-400">{error}</div>
        <div className="text-xs text-gray-400">你可以点击右上角「下载」查看原文件</div>
      </div>
    )
  } else if (loading) {
    body = (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 text-gray-400">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-t-blue-600" />
        <div className="text-sm">正在加载预览…</div>
      </div>
    )
  } else if (kind === 'note') {
    body = (
      <div className="mx-auto max-w-3xl rounded-xl bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-600">扩展建议</span>
          <span className="text-[11px] text-gray-400">非知识库内容 / 通用经验，仅供参考</span>
        </div>
        {noteText ? (
          <pre className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">{noteText}</pre>
        ) : (
          <div className="py-6 text-center text-sm text-gray-400">该笔记暂无正文</div>
        )}
      </div>
    )
  } else if (kind === 'pdf') {
    body = <iframe src={src} title={name} className="h-full w-full rounded-lg border border-gray-200 bg-white" />
  } else if (kind === 'image') {
    body = (
      <div className="flex h-full min-h-[200px] items-center justify-center">
        <img src={src} alt={name} className="max-h-full max-w-full rounded-lg object-contain shadow" />
      </div>
    )
  } else if (kind === 'docx') {
    body = (
      <div
        className="prose prose-slate mx-auto max-w-3xl rounded-xl bg-white p-6 shadow-sm"
        dangerouslySetInnerHTML={{ __html: docHtml }}
      />
    )
  } else if (kind === 'xlsx' || kind === 'csv') {
    if (editing && draft && draft.kind !== 'text') {
      body = (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs text-gray-600">
            <span>
              {draft.sheets.length > 1
                ? `正在编辑「${draft.sheets[0]?.name || 'Sheet1'}」，其余 ${draft.sheets.length - 1} 个工作表原样保留并一同导出`
                : '正在编辑表格，可直接修改单元格内容'}
            </span>
            <button
              type="button"
              onClick={addDraftRow}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
            >
              + 添加一行
            </button>
          </div>
          <div className="overflow-auto rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="min-w-full border-collapse text-sm">
              <tbody>
                {draftRows.map((row, ri) => (
                  <tr key={ri} className={ri === 0 ? 'bg-gray-50 font-semibold text-gray-700' : 'text-gray-600'}>
                    {Array.from({ length: draftColCount }).map((_, ci) => (
                      <td key={ci} className="border border-gray-200 p-0 align-middle">
                        <input
                          value={row?.[ci] ?? ''}
                          onChange={(e) => updateDraftCell(ri, ci, e.target.value)}
                          className="w-full min-w-[96px] bg-transparent px-3 py-1.5 text-sm outline-none focus:bg-blue-50"
                        />
                      </td>
                    ))}
                    <td className="border border-gray-200 px-1 text-center align-middle">
                      <button
                        type="button"
                        onClick={() => removeDraftRow(ri)}
                        disabled={draftRows.length <= 1}
                        title="删除该行"
                        className="rounded px-1.5 py-1 text-xs text-gray-400 transition hover:bg-red-50 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )
    } else {
      body = (
        <div className="overflow-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          {displayRows && displayRows.length ? (
            <table className="min-w-full border-collapse text-sm">
              <tbody>
                {(displayRows || []).map((row, ri) => (
                  <tr key={ri} className={ri === 0 ? 'bg-gray-50 font-semibold text-gray-700' : 'text-gray-600'}>
                    {(row || []).map((cell, ci) => (
                      <td key={ci} className="whitespace-nowrap border border-gray-200 px-3 py-1.5">
                        {cell == null ? '' : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-center text-sm text-gray-400">表格为空</div>
          )}
        </div>
      )
    }
  } else if (kind === 'text') {
    if (editing && draft && draft.kind === 'text') {
      body = (
        <div className="flex h-full flex-col gap-3">
          <div className="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs text-gray-600">
            正在编辑正文，修改后点击右上角「保存修改」
          </div>
          <textarea
            value={draft.text ?? ''}
            onChange={(e) => setDraft((prev) => (prev && prev.kind === 'text' ? { ...prev, text: e.target.value } : prev))}
            className="min-h-[360px] w-full flex-1 resize-none rounded-xl border border-gray-200 bg-white p-5 text-sm leading-relaxed text-gray-700 shadow-sm outline-none transition focus:border-blue-300"
          />
        </div>
      )
    } else {
      body = <pre className="h-full overflow-auto whitespace-pre-wrap rounded-xl bg-white p-5 text-sm leading-relaxed text-gray-700 shadow-sm">{displayText}</pre>
    }
  } else if (kind === 'pptx') {
    const slides = String(text || '').split('\n').map((s) => s.trim()).filter(Boolean)
    body = slides.length ? (
      <div className="h-full overflow-auto rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="mb-3 text-xs text-gray-400">按页提取的文字内容（不含图片与版式）</div>
        <ol className="space-y-2">
          {slides.map((line, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
              <span className="mt-0.5 shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-500">第 {i + 1} 页</span>
              <span className="min-w-0 break-words">{line}</span>
            </li>
          ))}
        </ol>
      </div>
    ) : (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 text-center">
        <FileIcon className="h-12 w-12 text-gray-300" />
        <div className="text-sm font-medium text-gray-700">该 PPT 没有可提取的文字</div>
        <div className="text-xs text-gray-400">可能是纯图片幻灯片，请点击右上角「下载」查看原文件</div>
      </div>
    )
  } else {
    body = (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 text-center">
        <FileIcon className="h-12 w-12 text-gray-300" />
        <div className="text-sm font-medium text-gray-700">该格式暂不支持在线预览</div>
        <div className="text-xs text-gray-400">请点击右上角「下载」查看原文件</div>
      </div>
    )
  }

  const editBar = (
    <>
      {editError && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">
          <span>{editError}</span>
          <button type="button" onClick={() => setEditError('')} className="shrink-0 rounded px-1.5 py-0.5 hover:bg-red-100">知道了</button>
        </div>
      )}
      {editNotice && !editError && (
        <div className="mb-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-600">{editNotice}</div>
      )}
      {isEditable && !editing && (hasEdits || activeEdit?.canUndo) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-500 shadow-sm">
          <span>
            {hasEdits
              ? `当前显示已编辑版本${activeEdit?.editedAt ? ` · ${formatDate(activeEdit.editedAt)}` : ''}`
              : '当前为原文件，可撤销上次操作恢复编辑版本'}
          </span>
          <div className="flex items-center gap-2">
            {activeEdit?.canUndo && (
              <button
                type="button"
                onClick={handleUndoEdit}
                disabled={undoing || resetting}
                className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {undoing ? '撤销中…' : '撤销上次保存'}
              </button>
            )}
            {hasEdits && (
              <button
                type="button"
                onClick={handleResetEdit}
                disabled={undoing || resetting}
                className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {resetting ? '恢复中…' : '恢复原文件'}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )

  return createPortal(
    <div
      data-file-preview=""
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4 sm:p-8"
      onClick={onClose}
    >
      <div
        className="flex h-[80vh] w-[80vw] min-w-[320px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-gray-800">{name}</div>
            <div className="text-xs text-gray-400">
              {isNoteKind ? '文本笔记 · 非知识库内容' : hasEdits ? '在线预览 · 已编辑版本' : '在线预览 · 关闭后回到原页面'}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!editing && isEditable && hasEdits && (
              <>
                <button
                  onClick={() => downloadFile({ fileUrl: resource?.fileUrl || src, fileName: name })}
                  className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                >
                  <DownloadIcon className="h-4 w-4" />
                  下载原文件
                </button>
                <button
                  onClick={handleDownloadEdited}
                  className="flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-600 transition hover:bg-blue-100"
                >
                  <DownloadIcon className="h-4 w-4" />
                  下载编辑后文件
                </button>
              </>
            )}
            {!editing && !(isEditable && hasEdits) && hasDownloadableFile && (
              <button
                onClick={() => downloadFile({ fileUrl: resource?.fileUrl || src, fileName: name })}
                className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
              >
                <DownloadIcon className="h-4 w-4" />
                下载
              </button>
            )}
            {!editing && isEditable && !loading && !error && (
              <button
                onClick={startEdit}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
              >
                编辑
              </button>
            )}
            {editing && (
              <>
                <button
                  onClick={handleSaveEdit}
                  disabled={saving || undoing || resetting}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? '保存中…' : '保存修改'}
                </button>
                <button
                  onClick={cancelEdit}
                  disabled={saving}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  取消
                </button>
              </>
            )}
            <button
              onClick={onClose}
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-50"
            >
              关闭
            </button>
          </div>
        </header>
        <div className="flex-1 overflow-auto bg-gray-50 p-4">{editBar}{body}</div>
      </div>
    </div>,
    document.body,
  )
}

function EntryRow({ entry, onNavigate, onDelete }) {
  const isP0 = entry.isP0 === true
  const meta = FILE_TYPE_META[entry.fileType]
  const TypeIcon = meta ? meta.Icon : null
  const [previewResource, setPreviewResource] = useState(null)
  const [downloadError, setDownloadError] = useState('')
  useEffect(() => {
    if (!downloadError) return
    const timer = setTimeout(() => setDownloadError(''), 4000)
    return () => clearTimeout(timer)
  }, [downloadError])
  const handleEntryDownload = async (e) => {
    e.stopPropagation()
    if (entry.hasEdited && entry.id) {
      try {
        await downloadEditedFile(entry)
        setDownloadError('')
      } catch (err) {
        console.error('[EntryRow] 下载编辑后文件失败:', err)
        setDownloadError(err?.message || '下载编辑后文件失败')
      }
      return
    }
    downloadFile(entry)
  }
  return (
    <>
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
            {entry.hasContent === false && (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-600">
                未解析正文
              </span>
            )}
            {entry.hasEdited && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-600">
                已编辑
              </span>
            )}
            {entry.group && <span className="truncate">{entry.group}</span>}
            {downloadError && <span className="truncate text-red-500">{downloadError}</span>}
          </div>
        </div>
        {/* 文本笔记（扩展建议）没有原文件：不给下载，但仍可打开正文预览 */}
        {entry.downloadable && entry.fileType !== 'note' && (
          <button
            onClick={handleEntryDownload}
            title={entry.hasEdited ? `下载编辑后文件 ${entry.fileName || entry.title}` : `下载 ${entry.fileName || entry.title}`}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            {entry.hasEdited ? '下载编辑后文件' : '下载'}
          </button>
        )}
        {(entry.downloadable || entry.fileType === 'note') && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              setPreviewResource({
                id: entry.id,
                fileName: entry.fileType === 'note' ? '' : entry.fileName,
                fileType: entry.fileType,
                fileUrl: entry.fileUrl,
                name: entry.title,
              })
            }}
            title={`预览 ${entry.fileName || entry.title}`}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
          >
            <EyeIcon className="h-3.5 w-3.5" />
            {entry.fileType === 'note' ? '查看' : '预览'}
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
    {previewResource && (
      <FilePreviewModal resource={previewResource} onClose={() => setPreviewResource(null)} />
    )}
    </>
  )
}

function EntryList({ entries, onNavigate, onDelete, emptyText = '暂无内容' }) {
  if (!entries.length) {
    return <PageState type="empty" title={emptyText} />
  }
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <EntryRow key={e.id} entry={e} onNavigate={onNavigate} onDelete={onDelete} />
      ))}
    </ul>
  )
}

// ============ 各视图 ============
function OverviewView({ onNavigate, formCount = 0, overviewStats = null, dynamicCategories = [], notify, onWorkspaceCreated, isInitialLoading = false }) {
  const { currentPlatform, workspaces } = usePlatform()
  const [createOpen, setCreateOpen] = useState(false)
  const [wsSaving, setWsSaving] = useState(false)
  const meta = platformMeta(currentPlatform)

  // 模板弹窗确认：平台标识/显示名/描述由 handleCreateWorkspace 按模板自动填充，初始化与接口不变
  const submitCreate = async (templateId) => {
    if (wsSaving) return false
    setWsSaving(true)
    try {
      const result = await onWorkspaceCreated?.({
        sortOrder: 99,
        isActive: true,
        templateId,
      })
      notify?.(buildTemplateResultMessage(result))
      return true
    } catch (e) {
      notify?.(`创建失败：${e.message}`)
      return false
    } finally {
      setWsSaving(false)
    }
  }
  // 顶部一排统计卡：全部来自 overviewStats 真实数据（md 文件 / 篇正文 / 个手边表单 / 个专题 / 有内容阶段 / 近30天更新）
  const stats = overviewStats
    ? [
        { value: overviewStats.resourceCount, unit: '', label: '个手边表单', to: 'forms', accent: '#2563eb' },
        { value: overviewStats.articleCount, unit: '', label: '篇正文', to: 'overview', accent: '#6b7280' },
        { value: overviewStats.topicCount, unit: '', label: '个专题', to: 'overview', accent: '#6b7280' },
        { value: overviewStats.recentResourceCount, unit: '', label: '近30天更新', to: 'recent', accent: '#6b7280' },
        { value: overviewStats.archivedNodeCount, unit: '', label: '个有内容阶段', to: 'overview', accent: '#6b7280' },
        { value: overviewStats.resourceCount + overviewStats.articleCount, unit: '', label: '个知识资产', to: 'forms', accent: '#6b7280' },
      ]
    : []
  // 当前工作空间名（hero 大标题）
  const currentWs = (workspaces || []).find((w) => w.platform === currentPlatform) || (workspaces || [])[0]
  const heroTitle = currentWs?.name || meta.title || `${currentPlatform || ''}知识库`
  // hero 说明文字：限制 60 字（超出截断 + …），前端单行不换行显示
  const heroDescRaw = currentWs?.description || meta.overview.desc || '从战略洞察到产品交付，沿着工作路径沉淀知识、方法与实践。让每一次决策，都有迹可循。'
  const heroDesc = heroDescRaw.length > 60 ? `${heroDescRaw.slice(0, 60)}…` : heroDescRaw

  const categoryCards = buildCategoryCards(overviewStats?.categoryCounts, dynamicCategories)

  // 「阶段（目录）」区：从 Zustand 目录树 store 读取，与左侧目录共享同一份数据，增删改后自动联动
  const treeNodes = useTreeStore((s) => s.treeNodes)
  const badgesMap = useTreeStore((s) => s.badgesMap)
  const idSet = new Set(treeNodes.map((n) => n.id))
  const stageNodes = treeNodes
    .filter((n) => !n.parent_id || !idSet.has(n.parent_id))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))

  // 初始化加载中：不渲染引导页也不渲染卡片（顶层蓝色遮罩已覆盖）；等待数据彻底返回后再按空/有数据渲染
  if (isInitialLoading) return null

  // 新用户「白板」：尚未创建任何工作空间时，展示新手引导；点击「开始创建空间」弹出模板选择弹窗
  if (!workspaces || workspaces.length === 0) {
    return (
      <>
        <section className="flex flex-1 flex-col overflow-hidden rounded-3xl border-2 border-white bg-gradient-to-b from-blue-50/70 via-white to-white shadow-[0_0_30px_rgba(59,130,246,0.10)]">
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            {/* 顶部插画：empty-state.png + 光影扫描微动效 */}
            <div className="relative">
              <img
                src="/assets/images/empty-state.png"
                alt="空状态插画"
                className="relative block h-auto w-[220px] object-contain will-change-transform animate-[float_3.5s_ease-in-out_infinite]"
              />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute inset-y-0 left-0 w-1/2 animate-[hero-shimmer_5s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/40 to-transparent blur-[6px]" />
              </div>
            </div>

            {/* 英文小标签 */}
            <div className="mt-8 text-[11px] font-semibold uppercase tracking-[0.35em] text-blue-500">
              A Place for Your Ideas
            </div>

            {/* 主标题 */}
            <h1 className="mt-4 text-[38px] font-extrabold leading-tight text-gray-900">
              从这里，开始积累知识
            </h1>

            {/* 副标题（两行中灰） */}
            <p className="mt-4 text-[15px] leading-relaxed text-gray-500">创建一个属于你的知识库，</p>
            <p className="text-[15px] leading-relaxed text-gray-500">让方法、资料和灵感都有清晰的归处。</p>

            {/* 核心操作按钮（深蓝加高圆角阴影） */}
            <button
              onClick={() => setCreateOpen(true)}
              className="mt-8 inline-flex h-14 items-center gap-3 rounded-2xl bg-blue-600 px-8 text-base font-semibold text-white shadow-xl shadow-blue-500/30 transition-all hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-2xl hover:shadow-blue-500/40"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="h-4 w-4">
                <path d="M12 5v14M5 12h14" />
              </svg>
              开始创建空间
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>

          </div>
        </section>

        <TemplatePickerModal
          open={createOpen}
          mode="create"
          busy={wsSaving}
          onClose={() => !wsSaving && setCreateOpen(false)}
          onApply={async (templateId) => {
            const ok = await submitCreate(templateId)
            if (ok) setCreateOpen(false)
          }}
          onOpenTemplateCenter={() => {
            if (wsSaving) return
            setCreateOpen(false)
            onNavigate?.('kb-templates')
          }}
        />
      </>
    )
  }

  return (
    <>
      {/* Hero 横幅（渐变蓝卡片 + 2px 白边 + 主色阴影 + 标签 + 大标题 + 描述 + CTA + 书本插画） */}
      <section className="mt-5 overflow-hidden rounded-3xl border-2 border-[#ffffff] bg-gradient-to-br from-blue-50 via-white to-blue-100/60 px-8 py-10 [box-shadow:0_0_28px_rgba(37,99,235,0.10)]">
        <div className="flex items-center justify-between gap-6">
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-[11px] font-bold tracking-[0.15em] text-blue-600">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
              PRODUCT KNOWLEDGE BASE
            </span>
            <h1 className="mt-5 text-[34px] font-extrabold leading-tight text-gray-900">
              {heroTitle}
            </h1>
            <p className="mt-3 max-w-xl whitespace-nowrap overflow-hidden text-ellipsis text-sm leading-relaxed text-gray-500" title={heroDescRaw}>
              {heroDesc}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                onClick={() => document.getElementById('knowledge-map-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-md shadow-blue-200 transition hover:bg-blue-700"
              >
                探索知识阶段
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
              </button>
              <button
                onClick={() => onNavigate('forms')}
                className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 transition hover:border-gray-300 hover:bg-gray-50"
              >
                查看手边表单
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {/* Hero 插画：3D 等距书本 + 悬浮文档（本地资源，边缘羽化与渐变卡片无缝融合，后方配轻量轨道弧线+淡蓝光斑） */}
          <div className="relative hidden shrink-0 md:block">
            {/* 书本后方：细线轨道弧 + 淡蓝柔光斑（还原参考图的空气感背景） */}
            <svg
              aria-hidden="true"
              viewBox="0 0 600 600"
              className="pointer-events-none absolute left-1/2 top-1/2 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 select-none lg:h-[540px] lg:w-[540px]"
            >
              <circle cx="300" cy="70" r="140" fill="#eff6ff" opacity="0.4" />
              <circle cx="95" cy="520" r="52" fill="#bfdbfe" opacity="0.2" />
              <circle cx="520" cy="205" r="68" fill="#bfdbfe" opacity="0.15" />
            </svg>
            <div className="relative -translate-x-[100px] overflow-hidden">
              <img
                src="/assets/images/hero-knowledge-books.png"
                alt="知识库插画"
                className="relative block h-auto w-[324px] lg:w-[389px] origin-bottom-right object-contain will-change-transform animate-[float_3.5s_ease-in-out_infinite] [mask-image:radial-gradient(ellipse_80%_80%_at_50%_52%,black_72%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_80%_80%_at_50%_52%,black_72%,transparent_100%)]"
              />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden [mask-image:radial-gradient(ellipse_80%_80%_at_50%_52%,black_72%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_80%_80%_at_50%_52%,black_72%,transparent_100%)]">
                <div className="absolute inset-y-0 left-0 w-1/2 animate-[hero-shimmer_5s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/35 to-transparent blur-[6px]" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 第一排统计卡片（6 列） */}
      <section className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <div
            key={s.label}
            onClick={() => s.to && onNavigate(s.to)}
            className="cursor-pointer rounded-2xl border border-gray-100 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="flex items-center gap-1.5 text-[12px] text-gray-500">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.accent }} />
              {s.label}
            </div>
            <div className="mt-2 text-[26px] font-bold tabular-nums leading-none text-gray-900">
              {s.value}
            </div>
          </div>
        ))}
      </section>

      {/* 手边表单 */}
      <section className="mt-9">
        <div className="flex items-end justify-between">
          <div>
            <h3 className="text-[22px] font-bold text-gray-900">手边表单</h3>
            <p className="mt-1 text-[13px] text-gray-400">按场景找到趁手的资源 · 9 清单 / 37 模板 / 11 框架 / 6 速查表</p>
          </div>
          <button
            onClick={() => onNavigate('forms')}
            className="group flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700"
          >
            查看全部 {formCount} 个
            <ArrowRightIcon className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
        {categoryCards.length === 0 ? (
          <div className="mt-4">
            <PageState type="empty" title="暂无上传的配套资源" description="请先在「管理中心」为当前端添加业务分类，或上传配套资源后自动归入对应分类" />
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
            {categoryCards.map((f, i) => {
              // 淡彩色底 + 浅色数字徽章（与现有 accent 色系一致的淡版）
              const softBg = ['bg-blue-50', 'bg-indigo-50', 'bg-sky-50', 'bg-emerald-50', 'bg-amber-50'][i % 5]
              const numBg = ['bg-blue-100 text-blue-700', 'bg-indigo-100 text-indigo-700', 'bg-sky-100 text-sky-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-700'][i % 5]
              return (
                <div
                  key={f.label}
                  onClick={() => onNavigate('forms', f.label)}
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl ${softBg} p-4 transition hover:-translate-y-0.5 hover:shadow-md`}
                >
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold ${numBg}`}>
                    {f.count}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-gray-900">{f.label}</div>
                    <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-gray-500">{f.desc}</div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 知识阶段（目录） */}
      <section id="knowledge-map-section" className="mt-9 scroll-mt-6 pb-6">
        <div className="flex items-end justify-between">
          <div>
            <h3 className="text-[22px] font-bold text-gray-900">知识阶段 <span className="text-gray-300">{stageNodes.length}</span></h3>
            <p className="mt-1 text-[13px] text-gray-400">从一个阶段出发，逐步深入每个工作场景</p>
          </div>
          <span className="text-[13px] text-gray-400">按产品工作路径组织</span>
        </div>
        {stageNodes.length === 0 ? (
          <div className="mt-4">
            <PageState type="empty" title="暂无目录节点" description="请先到左侧「我的知识库」创建" />
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stageNodes.map((node, idx) => {
              const badges = badgesMap[node.id] || {}
              const articleN = badges.articleCount ?? 0
              const resourceN = badges.resourceCount ?? 0
              return (
                <div
                  key={node.id}
                  onClick={() => onNavigate(`node:${node.id}`)}
                  className="group flex min-h-[168px] cursor-pointer flex-col rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-100 hover:shadow-md"
                >
                  <div className="flex items-start justify-between">
                    <span className="text-[11px] font-bold tracking-[0.12em] text-blue-400">
                      STAGE {String(idx).padStart(2, '0')}
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gray-50 text-gray-400 transition group-hover:bg-blue-50 group-hover:text-blue-500">
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
                    </span>
                  </div>
                  <h4 className="mt-4 text-[15px] font-bold text-gray-900">{node.name}</h4>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-gray-500">
                    {node.description || '暂无描述'}
                  </p>
                  <div className="mt-auto pt-4 text-[11px] tabular-nums text-gray-400">
                    {articleN} 篇正文 · {resourceN} 个表单
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}

function StageView({ no, onOverview, onNavigate, extraForms = [], notify, onTopicsChanged }) {
  const stage = stages.find((s) => s.no === no) || stages[0]
  // 从 kb_topics / kb_articles / kb_stage_resources 动态加载专题列表 & 统计数字
  const [dbTopics, setDbTopics] = useState(null) // null = 未加载，[] = 空
  const [stats, setStats] = useState({ topicCount: 0, articleCount: 0, resourceCount: 0, tagCounts: {} })
  // 只展示该阶段下用户上传的配套资源（kb_stage_resources）
  const stageForms = extraForms.filter(
    (f) => f.category === stage.title || f.stageNo === no
  )

  // 弹窗状态
  const [topicModalOpen, setTopicModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState('create') // 'create' | 'edit'
  const [editingTopicId, setEditingTopicId] = useState(null)
  const [newTopicTitle, setNewTopicTitle] = useState('')
  const [newTopicDesc, setNewTopicDesc] = useState('')
  const [newTopicCount, setNewTopicCount] = useState('1')
  const [newTopicStatus, setNewTopicStatus] = useState('待补充')
  const [topicSubmitting, setTopicSubmitting] = useState(false)
  const newTopicTitleRef = useRef(null)
  const [topicToDelete, setTopicToDelete] = useState(null)
  const [loadError, setLoadError] = useState(null)

  // 加载该阶段的专题列表
  const reloadTopics = async () => {
    setLoadError(null)
    try {
      const rows = await fetchTopicsByStage(no)
      setDbTopics(rows)
    } catch (err) {
      console.warn('[StageView reload topics]', err)
      setLoadError(err.message || '加载专题失败')
      setDbTopics([])
    }
  }

  // 加载统计数据（专题数 / 文章数 / 附件数 / tags 分布）
  const reloadStats = async () => {
    try {
      const s = await fetchStageStats(no)
      setStats(s)
    } catch (err) {
      console.warn('[StageView reload stats]', err)
    }
  }

  useEffect(() => {
    reloadTopics()
    reloadStats()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [no])

  // 弹窗打开时初始化字段
  useEffect(() => {
    if (topicModalOpen) {
      if (modalMode === 'create') {
        setNewTopicTitle('')
        setNewTopicDesc('')
        setNewTopicCount('1')
        setNewTopicStatus('待补充')
      } else if (editingTopicId && dbTopics) {
        const t = dbTopics.find((x) => x.id === editingTopicId)
        if (t) {
          setNewTopicTitle(t.title || '')
          setNewTopicDesc(t.description || '')
          setNewTopicCount(String(t.article_count ?? 0))
          setNewTopicStatus(t.status || '待补充')
        }
      }
      setTimeout(() => newTopicTitleRef.current?.focus(), 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicModalOpen, modalMode, editingTopicId])

  // 提交新增/编辑
  const handleTopicSubmit = async () => {
    const title = newTopicTitle.trim()
    if (!title) { notify?.('请输入专题名称'); return }
    if (topicSubmitting) return
    setTopicSubmitting(true)
    try {
      const count = Math.max(0, parseInt(newTopicCount, 10) || 0)
      if (modalMode === 'create') {
        await insertTopic({
          stageId: no,
          title,
          description: newTopicDesc.trim(),
          articleCount: count,
          status: newTopicStatus,
          sortOrder: 999,
        })
        notify?.(`已新增专题「${title}」`)
      } else if (editingTopicId) {
        await updateTopic(editingTopicId, {
          title,
          description: newTopicDesc.trim(),
          articleCount: count,
          status: newTopicStatus,
        })
        notify?.(`已保存「${title}」`)
      }
      setTopicModalOpen(false)
      setEditingTopicId(null)
      reloadTopics() // 操作成功后立刻刷新列表
      reloadStats() // 专题数变化后刷新阶段统计卡
      onTopicsChanged?.() // 刷新首页总览统计
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    } finally {
      setTopicSubmitting(false)
    }
  }

  // 删除专题（软删除）
  const handleTopicDelete = async () => {
    if (!topicToDelete) return
    try {
      await softDeleteTopic(topicToDelete.id)
      notify?.(`已删除「${topicToDelete.title}」`)
      reloadTopics() // 立刻刷新列表
      reloadStats() // 专题数变化后刷新阶段统计卡
      onTopicsChanged?.() // 刷新首页总览统计
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    } finally {
      setTopicToDelete(null)
    }
  }

  // 优先用数据库专题，否则降级为 data.js 写死的 subtopics
  const displayTopics = dbTopics && dbTopics.length > 0
    ? dbTopics.map((t, i) => ({ no: String(i + 1).padStart(2, '0'), id: t.id, title: t.title, desc: `${t.article_count || 0} 篇正文 · ${t.status || '已完成评审'}`, dbRow: t }))
    : (stage.subtopics || []).map((s, i) => ({ no: s.no, id: null, title: s.title, desc: s.desc, dbRow: null }))

  return (
    <div key={no} className="mt-2 pb-4">
      {/* 面包屑导航 */}
      <nav className="sticky top-0 z-30 -mx-[30px] flex flex-wrap items-center gap-1.5 bg-[#f5f6f8]/95 px-[30px] py-2 text-sm text-gray-400 backdrop-blur">
        <button
          onClick={onOverview}
          className="font-medium text-blue-600 transition hover:text-blue-700"
        >
          知识库
        </button>
        <span className="text-[#ABB2BD]">/</span>
        <span className="font-semibold text-gray-900">
          {stage.no} {stage.title}
        </span>
      </nav>

      {/* 阶段 Hero 横幅（深蓝渐变背景） */}
      <section className="relative mt-5 overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 px-6 py-7 shadow-lg">
        <div className="flex items-center gap-5">
          {/* 左侧蓝底白字编号方块 */}
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/20 text-lg font-bold tabular-nums text-white backdrop-blur-sm ring-1 ring-white/30">
            {stage.no}
          </span>
          {/* 中间标题区 */}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-200">
              阶段知识库
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white">{stage.title}</h2>
            <p className="mt-1 text-sm text-blue-100/80">{stage.desc}</p>
          </div>
          {/* 右侧浅蓝数字块 */}
          <div className="shrink-0 rounded-xl bg-white/15 px-5 py-3 text-center backdrop-blur-sm ring-1 ring-white/20">
            <div className="text-3xl font-bold tabular-nums text-white">{stats.articleCount}</div>
            <div className="mt-0.5 text-[11px] text-blue-200">篇正文</div>
          </div>
        </div>
      </section>

      {/* 统计四卡 */}
      <section className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { value: stats.topicCount, label: '知识专题' },
          { value: stats.articleCount, label: '篇核心正文' },
          { value: stats.resourceCount, label: '个配套表单' },
          {
            // 内容分级：按 P0→P1→P2→P3 固定顺序渲染，只显示有数据的级别
            value: (() => {
              const levels = ['P0', 'P1', 'P2', 'P3']
              const parts = levels
                .map((lv) => (stats.tagCounts[lv] ? `${lv}×${stats.tagCounts[lv]}` : null))
                .filter(Boolean)
              return parts.length ? parts.join(' · ') : '暂无'
            })(),
            label: '内容分级',
          },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm">
            <div className="text-xl font-bold tabular-nums text-gray-900">{s.value}</div>
            <div className="mt-1 text-xs text-gray-400">{s.label}</div>
          </div>
        ))}
      </section>

      {/* 专题目录 */}
      <section className="mt-6">
        <div className="flex items-end justify-between">
          <div>
            <h3 className="text-base font-semibold text-gray-900">专题目录</h3>
            <p className="mt-1 text-xs text-gray-400">选择一个专题，查看对应知识内容</p>
          </div>
          <button
            onClick={() => { setModalMode('create'); setEditingTopicId(null); setTopicModalOpen(true) }}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-100 hover:text-blue-700"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            新增专题
          </button>
        </div>

        {/* 空状态：dbTopics 已加载但为 0 */}
        {loadError ? (
          <div className="mt-4">
            <PageState
              type="error"
              description={loadError}
              onRetry={() => {
                reloadTopics()
                reloadStats()
              }}
            />
          </div>
        ) : dbTopics && dbTopics.length === 0 ? (
          <div className="mt-4">
            <PageState type="empty" title="暂无专题" description="点击右上角「新增专题」创建第一个" />
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {displayTopics.map((sub) => (
              <div
                key={sub.id || sub.no}
                onClick={() => onNavigate(`topic:${no}:${sub.no}`)}
                className="group flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-5 py-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold tabular-nums text-blue-600">
                  {sub.no}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-gray-800">{sub.title}</div>
                  <div className="mt-0.5 text-xs text-gray-400">{sub.desc}</div>
                </div>

                {/* 编辑 / 删除 操作按钮（hover 显示，仅对 DB 真实专题可用） */}
                {sub.dbRow && (
                  <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingTopicId(sub.dbRow.id)
                        setModalMode('edit')
                        setTopicModalOpen(true)
                      }}
                      title="编辑专题"
                      className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 transition hover:bg-blue-50 hover:text-blue-600"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                        <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setTopicToDelete(sub.dbRow)
                      }}
                      title="删除专题"
                      className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 transition hover:bg-red-50 hover:text-red-500"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                        <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                )}

                <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 新增/编辑专题 Modal */}
      {topicModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTopicModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">
              {modalMode === 'edit' ? '编辑专题' : '新增专题'}
            </h3>
            <p className="mt-1 text-xs text-gray-400">
              {modalMode === 'edit' ? '修改专题的名称、描述与状态' : `在阶段「${stage.title}」下创建一个新专题`}
            </p>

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

            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">专题描述</label>
              <textarea
                rows={3}
                value={newTopicDesc}
                onChange={(e) => setNewTopicDesc(e.target.value)}
                placeholder="简要说明该专题下沉淀哪些内容、适用场景"
                className="mt-1.5 w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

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

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => { setTopicModalOpen(false); setEditingTopicId(null) }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleTopicSubmit}
                disabled={!newTopicTitle.trim() || topicSubmitting}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {topicSubmitting ? '保存中…' : modalMode === 'edit' ? '保存修改' : '确认新增'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 删除专题二次确认 */}
      {topicToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTopicToDelete(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">删除专题</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              确定要删除专题「<span className="font-medium text-gray-900">{topicToDelete.title}</span>」吗？
              该操作会把专题标记为已删除。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setTopicToDelete(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleTopicDelete}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-600"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 配套资源：就地展示表单 */}
      <section className="mt-6 rounded-xl border border-blue-100 bg-blue-50/60 p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-blue-500">配套资源</div>
            <div className="mt-0.5 text-sm font-semibold text-gray-800">
              {stageForms.length} 个可直接使用的模板与清单
            </div>
          </div>
        </div>

        {/* 表单列表 */}
        <div className="mt-3 space-y-2">
          {stageForms.length === 0 ? (
            <PageState type="empty" compact title="本阶段暂无可下载的模板" description="请到左侧「我的知识库」对应节点上传" />
          ) : (
            stageForms.map((f) => (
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
  // 正文统一以 HTML 入库：已存 HTML 还原为带换行的可编辑文本，避免把标签直接显示在 textarea 里
  const [content, setContent] = useState(article ? htmlToEditableText(article.content || '') : '')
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
              accept={`${UPLOAD_ACCEPT},.zip`}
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
                      <button
                        type="button"
                        onClick={() => openFileInNewTab({ fileUrl: att.file_url, objectPath: att.object_path })}
                        className="text-blue-600 hover:underline"
                      >
                        预览
                      </button>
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
  refreshSignal,
  onBack,
  onNavigate,
  notify,
  onDataChanged,
}) {
  const info = getStageTopic(stageNo, topicNo)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingArticle, setEditingArticle] = useState(null)
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(false)
  // 该专题的 DB 元信息（title / description / status 等），用于在 Hero 显示真实描述
  const [topicMeta, setTopicMeta] = useState(null)
  // 同阶段目录下的全部专题：用于「移动到其他专题」选择目标
  const [stageTopics, setStageTopics] = useState([])
  // 正在移动的文章（null 表示未打开移动弹窗）
  const [movingArticle, setMovingArticle] = useState(null)
  const [moving, setMoving] = useState(false)
  // 移动/复制到其他空间/专题
  const { workspaces: allWorkspaces, currentWorkspace, currentPlatform } = usePlatform()
  const [moveTargetWsId, setMoveTargetWsId] = useState('')
  const [moveOptions, setMoveOptions] = useState({ nodes: [], topics: [] })
  const [moveOptionsLoading, setMoveOptionsLoading] = useState(false)
  const [moveTargetTopicId, setMoveTargetTopicId] = useState('')
  const [moveMode, setMoveMode] = useState('move') // move | copy
  const [loadError, setLoadError] = useState(null)
  // 当前节点沿 parent_id 上溯的真实父链（根 → 当前），用于面包屑
  const [nodePath, setNodePath] = useState([])

  // 判断是否是 nodeId 模式（stageNo 不是数字阶段号时，说明是自定义节点）
  const isNodeMode = !/^\d{2}$/.test(stageNo)

  // 从 Supabase kb_articles 表拉取本专题正文
  // 优先用 kb_topics.uuid 查；找不到 uuid 时降级用旧的 `${stageNo}-${topicNo}` 字符串 key 兜底
  const reload = async () => {
    setLoading(true)
    setLoadError(null)
    try {
      let uuidKey = null
      if (isNodeMode) {
        // node 模式：stageNo 就是 nodeId，topicNo 就是 topic uuid
        uuidKey = topicNo
        // 同时拉专题元信息（从 kb_topics 按 stageId=nodeId 查列表，再 find by id）
        try {
          const topicRows = await fetchTopicsByStage(stageNo)
          setStageTopics(topicRows || [])
          const matched = topicRows.find((r) => r.id === topicNo)
          if (matched) setTopicMeta(matched)
        } catch (_) { /* 忽略 */ }
        // 父链：沿 parent_id 上溯，父节点缺失时自然截止（不展示占位）
        try {
          const nodes = await fetchTreeNodes()
          setNodePath(buildNodePath(nodes, stageNo))
        } catch (_) { /* 忽略 */ }
      } else {
        // 系统阶段模式：先从 kb_topics 找到当前专题的真实 uuid
        const topicRows = await fetchTopicsByStage(stageNo)
        setStageTopics(topicRows || [])
        const matchedTopic = topicRows.find((r) => {
          if (info?.topic?.no && r.no === info.topic.no) return true
          if (info?.topic?.title && r.title === info.topic.title) return true
          return false
        })
        uuidKey = matchedTopic?.id || null
        setTopicMeta(matchedTopic || null)
      }
      // 优先用 uuid 查；找不到则降级用旧字符串 key
      const topicIdKey = uuidKey || `${stageNo}-${topicNo}`
      const rows = await fetchArticlesByTopicId(topicIdKey)
      setArticles(rows)
    } catch (err) {
      console.warn('[TopicView reload]', err)
      setLoadError(err.message || '加载文章失败')
      setArticles([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageNo, topicNo, refreshSignal])

  // 按目标工作空间加载目录与专题（用于跨空间移动/复制）
  useEffect(() => {
    if (!movingArticle || !moveTargetWsId) return
    let cancelled = false
    ;(async () => {
      setMoveOptionsLoading(true)
      setMoveTargetTopicId('')
      try {
        const ws = (allWorkspaces || []).find((w) => w.id === moveTargetWsId)
        if (!ws) {
          setMoveOptions({ nodes: [], topics: [] })
          return
        }
        const nodes = await fetchTreeNodes(ws.platform, ws.id)
        const lists = await Promise.all((nodes || []).map(async (n) => {
          const rows = await fetchTopicsByStage(n.id, ws.platform)
          return (rows || []).map((t) => ({ ...t, nodeId: n.id, nodeName: n.name || n.title || '未命名目录' }))
        }))
        if (cancelled) return
        let topics = lists.flat()
        if (moveMode === 'move' && ws.id === (currentWorkspace?.id || null)) {
          topics = topics.filter((t) => t.id !== topicNo)
        }
        setMoveOptions({ nodes: nodes || [], topics })
      } catch (_) {
        if (!cancelled) setMoveOptions({ nodes: [], topics: [] })
      } finally {
        if (!cancelled) setMoveOptionsLoading(false)
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movingArticle?.rawId, moveTargetWsId])

  // node 模式（自定义节点）下，info 为 null（data.js 没有这些专题），用 topicMeta 兜底
  if (!info) {
    if (isNodeMode && topicMeta) {
      // 用 topicMeta 构造一个假的 stage/topic 对象继续渲染
      // 下面的代码会用 stage.title / topic.title / stage.no 等字段
      // 我们在下面临时构造
    } else {
      return (
        <div className="mt-2">
          <PageState type="empty" title="专题不存在或已被移除" />
        </div>
      )
    }
  }
  // node 模式下用 topicMeta 兜底构造 stage/topic（不再使用 '--' / '自定义节点' 占位名）
  const stage = info?.stage || { no: '', title: '' }
  const topic = info?.topic || { no: topicNo, title: topicMeta?.title || '专题' }
  // 当前节点真实名称（父链最后一级）；拿不到时回退为通用文案，不展示占位符
  const currentNode = nodePath.length ? nodePath[nodePath.length - 1] : null
  const stageLabel = isNodeMode ? (currentNode ? nodeDisplayName(currentNode) : '节点') : stage.title
  // 编号仅系统阶段有意义；自定义节点不展示编号，避免出现 '--'
  const stageNoLabel = isNodeMode ? '' : stage.no
  const mockArticles = getTopicArticles(stageNo, topicNo)
  // 合并：Supabase 真实正文排前面，mock 排后面
  const customArticles = articles.map((a) => ({
    ...a,
    // kb_articles 没有 subtitle 字段，编辑时用 summary 回填，避免保存时把摘要清空
    subtitle: a.subtitle || a.summary || '',
    category: '正文',
    group: `${stageLabel} / ${topic.title}`,
    view: `article:${stageNo}:${topicNo}:custom:${a.id}`,
    updated: a.updated_at ? new Date(a.updated_at).toLocaleDateString('zh-CN') : '今天',
    isCustom: true,
    rawId: a.id,
    // P0 唯一判定字段：kb_articles.tags（与详情开关、P0 自查自动汇入同源）
    isP0: a.tags === 'P0',
  }))
  const allArticles = [...customArticles, ...mockArticles]

  // 跳转到空白编辑器页面（新建文章）
  const openAdd = () => {
    onNavigate(`article:${stageNo}:${topicNo}:new`)
  }
  const openEdit = (article) => {
    setEditingArticle(article)
    setEditorOpen(true)
  }
  const handleSave = async (data) => {
    try {
      // 专题页列表读的是 kb_articles，写入也必须落到 kb_articles（旧 articles 表没有 user_id）
      const firstAtt = (data.attachments || [])[0]
      // 弹窗输入为纯文本 / Markdown：保存时统一转成 HTML，与详情页渲染口径一致
      const contentHtml = articleContentToHtml(data.content || '')
      const kbPayload = {
        title: data.title,
        summary: data.subtitle || '',
        content: contentHtml,
        wordCount: htmlToPlainText(contentHtml).length,
      }
      if (firstAtt) {
        kbPayload.attachmentPath = firstAtt.object_path || null
        kbPayload.attachmentUrl = firstAtt.file_url || null
        kbPayload.attachmentName = firstAtt.file_name || null
      }
      if (editingArticle) {
        await updateKbArticle(editingArticle.rawId, kbPayload)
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
        const topicId = topicMeta?.id || (isNodeMode ? topicNo : '')
        if (!topicId) throw new Error('当前专题尚未同步到数据库，请先在知识库中创建该专题')
        const created = await insertKbArticle({ ...kbPayload, topicId })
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
      // 新增/编辑可能改变 P0 归属：刷新 P0 自查与侧边栏角标
      onDataChanged?.()
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    }
  }
  const handleDelete = async (article) => {
    try {
      // 专题页列表读的是 kb_articles，删除也必须走 kb_articles（旧 articles 表没有 user_id，会报错）
      const detail = await fetchKbArticleById(article.rawId).catch(() => null)
      await deleteKbArticle(article.rawId)
      if (detail?.attachment_path) {
        try { await removeFile(detail.attachment_path) } catch (fileErr) {
          console.warn('[专题] 正文已删除，但附件清理失败:', fileErr)
        }
      }
      notify?.(`已删除正文：${article.title}`)
      // 删除后重算该专题「篇正文」计数（仅 node 模式下 topicNo 才是真实 uuid）
      if (isNodeMode) await syncTopicArticleCount(topicNo)
      reload()
      onDataChanged?.()
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    }
  }

  // 打开移动/复制弹窗：默认目标为当前空间，并加载可用专题
  const openMoveDialog = (article) => {
    setMovingArticle(article)
    setMoveMode('move')
    setMoveTargetWsId(currentWorkspace?.id || '')
    setMoveTargetTopicId('')
  }


  const handleMoveOrCopyArticle = async () => {
    if (!movingArticle?.rawId || !moveTargetTopicId || moving) return
    const targetWs = (allWorkspaces || []).find((w) => w.id === moveTargetWsId)
    const targetTopic = moveOptions.topics.find((t) => t.id === moveTargetTopicId)
    setMoving(true)
    try {
      if (moveMode === 'copy') {
        await copyKbContent({
          type: 'article',
          id: movingArticle.rawId,
          targetWorkspaceId: moveTargetWsId,
          targetTopicId: moveTargetTopicId,
        })
        notify?.(`已复制到「${targetWs?.name || '目标空间'} / ${targetTopic?.title || '目标专题'}」`)
      } else {
        await moveKbArticle({
          articleId: movingArticle.rawId,
          targetWorkspaceId: moveTargetWsId,
          targetTopicId: moveTargetTopicId,
        })
        notify?.(`已移动到「${targetWs?.name || '目标空间'} / ${targetTopic?.title || '目标专题'}」`)
      }
      // 刷新源/目标空间的目录树与角标缓存
      if (currentPlatform) useTreeStore.getState().invalidateTreeCache(currentPlatform)
      if (targetWs?.platform) useTreeStore.getState().invalidateTreeCache(targetWs.platform)
      setMovingArticle(null)
      reload()
      onDataChanged?.()
    } catch (err) {
      notify?.(`${moveMode === 'copy' ? '复制' : '移动'}失败：${err.message}`)
    } finally {
      setMoving(false)
    }
  }

  return (
    <div key={`${stageNo}-${topicNo}`} className="mt-2 pb-4">
      {/* 面包屑：知识库 / 真实父链 / 专题 */}
      <nav className="sticky top-0 z-30 -mx-[30px] flex flex-wrap items-center gap-1.5 bg-[#f5f6f8]/95 px-[30px] py-2 text-sm text-gray-400 backdrop-blur">
        <button
          onClick={() => (onNavigate ? onNavigate('overview') : onBack?.())}
          className="font-medium text-blue-600 transition hover:text-blue-700"
        >
          知识库
        </button>
        {nodePath.length > 0 ? (
          nodePath.map((n) => (
            <Fragment key={n.id}>
              <span className="text-[#ABB2BD]">/</span>
              {/* 专题页的父级节点都可点，末级是当前专题 */}
              <button
                onClick={() => onNavigate?.(`node:${n.id}`)}
                className="text-gray-500 transition hover:text-blue-600"
              >
                {nodeDisplayName(n)}
              </button>
            </Fragment>
          ))
        ) : (
          !isNodeMode && (
            <>
              <span className="text-[#ABB2BD]">/</span>
              <button
                onClick={onBack}
                className="text-gray-500 transition hover:text-blue-600"
              >
                {stage.no} {stage.title}
              </button>
            </>
          )
        )}
        <span className="text-[#ABB2BD]">/</span>
        <span className="font-semibold text-gray-900">{topic.title}</span>
      </nav>

      {/* 专题 Hero 横幅（浅蓝色背景） */}
      <section className="mt-5 overflow-hidden rounded-2xl bg-blue-50 px-6 py-6 ring-1 ring-blue-100">
        <div className="flex items-center gap-4">
          {stageNoLabel && (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-base font-bold tabular-nums text-white shadow-md">
              {stageNoLabel}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
              {stageLabel} · 专题
            </div>
            <h2 className="mt-1 text-xl font-bold text-gray-900">{topic.title}</h2>
            {/* 优先显示 DB 真实描述，fallback 写死文案 */}
            <p className="mt-1 text-xs text-gray-600">
              {topicMeta?.description || topicMeta?.desc || topic.desc || `${topic.title}下的知识内容`}
            </p>
            <p className="mt-1 text-[11px] text-gray-400">
              归属于「{stageLabel}」，共收录 {allArticles.length} 篇正文
            </p>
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
          <h3 className="text-base font-semibold text-gray-900">全部文章（{allArticles.length}）</h3>
          <button
            onClick={openAdd}
            className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            新增文章
          </button>
        </div>
        <div className="mt-3 space-y-2">
          {loading ? (
            <PageState type="loading" />
          ) : loadError ? (
            <PageState type="error" description={loadError} onRetry={reload} />
          ) : allArticles.length === 0 ? (
            <PageState type="empty" title="暂无文章" description="点击右上角「+ 新增文章」创建第一篇" />
          ) : (
            allArticles.map((a, idx) => (
              <div
                key={a.id}
                onClick={() => onNavigate(a.view)}
                className="group flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-blue-200 hover:shadow-md"
              >
                {/* 左侧浅蓝色"文"字图标 */}
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-sm font-bold text-blue-600">
                  文
                </span>
                {/* 中间标题 + 元信息 */}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-gray-900">{a.title}</div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-gray-400">
                    <span>{a.updated}</span>
                    <span className="h-0.5 w-0.5 rounded-full bg-gray-300"></span>
                    <span className="tabular-nums">{a.wordCount || '1.8k'}字</span>
                    {a.isCustom && <span className="rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-medium text-green-600">我的</span>}
                  </div>
                </div>
                {/* 右侧 P0 标签 */}
                {a.isP0 === true && (
                  <span className="shrink-0 rounded bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600 ring-1 ring-red-200">
                    P0
                  </span>
                )}
                {/* 右箭头 */}
                <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
                {/* 自定义文章的编辑/删除按钮 */}
                {a.isCustom && (
                  <div className="flex shrink-0 gap-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        openEdit(a)
                      }}
                      className="rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                    >
                      编辑
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        openMoveDialog(a)
                      }}
                      title="移动或复制到其他专题/空间"
                      className="rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                    >
                      移动
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDelete(a)
                      }}
                      className="rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      删除
                    </button>
                  </div>
                )}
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
        返回「{stageLabel}」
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

      {/* 移动 / 复制到其他专题或工作空间（二次确认：显示源空间与目标空间） */}
      {movingArticle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => { if (!moving) setMovingArticle(null) }}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-base font-semibold text-gray-900">{moveMode === 'copy' ? '复制到我的空间' : '移动文章'}</div>
            <p className="mt-1 text-xs text-gray-400">
              「{movingArticle.title}」{moveMode === 'copy' ? '将在目标专题生成一份副本，正文与附件一并复制' : '将改为归属于所选专题，正文与附件不复制；AI 检索内容不受影响'}
            </p>

            <div className="mt-3 flex gap-2">
              {[
                { key: 'move', label: '移动到' },
                { key: 'copy', label: '复制到我的空间' },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMoveMode(m.key)}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                    moveMode === m.key
                      ? 'border-blue-300 bg-blue-50 text-blue-600'
                      : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="mt-3">
              <label className="text-xs font-medium text-gray-600">目标工作空间</label>
              <select
                value={moveTargetWsId}
                onChange={(e) => setMoveTargetWsId(e.target.value)}
                disabled={moving}
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none focus:border-blue-400"
              >
                {(allWorkspaces || []).map((w) => (
                  <option key={w.id} value={w.id}>{w.name || `${w.platform}知识库`}</option>
                ))}
              </select>
            </div>

            <div className="mt-3">
              <label className="text-xs font-medium text-gray-600">目标专题</label>
              <div className="scrollbar-thin mt-1 max-h-56 space-y-1.5 overflow-y-auto overscroll-contain">
                {moveOptionsLoading ? (
                  <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-4 text-center text-xs text-gray-400">加载目标专题中…</div>
                ) : moveOptions.topics.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-4 text-center text-xs text-gray-400">
                    目标空间下暂无可选专题
                  </div>
                ) : (
                  moveOptions.topics.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setMoveTargetTopicId(t.id)}
                      disabled={moving}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        moveTargetTopicId === t.id
                          ? 'border-blue-300 bg-blue-50 text-blue-700'
                          : 'border-gray-200 text-gray-700 hover:border-blue-300 hover:bg-blue-50/60'
                      }`}
                    >
                      <span className="min-w-0 truncate">
                        <span className="text-[11px] text-gray-400">{t.nodeName} / </span>
                        {t.title || '未命名专题'}
                      </span>
                      <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 text-gray-300" />
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-500">
              <div>源空间：{currentWorkspace?.name || currentPlatform || '当前空间'}</div>
              <div className="mt-0.5">
                目标空间：{(allWorkspaces || []).find((w) => w.id === moveTargetWsId)?.name || '未选择'}
                {moveTargetTopicId && ` / ${moveOptions.topics.find((t) => t.id === moveTargetTopicId)?.title || '目标专题'}`}
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMovingArticle(null)}
                disabled={moving}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleMoveOrCopyArticle}
                disabled={moving || !moveTargetTopicId || moveOptionsLoading}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {moving ? '处理中…' : moveMode === 'copy' ? '确认复制' : '确认移动'}
              </button>
            </div>
          </div>
        </div>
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

// ===== 文章「AI 一键整理」撤销快照：每篇文章只保留最近一次旧版本 =====
const organizeUndoKey = (articleId) => `kb_article_organize_undo_${articleId || 'unknown'}`
function readOrganizeUndo(articleId) {
  try {
    const raw = localStorage.getItem(organizeUndoKey(articleId))
    if (!raw) return null
    const snap = JSON.parse(raw)
    if (!snap || snap.articleId !== articleId || !snap.ts || !snap.oldArticle) return null
    return snap
  } catch {
    return null
  }
}
function writeOrganizeUndo(articleId, snap) {
  try { localStorage.setItem(organizeUndoKey(articleId), JSON.stringify(snap)) } catch {}
}
function clearOrganizeUndo(articleId) {
  try { localStorage.removeItem(organizeUndoKey(articleId)) } catch {}
}

function escapeHtmlLite(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// 合并重复文章：保留本篇正文，把对端正文按 HTML 段落追加（对端若已是 HTML 则原样追加）
function mergeArticleHtml(curContent, extraContent) {
  // 两端都统一成 HTML 再拼接，避免 HTML 文章里塞入压平的纯文本段落
  const cur = articleContentToHtml(curContent).trim()
  const extra = articleContentToHtml(extraContent).trim()
  if (!extra) return cur
  const joined = cur ? `${cur}\n${extra}` : extra
  return joined.slice(0, 50000)
}

// 纯规则整理（「AI 一键整理」）：只清洗当前正文中的多轮问答格式，不调用 LLM、不改写原意
// 识别【第 N 轮 · 追问】/【用户提问】/【知识库回答】/【扩展建议/非知识库内容】等过程标记，
// 输出「**问题：xxx** + 答案正文」结构，去掉过程标记与旧版「问题概览/第N轮/扩展建议」标题
function organizeArticleByRules(rawText) {
  const raw = String(rawText || '').trim()
  if (!raw) return null
  const sourceHtml = articleContentToHtml(raw).trim()
  if (!sourceHtml) return null

  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const cleanEmptyInline = (html) => String(html || '')
    .replace(/<(strong|em|code|u|s)>\s*<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim()
  // 行内白名单：保留加粗/斜体/行内代码/换行，去掉样式、链接、类名等
  const serializeInline = (node) => {
    if (!node) return ''
    if (node.nodeType === 3) return esc(node.nodeValue || '')
    if (node.nodeType !== 1) return ''
    const tag = String(node.tagName || '').toUpperCase()
    if (tag === 'BR') return '<br />'
    const inner = Array.from(node.childNodes || []).map(serializeInline).join('')
    if (tag === 'STRONG' || tag === 'B') return `<strong>${inner}</strong>`
    if (tag === 'EM' || tag === 'I') return `<em>${inner}</em>`
    if (tag === 'CODE') return `<code>${inner}</code>`
    if (tag === 'U') return `<u>${inner}</u>`
    if (tag === 'S' || tag === 'DEL') return `<s>${inner}</s>`
    return inner
  }

  const doc = new DOMParser().parseFromString(`<div id="__org_root">${sourceHtml}</div>`, 'text/html')
  const root = doc.getElementById('__org_root')
  if (!root) return null

  // 1) 按文档顺序抽取块（标题 / 段落 / 列表项），保留行内格式
  const blocks = []
  const pushBlock = (tag, node, listType) => {
    const text = String(node.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
    const html = cleanEmptyInline(serializeInline(node))
    if (!text && !html) return
    blocks.push({ tag, listType: listType || '', text, html })
  }
  const walkChildren = (node) => Array.from(node.childNodes || []).forEach(walkNode)
  const pushLi = (li, listType) => {
    const holder = doc.createElement('div')
    const nested = []
    Array.from(li.childNodes || []).forEach((c) => {
      if (c.nodeType === 1 && /^(UL|OL)$/i.test(c.tagName)) nested.push(c)
      else holder.appendChild(c.cloneNode(true))
    })
    pushBlock('li', holder, listType)
    nested.forEach((n) => walkList(n))
  }
  const walkList = (listEl) => {
    const listType = String(listEl.tagName || '').toUpperCase() === 'OL' ? 'ol' : 'ul'
    Array.from(listEl.children || []).forEach((child) => {
      if (String(child.tagName || '').toUpperCase() === 'LI') pushLi(child, listType)
      else walkNode(child)
    })
  }
  const walkNode = (node) => {
    if (node.nodeType === 3) {
      const t = String(node.nodeValue || '').replace(/\u00a0/g, ' ').trim()
      if (t) blocks.push({ tag: 'p', listType: '', text: t.replace(/\s+/g, ' '), html: esc(t) })
      return
    }
    if (node.nodeType !== 1) return
    const tag = String(node.tagName || '').toUpperCase()
    if (/^H[1-6]$/.test(tag)) { pushBlock('heading', node, ''); return }
    if (tag === 'UL' || tag === 'OL') { walkList(node); return }
    if (tag === 'LI') { pushLi(node, 'ul'); return }
    if (tag === 'HR' || tag === 'STYLE' || tag === 'SCRIPT') return
    const hasBlockChild = Array.from(node.children || []).some((c) => {
      const ct = String(c.tagName || '').toUpperCase()
      return /^H[1-6]$/.test(ct) || ['UL', 'OL', 'P', 'DIV', 'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'TABLE'].includes(ct)
    })
    if (tag === 'BLOCKQUOTE' || hasBlockChild) { walkChildren(node); return }
    pushBlock('p', node, '')
  }
  walkChildren(root)
  if (!blocks.length) return null

  // 2) 过程标记识别与清洗
  const ROUND_LABEL_RE = /^【?\s*第\s*(?:\d+|[一二三四五六七八九十百]+)\s*轮(?:\s*[·•・:：\-—]?\s*(?:追问|问答|继续|续|补充|扩展))?\s*】?$/
  const QUESTION_LABEL_RE = /^【?\s*用户提问\s*】?\s*[:：]?$/
  const KB_LABEL_RE = /^【?\s*知识库回答\s*】?\s*[:：]?$/
  const EXPANSION_LABEL_RE = /^(?:【\s*)?扩展建议(?:\s*[（(]\s*非知识库内容\s*[)）])?(?:\s*\/\s*非知识库内容)?\s*(?:】)?\s*[:：]?$/
  const OVERVIEW_LABEL_RE = /^(?:【\s*)?问题概[览念](?:】)?\s*[:：]?$/
  const stripMarkers = (s) => String(s || '')
    .replace(/【\s*第\s*(?:\d+|[一二三四五六七八九十百]+)\s*轮[^】]*】/g, ' ')
    .replace(/【\s*用户提问\s*】/g, ' ')
    .replace(/【\s*知识库回答\s*】/g, ' ')
    .replace(/【\s*扩展建议[^】]*】/g, ' ')
    .replace(/【\s*问题概[览念]\s*】/g, ' ')
    .replace(/^\s*(?:用户提问|知识库回答)\s*[:：]?\s*/, '')
    .replace(/^\s*扩展建议\s*(?:[（(]\s*非知识库内容\s*[)）])?\s*\/?\s*(?:非知识库内容)?\s*[:：]?\s*/, '')

  // 3) 按轮次归组：每轮 = 当前轮问题 + 答案正文（知识库回答 + 扩展建议，保留分段/列表）
  const rounds = []
  let current = null
  let section = '' // '' | 'question' | 'answer'
  let skipOverviewList = false
  const isEmptyRound = (r) => !r || (!r.question.length && !r.answer.length)
  const startRound = () => {
    current = { question: [], answer: [] }
    rounds.push(current)
    section = ''
  }
  const ensureRound = () => {
    if (!current) startRound()
    return current
  }
  const beginQuestion = () => {
    if (current && !isEmptyRound(current)) startRound()
    ensureRound()
    section = 'question'
  }
  const pushToRound = (block, rawText, rawHtml) => {
    const text = stripMarkers(rawText).replace(/\s+/g, ' ').trim()
    const html = cleanEmptyInline(stripMarkers(rawHtml))
    if (!text && !html) return
    const safeHtml = html || esc(text)
    ensureRound()
    if (section === 'question') {
      current.question.push({ text, html: safeHtml })
    } else {
      current.answer.push({
        kind: block.tag === 'li' ? 'li' : block.tag === 'heading' ? 'heading' : 'p',
        listType: block.listType,
        text,
        html: safeHtml,
      })
    }
  }

  blocks.forEach((block) => {
    const rawText = block.text
    // 旧版整理稿的「问题概览/问题概念」标题及其重复问题列表：非正文，跳过
    if (OVERVIEW_LABEL_RE.test(rawText)) { skipOverviewList = true; return }
    if (skipOverviewList) {
      if (block.tag === 'li') return
      skipOverviewList = false
    }
    // 过程标签（单独成块）
    if (ROUND_LABEL_RE.test(rawText)) {
      if (current && isEmptyRound(current)) return
      startRound()
      return
    }
    if (QUESTION_LABEL_RE.test(rawText)) { beginQuestion(); return }
    if (KB_LABEL_RE.test(rawText) || EXPANSION_LABEL_RE.test(rawText)) {
      ensureRound(); section = 'answer'
      return
    }
    // 旧版整理稿的问题标题：<h3>问题：xxx</h3>（统一输出为 **问题：xxx**）
    if (/^(?:问题|Q)\s*[:：]\s*/i.test(rawText)) {
      beginQuestion()
      const cleanedText = stripMarkers(rawText.replace(/^(?:问题|Q)\s*[:：]\s*/i, '')).trim()
      const cleanedHtml = cleanEmptyInline(stripMarkers(String(block.html || '')
        .replace(/^(\s*(?:<[^>]+>\s*)*)(?:问题|Q)\s*[:：]\s*/i, '$1')))
      pushToRound(block, cleanedText, cleanedHtml)
      return
    }
    // 标签与内容同块混排：【用户提问】xxx / 【知识库回答】xxx / 【扩展建议…】xxx
    if (/^【?\s*用户提问\s*】/.test(rawText)) {
      beginQuestion()
      pushToRound(block, rawText, block.html)
      return
    }
    if (/^【?\s*(?:知识库回答|扩展建议[^】]*)\s*】|^【?\s*扩展建议/.test(rawText)) {
      ensureRound(); section = 'answer'
      pushToRound(block, rawText, block.html)
      return
    }
    pushToRound(block, rawText, block.html)
  })
  if (!rounds.length) return null

  // 4) 输出：每轮「**问题：xxx** + 答案正文」，轮与轮之间留空行
  const renderAnswerBlocks = (list) => {
    const out = []
    let listType = ''
    let items = []
    const flushList = () => {
      if (!items.length) return
      out.push(`<${listType || 'ul'}>${items.map((it) => `<li>${it}</li>`).join('')}</${listType || 'ul'}>`)
      listType = ''
      items = []
    }
    list.forEach((b) => {
      if (!b.html) return
      if (b.kind === 'li') {
        const nextType = b.listType || 'ul'
        if (listType && listType !== nextType) flushList()
        listType = nextType
        items.push(b.html)
        return
      }
      flushList()
      if (b.kind === 'heading') out.push(`<p><strong>${b.html}</strong></p>`)
      else out.push(`<p>${b.html}</p>`)
    })
    flushList()
    return out.join('')
  }

  let firstQuestionPlain = ''
  const roundHtmls = rounds.map((r) => {
    const questionHtml = r.question.map((q) => q.html).filter(Boolean).join('<br />')
      .replace(/^(?:问题|Q)\s*[:：]\s*/i, '').trim()
    const questionPlain = r.question.map((q) => q.text).filter(Boolean).join(' ')
      .replace(/^(?:问题|Q)\s*[:：]\s*/i, '').trim()
    const answerHtml = renderAnswerBlocks(r.answer)
    if (!questionHtml && !answerHtml) return ''
    if (!firstQuestionPlain && questionPlain) firstQuestionPlain = questionPlain
    const parts = []
    if (questionHtml) parts.push(`<p><strong>问题：${questionHtml}</strong></p>`)
    if (answerHtml) parts.push(answerHtml)
    return parts.join('')
  }).filter(Boolean)
  if (!roundHtmls.length) return null

  const contentHtml = roundHtmls.join('<p><br /></p>')
  const plainAll = htmlToPlainText(contentHtml)
  if (!plainAll) return null
  const searchText = plainAll.replace(/\s+/g, ' ').trim()
  const summary = (firstQuestionPlain || searchText).slice(0, 120)
  return { contentHtml, searchText, summary, wordCount: plainAll.length, mode: 'rules' }
}

function ArticleView({ stageNo, topicNo, articleIdx, articleId, refreshSignal, onBack, onNavigate, notify, onDataChanged, leaveGuardRef, confirmLeave }) {
  const confirm = useConfirm()
  // 优先使用 Mock 数据（按需求要求先写死还原截图）
  const detail = getArticleDetail(stageNo, topicNo, articleIdx)
  const fallbackArticle = MOCK_ARTICLE
  // 是否为新建文章模式
  const isNew = articleIdx === 'new'

  // 编辑模式状态：新建时自动进入编辑模式
  const [isEditing, setIsEditing] = useState(isNew)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [titleDraft, setTitleDraft] = useState(isNew ? '' : fallbackArticle.title)
  const [summaryDraft, setSummaryDraft] = useState(isNew ? '' : fallbackArticle.summary)
  // TODO(角色体系): 当前对全部登录用户开放 P0 开关，后续接入角色体系后限制为管理员/编辑者可改
  const [isP0Checked, setIsP0Checked] = useState(false)
  const [contentDraft, setContentDraft] = useState(
    isNew ? '' : fallbackArticle.sections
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
  // 当前节点沿 parent_id 上溯的真实父链（根 → 当前）+ 专题真实名称，用于面包屑
  const [nodePath, setNodePath] = useState([])
  const [topicTitle, setTopicTitle] = useState('')
  // 从 kb_articles 加载的文章正文（HTML 格式，用于 prose 渲染）
  const [dbArticleContent, setDbArticleContent] = useState('')
  // 当前文章完整行（含 ai_conversation_id / summary 等，供一键整理与重复文章合并使用）
  const [dbArticleRow, setDbArticleRow] = useState(null)
  // AI 一键整理：进行中状态 + 最近一次整理的旧版本快照（可撤销）
  const [organizing, setOrganizing] = useState(false)
  const organizeBusyRef = useRef(false)
  const [organizeUndo, setOrganizeUndo] = useState(null)
  // 重复文章（同会话或同专题 AI 沉淀）：只提供人工合并/删除入口，不自动处理
  const [dupArticles, setDupArticles] = useState([])
  const [dupBusyId, setDupBusyId] = useState('')
  // 附件：attachment_path（Storage 路径）+ attachment_url（公开 URL）+ attachment_name（原始文件名）
  const [attachmentPath, setAttachmentPath] = useState('')
  const [attachmentUrl, setAttachmentUrl] = useState('')
  const [attachmentName, setAttachmentName] = useState('')
  // 多附件列表（article_attachments）；kb_articles.attachment_* 仅作旧数据兜底
  const [attachments, setAttachments] = useState([])
  // 草稿中待删除的已存附件 id：点「保存」时才真正软删除，取消则还原
  const [removedAttIds, setRemovedAttIds] = useState([])
  const [attPreview, setAttPreview] = useState(null)
  const [attRetrying, setAttRetrying] = useState({})
  const [uploadingAtt, setUploadingAtt] = useState(false)
  const attachmentInputRef = useRef(null)
  // 自动生成的目录（从正文 h2/h3 提取）
  const [autoToc, setAutoToc] = useState([])
  // 正文区域 ref（用于给 h2/h3 注入 id）
  const contentRef = useRef(null)
  // 实时统计：字数 / 阅读时间
  const [liveWordCount, setLiveWordCount] = useState(0)
  const [liveReadTime, setLiveReadTime] = useState('')

  // 从正文 HTML 自动提取 h2/h3 生成目录（不修改 state，避免循环）
  useEffect(() => {
    const html = renderArticleContentHtml(dbArticleContent || contentDraft)
    if (!html) { setAutoToc([]); return }
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const headings = doc.querySelectorAll('h2, h3')
    const toc = Array.from(headings).map((h, i) => ({
      id: `heading-${i}-${h.tagName.toLowerCase()}`,
      label: h.textContent.trim(),
      level: h.tagName.toLowerCase(),
    }))
    setAutoToc(toc)
  }, [dbArticleContent, contentDraft])

  // 渲染后给 prose 区域的 h2/h3 注入 id 属性（用于锚点滚动）
  useEffect(() => {
    if (!contentRef.current) return
    const headings = contentRef.current.querySelectorAll('h2, h3')
    headings.forEach((h, i) => {
      h.id = `heading-${i}-${h.tagName.toLowerCase()}`
    })
  }, [dbArticleContent, isEditing])

  // 计算字数与阅读时间（contentDraft 变化时实时更新）
  useEffect(() => {
    const plain = htmlToPlainText(contentDraft)
    const wc = plain.length
    setLiveWordCount(wc)
    setLiveReadTime(estimateReadTime(wc))
  }, [contentDraft])

  // ===== 未保存修改守卫：编辑基线 + 脏检查 =====
  // 附件用签名比对，避免数组引用变化造成误判
  const attachmentSignature = (list) => (list || []).map((a) => `${a.id}|${a.file_name}`).join('|')
  // 进入编辑态时记录的基线；新建文章以空内容为基线
  const baselineRef = useRef(isNew ? { title: '', summary: '', content: '', isP0: false, attachments: '' } : null)
  const snapshotDraft = () => ({
    title: titleDraft,
    summary: summaryDraft,
    content: contentDraft,
    isP0: isP0Checked,
    attachments: attachmentSignature(attachments),
  })
  // 任一编辑项与基线不同即视为已修改
  const isDirty = !!baselineRef.current && (
    titleDraft !== baselineRef.current.title ||
    summaryDraft !== baselineRef.current.summary ||
    contentDraft !== baselineRef.current.content ||
    isP0Checked !== baselineRef.current.isP0 ||
    attachmentSignature(attachments) !== baselineRef.current.attachments
  )

  // 把所有离开路径的判定统一交给 App：这里只同步编辑/脏/保存中状态
  useEffect(() => {
    if (!leaveGuardRef) return
    leaveGuardRef.current = { isEditing, isDirty, isSaving: saving }
    return () => { leaveGuardRef.current = null }
  }, [leaveGuardRef, isEditing, isDirty, saving])

  // 浏览器刷新 / 关闭标签页：有未保存修改时走原生提示
  useEffect(() => {
    if (!isEditing || !isDirty) return
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isEditing, isDirty])

  // 外部刷新信号（撤销替换等）变化时：正在编辑且未保存则不覆盖草稿
  const refreshSignalRef = useRef(refreshSignal)

  // 页面加载时：如果 articleId 存在，从 kb_articles 拉取真实数据
  useEffect(() => {
    const externalRefresh = refreshSignalRef.current !== refreshSignal
    refreshSignalRef.current = refreshSignal
    if (externalRefresh && isDirty) return
    if (!articleId) return
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const row = await fetchKbArticleById(articleId)
        if (cancelled || !row) return
        setTitleDraft(row.title || '')
        setSummaryDraft(row.summary || '')
        // 编辑草稿统一用 HTML（存量纯文本 / Markdown 先转换），详情展示保留原始存储值走兼容渲染
        setContentDraft(articleContentToHtml(row.content || ''))
        setDbArticleId(row.id)
        setDbArticleRow(row)
        setOrganizeUndo(readOrganizeUndo(row.id))
        setDbArticleContent(row.content || '')
        // P0 标签回显：tags 字段为 'P0' 时开关置开
        setIsP0Checked(row.tags === 'P0')
        // 附件字段（老表无这些列时返回 undefined，保持空字符串兜底）
        setAttachmentPath(row.attachment_path || '')
        setAttachmentUrl(row.attachment_url || '')
        setAttachmentName(row.attachment_name || '')
        // 多附件列表（新）：读 article_attachments；为空时回退 kb_articles 单附件
        try {
          const list = await fetchAttachments(row.id)
          if (!cancelled) setAttachments(Array.isArray(list) ? list : [])
        } catch (_) {
          if (!cancelled) setAttachments([])
        }
      } catch (err) {
        if (!cancelled) notify?.(`加载文章失败：${err.message}`)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [articleId, refreshSignal])

  // 重复文章检测：同专题下其他「AI 沉淀」文章（同 ai_conversation_id 或正文含【用户提问】标记）
  // 仅列出提供人工合并 / 删除入口，绝不自动删除存量重复文章
  useEffect(() => {
    const curId = dbArticleId
    if (!curId) { setDupArticles([]); return }
    const topicId = dbArticleRow?.topic_id || ''
    if (!topicId) { setDupArticles([]); return }
    let cancelled = false
    ;(async () => {
      try {
        const rows = (await fetchArticlesByTopicId(topicId)) || []
        if (cancelled) return
        const list = rows.filter((r) => {
          if (!r || r.id === curId || r.is_deleted === true) return false
          const sameConv = !!dbArticleRow?.ai_conversation_id && r.ai_conversation_id === dbArticleRow.ai_conversation_id
          const aiSettled = /【用户提问】|【扩展建议/.test(String(r.content || ''))
          return sameConv || aiSettled
        })
        setDupArticles(list)
      } catch (_) {
        if (!cancelled) setDupArticles([])
      }
    })()
    return () => { cancelled = true }
  }, [dbArticleId, dbArticleRow?.id, dbArticleRow?.topic_id, dbArticleRow?.ai_conversation_id, refreshSignal])

  // 面包屑数据：当前节点父链（kb_tree_nodes）+ 专题真实名称（kb_topics）
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const nodes = await fetchTreeNodes()
        if (!cancelled) setNodePath(buildNodePath(nodes, stageNo))
      } catch (_) { /* 忽略：面包屑降级为「知识库 / 当前页」 */ }
      try {
        const topics = await fetchTopicsByStage(stageNo)
        if (!cancelled) {
          const matched = (topics || []).find((t) => t.id === topicNo)
          setTopicTitle(matched?.title || '')
        }
      } catch (_) { /* 忽略 */ }
    })()
    return () => { cancelled = true }
  }, [stageNo, topicNo])

  // 上传附件（支持多选 / 多次累加）：先传 Storage → 抽正文 → 写 article_attachments
  const handleAttachmentUpload = async (e) => {
    const files = Array.from(e.target?.files || [])
    if (!files.length) return
    e.target.value = ''
    setUploadingAtt(true)
    const failed = []
    for (const f of files) {
      try {
        const ext = (f.name.split('.').pop() || 'bin').toLowerCase()
        const rand = Math.random().toString(36).slice(2, 8)
        const safePath = `attachments/${Date.now()}-${rand}.${ext}`
        const { url, path } = await uploadFile(safePath, f)
        // 解析失败不阻断上传：search_text 留空 → 列表标「未解析正文」并可重试
        let searchText = ''
        let failReason = ''
        try {
          if (canExtractText(f.name)) {
            const detail = await extractResourceTextDetailed(f)
            searchText = detail.ok ? detail.text : ''
            failReason = detail.ok ? '' : (detail.reason || 'PARSE_ERROR')
          } else {
            failReason = 'UNSUPPORTED_LEGACY'
          }
        } catch (err) {
          console.warn('[article attachment] 正文解析失败:', err?.message || err)
          failReason = 'PARSE_ERROR'
        }
        // 上传后只进入草稿列表：点「保存」时才写 article_attachments，取消则丢弃
        const item = {
          id: `tmp-${Date.now()}-${rand}`,
          file_name: f.name,
          file_url: url,
          file_type: fileTypeFromName(f.name),
          object_path: path,
          file_size: f.size,
          search_text: searchText || null,
          _pending: true,
        }
        setAttachments((prev) => [...prev, item])
        notify?.(searchText
          ? `已上传附件：${f.name}`
          : `已上传附件：${f.name}（${EXTRACT_FAIL_TEXT[failReason] || '未解析正文'}）`)
      } catch (err) {
        console.warn('[article attachment] 上传失败:', err)
        failed.push(f.name)
      }
    }
    if (failed.length) notify?.(`${failed.length} 个附件上传失败：${failed.join('、')}`)
    setUploadingAtt(false)
  }

  // 删除附件：草稿内先移除，点「保存」时才真正软删除（文件保留，仅置 is_deleted）
  const handleAttachmentRemove = async (att) => {
    if (!att) return
    const ok = await confirm({
      title: '删除附件',
      desc: `确认删除「${att.file_name || '该附件'}」？点击「保存」后生效。`,
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok) return
    // 已入库的附件记录 id，保存时统一软删除；未入库的临时项直接丢弃
    if (att.id && !att._pending) {
      setRemovedAttIds((prev) => (prev.includes(att.id) ? prev : [...prev, att.id]))
    }
    setAttachments((prev) => prev.filter((a) => a.id !== att.id))
    notify?.('已移除附件，点击「保存」后生效')
  }

  // 取消编辑：有未保存修改时先统一确认（继续编辑 / 放弃修改并退出）
  const cancelEdit = async () => {
    if (saving) {
      notify?.('正在保存，请稍候')
      return
    }
    if (isEditing && isDirty) {
      const ok = await confirmLeave()
      if (!ok) return
    }
    // 放弃修改：草稿回滚到进入编辑时的基线（标题 / 摘要 / 正文 / P0）
    const base = baselineRef.current
    if (base) {
      setTitleDraft(base.title)
      setSummaryDraft(base.summary)
      setContentDraft(base.content)
      setIsP0Checked(base.isP0)
    }
    setIsEditing(false)
    setRemovedAttIds([])
    if (dbArticleId) {
      try {
        const list = await fetchAttachments(dbArticleId)
        setAttachments(Array.isArray(list) ? list : [])
        return
      } catch (_) { /* 读取失败时退化为本地过滤 */ }
    }
    setAttachments((prev) => prev.filter((a) => !a._pending))
  }

  // 重新解析附件正文：取回原文件 → 抽正文 → 回写 search_text
  const handleAttachmentRetry = async (att) => {
    if (!att || att._pending || attRetrying[att.id]) return
    setAttRetrying((prev) => ({ ...prev, [att.id]: true }))
    try {
      const entry = { fileUrl: att.file_url, attachmentPath: att.object_path, fileName: att.file_name }
      const accessUrl = await resolveFileAccessUrl(entry, att.file_url)
      const resp = await fetch(accessUrl)
      if (!resp.ok) throw new Error(`读取原文件失败：${resp.status}`)
      const blob = await resp.blob()
      const file = new File([blob], att.file_name || 'attachment', { type: blob.type || 'application/octet-stream' })
      const detail = await extractResourceTextDetailed(file)
      if (!detail.ok || !String(detail.text || '').trim()) {
        throw new Error(EXTRACT_FAIL_TEXT[detail.reason] || EXTRACT_FAIL_TEXT.PARSE_ERROR)
      }
      await updateAttachment(att.id, { search_text: detail.text })
      setAttachments((prev) => prev.map((a) => (a.id === att.id ? { ...a, search_text: detail.text } : a)))
      notify?.('正文解析完成')
    } catch (err) {
      notify?.(err?.message || '解析失败，请稍后重试')
    } finally {
      setAttRetrying((prev) => {
        const next = { ...prev }
        delete next[att.id]
        return next
      })
    }
  }

  // 附件大小展示
  const formatAttSize = (bytes) => {
    const n = Number(bytes || 0)
    if (!n) return ''
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
    return `${Math.max(1, Math.round(n / 1024))} KB`
  }

  // 旧单附件（kb_articles.attachment_*）：AI 助手存入专题时只写这三个字段，
  // 手动上传的附件写 article_attachments；两者需并存展示，避免新附件把旧附件挤掉。
  const legacyAttachment = attachmentName
    ? { file_name: attachmentName, file_url: attachmentUrl || '', object_path: attachmentPath || '' }
    : null
  const legacyDuplicated = !!legacyAttachment && attachments.some((a) => (
    (legacyAttachment.object_path && a.object_path === legacyAttachment.object_path)
    || (legacyAttachment.file_url && a.file_url === legacyAttachment.file_url)
  ))
  const showLegacyAttachment = !!legacyAttachment && !legacyDuplicated

  // 切换到编辑模式：以当前内容为基线，重置脏状态
  const enterEdit = () => {
    baselineRef.current = snapshotDraft()
    setIsEditing(true)
  }

  // 保存：update 到 kb_articles（首次则 insert）
  const handleSave = async () => {
    const title = titleDraft.trim()
    if (!title) {
      notify?.('标题不能为空')
      return
    }
    // 正文统一按 HTML 落库（TipTap 输出即 HTML；存量纯文本也会被转换成 HTML）
    const savedContent = articleContentToHtml(contentDraft)
    const wordCount = htmlToPlainText(savedContent).length
    setSaving(true)
    try {
      // 附件字段（如果老表没有这些列，Supabase 会报错 → 调用方会 catch 并提示）
      const attachmentPayload = {
        attachment_path: attachmentPath || null,
        attachment_url: attachmentUrl || null,
        attachment_name: attachmentName || null,
      }
      let targetArticleId = dbArticleId
      if (dbArticleId) {
        // 更新已有文章
        await updateKbArticle(dbArticleId, {
          title,
          summary: summaryDraft.trim(),
          content: savedContent,
          tags: isP0Checked ? 'P0' : null,
          wordCount,
          ...attachmentPayload,
        })
      } else {
        // 新增文章：找到当前 topic 的真实 uuid
        let topicUuid = null
        // node 模式（stageNo 不是数字阶段号）：topicNo 本身就是 topic uuid
        if (!/^\d{2}$/.test(stageNo)) {
          topicUuid = topicNo
        } else {
          // 系统阶段模式：先拉 kb_topics 列表，按编号或标题匹配
          try {
            const topicRows = await fetchTopicsByStage(stageNo)
            const matched = topicRows.find((r) => {
              if (r.no === topicNo) return true
              if (fallbackArticle?.title && r.title === fallbackArticle.title) return true
              return false
            })
            topicUuid = matched?.id || null
          } catch (_) { /* 忽略 */ }
        }
        // 优先用 uuid，找不到时降级用旧字符串 key
        const row = await insertKbArticle({
          topicId: topicUuid || `${stageNo}-${topicNo}`,
          title,
          summary: summaryDraft.trim(),
          content: savedContent,
          tags: isP0Checked ? 'P0' : null,
          wordCount,
          ...attachmentPayload,
        })
        setDbArticleId(row.id)
        targetArticleId = row.id
      }
      // ===== 附件草稿落库：先删被移除的已存附件，再写入新上传的附件 =====
      let savedAttachments = null
      if (targetArticleId) {
        for (const id of removedAttIds) {
          await deleteAttachment(id)
        }
        for (const att of attachments.filter((a) => a._pending)) {
          await insertAttachment({
            article_id: targetArticleId,
            file_name: att.file_name,
            file_url: att.file_url,
            file_type: att.file_type,
            object_path: att.object_path,
            file_size: att.file_size,
            search_text: att.search_text || null,
          })
        }
        const list = await fetchAttachments(targetArticleId).catch(() => null)
        if (Array.isArray(list)) {
          setAttachments(list)
          savedAttachments = list
        }
        setRemovedAttIds([])
      }
      // 保存成功才重置基线（保存失败 / 保存中不重置），清除 dirty
      baselineRef.current = {
        title,
        summary: summaryDraft.trim(),
        content: savedContent,
        isP0: isP0Checked,
        attachments: attachmentSignature(savedAttachments || attachments.filter((a) => !a._pending)),
      }
      // 详情正文与当前行同步为刚保存的 HTML，避免退出编辑后详情仍渲染旧内容
      setContentDraft(savedContent)
      setDbArticleContent(savedContent)
      setDbArticleRow((prev) => (prev
        ? {
            ...prev,
            title,
            summary: summaryDraft.trim(),
            content: savedContent,
            word_count: wordCount,
            tags: isP0Checked ? 'P0' : null,
          }
        : prev))
      setIsEditing(false)
      notify?.(`已保存文章「${title}」（${wordCount} 字）`)
      // P0 标记可能变化：触发 P0 自查自动汇入 / 顶部统计 / 侧边栏角标刷新
      onDataChanged?.()
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  // 删除文章：二次确认后删除并返回上一级
  const handleDelete = async () => {
    if (!dbArticleId) {
      // 新建未保存的文章：直接返回上一页（已明确删除，跳过未保存提醒）
      if (leaveGuardRef) leaveGuardRef.current = null
      onBack()
      return
    }
    const confirmed = await confirm({
      title: '确定要删除这篇文章吗？',
      desc: '此操作不可恢复。',
      confirmText: '删除',
      variant: 'danger',
    })
    if (!confirmed) return
    try {
      await deleteKbArticle(dbArticleId)
      notify?.(`已删除文章`)
      // 已确认删除，跳转时不再弹未保存提醒
      if (leaveGuardRef) leaveGuardRef.current = null
      onBack()
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    }
  }

  // AI 一键整理：把同一篇文章中的多轮问答/扩展内容整理成结构化正文（后端 LLM 优先，失败降级本地规则整理）
  const handleOrganizeArticle = async () => {
    if (!dbArticleId || organizing || organizeBusyRef.current) return
    if (isEditing) {
      notify?.('请先保存或取消编辑后再整理')
      return
    }
    const rawContent = String(dbArticleContent || contentDraft || '').trim()
    // 纯规则整理：只清洗当前正文中的多轮问答格式，不调用 LLM；快照仍按原文保存，撤销不丢原文
    const normalizedContent = articleContentToHtml(rawContent).trim()
    if (!normalizedContent) {
      notify?.('当前文章正文为空，无需整理')
      return
    }
    organizeBusyRef.current = true
    setOrganizing(true)
    try {
      const oldTitle = dbArticleRow?.title || titleDraft || ''
      const oldSummary = dbArticleRow?.summary || summaryDraft || ''
      const oldWordCount = dbArticleRow?.word_count ?? htmlToPlainText(rawContent).length
      const result = organizeArticleByRules(normalizedContent)
      if (!result) throw new Error('正文为空或暂无可整理内容')
      const nextSummary = String(result.summary || '').trim() || oldSummary
      const nextWordCount = Number(result.wordCount) || htmlToPlainText(result.contentHtml).length
      // 查同会话绑定的资源：整理后同步其 search_text，保持检索口径与文章正文一致
      let boundResource = null
      if (dbArticleRow?.ai_conversation_id) {
        try {
          const binding = await findConversationBinding(dbArticleRow.ai_conversation_id)
          boundResource = binding?.resource || null
        } catch (_) { /* 忽略：仅影响检索文本同步 */ }
      }
      // 整理前保存旧版本快照（每篇文章只保留最近一次，可撤销）
      const snap = {
        ts: Date.now(),
        articleId: dbArticleId,
        articleTitle: oldTitle,
        oldArticle: { title: oldTitle, summary: oldSummary, content: rawContent, wordCount: oldWordCount },
        resourceId: boundResource?.id || '',
        oldSearchText: boundResource ? String(boundResource.search_text || '') : '',
      }
      await updateKbArticle(dbArticleId, {
        summary: nextSummary,
        content: result.contentHtml,
        wordCount: nextWordCount,
      })
      if (boundResource?.id) {
        try {
          await updateStageResource(boundResource.id, { searchText: String(result.searchText || '').slice(0, 50000) })
        } catch (resErr) {
          console.warn('[AI一键整理] 绑定资源检索文本同步失败:', resErr?.message || resErr)
        }
      }
      writeOrganizeUndo(dbArticleId, snap)
      setOrganizeUndo(snap)
      setContentDraft(result.contentHtml)
      setSummaryDraft(nextSummary)
      setDbArticleContent(result.contentHtml)
      setDbArticleRow((prev) => (prev ? { ...prev, summary: nextSummary, content: result.contentHtml, word_count: nextWordCount } : prev))
      notify?.(result.mode === 'llm' ? '已整理为结构化正文，可撤销' : '已按规则整理为结构化正文，可撤销')
      onDataChanged?.()
    } catch (err) {
      notify?.(`整理失败：${err?.message || '请稍后重试'}`)
    } finally {
      organizeBusyRef.current = false
      setOrganizing(false)
    }
  }

  // 撤销整理：恢复旧正文 / 摘要 / 字数，并同步回绑定资源的检索文本
  const handleUndoOrganize = async () => {
    const snap = organizeUndo
    if (!snap || !dbArticleId || organizing || organizeBusyRef.current) return
    organizeBusyRef.current = true
    setOrganizing(true)
    try {
      const oldContent = snap.oldArticle.content || ''
      const oldSummary = snap.oldArticle.summary || ''
      const oldWordCount = snap.oldArticle.wordCount ?? htmlToPlainText(oldContent).length
      await updateKbArticle(dbArticleId, {
        summary: oldSummary,
        content: oldContent,
        wordCount: oldWordCount,
      })
      if (snap.resourceId) {
        try {
          await updateStageResource(snap.resourceId, { searchText: snap.oldSearchText || '' })
        } catch (resErr) {
          console.warn('[AI一键整理] 撤销时资源正文恢复失败:', resErr?.message || resErr)
        }
      }
      clearOrganizeUndo(dbArticleId)
      setOrganizeUndo(null)
      // 库内恢复原文（不丢原文）；编辑草稿统一用 HTML，与详情渲染口径一致
      setContentDraft(articleContentToHtml(oldContent))
      setSummaryDraft(oldSummary)
      setDbArticleContent(oldContent)
      setDbArticleRow((prev) => (prev ? { ...prev, summary: oldSummary, content: oldContent, word_count: oldWordCount } : prev))
      notify?.('已撤销整理，恢复整理前的正文与摘要')
      onDataChanged?.()
    } catch (err) {
      notify?.(`撤销失败：${err?.message || '请稍后重试'}`)
    } finally {
      organizeBusyRef.current = false
      setOrganizing(false)
    }
  }

  // 人工合并重复文章：把对端正文追加到本篇并删除该重复文章
  const handleMergeDupArticle = async (dup) => {
    if (!dup?.id || !dbArticleId || dupBusyId) return
    const ok = await confirm({
      title: '合并重复文章',
      desc: `将「${dup.title || '未命名文章'}」的正文追加到本篇，并删除该重复文章？此操作不可撤销。`,
      confirmText: '合并到本篇',
      variant: 'danger',
    })
    if (!ok) return
    setDupBusyId(dup.id)
    try {
      const merged = mergeArticleHtml(dbArticleContent || contentDraft || '', dup.content || '')
      const nextWordCount = htmlToPlainText(merged).length
      await updateKbArticle(dbArticleId, { content: merged, wordCount: nextWordCount })
      await deleteKbArticle(dup.id)
      if (dbArticleRow?.topic_id) await syncTopicArticleCount(dbArticleRow.topic_id)
      setDbArticleContent(merged)
      setContentDraft(merged)
      setDbArticleRow((prev) => (prev ? { ...prev, content: merged, word_count: nextWordCount } : prev))
      setDupArticles((prev) => prev.filter((d) => d.id !== dup.id))
      notify?.(`已合并并删除重复文章「${dup.title || '未命名文章'}」`)
      onDataChanged?.()
    } catch (err) {
      notify?.(`合并失败：${err?.message || '请稍后重试'}`)
    } finally {
      setDupBusyId('')
    }
  }

  // 人工删除重复文章（一次只删一篇，不自动处理存量重复）
  const handleDeleteDupArticle = async (dup) => {
    if (!dup?.id || dupBusyId) return
    const ok = await confirm({
      title: '删除重复文章',
      desc: `确认删除「${dup.title || '未命名文章'}」？此操作不可恢复。`,
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok) return
    setDupBusyId(dup.id)
    try {
      await deleteKbArticle(dup.id)
      if (dbArticleRow?.topic_id) await syncTopicArticleCount(dbArticleRow.topic_id)
      setDupArticles((prev) => prev.filter((d) => d.id !== dup.id))
      notify?.(`已删除重复文章「${dup.title || '未命名文章'}」`)
      onDataChanged?.()
    } catch (err) {
      notify?.(`删除失败：${err?.message || '请稍后重试'}`)
    } finally {
      setDupBusyId('')
    }
  }

  // 加载中的骨架
  if (loading) {
    return (
      <div className="mt-2 pb-4">
        <PageState type="loading" />
      </div>
    )
  }

  return (
    /* 三段式 Flex：锁定视口高度，页面整体不滚动（66px 全局顶栏 + 48px 内容区上下内边距） */
    <div className="flex flex-col lg:h-[calc(100dvh-66px-3rem)] lg:overflow-hidden">
      {/* 面包屑（固定头部，真实父链，每级可点击跳转；末级高亮不可点） */}
      <nav className="-mx-[30px] flex shrink-0 flex-wrap items-center gap-1.5 bg-[#f5f6f8]/95 px-[30px] py-2 text-sm text-gray-400 backdrop-blur">
        <button
          onClick={() => onNavigate?.('overview')}
          className="font-medium text-blue-600 transition hover:text-blue-700"
        >
          知识库
        </button>
        {nodePath.length > 0
          ? nodePath.map((n) => (
            <Fragment key={n.id}>
              <span className="text-[#ABB2BD]">/</span>
              {/* 文章页里所有父级节点都可点，末级是当前文章标题 */}
              <button
                onClick={() => onNavigate?.(`node:${n.id}`)}
                className="text-gray-500 transition hover:text-blue-600"
              >
                {nodeDisplayName(n)}
              </button>
            </Fragment>
          ))
          : (
            <>
              <span className="text-[#ABB2BD]">/</span>
              <button
                onClick={() => onNavigate?.(`stage:${stageNo}`)}
                className="text-gray-500 transition hover:text-blue-600"
              >
                {fallbackArticle.stageNo} {fallbackArticle.stageTitle}
              </button>
            </>
          )}
        <span className="text-[#ABB2BD]">/</span>
        <button
          onClick={() => onNavigate?.(`topic:${stageNo}:${topicNo}`)}
          className="text-gray-500 transition hover:text-blue-600"
        >
          {topicTitle || fallbackArticle.topicTitle}
        </button>
        <span className="text-[#ABB2BD]">/</span>
        <span className="font-semibold text-gray-900">
          {(titleDraft || '').trim() || fallbackArticle.articleNo}
        </span>
      </nav>

      {/* 头部信息区（圆角浅蓝渐变卡片，按图1样式） */}
      <section className="mt-5 shrink-0 rounded-3xl bg-gradient-to-br from-blue-50/80 via-indigo-50/50 to-white px-8 py-7 shadow-sm ring-1 ring-blue-100/60">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {isP0Checked && (
              <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold text-gray-700 ring-1 ring-gray-200/70">
                P0 必读
              </span>
            )}
            <span className="text-xs font-medium tabular-nums text-gray-500">{fallbackArticle.articleNo}</span>
            {/* P0 必查开关（仅编辑模式显示） */}
            {isEditing && (
              <label className="flex cursor-pointer select-none items-center gap-2.5 rounded-xl border-2 border-blue-300 bg-blue-50 px-4 py-2.5 transition hover:bg-blue-100">
                <input
                  type="checkbox"
                  checked={isP0Checked}
                  onChange={(e) => setIsP0Checked(e.target.checked)}
                  className="h-5 w-5 cursor-pointer rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-base font-semibold text-blue-700">P0 必查</span>
              </label>
            )}
          </div>
          {/* 编辑 / 保存 / 删除 按钮组 */}
          <div className="flex items-center gap-2">
            {isEditing ? (
              <>
                <button
                  onClick={cancelEdit}
                  disabled={saving}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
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
              <>
                {/* AI 一键整理：多轮问答/扩展内容 → 结构化正文，整理前保存旧版本快照 */}
                {dbArticleId && (
                  <button
                    type="button"
                    onClick={handleOrganizeArticle}
                    disabled={organizing || saving}
                    title="把多轮问答与扩展建议整理成结构化正文，整理前自动保存旧版本快照"
                    className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                      <path d="M12 3l1.8 4.9L19 9.7l-4.2 2.9L16 18l-4-2.7L8 18l1.2-5.4L5 9.7l5.2-1.8L12 3z" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {organizing ? '整理中…' : 'AI 一键整理'}
                  </button>
                )}
                <button
                  onClick={enterEdit}
                  className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-100"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                    <path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  编辑
                </button>
              </>
            )}
            {/* 删除按钮（只有已保存的文章才显示） */}
            {dbArticleId && (
              <button
                onClick={handleDelete}
                className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600 shadow-sm transition hover:bg-red-100"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                  <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                删除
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

        <div className="mt-6 border-t border-gray-200/60 pt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-500">
          <span>最近更新：{fallbackArticle.updatedAt}</span>
          <span>{liveWordCount > 0 ? `${liveWordCount.toLocaleString()} 字` : fallbackArticle.wordCount}</span>
          <span>{liveReadTime || fallbackArticle.readTime}</span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
            {fallbackArticle.reviewStatus}
          </span>
        </div>

        {/* AI 一键整理撤销卡片：展示整理结果并提供一次性恢复入口 */}
        {organizeUndo && !isEditing && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-emerald-700">已用「AI 一键整理」更新正文、摘要与检索文本</p>
              <p className="mt-0.5 text-[11px] text-gray-500">整理前的旧版本已保存快照，可随时撤销恢复；再次整理会覆盖本次快照。</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleUndoOrganize}
                disabled={organizing}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {organizing ? '恢复中…' : '撤销整理'}
              </button>
              <button
                type="button"
                onClick={() => { clearOrganizeUndo(dbArticleId); setOrganizeUndo(null) }}
                disabled={organizing}
                className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600 disabled:opacity-50"
              >
                知道了
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 主体：占满剩余高度，左右双栏各自独立纵向滚动，头部始终可见 */}
      <div className="mt-8 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* 左侧正文区（自适应宽度，长内容只在左栏内滚动；查看模式 / 编辑模式 切换） */}
        <div className="min-w-0 space-y-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
          {isEditing ? (
            <RichTextEditor
              content={contentDraft}
              onChange={(html) => setContentDraft(html)}
              placeholder="在这里开始写作：支持标题、加粗、引用块、列表、代码块等格式…"
              notify={notify}
            />
          ) : dbArticleContent ? (
            /* 从 kb_articles 加载的真实文章，用 prose 渲染 HTML */
            <section ref={contentRef} className="rounded-2xl border border-gray-200 bg-white px-7 py-6 shadow-sm">
              <div
                className="prose prose-slate max-w-none prose-img:rounded-lg prose-img:my-4 prose-blockquote:border-l-4 prose-blockquote:border-blue-500 prose-blockquote:bg-blue-50/60 prose-blockquote:rounded-r-lg prose-blockquote:py-3 prose-blockquote:px-4 prose-blockquote:text-gray-700"
                dangerouslySetInnerHTML={{ __html: renderArticleContentHtml(dbArticleContent) }}
              />
            </section>
          ) : (
            <section ref={contentRef} className="rounded-2xl border border-gray-200 bg-white px-7 py-6 shadow-sm">
              <div className="prose prose-slate max-w-none prose-blockquote:border-l-4 prose-blockquote:border-blue-500 prose-blockquote:bg-blue-50/60 prose-blockquote:rounded-r-lg prose-blockquote:py-3 prose-blockquote:px-4">
                {fallbackArticle.sections.map((sec, idx) => (
                  <div key={idx} className="mb-8">
                    {/* 小标题（OVERVIEW / 01 · DEFINE） */}
                    <div className="not-prose mb-1 text-[11px] font-bold uppercase tracking-[0.15em] text-gray-400">
                      {sec.heading}
                    </div>
                    {/* 大标题 */}
                    <h2 className="mt-2 text-xl font-bold text-gray-900">{sec.title}</h2>
                    {/* 段落（prose 自动给 p 加间距、行高） */}
                    <div className="mt-4 space-y-3">
                      {sec.paragraphs.map((p, i) => (
                        <p key={i} className="text-sm leading-7 text-gray-600">
                          {p}
                        </p>
                      ))}
                    </div>
                    {/* 核心判断引用块（蓝色左边框） */}
                    {sec.callout && (
                      <blockquote className="not-prose mt-5 rounded-r-xl border-l-4 border-blue-500 bg-blue-50/50 px-5 py-4">
                        <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                          {sec.callout.title}
                        </div>
                        <p className="mt-2 text-sm font-semibold leading-relaxed text-gray-800">
                          {sec.callout.body}
                        </p>
                      </blockquote>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* 右侧边栏：固定宽度，附件多时只在右栏内滚动，不撑高页面 */}
        <aside className="scrollbar-thin min-w-0 shrink-0 space-y-5 lg:min-h-0 lg:w-[280px] lg:overflow-y-auto">
          {/* 重复文章人工合并/删除入口：只列出，不自动删除存量重复内容 */}
          {dupArticles.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-700">发现 {dupArticles.length} 篇可能重复的文章</span>
              </div>
              <p className="mt-1 text-[11px] leading-5 text-gray-500">存量重复内容不会自动删除，可人工合并到本篇或逐篇删除。</p>
              <div className="scrollbar-thin mt-2 max-h-64 space-y-1.5 overflow-y-auto">
                {dupArticles.map((d) => (
                  <div key={d.id} className="rounded-lg border border-amber-200/60 bg-white px-2.5 py-2">
                    <p className="truncate text-xs font-medium text-gray-700" title={d.title || ''}>{d.title || '未命名文章'}</p>
                    <p className="mt-0.5 text-[11px] text-gray-400">{htmlToPlainText(d.content || '').length} 字</p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleMergeDupArticle(d)}
                        disabled={!!dupBusyId}
                        className="rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {dupBusyId === d.id ? '处理中…' : '合并到本篇'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDupArticle(d)}
                        disabled={!!dupBusyId}
                        className="rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-500 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 附件（可折叠）：编辑模式可上传/移除；阅读模式只展示下载链接 */}
          <CollapsibleCard
            title="附件"
            titleClass="text-purple-500"
            icon={
              <span className="flex h-5 w-5 items-center justify-center rounded bg-purple-100">
                <FileIcon className="h-3 w-3 text-purple-600" />
              </span>
            }
          >
            <input
              ref={attachmentInputRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              className="hidden"
              onChange={handleAttachmentUpload}
            />

            {(attachments.length > 0 || showLegacyAttachment) ? (
              /* 多附件纵向列表：图标 / 文件名 / 大小 / 解析状态 + 预览·下载·删除
                 旧单附件（AI 入库只写 kb_articles.attachment_*）也并入同一列表，避免被新附件挤掉 */
              <div className="space-y-2">
                {attachments.map((a) => {
                  const name = a.file_name || '未命名附件'
                  const fType = a.file_type || fileTypeFromName(name)
                  const meta = FILE_TYPE_META[fType]
                  const TypeIcon = meta?.Icon || FileIcon
                  const hasContent = !!String(a.search_text || '').trim()
                  const extractable = canExtractText(name)
                  const actionClass = 'rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600'
                  return (
                    <div key={a.id} className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5">
                      <div className="flex items-start gap-2.5">
                        <TypeIcon className={`mt-0.5 h-4 w-4 shrink-0 ${meta?.iconClass || 'text-gray-400'}`} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-gray-800" title={name}>{name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-400">
                            {!!formatAttSize(a.file_size) && <span>{formatAttSize(a.file_size)}</span>}
                            {hasContent ? (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600">
                                已解析 {String(a.search_text).length} 字
                              </span>
                            ) : extractable ? (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-600">未解析正文</span>
                            ) : (
                              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">老格式不支持解析</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            // 文章附件存于 article_attachments，/api/files/:id 只认 kb_stage_resources，
                            // 因此直接按存储路径换取可访问地址后预览，不再走 id 路由。
                            try {
                              const url = await resolveFileAccessUrl({ objectPath: a.object_path }, a.file_url || '')
                              if (!url) throw new Error('缺少文件地址')
                              setAttPreview({
                                fileName: name,
                                fileType: fType,
                                fileUrl: a.file_url || url,
                                name,
                                previewUrl: url,
                              })
                            } catch (err) {
                              notify?.(`预览失败：${err.message}`)
                            }
                          }}
                          className={actionClass}
                        >
                          预览
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadFile({ fileUrl: a.file_url, attachmentPath: a.object_path, fileName: name })}
                          className={actionClass}
                        >
                          下载
                        </button>
                        {!hasContent && extractable && (
                          <button
                            type="button"
                            onClick={() => handleAttachmentRetry(a)}
                            disabled={!!attRetrying[a.id]}
                            className="rounded-lg border border-amber-200 bg-white px-2 py-1 text-[11px] font-medium text-amber-600 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {attRetrying[a.id] ? '解析中…' : '重新解析'}
                          </button>
                        )}
                        {isEditing && (
                          <button
                            type="button"
                            onClick={() => handleAttachmentRemove(a)}
                            className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-red-500 transition hover:border-red-200 hover:bg-red-50"
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
                {showLegacyAttachment && (
                  /* 旧单附件兜底：kb_articles 只写了 attachment_*（AI 助手入库即此路径），与多附件列表并存展示 */
                  <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5">
                    <div className="flex items-start gap-2.5">
                      <FileIcon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-gray-800" title={attachmentName}>{attachmentName}</div>
                        <div className="mt-0.5 text-[11px] text-gray-400">AI 助手存入的附件</div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const url = await resolveFileAccessUrl({ objectPath: attachmentPath }, attachmentUrl || '')
                            if (!url) throw new Error('缺少文件地址')
                            setAttPreview({
                              fileName: attachmentName,
                              fileType: fileTypeFromName(attachmentName),
                              fileUrl: attachmentUrl || url,
                              name: attachmentName,
                              previewUrl: url,
                            })
                          } catch (err) {
                            notify?.(`预览失败：${err.message}`)
                          }
                        }}
                        className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                      >
                        预览
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadFile({ fileUrl: attachmentUrl, attachmentPath, fileName: attachmentName })}
                        className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                      >
                        下载
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-gray-200 bg-white py-4 text-center text-xs text-gray-400">
                {isEditing ? '点击下方按钮上传附件' : '本篇暂无附件'}
              </div>
            )}

            {isEditing && (
              <button
                onClick={() => attachmentInputRef.current?.click()}
                disabled={uploadingAtt}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-100 disabled:opacity-60"
              >
                <UploadIcon className="h-3.5 w-3.5" />
                {uploadingAtt ? '上传中…' : '上传附件'}
              </button>
            )}
          </CollapsibleCard>
        </aside>
      </div>

      {/* 附件在线预览：复用统一预览弹窗（仅在选中附件时渲染） */}
      {attPreview && (
        <FilePreviewModal resource={attPreview} onClose={() => setAttPreview(null)} />
      )}
    </div>
  )
}

function FormsView({ onOverview, onNavigate, extraForms = [], onDeleteForm, initialCategory = null, dynamicCats = [] }) {
  const confirm = useConfirm()
  // 数据唯一来源：kb_stage_resources（左侧目录节点上传的资源）
  const forms = extraForms
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(() => new Set())
  const guideRef = useRef(null)
  const [guideHighlight, setGuideHighlight] = useState(false)
  // 从首页分类卡片带参跳转时，预选的分类（null = 展示全部）
  const [activeCategory, setActiveCategory] = useState(initialCategory)
  const kw = query.trim().toLowerCase()

  const handleShowGuide = () => {
    guideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    setGuideHighlight(true)
    window.setTimeout(() => setGuideHighlight(false), 1600)
  }

  // 分类分组：仅按当前端动态分类分组，空则不回退到写死分类
  const catSource = dynamicCats.length > 0 ? dynamicCats.map((c) => ({ label: c.name, desc: c.description })) : []
  const grouped = catSource
    .map((c) => ({
      ...c,
      items: forms
        .filter(
          (f) => f.category === c.label && (!kw || f.title.toLowerCase().includes(kw))
        )
        .sort((a, b) => (a.updated || '').localeCompare(b.updated || '')),
    }))
    .filter((g) => g.items.length > 0)
  // 兜底分组：category 不属于动态分类列表的统一归到这里
  const standardLabels = new Set((dynamicCats.length > 0 ? dynamicCats : []).map((c) => c.name || c.label))
  const fallbackItems = forms
    .filter((f) => !standardLabels.has(f.category) && (!kw || f.title.toLowerCase().includes(kw)))
    .sort((a, b) => (a.updated || '').localeCompare(b.updated || ''))
  if (fallbackItems.length > 0) {
    grouped.push({
      label: '其他分类',
      count: fallbackItems.length,
      desc: '未指定业务场景的上传文件',
      items: fallbackItems,
    })
  }
  // 按预选分类过滤：activeCategory 非空时只显示该分组
  const visibleGroups = activeCategory
    ? grouped.filter((g) => g.label === activeCategory)
    : (kw ? grouped.filter((g) => g.items.length > 0) : grouped)
  const matchedTotal = visibleGroups.reduce((s, g) => s + g.items.length, 0)

  const toggleCollapse = (label) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  const handleDeleteForm = async (entry) => {
    const ok = await confirm({
      title: '确认删除该表单？',
      desc: `「${entry.title}」将被移入回收站（云端文件 + 数据库记录），可在回收站恢复。`,
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok) return
    await onDeleteForm(entry)
  }

  return (
    <div className="mt-2 pb-4">
      {/* 搜索框 */}
      <div className="relative mt-5">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="在手边表单中搜索..."
          className="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-9 pr-9 text-sm text-gray-800 shadow-sm outline-none transition placeholder:text-gray-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
        />
        {query.trim() && (
          <SearchClearButton
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2"
          />
        )}
      </div>
      <p className="mt-2 text-xs text-gray-400">
        {kw ? (
          <>与「{query.trim()}」匹配 <span className="font-semibold text-gray-900">{matchedTotal}</span> 个表单</>
        ) : (
          <>共 <span className="font-semibold text-gray-900">{forms.length}</span> 个表单</>
        )}
      </p>

      {/* 分类筛选条 */}
      {forms.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveCategory(null)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              !activeCategory
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            全部
          </button>
          {catSource.map((c) => {
            const count = grouped.find((g) => g.label === c.label)?.items.length || 0
            return (
              <button
                key={c.label}
                onClick={() => setActiveCategory(activeCategory === c.label ? null : c.label)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeCategory === c.label
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {c.label}
                <span className="ml-1 opacity-70">{count}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* 分类分组（可收起/展开） */}
      {forms.length === 0 ? (
        <div className="mt-5 grid items-stretch gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* 左侧空态 */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-white px-6 py-10 text-center">
            <img
              src="/assets/images/empty-state.png"
              alt="暂无数据"
              className="mb-4 h-auto w-32 object-contain"
            />
            <div className="text-base font-semibold text-gray-900">这里还没有表单</div>
            <div className="mt-1.5 max-w-md text-xs leading-relaxed text-gray-400">
              在知识库节点上传配套资源后，可在这里统一查看和管理。
            </div>
            <button
              onClick={handleShowGuide}
              className="mt-5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-600 transition hover:border-blue-300 hover:bg-blue-100"
            >
              了解添加方式 →
            </button>
          </div>
          {/* 右侧提示卡（与 P0 必查「自查提示」卡同款） */}
          <div
            ref={guideRef}
            className={`rounded-2xl border bg-gradient-to-br from-blue-50 to-blue-100/50 p-5 shadow-sm transition-all duration-300 ${
              guideHighlight ? 'border-blue-300 ring-2 ring-blue-100' : 'border-blue-100'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/70">
                <InfoIcon className="h-4 w-4 text-blue-600" />
              </span>
              <span className="text-sm font-semibold text-gray-900">手边表单提示</span>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-gray-600">
              先在知识库节点上传配套资源，上传后会按业务场景自动归类。资源会随上传实时更新。
            </p>
            <button
              type="button"
              onClick={() => onNavigate('help:forms')}
              className="mt-3 flex items-center gap-1 text-xs font-medium text-blue-600 transition hover:text-blue-800"
            >
              查看使用指南 <span>→</span>
            </button>
          </div>
        </div>
      ) : kw && matchedTotal === 0 ? (
        <PageState type="empty" title="没有找到匹配的表单" description="换个关键词试试" />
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
                    <EntryList entries={g.items} onNavigate={onNavigate} onDelete={handleDeleteForm} />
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

function NodeDetailView({ nodeId, onOverview, onNavigate, notify, onResourceUploaded, onResourceDeleted, onResourceCategoriesChanged, onTopicsChanged, onNodeMetaLoaded, refreshSignal }) {
  const { currentPlatform, currentWorkspace } = usePlatform()
  const confirm = useConfirm()
  // 从 fetchTreeNodes 中找到当前节点，提取 title / no / desc
  const [node, setNode] = useState(null)
  // 当前节点沿 parent_id 上溯的真实父链（根 → 当前），用于面包屑
  const [nodePath, setNodePath] = useState([])
  const [loading, setLoading] = useState(true)
  const [nodeError, setNodeError] = useState(null)
  const [nodeReloadNonce, setNodeReloadNonce] = useState(0)
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [uploadResourceName, setUploadResourceName] = useState('')
  const [resourceNameError, setResourceNameError] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  // TODO(角色体系): 当前对全部登录用户开放 P0 开关，后续接入角色体系后限制为管理员/编辑者可改
  const [isResourceP0, setIsResourceP0] = useState(false)
  const fileRef = useRef(null)
  const [uploadedResources, setUploadedResources] = useState([])
  // 历史扩展建议回填：每个节点只自动补建一次，避免反复写入
  const backfilledNoteNodesRef = useRef(new Set())
  // 单条资源「重新解析」中的 loading 标记（按资源 id）
  const [retryingResourceIds, setRetryingResourceIds] = useState({})
  const [uploading, setUploading] = useState(false)
  // 上传阶段：uploading（传文件）→ parsing（抽正文）→ saving（写库），用于按钮文案
  const [uploadPhase, setUploadPhase] = useState('')
  // 防重复提交：useRef 在组件生命周期内不会被 StrictMode 双重执行重置
  const uploadingRef = useRef(false)
  // 业务场景分类：完全动态从 kb_categories 拉取，不写死、不回退到别的端
  const [resourceCategory, setResourceCategory] = useState('')
  const [dynamicCategories, setDynamicCategories] = useState([])
  // 场景一：无分类时「就地创建分类」轻量弹窗
  const [quickCategoryModalOpen, setQuickCategoryModalOpen] = useState(false)
  const [quickCategoryName, setQuickCategoryName] = useState('')
  const [quickCategorySaving, setQuickCategorySaving] = useState(false)
  // 在线预览弹窗：当前要预览的资源（只读预览，不碰上传/删除/下载逻辑）
  const [previewResource, setPreviewResource] = useState(null)
  // 场景二：上传弹窗内联「+ 新建」分类
  const [showInlineCategoryInput, setShowInlineCategoryInput] = useState(false)
  const [inlineCategoryName, setInlineCategoryName] = useState('')
  const [inlineCategorySaving, setInlineCategorySaving] = useState(false)

  // 拉取当前工作空间下的分类（.eq('workspace_id', currentWorkspace.id)，空则返回空数组）
  const loadResourceCategories = async () => {
    try {
      const rows = await fetchCategories(currentWorkspace?.id, currentPlatform)
      const list = (rows || []).filter((c) => c.is_active).map((c) => ({ label: c.name, ...c }))
      setDynamicCategories(list)
      // 空分类时清空已选分类；否则保持当前选择（若不在列表内则回退到第一个）
      setResourceCategory((prev) => {
        if (list.length === 0) return ''
        return list.some((c) => c.label === prev) ? prev : list[0].label
      })
    } catch (e) {
      console.warn('[NodeDetailView loadResourceCategories]', e?.message)
      setDynamicCategories([])
    }
  }

  // 新建一个分类并刷新列表，返回分类名（供「就地创建」与「内联新建」复用）
  const createCategoryByName = async (name) => {
    const trimmed = (name || '').trim()
    if (!trimmed) throw new Error('请输入分类名称')
    if (!currentWorkspace?.id) throw new Error('请先创建或选择一个工作空间，然后再添加分类。')
    await insertCategory({ name: trimmed, platform: currentPlatform, workspaceId: currentWorkspace.id })
    await loadResourceCategories()
    onResourceCategoriesChanged?.()
    return trimmed
  }

  // 点击「+ 上传到本阶段」的入口：无分类走「就地创建」，有分类直接打开上传弹窗
  const handleOpenUpload = () => {
    if (dynamicCategories.length === 0) {
      setQuickCategoryName('')
      setQuickCategoryModalOpen(true)
    } else {
      setUploadModalOpen(true)
    }
  }

  // 场景一：就地创建分类成功后，无缝衔接打开上传弹窗
  const handleQuickCategorySave = async () => {
    if (quickCategorySaving) return
    setQuickCategorySaving(true)
    try {
      const name = await createCategoryByName(quickCategoryName)
      setQuickCategoryModalOpen(false)
      setQuickCategoryName('')
      setResourceCategory(name)
      setUploadModalOpen(true)
    } catch (e) {
      notify?.(e.message || '分类创建失败')
    } finally {
      setQuickCategorySaving(false)
    }
  }

  // 场景二：上传弹窗内联新建分类
  const handleInlineCategorySave = async () => {
    if (inlineCategorySaving) return
    setInlineCategorySaving(true)
    try {
      const name = await createCategoryByName(inlineCategoryName)
      setInlineCategoryName('')
      setShowInlineCategoryInput(false)
      setResourceCategory(name)
      notify?.('分类已新建')
    } catch (e) {
      notify?.(e.message || '分类创建失败')
    } finally {
      setInlineCategorySaving(false)
    }
  }

  // 初次进入 / 切换端 / 工作空间变化时拉取
  useEffect(() => {
    loadResourceCategories()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPlatform, currentWorkspace?.id])

  // 每次打开上传弹窗时，按当前工作空间重新拉取最新分类
  useEffect(() => {
    if (uploadModalOpen) loadResourceCategories()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadModalOpen])

  // 动态分类列表；空时由下方 UI 显示「暂无分类」占位
  const categoryOptions = dynamicCategories

  // 专题目录列表（真实数据从 kb_topics 拉取；若为空则用内置示例占位）
  const [topics, setTopics] = useState([])

  // 「新增/编辑专题」弹窗状态（共用一个 Modal）
  // modalMode: 'create' | 'edit'
  const [topicModalOpen, setTopicModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState('create')
  const [editingTopicId, setEditingTopicId] = useState(null)
  const [newTopicTitle, setNewTopicTitle] = useState('')
  const [newTopicDesc, setNewTopicDesc] = useState('')
  const [newTopicCount, setNewTopicCount] = useState('1')
  const [newTopicStatus, setNewTopicStatus] = useState('待补充')
  const [topicSubmitting, setTopicSubmitting] = useState(false)
  const newTopicTitleRef = useRef(null)

  // 「删除专题」二次确认
  const [topicToDelete, setTopicToDelete] = useState(null)

  // 弹窗打开时初始化字段：新增=清空；编辑=回填当前专题
  useEffect(() => {
    if (topicModalOpen) {
      if (modalMode === 'create') {
        setNewTopicTitle('')
        setNewTopicDesc('')
        setNewTopicCount('1')
        setNewTopicStatus('待补充')
      } else if (editingTopicId) {
        const t = topics.find((x) => x.id === editingTopicId)
        if (t) {
          setNewTopicTitle(t.title || '')
          setNewTopicDesc(t.description || t.desc || '')
          setNewTopicCount(String(t.article_count ?? t.count ?? 0))
          setNewTopicStatus(t.status || '待补充')
        }
      }
      setTimeout(() => newTopicTitleRef.current?.focus(), 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicModalOpen, modalMode, editingTopicId])

  // 拉取当前节点下的专题（从 kb_topics）
  const reloadTopics = async (stageId) => {
    try {
      const rows = await fetchTopicsByStage(stageId)
      // DB 返回空 = 该节点下确实还没有专题，直接用空数组，让 UI 显示空状态
      setTopics(
        rows.map((r) => ({
          id: r.id,
          title: r.title,
          desc: r.description || '',
          count: r.article_count ?? 0,
          status: r.status || '待补充',
        }))
      )
    } catch (err) {
      console.warn('[fetch topics by stage]', err)
      setTopics([])
    }
  }

  // 历史扩展建议回填：把 file_type='note' 的记录补建成默认专题下的正文（同标题已存在则跳过，不删原资源）
  const backfillNotesToDefaultTopic = async (stageId, noteRows) => {
    if (!stageId || !noteRows?.length) return
    try {
      const topicRows = (await fetchTopicsByStage(stageId)) || []
      let topic = topicRows.find((t) => t.title === DEFAULT_TOPIC_TITLE) || null
      if (!topic) {
        topic = await insertTopic({
          title: DEFAULT_TOPIC_TITLE,
          description: '知识库为空时沉淀的 AI 扩展建议',
          stageId,
          sortOrder: 999,
        })
      }
      if (!topic?.id) return
      const existing = (await fetchArticlesByTopicId(topic.id)) || []
      // 同目录所有专题已有文章的标题都算已存在：另存的副本已在自己的专题建过文章时不再重复补建
      const titles = new Set(existing.map((a) => String(a.title || '')).filter(Boolean))
      for (const t of topicRows) {
        if (!t?.id || t.id === topic.id) continue
        const rows = (await fetchArticlesByTopicId(t.id)) || []
        rows.forEach((a) => { if (a?.title) titles.add(String(a.title)) })
      }
      let created = 0
      for (const r of noteRows) {
        // 已绑定 AI 会话的 note 资源：search_text 会随「追加到同一篇」累积多轮正文，禁止再回填成新文章（否则另存/改名后会复制出含历史轮次的文章）
        if (r.ai_conversation_id) continue
        const title = String(r.name || '').trim()
        const content = String(r.search_text || '').trim()
        if (!title || !content || titles.has(title)) continue
        await insertKbArticle({
          topicId: topic.id,
          title,
          content: markdownLiteToHtml(content.slice(0, 50000)),
          summary: content.slice(0, 120),
          tags: r.tags === 'P0' ? 'P0' : null,
          wordCount: htmlToPlainText(content).length,
          attachmentPath: null,
          attachmentUrl: null,
          attachmentName: null,
        })
        titles.add(title)
        created += 1
      }
      await syncTopicArticleCount(topic.id)
      reloadTopics(stageId)
      if (created > 0) onTopicsChanged?.(stageId)
    } catch (err) {
      console.warn('[配套资源] 历史扩展建议回填专题失败:', err)
    }
  }

  // 提交「新增专题」或「编辑专题」
  const handleTopicSubmit = async () => {
    const title = newTopicTitle.trim()
    if (!title) {
      notify?.('请输入专题名称')
      return
    }
    if (topicSubmitting) return
    setTopicSubmitting(true)
    try {
      const count = Math.max(0, parseInt(newTopicCount, 10) || 0)
      if (modalMode === 'create') {
        const saved = await insertTopic({
          stageId: nodeId,
          title,
          description: newTopicDesc.trim(),
          articleCount: count,
          status: newTopicStatus,
          sortOrder: 999,
        })
        setTopics((prev) => [
          ...prev,
          {
            id: saved.id,
            title: saved.title,
            desc: saved.description || '',
            count: saved.article_count ?? count,
            status: saved.status || newTopicStatus,
          },
        ])
        notify?.(`已新增专题「${title}」`)
      } else if (editingTopicId) {
        await updateTopic(editingTopicId, {
          title,
          description: newTopicDesc.trim(),
          articleCount: count,
          status: newTopicStatus,
        })
        setTopics((prev) =>
          prev.map((x) =>
            x.id === editingTopicId
              ? { ...x, title, desc: newTopicDesc.trim(), count, status: newTopicStatus }
              : x
          )
        )
        notify?.(`已保存「${title}」`)
      }
      setTopicModalOpen(false)
      setEditingTopicId(null)
      onTopicsChanged?.() // 刷新首页总览统计
    } catch (err) {
      notify?.(`保存失败：${err.message}`)
    } finally {
      setTopicSubmitting(false)
    }
  }

  // 删除专题（软删除）
  const handleTopicDelete = async () => {
    if (!topicToDelete) return
    try {
      const result = await softDeleteTopic(topicToDelete.id)
      setTopics((prev) => prev.filter((x) => x.id !== topicToDelete.id))
      onTopicsChanged?.() // 刷新首页总览统计
      notify?.(
        result.softDeleted
          ? `已删除「${topicToDelete.title}」（已软删除）`
          : `已删除「${topicToDelete.title}」`
      )
    } catch (err) {
      notify?.(`删除失败：${err.message}`)
    } finally {
      setTopicToDelete(null)
    }
  }

  // 根据 nodeId 从 Supabase kb_tree_nodes 真实拉取节点信息
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNodeError(null)
    // 重置页面内其它依赖 nodeId 的本地状态，避免上一个节点的残留数据串到新节点
    setTopics([])
    setUploadedResources([])

    ;(async () => {
      try {
        const nodes = await fetchTreeNodes()
        if (cancelled) return
        const me = nodes.find((n) => n.id === nodeId)
        if (!me) {
          setNode(null)
          setLoading(false)
          return
        }
        // 生成显示用「编号」：按「我的知识库」目录顺序（顶层节点 + 按 sort_order 升序）
        // 取当前节点在同级顶层目录中的实际排位（从 1 起），与左侧树的展示顺序一致
        const siblings = (nodes || [])
          .filter((n) => !n.parent_id)
          .slice()
          .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        const rank = siblings.findIndex((n) => n.id === me.id)
        const no = rank >= 0 ? String(rank + 1).padStart(2, '0') : '--'
        // 描述：优先用节点上的 desc / description 字段（如果后续加列），否则根据节点名生成默认文案
        const desc = me.desc || me.description
          || `「${nodeDisplayName(me)}」下的知识内容，可在此管理专题目录与配套资源。`
        const meta = { id: me.id, name: nodeDisplayName(me), no, desc, parent_id: me.parent_id }
        setNode(meta)
        // 父链：沿 parent_id 上溯；父节点缺失/已删时自然截止，只保留真实存在的层级
        setNodePath(buildNodePath(nodes, me.id))
        // 通知 App 顶栏（titleFor）同步显示真实节点名
        // 延迟到 loading 结束后再通知，避免加载过程中顶栏提前显示节点名
        window.requestAnimationFrame(() => {
          if (!cancelled) onNodeMetaLoaded?.(meta)
        })
        // 拉取该节点下的专题目录（kb_topics）
        reloadTopics(nodeId)
      } catch (err) {
        console.warn('[fetch tree node by id]', err)
        if (!cancelled) {
          setNode(null)
          setNodeError(err.message || '加载节点失败')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId, nodeReloadNonce])

  // 从 Supabase 加载配套资源列表
  useEffect(() => {
    let cancelled = false
    fetchStageResources(nodeId)
      .then((rows) => {
        if (cancelled) return
        const alive = (rows || []).filter((r) => r.name || r.file_name)
        // 文本笔记（AI 扩展建议）不属于配套资源：配套资源只放真正的附件/模板/清单
        const noteRows = alive.filter((r) => r.file_type === 'note')
        setUploadedResources(
          alive
            .filter((r) => r.file_type !== 'note')
            .map((r) => ({
              id: r.id,
              name: r.name,
              fileName: r.file_name,
              fileType: r.file_type,
              size: r.size,
              fileUrl: r.file_url || '',
              storagePath: r.storage_path || '',
              // 有无可检索正文：用于列表标注「未解析正文」并提供重新解析
              hasContent: !!String(r.search_text || '').trim() || !!r.edited_content,
              hasEdited: !!(r.edited_at || r.edited_content),
              editedAt: r.edited_at || null,
              // 文本笔记（无原文件）预览直接用正文，不再请求文件接口
              content: String(r.search_text || ''),
            }))
        )
        // 历史误入配套资源的扩展建议：静默补建到默认专题（已有同标题文章则跳过，不删原记录）
        if (noteRows.length && !backfilledNoteNodesRef.current.has(nodeId)) {
          backfilledNoteNodesRef.current.add(nodeId)
          backfillNotesToDefaultTopic(nodeId, noteRows)
        }
      })
      .catch((err) => console.warn('[fetch stage resources]', err))
    return () => {
      cancelled = true
    }
  }, [nodeId, refreshSignal])

  // 点击专题目录卡片 → 跳转到专题详情页（TopicView）
  const handleTopicClick = (topic) => {
    // nodeId 就是 stageId（kb_topics.stage_id = nodeId），topic.id 是 uuid
    onNavigate?.(`topic:${nodeId}:${topic.id}`)
  }

  // 上传 Modal：格式 / 大小校验（与后端同一口径：可执行文件拦截，其余格式允许作为附件）
  const validateUploadFile = (file) => {
    if (!file) return '请选择文件'
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    if (BLOCKED_UPLOAD_EXTS.includes(ext)) {
      return `不支持上传可执行文件（.${ext}）`
    }
    if (file.size > UPLOAD_MAX_MB * 1024 * 1024) {
      return `文件不能超过 ${UPLOAD_MAX_MB}MB，请压缩后重试`
    }
    return ''
  }

  // 上传 Modal：选择文件
  const handleFileChange = (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    const err = validateUploadFile(f)
    if (err) {
      notify?.(err)
      return
    }
    setSelectedFile(f)
  }

  // 上传 Modal：提交（先传文件到 Storage，再写入 kb_stage_resources 表）
  // 顺序保证：只有 Storage 上传成功 + DB 写入成功，才算完成。
  // 若 Storage 成功但 DB 失败，立刻回滚（删除刚上传的文件），避免留下孤儿文件。
  const handleUploadSubmit = async () => {
    // 防重复提交：如果已经在上传中，直接返回
    if (uploadingRef.current) return
    if (!uploadResourceName.trim()) {
      setResourceNameError(true)
      notify?.('请输入资源名称')
      return
    }
    if (!selectedFile) return
    const fileErr = validateUploadFile(selectedFile)
    if (fileErr) {
      notify?.(fileErr)
      return
    }
    uploadingRef.current = true
    setUploading(true)
    setUploadPhase('uploading')
    let savedPath = null
    try {
      // 1) 先把文件本身上传到 Supabase Storage，生成可下载的 public URL
      //    路径全部平铺在 stage-resources/ 下，不再按 nodeId 建子文件夹
      //    只用「时间戳-随机串.后缀」，避免中文/空格/特殊字符导致 Invalid key
      //    原始文件名只存在数据库里用于展示
      const ext = (selectedFile.name.split('.').pop() || 'bin').toLowerCase()
      const rand = Math.random().toString(36).slice(2, 8) // 6 位随机字母数字
      const fileNameSafe = `${Date.now()}-${rand}.${ext}`
      savedPath = `stage-resources/${fileNameSafe}`
      const { url: fileUrl, path } = await uploadFile(savedPath, selectedFile)

      // 2) 解析正文/表格文本，写入 search_text，用于 AI 助手按内容检索
      //    （pdf/docx/xlsx/xls/csv/md/txt/pptx/图片）；doc/ppt 与解析失败一律留空，
      //    只按文件名检索，前端标注「未解析正文」，不阻断上传。
      setUploadPhase('parsing')
      let searchText = ''
      let extractFailReason = ''
      try {
        const extracted = await extractResourceTextDetailed(selectedFile)
        searchText = extracted.text
        extractFailReason = extracted.ok ? '' : extracted.reason
      } catch (e) {
        console.warn('[handleUploadSubmit] 正文解析失败，仅按文件名检索：', e?.message || e)
        extractFailReason = 'PARSE_ERROR'
      }

      // 3) 再把元数据（含 file_url / storage_path / category / search_text）写入数据库
      setUploadPhase('saving')
      let saved
      try {
        saved = await insertStageResource({
          nodeId,
          name: uploadResourceName.trim(),
          fileName: selectedFile.name, // 原始文件名仅用于展示
          fileType: fileTypeFromName(selectedFile.name),
          size: `${(selectedFile.size / 1024).toFixed(1)} KB`,
          fileUrl,
          storagePath: path,
          category: resourceCategory,
          searchText,
          tags: isResourceP0 ? 'P0' : null,
        })
      } catch (dbErr) {
        // DB 写入失败 → 回滚 Storage 文件，避免留下"幽灵文件"
        console.warn('[insert stage resource failed, rolling back storage file]', dbErr)
        try { await removeFile(path) } catch { /* 忽略回滚失败 */ }
        throw dbErr
      }

      // 把刚保存的记录插入列表顶部
      const newEntry = {
        id: saved.id,
        name: saved.name,
        fileName: saved.file_name,
        fileType: saved.file_type,
        size: saved.size,
        fileUrl: saved.file_url,
        storagePath: saved.storage_path,
        category: saved.category,
        hasContent: !!searchText,
      }
      setUploadedResources((prev) => [newEntry, ...prev])
      // 同步通知 App：把这条记录也合并进"手边表单"的 uploadedForms
      onResourceUploaded?.({
        id: saved.id,
        nodeId,
        title: saved.name || (saved.file_name || '').replace(/\.[^.]+$/, ''),
        category: saved.category || '其他分类',
        updated: formatDate(saved.created_at),
        type: '上传',
        fileType: saved.file_type,
        fileName: saved.file_name,
        fileUrl: saved.file_url,
        objectPath: saved.storage_path,
        view: 'forms',
        downloadable: true,
        hasContent: !!searchText,
        hasEdited: false,
        editedAt: null,
        source: 'kb_stage_resources',
      })
      notify?.(
        searchText
          ? `已上传：${saved.name}`
          : `已上传：${saved.name}（${EXTRACT_FAIL_TEXT[extractFailReason] || '未解析正文'}）`,
      )
      setUploadModalOpen(false)
      setUploadResourceName('')
      setSelectedFile(null)
      setResourceNameError(false)
      setIsResourceP0(false)
    } catch (err) {
      console.error('[upload resource]', err)
      notify?.(`上传失败：${err.message || '请稍后重试'}`)
    } finally {
      setUploading(false)
      setUploadPhase('')
      uploadingRef.current = false
    }
  }

  // 已入库资源「重新解析」：按 id 取回原文件 → 前端抽取正文 → 回写 search_text
  const retryExtractResource = async (r) => {
    if (!r?.id || retryingResourceIds[r.id]) return
    setRetryingResourceIds((prev) => ({ ...prev, [r.id]: true }))
    try {
      const resp = await fetch(`/api/files/${r.id}?token=${encodeURIComponent(getAuthToken())}`)
      if (!resp.ok) throw new Error(`读取文件失败（HTTP ${resp.status}）`)
      const blob = await resp.blob()
      const file = new File([blob], r.fileName || r.name || 'file', { type: blob.type || '' })
      const extracted = await extractResourceTextDetailed(file)
      if (!extracted.text) throw new Error(EXTRACT_FAIL_TEXT[extracted.reason] || '该文件没有可解析的正文')
      await updateStageResource(r.id, { searchText: extracted.text })
      setUploadedResources((prev) => prev.map((x) => (x.id === r.id ? { ...x, hasContent: true } : x)))
      notify?.('正文解析完成')
    } catch (e) {
      notify?.(`解析失败：${e?.message || '请稍后重试'}`)
    } finally {
      setRetryingResourceIds((prev) => {
        const next = { ...prev }
        delete next[r.id]
        return next
      })
    }
  }

  // 点击资源列表项：触发浏览器下载（已编辑资源优先下载编辑后文件，否则下载原文件）
  const handleResourceDownload = async (r) => {
    if (r?.hasEdited && r?.id) {
      try {
        await downloadEditedFile(r)
      } catch (err) {
        console.error('[handleResourceDownload] 下载编辑后文件失败:', err)
        notify?.(`下载编辑后文件失败：${err?.message || '请稍后重试'}`)
      }
      return
    }
    if (!r.fileUrl) {
      notify?.('该资源尚未关联文件，请重新上传')
      return
    }
    downloadFile(r)
  }

  // 删除资源：软删除（只改 DB 标记，不删 Storage 文件，可在回收站恢复）
  const handleResourceDelete = async (e, r) => {
    e.stopPropagation()
    const resourceOk = await confirm({
      title: `确定删除资源「${r.name}」吗？`,
      desc: '文件将移入回收站，可随时恢复。',
      confirmText: '删除',
      variant: 'danger',
    })
    if (!resourceOk) return

    try {
      const result = await softDeleteStageResource(r.id)
      if (result.ok) {
        // 只有数据库操作成功，才从本地列表移除
        setUploadedResources((prev) => prev.filter((x) => x.id !== r.id))
        onResourceDeleted?.({ id: r.id, nodeId })
        notify?.(`已删除：${r.name}（已移入回收站）`)
      } else {
        // 删除失败：不修改本地列表，让用户看到错误提示
        notify?.(`删除失败：${result.error}`)
      }
    } catch (err) {
      console.error('[soft delete stage resource]', err)
      notify?.(`删除失败：${err.message || '请稍后重试'}`)
    }
  }

  if (loading) {
    return (
      <div className="mt-2 pb-4">
        <PageState type="loading" />
      </div>
    )
  }

  if (!node) {
    return (
      <div className="mt-2 pb-4">
        {nodeError ? (
          <PageState
            type="error"
            description={nodeError}
            onRetry={() => setNodeReloadNonce((n) => n + 1)}
          />
        ) : (
          <PageState type="empty" title="未找到该节点" description="该目录可能已被删除，请返回总览后刷新" />
        )}
      </div>
    )
  }

  return (
    <div className="mt-2 pb-4">
      {/* 面包屑：知识库 / 真实父链（末级高亮不可点） */}
      <nav className="sticky top-0 z-30 -mx-[30px] flex flex-wrap items-center gap-1.5 bg-[#f5f6f8]/95 px-[30px] py-2 text-sm text-gray-400 backdrop-blur">
        <button
          onClick={onOverview}
          className="font-medium text-blue-600 transition hover:text-blue-700"
        >
          知识库
        </button>
        {nodePath.length > 0 ? (
          nodePath.map((n) => (
            <Fragment key={n.id}>
              <span className="text-[#ABB2BD]">/</span>
              {n.id === nodeId ? (
                <span className="font-semibold text-gray-900">{nodeDisplayName(n)}</span>
              ) : (
                <button
                  onClick={() => onNavigate?.(`node:${n.id}`)}
                  className="text-gray-500 transition hover:text-blue-600"
                >
                  {nodeDisplayName(n)}
                </button>
              )}
            </Fragment>
          ))
        ) : (
          <>
            <span className="text-[#ABB2BD]">/</span>
            <span className="font-semibold text-gray-900">{nodeDisplayName(node)}</span>
          </>
        )}
      </nav>

      {/* 节点 Hero 横幅 */}
      <section className="relative mt-5 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 px-6 py-7">
        <div className="flex items-center gap-4">
          {node.no && node.no !== '--' && (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold tabular-nums text-white shadow-md">
              {node.no}
            </span>
          )}
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
              节点知识库
            </div>
            <h2 className="mt-1 text-2xl font-bold text-gray-900">{nodeDisplayName(node)}</h2>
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
        {/* 空状态：该节点下没有任何专题 */}
        {topics.length === 0 ? (
          <div className="mt-4">
            <PageState type="empty" title="暂无专题" description="点击右上角「+ 新增专题」创建第一个" />
          </div>
        ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {topics.map((topic) => (
            <div
              key={topic.id}
              onClick={() => handleTopicClick(topic)}
              className="group flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-5 py-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-800">{topic.title}</div>
                {topic.desc && (
                  <div className="mt-0.5 line-clamp-1 text-xs text-gray-400">{topic.desc}</div>
                )}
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

              {/* 编辑 / 删除 操作按钮（hover 显示，点击不触发卡片跳转） */}
              <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setEditingTopicId(topic.id)
                    setModalMode('edit')
                    setTopicModalOpen(true)
                  }}
                  title="编辑专题"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 transition hover:bg-blue-50 hover:text-blue-600"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                    <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setTopicToDelete(topic)
                  }}
                  title="删除专题"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 transition hover:bg-red-50 hover:text-red-500"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>

              <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500" />
            </div>
          ))}
        </div>
        )}
      </section>

      {/* 删除专题二次确认对话框 */}
      {topicToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTopicToDelete(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">删除专题</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              确定要删除专题「<span className="font-medium text-gray-900">{topicToDelete.title}</span>」吗？
              该操作会把专题标记为已删除，可后续在数据库中恢复。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setTopicToDelete(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleTopicDelete}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-600"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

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
            onClick={handleOpenUpload}
            className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700"
          >
            + 上传到本阶段
          </button>
        </div>

        {/* 资源列表 / 空状态 */}
        <div className="mt-3 space-y-2">
          {uploadedResources.length === 0 ? (
            <PageState type="empty" compact title="本阶段暂无可下载的模板" description="点击右上角「上传到本阶段」添加" />
          ) : (
            uploadedResources.map((r) => {
              // 文本笔记（扩展建议等）没有原文件：点击与「预览」都直接渲染正文
              const isNote = r.fileType === 'note'
              const openPreview = () => setPreviewResource({
                id: r.id,
                fileName: r.fileName || '',
                fileType: r.fileType,
                fileUrl: r.fileUrl || '',
                name: r.name,
                content: r.content || '',
              })
              return (
              <div
                key={r.id}
                onClick={() => (isNote ? openPreview() : handleResourceDownload(r))}
                title={isNote ? '查看文本笔记' : (r.hasEdited ? '点击下载编辑后文件' : '点击下载')}
                className="group flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5 shadow-sm transition cursor-pointer hover:border-blue-300 hover:bg-blue-50/50"
              >
                {(() => {
                  const meta = FILE_TYPE_META[r.fileType]
                  const TypeIcon = meta?.Icon || FileIcon
                  return <TypeIcon className={`h-4 w-4 shrink-0 ${meta?.iconClass || 'text-gray-300'}`} />
                })()}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-gray-800">{r.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400">
                    {isNote ? (
                      <span className="truncate">文本笔记 · 非知识库内容</span>
                    ) : (
                      <>
                        <span className="truncate">{r.fileName}</span>
                        <span>{r.size}</span>
                      </>
                    )}
                    {r.hasEdited && (
                      <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">
                        已编辑
                      </span>
                    )}
                    {r.hasContent === false && (
                      <span
                        className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-600"
                        title={canExtractText(r.fileName || r.name)
                          ? '未解析正文：可能为扫描件或解析失败，可点击「重新解析」重试'
                          : '老版 doc/ppt 格式不支持正文解析，仅作附件保存'}
                      >
                        未解析正文
                      </span>
                    )}
                  </div>
                </div>
                {/* 下载按钮：与「手边表单」列表保持一致（描边 + 图标 + 文字）；文本笔记无原文件不提供下载 */}
                {!isNote && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleResourceDownload(r)
                    }}
                    title={r.hasEdited ? `下载编辑后文件 ${r.fileName || r.name}` : `下载 ${r.fileName || r.name}`}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    {r.hasEdited ? '下载编辑后文件' : '下载'}
                  </button>
                )}
                {!isNote && r.hasContent === false && canExtractText(r.fileName || r.name) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      retryExtractResource(r)
                    }}
                    disabled={!!retryingResourceIds[r.id]}
                    title="重新解析正文"
                    className="shrink-0 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-medium text-amber-600 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {retryingResourceIds[r.id] ? '解析中…' : '重新解析'}
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    openPreview()
                  }}
                  title={isNote ? '查看文本笔记' : '在线预览'}
                  className="shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600"
                >
                  {isNote ? '查看' : '预览'}
                </button>
                <button
                  onClick={(e) => handleResourceDelete(e, r)}
                  title="删除该资源"
                  className="shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-500"
                >
                  删除
                </button>
              </div>
              )
            })
          )}
        </div>
      </section>

      {/* 在线预览弹窗（用 portal，不受卡片 transform 影响） */}
      {previewResource && (
        <FilePreviewModal resource={previewResource} onClose={() => setPreviewResource(null)} />
      )}

      {/* 就地创建分类 Modal（场景一：无分类时先轻量建分类，再无缝继续上传） */}
      {quickCategoryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setQuickCategoryModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">请为当前知识库配置一个表单分类</h3>
            <p className="mt-1 text-xs text-gray-400">传文件前先归档到一个业务场景，创建后即可继续上传。</p>

            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">分类名称</label>
              <input
                type="text"
                autoFocus
                value={quickCategoryName}
                onChange={(e) => setQuickCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleQuickCategorySave()
                  if (e.key === 'Escape') setQuickCategoryModalOpen(false)
                }}
                placeholder="输入分类名称（例如：市场与战略类）"
                className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setQuickCategoryModalOpen(false)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleQuickCategorySave}
                disabled={!quickCategoryName.trim() || quickCategorySaving}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {quickCategorySaving ? '保存中…' : '保存分类并继续上传'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 上传 Modal */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => {
            setUploadModalOpen(false)
            setResourceNameError(false)
            setIsResourceP0(false)
          }}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">上传资源到本阶段</h3>

            {/* 资源名称输入 */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">
                资源名称 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={uploadResourceName}
                onChange={(e) => {
                  setUploadResourceName(e.target.value)
                  if (resourceNameError) setResourceNameError(false)
                }}
                placeholder="请输入资源名称"
                className={`mt-1.5 w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 ${
                  resourceNameError
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-100'
                    : 'border-gray-300 focus:border-blue-500 focus:ring-blue-100'
                }`}
              />
              {resourceNameError && (
                <p className="mt-1.5 text-xs text-red-500">请输入资源名称</p>
              )}
            </div>

            {/* 业务场景分类（必选，便于在手边表单页统一归类） */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">所属业务场景</label>
              <div className="mt-1.5 flex items-center gap-2">
                <select
                  value={resourceCategory}
                  onChange={(e) => setResourceCategory(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  {categoryOptions.length === 0 && (
                    <option value="" disabled>暂无分类</option>
                  )}
                  {categoryOptions.map((c) => (
                    <option key={c.label} value={c.label}>{c.label}</option>
                  ))}
                  <option value="其他分类">其他分类</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setInlineCategoryName('')
                    setShowInlineCategoryInput((v) => !v)
                  }}
                  className="flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 px-2.5 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                >
                  <span className="leading-none">+</span> 新建
                </button>
              </div>
              {showInlineCategoryInput && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={inlineCategoryName}
                    onChange={(e) => setInlineCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleInlineCategorySave()
                      if (e.key === 'Escape') setShowInlineCategoryInput(false)
                    }}
                    placeholder="输入新分类名称"
                    className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                  <button
                    type="button"
                    onClick={handleInlineCategorySave}
                    disabled={!inlineCategoryName.trim() || inlineCategorySaving}
                    className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {inlineCategorySaving ? '…' : '保存'}
                  </button>
                </div>
              )}
              <p className="mt-1 text-[11px] text-gray-400">选择分类后，该文件会出现在「手边表单」对应分组中</p>
            </div>

            {/* P0 必查开关：默认关闭，勾选后该资源自动汇入 P0 自查清单 */}
            <div className="mt-4">
              <label className="inline-flex cursor-pointer select-none items-center gap-2">
                <input
                  type="checkbox"
                  checked={isResourceP0}
                  onChange={(e) => setIsResourceP0(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm font-medium text-gray-700">P0 必查</span>
                <span className="text-xs text-gray-400">勾选后自动汇入 P0 自查清单</span>
              </label>
            </div>

            {/* 选择文件 */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">上传文件</label>
              <input
                ref={fileRef}
                type="file"
                accept={UPLOAD_ACCEPT}
                className="hidden"
                onChange={handleFileChange}
              />
              {selectedFile ? (
                <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2">
                  <FileIcon className="h-4 w-4 text-blue-500" />
                  <span className="flex-1 truncate text-sm text-gray-800">{selectedFile.name}</span>
                  <button
                    onClick={() => setSelectedFile(null)}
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
                  点击选择文件（PDF / Word / Excel / PPT / TXT / MD / CSV / 图片）
                </button>
              )}
              <p className="mt-1.5 text-[11px] text-gray-400">
                支持 PDF、docx、doc、xlsx、xls、csv、md、txt、pptx、ppt、png/jpg/jpeg/webp，单个文件不超过 {UPLOAD_MAX_MB}MB；
                doc / ppt 及其他格式仅作附件保存，不解析正文。
              </p>
            </div>

            {/* 操作按钮 */}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => {
                  setUploadModalOpen(false)
                  setUploadResourceName('')
                  setSelectedFile(null)
                  setResourceNameError(false)
                  setIsResourceP0(false)
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleUploadSubmit}
                disabled={!selectedFile || uploading}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploading
                  ? (uploadPhase === 'parsing'
                    ? '正在解析正文…'
                    : uploadPhase === 'saving' ? '正在保存…' : '上传中…')
                  : '确认上传'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增/编辑专题 Modal（共用） */}
      {topicModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTopicModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-gray-900">
              {modalMode === 'edit' ? '编辑专题' : '新增专题'}
            </h3>
            <p className="mt-1 text-xs text-gray-400">
              {modalMode === 'edit'
                ? '修改专题的名称、描述与状态'
                : '在当前节点下创建一个新的专题'}
            </p>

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

            {/* 专题描述 */}
            <div className="mt-4">
              <label className="text-xs font-medium text-gray-600">专题描述</label>
              <textarea
                rows={3}
                value={newTopicDesc}
                onChange={(e) => setNewTopicDesc(e.target.value)}
                placeholder="简要说明该专题下沉淀哪些内容、适用场景"
                className="mt-1.5 w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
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
                onClick={() => {
                  setTopicModalOpen(false)
                  setEditingTopicId(null)
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleTopicSubmit}
                disabled={!newTopicTitle.trim() || topicSubmitting}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {topicSubmitting
                  ? '保存中…'
                  : modalMode === 'edit'
                    ? '保存修改'
                    : '确认新增'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ============ P0 必查自查清单（混合视图：自动汇入 + 模块归类 + 自定义项） ============
// 来源类型标签：按真实文件来源显示 文章 / 图片 / 表格 / 附件
const P0_KIND_META = {
  article: { label: '文章', className: 'bg-blue-50 text-blue-600' },
  image: { label: '图片', className: 'bg-purple-50 text-purple-600' },
  sheet: { label: '表格', className: 'bg-emerald-50 text-emerald-600' },
  attachment: { label: '附件', className: 'bg-amber-50 text-amber-600' },
}

function P0KindBadge({ kind, className = '' }) {
  const meta = P0_KIND_META[kind]
  if (!meta) return null
  return (
    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${meta.className} ${className}`}>
      {meta.label}
    </span>
  )
}

function P0ChecklistView({ onOverview, onNavigate, notify, refreshSignal }) {
  const { currentPlatform, currentWorkspace, setWorkspaceP0Enabled } = usePlatform()
  const [p0Enabling, setP0Enabling] = useState(false)
  const [userId, setUserId] = useState(null)
  const [autoItems, setAutoItems] = useState([])
  const [autoLoading, setAutoLoading] = useState(true)
  const [checklist, setChecklist] = useState({ customItems: [], groups: [], assignments: {}, checked: {} })
  const [filter, setFilter] = useState('all') // all | pending | done
  const [search, setSearch] = useState('')
  const [editingItem, setEditingItem] = useState(null) // null | { id?, group, title, desc }
  const [editorOpen, setEditorOpen] = useState(false)
  const [groupEditorOpen, setGroupEditorOpen] = useState(false)
  const [groupForm, setGroupForm] = useState({ title: '', desc: '' })
  // 模块编辑模式：null=新增，有值=重命名该模块
  const [editingGroupKey, setEditingGroupKey] = useState(null)
  // 模块折叠状态：默认展开
  const [collapsedGroups, setCollapsedGroups] = useState({})
  // 模块更多操作菜单：当前打开的模块 key
  const [groupMenuOpen, setGroupMenuOpen] = useState(null)
  // 自动项「归入模块」下拉：当前打开的条目 key
  const [assignMenuOpen, setAssignMenuOpen] = useState(null)
  // 无模块时的引导提示：点击/聚焦勾选框或归入模块时展示
  const [moduleTip, setModuleTip] = useState(false)
  const confirm = useConfirm()

  // 获取当前用户 ID
  useEffect(() => {
    getCurrentUserId().then((uid) => setUserId(uid)).catch(() => setUserId(null))
  }, [])

  // 加载自动汇入区（tags='P0' 的文章 + 资源，已在数据层按同源附件合并）
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setAutoLoading(true)
    fetchP0Items()
      .then((items) => {
        if (cancelled) return
        setAutoItems(items)
      })
      .catch(() => { if (!cancelled) setAutoItems([]) })
      .finally(() => { if (!cancelled) setAutoLoading(false) })
    return () => { cancelled = true }
  }, [userId, currentPlatform, refreshSignal])

  // 加载自定义区（localStorage）
  useEffect(() => {
    if (!userId) return
    setChecklist(loadP0Checklist(userId, currentPlatform))
  }, [userId, currentPlatform])

  // 统一刷新
  const refresh = () => {
    if (!userId) return
    setChecklist(loadP0Checklist(userId, currentPlatform))
  }

  // 是否存在检查模块：无模块时自动汇入条目只允许查看，不允许勾选/归入
  const hasGroups = checklist.groups.length > 0
  // 打开新增模块弹窗（所有「请先新增模块」入口统一走这里）
  const openNewGroup = () => {
    setEditingGroupKey(null)
    setGroupForm({ title: '', desc: '' })
    setGroupEditorOpen(true)
    setModuleTip(false)
  }
  const promptNeedModule = () => setModuleTip(true)

  // 勾选切换
  const handleToggle = (key) => {
    if (!userId) return
    setChecklist(toggleChecked(userId, currentPlatform, key))
  }

  // 新增/保存自定义项
  const handleSaveCustom = () => {
    if (!userId || !editingItem || !editingItem.title.trim()) return
    upsertCustomItem(userId, currentPlatform, {
      id: editingItem.id || undefined,
      group: editingItem.group,
      title: editingItem.title.trim(),
      desc: (editingItem.desc || '').trim(),
      link: (editingItem.link || '').trim(),
    })
    setEditorOpen(false)
    setEditingItem(null)
    refresh()
    notify?.(editingItem.id ? '已更新检查项' : '已新增检查项')
  }

  const handleDeleteCustom = async (item) => {
    const ok = await confirm({
      title: `确定删除「${item.title}」？`,
      desc: '删除后不可恢复。',
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok || !userId) return
    deleteCustomItem(userId, currentPlatform, item.id)
    refresh()
    notify?.('已删除检查项')
  }

  // 排序：上移/下移（仅自定义项排序）
  const handleMove = (item, direction) => {
    if (!userId) return
    const groupItems = checklist.customItems
      .filter((c) => c.group === item.group)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0))
    const idx = groupItems.findIndex((c) => c.id === item.id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= groupItems.length) return
    const newOrder = groupItems.map((c) => c.id)
    ;[newOrder[idx], newOrder[swapIdx]] = [newOrder[swapIdx], newOrder[idx]]
    const otherGroupItems = checklist.customItems.filter((c) => c.group !== item.group)
    const orderedIds = [...newOrder, ...otherGroupItems.map((c) => c.id)]
    const data = loadP0Checklist(userId, currentPlatform)
    orderedIds.forEach((id, i) => {
      const ci = data.customItems.find((c) => c.id === id)
      if (ci) ci.sort = i
    })
    saveP0Checklist(userId, currentPlatform, data)
    refresh()
  }

  // 自动项归入模块
  const handleAssign = (itemKey, groupKey) => {
    if (!userId || !groupKey) return
    setChecklist(assignItem(userId, currentPlatform, itemKey, groupKey))
    notify?.('已归入模块')
  }

  // 放回自动汇入（同源别名 key 一并取消归类，保证计数同步）
  const handleUnassign = (item) => {
    if (!userId) return
    const keys = [item.key, ...(item.aliasKeys || [])]
    const data = loadP0Checklist(userId, currentPlatform)
    keys.forEach((k) => { if (data.assignments[k]) delete data.assignments[k] })
    saveP0Checklist(userId, currentPlatform, data)
    setChecklist(data)
    notify?.('已放回自动汇入')
  }

  // 新增/重命名模块
  const handleSaveGroup = () => {
    if (!userId || !groupForm.title.trim()) return
    if (editingGroupKey) {
      // 重命名模式
      setChecklist(renameGroup(userId, currentPlatform, editingGroupKey, groupForm))
      notify?.('已更新模块')
    } else {
      // 新增模式
      setChecklist(addGroup(userId, currentPlatform, groupForm))
      notify?.('已新增模块')
    }
    setGroupEditorOpen(false)
    setGroupForm({ title: '', desc: '' })
    setEditingGroupKey(null)
  }

  // 打开重命名弹窗
  const openRenameGroup = (group) => {
    setEditingGroupKey(group.key)
    setGroupForm({ title: group.title, desc: group.desc || '' })
    setGroupEditorOpen(true)
    setGroupMenuOpen(null)
  }

  // 删除模块（所有模块都可删）
  const handleDeleteGroup = async (group) => {
    const ok = await confirm({
      title: `确定删除模块「${group.title}」？`,
      desc: '该模块下所有归入关系和自定义检查项将一并删除。',
      confirmText: '删除',
      variant: 'danger',
    })
    if (!ok || !userId) return
    setChecklist(deleteGroup(userId, currentPlatform, group.key))
    notify?.('已删除模块')
  }

  // ===== 统一数据源：自动项（已同源合并）+ 自定义项 =====
  // 自动项由数据层统一返回 key / aliasKeys / kind
  const autoWithKey = autoItems.map((a) => ({
    ...a,
    key: a.key || `auto:${a.id}`,
    aliasKeys: a.aliasKeys || [],
  }))
  // 同源别名 key（图片识别入库产生的文章 + 资源）任一命中即视为已归入该模块
  const assignedGroupOf = (item) => {
    const keys = [item.key, ...(item.aliasKeys || [])]
    for (const k of keys) {
      if (checklist.assignments[k]) return checklist.assignments[k]
    }
    return null
  }
  // 未归类的自动项（留在自动汇入区）
  const unassignedAuto = autoWithKey.filter((a) => !assignedGroupOf(a))
  // 已归类的自动项（按模块分组）
  const assignedAutoByGroup = {}
  autoWithKey.forEach((item) => {
    const gk = assignedGroupOf(item)
    if (!gk) return
    if (!assignedAutoByGroup[gk]) assignedAutoByGroup[gk] = []
    assignedAutoByGroup[gk].push(item)
  })
  // 自定义检查项统一成同一形状
  const customItems = checklist.customItems.map((c) => ({
    ...c,
    key: `custom:${c.id}`,
    kind: 'custom',
    desc: c.desc || '',
  }))

  // ===== 计算进度（顶部统计 / 筛选 tab 只统计「检查清单」自身数据：
  // 已归入模块的自动项 + 自定义项；未归类的自动汇入项不计入，单独由右栏计数） =====
  const checklistItems = [...Object.values(assignedAutoByGroup).flat(), ...customItems]
  const totalCount = checklistItems.length
  const checkedCount = checklistItems.filter((i) => checklist.checked[i.key]).length
  const progress = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0
  const pendingCount = totalCount - checkedCount
  const doneCount = checkedCount

  // ===== 筛选 + 搜索（筛选只作用于检查清单；自动汇入区只按搜索过滤） =====
  const kw = search.trim().toLowerCase()
  const matchFilter = (item) => {
    const isChecked = !!checklist.checked[item.key]
    if (filter === 'pending') return !isChecked
    if (filter === 'done') return isChecked
    return true
  }
  const matchSearch = (item) => {
    if (!kw) return true
    return item.title.toLowerCase().includes(kw) || (item.desc || '').toLowerCase().includes(kw)
  }

  const filteredUnassignedAuto = unassignedAuto.filter(matchSearch)

  // 按模块构建渲染数据：归入的自动项 + 自定义项合并（计数用全量，列表按筛选）
  const groupsRender = checklist.groups.map((g) => {
    const allAssigned = assignedAutoByGroup[g.key] || []
    const allCustom = customItems
      .filter((c) => c.group === g.key)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0))
    const assignedItems = allAssigned.filter(matchFilter).filter(matchSearch)
    const customList = allCustom.filter(matchFilter).filter(matchSearch)
    const groupItems = [...assignedItems, ...customList]
    const groupTotal = allAssigned.length + allCustom.length
    const groupChecked = [...allAssigned, ...allCustom].filter((i) => checklist.checked[i.key]).length
    return { ...g, assignedItems, customList, groupItems, groupTotal, groupChecked }
  })

  // 筛选/搜索生效时只保留有匹配条目的模块，避免出现与筛选结果无关的空模块
  const isFiltering = filter !== 'all' || !!kw
  const visibleGroups = isFiltering
    ? groupsRender.filter((g) => g.groupItems.length > 0)
    : groupsRender

  // 模块折叠切换
  const toggleCollapse = (groupKey) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }))
  }

  // 「归入模块」下拉（仅右栏自动汇入使用）
  const renderAssignControl = (item, wrapClass = 'relative') => {
    return (
    <div className={wrapClass}>
      <button
        type="button"
        onClick={() => {
          if (!hasGroups) { promptNeedModule(); return }
          setAssignMenuOpen(assignMenuOpen === item.key ? null : item.key)
        }}
        onFocus={() => { if (!hasGroups) promptNeedModule() }}
        aria-disabled={!hasGroups}
        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-xs transition ${
          !hasGroups
            ? 'cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400'
            : 'border-gray-200 bg-white text-gray-600 hover:border-blue-300 hover:text-blue-600'
        }`}
      >
        <span className="truncate">{!hasGroups ? '请先新增模块' : '归入模块…'}</span>
        <ChevronDownIcon className="h-3 w-3 shrink-0 text-gray-400" />
      </button>
      {assignMenuOpen === item.key && hasGroups && (
        <div className="absolute left-0 top-full z-20 mt-1 w-full min-w-[140px] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
          {checklist.groups.map((g) => (
            <button
              key={g.key}
              onClick={() => {
                handleAssign(item.key, g.key)
                setAssignMenuOpen(null)
              }}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-gray-700 transition hover:bg-blue-50 hover:text-blue-600"
            >
              <span className="truncate">{g.title}</span>
              {assignedGroupOf(item) === g.key && (
                <span className="shrink-0 text-blue-600">✓</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
    )
  }

  // ===== 工作区级 P0 必查开关：未启用时不展示清单（直接访问也提示），已有数据保留 =====
  const checklistHints = {
    userId,
    autoCount: autoItems.length,
    customCount: (checklist.customItems?.length || 0) + (checklist.groups?.length || 0),
  }
  const p0Enabled = resolveWorkspaceP0Enabled(currentWorkspace, checklistHints)
  const checklistMode = resolveChecklistMode(currentWorkspace, checklistHints)
  const checklistName = resolveChecklistName(currentWorkspace, checklistHints)
  const p0FlagPending = !!currentWorkspace && currentWorkspace.p0_enabled == null && (!userId || autoLoading)

  const handleEnableP0 = async () => {
    if (!currentWorkspace?.id || p0Enabling) return
    setP0Enabling(true)
    try {
      await setWorkspaceP0Enabled(currentWorkspace.id, true)
      notify?.(`已启用${checklistName}`)
    } catch (e) {
      notify?.(`启用失败：${e.message}`)
    } finally {
      setP0Enabling(false)
    }
  }

  if (!currentWorkspace || p0FlagPending) {
    return (
      <div className="flex flex-1 items-center justify-center py-16">
        <PageState type="loading" />
      </div>
    )
  }

  if (!p0Enabled) {
    return (
      <div className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-blue-100 bg-gradient-to-b from-blue-50/60 via-white to-white px-6 py-16 text-center [box-shadow:0_0_24px_rgba(37,99,235,0.06)]">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
            <ShieldIcon className="h-7 w-7" />
          </span>
          <h2 className="mt-5 text-xl font-semibold text-gray-900">当前工作区未启用检查项</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-gray-500">
            「{checklistName}」为工作区级功能，启用后可查看自动汇入与自定义检查项；已有数据不会丢失，重新开启后恢复。
          </p>
          <div className="mt-6 flex items-center gap-3">
            <button
              type="button"
              onClick={handleEnableP0}
              disabled={p0Enabling}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              {p0Enabling ? '启用中...' : '去启用'}
            </button>
            <button
              type="button"
              onClick={onOverview}
              className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
            >
              返回总览
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col lg:h-[calc(100vh-66px-3rem)] lg:overflow-hidden">
      {/* ===== 顶部标题区（固定，不随内容滚动） ===== */}
      <div className="shrink-0">
        {/* ===== 顶部横幅：浅蓝渐变 ===== */}
        <div className="relative overflow-hidden rounded-3xl border-2 border-[#ffffff] bg-gradient-to-br from-blue-50 via-white to-blue-100/60 px-8 py-6 [box-shadow:0_0_28px_rgba(37,99,235,0.08)]">
          <div className="relative z-10">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-medium text-white shadow-sm">
              <ShieldIcon className="h-3.5 w-3.5" />
              {checklistMode === 'p0' ? '高优先级检查' : '检查清单'}
            </span>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-gray-900">{checklistName}</h2>
            <p className="mt-1.5 text-sm text-gray-500">
              {checklistMode === 'p0'
                ? '优先核查需求、上线、合规与客诉红线，避免关键风险遗漏。'
                : '按模块整理并跟进关键检查事项，避免流程中的关键项遗漏。'}
            </p>
          </div>
          {/* 右侧装饰：HeroArt 插画 */}
          <div className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 md:block">
            <img
              src="/assets/images/HeroArt.png"
              alt=""
              className="h-[123px] w-auto opacity-90"
            />
          </div>
        </div>
      </div>

      {/* ===== 三个统计卡片（固定，不随内容滚动） ===== */}
      <div className="mt-5 grid shrink-0 grid-cols-1 gap-4 md:grid-cols-3">
        {/* 总体进度 */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                <GaugeIcon className="h-4 w-4 text-blue-600" />
              </span>
              <span className="text-sm font-medium text-gray-700">总体进度</span>
            </div>
            <span className="text-xl font-bold text-blue-600 tabular-nums">{progress}%</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-blue-50">
            <div className="h-full rounded-full bg-blue-500 transition-all duration-300" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-xs text-gray-500">已完成 {checkedCount} / {totalCount} 项检查</p>
        </div>
        {/* 待自查 */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                <ClockIcon className="h-4 w-4 text-blue-600" />
              </span>
              <span className="text-sm font-medium text-gray-700">待自查</span>
            </div>
            <span className="text-blue-400">›</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-gray-900 tabular-nums">{pendingCount} 项</p>
          <p className="mt-0.5 text-xs text-gray-500">优先处理未完成项</p>
        </div>
        {/* 已自查 */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                <CheckCircleIcon className="h-4 w-4 text-blue-600" />
              </span>
              <span className="text-sm font-medium text-gray-700">已自查</span>
            </div>
            <span className="text-blue-400">›</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-gray-900 tabular-nums">{doneCount} 项</p>
          <p className="mt-0.5 text-xs text-gray-500">已确认的检查项</p>
        </div>
      </div>

      {/* ===== 主内容：左右两栏 ===== */}
      {/* ===== 主体双栏（占满剩余高度） ===== */}
      <div className="mt-6 grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* ===== 左栏：检查清单主区域 ===== */}
        <div className="flex min-h-0 flex-col">
          {/* 标题行 + 操作按钮（固定） */}
          <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-gray-900">检查清单</h3>
              <p className="mt-0.5 text-xs text-gray-500">按模块自查，完成一项即可勾选。</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={openNewGroup}
                className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600"
              >
                <LayersIcon className="h-3.5 w-3.5" />
                新增模块
              </button>
              <button
                onClick={() => {
                  // 默认在第一个模块新增；无模块时先引导新增模块
                  const firstGroup = checklist.groups[0]
                  if (firstGroup) {
                    setEditingItem({ id: null, group: firstGroup.key, title: '', desc: '' })
                    setEditorOpen(true)
                  } else {
                    setModuleTip(true)
                    openNewGroup()
                  }
                }}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-blue-700"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                新增检查项
              </button>
            </div>
          </div>

          {/* 筛选 Tab + 搜索框（固定） */}
          <div className="mt-4 flex shrink-0 flex-wrap items-center gap-3">
            <div className="flex rounded-lg bg-gray-100 p-0.5">
              {[
                { key: 'all', label: '全部', count: totalCount },
                { key: 'pending', label: '待自查', count: pendingCount },
                { key: 'done', label: '已自查', count: doneCount },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setFilter(t.key)}
                  className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    filter === t.key ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {t.label}
                  <span className={`tabular-nums ${filter === t.key ? 'text-blue-500' : 'text-gray-400'}`}>{t.count}</span>
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[200px]">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索标题或说明…"
                className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {/* 模块折叠列表（左栏独立滚动） */}
          <div className="scrollbar-thin mt-4 space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
            {visibleGroups.length === 0 ? (
              isFiltering ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white/50 px-6 py-12 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50">
                    <SearchIcon className="h-6 w-6 text-blue-400" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-gray-600">当前筛选下没有匹配的检查项</p>
                  <p className="mt-1 text-xs text-gray-400">切换筛选条件或清空搜索后再试</p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white/50 px-6 py-12 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50">
                    <LayersIcon className="h-6 w-6 text-blue-400" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-gray-600">还没有检查模块</p>
                  <p className="mt-1 text-xs text-gray-400">点击右上角「新增模块」创建后，把右侧「自动汇入」的 P0 条目归入即可自查</p>
                </div>
              )
            ) : (
            visibleGroups.map((group) => {
              const isCollapsed = !!collapsedGroups[group.key]
              return (
                <div key={group.key} className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                  {/* 模块头部（可折叠） */}
                  <div
                    onClick={() => toggleCollapse(group.key)}
                    className="flex cursor-pointer items-center gap-3 px-5 py-4 transition hover:bg-blue-50/30"
                  >
                    <span className={`shrink-0 text-gray-400 transition-transform ${isCollapsed ? '' : 'rotate-90'}`}>
                      <ChevronRightIcon className="h-4 w-4" />
                    </span>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50">
                      <FolderIcon className="h-4.5 w-4.5 text-blue-600" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-semibold text-gray-900">{group.title}</h4>
                      {group.desc && <p className="mt-0.5 text-xs text-gray-400">{group.desc}</p>}
                    </div>
                    <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-600 tabular-nums">
                      {group.groupChecked} / {group.groupTotal}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingItem({ id: null, group: group.key, title: '', desc: '' })
                        setEditorOpen(true)
                      }}
                      className="shrink-0 rounded p-1 text-gray-400 transition hover:bg-blue-100 hover:text-blue-600"
                      title="新增检查项"
                    >
                      <PlusIcon className="h-4 w-4" />
                    </button>
                    {/* 更多操作菜单 */}
                    <div className="relative shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setGroupMenuOpen(groupMenuOpen === group.key ? null : group.key)
                        }}
                        className="rounded p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                        title="更多操作"
                      >
                        <MoreIcon className="h-4 w-4" />
                      </button>
                      {groupMenuOpen === group.key && (
                        <div
                          className="absolute right-0 top-full z-20 mt-1 w-32 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => openRenameGroup(group)}
                            className="block w-full px-3 py-2 text-left text-xs text-gray-600 transition hover:bg-blue-50 hover:text-blue-600"
                          >
                            重命名
                          </button>
                          <button
                            onClick={() => {
                              setGroupMenuOpen(null)
                              handleDeleteGroup(group)
                            }}
                            className="block w-full px-3 py-2 text-left text-xs text-red-500 transition hover:bg-red-50"
                          >
                            删除模块
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 模块内容（折叠时隐藏） */}
                  {!isCollapsed && (
                    <div className="border-t border-gray-100 px-3 py-2">
                      {group.groupTotal === 0 ? (
                        <div className="flex items-center justify-between px-3 py-4">
                          <p className="text-xs text-gray-400">此模块还没有检查项。</p>
                          <button
                            onClick={() => {
                              setEditingItem({ id: null, group: group.key, title: '', desc: '' })
                              setEditorOpen(true)
                            }}
                            className="text-xs font-medium text-blue-600 transition hover:text-blue-700"
                          >
                            + 添加第一项
                          </button>
                        </div>
                      ) : group.groupItems.length === 0 ? (
                        <p className="px-3 py-4 text-xs text-gray-400">当前筛选下没有匹配的检查项。</p>
                      ) : (
                        <div className="divide-y divide-gray-50">
                          {/* 归入的自动项 */}
                          {group.assignedItems.map((item) => {
                            const isChecked = !!checklist.checked[item.key]
                            return (
                              <div key={item.key} className="flex items-center gap-3 px-3 py-2.5">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => handleToggle(item.key)}
                                  className="h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className={`text-sm font-medium ${isChecked ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                                      {item.title}
                                    </span>
                                    <P0KindBadge kind={item.kind} />
                                  </div>
                                  <p className="mt-0.5 truncate text-xs text-gray-400">{item.category || '未分类'}</p>
                                </div>
                                {isChecked && (
                                  <span className="shrink-0 rounded bg-green-50 px-2 py-0.5 text-xs text-green-600">✓ 已自查</span>
                                )}
                                {item.view && (
                                  <button
                                    onClick={() => onNavigate(item.view)}
                                    className="shrink-0 text-xs font-medium text-blue-600 transition hover:text-blue-800"
                                  >
                                    查看原文 ↗
                                  </button>
                                )}
                                {item.fileUrl && (
                                  <button
                                    type="button"
                                    onClick={() => openFileInNewTab({ fileUrl: item.fileUrl })}
                                    className="shrink-0 text-xs font-medium text-blue-600 transition hover:text-blue-800"
                                  >
                                    打开文件 ↗
                                  </button>
                                )}
                                <button
                                  onClick={() => handleUnassign(item)}
                                  className="shrink-0 rounded-lg border border-gray-200 px-2 py-1 text-xs text-gray-500 transition hover:border-gray-300 hover:bg-gray-50 hover:text-gray-700"
                                  title="放回自动汇入"
                                >
                                  ↩ 放回自动汇入
                                </button>
                              </div>
                            )
                          })}
                          {/* 自定义检查项 */}
                          {group.customList.map((item, idx) => {
                            const isChecked = !!checklist.checked[item.key]
                            return (
                              <div key={item.key} className="flex items-center gap-3 px-3 py-2.5">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => handleToggle(item.key)}
                                  className="h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className={`text-sm font-medium ${isChecked ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                                    {item.title}
                                  </div>
                                  {item.desc && (
                                    <p className={`mt-0.5 text-xs ${isChecked ? 'text-gray-300' : 'text-gray-500'}`}>{item.desc}</p>
                                  )}
                                </div>
                                {isChecked && (
                                  <span className="shrink-0 rounded bg-green-50 px-2 py-0.5 text-xs text-green-600">✓ 已自查</span>
                                )}
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    onClick={() => handleMove(item, 'up')}
                                    disabled={idx === 0}
                                    className="rounded px-1 text-gray-300 transition hover:text-blue-600 disabled:opacity-30"
                                    title="上移"
                                  >
                                    ↑
                                  </button>
                                  <button
                                    onClick={() => handleMove(item, 'down')}
                                    disabled={idx === group.customList.length - 1}
                                    className="rounded px-1 text-gray-300 transition hover:text-blue-600 disabled:opacity-30"
                                    title="下移"
                                  >
                                    ↓
                                  </button>
                                </div>
                                <button
                                  onClick={() => {
                                    setEditingItem({ id: item.id, group: item.group, title: item.title, desc: item.desc })
                                    setEditorOpen(true)
                                  }}
                                  className="shrink-0 text-xs text-gray-500 transition hover:text-blue-600"
                                >
                                  编辑
                                </button>
                                <button
                                  onClick={() => handleDeleteCustom(item)}
                                  className="shrink-0 text-xs text-red-400 transition hover:text-red-600"
                                >
                                  删除
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })
            )}
          </div>
        </div>

        {/* ===== 右栏：自动汇入 + 自查提示（独立滚动，宽度固定） ===== */}
        <div className="flex min-h-0 flex-col">
          <div className="scrollbar-thin space-y-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
          {/* 自动汇入卡片 */}
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
                  <InboxIcon className="h-4 w-4 text-blue-600" />
                </span>
                <span className="text-sm font-semibold text-gray-900">自动汇入</span>
              </div>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-600 tabular-nums">
                {unassignedAuto.length} 项待归类
              </span>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-gray-500">
              {checklistMode === 'p0'
                ? `集中查看知识库中标记为 P0、尚未归入模块的文章或资源；归入模块后在左侧「${checklistName}」中勾选自查。`
                : `集中查看尚未归入模块的自动汇入条目；归入模块后在左侧「${checklistName}」中勾选自查。`}
            </p>
            {/* 无模块时，点击/聚焦归入模块后展示引导 */}
            {!hasGroups && moduleTip && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <span className="text-xs text-amber-700">请先新增模块</span>
                <button
                  onClick={openNewGroup}
                  className="shrink-0 rounded bg-white px-2 py-1 text-[11px] font-medium text-blue-600 ring-1 ring-blue-100 transition hover:bg-blue-50"
                >
                  + 新增模块
                </button>
              </div>
            )}
            <div className="mt-3 space-y-2">
              {autoLoading ? (
                <PageState type="loading" compact />
              ) : filteredUnassignedAuto.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-blue-200 bg-blue-50/30 px-3 py-3">
                  <CheckCircleIcon className="h-4 w-4 shrink-0 text-blue-400" />
                  <span className="text-xs text-gray-500">
                    {unassignedAuto.length === 0
                      ? (checklistMode === 'p0' ? '所有 P0 条目已归入模块' : '所有自动汇入条目已归入模块')
                      : '当前搜索下没有匹配的条目'}
                  </span>
                </div>
              ) : (
                filteredUnassignedAuto.map((item) => {
                  return (
                    <div key={item.key} className="rounded-lg border border-gray-100 bg-gray-50/50 p-3">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-gray-700">
                          {item.title}
                        </span>
                        <P0KindBadge kind={item.kind} />
                      </div>
                      <p className="mt-1 truncate text-[10px] text-gray-400">{item.category || '未分类'}</p>
                      <div className="mt-2 flex items-center gap-2">
                        {item.view && (
                          <button
                            onClick={() => onNavigate(item.view)}
                            className="rounded border border-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 transition hover:bg-blue-50"
                          >
                            查看原文
                          </button>
                        )}
                        {/* 归入模块下拉（无模块时禁用并提示） */}
                        {renderAssignControl(item, 'relative flex-1')}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* 自查提示卡片 */}
          <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-blue-100/50 p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/70">
                <InfoIcon className="h-4 w-4 text-blue-600" />
              </span>
              <span className="text-sm font-semibold text-gray-900">自查提示</span>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-gray-600">
              先处理「待自查」，确认原文或检查依据后再勾选。进度会随清单实时更新。
            </p>
            <button
              type="button"
              onClick={() => onNavigate('help:p0')}
              className="mt-3 flex items-center gap-1 text-xs font-medium text-blue-600 transition hover:text-blue-800"
            >
              查看使用指南 <span>→</span>
            </button>
          </div>
          </div>
        </div>
      </div>

      {/* 新增/编辑检查项弹窗 */}
      {editorOpen && editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => { setEditorOpen(false); setEditingItem(null) }}>
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">{editingItem.id ? '编辑检查项' : '新增检查项'}</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-gray-600">检查项标题 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  autoFocus
                  value={editingItem.title}
                  onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveCustom() }}
                  placeholder="请输入名称"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">所属模块</label>
                <select
                  value={editingItem.group}
                  onChange={(e) => setEditingItem({ ...editingItem, group: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                >
                  {checklist.groups.map((g) => (
                    <option key={g.key} value={g.key}>{g.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">说明（选填）</label>
                <textarea
                  value={editingItem.desc}
                  onChange={(e) => setEditingItem({ ...editingItem, desc: e.target.value })}
                  rows={3}
                  placeholder="补充检查标准或适用范围"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">参考链接（选填）</label>
                <input
                  type="text"
                  value={editingItem.link || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, link: e.target.value })}
                  placeholder="https:///"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => { setEditorOpen(false); setEditingItem(null) }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleSaveCustom}
                disabled={!editingItem.title.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {editingItem.id ? '保存' : '确认新增'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新增/重命名模块弹窗 */}
      {groupEditorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => { setGroupEditorOpen(false); setEditingGroupKey(null) }}>
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">{editingGroupKey ? '重命名模块' : '新增模块'}</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-gray-600">模块名称 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  autoFocus
                  value={groupForm.title}
                  onChange={(e) => setGroupForm({ ...groupForm, title: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveGroup() }}
                  placeholder="例如：合规与风控"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600">说明（可选）</label>
                <textarea
                  value={groupForm.desc}
                  onChange={(e) => setGroupForm({ ...groupForm, desc: e.target.value })}
                  rows={2}
                  placeholder="模块说明"
                  className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setGroupEditorOpen(false)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleSaveGroup}
                disabled={!groupForm.title.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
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

function SimpleListView({ title, desc, entries, onOverview, onNavigate, badge }) {
  return (
    <div className="mt-2 pb-4">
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
  const [loadError, setLoadError] = useState(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [titleInput, setTitleInput] = useState('')
  const [contentInput, setContentInput] = useState('')
  const [linkInput, setLinkInput] = useState('')

  const reload = async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const rows = await fetchKbEntries(entryType)
      setEntries(rows)
    } catch (err) {
      setLoadError(err.message || `加载${title}失败`)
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
          <PageState type="loading" />
        ) : loadError ? (
          <PageState type="error" description={loadError} onRetry={reload} />
        ) : entries.length === 0 ? (
          <PageState type="empty" title="暂无条目" description="点击右上角「新增条目」添加" />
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

function RecentView({ onOverview, onNavigate, entries = [], loading = false }) {
  // 数据源：完全来自 kb_stage_resources（App.jsx 在 refreshUploadedForms 中拉取并按 created_at 降序）
  // 不再合并 data.js 的 getAllEntries() 假数据。
  return (
    <div className="mt-2 pb-4">
      <h2 className="text-xl font-bold text-gray-900">最近更新</h2>
      <p className="mt-1 text-sm text-gray-500">
        按上传时间倒序排列的真实文件列表（来自知识库配套资源）。
      </p>
      <div className="mt-5">
        {loading ? (
          <PageState type="loading" />
        ) : (
          <EntryList
            entries={entries}
            onNavigate={onNavigate}
            emptyText="还没有上传任何文件，去对应目录「上传配套资源」即可出现在这里。"
          />
        )}
      </div>
    </div>
  )
}

function SearchView({ keyword, onNavigate, extraEntries = [] }) {
  const kw = keyword.trim().toLowerCase()
  // 只搜真实上传的文件（kb_stage_resources），不再搜全库 mock
  const results = kw
    ? extraEntries.filter((e) => e.title.toLowerCase().includes(kw))
    : []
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
function titleFor(view, workspace = null, hints = {}) {
  if (view === 'overview') return '总览'
  if (view === 'recent') return '最近更新'
  if (view === 'forms') return '手边表单'
  if (view === 'admin' || view.startsWith('admin-')) return '管理中心'
  if (view === 'profile') return ''
  if (view === 'logout') return ''
  if (view === 'p0') return resolveChecklistName(workspace, hints)
  if (view === 'help' || view.startsWith('help:')) return '帮助中心'
  if (view === 'templates') return '高频模板'
  if (view === 'kb-templates') return '模板中心'
  if (view === 'pending') return '待补充'
  if (view === 'meta') return '元信息与规范'
  if (view === 'archive') return '源料归档'
  if (view.startsWith('article:')) {
    // 文章详情页不显示顶部大标题（正文卡片本身已有标题）
    return ''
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

// ============ 登录页视图 ============
const STAR_PARTICLES = [
  { left: '12%', top: '18%', size: 5, delay: '0s', dur: '7s', color: '#60a5fa', opacity: 0.36 },
  { left: '28%', top: '8%', size: 4, delay: '1.2s', dur: '8s', color: '#ffffff', opacity: 0.4 },
  { left: '45%', top: '22%', size: 7, delay: '2.4s', dur: '6.5s', color: '#93c5fd', opacity: 0.32 },
  { left: '62%', top: '12%', size: 5, delay: '0.6s', dur: '9s', color: '#ffffff', opacity: 0.38 },
  { left: '78%', top: '20%', size: 6, delay: '3s', dur: '7.5s', color: '#60a5fa', opacity: 0.36 },
  { left: '20%', top: '38%', size: 4, delay: '1.8s', dur: '8.5s', color: '#ffffff', opacity: 0.4 },
  { left: '55%', top: '40%', size: 6, delay: '0.3s', dur: '7s', color: '#a5b4fc', opacity: 0.32 },
  { left: '72%', top: '46%', size: 4, delay: '2.1s', dur: '9s', color: '#ffffff', opacity: 0.38 },
  { left: '16%', top: '58%', size: 6, delay: '1.5s', dur: '7.8s', color: '#60a5fa', opacity: 0.34 },
  { left: '38%', top: '66%', size: 4, delay: '0.9s', dur: '8s', color: '#ffffff', opacity: 0.4 },
  { left: '66%', top: '72%', size: 5, delay: '2.7s', dur: '6.8s', color: '#93c5fd', opacity: 0.32 },
  { left: '84%', top: '80%', size: 5, delay: '0.15s', dur: '8.8s', color: '#ffffff', opacity: 0.38 },
  { left: '30%', top: '86%', size: 4, delay: '3.3s', dur: '7.2s', color: '#60a5fa', opacity: 0.36 },
  { left: '50%', top: '90%', size: 6, delay: '1s', dur: '9s', color: '#7dd3fc', opacity: 0.32 },
  { left: '8%', top: '32%', size: 4, delay: '0.4s', dur: '7.6s', color: '#ffffff', opacity: 0.38 },
  { left: '35%', top: '50%', size: 6, delay: '2s', dur: '8.2s', color: '#93c5fd', opacity: 0.34 },
  { left: '88%', top: '55%', size: 4, delay: '1.1s', dur: '7.8s', color: '#60a5fa', opacity: 0.36 },
  { left: '10%', top: '78%', size: 5, delay: '2.6s', dur: '8.6s', color: '#ffffff', opacity: 0.4 },
  { left: '58%', top: '85%', size: 4, delay: '3.1s', dur: '7.4s', color: '#a5b4fc', opacity: 0.34 },
  { left: '40%', top: '6%', size: 5, delay: '1.7s', dur: '8.4s', color: '#ffffff', opacity: 0.38 },
  { left: '18%', top: '26%', size: 5, delay: '0.2s', dur: '7.3s', color: '#93c5fd', opacity: 0.34 },
  { left: '68%', top: '34%', size: 4, delay: '1.4s', dur: '8.1s', color: '#ffffff', opacity: 0.38 },
  { left: '42%', top: '60%', size: 6, delay: '2.2s', dur: '7.7s', color: '#60a5fa', opacity: 0.36 },
  { left: '26%', top: '72%', size: 4, delay: '3s', dur: '8.8s', color: '#ffffff', opacity: 0.4 },
  { left: '76%', top: '62%', size: 5, delay: '0.8s', dur: '7.5s', color: '#a5b4fc', opacity: 0.34 },
  { left: '6%', top: '52%', size: 4, delay: '2.4s', dur: '8.3s', color: '#60a5fa', opacity: 0.36 },
  { left: '90%', top: '34%', size: 5, delay: '1.9s', dur: '7.9s', color: '#ffffff', opacity: 0.38 },
  { left: '52%', top: '14%', size: 4, delay: '3.4s', dur: '8.5s', color: '#93c5fd', opacity: 0.34 },
]

function LoginView({ onClose, notify, onLoginStart, onLoginAbort }) {
  const [mode, setMode] = useState('login') // login / forgot
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)

  // 认证方式：邮箱 / 手机号（手机号为纯 UI 占位）
  const [authChannel, setAuthChannel] = useState('email')
  const [phone, setPhone] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [emailErr, setEmailErr] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // 打字机效果（仅登录态标题触发一次；从注册切回登录时重放）
  const LOGIN_TITLE_FULL = '嗨！我是小知，欢迎回来'
  const LOGIN_SUB_FULL = '登录后继续使用你的产品知识空间！'
  const [typedTitle, setTypedTitle] = useState('')
  const [typedSub, setTypedSub] = useState('')
  const [cursorOn, setCursorOn] = useState(false)
  const [bubbleOp, setBubbleOp] = useState(0) // 0 隐藏 / 1 显示，配合 opacity 过渡淡入淡出

  const setErr = (msg) => {
    setErrorMsg(msg)
    notify?.(msg)
  }

  // 打字机动效：仅在登录态触发一次（首次加载 + 从注册刷回登录）
  useEffect(() => {
    if (mode !== 'login') return

    setTypedTitle('')
    setTypedSub('')
    setCursorOn(true)
    setBubbleOp(1)

    const timers = []
    const titleEnd = LOGIN_TITLE_FULL.length * 100
    const subStart = titleEnd + 400
    const subEnd = subStart + LOGIN_SUB_FULL.length * 100

    for (let i = 0; i < LOGIN_TITLE_FULL.length; i++) {
      timers.push(setTimeout(() => setTypedTitle(LOGIN_TITLE_FULL.slice(0, i + 1)), i * 100))
    }
    for (let i = 0; i < LOGIN_SUB_FULL.length; i++) {
      timers.push(setTimeout(() => setTypedSub(LOGIN_SUB_FULL.slice(0, i + 1)), subStart + i * 100))
    }
    // 打完：光标渐隐；气泡再迟 2s 淡出
    timers.push(setTimeout(() => setCursorOn(false), subEnd + 600))
    timers.push(setTimeout(() => setBubbleOp(0), subEnd + 2000))

    return () => timers.forEach((t) => clearTimeout(t))
  }, [mode])

  // 公网后端（Render 等）空闲会休眠：登录页打开即预热健康检查，降低首次登录冷启动等待
  useEffect(() => {
    fetch('/api/health').catch(() => {})
  }, [])

  // 用户开始聚焦任意输入框：立即展示全部文字并停止动画
  const skipTyping = () => {
    setTypedTitle(LOGIN_TITLE_FULL)
    setTypedSub(LOGIN_SUB_FULL)
    setCursorOn(false)
    setBubbleOp(0)
  }

  // 表单是否填写完整（仅控制按钮 UI 态，不参与任何 Auth 验证逻辑）
  // 公开注册已关闭：只保留登录 / 找回密码两种模式
  const filled = authChannel === 'phone'
    ? true
    : mode === 'forgot'
      ? !!email.trim()
      : !!(email.trim() && password)

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  const submit = async () => {
    if (submitting) return
    setErrorMsg('')
    setSuccessMsg('')
    if (authChannel === 'phone') {
      setErr('手机号注册功能正在全力开发中，请先使用邮箱体验。')
      return
    }
    if (mode === 'forgot') {
      if (!email) {
        setErr('请输入邮箱地址')
        return
      }
      if (!EMAIL_RE.test(email.trim())) {
        setEmailErr('请输入有效的邮箱地址')
        return
      }
      setEmailErr('')
      setSubmitting(true)
      try {
        await resetPasswordForEmail(email.trim())
        setSuccessMsg('重置邮件已发送，请前往邮箱查收')
      } catch (err) {
        setErr(err.message)
      } finally {
        setSubmitting(false)
      }
      return
    }
    if (!email || !password) {
      setErr('请填写邮箱和密码')
      return
    }
    if (!EMAIL_RE.test(email.trim())) {
      setEmailErr('请输入有效的邮箱地址')
      return
    }
    setEmailErr('')
    if (password.length < 6) {
      setErr('密码至少需要 6 位')
      return
    }
    setSubmitting(true)
    onLoginStart?.() // 立即遮罩 + 切断旧账号在途请求（不等 Supabase 返回）
    try {
      await signInUser(email.trim(), password)
      // 成功后由 onAuthStateChange 触发 setUser → loadLoginData → 数据就绪后关闭遮罩
    } catch (err) {
      setErr(err.message)
      onLoginAbort?.() // 登录失败：关闭遮罩
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-6 backdrop-blur-sm">
      <div className="relative flex w-full max-w-[900px]">
        {/* ===== 左栏：品牌展示（完全不动） ===== */}
        <div className="relative hidden w-[45%] flex-col justify-between overflow-hidden rounded-l-2xl bg-gradient-to-br from-blue-50 to-indigo-50 p-10 shadow-2xl md:flex">
          {/* 星光粒子漂浮背景（纯 CSS 装饰，不拦截交互） */}
          <div className="pointer-events-none absolute inset-0">
            {STAR_PARTICLES.map((p, i) => (
              <span
                key={i}
                className="kb-star"
                style={{
                  left: p.left,
                  top: p.top,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  backgroundColor: p.color,
                  '--star-op': p.opacity,
                  '--star-delay': p.delay,
                  '--star-dur': p.dur,
                }}
              />
            ))}
          </div>
          {/* 顶部 Logo */}
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold text-white shadow-md">
              知
            </div>
            <div>
              <div className="text-lg font-bold text-gray-900">产品知识库</div>
              <div className="text-xs tracking-widest text-gray-400">PRODUCT KNOWLEDGE</div>
            </div>
          </div>

          {/* 中间标语 */}
          <div className="relative z-10">
            <div className="text-sm font-semibold tracking-widest text-blue-600">YOUR KNOWLEDGE SPACE</div>
            <h2 className="mt-4 text-[32px] font-bold leading-snug text-gray-900">
              让知识沉淀，<br />让每一步更有依据。
            </h2>
            <p className="mt-5 text-sm leading-relaxed text-gray-500">
              从产品方法到实用模板，在这里找到工作所需的思路与工具。
            </p>
          </div>

          {/* 底部 */}
          <div className="relative z-10 flex items-center gap-2 text-xs text-gray-400">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
            为产品工作者打造的知识空间
          </div>

          {/* 装饰弧线 */}
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full border-[30px] border-white/50" />
        </div>

        {/* ===== 右栏：三层结构（渐变底 → 机器人 → 白色卡片） ===== */}
        <div
          className="relative w-full md:w-[55%] rounded-tr-2xl"
          style={{ background: 'linear-gradient(to top right, #eef4ff, #ffffff)' }}
        >
          {/* 第二层：IP 机器人（放大 + 往左倾斜，露出挥手左手） */}
          <div
            className="pointer-events-none absolute -top-[140px] right-2 z-20"
            style={{ width: '300px', transform: 'rotate(-10deg)', transformOrigin: 'right bottom' }}
            aria-hidden="true"
          >
            <video
              src="/assets/images/login-ip.webm"
              autoPlay
              loop
              muted
              playsInline
              disablePictureInPicture
              aria-hidden="true"
              className="pointer-events-none h-auto object-contain"
              style={{ width: '300px', filter: 'drop-shadow(0 8px 16px rgba(37, 99, 235, 0.1))' }}
            />
            {/* 打字机对话气泡：机器人"说话"声波，打完后 2s 淡出 */}
            <div
              className="absolute -left-3 top-5 flex items-center gap-1.5 rounded-2xl rounded-bl-sm bg-white/95 px-3 py-2 shadow-md ring-1 ring-blue-100"
              style={{ opacity: bubbleOp, transition: 'opacity 700ms ease' }}
            >
              <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-blue-500" />
              <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-blue-500" style={{ animationDelay: '0.15s' }} />
              <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-blue-500" style={{ animationDelay: '0.3s' }} />
            </div>
          </div>

          {/* 第三层：白色表单卡片（顶部往下留空间给机器人探头，文字上移压缩高度） */}
          <div className="relative z-30 mt-10 rounded-tr-2xl bg-white p-10 pt-4">
          {/* 关闭按钮（作为页面时无 onClose，即不显示） */}
          {onClose && (
            <button
              onClick={onClose}
              className="absolute right-6 top-6 flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}

          {/* 顶部标题文字：独立 absolute 悬浮层，z-50 飘在最上层 */}
          <div className="absolute left-12 top-6 z-50">
            <h2 className="whitespace-nowrap text-3xl font-bold text-gray-900">
              {mode === 'forgot' ? '重置密码' : (
                <>
                  {typedTitle}
                  {cursorOn && !typedSub && <span className="kb-typing-cursor ml-0.5 font-normal text-blue-500">|</span>}
                </>
              )}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-400">
              {mode === 'forgot'
                ? '输入账号邮箱，我们会发送重置链接。'
                : (
                  <>
                    {typedSub}
                    {cursorOn && typedSub && <span className="kb-typing-cursor font-normal text-blue-400">|</span>}
                  </>
                )}
            </p>
          </div>

          {/* 认证方式：邮箱 / 手机号（文字抽离后下移保证不重叠） */}
          {mode !== 'forgot' && (
            <div className="mt-[115px] flex items-center gap-1 rounded-xl bg-gray-100 p-1">
              {[
                { key: 'email', label: '邮箱' },
                { key: 'phone', label: '手机号' },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => { setErrorMsg(''); setEmailErr(''); setSuccessMsg(''); setAuthChannel(t.key) }}
                  className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                    authChannel === t.key ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {/* 表单 */}
          <div className="mt-6 space-y-5">
            {authChannel === 'phone' ? (
              <>
                <div>
                  <label className="text-sm font-medium text-gray-700">手机号</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="请输入手机号"
                    className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition-all duration-300 placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">验证码</label>
                  <div className="mt-2 flex gap-2">
                    <input
                      value={smsCode}
                      onChange={(e) => setSmsCode(e.target.value)}
                      placeholder="6 位验证码"
                      inputMode="numeric"
                      className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition-all duration-300 placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => setErr('手机号注册功能正在全力开发中，请先使用邮箱体验。')}
                      className="shrink-0 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-600 transition hover:bg-blue-100"
                    >
                      获取验证码
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
            <div>
              <label className="text-sm font-medium text-gray-700">邮箱</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={skipTyping}
                placeholder="请输入邮箱地址"
                className={`mt-2 w-full rounded-xl border bg-white px-4 py-3 text-sm outline-none transition-all duration-300 placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 ${errorMsg || emailErr ? 'border-red-400 animate-[kb-shake_0.3s_ease-in-out]' : 'border-gray-200'}`}
              />
              {emailErr && <p className="mt-1 text-xs text-red-500">{emailErr}</p>}
            </div>
            {mode !== 'forgot' && (
            <div>
              <label className="text-sm font-medium text-gray-700">密码</label>
              <div className="relative mt-2">
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onFocus={skipTyping}
                  placeholder={mode === 'login' ? '请输入密码' : '至少 6 个字符'}
                  className={`w-full rounded-xl border bg-white px-4 py-3 pr-14 text-sm outline-none transition-all duration-300 placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 ${errorMsg ? 'border-red-400 animate-[kb-shake_0.3s_ease-in-out]' : 'border-gray-200'}`}
                />
                <button
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-xs text-gray-400 transition hover:text-gray-600"
                >
                  {showPwd ? '隐藏' : '显示'}
                </button>
              </div>
              {mode === 'login' && (
                <div className="mt-2 flex justify-end">
                  <button
                    onClick={() => { setErrorMsg(''); setEmailErr(''); setSuccessMsg(''); setMode('forgot') }}
                    className="text-xs text-blue-600 transition hover:text-blue-700"
                  >
                    忘记密码？
                  </button>
                </div>
              )}
            </div>
            )}

              </>
            )}

            {errorMsg && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-600">
                {errorMsg}
              </p>
            )}

            {successMsg && (
              <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs leading-relaxed text-green-600">
                {successMsg}
              </p>
            )}

            <button
              onClick={submit}
              disabled={submitting || !filled}
              className="w-full rounded-xl bg-blue-600 py-3.5 text-sm font-semibold text-white shadow-md transition-all duration-300 hover:bg-blue-700 hover:shadow-lg hover:-translate-y-px active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-md disabled:translate-y-0 disabled:hover:translate-y-0 disabled:hover:shadow-md"
            >
              {submitting
                ? '处理中…'
                : authChannel === 'phone'
                  ? '手机号登录 / 注册'
                  : mode === 'forgot' ? '发送重置邮件' : '登录知识库'}
            </button>

            {mode === 'forgot' ? (
              <p className="text-center text-xs text-gray-400">
                <button
                  onClick={() => { setErrorMsg(''); setMode('login') }}
                  className="font-medium text-blue-600 hover:underline"
                >
                  返回登录
                </button>
              </p>
            ) : (
              <p className="text-center text-xs text-gray-400">
                账号由管理员统一开通，如需使用请联系管理员。
              </p>
            )}
          </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ============ 个人设置视图 ============
// 头像颜色候选（与设计稿一致：蓝 / 紫 / 绿 / 红）
const AVATAR_COLORS = [
  { key: 'blue', bg: 'bg-blue-600', ring: 'ring-blue-500/30' },
  { key: 'purple', bg: 'bg-purple-600', ring: 'ring-purple-500/30' },
  { key: 'emerald', bg: 'bg-emerald-600', ring: 'ring-emerald-500/30' },
  { key: 'red', bg: 'bg-red-600', ring: 'ring-red-500/30' },
]

function ProfileView({ user, notify, onBack, onUserUpdated }) {
  const defaultName = user?.user_metadata?.name || ''
  // 从本地偏好恢复已保存值（bio / avatarColor / showAiAssistant）
  const savedPrefs = useMemo(
    () => loadUserPreferences(user?.id),
    [user?.id]
  )
  // 「已保存值」快照：脏检查与放弃修改都以此为基准
  const [saved, setSaved] = useState({ name: defaultName, bio: savedPrefs.bio, avatarColor: savedPrefs.avatarColor, showAiAssistant: savedPrefs.showAiAssistant })
  const [name, setName] = useState(defaultName)
  const [bio, setBio] = useState(savedPrefs.bio)
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS.find((c) => c.key === savedPrefs.avatarColor)?.key || AVATAR_COLORS[0].key)
  const [showAiAssistant, setShowAiAssistant] = useState(savedPrefs.showAiAssistant !== false)
  const [saving, setSaving] = useState(false)

  // 用户变化时（如登录后恢复会话）同步输入框，并按新用户的已保存偏好重置快照
  useEffect(() => {
    const prefs = loadUserPreferences(user?.id)
    const freshName = user?.user_metadata?.name || ''
    setSaved({ name: freshName, bio: prefs.bio, avatarColor: prefs.avatarColor, showAiAssistant: prefs.showAiAssistant !== false })
    setName(freshName)
    setBio(prefs.bio)
    setAvatarColor(AVATAR_COLORS.find((c) => c.key === prefs.avatarColor)?.key || AVATAR_COLORS[0].key)
    setShowAiAssistant(prefs.showAiAssistant !== false)
  }, [user?.id])

  // 脏检查：任一字段与「已保存值」不同即视为有修改
  const isDirty =
    name !== saved.name ||
    bio !== saved.bio ||
    avatarColor !== saved.avatarColor ||
    showAiAssistant !== saved.showAiAssistant

  const displayName = name.trim() || defaultName || user?.email?.split('@')[0] || '我'
  const avatarBg = AVATAR_COLORS.find((c) => c.key === avatarColor)?.bg || AVATAR_COLORS[0].bg
  const avatarInitial = displayName.trim().slice(0, 1)

  // 放弃修改：恢复为「上次已保存值」
  const discard = () => {
    setName(saved.name)
    setBio(saved.bio)
    setAvatarColor(saved.avatarColor)
    setShowAiAssistant(saved.showAiAssistant)
    notify?.('已放弃未保存的修改')
  }

  // 保存修改：显示名称走后端 updateUserProfile；其余偏好写本地 userPreferences 模块
  const save = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      notify?.('显示名称不能为空')
      return
    }
    // 头像颜色仅限 4 个候选
    if (!AVATAR_COLORS.some((c) => c.key === avatarColor)) {
      notify?.('头像颜色无效')
      return
    }
    setSaving(true)
    try {
      const updated = await updateUserProfile({ name: trimmed })
      onUserUpdated?.(updated)
      const nextPrefs = { bio, avatarColor, showAiAssistant }
      saveUserPreferences(user?.id, nextPrefs)
      setSaved({ name: trimmed, bio, avatarColor, showAiAssistant })
      // 通知同标签页的 AIChatWidget 立即按新偏好显隐机器人入口
      window.dispatchEvent(new Event('kb-user-prefs-changed'))
      notify?.('已保存修改')
    } catch (err) {
      notify?.(err.message || '保存失败，请稍后重试')
      // 失败时保留输入内容，不回滚
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* 页头 */}
      <div>
        <h2 className="text-2xl font-bold text-gray-900">个人设置</h2>
        <p className="mt-1 text-sm text-gray-500">管理个人资料和使用偏好。</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
        {/* 左栏：主内容 */}
        <div className="space-y-6">
          {/* 个人资料卡片 */}
          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-6 py-5">
              <h3 className="text-base font-semibold text-gray-900">个人资料</h3>
              <p className="mt-1 text-xs text-gray-400">设置你在工具中使用的名称和头像。</p>
            </div>
            <div className="space-y-6 px-6 py-6">
              {/* 头像颜色 */}
              <div>
                <label className="text-sm font-medium text-gray-700">头像颜色</label>
                <div className="mt-3 flex items-center gap-3">
                  {AVATAR_COLORS.map((c) => {
                    const selected = c.key === avatarColor
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setAvatarColor(c.key)}
                        className={`h-9 w-9 rounded-full ${c.bg} transition ring-4 ${selected ? c.ring + ' ring-offset-2' : 'ring-transparent'}`}
                      >
                        {selected && (
                          <svg className="mx-auto h-4 w-4 text-white" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7 7a1 1 0 01-1.4 0l-3-3a1 1 0 111.4-1.4L9 11.6l6.3-6.3a1 1 0 011.4 0z" clipRule="evenodd" />
                          </svg>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 显示名称 */}
              <div>
                <label className="text-sm font-medium text-gray-700">显示名称</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="怎么称呼你"
                  className="mt-2 w-full rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm outline-none transition placeholder:text-gray-300 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              {/* 个人简介 */}
              <div>
                <label className="text-sm font-medium text-gray-700">个人简介（选填）</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value.slice(0, 120))}
                  placeholder="简单介绍一下你自己"
                  rows={4}
                  className="mt-2 w-full resize-none rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm outline-none transition placeholder:text-gray-300 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <div className="mt-1 text-right text-xs text-gray-400">{bio.length} / 120</div>
              </div>
            </div>
          </div>

          {/* 使用偏好卡片 */}
          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="px-6 py-5">
              <h3 className="text-base font-semibold text-gray-900">使用偏好</h3>
            </div>
            <div className="px-6 pb-6">
              <div className="flex items-center gap-4 rounded-xl border border-gray-100 bg-gray-50/60 px-4 py-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.8 4.2L12 9l2.2-4.8M14 10l5.5.5-4.7 3.4 1.8 5.4-4.6-2.8-4.6 2.8 1.8-5.4L4.5 10.5 10 10l4 0z" />
                  </svg>
                </div>
                <div className="flex-1">
                  <div className="text-sm font-medium text-gray-900">显示 AI 知识助手</div>
                  <div className="mt-0.5 text-xs text-gray-500">在总览右下角显示机器人入口。</div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAiAssistant((v) => !v)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${showAiAssistant ? 'bg-blue-600' : 'bg-gray-300'}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${showAiAssistant ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 右栏：资料预览 */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-2xl border border-blue-100 bg-gradient-to-b from-blue-50/60 to-white shadow-sm">
            <div className="border-b border-blue-100/60 px-5 py-4">
              <h3 className="text-sm font-semibold text-blue-900">资料预览</h3>
            </div>
            <div className="px-5 py-5">
              <div className={`flex h-16 w-16 items-center justify-center rounded-2xl ${avatarBg} text-2xl font-bold text-white`}>
                {avatarInitial}
              </div>
              <div className="mt-4 text-base font-semibold text-gray-900">{displayName}</div>
              <div className="mt-1 text-xs text-gray-400">{bio.trim() || '还没有填写个人简介。'}</div>
            </div>
          </div>
        </div>
      </div>

      {/* 底部操作栏 */}
      <div className="flex items-center justify-between border-t border-gray-200 pt-5">
        <p className="text-xs text-gray-400">设置已保存到本地</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={discard}
            disabled={saving || !isDirty}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            放弃修改
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || !isDirty}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? '保存中…' : '保存更改'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ============ 管理中心视图 ============
function AdminView({ user, notify, onNavigate, onWorkspacesChanged, onCategoriesChanged, onWorkspaceDeleted, onTemplateApplied, initialTab = null }) {
  const { currentPlatform, currentWorkspace, setCurrentPlatform, workspaces: globalWorkspaces } = usePlatform()
  const confirm = useConfirm()
  const myMenus = Array.isArray(user?.menus) ? user.menus : null
  const canWorkspace = !myMenus || myMenus.includes('workspace_management')
  const canCategory = !myMenus || myMenus.includes('category_management')
  const [tab, setTab] = useState(initialTab || (canWorkspace ? 'workspace' : 'category')) // workspace / category
  useEffect(() => {
    if (initialTab) setTab(initialTab)
  }, [initialTab])
  useEffect(() => {
    if (tab === 'workspace' && !canWorkspace && canCategory) setTab('category')
    if (tab === 'category' && !canCategory && canWorkspace) setTab('workspace')
  }, [tab, canWorkspace, canCategory])

  // 工作空间列表：只读全局 globalWorkspaces，不再单独 useState / 单独 fetch。
  // 全局状态由 App 在登录/切端/增删工作空间时统一刷新，保证管理中心列表与侧边栏下拉同源。
  const workspaces = globalWorkspaces || []

  // ---- 分类数据 ----
  const [categories, setCategories] = useState([])
  const [catLoading, setCatLoading] = useState(false)

  // ---- 大盘统计（跨端汇总） ----
  const [dashboard, setDashboard] = useState(null)
  // 「工作空间概况」区块的查看端：仅影响该区块的统计，不切换全局 currentPlatform（不影响左侧导航）
  const [dashPlatform, setDashPlatform] = useState(currentPlatform)

  const loadDashboard = async () => {
    // 防御：当前没有激活工作空间时，不再发起任何 kb_stage_resources / kb_topics / kb_articles 统计请求，
    // 直接把「工作空间概况」归零，杜绝删除空间后残留的幽灵统计。
    if (!currentWorkspace) {
      setDashboard({ workspaceCount: 0, categoryCount: 0, resourceCount: 0, articleCount: 0, topicCount: 0 })
      return
    }
    try {
      // 传入 dashPlatform：resource/article/topic 三项按所选端过滤；
      // workspace/category 保持账号级（跨端总数），由「账号概况」区块展示
      const data = await fetchGlobalDashboard(dashPlatform)
      setDashboard(data)
    } catch (e) {
      console.warn('[loadDashboard]', e?.message)
    }
  }

  const loadCategories = async () => {
    setCatLoading(true)
    try {
      const rows = await fetchCategories(currentWorkspace?.id, currentPlatform)
      setCategories(rows || [])
    } catch (e) {
      notify?.(`加载分类失败：${e.message}`)
    } finally {
      setCatLoading(false)
    }
  }

  // 首次挂载：直接拉一次大盘（工作空间列表来自全局，无需再 fetch）
  useEffect(() => {
    loadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 强制清空：激活工作空间消失时，立即把「工作空间概况」归零。
  // 动态删除最后一个空间后，闭包内可能仍持旧的 currentWorkspace，这里兜底对齐为 0。
  useEffect(() => {
    if (!currentWorkspace) {
      setDashboard({ workspaceCount: 0, categoryCount: 0, resourceCount: 0, articleCount: 0, topicCount: 0 })
      return
    }
    // 激活工作空间就绪后，重新拉取「账号概况 / 工作空间概况」，补上此前因 currentWorkspace 为空而归零的计数。
    loadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace])

  // 「工作空间概况」查看端切换 / 全局激活端变化时同步重拉大盘
  useEffect(() => {
    loadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashPlatform])

  // 全局激活端变化时，把查看端默认对齐到新激活端（用户未手动选过则跟随）
  // 切换工作空间时立即触发一次 loadDashboard()，确保管理中心「账号概况 / 工作空间概况」马上刷新。
  useEffect(() => {
    setDashPlatform(currentPlatform)
    loadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPlatform])

  useEffect(() => {
    if (tab === 'category') loadCategories()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, currentPlatform])

  // ---- 工作空间编辑弹窗 ----
  const [wsEdit, setWsEdit] = useState(null) // null / { id?, platform, name, ..., checklistName, checklistMode, p0Enabled }
  const [wsSaving, setWsSaving] = useState(false)

  // ---- 套用模板（同步修改空间名称与检查项配置；已有内容时先提示清空替换） ----
  const [tplTarget, setTplTarget] = useState(null) // 目标工作空间 row
  const [tplBusy, setTplBusy] = useState(false)
  const [tplReplacePrompt, setTplReplacePrompt] = useState(null) // { templateId, template, target, counts }

  const countTargetContent = async (target) => {
    const assets = await countWorkspaceAssets(target.platform)
    let categoryCount = 0
    try {
      const cats = await fetchCategories(target.id, target.platform)
      categoryCount = Array.isArray(cats) ? cats.length : 0
    } catch {}
    let p0Count = 0
    try {
      const p0 = loadP0Checklist(user?.id, target.platform)
      p0Count = (p0?.groups?.length || 0) + (p0?.customItems?.length || 0)
    } catch {}
    const nodeCount = assets?.nodeCount || 0
    const articleCount = assets?.articleCount || 0
    const resourceCount = assets?.resourceCount || 0
    return {
      nodeCount,
      articleCount,
      resourceCount,
      categoryCount,
      p0Count,
      total: nodeCount + articleCount + resourceCount + categoryCount + p0Count,
    }
  }

  // 执行套用：replace=true 时先清空旧内容与本地检查项；随后写入模板并同步工作空间名称/检查项配置
  const executeTemplateApply = async (templateId, target, replace) => {
    const template = getKbTemplate(templateId)
    if (!template || template.isBlank) throw new Error('未找到可用模板')
    const nextName = template.workspacePreset?.name || `${template.name}知识库`
    const p0Enabled = isTemplateP0Enabled(templateId)
    const checklistName = template.checklistName || null
    const checklistMode = template.checklistMode || 'general'
    if (replace) {
      await clearWorkspaceContent(target.id, target.platform)
      clearP0Checklist(user?.id, target.platform)
    }
    const nextWorkspace = {
      ...target,
      name: nextName,
      p0_enabled: p0Enabled,
      checklist_name: checklistName,
      checklist_mode: checklistMode,
    }
    const { template: appliedTpl, summary } = await applyKbTemplate({
      templateId,
      workspace: nextWorkspace,
      includeP0: p0Enabled,
      action: 'apply',
    })
    await updateWorkspace(target.id, {
      name: nextName,
      p0Enabled,
      checklistName,
      checklistMode,
    })
    notify?.(buildTemplateResultMessage({
      templateName: appliedTpl?.name,
      checklistName: appliedTpl?.checklistName,
      summary,
    }))
    const treeStore = useTreeStore.getState()
    treeStore.invalidateTreeCache(target.platform)
    treeStore.invalidateTreeCache(`${target.platform}:${target.id}`)
    await onWorkspacesChanged?.()
    const isCurrent = currentWorkspace?.id === target.id
    if (isCurrent) {
      await treeStore.loadTree(target.platform, target.id).catch(() => [])
      await loadCategories()
      await loadDashboard()
    }
    onTemplateApplied?.(target.platform)
    setTplTarget(null)
  }

  const handleApplyTemplate = async (templateId) => {
    if (!tplTarget || tplBusy || !templateId) return
    const template = getKbTemplate(templateId)
    if (!template || template.isBlank) {
      notify?.('未找到可用模板')
      return
    }
    setTplBusy(true)
    try {
      const counts = await countTargetContent(tplTarget)
      if (counts.total > 0) {
        setTplReplacePrompt({ templateId, template, target: tplTarget, counts })
        return
      }
      await executeTemplateApply(templateId, tplTarget, false)
    } catch (e) {
      notify?.(`套用模板失败：${e.message}`)
    } finally {
      setTplBusy(false)
    }
  }

  const confirmReplaceTemplate = async () => {
    if (!tplReplacePrompt || tplBusy) return
    const { templateId, target } = tplReplacePrompt
    setTplBusy(true)
    try {
      await executeTemplateApply(templateId, target, true)
      setTplReplacePrompt(null)
    } catch (e) {
      notify?.(`套用模板失败：${e.message}`)
    } finally {
      setTplBusy(false)
    }
  }

  const saveWorkspace = async () => {
    if (!wsEdit?.platform || !wsEdit?.name) {
      notify?.('请填写端标识和名称')
      return
    }
    if (Array.from(String(wsEdit.checklistName || '').trim()).length > CHECKLIST_NAME_MAX) {
      notify?.(`检查项名称不能超过 ${CHECKLIST_NAME_MAX} 个字`)
      return
    }
    const payload = {
      ...wsEdit,
      checklistName: normalizeChecklistName(wsEdit.checklistName) || null,
      checklistMode: wsEdit.checklistMode || 'general',
    }
    setWsSaving(true)
    try {
      if (wsEdit.id) {
        await updateWorkspace(wsEdit.id, payload)
        notify?.('工作空间已更新')
      } else {
        const created = await insertWorkspace(payload)
        notify?.('工作空间已新增')
        // 新增后自动切换到新工作空间，让左上角下拉与当前内容立即对应
        setCurrentPlatform(created?.platform || wsEdit.platform, created?.id)
      }
      setWsEdit(null)
      onWorkspacesChanged?.() // 同步刷新侧边栏下拉 + 全局工作空间列表
      loadDashboard()
    } catch (e) {
      notify?.(`保存失败：${e.message}`)
    } finally {
      setWsSaving(false)
    }
  }

  // ---- 删除工作空间（查资产 → 分级确认 → 删除） ----
  const [deleteTarget, setDeleteTarget] = useState(null) // 待删除的工作空间 row
  const [deleteCounts, setDeleteCounts] = useState(null) // { nodeCount, articleCount, resourceCount } | null（查询中）
  const [deleteLoading, setDeleteLoading] = useState(false) // 查资产中
  const [deleteDeleting, setDeleteDeleting] = useState(false) // 真正删除中
  const [deleteAckChecked, setDeleteAckChecked] = useState(false) // 极度防误触：勾选确认
  const [deleteTyped, setDeleteTyped] = useState('') // 极度防误触：输入「确认删除」

  // 前置检查：点击删除后先静默查资产，再决定弹普通确认还是高危红色警告
  const openDeleteDialog = async (row) => {
    setDeleteTarget(row)
    setDeleteCounts(null)
    setDeleteLoading(true)
    setDeleteDeleting(false)
    setDeleteAckChecked(false)
    setDeleteTyped('')
    try {
      const counts = await countWorkspaceAssets(row.platform)
      setDeleteCounts(counts)
    } catch (e) {
      // 查资产失败：按「空空间」降级为普通确认，不阻塞删除
      setDeleteCounts({ nodeCount: 0, articleCount: 0, resourceCount: 0 })
    } finally {
      setDeleteLoading(false)
    }
  }

  const confirmDeleteWorkspace = async () => {
    if (!deleteTarget || deleteDeleting) return
    setDeleteDeleting(true)
    try {
      await deleteWorkspace(deleteTarget.id, deleteTarget.platform)
      notify?.('工作空间已删除')
      const deletedPlatform = deleteTarget.platform
      setDeleteTarget(null)
      // 删除成功后：强制清空全局状态 + 切断子路由 + 全屏锁（内部已刷新全局工作空间列表）
      await onWorkspaceDeleted?.(deletedPlatform, deleteTarget.id)
      // 无论删除的是否为当前激活端，都刷新管理中心大盘。
      // 工作空间列表已由全局 globalWorkspaces 驱动（onWorkspaceDeleted 内部已刷新全局），无需再单独 loadWorkspaces。
      loadDashboard()
    } catch (e) {
      notify?.(`删除失败：${e.message}`)
    } finally {
      setDeleteDeleting(false)
    }
  }

  // ---- 分类编辑弹窗 ----
  const [catEdit, setCatEdit] = useState(null)
  const [catSaving, setCatSaving] = useState(false)

  const saveCategory = async () => {
    if (!catEdit?.name) {
      notify?.('请填写分类名')
      return
    }
    // 新增分类时必须有真实工作空间：workspace_id 是 kb_categories 的外键，
    // 为 null/undefined 会触发 kb_categories_workspace_id_fkey 报错，先拦截并提示。
    if (!catEdit.id && !currentWorkspace?.id) {
      notify?.('请先创建或选择一个工作空间，然后再添加分类。')
      return
    }
    setCatSaving(true)
    try {
      if (catEdit.id) {
        await updateCategory(catEdit.id, catEdit)
        notify?.('分类已更新')
      } else {
        // 强制用当前真实工作空间 id，杜绝 null/undefined 进库
        await insertCategory({ ...catEdit, platform: currentPlatform, workspaceId: currentWorkspace.id })
        notify?.('分类已新增')
      }
      setCatEdit(null)
      loadCategories()
      onCategoriesChanged?.()
    } catch (e) {
      notify?.(`保存失败：${e.message}`)
    } finally {
      setCatSaving(false)
    }
  }

  const removeCategory = async (row) => {
    const catOk = await confirm({
      title: `确定删除分类「${row.name}」？`,
      desc: '已上传的文件不会自动删除。',
      confirmText: '删除',
      variant: 'danger',
    })
    if (!catOk) return
    try {
      await deleteCategory(row.id)
      notify?.('分类已删除')
      loadCategories()
      onCategoriesChanged?.()
    } catch (e) {
      notify?.(`删除失败：${e.message}`)
    }
  }

  return (
    <section className="mt-2">
      {/* 数据概览：账号概况（跨端） + 工作空间概况（按所选端） */}
      <div className="mt-6 rounded-2xl border border-gray-200 bg-white shadow-sm">
        {/* 账号概况：账号级，跨所有端汇总 */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-100 px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-slate-300" />
              <h3 className="text-base font-semibold text-gray-900">账号概况</h3>
            </div>
            <p className="mt-1 text-xs text-gray-400">跨所有端的账号级配置汇总</p>
          </div>
          <div className="flex items-center gap-8">
            <div className="text-right">
              <div className="text-xs text-gray-400">工作空间</div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {dashboard?.workspaceCount != null ? dashboard.workspaceCount : '—'}
                <span className="ml-1 text-xs font-normal text-gray-400">个</span>
              </div>
            </div>
            <div className="h-10 w-px bg-gray-100" />
            <div className="text-right">
              <div className="text-xs text-gray-400">表单分类</div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {dashboard?.categoryCount != null ? dashboard.categoryCount : '—'}
                <span className="ml-1 text-xs font-normal text-gray-400">类</span>
              </div>
            </div>
          </div>
        </div>

        {/* 工作空间概况：仅按所选端统计，切换不影响左侧导航 */}
        <div className="px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                <h3 className="text-base font-semibold text-gray-900">工作空间概况</h3>
              </div>
              <p className="mt-1 text-xs text-gray-400">以下内容仅统计所选空间，切换不影响左侧导航。</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400">查看空间</span>
              <select
                value={workspaces.length ? dashPlatform : ''}
                onChange={(e) => setDashPlatform(e.target.value)}
                disabled={workspaces.length === 0}
                className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 outline-none transition hover:border-gray-300 focus:border-blue-400 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400"
              >
                {workspaces.length === 0 ? (
                  <option value="">暂无</option>
                ) : (
                  workspaces.map((ws) => (
                    <option key={ws.platform} value={ws.platform}>
                      {ws.name || `${ws.platform}知识库`}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              { label: 'MD 文件', value: dashboard?.resourceCount, unit: '个文件', foot: '当前空间已上传的配套文件', badge: '01', badgeBg: 'bg-blue-50 text-blue-600' },
              { label: '正文文章', value: dashboard?.articleCount, unit: '篇文章', foot: '按阶段目录汇总', badge: '02', badgeBg: 'bg-indigo-50 text-indigo-600' },
              { label: '专题目录', value: dashboard?.topicCount, unit: '个专题', foot: '按阶段目录汇总', badge: '03', badgeBg: 'bg-emerald-50 text-emerald-600' },
            ].map((c) => (
              <div key={c.label} className="rounded-xl border border-gray-200 bg-gray-50/40 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-500">{c.label}</span>
                  <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${c.badgeBg}`}>{c.badge}</span>
                </div>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-gray-900">{c.value != null ? c.value : '—'}</span>
                  <span className="text-xs text-gray-400">{c.unit}</span>
                </div>
                <p className="mt-2 text-xs text-gray-400">{c.foot}</p>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs text-gray-400">文件数沿用内置库的展示统计；文章和专题按内置目录汇总。新增个人空间目前为空，表单分类为账号级配置。</p>
        </div>
      </div>

      {/* Tab 切换 */}
      <div className="mt-5 flex gap-1 border-b border-gray-200">
        {[
          { key: 'workspace', label: '工作空间管理', allowed: canWorkspace },
          { key: 'category', label: '表单分类管理', allowed: canCategory },
        ].filter((t) => t.allowed).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`relative px-4 py-2.5 text-sm font-medium transition ${
              tab === t.key ? 'text-blue-600' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {t.label}
            {tab === t.key && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600" />}
          </button>
        ))}
      </div>

      {/* ===== 工作空间管理 ===== */}
      {tab === 'workspace' && (
        <div className="mt-6">
          {/* 访客模式提示条 */}
          {!user && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-5 py-4">
              <p className="text-sm text-gray-600">当前为访客模式，可以查看内置配置。请使用右上角 "登录 / 注册" 后新增或修改个人配置。</p>
            </div>
          )}

          <div className="mt-5 flex items-end justify-between">
            <div>
              <h3 className="text-base font-semibold text-gray-900">工作空间</h3>
              <p className="mt-1 text-xs text-gray-400">共 {workspaces.length} 个端</p>
            </div>
            <button
              onClick={() => setWsEdit({ platform: '', name: '', description: '', icon: '知', color: '#2563eb', sortOrder: 99, p0Enabled: false, checklistName: '', checklistMode: 'general' })}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              + 新增空间
            </button>
          </div>
          <p className="mt-2 text-xs text-gray-400">内置 B/C 端保留原有内容；新增的端从空目录开始。</p>

          {globalWorkspaces === undefined ? (
            <div className="flex min-h-[50vh] items-center justify-center">
              <LoadingDots compact />
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white">
              {workspaces.map((ws, idx) => (
                <div
                  key={ws.id}
                  className={`flex items-center justify-between px-5 py-4 ${idx > 0 ? 'border-t border-gray-100' : ''}`}
                >
                  <div className="flex items-center gap-4">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold"
                      style={{ backgroundColor: `${ws.color || '#2563eb'}14`, color: ws.color || '#2563eb' }}
                    >
                      {Array.from(ws.icon || '').slice(0, 1).join('') || (ws.platform || '知').charAt(0)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[15px] font-semibold text-gray-900">{ws.name}</span>
                        {ws.is_default && (
                          <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-500">内置</span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-gray-400">{ws.description || '面向企业产品全流程'}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {currentWorkspace?.id !== ws.id ? (
                      <button
                        onClick={() => setCurrentPlatform(ws.platform, ws.id)}
                        className="rounded-lg border border-blue-200 px-4 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                      >
                        启用
                      </button>
                    ) : (
                      <span className="rounded-lg border border-blue-100 bg-blue-50 px-4 py-2 text-xs font-medium text-blue-600">
                        使用中
                      </span>
                    )}
                    <button
                      onClick={() => setWsEdit({ id: ws.id, platform: ws.platform, name: ws.name, description: ws.description, icon: ws.icon, color: ws.color, sortOrder: ws.sort_order, isActive: ws.is_active, is_default: ws.is_default, p0Enabled: resolveWorkspaceP0Enabled(ws, { userId: user?.id }), checklistName: ws.checklist_name || '', checklistMode: resolveChecklistMode(ws, { userId: user?.id }) })}
                      className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                    >
                      编辑
                    </button>
                    <button
                      onClick={() => setTplTarget(ws)}
                      className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-medium text-gray-600 transition hover:bg-gray-50"
                    >
                      套用模板
                    </button>
                    {!ws.is_default && (
                      <button
                        onClick={() => openDeleteDialog(ws)}
                        className="rounded-lg border border-red-200 px-4 py-2 text-xs font-medium text-red-500 transition hover:bg-red-50"
                      >
                        删除
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {workspaces.length === 0 && (
                <div className="px-5 py-12 text-center">
                  <p className="text-sm font-medium text-gray-500">当前还没有任何工作空间</p>
                  <p className="mt-1 text-xs text-gray-400">请先点击右上角「+ 新增端」创建第一个端（B端 / C端 / 小程序端），之后即可在该端下配置分类与上传资源。</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===== 表单分类管理 ===== */}
      {tab === 'category' && (
        <div className="mt-6">
          <div className="flex items-end justify-between">
            <div>
              <h3 className="text-base font-semibold text-gray-900">表单分类</h3>
              <p className="mt-1 text-xs text-gray-400">当前端：{currentPlatform} · 共 {categories.length} 个分类</p>
            </div>
            <button
              disabled={!currentWorkspace?.id}
              title={currentWorkspace?.id ? '' : '请先创建或选择一个工作空间'}
              onClick={() => setCatEdit({ name: '', description: '', icon: '📁', color: '#eff6ff', sortOrder: 99, isActive: true })}
              className={
                currentWorkspace?.id
                  ? 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700'
                  : 'cursor-not-allowed rounded-lg bg-gray-200 px-4 py-2 text-sm font-medium text-gray-400'
              }
            >
              + 新增分类
            </button>
          </div>

          {catLoading ? (
            <div className="flex min-h-[50vh] items-center justify-center">
              <LoadingDots compact />
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">图标</th>
                    <th className="px-4 py-2.5 font-medium">分类名</th>
                    <th className="px-4 py-2.5 font-medium">描述</th>
                    <th className="px-4 py-2.5 font-medium">排序</th>
                    <th className="px-4 py-2.5 font-medium">状态</th>
                    <th className="px-4 py-2.5 font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {categories.map((c) => (
                    <tr key={c.id} className="text-gray-700">
                      <td className="px-4 py-3">
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-base"
                          style={{ backgroundColor: c.color || '#eff6ff' }}
                        >
                          {Array.from(c.icon || '').slice(0, 1).join('') || '📁'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium">{c.name}</td>
                      <td className="px-4 py-3 text-xs text-gray-500">{c.description || '-'}</td>
                      <td className="px-4 py-3 text-xs text-gray-400">{c.sort_order}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] ${c.is_active ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-400'}`}>
                          {c.is_active ? '启用中' : '已停用'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setCatEdit({ id: c.id, platform: c.platform, name: c.name, description: c.description, icon: c.icon, color: c.color, sortOrder: c.sort_order, isActive: c.is_active })}
                          className="mr-2 rounded-md border border-gray-200 px-2.5 py-1 text-xs text-gray-600 transition hover:bg-gray-50"
                        >
                          编辑
                        </button>
                        <button
                          onClick={() => removeCategory(c)}
                          className="rounded-md border border-red-100 px-2.5 py-1 text-xs text-red-500 transition hover:bg-red-50"
                        >
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                  {categories.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-gray-400">
                        暂无分类
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===== 工作空间编辑弹窗 ===== */}
      {wsEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => !wsSaving && setWsEdit(null)}>
          <div className="max-h-[90vh] w-[440px] overflow-y-auto rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">{wsEdit.id ? '编辑工作空间' : '新增工作空间'}</h3>
            <div className="mt-4 space-y-3">
              <div className="text-xs font-semibold text-gray-700">基础信息</div>
              <div>
                <label className="text-xs text-gray-500">平台标识（如 B端 / C端 / 小程序端）</label>
                <input
                  value={wsEdit.platform || ''}
                  onChange={(e) => setWsEdit({ ...wsEdit, platform: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  disabled={!!wsEdit.id}
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">显示名</label>
                <input
                  value={wsEdit.name || ''}
                  onChange={(e) => setWsEdit({ ...wsEdit, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">描述</label>
                <textarea
                  value={wsEdit.description || ''}
                  onChange={(e) => setWsEdit({ ...wsEdit, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  rows={2}
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-xs text-gray-500">图标</label>
                  <input
                    value={wsEdit.icon || ''}
                    onChange={(e) => setWsEdit({ ...wsEdit, icon: e.target.value })}
                    maxLength={16}
                    className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-xs text-gray-500">主题色</label>
                  <input
                    type="color"
                    value={wsEdit.color || '#2563eb'}
                    onChange={(e) => setWsEdit({ ...wsEdit, color: e.target.value })}
                    className="mt-1 h-[38px] w-full cursor-pointer rounded-lg border border-gray-200"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-500">
                <input
                  type="checkbox"
                  checked={!!wsEdit.isActive}
                  onChange={(e) => setWsEdit({ ...wsEdit, isActive: e.target.checked })}
                />
                启用
              </label>

              {/* ===== 检查项设置：仅改显示名称与启停，不动底层检查项数据 ===== */}
              <div className="!mt-5 border-t border-gray-100 pt-4">
                <div className="text-xs font-semibold text-gray-700">检查项设置</div>
              </div>
              <label className="flex items-start gap-2 text-xs text-gray-500">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!!wsEdit.p0Enabled}
                  onChange={(e) => setWsEdit({ ...wsEdit, p0Enabled: e.target.checked })}
                />
                <span>
                  启用检查项
                  <span className="mt-0.5 block text-[11px] text-gray-400">关闭后左侧导航隐藏入口，直接访问将提示未启用；已有检查项数据保留，重新开启后恢复。</span>
                </span>
              </label>
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs text-gray-500">显示名称</label>
                  <span className="text-[11px] text-gray-400 tabular-nums">
                    {Array.from(String(wsEdit.checklistName || '').trim()).length}/{CHECKLIST_NAME_MAX}
                  </span>
                </div>
                <input
                  value={wsEdit.checklistName || ''}
                  onChange={(e) => setWsEdit({ ...wsEdit, checklistName: e.target.value })}
                  maxLength={CHECKLIST_NAME_MAX}
                  placeholder={`留空回退默认：${DEFAULT_CHECKLIST_NAMES[wsEdit.checklistMode] || DEFAULT_CHECKLIST_NAMES.general}`}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-gray-400">仅修改显示名称与启停，不影响已有模块、勾选、进度与自动汇入。</p>
                  <button
                    type="button"
                    onClick={() => {
                      const defaultMode = getTemplateDefaultChecklistMode(wsEdit)
                      const defaultName = getTemplateDefaultChecklistName(wsEdit)
                      setWsEdit({ ...wsEdit, checklistName: '', checklistMode: defaultMode })
                      notify?.(`已重置为模板默认名称：${defaultName}`)
                    }}
                    className="shrink-0 whitespace-nowrap text-[11px] font-medium text-blue-600 transition hover:text-blue-700"
                  >
                    重置为模板默认名称
                  </button>
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setWsEdit(null)}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={saveWorkspace}
                disabled={wsSaving}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {wsSaving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 分类编辑弹窗 ===== */}
      {catEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => !catSaving && setCatEdit(null)}>
          <div className="w-[420px] rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">{catEdit.id ? '编辑分类' : '新增分类'}</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs text-gray-500">分类名</label>
                <input
                  value={catEdit.name || ''}
                  onChange={(e) => setCatEdit({ ...catEdit, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">描述</label>
                <textarea
                  value={catEdit.description || ''}
                  onChange={(e) => setCatEdit({ ...catEdit, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  rows={2}
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-xs text-gray-500">图标</label>
                  <input
                    value={catEdit.icon || ''}
                    onChange={(e) => setCatEdit({ ...catEdit, icon: e.target.value })}
                    maxLength={16}
                    className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-xs text-gray-500">色块背景</label>
                  <input
                    type="color"
                    value={catEdit.color || '#eff6ff'}
                    onChange={(e) => setCatEdit({ ...catEdit, color: e.target.value })}
                    className="mt-1 h-[38px] w-full cursor-pointer rounded-lg border border-gray-200"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-500">
                <input
                  type="checkbox"
                  checked={!!catEdit.isActive}
                  onChange={(e) => setCatEdit({ ...catEdit, isActive: e.target.checked })}
                />
                启用
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setCatEdit(null)}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={saveCategory}
                disabled={catSaving}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {catSaving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 删除工作空间确认弹窗（查资产 → 分级确认） ===== */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30" onClick={() => !deleteDeleting && !deleteLoading && setDeleteTarget(null)}>
          <div className="w-[420px] rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            {deleteLoading ? (
              <div className="flex flex-col items-center py-8 text-gray-500">
                <LoadingDots compact />
                <p className="mt-3 text-sm">正在检查该知识库下的数据…</p>
              </div>
            ) : deleteCounts && (deleteCounts.nodeCount + deleteCounts.articleCount + deleteCounts.resourceCount) === 0 ? (
              <>
                <h3 className="text-base font-semibold text-gray-900">确定要删除工作空间吗？</h3>
                <p className="mt-2 text-sm text-gray-500">「{deleteTarget.name}」下暂无任何数据，删除后不可恢复。</p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    onClick={() => setDeleteTarget(null)}
                    disabled={deleteDeleting}
                    className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    onClick={confirmDeleteWorkspace}
                    disabled={deleteDeleting}
                    className="rounded-lg bg-red-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-600 disabled:opacity-50"
                  >
                    {deleteDeleting ? '删除中...' : '确认删除'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-50 text-base">⚠️</span>
                  <h3 className="text-base font-bold text-red-600">危险操作</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-gray-700">
                  该知识库下包含 <span className="font-semibold">{deleteCounts.nodeCount}</span> 个目录、
                  <span className="font-semibold">{deleteCounts.articleCount}</span> 篇文章和
                  <span className="font-semibold">{deleteCounts.resourceCount}</span> 个附件。
                  删除后，这些数据将被移入回收站，请谨慎操作。
                </p>
                {deleteCounts.resourceCount > 10 && (
                  <div className="mt-4 space-y-3 rounded-lg border border-red-100 bg-red-50/60 p-3">
                    <label className="flex items-center gap-2 text-xs text-red-700">
                      <input
                        type="checkbox"
                        checked={deleteAckChecked}
                        onChange={(e) => setDeleteAckChecked(e.target.checked)}
                      />
                      我已知晓风险
                    </label>
                    <input
                      value={deleteTyped}
                      onChange={(e) => setDeleteTyped(e.target.value)}
                      placeholder="输入「确认删除」四个字"
                      className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-400"
                    />
                  </div>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    onClick={() => setDeleteTarget(null)}
                    disabled={deleteDeleting}
                    className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    onClick={confirmDeleteWorkspace}
                    disabled={deleteDeleting || (deleteCounts.resourceCount > 10 && !(deleteAckChecked || deleteTyped.trim() === '确认删除'))}
                    className="rounded-lg bg-red-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {deleteDeleting ? '删除中...' : '确认删除'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===== 套用模板弹窗 ===== */}
      <TemplatePickerModal
        open={!!tplTarget}
        mode="supplement"
        workspace={tplTarget}
        busy={tplBusy}
        onClose={() => !tplBusy && setTplTarget(null)}
        onApply={handleApplyTemplate}
      />

      {/* ===== 套用模板前已有内容的替换确认弹窗 ===== */}
      {tplReplacePrompt && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          onClick={() => !tplBusy && setTplReplacePrompt(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-500">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                  <path d="M12 9v4" />
                  <circle cx="12" cy="16.5" r="0.7" fill="currentColor" />
                  <path d="M10.3 4.2L2.8 17a1.8 1.8 0 0 0 1.6 2.7h15.2a1.8 1.8 0 0 0 1.6-2.7L13.7 4.2a1.9 1.9 0 0 0-3.4 0z" />
                </svg>
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-gray-900">
                  替换为「{tplReplacePrompt.template?.name}」模板？
                </h3>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  工作空间「{tplReplacePrompt.target?.name}」中已有
                  {[
                    tplReplacePrompt.counts.nodeCount > 0 && `${tplReplacePrompt.counts.nodeCount} 个目录`,
                    tplReplacePrompt.counts.articleCount > 0 && `${tplReplacePrompt.counts.articleCount} 篇文章`,
                    tplReplacePrompt.counts.resourceCount > 0 && `${tplReplacePrompt.counts.resourceCount} 个资源`,
                    tplReplacePrompt.counts.categoryCount > 0 && `${tplReplacePrompt.counts.categoryCount} 个分类`,
                    tplReplacePrompt.counts.p0Count > 0 && `${tplReplacePrompt.counts.p0Count} 个检查项`,
                  ].filter(Boolean).join('、')}。
                </p>
                <p className="mt-2 text-sm leading-6 text-red-600">
                  继续套用将清空现有目录、文章、资源、分类、专题与检查项数据，并替换为新模板内容，当前数据会丢失且无法恢复。
                </p>
                <p className="mt-2 text-xs leading-5 text-gray-500">
                  工作空间名称也会同步改为「{tplReplacePrompt.template?.workspacePreset?.name || `${tplReplacePrompt.template?.name}知识库`}」，检查项配置将采用新模板默认值。
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTplReplacePrompt(null)}
                disabled={tplBusy}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={confirmReplaceTemplate}
                disabled={tplBusy}
                className="rounded-lg bg-red-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {tplBusy ? '替换中...' : '清空并替换为新模板'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

// ============ 无权限占位视图 ============
function NoPermissionView({ onNavigate }) {
  return (
    <section className="mt-2">
      <div className="rounded-2xl border border-gray-200 bg-white py-10 shadow-sm">
        <PageState
          type="empty"
          title="无权限访问"
          description="当前账号没有访问该页面的权限，请联系系统管理员开通对应菜单。"
        />
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => onNavigate?.('overview')}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
          >
            返回总览
          </button>
        </div>
      </div>
    </section>
  )
}

// ============ 菜单权限管理视图（仅系统管理员） ============
function MenuPermissionsView({ user, notify, onNavigate, onUserUpdated }) {
  const canManage = Array.isArray(user?.menus)
    ? user.menus.includes('menu_permissions')
    : user?.role === 'super_admin'
  const [config, setConfig] = useState(null)
  const [draft, setDraft] = useState({})
  const [loading, setLoading] = useState(true)
  const [savingRole, setSavingRole] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const data = await adminGetMenuPermissions()
      setConfig(data)
      const next = {}
      for (const r of data.roles || []) next[r.role] = new Set(r.menus || [])
      setDraft(next)
    } catch (e) {
      notify?.(`加载菜单权限失败：${e.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!canManage) {
      setLoading(false)
      return
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage])

  const toggle = (role, key) => {
    const roleCfg = (config?.roles || []).find((r) => r.role === role)
    if (!roleCfg || roleCfg.fixed) return
    setDraft((prev) => {
      const next = new Set(prev[role] || [])
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return { ...prev, [role]: next }
    })
  }

  const saveRole = async (role) => {
    if (savingRole) return
    setSavingRole(role)
    try {
      const menus = [...(draft[role] || [])]
      await adminUpdateRoleMenus(role, menus)
      // 保存后重取当前用户信息（含最新 menus），让侧栏与管理中心入口立即刷新
      try {
        const session = await getCurrentSession()
        if (session?.user) onUserUpdated?.(session.user)
      } catch {}
      notify?.(`已保存「${ROLE_LABELS[role] || role}」的菜单权限，已立即生效`)
      await load()
    } catch (e) {
      notify?.(`保存失败：${e.message}`)
    } finally {
      setSavingRole('')
    }
  }

  if (!canManage) return <NoPermissionView onNavigate={onNavigate} />

  return (
    <section className="mt-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold text-gray-900">菜单权限管理</h2>
          <p className="mt-1 text-sm text-gray-500">配置「模板管理员 / 普通用户」可见的左侧菜单；系统管理员固定拥有全部菜单，不可修改。</p>
        </div>
      </div>

      {loading || !config ? (
        <div className="mt-4 rounded-2xl border border-gray-200 bg-white py-10 shadow-sm">
          <PageState type="loading" />
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="px-4 py-3 font-medium">菜单</th>
                {(config.roles || []).map((r) => (
                  <th key={r.role} className="px-4 py-3 font-medium">
                    {r.label}
                    <div className="mt-0.5 text-[11px] font-normal text-gray-400">
                      {r.fixed ? '固定全部' : '可配置'}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {(config.menuKeys || []).map((key) => (
                <tr key={key}>
                  <td className="px-4 py-3 text-gray-700">{MENU_LABELS[key] || key}</td>
                  {(config.roles || []).map((r) => {
                    const checked = r.fixed ? true : (draft[r.role]?.has(key) || false)
                    return (
                      <td key={r.role} className="px-4 py-3">
                        <label className={`inline-flex items-center gap-2 ${r.fixed ? 'cursor-not-allowed text-gray-400' : 'cursor-pointer text-gray-600'}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={r.fixed}
                            onChange={() => toggle(r.role, key)}
                            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
                          />
                          <span className="text-xs">{checked ? '可见' : '隐藏'}</span>
                        </label>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 px-4 py-3">
            {(config.roles || []).filter((r) => !r.fixed).map((r) => (
              <button
                key={r.role}
                type="button"
                onClick={() => saveRole(r.role)}
                disabled={!!savingRole}
                className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingRole === r.role ? '保存中…' : `保存「${r.label}」`}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

// ============ 系统设置视图（最小占位） ============
function SystemSettingsView({ user, onNavigate }) {
  const role = user?.role || 'user'
  return (
    <section className="mt-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold text-gray-900">系统设置</h2>
          <p className="mt-1 text-sm text-gray-500">系统级参数入口，当前版本仅展示基础信息。</p>
        </div>
      </div>
      <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="text-xs text-gray-400">当前账号</div>
            <div className="mt-1 text-sm font-medium text-gray-900">{user?.email || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-gray-400">当前角色</div>
            <div className="mt-1 text-sm font-medium text-gray-900">{ROLE_LABELS[role] || user?.role_label || '普通用户'}</div>
          </div>
          <div>
            <div className="text-xs text-gray-400">可见菜单数</div>
            <div className="mt-1 text-sm font-medium text-gray-900">{(user?.menus || []).length} / {MENU_ITEMS.length}</div>
          </div>
          <div>
            <div className="text-xs text-gray-400">系统版本</div>
            <div className="mt-1 text-sm font-medium text-gray-900">PO Knowledge Base</div>
          </div>
        </div>
        <p className="mt-4 text-xs text-gray-400">如需调整角色可见菜单，请前往「菜单权限管理」。</p>
      </div>
    </section>
  )
}

// ============ 用户管理视图（仅 role=admin 可见） ============
function AdminUsersView({ user, notify, onNavigate }) {
  const canManage = Array.isArray(user?.menus)
    ? user.menus.includes('user_management')
    : user?.role === 'super_admin' || user?.role === 'admin'
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ email: '', name: '', password: '', role: 'user' })
  // 正在重置密码的用户（独立弹窗处理，避免内联密码框被浏览器当成登录表单自动填充到全局搜索框）
  const [pwdTarget, setPwdTarget] = useState(null)
  const [pwdValue, setPwdValue] = useState('')
  const [pwdConfirm, setPwdConfirm] = useState('')
  const [pwdErr, setPwdErr] = useState('')
  // 待删除用户（二次确认弹窗）
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteErr, setDeleteErr] = useState('')
  // 编辑用户资料（邮箱 / 显示名 / 角色）
  const [editTarget, setEditTarget] = useState(null)
  const [editForm, setEditForm] = useState({ email: '', name: '', role: 'user' })
  const [editErr, setEditErr] = useState('')
  const canEditRole = user?.role === 'super_admin'

  const load = async () => {
    setLoading(true)
    try {
      setUsers(await adminListUsers())
    } catch (e) {
      notify?.(`加载用户失败：${e.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!canManage) {
      setLoading(false)
      return
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage])

  const handleCreate = async () => {
    if (submitting) return
    const email = form.email.trim()
    if (!email) return notify?.('请输入邮箱')
    if (!form.password || form.password.length < 6) return notify?.('初始密码至少需要 6 位')
    setSubmitting(true)
    try {
      await adminCreateUser({
        email,
        password: form.password,
        name: form.name.trim(),
        role: form.role,
      })
      notify?.('账号已创建')
      setForm({ email: '', name: '', password: '', role: 'user' })
      setShowForm(false)
      await load()
    } catch (e) {
      notify?.(`创建失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const openPasswordDialog = (target) => {
    setPwdTarget(target)
    setPwdValue('')
    setPwdConfirm('')
    setPwdErr('')
  }

  const closePasswordDialog = () => {
    if (submitting) return
    setPwdTarget(null)
    setPwdValue('')
    setPwdConfirm('')
    setPwdErr('')
  }

  const handleResetPassword = async () => {
    if (submitting || !pwdTarget) return
    if (!pwdValue) return setPwdErr('请输入新密码')
    if (pwdValue.length < 6) return setPwdErr('新密码至少需要 6 位')
    if (pwdConfirm !== pwdValue) return setPwdErr('两次输入的密码不一致')
    setPwdErr('')
    setSubmitting(true)
    try {
      await adminResetUserPassword(pwdTarget.id, pwdValue)
      notify?.(`已重置 ${pwdTarget.email} 的密码`)
      setPwdTarget(null)
      setPwdValue('')
      setPwdConfirm('')
    } catch (e) {
      setPwdErr(`重置失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleActive = async (target) => {
    if (submitting) return
    const next = !target.is_active
    setSubmitting(true)
    try {
      await adminSetUserActive(target.id, next)
      notify?.(next ? '已启用该账号' : '已停用该账号，其登录状态已失效')
      await load()
    } catch (e) {
      notify?.(`操作失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const openEditDialog = (target) => {
    setEditTarget(target)
    setEditForm({ email: target.email || '', name: target.name || '', role: target.role || 'user' })
    setEditErr('')
  }

  const closeEditDialog = () => {
    if (submitting) return
    setEditTarget(null)
    setEditErr('')
  }

  const handleEditUser = async () => {
    if (submitting || !editTarget) return
    const email = editForm.email.trim()
    if (!email) return setEditErr('请输入邮箱')
    setEditErr('')
    setSubmitting(true)
    try {
      await adminUpdateUser(editTarget.id, {
        email,
        name: editForm.name.trim(),
        role: editForm.role,
      })
      notify?.(`已更新账号 ${email}`)
      setEditTarget(null)
      await load()
    } catch (e) {
      setEditErr(`保存失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const openDeleteDialog = (target) => {
    setDeleteTarget(target)
    setDeleteErr('')
  }

  const closeDeleteDialog = () => {
    if (submitting) return
    setDeleteTarget(null)
    setDeleteErr('')
  }

  const handleDeleteUser = async () => {
    if (submitting || !deleteTarget) return
    setSubmitting(true)
    setDeleteErr('')
    try {
      await adminDeleteUser(deleteTarget.id)
      notify?.(`已删除账号 ${deleteTarget.email}`)
      setDeleteTarget(null)
      await load()
    } catch (e) {
      setDeleteErr(`删除失败：${e.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const fmtTime = (v) => {
    if (!v) return '—'
    const d = new Date(v)
    if (Number.isNaN(d.getTime())) return '—'
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }

  if (!canManage) {
    return (
      <section className="mt-2">
        <PageState type="empty" title="无权访问" description="用户管理仅管理员可见。" />
      </section>
    )
  }

  return (
    <section className="mt-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold text-gray-900">用户管理</h2>
          <p className="mt-1 text-sm text-gray-500">账号由管理员统一预置，公开注册已关闭。</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowForm((v) => !v)}
            className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
          >
            {showForm ? '收起' : '新增用户'}
          </button>
        </div>
      </div>

      {showForm && (
        <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-sm font-medium text-gray-700">邮箱</label>
              <input
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="name@example.com"
                className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">显示名</label>
              <input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="怎么称呼 TA"
                className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">初始密码</label>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="至少 6 位"
                className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">角色</label>
              <select
                value={form.role}
                onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="user">普通用户</option>
                <option value="template_admin">模板管理员</option>
                <option value="super_admin">系统管理员</option>
              </select>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              onClick={() => { setShowForm(false); setForm({ email: '', name: '', password: '', role: 'user' }) }}
              className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50"
            >
              取消
            </button>
            <button
              onClick={handleCreate}
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? '创建中…' : '创建账号'}
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <PageState type="loading" />
        ) : users.length === 0 ? (
          <PageState type="empty" title="暂无账号" description="点击右上角「新增用户」创建第一个账号。" />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="px-4 py-3 font-medium">邮箱</th>
                <th className="px-4 py-3 font-medium">显示名</th>
                <th className="px-4 py-3 font-medium">角色</th>
                <th className="px-4 py-3 font-medium">状态</th>
                <th className="px-4 py-3 font-medium">创建时间</th>
                <th className="px-4 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => (
                <tr key={u.id} className="align-top">
                  <td className="px-4 py-3 text-gray-900">
                    {u.email}
                    {u.id === user?.id && <span className="ml-2 text-[11px] text-blue-600">当前账号</span>}
                  </td>
                  <td className="px-4 py-3 text-gray-600">{u.name || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${
                      u.role === 'super_admin'
                        ? 'bg-blue-50 text-blue-600'
                        : u.role === 'template_admin'
                          ? 'bg-indigo-50 text-indigo-600'
                          : 'bg-gray-100 text-gray-500'
                    }`}>
                      {u.role_label || ROLE_LABELS[u.role] || '普通用户'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${u.is_active ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-400'}`}>
                      {u.is_active ? '启用中' : '已停用'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-500">{fmtTime(u.created_at)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          openEditDialog(u)
                        }}
                        className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          openPasswordDialog(u)
                        }}
                        className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                      >
                        重置密码
                      </button>
                      <button
                        onClick={() => handleToggleActive(u)}
                        disabled={submitting || (u.id === user?.id && u.is_active)}
                        className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {u.is_active ? '停用' : '启用'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          openDeleteDialog(u)
                        }}
                        disabled={submitting || u.id === user?.id}
                        title={u.id === user?.id ? '不能删除当前登录账号' : ''}
                        className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ===== 重置密码弹窗（独立弹窗，不写全局搜索框、不跳搜索结果页） ===== */}
      {pwdTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30"
          onClick={closePasswordDialog}
        >
          <div className="w-[420px] rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">重置密码</h3>
            <p className="mt-1 text-sm text-gray-500">为「{pwdTarget.email}」设置新密码。</p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">新密码</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={pwdValue}
                  onChange={(e) => setPwdValue(e.target.value)}
                  placeholder="至少 6 位"
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">确认密码</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={pwdConfirm}
                  onChange={(e) => setPwdConfirm(e.target.value)}
                  placeholder="再次输入新密码"
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>
            {pwdErr && <p className="mt-3 text-xs text-red-500">{pwdErr}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closePasswordDialog}
                disabled={submitting}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleResetPassword}
                disabled={submitting}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? '重置中…' : '确认重置'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 编辑用户资料弹窗 ===== */}
      {editTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30"
          onClick={closeEditDialog}
        >
          <div className="w-[420px] rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">编辑用户</h3>
            <p className="mt-1 text-sm text-gray-500">修改「{editTarget.email}」的账号资料。</p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">邮箱</label>
                <input
                  value={editForm.email}
                  onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="name@example.com"
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">显示名</label>
                <input
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="怎么称呼 TA"
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">角色</label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))}
                  disabled={!canEditRole || editTarget.id === user?.id}
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <option value="user">普通用户</option>
                  <option value="template_admin">模板管理员</option>
                  <option value="super_admin">系统管理员</option>
                </select>
                {(!canEditRole || editTarget.id === user?.id) && (
                  <p className="mt-1 text-xs text-gray-400">
                    {editTarget.id === user?.id ? '不能修改当前登录账号的角色' : '仅系统管理员可修改角色'}
                  </p>
                )}
              </div>
            </div>
            {editErr && <p className="mt-3 text-xs text-red-500">{editErr}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeEditDialog}
                disabled={submitting}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleEditUser}
                disabled={submitting}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 删除用户二次确认弹窗 ===== */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30"
          onClick={closeDeleteDialog}
        >
          <div className="w-[420px] rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900">确定删除账号「{deleteTarget.email}」？</h3>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              删除后该账号无法登录，其会话与偏好设置会一并清除，操作不可恢复。
            </p>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              若该账号名下已有工作空间或知识数据，将拒绝删除，请改用「停用」。
            </p>
            {deleteErr && <p className="mt-3 text-xs text-red-500">{deleteErr}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeDeleteDialog}
                disabled={submitting}
                className="rounded-lg border border-gray-200 px-3.5 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleDeleteUser}
                disabled={submitting}
                className="rounded-lg bg-red-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

// ============ 顶部栏右侧操作区（管理中心 + 个人中心） ============
// ============ 管理中心菜单（右上角设置入口 + 内容区左侧设置 Tab 共用） ============
// 表单分类管理不单独作为左侧设置 Tab，归在工作空间管理页面内的二级 Tab 中
const ADMIN_CENTER_ITEMS = [
  { key: 'templates', label: '模板管理', view: 'admin-templates' },
  { key: 'user_management', label: '用户管理', view: 'admin-users' },
  { key: 'workspace_management', label: '工作空间管理', view: 'admin-workspaces' },
  { key: 'menu_permissions', label: '菜单权限管理', view: 'admin-menu-permissions' },
  { key: 'system_settings', label: '系统设置', view: 'admin-system' },
]

function getAdminCenterItems(user) {
  const enabled = Array.isArray(user?.menus) ? user.menus : null
  if (!enabled) return ADMIN_CENTER_ITEMS
  return ADMIN_CENTER_ITEMS.filter((item) => (
    item.key === 'workspace_management'
      ? enabled.includes('workspace_management') || enabled.includes('category_management')
      : enabled.includes(item.key)
  ))
}

// 管理中心布局：顶部统一为管理中心横幅头部，下方左侧设置 Tab 列表 + 右侧管理页面内容；仅有一个管理菜单时隐藏左侧目录，内容占满整行
function AdminCenterShell({ items, activeKey, onNavigate, children }) {
  const body = items.length <= 1 ? (
    <>{children}</>
  ) : (
    <div className="flex min-h-full items-start gap-5">
      <aside className="sticky top-0 w-[240px] shrink-0 rounded-2xl bg-white p-2">
        <nav className="flex flex-col gap-1.5">
          {items.map((item) => {
            const active = item.key === activeKey
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => { if (!active) onNavigate(item.view) }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-3 text-left text-sm font-semibold transition ${
                  active ? 'bg-blue-50 text-blue-600' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <ChevronRightIcon className={`h-4 w-4 shrink-0 ${active ? 'text-blue-500' : 'text-gray-300'}`} />
              </button>
            )
          })}
        </nav>
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
  return (
    <div className="flex min-h-full flex-col gap-5">
      {/* 管理中心统一头部：与 P0 必查页面头部一致的浅蓝渐变横幅 */}
      <div className="relative overflow-hidden rounded-3xl border-2 border-[#ffffff] bg-gradient-to-br from-blue-50 via-white to-blue-100/60 px-8 py-6 [box-shadow:0_0_28px_rgba(37,99,235,0.08)]">
        <div className="relative z-10">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-medium text-white shadow-sm">
            后台管理
          </span>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-gray-900">管理中心</h2>
          <p className="mt-1.5 text-sm text-gray-500">管理工作空间、账号权限与系统模板配置。</p>
        </div>
        <div className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 md:block">
          <img src="/assets/images/HeroArt.png" alt="" className="h-[123px] w-auto opacity-90" />
        </div>
      </div>
      {body}
    </div>
  )
}

function TopbarActions({ onNavigate, user }) {
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const menuRef = useRef(null)
  const displayName = user?.user_metadata?.name || user?.email?.split('@')[0] || '我'
  const enabledMenus = Array.isArray(user?.menus) ? user.menus : null
  const hasMenu = (key) => !enabledMenus || enabledMenus.includes(key)
  // 右上角设置入口：点击后进入内容区的管理中心设置布局（左侧 Tab + 右侧内容）
  const adminItems = getAdminCenterItems(user)

  // 点击外部关闭下拉
  useEffect(() => {
    if (!userMenuOpen) return
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setUserMenuOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [userMenuOpen])

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {/* 帮助中心（全站统一帮助入口） */}
      {hasMenu('help') && (
      <button
        onClick={() => onNavigate('help')}
        title="帮助中心"
        className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <circle cx="12" cy="12" r="9.5" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.6 9.2a2.5 2.5 0 114.1 1.9c-.8.7-1.7 1.1-1.7 2.4" />
          <path strokeLinecap="round" d="M12 16.9h.01" />
        </svg>
      </button>
      )}

      {/* 管理中心：右上角设置入口，点击进入内容区设置布局（左侧 Tab + 右侧内容） */}
      {adminItems.length > 0 && (
      <button
        onClick={() => onNavigate(adminItems[0].view)}
        title="管理中心"
        className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </button>
      )}

      {/* 个人中心 */}
      <div ref={menuRef} className="relative">
        <button
          onClick={() => setUserMenuOpen((v) => !v)}
          title={`个人中心：${displayName}`}
          className="flex h-9 items-center gap-2 rounded-full bg-blue-600 px-3 text-sm font-medium text-white transition hover:bg-blue-700"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-semibold">
            {displayName[0]}
          </span>
          <span className="max-w-[120px] truncate">{displayName}</span>
        </button>
        {userMenuOpen && (
          <div className="absolute right-0 top-full z-50 mt-1.5 w-40 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
            <button
              onClick={() => {
                setUserMenuOpen(false)
                onNavigate('profile')
              }}
              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50"
            >
              <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              个人设置
            </button>
            <button
              onClick={() => {
                setUserMenuOpen(false)
                onNavigate('logout')
              }}
              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50"
            >
              <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              退出登录
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ============ 右下角 AI 助手对话面板（纯 UI 交互 + 状态切换，暂不接真实 AI） ============
// 对话面板左上角的小头像：使用静态头部特写 PNG（透明底），避免小尺寸下视频边缘发虚/卡顿
function AIRobotAvatar({ size = 'md' }) {
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-full bg-blue-50 ${
      size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'
    }`}>
      <img
        src="/assets/images/ai-avatar-head.png"
        alt="小知"
        className="h-full w-full object-cover"
        style={{ transform: 'scale(1.2)', transformOrigin: '50% 42%' }}
      />
    </div>
  )
}

// 「小知」回答卡顶部用的迷你星标（与欢迎卡片星标同款渐变）
function XiaozhiSpark({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 97 91" fill="none">
      <path d="M66.3355 33.0343L42.0799 24.1579L33.1677 0L24.2555 24.1579L0 33.0343L24.2555 41.9106L33.1677 66.0685L42.0799 41.9106L66.3355 33.0343Z" fill="url(#ai_spark_grad_1)" />
      <path d="M97.0001 66.0685L78.694 59.3694L71.9678 41.137L65.2416 59.3694L46.9355 66.0685L65.2416 72.7676L71.9678 91L78.694 72.7676L97.0001 66.0685Z" fill="url(#ai_spark_grad_2)" />
      <defs>
        <linearGradient id="ai_spark_grad_1" x1="33.1677" y1="66.0686" x2="33.1677" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3461E5" />
          <stop offset="1" stopColor="#82A1FF" />
        </linearGradient>
        <linearGradient id="ai_spark_grad_2" x1="71.9678" y1="91" x2="71.9678" y2="41.137" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3461E5" />
          <stop offset="1" stopColor="#82A1FF" />
        </linearGradient>
      </defs>
    </svg>
  )
}

// ============ AI 助手子组件（从 AIChatWidget 拆出，保持在同文件内复用现有导入） ============

// Tab 胶囊切换：[知识问答] [图片识别]（固定在输入框上方左侧，选中蓝底蓝边、未选白底灰边）
function AIChatTabs({ activeTab, onChange }) {
  const tabs = [
    {
      key: 'qa',
      label: '知识问答',
      icon: <XiaozhiSpark className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      key: 'image',
      label: '图片识别',
      icon: (
        <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2.5" ry="2.5" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      ),
    },
  ]
  return (
    <div className="flex items-center gap-2">
      {tabs.map((t) => {
        const active = activeTab === t.key
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition ${
              active
                ? 'border-blue-400 bg-blue-50 font-medium text-blue-600'
                : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:text-gray-600'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

// 引导问题图标：按 iconKey 复用现有图标组件（样式与原快捷问题保持一致）
function GuideQuestionIcon({ iconKey }) {
  const cls = 'h-[18px] w-[18px] shrink-0 text-blue-500'
  if (iconKey === 'folder') return <FolderIcon className={cls} />
  if (iconKey === 'file') return <FileIcon className={cls} />
  if (iconKey === 'book') return <BookIcon className={cls} />
  if (iconKey === 'upload') return <UploadIcon className={cls} />
  if (iconKey === 'layers') return <LayersIcon className={cls} />
  if (iconKey === 'clock') return <ClockIcon className={cls} />
  if (iconKey === 'shield') return <ShieldIcon className={cls} />
  return (
    <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  )
}

// 知识问答初始态：欢迎语 + 动态引导问题
function QaWelcomePanel({ questions, onAsk, disabled }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-blue-100 bg-[#eef4ff] p-4">
        <div className="flex items-center gap-1.5">
          <XiaozhiSpark className="h-4 w-4" />
          <span className="text-xs font-medium text-blue-600">知识库向导</span>
        </div>
        <h2 className="mt-3 text-xl font-bold text-gray-900">你好，我是小知</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-gray-500">
          不知道从哪开始？我可以帮你查看知识库目录，或找到下一步操作。
        </p>
      </div>

      {questions.map((q) => (
        <button
          key={q.key}
          onClick={(e) => onAsk(q, e)}
          disabled={disabled}
          className="group flex w-full items-center gap-3 rounded-xl border border-gray-100 bg-white px-3.5 py-3 text-left shadow-sm transition hover:border-blue-200 hover:shadow disabled:cursor-not-allowed disabled:opacity-50"
        >
          <GuideQuestionIcon iconKey={q.iconKey} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-700">{q.text}</span>
          <ArrowRightIcon className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:text-blue-500" />
        </button>
      ))}
    </div>
  )
}

// 图片识别初始态：居中的上传卡片（点击 / 拖拽 / 粘贴）
function ImageTabWelcome({ onPick, disabled, hint }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => { if (!disabled) onPick() }}
        onKeyDown={(e) => { if (!disabled && (e.key === 'Enter' || e.key === ' ')) onPick() }}
        className={`w-full rounded-2xl border border-dashed bg-white px-5 py-8 text-center transition ${
          disabled
            ? 'cursor-not-allowed border-gray-200 opacity-60'
            : 'cursor-pointer border-blue-300 hover:border-blue-400 hover:bg-blue-50/30'
        }`}
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#eef4ff] text-blue-500">
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2.5" ry="2.5" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
          </svg>
        </div>
        <div className="mt-3 text-sm font-semibold text-gray-800">上传图片，开始识别</div>
        <div className="mt-1 text-xs text-gray-400">点击上传或拖拽至此 · 仅支持 JPG/PNG/WebP，最大 {ATTACH_MAX_MB} MB</div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); if (!disabled) onPick() }}
          disabled={disabled}
          className="mt-3 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          选择文件
        </button>
      </div>
      {!!hint && <p className="text-xs text-red-500">{hint}</p>}
    </div>
  )
}

// 分析态占位：知识问答「检索中」/ 图片追问「思考中」
function AiTypingPlaceholder({ text }) {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 text-sm text-gray-500 shadow-sm">
        <span className="flex items-center gap-1">
          <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" />
          <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" style={{ animationDelay: '0.15s' }} />
          <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" style={{ animationDelay: '0.3s' }} />
        </span>
        {text}
      </div>
    </div>
  )
}

// 图片识别的推荐追问（前端固定候选，不依赖后端）
const IMAGE_FOLLOW_UPS = ['图里的关键结论有哪些？', '帮我整理成可执行的步骤', '这页信息有哪些风险点？']

// ===== 存入知识库：可保存片段 =====
// 默认：图片 + 概览 + 核心分析 + 最新问答；完整识别全文默认不勾
const DEFAULT_SAVE_SEGMENTS = { image: true, overview: true, analysis: true, latest: true, full: false, expansion: false }
const SAVE_SEGMENT_ITEMS = [
  { key: 'image', label: '图片原图', hint: '识别所用的原始图片，必存' },
  { key: 'overview', label: 'AI 图片概览', hint: '一句话主题' },
  { key: 'analysis', label: '核心分析（要点 / 痛点 / 优化机会）', hint: '概览中的分点结论' },
  { key: 'latest', label: '最新问答内容', hint: '在这张图之后的最新一轮追问与回答' },
  { key: 'expansion', label: '扩展建议（非知识库内容 / 通用经验）', hint: 'AI 补充的通用经验，保存后带「非知识库内容」标记' },
  { key: 'full', label: '完整识别全文', hint: 'VLM 逐区域长描述，默认不写入' },
]
// 文档附件入库：默认写入完整解析正文（图片场景默认不写全文）
const DEFAULT_DOC_SAVE_SEGMENTS = { image: true, overview: true, latest: true, full: true, expansion: false }
const SAVE_SEGMENT_ITEMS_DOC = [
  { key: 'image', label: '附件原文件', hint: '上传的原始文档，必存' },
  { key: 'overview', label: '内容摘要', hint: '解析后自动生成的前段摘要' },
  { key: 'latest', label: '最新问答内容', hint: '在这份文档之后的最新一轮追问与回答' },
  { key: 'expansion', label: '扩展建议（非知识库内容 / 通用经验）', hint: 'AI 补充的通用经验，保存后带「非知识库内容」标记' },
  { key: 'full', label: '完整解析正文', hint: '从文档中提取的全部文字，默认写入' },
]
// 文档附件 search_text 拼接
function buildDocSearchText(segments, parts) {
  const blocks = []
  if (segments.overview && parts.summary) blocks.push(`【内容摘要】\n${parts.summary}`)
  if (segments.full && parts.full) blocks.push(`【附件正文】\n${parts.full}`)
  if (segments.latest && parts.qa?.answer) {
    const q = parts.qa.question ? `Q: ${parts.qa.question}\n` : ''
    blocks.push(`【最新问答】\n${q}A: ${parts.qa.answer}`)
  }
  if (segments.expansion && parts.qa?.expansion) blocks.push(`【扩展建议/非知识库内容】\n${parts.qa.expansion}`)
  return blocks.join('\n\n')
}

// 知识问答附件入库：附件原文件 + 问答摘要 + 最新回答（默认全勾）
const DEFAULT_QA_SAVE_SEGMENTS = { image: true, summary: true, full: true, latest: true, expansion: false }
const SAVE_SEGMENT_ITEMS_QA = [
  { key: 'image', label: '附件原文件', hint: '上传的原始附件，必存' },
  { key: 'summary', label: '问答摘要', hint: '基于该附件生成的回答摘要' },
  { key: 'full', label: '完整解析正文', hint: '从文档中提取的全部文字，默认写入' },
  { key: 'latest', label: '最新回答', hint: '这份附件之后的最新一轮提问与回答' },
  { key: 'expansion', label: '扩展建议（非知识库内容 / 通用经验）', hint: 'AI 补充的通用经验，保存后带「非知识库内容」标记' },
]
// 知识问答附件 search_text 拼接
function buildQaSearchText(segments, parts) {
  const blocks = []
  if (segments.summary && parts.summary) blocks.push(`【问答摘要】\n${parts.summary}`)
  if (segments.full && parts.full) blocks.push(`【附件正文】\n${parts.full}`)
  if (segments.latest && parts.qa?.answer) {
    const q = parts.qa.question ? `Q: ${parts.qa.question}\n` : ''
    blocks.push(`【最新问答】\n${q}A: ${parts.qa.answer}`)
  }
  if (segments.expansion && parts.qa?.expansion) blocks.push(`【扩展建议/非知识库内容】\n${parts.qa.expansion}`)
  return blocks.join('\n\n')
}

// 无附件场景（知识库为空时的回答 + 扩展建议）：只写入提问与扩展建议，不附加任何文件
// 不写入「知识库中未找到相关信息」这类拒答句，避免把空回答沉淀成知识
const DEFAULT_EXPANSION_SAVE_SEGMENTS = { latest: true, expansion: true, kbAnswer: false }
const SAVE_SEGMENT_ITEMS_EXPANSION = [
  { key: 'latest', label: '用户问题', hint: '触发这次扩展建议的原始问题' },
  { key: 'expansion', label: '扩展建议正文（非知识库内容 / 通用经验）', hint: 'AI 补充的通用经验，保存后带「非知识库内容」标记' },
  { key: 'kbAnswer', label: '基于知识库回答（若有）', hint: '这条回答来自知识库检索，勾选后一并写入正文' },
]
function buildExpansionSearchText(segments, parts) {
  const blocks = []
  if (segments.latest && parts.qa?.question) blocks.push(`【用户提问】\n${parts.qa.question}`)
  if (segments.kbAnswer && parts.qa?.answer) blocks.push(`【知识库回答】\n${parts.qa.answer}`)
  if (segments.expansion && parts.qa?.expansion) blocks.push(`【扩展建议/非知识库内容】\n${parts.qa.expansion}`)
  return blocks.join('\n\n')
}

// ===== 同会话多轮存入：轮次块构造与追加 =====
// 首轮沿用现有格式（无轮次头），第 2 轮起带「第 N 轮 · 追问」标记；解析时无标记且已有正文视为第 1 轮
const EXPANSION_ROUND_RE = /【第\s*(\d+)\s*轮/g
function countExpansionRounds(text) {
  const t = String(text || '')
  let max = 0
  let m
  EXPANSION_ROUND_RE.lastIndex = 0
  while ((m = EXPANSION_ROUND_RE.exec(t))) max = Math.max(max, Number(m[1]) || 0)
  if (max > 0) return max
  return t.trim() ? 1 : 0
}
function buildExpansionRoundBlock(round, bodyText) {
  const body = String(bodyText || '').trim()
  if (!body) return ''
  if (round <= 1) return body
  return `【第 ${round} 轮 · 追问】\n${body}`
}
function appendTextBlock(oldText, block, maxLen = 0) {
  const base = String(oldText || '').trim()
  const extra = String(block || '').trim()
  const next = base && extra ? `${base}\n\n${extra}` : (base || extra)
  return maxLen > 0 ? next.slice(0, maxLen) : next
}

// 把 VLM 精简概览拆成「主题句 + 分析要点」两部分
function splitImageSummary(summary) {
  const lines = String(summary || '').split(/\n+/).map((s) => s.trim()).filter(Boolean)
  if (lines.length === 0) return { theme: '', analysis: '' }
  if (lines.length === 1) {
    // 单段概览：取首句为主题，其余作为分析（没有则留空）
    const one = lines[0]
    const idx = one.search(/[。！？!?]/)
    if (idx >= 0 && idx < one.length - 1) {
      return { theme: one.slice(0, idx + 1), analysis: one.slice(idx + 1).trim() }
    }
    return { theme: one, analysis: '' }
  }
  return { theme: lines[0], analysis: lines.slice(1).join('\n') }
}

// 按勾选的片段拼 search_text（未勾选内容不写库）
function buildImageSearchText(segments, parts) {
  const blocks = []
  if (segments.overview && parts.theme) blocks.push(`【图片概览】${parts.theme}`)
  if (segments.analysis && parts.analysis) blocks.push(`【核心分析】\n${parts.analysis}`)
  if (segments.latest && parts.qa?.answer) {
    const q = parts.qa.question ? `Q: ${parts.qa.question}\n` : ''
    blocks.push(`【最新问答】\n${q}A: ${parts.qa.answer}`)
  }
  if (segments.full && parts.full) blocks.push(`【完整识别】\n${parts.full}`)
  if (segments.expansion && parts.qa?.expansion) blocks.push(`【扩展建议/非知识库内容】\n${parts.qa.expansion}`)
  return blocks.join('\n\n')
}

// 弹窗内的轻量下拉：原生 select 选项高亮无法改样式，这里自绘列表，
// 选中/悬停统一为「主题蓝 10% 底色 + 主色文字」。仅用于存入知识库弹窗。
function SaveSelect({ value, options, onChange, disabled }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const current = options.find((o) => String(o.value) === String(value)) || options[0]
  const itemClass = (selected) => `block w-full truncate px-3 py-2 text-left text-sm transition ${
    selected
      ? 'bg-blue-600/10 font-medium text-blue-600'
      : 'text-gray-700 hover:bg-blue-600/10 hover:text-blue-600'
  }`
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => { if (!disabled) setOpen((v) => !v) }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex h-10 w-full items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-left text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-gray-50"
      >
        <span className={`min-w-0 flex-1 truncate ${current ? 'text-gray-700' : 'text-gray-400'}`}>
          {current ? current.label : '请选择'}
        </span>
        <ChevronDownIcon className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && !disabled && (
        <div
          role="listbox"
          className="scrollbar-thin absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto overscroll-contain rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={String(o.value) === String(value)}
              onClick={() => { onChange(o.value); setOpen(false) }}
              className={itemClass(String(o.value) === String(value))}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// 默认专题：扩展建议/回答默认沉淀到这里，避免只挂在阶段目录、专题页一片空白
const DEFAULT_TOPIC_TITLE = 'AI 回答'
// 弹窗里「默认专题」的下拉哨兵值：选中它表示入库时补建/复用默认专题
const DEFAULT_TOPIC_OPTION = '__default__'

// 存入弹窗内联新建（目录 / 业务分类 / 专题共用）：回车或点「确定」创建，成功后由上层回填选中
function SaveInlineCreate({ value, onChange, onSubmit, onCancel, disabled, busy, placeholder, maxLength = 20 }) {
  return (
    <div className="mt-2 flex items-center gap-2">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onSubmit?.() }
          if (e.key === 'Escape') onCancel?.()
        }}
        disabled={disabled || busy}
        maxLength={maxLength}
        placeholder={placeholder}
        autoFocus
        className="h-8 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50"
      />
      <button
        type="button"
        onClick={onCancel}
        disabled={disabled || busy}
        className="h-8 shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
      >
        取消
      </button>
      <button
        type="button"
        onClick={onSubmit}
        disabled={disabled || busy || !String(value || '').trim()}
        className="h-8 shrink-0 rounded-lg bg-blue-600 px-2.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? '创建中…' : '确定'}
      </button>
    </div>
  )
}

// 图片「存入知识库」弹窗（工作区只读；保存内容可按片段勾选；支持新建 / 更新 / 另存）
function ImageSaveModal({
  open, onClose, form, onFormChange, options, optionsLoading, error, errorCancelled, saving, onConfirm, canConfirm,
  segments, onSegmentToggle, onSegmentQuick, hasLatestQa, hasExpansion = false, hasKbAnswer = false, workspaceLabel, mode = 'create', sourceType = 'image',
  setupBusy = false, onQuickSetupAndSave, onCreateNode, onCreateCategory, onCreateTopic,
  sessionBinding = null, appendChoice = 'append', onAppendChoiceChange,
}) {
  // 无工作区 / 无目录时的行内新建目录输入状态（弹窗不关闭，创建完成后自动回填继续入库）
  const [nodeInputOpen, setNodeInputOpen] = useState(false)
  const [nodeName, setNodeName] = useState('')
  // 已存入过的用户再次存入：弹窗内快捷新增业务场景分类 / 专题目录
  const [catInputOpen, setCatInputOpen] = useState(false)
  const [catName, setCatName] = useState('')
  const [topicInputOpen, setTopicInputOpen] = useState(false)
  const [topicTitle, setTopicTitle] = useState('')
  useEffect(() => {
    if (open) return
    setNodeInputOpen(false)
    setNodeName('')
    setCatInputOpen(false)
    setCatName('')
    setTopicInputOpen(false)
    setTopicTitle('')
  }, [open])
  // 切到「追加到同一篇」时收起所有行内新建输入（追加模式不展示新增入口）
  useEffect(() => {
    if (!open) return
    const isAppendNow = sourceType === 'expansion' && mode === 'create' && !!sessionBinding
      && (!!sessionBinding.article || !!sessionBinding.resource) && appendChoice === 'append'
    if (!isAppendNow) return
    setNodeInputOpen(false)
    setNodeName('')
    setCatInputOpen(false)
    setCatName('')
    setTopicInputOpen(false)
    setTopicTitle('')
  }, [open, sourceType, mode, sessionBinding, appendChoice])
  if (!open) return null
  const submitCatName = async () => {
    const name = catName.trim()
    if (!name || setupBusy || saving) return
    const ok = await onCreateCategory?.(name)
    if (ok) {
      setCatInputOpen(false)
      setCatName('')
    }
  }
  const submitTopicTitle = async () => {
    const title = topicTitle.trim()
    if (!title || setupBusy || saving || !form.nodeId) return
    const ok = await onCreateTopic?.(title)
    if (ok) {
      setTopicInputOpen(false)
      setTopicTitle('')
    }
  }
  const isDocSave = sourceType === 'doc'
  const isQaSave = sourceType === 'qa'
  // 无附件场景：只有提问与扩展建议可勾选，没有「附件原文件」必存项
  const isExpansionSave = sourceType === 'expansion'
  // 一个工作区都没有 / 有工作区但没有任何阶段目录：两种情况给出不同的空状态与操作入口
  const noWorkspace = (options.workspaceCount ?? options.workspaces?.length ?? 0) === 0
  const noNodes = !optionsLoading && !noWorkspace && options.nodes.length === 0
  const submitNodeName = async () => {
    const name = nodeName.trim()
    if (!name || setupBusy || saving) return
    const ok = await onCreateNode?.(name)
    if (ok) {
      setNodeInputOpen(false)
      setNodeName('')
    }
  }
  const segmentItems = isExpansionSave ? SAVE_SEGMENT_ITEMS_EXPANSION : isQaSave ? SAVE_SEGMENT_ITEMS_QA : isDocSave ? SAVE_SEGMENT_ITEMS_DOC : SAVE_SEGMENT_ITEMS
  const MODE_TEXT = {
    create: {
      title: '存入知识库',
      desc: isExpansionSave
        ? '确认保存位置后，只写入提问与扩展建议正文（不附加原文件）'
        : isDocSave || isQaSave ? '确认保存位置后，才会上传附件并写入知识库' : '确认保存位置后，才会上传图片并写入知识库',
      confirm: '确认存入',
    },
    update: { title: '更新已存入内容', desc: isDocSave || isQaSave ? '只更新这一条资源的正文与信息，不新增记录' : '只更新这一条资源的正文与分析，不新增记录', confirm: '确认更新' },
    copy: { title: '另存为新条目', desc: '复用同一份文件，在知识库中新增一条资源', confirm: '确认另存' },
  }
  const modeText = MODE_TEXT[mode] || MODE_TEXT.create
  // 同会话已绑定文章/资源：扩展建议默认「追加到同一篇」，用户明确选择才「另存为新条目」
  const boundTitle = sessionBinding?.article?.title || sessionBinding?.resource?.name || ''
  const canAppendSession = isExpansionSave && mode === 'create' && !!sessionBinding && (!!sessionBinding.article || !!sessionBinding.resource)
  const appendMode = canAppendSession && appendChoice === 'append'
  const effectiveTitle = appendMode ? '追加到同一篇' : modeText.title
  const effectiveDesc = appendMode
    ? `本轮提问与扩展建议将追加到「${boundTitle || '当前会话文章'}」正文，不新建文章`
    : modeText.desc
  const effectiveConfirm = appendMode ? '确认追加' : modeText.confirm
  return createPortal(
    <div
      data-image-save-modal
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/40 p-4"
      onClick={() => { if (!saving) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-save-title"
        className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
          <div>
            <h3 id="image-save-title" className="text-base font-semibold text-gray-900">{effectiveTitle}</h3>
            <p className="mt-1 text-xs text-gray-400">{effectiveDesc}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-50"
            title="关闭"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* 可滚动主体：弹窗限高 80vh，只有这里和「保存内容」内部滚动，页面不跟随滚动 */}
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2 pt-4">
          {/* 冷启动（无任何工作区）：只保留一键创建卡片，工作区/目录/分类/专题/资源名称全部隐藏 */}
          {noWorkspace && (
            <div className="kb-save-card-in rounded-lg border border-dashed border-blue-200 bg-blue-50/50 px-3.5 py-3.5">
              <p className="text-sm font-medium text-gray-700">你还没有可用的知识库结构</p>
              <p className="mt-1 text-xs leading-5 text-gray-500">
                当前未检测到工作区与目录，系统将为你一键创建默认结构并保存：
                <span className="kb-structure-item" style={{ animationDelay: '0ms' }}>我的知识库</span>
                {' / '}
                <span className="kb-structure-item" style={{ animationDelay: '160ms' }}>默认目录</span>
                {' / '}
                <span className="kb-structure-item" style={{ animationDelay: '320ms' }}>其他分类</span>
                （不归入专题）。创建后可随时改名，或手动新建目录与分类。
              </p>
              <button
                type="button"
                onClick={onQuickSetupAndSave}
                disabled={saving || setupBusy}
                className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
              >
                {setupBusy ? '创建中…' : '一键创建并存入'}
              </button>
            </div>
          )}

          {/* 已有工作区：显示完整字段 */}
          {!noWorkspace && (
          <>
          {canAppendSession && (
            <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/50 px-3.5 py-3">
              <p className="text-sm font-medium text-gray-700">本会话已存入「{boundTitle || '同一篇文章'}」</p>
              <p className="mt-1 text-xs leading-5 text-gray-500">同一会话继续提问并存入时，默认把本轮内容追加到同一篇文章，避免列表出现多篇重复内容。</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onAppendChoiceChange?.('append')}
                  disabled={saving}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    appendChoice === 'append'
                      ? 'border-blue-500 bg-blue-600/10 text-blue-600'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-blue-300 hover:text-blue-600'
                  }`}
                >
                  追加到同一篇（默认）
                </button>
                <button
                  type="button"
                  onClick={() => onAppendChoiceChange?.('new')}
                  disabled={saving}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    appendChoice === 'new'
                      ? 'border-blue-500 bg-blue-600/10 text-blue-600'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-blue-300 hover:text-blue-600'
                  }`}
                >
                  另存为新条目
                </button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 gap-x-4 gap-y-[26px] md:grid-cols-2">
            <div>
              <label className="flex h-4 items-center text-xs font-medium text-gray-600">知识库 / 工作区</label>
              <div className={`mt-2 flex h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm ${noWorkspace ? 'border-dashed border-gray-300 bg-white text-gray-400' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
                <span className="min-w-0 flex-1 truncate">{noWorkspace ? '尚未创建知识库' : (workspaceLabel || '未选择工作空间')}</span>
                {!noWorkspace && <span className="shrink-0 text-[11px] text-gray-400">默认当前工作区</span>}
              </div>
            </div>

            <div>
              <div className="flex h-4 items-center justify-between gap-2">
                <label className="flex h-4 items-center text-xs font-medium text-gray-600">阶段目录 <span className="text-red-500">*</span></label>
                {!noWorkspace && !noNodes && !appendMode && (
                  <button
                    type="button"
                    onClick={() => { setCatInputOpen(false); setTopicInputOpen(false); setNodeInputOpen((v) => !v) }}
                    disabled={saving || setupBusy || optionsLoading}
                    className="text-[11px] font-medium leading-none text-blue-600 transition hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    + 新增目录
                  </button>
                )}
              </div>
              <div className="mt-2">
                {noWorkspace ? (
                  <div className="flex h-10 items-center rounded-lg border border-dashed border-gray-300 bg-white px-3 text-sm text-gray-400">默认目录</div>
                ) : (
                  <SaveSelect
                    value={form.nodeId}
                    onChange={(v) => onFormChange({ nodeId: v, topicId: '' })}
                    disabled={saving || optionsLoading}
                    options={
                      optionsLoading
                        ? [{ value: '', label: '目录加载中…' }]
                        : options.nodes.length === 0
                          ? [{ value: '', label: '当前知识库还没有目录（确认时自动创建默认目录）' }]
                          : options.nodes.map((n) => {
                              const parent = options.nodes.find((p) => p.id === n.parent_id)
                              return { value: n.id, label: parent ? `${parent.name} / ${n.name}` : n.name }
                            })
                    }
                  />
                )}
              </div>
              {!noNodes && !appendMode && nodeInputOpen && (
                <SaveInlineCreate
                  value={nodeName}
                  onChange={setNodeName}
                  onSubmit={submitNodeName}
                  onCancel={() => { setNodeInputOpen(false); setNodeName('') }}
                  disabled={saving}
                  busy={setupBusy}
                  placeholder="请输入目录名称（如：需求分析）"
                />
              )}
              {/* 空状态：有工作区但没有目录 → 行内新建目录 / 使用默认目录（确认时也会自动补齐） */}
              {noNodes && !appendMode && (
                <div className="mt-2 rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-3">
                  <p className="text-xs leading-5 text-gray-500">当前知识库还没有目录，可先新建；直接点「确认」会自动创建「默认目录」</p>
                  {nodeInputOpen ? (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        value={nodeName}
                        onChange={(e) => setNodeName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { e.preventDefault(); submitNodeName() }
                          if (e.key === 'Escape') { setNodeInputOpen(false); setNodeName('') }
                        }}
                        disabled={saving || setupBusy}
                        maxLength={20}
                        placeholder="请输入目录名称"
                        autoFocus
                        className="h-8 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50"
                      />
                      <button
                        type="button"
                        onClick={() => { setNodeInputOpen(false); setNodeName('') }}
                        disabled={saving || setupBusy}
                        className="h-8 shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={submitNodeName}
                        disabled={saving || setupBusy || !nodeName.trim()}
                        className="h-8 shrink-0 rounded-lg bg-blue-600 px-2.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {setupBusy ? '创建中…' : '确定'}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setNodeInputOpen(true)}
                        disabled={saving || setupBusy}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        新建目录
                      </button>
                      <button
                        type="button"
                        onClick={() => onCreateNode?.('默认目录')}
                        disabled={saving || setupBusy}
                        className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {setupBusy ? '创建中…' : '使用默认目录'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="flex h-4 items-center justify-between gap-2">
                <label className="flex h-4 items-center text-xs font-medium text-gray-600">业务场景分类</label>
                {!noWorkspace && !appendMode && (
                  <button
                    type="button"
                    onClick={() => { setNodeInputOpen(false); setTopicInputOpen(false); setCatInputOpen((v) => !v) }}
                    disabled={saving || setupBusy || optionsLoading}
                    className="text-[11px] font-medium leading-none text-blue-600 transition hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    + 新增分类
                  </button>
                )}
              </div>
              <div className="mt-2">
                {noWorkspace ? (
                  <div className="flex h-10 items-center rounded-lg border border-dashed border-gray-300 bg-white px-3 text-sm text-gray-400">其他分类</div>
                ) : (
                  <SaveSelect
                    value={form.category}
                    onChange={(v) => onFormChange({ category: v })}
                    disabled={saving || optionsLoading}
                    options={
                      options.categories.length === 0
                        ? [{ value: '其他分类', label: '其他分类' }]
                        : [
                            ...options.categories.map((c) => ({ value: c.name, label: c.name })),
                            ...(options.categories.some((c) => c.name === '其他分类')
                              ? []
                              : [{ value: '其他分类', label: '其他分类' }]),
                          ]
                    }
                  />
                )}
              </div>
              {!noWorkspace && !appendMode && catInputOpen && (
                <SaveInlineCreate
                  value={catName}
                  onChange={setCatName}
                  onSubmit={submitCatName}
                  onCancel={() => { setCatInputOpen(false); setCatName('') }}
                  disabled={saving}
                  busy={setupBusy}
                  placeholder="请输入分类名称（如：竞品分析）"
                />
              )}
            </div>

            {/* 所属专题目录（可选）：说明文案收进备注图标，hover 时显示，避免撑高弹窗 */}
            <div>
              <div className="flex h-4 items-center justify-between gap-2">
                <label className="flex h-4 min-w-0 items-center gap-1 text-xs font-medium text-gray-600">
                  所属专题目录 <span className="shrink-0 font-normal text-gray-400">（可选）</span>
                  <span className="group relative inline-flex items-center">
                    <InfoIcon className="h-3.5 w-3.5 cursor-help text-gray-400 transition group-hover:text-gray-600" />
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute right-0 top-full z-10 mt-1.5 w-64 whitespace-normal break-words rounded-lg bg-gray-800 px-2.5 py-1.5 text-[11px] font-normal leading-5 text-white opacity-0 shadow-lg transition group-hover:visible group-hover:opacity-100"
                    >
                      {options.topics.length === 0 && !isExpansionSave
                        ? '该阶段目录下暂无专题，可直接点「+ 新增专题」创建'
                        : '选中后会把勾选的分析文字写成该专题下的一篇笔记，图片作为附件'}
                    </span>
                  </span>
                </label>
                {!noWorkspace && !appendMode && (
                  <button
                    type="button"
                    onClick={() => { setNodeInputOpen(false); setCatInputOpen(false); setTopicInputOpen((v) => !v) }}
                    disabled={saving || setupBusy || optionsLoading || !form.nodeId}
                    title={!form.nodeId ? '请先选择阶段目录' : undefined}
                    className="shrink-0 text-[11px] font-medium leading-none text-blue-600 transition hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    + 新增专题
                  </button>
                )}
              </div>
              <div className="mt-2">
                {noWorkspace ? (
                  <div className="flex h-10 items-center rounded-lg border border-dashed border-gray-300 bg-white px-3 text-sm text-gray-400">不归入专题（仅存为手边表单）</div>
                ) : (
                  <SaveSelect
                    value={form.topicId || ''}
                    onChange={(v) => onFormChange({ topicId: v })}
                    disabled={saving || optionsLoading || !form.nodeId || (options.topics.length === 0 && !isExpansionSave)}
                    options={[
                      // 扩展建议默认沉淀到默认专题（不存在时入库阶段自动补建）
                      ...(isExpansionSave ? [{ value: DEFAULT_TOPIC_OPTION, label: '默认专题（AI 回答）' }] : []),
                      { value: '', label: '不归入专题（仅存为手边表单）' },
                      ...options.topics.map((t) => ({ value: t.id, label: t.title })),
                    ]}
                  />
                )}
              </div>
              {!noWorkspace && !appendMode && topicInputOpen && (
                <SaveInlineCreate
                  value={topicTitle}
                  onChange={setTopicTitle}
                  onSubmit={submitTopicTitle}
                  onCancel={() => { setTopicInputOpen(false); setTopicTitle('') }}
                  disabled={saving}
                  busy={setupBusy}
                  placeholder="请输入专题名称（如：需求分析方法）"
                  maxLength={30}
                />
              )}
            </div>
          </div>
          </>
          )}

        {!noWorkspace && (
        <div className="mt-[26px]">
          <label className="flex h-4 items-center text-xs font-medium text-gray-600">资源名称 <span className="text-red-500">*</span></label>
          <input
            type="text"
            value={form.name}
            onChange={(e) => onFormChange({ name: e.target.value })}
            disabled={saving}
            placeholder="请输入资源名称"
            className="mt-2 h-10 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-gray-50"
          />
        </div>
        )}

        <label className="mt-[26px] inline-flex cursor-pointer select-none items-center gap-2">
          <input
            type="checkbox"
            checked={form.isP0}
            onChange={(e) => onFormChange({ isP0: e.target.checked })}
            disabled={saving}
            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-sm font-medium text-gray-700">P0 必查</span>
          <span className="text-xs text-gray-400">勾选后自动汇入 P0 自查清单</span>
        </label>

        {/* 保存内容：按片段勾选，未勾选的片段不写入 search_text */}
        <div className="mt-[26px]">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-gray-600">保存内容</label>
            <div className="flex items-center gap-2 text-[11px] font-medium text-blue-600">
              <button type="button" onClick={() => onSegmentQuick('all')} disabled={saving} className="transition hover:text-blue-700 disabled:opacity-50">全选</button>
              <span className="text-gray-200">|</span>
              <button type="button" onClick={() => onSegmentQuick('key')} disabled={saving} className="transition hover:text-blue-700 disabled:opacity-50">仅保留要点</button>
              <span className="text-gray-200">|</span>
              <button type="button" onClick={() => onSegmentQuick('clear')} disabled={saving} className="transition hover:text-blue-700 disabled:opacity-50">清空</button>
            </div>
          </div>
          {/* 保存内容固定最大高度，超出在内部滚动，避免弹窗被无限撑高 */}
          <div className="scrollbar-thin mt-1.5 max-h-[200px] space-y-1.5 overflow-y-auto overscroll-contain rounded-lg border border-gray-200 p-2.5">
            {segmentItems.map((item) => {
              if (item.key === 'latest' && !hasLatestQa) return null
              if (item.key === 'expansion' && !hasExpansion) return null
              if (item.key === 'kbAnswer' && !hasKbAnswer) return null
              const checked = item.key === 'image' ? true : !!segments[item.key]
              return (
                <label
                  key={item.key}
                  className={`flex items-start gap-2 ${item.key === 'image' ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => onSegmentToggle(item.key, e.target.checked)}
                    disabled={saving || item.key === 'image'}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-gray-700">{item.label}</span>
                    <span className="block text-[11px] text-gray-400">{item.hint}</span>
                  </span>
                </label>
              )
            })}
          </div>
          {isQaSave
            ? (!segments.summary && !segments.full && !(segments.latest && hasLatestQa) && !(segments.expansion && hasExpansion) && (
                <p className="mt-1.5 text-[11px] text-red-500">至少保留一个文本片段，否则该附件无法被检索。</p>
              ))
            : isExpansionSave
              ? (!(segments.latest && hasLatestQa) && !(segments.expansion && hasExpansion) && !(segments.kbAnswer && hasKbAnswer) && (
                  <p className="mt-1.5 text-[11px] text-red-500">至少保留一个文本片段，否则该条目无法被检索。</p>
                ))
              : (!segments.overview && !segments.analysis && !(segments.latest && hasLatestQa) && !(segments.expansion && hasExpansion) && !segments.full && (
                  <p className="mt-1.5 text-[11px] text-red-500">至少保留一个文本片段，否则该图片无法被检索。</p>
                ))}
        </div>

        {!!error && (
          errorCancelled ? (
            <div className="mt-[26px] rounded-lg bg-gray-50 px-3 py-2 text-xs leading-5 text-gray-500">
              <p>{error}</p>
            </div>
          ) : (
            <div className="mt-[26px] rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-600">
              <p>{error}</p>
              <p className="mt-0.5 text-red-400">图片、AI 概览和表单已保留，可重试或取消后继续提问。</p>
            </div>
          )
        )}
        </div>

        {/* 底部按钮固定在弹窗底部，不随主体滚动 */}
        <div className="flex shrink-0 justify-end gap-2 border-t border-gray-100 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            取消
          </button>
          {/* 冷启动时只保留「取消」：主操作已在上方一键创建卡片里，避免双重按钮 */}
          {!noWorkspace && (
          <button
            type="button"
            onClick={onConfirm}
            disabled={!canConfirm}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? '保存中…' : effectiveConfirm}
          </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// 存入前查重命中：提示已有相似内容，让用户选择「替换 / 另存为新条目 / 取消」
function DuplicateSaveDialog({ open, existingName, diff, busy, onReplace, onSaveNew, onCancel }) {
  if (!open) return null
  const beforeLen = diff?.beforeLen || 0
  const afterLen = diff?.afterLen || 0
  return createPortal(
    <div
      data-dup-save-modal
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/40 p-4"
      onClick={() => { if (!busy) onCancel() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dup-save-title"
        className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5">
          <h3 id="dup-save-title" className="text-base font-semibold text-gray-900">知识库中已有相似内容</h3>
          <p className="mt-2 text-sm leading-6 text-gray-600">
            知识库中已有相似内容「
            <span className="font-medium text-gray-900">{existingName || '未命名条目'}</span>
            」，是否用本次内容替换？
          </p>
        </div>
        <div className="mt-3 px-5">
          <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5">
            <p className="text-xs font-medium text-gray-600">差异说明</p>
            <p className="mt-1 text-xs leading-5 text-gray-500">
              原有正文 {beforeLen} 字 → 本次 {afterLen} 字
              {diff?.preview ? `；原正文开头：${diff.preview}…` : ''}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-gray-400">
              替换会保留原条目的目录、分类、专题与 P0 状态，只更新正文与检索文本。
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-col-reverse gap-2 px-5 pb-5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onSaveNew}
            disabled={busy}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:border-blue-300 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            另存为新条目
          </button>
          <button
            type="button"
            onClick={onReplace}
            disabled={busy}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? '处理中…' : '替换原内容（推荐）'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// 替换撤销：只保留最近一次替换的旧版本快照，10 分钟内可撤销（localStorage 兜底刷新后仍可恢复）
const UNDO_REPLACE_TTL_MS = 10 * 60 * 1000
const replaceUndoKey = (userId) => `kb_ai_replace_undo_${userId || 'guest'}`
function readReplaceUndo(userId) {
  try {
    const raw = localStorage.getItem(replaceUndoKey(userId))
    if (!raw) return null
    const snap = JSON.parse(raw)
    if (!snap || !snap.resourceId || !snap.ts) return null
    if (Date.now() - snap.ts > UNDO_REPLACE_TTL_MS) {
      localStorage.removeItem(replaceUndoKey(userId))
      return null
    }
    return snap
  } catch {
    return null
  }
}
function writeReplaceUndo(userId, snap) {
  try { localStorage.setItem(replaceUndoKey(userId), JSON.stringify(snap)) } catch {}
}
function clearReplaceUndo(userId) {
  try { localStorage.removeItem(replaceUndoKey(userId)) } catch {}
}

// 替换成功后的撤销卡片：展示「已用本次内容替换」，提供一次性撤销入口
function SaveUndoCard({ name, expired, busy, onUndo, onDismiss }) {
  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-emerald-100 bg-emerald-50/60 px-3.5 py-3 shadow-sm">
        <div className="flex items-center gap-1.5">
          <XiaozhiSpark />
          <span className="text-xs font-medium text-blue-600">小知</span>
        </div>
        <p className="mt-1.5 flex items-start gap-1.5 text-sm leading-relaxed text-gray-700">
          <span className="kb-check-pop mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <span>已用本次内容替换「{name || '原条目'}」</span>
        </p>
        <p className="mt-1 text-[11px] text-gray-400">
          {expired ? '撤销已过期（超过 10 分钟），旧版本不再保留。' : '10 分钟内可撤销，恢复替换前的正文与检索文本；连续替换只回退最近一次。'}
        </p>
        <div className="mt-2 flex items-center gap-2 border-t border-emerald-100 pt-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={expired || busy}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? '撤销中…' : '撤销替换'}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600 disabled:opacity-50"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  )
}

// 存入成功后的引导卡片：展示保存路径 + 去改名 / 新建 / 继续提问（知识问答与图片识别共用）
function SaveGuideCard({ label, onGoRename, onGoCreate, onContinue }) {
  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 shadow-sm">
        <div className="flex items-center gap-1.5">
          <XiaozhiSpark />
          <span className="text-xs font-medium text-blue-600">小知</span>
        </div>
        <p className="mt-1.5 flex items-start gap-1.5 whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
          <span className="kb-check-pop mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <span>已存入：{label}</span>
        </p>
        <p className="mt-1 text-[11px] text-gray-400">本次保存已完成，可随时再去改名或新建，不影响已存入内容。</p>
        <div className="kb-guide-in mt-2 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2" style={{ animationDelay: '120ms' }}>
          <button
            type="button"
            onClick={onGoRename}
            className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
          >
            去修改目录名称
          </button>
          <button
            type="button"
            onClick={onGoCreate}
            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600"
          >
            新建目录/分类
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700"
          >
            继续提问
          </button>
        </div>
      </div>
    </div>
  )
}

function AIChatWidget({ onNavigate, activeView, userId, notify, onImageSaved, onRefreshContent, workspacesLoaded, aiReset }) {
  const { currentPlatform, currentWorkspace, workspaces, createWorkspace } = usePlatform()
  const [open, setOpen] = useState(false)
  // 「显示 AI 知识助手」偏好：从本地 userPreferences 读取，控制右下角悬浮入口显隐。
  // 监听 storage 变化（同一账号在其他标签页保存/关闭）时同步刷新。
  const [assistantEnabled, setAssistantEnabled] = useState(() => loadUserPreferences(userId).showAiAssistant !== false)
  useEffect(() => {
    setAssistantEnabled(loadUserPreferences(userId).showAiAssistant !== false)
  }, [userId])
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === null || e.key.startsWith('kb_user_prefs_')) {
        setAssistantEnabled(loadUserPreferences(userId).showAiAssistant !== false)
      }
    }
    // 同一标签页内 ProfileView 保存后派发该事件，立即同步开关状态
    const onLocalPrefsChange = () => {
      setAssistantEnabled(loadUserPreferences(userId).showAiAssistant !== false)
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('kb-user-prefs-changed', onLocalPrefsChange)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('kb-user-prefs-changed', onLocalPrefsChange)
    }
  }, [userId])
  const panelRef = useRef(null)
  const inputRef = useRef(null)
  const imageInputRef = useRef(null)
  // 对话内附件卡片点击「预览」时打开的预览弹窗
  const [previewResource, setPreviewResource] = useState(null)
  // 点击其他功能点（activeView 变化）时自动收起 AI 对话面板
  const prevViewRef = useRef(activeView)
  useEffect(() => {
    if (prevViewRef.current !== activeView) setOpen(false)
    prevViewRef.current = activeView
  }, [activeView])
  // 面板打开时，点击面板以外的任意区域（包括同一视图内的其他功能按钮）也收起面板
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e) => {
      // 预览与图片入库弹窗（portal 到 body）内的点击不算「点击其他功能」
      if (e.target?.closest?.('[data-file-preview], [data-image-save-modal], [data-dup-save-modal]')) return
      if (panelRef.current && !panelRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])
  // 两个 Tab 各自独立会话：切换 Tab 不清空，上下文不互串
  const [activeTab, setActiveTab] = useState('qa') // 'qa' 知识问答 / 'image' 图片识别
  const [qaMessages, setQaMessages] = useState([])
  const [imageMessages, setImageMessages] = useState([])
  const [qaInput, setQaInput] = useState('')
  const [imageInput, setImageInput] = useState('')
  // 当前 Tab 的消息列表与输入（别名，既有逻辑按当前 Tab 读写，互不干扰）
  const messages = activeTab === 'qa' ? qaMessages : imageMessages
  const setMessages = activeTab === 'qa' ? setQaMessages : setImageMessages
  const input = activeTab === 'qa' ? qaInput : imageInput
  const setInput = activeTab === 'qa' ? setQaInput : setImageInput
  // 统一分析态：知识问答检索 / 图片识别 / 追问回答期间为 true，结束后恢复
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  // 请求在途锁：ref 用于同一 tick 内同步防重复提交（状态读取有延迟），aiSending 仅驱动按钮/输入禁用
  const aiInFlightRef = useRef(false)
  const [aiSending, setAiSending] = useState(false)
  // 当前流式回答的唯一消息 id：token 原地更新这条消息，超时/失败也按 id 收敛为一条
  const streamRef = useRef(null)
  // 长回答折叠：按「Tab:index」记录哪些已展开（默认折叠，>6 段才显示「展开全文」按钮）
  const [expandedAnswers, setExpandedAnswers] = useState({})
  // 目录列表折叠：按「Tab:index」记录哪些已展开（默认折叠，>8 条才显示「查看全部」按钮）
  const [expandedDirLists, setExpandedDirLists] = useState({})
  // 扩展回答：按「Tab:index」记录哪些回答正在生成【扩展建议】（默认不生成，需用户点击）
  const [expandingAnswers, setExpandingAnswers] = useState({})
  // 扩展回答的同步锁：state 更新有延迟，同一 tick 内的重复点击靠它挡住
  const expandingRef = useRef({})
  // 图片消息：完整识别内容展开状态（按消息 id 记录，默认收起，只展示精简概览）
  const [expandedImageFull, setExpandedImageFull] = useState({})
  // 知识问答 Tab：待发送的附件（解析中 / 已解析 / 未解析正文，支持文档与图片）
  const [qaAttachment, setQaAttachment] = useState(null)
  const qaAttachInputRef = useRef(null)
  // 文档消息原始 File（仅内存，用于解析失败后重试；刷新后失效）
  const docFileCacheRef = useRef({})
  // 来源卡片：图片「重新解析」状态（按附件 id 记录已解析 / 解析中）
  const [retriedSourceIds, setRetriedSourceIds] = useState({})
  const [retryingSourceIds, setRetryingSourceIds] = useState({})
  const [history, setHistory] = useState([]) // 历史询问（含完整会话快照，便于点击后直接回放）
  const [showHistory, setShowHistory] = useState(false) // 是否显示历史询问视图（仅知识问答 Tab）
  // 当前对话对应的历史条目：ts + tab，用于把完整消息快照同步进 localStorage
  const activeHistoryTsRef = useRef(0)
  const activeHistoryTabRef = useRef('qa')
  // 当前 AI 会话 ID：同一会话多次存入汇总到同一篇文章；新建对话 / 切换工作空间时更换
  const conversationIdRef = useRef('')
  const ensureConversationId = () => {
    if (!conversationIdRef.current) {
      conversationIdRef.current = `conv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    }
    return conversationIdRef.current
  }
  // 当前图片会话的压缩缩略图（原图 base64 太大，只持久化缩略图）
  const sessionThumbRef = useRef('')
  // recordHistory 后触发一次快照同步（消息 state 更新不会自动触发该 effect）
  const [historySyncTick, setHistorySyncTick] = useState(0)
  // 图片识别 Tab 的会话上下文：本地预览 + VLM 精简概览 / 完整识别；确认入库前不落盘、不写知识库
  const [imageContext, setImageContext] = useState(null)
  // 入库弹窗模式：create 首次存入 / update 更新同一条 / copy 另存为新条目
  const [imageSaveMode, setImageSaveMode] = useState('create')
  // 图片上传前的格式/大小提示（不合规时不进入对话流）
  const [imageUploadHint, setImageUploadHint] = useState('')
  // 图片识别完成后的入库弹窗：目录与分类按选中的工作空间单独加载，避免串用当前端数据
  const [saveModalOpen, setSaveModalOpen] = useState(false)
  // 入库目标：对话区里被点击「存入知识库」的那条消息 id
  const [imageSaveTargetId, setImageSaveTargetId] = useState('')
  // 入库来源 Tab：'qa' 知识问答附件 / 'image' 图片识别；决定目标消息列表与保存片段
  const [saveSourceTab, setSaveSourceTab] = useState('image')
  // 入库内容类型：'image' 图片 / 'doc' 文档附件 / 'qa' 知识问答附件（决定弹窗片段组）
  const [saveSourceType, setSaveSourceType] = useState('image')
  // 目标消息引用：跨列表取目标时兜底（消息可能已被替换）
  const saveTargetMsgRef = useRef(null)
  const [imageSaveForm, setImageSaveForm] = useState({ workspaceId: '', nodeId: '', topicId: '', category: '其他分类', name: '', isP0: false, segments: { ...DEFAULT_SAVE_SEGMENTS } })
  const [imageSaveOptions, setImageSaveOptions] = useState({ nodes: [], categories: [] })
  const [imageSaveOptionsLoading, setImageSaveOptionsLoading] = useState(false)
  const [imageSaveError, setImageSaveError] = useState('')
  // 取消（AbortError）与真实失败分开展示：取消用中性提示，不渲染成系统错误
  const [imageSaveCancelled, setImageSaveCancelled] = useState(false)
  // 同会话绑定：当前会话首次存入后绑定的文章/资源，后续扩展建议默认追加到同一篇
  const [sessionBinding, setSessionBinding] = useState(null)
  const sessionBindingRef = useRef(null)
  const bindingPromiseRef = useRef(null)
  const bindingReqRef = useRef(0)
  // 扩展建议入库方式：append 追加到同一篇（默认）/ new 另存为新条目
  const [appendChoice, setAppendChoice] = useState('append')
  const [imageSaving, setImageSaving] = useState(false)
  const imageSavingRef = useRef(false)
  // 失败后重新打开弹窗时，保留失败原因：重新拉取目录/分类的 effect 不再清空错误文案
  const restoreSaveErrorRef = useRef(false)
  // 入库前置准备（创建默认知识库 / 新建目录）进行中：防止重复点击
  const [saveSetupBusy, setSaveSetupBusy] = useState(false)
  // 入库查重：命中同名称 / 相似提问的已有条目时，先确认「替换 / 另存 / 取消」
  const [dupTarget, setDupTarget] = useState(null)
  const [dupDiff, setDupDiff] = useState(null)
  // 用户对查重弹窗的选择：'replace' 替换原条目 / 'copy' 另存为新条目
  const dupActionRef = useRef('')
  // 查重请求在途锁：state 有延迟，挡住同一 tick 内的重复确认
  const dupCheckingRef = useRef(false)
  // 替换撤销：最近一次替换的旧版本快照（含旧正文），10 分钟内可撤销
  const [undoReplace, setUndoReplace] = useState(() => readReplaceUndo(userId))
  const [undoBusy, setUndoBusy] = useState(false)
  const undoBusyRef = useRef(false)
  // 账号切换时按账号隔离读取撤销快照
  useEffect(() => {
    setUndoReplace(readReplaceUndo(userId))
  }, [userId])
  // 一键创建并存入：默认结构回填后置 true，由 effect 在表单就绪后触发一次真正入库
  const quickSavePendingRef = useRef(false)
  // 默认结构创建中（同步锁，防同一 tick 内重复点击造成重复建库/建目录）
  const saveSetupRef = useRef(false)
  // 一键创建默认结构后待引导的节点：入库成功时派发一次左侧目录引导（不参与入库逻辑）
  const structGuidePendingRef = useRef(null)
  // 一键创建默认结构时新建/复用的工作区：workspaces 上下文刷新晚一拍时作为兜底，避免被误判为「已删除」
  const quickSetupWorkspaceRef = useRef(null)
  const [robotState, setRobotState] = useState('idle') // 'idle' 待机 / 'thinking' 思考 / 'answered' 回复完成
  // 趴框视频：按 robotState 切换动画；thinking/answered 素材若尚未加载成功，自动回退，避免机器人消失或黑屏
  const PERCH_VIDEO = {
    idle: '/assets/images/ai-perch.webm',
    thinking: '/assets/images/ai-thinking.webm',
    answered: '/assets/images/ai-answered.webm', // 预留路径：补上文件后无需改逻辑即可生效
  }
  const perchVideoRef = useRef(null)
  const [perchFailed, setPerchFailed] = useState(false) // 连待机视频都加载失败时，退回静态图
  const [brokenSources, setBrokenSources] = useState([]) // 已确认加载失败、需要跳过的视频源
  const [answeredAvailable, setAnsweredAvailable] = useState(false) // HEAD 确认 answered 素材存在后才启用
  const idleOnceRef = useRef(false) // 待机动画 hover 一次后「单次完整播放」进行中标记
  // answered 视频实测时长：首次加载后写入，之后所有兜底 setTimeout 都按「实测时长 + 1s」计算，
  // 不硬编码毫秒数；未取到时兜底用 4000ms，保证 onEnded 异常时也能回 idle。
  const answeredDurationRef = useRef(4000)
  // answered 动画播完后的「尾帧停留 + 淡出」过渡状态机：
  //  - 'hold'：onEnded 后停在尾帧 500ms（透明度 1）
  //  - 'fade-out'：从 500ms 开始，200ms 内 opacity → 0（缓慢回首帧）
  //  - 'fade-in'：切回 idle 视频后，200ms 内 opacity → 1
  // 避免「一下切回首帧」的突兀感。
  const [answeredExitPhase, setAnsweredExitPhase] = useState(null) // null | 'hold' | 'fade-out' | 'fade-in'
  const answeredExitTimerRef = useRef(null)
  // 清理过渡定时器（组件卸载 / 重新进入 thinking 时调用）
  const clearAnsweredExitTimer = () => {
    if (answeredExitTimerRef.current) {
      clearTimeout(answeredExitTimerRef.current)
      answeredExitTimerRef.current = null
    }
  }
  // answered 兜底回 idle 的定时器：统一调度，便于按实测时长重排、并在 onEnded 后清除。
  // 若用裸 setTimeout，第一条回答会沿用默认 4000ms（定时器在 onCanPlay 之前就已排好），
  // 在 5s 时把仍在播放的 ai-answered.webm 元素卸载，媒体请求被取消 → 控制台报 ERR_ABORTED。
  const answeredFallbackTimerRef = useRef(null)
  const clearAnsweredIdleFallback = () => {
    if (answeredFallbackTimerRef.current) {
      clearTimeout(answeredFallbackTimerRef.current)
      answeredFallbackTimerRef.current = null
    }
  }
  const scheduleAnsweredIdleFallback = (delayMs) => {
    clearAnsweredIdleFallback()
    answeredFallbackTimerRef.current = setTimeout(() => {
      answeredFallbackTimerRef.current = null
      setRobotState((prev) => (prev === 'answered' ? 'idle' : prev))
    }, delayMs)
  }
  // 统一分析态入口：知识问答检索、图片识别与图片追问都只经这里驱动机器人动画
  const startAnalyzing = () => {
    setIsAnalyzing(true)
    setRobotState('thinking')
  }
  // 分析结束且需要「回答完成」动画（沿用既有 answered 尾帧 + 兜底回 idle）
  const finishAnalyzing = () => {
    setIsAnalyzing(false)
    setRobotState('answered')
    scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
  }
  // 分析结束、无需回答动画（图片识别完成 / 失败 / 异常兜底）：直接恢复待机
  const settleAnalyzing = () => {
    setIsAnalyzing(false)
    clearAnsweredExitTimer()
    clearAnsweredIdleFallback()
    setRobotState('idle')
  }
  // answered 视频只有在 HEAD 探测确认存在时才启用；未确认前一律视为缺失，
  // 从源头避免向不存在的 ai-answered.webm 发起请求（不再出现 ERR_ABORTED）。
  // PERCH_VIDEO.answered 预留路径保持不变：补上文件后 mount 探测返回 200 即自动生效。
  const useAnswered = robotState === 'answered' && answeredAvailable && !brokenSources.includes(PERCH_VIDEO.answered)
  const useThinking = robotState === 'thinking'
  let perchSrc = PERCH_VIDEO.idle
  if (useThinking) perchSrc = PERCH_VIDEO.thinking
  else if (useAnswered) perchSrc = PERCH_VIDEO.answered
  const answeredFallback = robotState === 'answered' && !useAnswered
  // answered 素材缺失：回到待机姿态（ai-perch）并静止停在尾帧，不停留在检索动画的中间帧
  const shouldFreeze = answeredFallback
  // 检索中（thinking / answered 有素材时）循环播放；待机默认停在首帧，hover 一次触发单次播放
  const perchShouldPlay = useThinking || useAnswered

  // 预热机器人动画素材：先把三个 webm 完整下载进浏览器缓存，
  // 避免状态快速切换（answered → thinking/idle）时 video 元素被卸载，导致未完成的媒体请求被取消
  // 而在控制台报 net::ERR_ABORTED /assets/images/ai-*.webm
  useEffect(() => {
    Object.values(PERCH_VIDEO).forEach((url) => {
      fetch(url, { cache: 'force-cache' })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => {})
    })
  }, [])

  useEffect(() => {
    const v = perchVideoRef.current
    if (!v) return

    if (shouldFreeze) {
      // answered 素材缺失：直接回到待机姿态（ai-perch）并静止停在尾帧，
      // 不停留在检索动画的中间帧，也不回首帧。等元数据就绪后一次性落帧。
      idleOnceRef.current = false
      v.loop = false
      v.pause()
      const seekToTail = () => {
        try {
          const d = v.duration
          if (d && Number.isFinite(d)) v.currentTime = Math.max(0, d - 0.04)
        } catch {}
      }
      if (v.readyState >= 1) seekToTail()
      else v.addEventListener('loadedmetadata', seekToTail, { once: true })
      return
    }

    if (useThinking) {
      // thinking：检索动画循环播放；进入 thinking 时清理上一轮 answered 的过渡定时器（含兜底回 idle）
      clearAnsweredExitTimer()
      clearAnsweredIdleFallback()
      setAnsweredExitPhase(null)
      idleOnceRef.current = false
      v.loop = true
      v.play().catch(() => {})
    } else if (useAnswered) {
      // answered：单次完整播放，从 0 秒开始；播完由 onEnded 触发「停留 2s → 淡出 → 回 idle」
      clearAnsweredExitTimer()
      setAnsweredExitPhase(null)
      idleOnceRef.current = false
      v.loop = false
      try { if (v.currentTime !== 0) v.currentTime = 0 } catch {}
      v.play().catch(() => {})
    } else {
      // 待机：默认停在趴框首帧；若正在「单次待机播放」则不打断，让其自然播完回到趴框
      v.loop = false
      if (!idleOnceRef.current) {
        v.pause()
        try { if (v.currentTime > 0) v.currentTime = 0 } catch {}
      }
    }
  }, [perchShouldPlay, perchSrc, shouldFreeze, open])

  // 前置探测 answered 素材是否就绪：idle 阶段即确认并预标记「缺失」，
  // 避免「thinking → answered」切换瞬间才 404 再回退，引发视频重建/闪烁卡顿。
  useEffect(() => {
    let cancelled = false
    fetch(PERCH_VIDEO.answered, { method: 'HEAD' })
      .then((r) => { if (!cancelled) setAnsweredAvailable(!!r.ok) })
      .catch(() => { if (!cancelled) setAnsweredAvailable(false) })
    return () => { cancelled = true }
  }, [])

  // hover 一次：触发待机动画完整播放一遍（不循环），播完经 onEnded 自然回到趴框首帧
  const handlePerchEnter = () => {
    if (robotState === 'idle' && perchSrc === PERCH_VIDEO.idle && !perchFailed) {
      idleOnceRef.current = true
      const v = perchVideoRef.current
      if (v) {
        v.loop = false
        try { v.currentTime = 0 } catch {}
        v.play().catch(() => {})
      }
    }
  }
  const listRef = useRef(null)
  // 指向最新一条用户消息的 DOM 节点，用于发送后精确定位滚动（避免被底部输入框遮挡）
  const userMsgAnchorRef = useRef(null)
  // 右下角机器人：可拖拽悬浮定位
  const robotRef = useRef(null)
  const dragRef = useRef({ active: false, startX: 0, startY: 0, startLeft: 0, startTop: 0, moved: false })
  const [robotPos, setRobotPos] = useState(null) // null = 默认右下角；刷新后始终归位，不读上次拖动位置
  const [dragging, setDragging] = useState(false)
  const [robotHovered, setRobotHovered] = useState(false)

  // 限制机器人不能拖出可视区域
  const clampRobotPos = (left, top) => {
    const el = robotRef.current
    const w = el ? el.offsetWidth : 160
    const h = el ? el.offsetHeight : 160
    const maxLeft = Math.max(0, window.innerWidth - w)
    const maxTop = Math.max(0, window.innerHeight - h)
    return { left: Math.min(Math.max(0, left), maxLeft), top: Math.min(Math.max(0, top), maxTop) }
  }

  const handleDragStart = (e) => {
    const el = robotRef.current
    const rect = el ? el.getBoundingClientRect() : null
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: rect ? rect.left : (robotPos?.x ?? window.innerWidth - 184),
      startTop: rect ? rect.top : (robotPos?.y ?? window.innerHeight - 184),
      moved: false,
    }
    setDragging(true)
    e.preventDefault()
  }

  const handleDragMove = (e) => {
    const d = dragRef.current
    if (!d.active) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true
    const { left, top } = clampRobotPos(d.startLeft + dx, d.startTop + dy)
    setRobotPos({ x: left, y: top })
  }

  const handleDragEnd = () => {
    const d = dragRef.current
    if (!d.active) return
    d.active = false
    setDragging(false)

    if (!d.moved) {
      // 移动距离 < 5px，判定为点击 → 打开对话面板
      setOpen(true)
      setRobotState('idle')
      return
    }
    const el = robotRef.current
    const rect = el ? el.getBoundingClientRect() : null
    const { left, top } = clampRobotPos(rect ? rect.left : d.startLeft, rect ? rect.top : d.startTop)
    setRobotPos({ x: left, y: top })
    // 不再写 localStorage：刷新后自动归位右下角
  }

  useEffect(() => {
    const onMove = (e) => handleDragMove(e)
    const onUp = () => handleDragEnd()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 判断用户是否停在滚动容器底部附近（距底 < 100px 才允许自动滚；用户向上翻旧消息时不强制拉回）
  const isNearBottom = () => {
    const el = listRef.current
    if (!el) return false
    return el.scrollHeight - el.scrollTop - el.clientHeight < 100
  }

  // 消息列表滚动定位：
  // 1) 最新一条是用户消息 → 滚到该消息位置（中上部，预留顶部/底部输入框高度）
  // 2) 其他情况（AI 回答、thinking）→ 仅当用户原本在底部附近才滚到底
  useEffect(() => {
    if (!open || !listRef.current) return

    const lastMsg = messages[messages.length - 1]
    if (lastMsg?.role === 'user' && userMsgAnchorRef.current) {
      requestAnimationFrame(() => {
        const el = userMsgAnchorRef.current
        if (!el) return
        const container = listRef.current
        if (!container) return
        // 让用户消息出现在可视区中上部：offsetTop - 80px（顶部留白，避免贴顶）
        container.scrollTop = Math.max(0, el.offsetTop - 80)
      })
      return
    }

    if (isNearBottom()) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages, open])

  // 知识库检索兜底文案（检索无结果时）
  const EMPTY_RESULT_MSG = '未找到相关记录，可以换个关键词或补充资料'

  // 统一检索入口：调用后端 /api/ai/rag-answer（服务端按 user_id+platform 独立检索 top5 片段 + LLM 流式生成）
  // 行为：
  //   1) 首字到达 → 立即把 AI 空消息上屏并切 answered，之后逐 token 打字机追加
  //   2) done 事件 → 用最终 content 覆盖最后一条 AI 消息，并挂上 sources 来源卡片
  //   3) fallback 事件（拒答/超时/后端错误）→ 直接展示兜底文案
  //   4) 整体 8s 兜底超时；fetch 异常时降级为纯检索卡片模式（不影响展示）
  //   5) 返回 { __streamed: true }，runThinkingFlow 检测到后不再重复追加消息
  const RAG_CLIENT_TIMEOUT_MS = 8000
  const RAG_HISTORY_LIMIT = 10 // 每次请求携带最近 10 条历史（约 5 轮）
  // ctx 仅在「图片识别」Tab 追问时传入；知识问答 Tab 一律传 null，保证两个 Tab 上下文不互串
  // targetTab：历史重问时显式指定写入哪个消息列表，避免切 Tab 期间写错列表
  const buildRetrievalAnswer = async (text, ctx = null, targetTab = activeTab) => {
    const applyMessages = targetTab === 'qa' ? setQaMessages : setImageMessages
    const targetMessages = targetTab === 'qa' ? qaMessages : imageMessages
    // 图片上下文：本轮带图用本轮描述，图片 Tab 的后续追问沿用当前 imageContext
    const sessionImageContext = ctx?.description ? ctx : null
    // 历史消息（不含本轮提问）：只保留 role/content，assistant 与后端 history 口径对齐
    const requestHistory = targetMessages
      .filter((m) => (m.role === 'user' || m.role === 'ai') && String(m.content || '').trim())
      .slice(-RAG_HISTORY_LIMIT)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content || '').slice(0, 800) }))

    const attachTemporaryImagePreview = (results) => {
      const previewUrl = ctx?.previewUrl
      if (!previewUrl) return results || []
      return (results || []).map((r) => (
        r?.temporary && r.sourceType === 'temporary-image' && !r.previewUrl
          ? { ...r, previewUrl }
          : r
      ))
    }

    let user_id = ''
    try { user_id = (await getCurrentUserId()) || '' } catch { user_id = '' }

    // 文档附件上下文：正文按上限截断后拼进提问（纯前端注入，后端 RAG 逻辑不变）
    const attachmentText = String(ctx?.text || '').trim().slice(0, DOC_PROMPT_LIMIT)
    const questionForModel = attachmentText
      ? `【用户上传的附件《${ctx.fileName || '未命名文档'}》内容节选】\n${attachmentText}\n\n【用户问题】${text}`
      : text

    // 每条 RAG 回答都有稳定且唯一的 id：整个请求内只这一条助手消息，token 全部原地更新
    const aiMsgId = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    // 流式状态登记到 ref：15s 兜底超时时按同一个 id 收敛为一条错误消息
    const streamToken = { id: aiMsgId, tab: targetTab, cancelled: false }
    streamRef.current = streamToken
    let streamedText = ''
    // 是否已经在界面上占位（首字 / 超时兜底）：决定 catch 里是覆盖还是交给上层追加
    let streamingStarted = false

    // 幂等 upsert：按 id 原地更新，不存在才追加；不再按数组下标定位（下标在 setState 队列里不可靠）
    const upsertAiMessage = (patch) => {
      applyMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === aiMsgId)
        if (idx < 0) return [...prev, { role: 'ai', id: aiMsgId, ragAnswer: true, ...patch }]
        const next = prev.slice()
        next[idx] = { ...next[idx], ...patch }
        return next
      })
    }

    const t0 = Date.now()
    const timer = setTimeout(() => {
      // 首字未到即超时：按同一个 id 上屏兜底；之后若 done 才到达，仍原地覆盖这一条
      if (streamingStarted) return
      streamingStarted = true
      upsertAiMessage({ content: '抱歉，小知思考超时了，你可以换个关键词再试一次。' })
      setIsAnalyzing(false)
      setRobotState('answered')
      scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
    }, RAG_CLIENT_TIMEOUT_MS)

    try {
      const resp = await fetch('/api/ai/rag-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({
          question: questionForModel,
          user_id,
          platform: currentPlatform,
          stream: true,
          ...(requestHistory.length ? { history: requestHistory } : {}),
          ...(sessionImageContext?.description
            ? { imageContext: { fileName: sessionImageContext.fileName || '', description: sessionImageContext.description } }
            : {}),
          ...(ctx?.source ? { sources: [ctx.source] } : {}),
        }),
      })
      if (!resp.ok || !resp.body) throw new Error(`rag-answer ${resp.status}`)

      const reader = resp.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let done = false
      // 收到 done/fallback 后不再处理后续事件，但继续把响应体读完：
      // 直接 break 会让浏览器取消未读完的响应流，控制台报 net::ERR_ABORTED /api/ai/rag-answer
      let settled = false
      while (!done) {
        const { done: rd, value } = await reader.read()
        if (rd) break
        buffer += decoder.decode(value, { stream: true })
        if (settled) continue
        let idx
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).replace(/\r$/, '')
          buffer = buffer.slice(idx + 1)
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (!payload) continue
          let evt = null
          try { evt = JSON.parse(payload) } catch { continue }

          if (evt?.type === 'token' && evt.text) {
            // 已被上层判定超时/失败：丢弃后续 token，避免在错误消息之外再冒出碎片
            if (streamToken.cancelled) continue
            // 首字到达：只登记一次状态切换，消息由 upsert 按 id 原地更新
            if (!streamingStarted) {
              streamingStarted = true
              setIsAnalyzing(false)
              setRobotState('answered')
              console.log('[AI RAG] 首字到达，耗时ms:', Date.now() - t0)
            }
            streamedText += evt.text
            upsertAiMessage({ content: streamedText })
          } else if (evt?.type === 'done') {
            // done：用最终 content 覆盖（后端可能强制拒答），并挂来源卡片
            clearTimeout(timer)
            settled = true
            if (streamToken.cancelled) continue
            const finalContent = evt.content || streamedText
            // 未找到时只显示该提示 + 命中的来源卡片，不追加其他回答
            const finalResults = attachTemporaryImagePreview(evt.sources || [])
            // 无 token（如直接拒答）也走同一 id：一次响应始终只有一条助手消息
            upsertAiMessage({ content: finalContent, results: finalResults, ragAnswer: true })
            if (!streamingStarted) {
              streamingStarted = true
              setIsAnalyzing(false)
              setRobotState('answered')
            }
            console.log('[AI RAG] done，总耗时ms:', Date.now() - t0, { 片段数: finalResults.length, refused: evt.refused })
            scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
          } else if (evt?.type === 'fallback') {
            // 拒答/超时/后端错误：直接展示兜底文案
            clearTimeout(timer)
            settled = true
            if (streamToken.cancelled) continue
            const fbContent = evt.content || '知识库中未找到相关信息。'
            const fbResults = attachTemporaryImagePreview(evt.sources || [])
            upsertAiMessage({ content: fbContent, results: fbResults, ragAnswer: true })
            if (!streamingStarted) streamingStarted = true
            setIsAnalyzing(false)
            setRobotState('answered')
            scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
            console.log('[AI RAG] fallback:', fbContent, '总耗时ms:', Date.now() - t0)
          }
        }
      }
      clearTimeout(timer)
      return { __streamed: true, results: [] }
    } catch (e) {
      clearTimeout(timer)
      // 上层（15s 兜底）已判定超时并按同一 id 写入错误消息：这里不再重复写
      if (streamToken.cancelled) return { __streamed: true, results: [] }
      console.warn('[AI RAG] SSE 调用失败，降级为纯检索卡片:', e?.message || e)
      // 降级：退回原有关键词检索卡片（后端不可用时不白屏）
      const results = await searchKnowledgeBase(text, currentPlatform, currentWorkspace?.id)
      let content = EMPTY_RESULT_MSG
      if (results && results.length > 0) {
        const hasDir = results.some((r) => r.type === 'dir')
        const hasDoc = results.some((r) => r.type !== 'dir')
        if (hasDir && !hasDoc) content = '找到以下相关目录/资料：'
        else if (hasDir && hasDoc) content = `为你找到 ${results.length} 条相关内容（含相关目录/资料）：`
        else content = `为你找到 ${results.length} 条相关内容：`
      }
      const finalResults = results || []
      // 已经流式上屏（或已用同一 id 上屏超时兜底）：原地覆盖这一条，避免再追加一条助手消息
      if (streamingStarted) {
        upsertAiMessage({ content, results: finalResults, ragAnswer: true })
        setIsAnalyzing(false)
        setRobotState('answered')
        scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
        return { __streamed: true, results: [] }
      }
      return { content, results: finalResults }
    }
  }

  // 「扩展回答」：用户点击后带 expand=true 重新请求，只生成【扩展建议】通用经验段。
  // 知识库段与来源卡片保持原样不动；扩展内容单独存在消息的 expansion 字段，不进入 results。
  const handleExpandAnswer = async (index, msg, targetTab = activeTab) => {
    const key = `${targetTab}:${index}`
    if (!msg || msg.expansion) return
    // 只用本功能自己的同步锁：RAG 主请求的 aiInFlightRef 会比 isAnalyzing 晚释放，
    // 旧逻辑在这里静默 return，导致第一次点击看起来没反应（要点第二次才生效）
    if (expandingRef.current[key] || expandingAnswers[key]) return
    expandingRef.current[key] = true
    const list = targetTab === 'qa' ? qaMessages : imageMessages
    const applyMessages = targetTab === 'qa' ? setQaMessages : setImageMessages
    // 该条回答对应的用户提问：向前找到最近一条用户消息
    let questionText = ''
    for (let j = index - 1; j >= 0; j -= 1) {
      if (list[j]?.role === 'user') { questionText = String(list[j].content || '').trim(); break }
    }
    if (!questionText) {
      notify?.('未找到对应的提问，无法生成扩展建议')
      return
    }
    setExpandingAnswers((prev) => ({ ...prev, [key]: true }))
    try {
      let user_id = ''
      try { user_id = (await getCurrentUserId()) || '' } catch { user_id = '' }
      const history = list
        .slice(0, index)
        .filter((m) => (m.role === 'user' || m.role === 'ai') && String(m.content || '').trim())
        .slice(-6)
        .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content || '').slice(0, 800) }))
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 12000)
      const resp = await fetch('/api/ai/rag-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({
          question: questionText,
          user_id,
          platform: currentPlatform,
          stream: false,
          expand: true,
          kbAnswer: String(msg.content || '').slice(0, 1500),
          ...(history.length ? { history } : {}),
        }),
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (!resp.ok) throw new Error(`expand ${resp.status}`)
      const data = await resp.json()
      if (!data?.expansion) throw new Error(data?.expansionFallback ? '扩展建议生成失败' : '扩展内容为空')
      applyMessages((prev) => prev.map((m, idx) => (
        (m === msg || (idx === index && m?.role === 'ai' && !m.kind))
          ? { ...m, expansion: data.expansion, expansionLabel: data.expansionLabel || '非知识库内容，仅供参考' }
          : m
      )))
      console.log('[AI扩展] 生成成功，字数:', String(data.expansion).length)
    } catch (e) {
      console.warn('[AI扩展] 生成失败:', e?.message || e)
      notify?.('扩展建议生成失败，请稍后重试')
    } finally {
      delete expandingRef.current[key]
      setExpandingAnswers((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }

  // 新建对话：只清空当前 Tab 的会话，另一个 Tab 的会话保持不变
  const clearChat = () => {
    setShowHistory(false)
    // 断开与历史条目的同步，避免把空会话写回已保存的记录
    activeHistoryTsRef.current = 0
    sessionThumbRef.current = ''
    conversationIdRef.current = ''
    sessionBindingRef.current = null
    bindingPromiseRef.current = null
    setSessionBinding(null)
    setAppendChoice('append')
    if (activeTab === 'image') {
      setImageMessages([])
      setImageInput('')
      setImageContext(null)
      setImageUploadHint('')
      setSaveModalOpen(false)
      setImageSaveTargetId('')
      setImageSaveError('')
    } else {
      setQaMessages([])
      setQaInput('')
    }
    setIsAnalyzing(false)
    setRobotState('idle')
  }

  // 切换 Tab：各自会话保留；历史询问两个 Tab 共用，按标签区分来源
  const switchTab = (tab) => {
    if (tab === activeTab) return
    setActiveTab(tab)
  }

  const historyKey = `kb_ai_history_${currentPlatform}`
  // 读取当前平台下的历史询问（localStorage 持久化，含完整会话快照，最多 30 条）
  useEffect(() => {
    setShowHistory(false)
    setHistory(readChatHistory(historyKey))
    activeHistoryTsRef.current = 0
    activeHistoryTabRef.current = 'qa'
    sessionThumbRef.current = ''
    conversationIdRef.current = ''
    sessionBindingRef.current = null
    bindingPromiseRef.current = null
    setSessionBinding(null)
  }, [historyKey])

  // 确认已无任何工作区时：清空历史询问残留（这些历史都属于已删除的工作区），
  // 必须等 workspacesLoaded 为 true 才清，避免首屏加载中（空数组）误删真实历史。
  useEffect(() => {
    if (!workspacesLoaded || workspaces.length > 0) return
    setHistory([])
    setShowHistory(false)
    activeHistoryTsRef.current = 0
    activeHistoryTabRef.current = 'qa'
    sessionThumbRef.current = ''
    conversationIdRef.current = ''
    sessionBindingRef.current = null
    bindingPromiseRef.current = null
    setSessionBinding(null)
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('kb_ai_history_'))
        .forEach((k) => localStorage.removeItem(k))
    } catch {}
  }, [workspacesLoaded, workspaces.length])

  // ===== 会话按工作空间隔离 =====
  // 删除工作空间 / 切换工作空间时，AI 会话不能跨空间串数据：
  // - 删除：丢弃被删空间的会话缓存；若删的是当前所在空间，立即回到空白初始态
  // - 切换：旧会话存入内存缓存，新空间有缓存则恢复，否则空白
  const wsSessionCacheRef = useRef(new Map())
  const prevSessionWsIdRef = useRef('')
  // 会话回到初始空白态（消息 / 临时图片上下文 / 待存入数据 / 入库弹窗）
  const resetAiSessionState = () => {
    setQaMessages([])
    setImageMessages([])
    setQaInput('')
    setImageInput('')
    setQaAttachment(null)
    docFileCacheRef.current = {}
    setImageContext(null)
    setImageUploadHint('')
    setPreviewResource(null)
    setExpandedAnswers({})
    setExpandedDirLists({})
    setExpandedImageFull({})
    setRetriedSourceIds({})
    setRetryingSourceIds({})
    sessionThumbRef.current = ''
    activeHistoryTsRef.current = 0
    activeHistoryTabRef.current = 'qa'
    conversationIdRef.current = ''
    sessionBindingRef.current = null
    bindingPromiseRef.current = null
    setSessionBinding(null)
    setAppendChoice('append')
    setImageSaveTargetId('')
    saveTargetMsgRef.current = null
    setSaveModalOpen(false)
    setImageSaveForm({ workspaceId: '', nodeId: '', topicId: '', category: '其他分类', name: '', isP0: false, segments: { ...DEFAULT_SAVE_SEGMENTS } })
    setImageSaveOptions({ nodes: [], categories: [] })
    setImageSaveError('')
    setImageSaveCancelled(false)
  }

  // 删除信号：必须在「切换空间」effect 之前执行，此时 prevSessionWsIdRef 还指向被删空间
  useEffect(() => {
    const deletedId = aiReset?.id || ''
    if (!deletedId) return
    wsSessionCacheRef.current.delete(deletedId)
    if (deletedId === prevSessionWsIdRef.current || deletedId === (currentWorkspace?.id || '')) {
      resetAiSessionState()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiReset?.epoch])

  // 切换工作空间：保存旧空间会话 → 恢复新空间会话（无缓存则空白）
  useEffect(() => {
    const nextId = currentWorkspace?.id || ''
    const prevId = prevSessionWsIdRef.current
    if (nextId === prevId) return
    // 一键创建并存入进行中：新建出来的工作区就是本次入库目标，
    // 此时若按「切换空间」重置会话，会连带关掉入库弹窗并中断这次保存
    if (saveSetupRef.current) {
      prevSessionWsIdRef.current = nextId
      return
    }
    if (prevId) {
      wsSessionCacheRef.current.set(prevId, {
        qa: qaMessages,
        image: imageMessages,
        qaInput,
        imageInput,
        imageContext,
        conversationId: conversationIdRef.current,
      })
    }
    prevSessionWsIdRef.current = nextId
    const cached = nextId ? wsSessionCacheRef.current.get(nextId) : null
    resetAiSessionState()
    if (cached) {
      setQaMessages(cached.qa || [])
      setImageMessages(cached.image || [])
      setQaInput(cached.qaInput || '')
      setImageInput(cached.imageInput || '')
      setImageContext(cached.imageContext || null)
      conversationIdRef.current = cached.conversationId || ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id])

  // tab：记录来源（qa 知识问答 / image 图片识别）；kind：图片识别里区分「上传识别」与「追问」
  // extra：条目级快照信息（缩略图、图片上下文、标题等）；返回该条目的 ts，供后续同步使用
  const recordHistory = (text, key, tab = 'qa', kind = '', extra = {}) => {
    const normalized = String(text || '').trim()
    if (!normalized) return 0
    const ts = Date.now()
    const conversationId = ensureConversationId()
    setHistory((prev) => {
      const next = [
        {
          text: normalized,
          key,
          tab,
          kind,
          ts,
          title: extra.title || normalized,
          messages: [],
          conversationId,
          ...extra,
        },
        ...prev.filter((h) => !(h.text === normalized && (h.tab || 'qa') === tab)),
      ].slice(0, HISTORY_LIMIT)
      return writeChatHistory(historyKey, next)
    })
    activeHistoryTsRef.current = ts
    activeHistoryTabRef.current = tab
    setHistorySyncTick((v) => v + 1)
    return ts
  }

  // 把当前 Tab 的完整对话同步进「当前历史条目」：刷新 / 重开后点击历史即可完整回放
  useEffect(() => {
    const ts = activeHistoryTsRef.current
    if (!ts || activeHistoryTabRef.current !== activeTab) return
    // 请求 / 流式在途时不落历史快照：只保存最终完整回答，不保存中间 token 片段
    if (aiSending || isAnalyzing) return
    const msgs = activeTab === 'qa' ? qaMessages : imageMessages
    if (!msgs.length) return
    // 流式回答会高频更新消息，防抖后再落库，避免频繁写 localStorage
    const timer = setTimeout(() => {
      setHistory((prev) => {
        const idx = prev.findIndex((h) => h.ts === ts)
        if (idx < 0) return prev
        const item = prev[idx]
        const snapshot = { messages: serializeMessages(msgs) }
        if (activeTab === 'image') {
          snapshot.thumbnail = sessionThumbRef.current || item.thumbnail || ''
          if (imageContext) {
            snapshot.imageName = imageContext.fileName || item.imageName || ''
            snapshot.imageType = imageContext.fileType || item.imageType || ''
            snapshot.vlm = {
              summary: imageContext.summary || '',
              description: imageContext.description || '',
              contextText: imageContext.contextText || '',
              messageId: imageContext.messageId || '',
            }
          }
          const savedInfo = buildSavedSummary(msgs)
          snapshot.saved = savedInfo.saved
          if (savedInfo.saved) {
            snapshot.savedLabel = savedInfo.label || item.savedLabel || ''
            snapshot.imageUrl = savedInfo.imageUrl || item.imageUrl || ''
          }
        }
        const next = [...prev]
        next[idx] = { ...item, ...snapshot }
        return writeChatHistory(historyKey, next)
      })
    }, 600)
    return () => clearTimeout(timer)
  }, [qaMessages, imageMessages, imageContext, activeTab, historyKey, historySyncTick, aiSending, isAnalyzing])

  // 删除单条历史询问
  const removeHistory = (ts) => {
    setHistory((prev) => writeChatHistory(historyKey, prev.filter((h) => h.ts !== ts)))
  }

  // 清空全部历史询问
  const clearHistory = () => {
    setHistory([])
    activeHistoryTsRef.current = 0
    try { localStorage.removeItem(historyKey) } catch {}
  }

  // 历史列表时间：当天只显示 HH:mm，跨天显示 MM-DD HH:mm
  const formatHistoryTime = (ts) => {
    if (!ts) return ''
    const d = new Date(ts)
    if (Number.isNaN(d.getTime())) return ''
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    const sameDay = d.toDateString() === new Date().toDateString()
    return sameDay ? `${hh}:${mm}` : `${d.getMonth() + 1}-${d.getDate()} ${hh}:${mm}`
  }

  // 点击历史项：优先直接回放已保存的完整会话；旧版本条目（无快照）才退回重问兜底
  const askFromHistory = (item) => {
    if (isAnalyzing) return
    setShowHistory(false)
    const itemTab = item.tab === 'image' ? 'image' : 'qa'
    setActiveTab(itemTab)
    activeHistoryTsRef.current = item.ts
    activeHistoryTabRef.current = itemTab
    // 恢复该历史条目所属的 AI 会话 ID：后续存入继续汇总到同会话绑定的文章
    conversationIdRef.current = String(item.conversationId || '')
    sessionBindingRef.current = null
    bindingPromiseRef.current = null
    setSessionBinding(null)

    if (Array.isArray(item.messages) && item.messages.length) {
      if (itemTab === 'qa') {
        setQaMessages(hydrateMessages(item.messages, item))
        setQaInput('')
        return
      }
      setImageMessages(hydrateMessages(item.messages, item))
      setImageInput('')
      sessionThumbRef.current = item.thumbnail || ''
      if (item.vlm?.description) {
        // 恢复图片上下文：后续追问直接用概览 + 完整识别，无需重传原图
        setImageContext({
          fileName: item.imageName || item.title || '历史图片',
          fileType: item.imageType || 'image/png',
          previewUrl: item.imageUrl || item.thumbnail || '',
          file: null,
          summary: item.vlm.summary || '',
          description: item.vlm.description || '',
          contextText: item.vlm.contextText || '',
          messageId: item.vlm.messageId || '',
        })
      } else {
        setImageContext(null)
      }
      return
    }

    if (itemTab === 'image') {
      // 旧版本条目没有快照：不把它当作当前会话同步目标，避免用提示消息覆盖原记录
      activeHistoryTsRef.current = 0
      sessionThumbRef.current = ''
      setImageMessages((prev) => [...prev, {
        role: 'ai', kind: 'image-hint',
        content: '该记录来自旧版本，仅保留了提问文字；可直接上传图片继续识别，或重新提问。', results: [],
      }])
      return
    }

    setQaMessages((prev) => [...prev, { role: 'user', content: item.text, helpGuide: isHelpGuideKey(item.key) }])
    recordHistory(item.text, item.key, 'qa')
    let builder = () => buildRetrievalAnswer(item.text, null, 'qa')
    if (item.key === 'tree') builder = buildDirectoryAnswer
    else if (item.key === 'forms') builder = buildFormsAnswer
    else if (item.key === 'next') builder = buildNextStepAnswer
    runThinkingFlow(builder, 'qa')
  }

  // 思考态由「实际请求 + 最低展示时长」共同决定：thinking 视频是循环素材，不写死素材时长
  // 本地查询通常瞬间返回（实测 ~75ms），若最低展示太短，思考动画一闪而过、肉眼无法分辨「检索中」，
  // 因此这里给到一个明显可感知的窗口（约 3.5s，覆盖思考动画约 1 个完整循环）。
  const MIN_THINKING_MS = 3500
  const AI_REQUEST_TIMEOUT_MS = 15000

  // 「思考 → 回答」状态机：
  // 1) 先进入 thinking 并渲染加载占位；2) 并行等待「查询结果（带 15s 超时）+ 最短展示时长」；
  // 3) 只有两者都完成后才切 answered；4) 约 2.5s 后回 idle；超时/异常则给出兜底并恢复输入。
  // targetTab：回答写入哪个 Tab 的消息列表。默认当前 Tab；从历史重问时显式传 'qa'，
  // 避免 setActiveTab 异步生效前拿到旧 Tab 的 setter，导致答案写进另一个列表（表现为助手回答空白）。
  const runThinkingFlow = (buildAnswer, targetTab = activeTab) => {
    // 同步锁：一次提问只允许一路请求在途，避免同一 tick 内重复提交
    if (aiInFlightRef.current) return
    aiInFlightRef.current = true
    setAiSending(true)
    // 清掉上一轮的流式登记：避免本轮异常时误覆盖上一条回答
    streamRef.current = null
    const applyMessages = targetTab === 'qa' ? setQaMessages : setImageMessages
    startAnalyzing()
    console.log('[AI状态] → thinking')
    const queryPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('AI 检索超时')), AI_REQUEST_TIMEOUT_MS)
      Promise.resolve()
        .then(() => buildAnswer())
        .then((answer) => { clearTimeout(timer); resolve(answer) })
        .catch((err) => { clearTimeout(timer); reject(err) })
    })
    const minDelay = new Promise((resolve) => setTimeout(resolve, MIN_THINKING_MS))
    Promise.all([queryPromise, minDelay])
      .then(([answer]) => {
        // RAG 流式回答（buildRetrievalAnswer）已在首字上屏并逐 token 渲染，这里只收口分析态
        if (answer && typeof answer === 'object' && answer.__streamed) {
          console.log('[AI状态] RAG 流式已自行上屏，等待 2.5s 后回 idle')
          setIsAnalyzing(false)
          scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
          return
        }
        const msg = typeof answer === 'string'
          ? { role: 'ai', content: answer }
          : { role: 'ai', content: answer?.content, results: answer?.results || [] }
        applyMessages((prev) => [...prev, msg])
        finishAnalyzing()
        console.log('[AI状态] → answered', { content: answer?.content ?? answer, resultCount: answer?.results?.length ?? 0 })
      })
      .catch((err) => {
        // 查询异常或超时：给出兜底提示并恢复输入（回 idle，解除输入框/快捷按钮禁用）
        console.warn('[AI状态] 查询异常/超时 → idle', err?.message || err)
        const content = '抱歉，检索暂时不可用或超时，请稍后再试。'
        const streaming = streamRef.current
        if (streaming?.id) {
          // 已开始流式：标记取消（后续 token/done 不再写入），并按同一 id 收敛为一条错误消息
          streaming.cancelled = true
          applyMessages((prev) => {
            const idx = prev.findIndex((m) => m.id === streaming.id)
            if (idx < 0) return [...prev, { role: 'ai', id: streaming.id, content, ragAnswer: true }]
            const next = prev.slice()
            next[idx] = { ...prev[idx], content, results: [], ragAnswer: true }
            return next
          })
        } else {
          // 未进入流式（纯检索类回答）：覆盖最后一条助手消息，避免追加第二条
          applyMessages((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.role === 'ai' && !last.kind) {
              const next = prev.slice()
              next[next.length - 1] = { ...last, content, results: [] }
              return next
            }
            return [...prev, { role: 'ai', content }]
          })
        }
        settleAnalyzing()
      })
      .finally(() => {
        aiInFlightRef.current = false
        setAiSending(false)
        streamRef.current = null
      })
  }

  // —— 快捷问题①：下一步怎么做？根据工作空间/目录/附件给引导 ——
  const buildNextStepAnswer = async () => {
    const [nodes, resources] = await Promise.all([fetchTreeNodes(currentPlatform), fetchAllStageResources()])
    console.log('[AI快捷·下一步] 上下文:', {
      workspaceCount: workspaces.length,
      currentWorkspace: currentWorkspace?.name || null,
      dirCount: nodes?.length || 0,
      resourceCount: resources?.length || 0,
    })
    let content
    if (workspaces.length === 0 || !currentWorkspace) {
      content = '当前还没有工作空间，先去「新增知识库」创建一个工作空间，再往里建目录、上传资料。'
    } else if (!nodes || nodes.length === 0) {
      content = '工作空间已就绪，但还没有目录。下一步建议：在左侧新建目录节点（如「战略定位与规划」），先把知识分类搭起来。'
    } else if (!resources || resources.length === 0) {
      content = `已有 ${nodes.length} 个目录，但还没有附件。下一步建议：进入具体目录上传文档 / 表格，充实行业洞察、产品定位等资料。`
    } else {
      content = `知识库结构已完善：${nodes.length} 个目录、${resources.length} 个附件。可以继续补充资料，或点下方目录 / 附件卡片直接查看。`
    }
    const results = (nodes || []).map((n) => ({
      type: 'dir',
      id: `dir-${n.id}`,
      nodeId: n.id,
      title: n.name || '未命名目录',
      summary: n.description || '知识库目录',
      category: '目录',
    }))
    return { content, results }
  }

  // —— 快捷问题②：查看知识库目录（列出当前工作空间的 kb_tree_nodes） ——
  const buildDirectoryAnswer = async () => {
    const nodes = await fetchTreeNodes(currentPlatform)
    console.log('[AI快捷·查看知识库目录] 结果行数:', nodes?.length || 0, nodes?.map((n) => n.name))
    if (!nodes || nodes.length === 0) {
      return { content: '当前工作空间下还没有目录，可先在左侧「知识库」里新建目录节点。', results: [] }
    }
    const results = nodes.map((n) => ({
      type: 'dir',
      id: `dir-${n.id}`,
      nodeId: n.id,
      title: n.name || '未命名目录',
      summary: n.description || '知识库目录',
      category: '目录',
    }))
    return { content: `当前工作空间下共有 ${nodes.length} 个目录：`, results }
  }

  // —— 快捷问题③：手边表单有哪些（列出当前工作空间的 kb_stage_resources） ——
  const buildFormsAnswer = async () => {
    const resources = await fetchAllStageResources()
    console.log('[AI快捷·手边表单] 结果行数:', resources?.length || 0, resources?.map((r) => r.name || r.file_name))
    if (!resources || resources.length === 0) {
      return { content: '当前工作空间下还没有附件，可到对应目录里上传文档 / 表格。', results: [] }
    }
    const results = resources.map((r) => ({
      type: 'resource',
      id: r.id,
      title: r.name || r.file_name || '未命名资源',
      summary: r.file_name || r.name || '',
      category: r.category || '其他分类',
      fileName: r.file_name || r.name || 'download',
      fileUrl: r.file_url || r.storage_path || '',
    }))
    return { content: `为你找到 ${resources.length} 个附件：`, results }
  }

  const handleQuickQuestion = (key, text, e) => {
    e?.stopPropagation()
    console.log('[AI快捷·点击]', { key, text, isAnalyzing })
    if (isAnalyzing) {
      console.warn('[AI快捷·点击] 正在思考中，忽略本次点击')
      return
    }
    setMessages((prev) => [...prev, { role: 'user', content: text }])
    recordHistory(text, key)
    console.log('[AI快捷·点击] 用户消息已上屏，即将进入 thinking')
    let builder
    if (key === 'tree') builder = buildDirectoryAnswer
    else if (key === 'forms') builder = buildFormsAnswer
    else builder = buildNextStepAnswer
    runThinkingFlow(builder)
  }

  // 动态引导问题点击：直接用对应 query 走现有 RAG 检索链路（与手输提问同路径，不新增本地问答 builder）
  const handleGuideQuestion = (q, e) => {
    e?.stopPropagation()
    const key = q?.key || 'guide'
    const text = String(q?.text || '').trim()
    const query = String(q?.query || text).trim()
    console.log('[AI引导·点击]', { key, text, query, isAnalyzing })
    if (!query || isAnalyzing) {
      if (isAnalyzing) console.warn('[AI引导·点击] 正在思考中，忽略本次点击')
      return
    }
    // helpGuide 标记：操作指引类问题未命中时展示「查看帮助中心」提示（不本地硬编码业务答案）
    setMessages((prev) => [...prev, { role: 'user', content: text, helpGuide: isHelpGuideKey(key) }])
    recordHistory(text, key)
    // 兜底固定的 3 条沿用既有快捷回答；其余引导问题统一走现有 RAG 检索链路
    let builder
    if (key === 'tree') builder = buildDirectoryAnswer
    else if (key === 'forms') builder = buildFormsAnswer
    else if (key === 'next') builder = buildNextStepAnswer
    else builder = () => buildRetrievalAnswer(query, null)
    runThinkingFlow(builder)
  }

  // 按消息 id 就地更新图片消息（理解中 → 概览 / 失败 / 已入库），避免用数组下标定位
  const patchImageMessage = (id, patch) => {
    setImageMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  // 按消息 id 就地更新「当前 Tab」的消息（知识问答附件卡复用）
  const patchTabMessage = (id, patch) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  // 图片格式 / 大小校验：仅 JPG / PNG / WebP，且不超过 20MB（与文档附件口径一致）
  const MAX_IMAGE_MB = ATTACH_MAX_MB
  const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
  const validateImageFile = (file) => {
    const type = String(file?.type || '').toLowerCase()
    if (!ALLOWED_IMAGE_TYPES.includes(type)) return '仅支持 JPG / PNG / WebP 格式的图片'
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) return `图片不能超过 ${MAX_IMAGE_MB}MB，请压缩后重试`
    return ''
  }

  const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('读取图片失败，请重试'))
    reader.onload = () => resolve(String(reader.result || ''))
    reader.readAsDataURL(file)
  })

  // 调 VLM 识别图片；失败抛错，由调用方决定在对话区怎么呈现
  const requestImageDescription = async (file, dataUrl) => {
    const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl
    const resp = await fetch('/api/ai/describe-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
      body: JSON.stringify({ base64, mimeType: file.type || 'image/png' }),
    })
    const data = await resp.json().catch(() => null)
    if (!resp.ok || !data?.ok || !data?.text) {
      const errorMessages = {
        IMAGE_TOO_LARGE: '图片过大，请压缩后重试',
        VLM_TIMEOUT: '图片理解超时，请重试',
        VLM_NOT_CONFIGURED: '图片理解服务未配置',
        VLM_MODEL_NOT_FOUND: '图片理解模型不可用',
      }
      throw new Error(errorMessages[data?.error] || '图片理解失败，请重试')
    }
    // description 为完整识别内容（入库 search_text / 检索召回不变），summary 为对话区默认展示的精简概览
    const description = String(data.text).trim()
    const summary = String(data.summary || '').trim() || description
    return { description, summary }
  }

  // 图片对话上下文 = 精简概览 + 完整识别：概览给模型「重点/步骤」这类问题，全文兜底细节；入库仍只用完整描述
  const buildImageContextText = (summary, description) => {
    const s = String(summary || '').trim()
    const d = String(description || '').trim()
    if (s && d && s !== d) return `${s}\n\n【完整识别】\n${d}`
    return s || d
  }

  // 选图即发起一次图片提问：用户气泡 + 助手「图片理解中」占位都直接进入对话流，输入区不再有独立卡片
  // 选图即发起一次识别：用户气泡 + 助手「理解中」占位都直接进入对话流，输入区不再有独立图片卡片
  const handleImageFile = async (file) => {
    if (!file) return
    if (isAnalyzing || aiInFlightRef.current) {
      setImageUploadHint('小知正在处理上一条内容，请稍后再试')
      return
    }
    const invalid = validateImageFile(file)
    if (invalid) {
      setImageUploadHint(invalid)
      // 已有对话时上传卡片不在，用 Toast 兜底提示格式/大小不合法
      notify?.(invalid)
      return
    }
    setImageUploadHint('')
    const id = `temp-image-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const fileName = file.name || '上传图片'
    const fileType = file.type || 'image/png'
    aiInFlightRef.current = true
    setAiSending(true)
    startAnalyzing()
    try {
      const dataUrl = await readFileAsDataUrl(file)
      // 用户气泡（缩略图 + 文件名）与助手占位消息立即上屏
      setImageMessages((prev) => [...prev,
        {
          role: 'user', id: `${id}-user`, kind: 'image-question', content: '',
          imageThumbnail: dataUrl, imageUrl: dataUrl, fileName, fileType,
        },
        {
          role: 'ai', id, kind: 'image-chat', imageStatus: 'describing', file,
          imageThumbnail: dataUrl, imageUrl: dataUrl, fileName, fileType,
          content: '小知正在理解图片…', results: [],
        },
      ])

      const { description, summary } = await requestImageDescription(file, dataUrl)
      const contextText = buildImageContextText(summary, description)
      // 压缩缩略图仅用于历史回放：原图 base64 过大，不写入 localStorage
      const thumbnail = await makeThumbnail(dataUrl)
      sessionThumbRef.current = thumbnail
      // 图片会话上下文：概览 + 完整识别（后续追问与入库都用它，不再把整张图塞进每轮文本请求）
      setImageContext({ fileName, fileType, previewUrl: dataUrl, file, summary, description, contextText, messageId: id })
      // 对话区默认只展示精简概览，完整识别内容放进折叠区（入库仍用完整 description）
      patchImageMessage(id, { imageStatus: 'ready', description, summary, content: summary, fullDescription: description })
      // 图片识别成功记入历史：缩略图 + VLM 概览/完整识别一起落库，点击历史可直接回放并继续追问
      recordHistory(fileName, 'image-upload', 'image', 'image-upload', {
        title: fileName,
        thumbnail,
        imageName: fileName,
        imageType: fileType,
        vlm: { summary, description, contextText, messageId: id },
      })
    } catch (err) {
      console.warn('[AI图片识别] 图片理解失败:', err?.message || err)
      const message = err?.message || '图片理解失败，请重试'
      setImageMessages((prev) => (prev.some((m) => m.id === id)
        ? prev.map((m) => (m.id === id ? { ...m, imageStatus: 'error', content: message } : m))
        : [...prev, { role: 'ai', id, kind: 'image-chat', imageStatus: 'error', fileName, fileType, content: message, results: [] }]))
    } finally {
      aiInFlightRef.current = false
      setAiSending(false)
      settleAnalyzing()
    }
  }

  // 文档解析失败/无正文后重试：复用同一条消息，重新抽一次正文（知识问答 Tab 的附件卡）
  const retryDocUnderstanding = async (msgId) => {
    const target = messages.find((m) => m.id === msgId)
    if (!target || isAnalyzing) return
    const fileName = target.fileName || ''
    if (!canExtractText(fileName)) {
      notify?.(EXTRACT_FAIL_TEXT.UNSUPPORTED_LEGACY)
      return
    }
    patchTabMessage(msgId, { docStatus: 'parsing', content: '小知正在重新解析附件…' })
    startAnalyzing()
    try {
      const stored = docFileCacheRef.current[msgId]
      if (!stored) throw Object.assign(new Error('原文件已过期，请重新上传'), { reason: 'PARSE_ERROR' })
      const detail = await extractResourceTextDetailed(stored)
      if (!detail.ok || !String(detail.text || '').trim()) {
        throw Object.assign(new Error(EXTRACT_FAIL_TEXT[detail.reason] || EXTRACT_FAIL_TEXT.PARSE_ERROR), { reason: detail.reason || 'PARSE_ERROR' })
      }
      const text = detail.text
      const summary = buildDocSummary(text)
      patchTabMessage(msgId, {
        docStatus: 'ready',
        content: summary,
        fullText: text,
        docStats: detail.stats || null,
        docTruncated: text.length > DOC_PREVIEW_LIMIT,
        docErrorReason: '',
      })
    } catch (err) {
      patchTabMessage(msgId, {
        docStatus: 'error',
        content: err?.message || EXTRACT_FAIL_TEXT.PARSE_ERROR,
        docErrorReason: err?.reason || 'PARSE_ERROR',
      })
    } finally {
      settleAnalyzing()
    }
  }

  // 知识问答 Tab：选择附件（文档 / 图片）→ 解析后挂在输入框上方，发送时注入提问
  const handleQaAttachSelect = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    // 图片同样走附件链路：extractResourceText 内部对图片走 VLM 解析成正文
    const invalid = validateQaAttachFile(file)
    if (invalid) {
      notify?.(invalid)
      return
    }
    const base = {
      fileName: file.name || '未命名文档',
      fileType: fileExtOf(file.name) || (String(file.type || '').split('/').pop() || ''),
      size: file.size,
      file,
    }
    setQaAttachment({ ...base, status: 'parsing', text: '', errorReason: '', stats: null })
    try {
      if (!canExtractText(file.name)) {
        setQaAttachment({ ...base, status: 'empty', text: '', errorReason: 'UNSUPPORTED_LEGACY', stats: null })
        return
      }
      const detail = await extractResourceTextDetailed(file)
      const text = detail.text || ''
      setQaAttachment({
        ...base,
        status: detail.ok && String(text).trim() ? 'ready' : 'empty',
        text,
        errorReason: detail.ok && String(text).trim() ? '' : (detail.reason || 'PARSE_ERROR'),
        stats: detail.stats || null,
      })
    } catch (err) {
      console.warn('[知识问答附件] 解析失败:', err?.message || err)
      setQaAttachment({ ...base, status: 'empty', text: '', errorReason: 'PARSE_ERROR', stats: null })
    }
  }

  const handleImageSelect = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    // 图片识别 Tab 只收图片，统一走 VLM
    await handleImageFile(file)
  }

  // 识别失败后重试：复用同一条消息与同一份图片数据
  const retryImageUnderstanding = async (msgId) => {
    const target = imageMessages.find((m) => m.id === msgId)
    if (!target?.file || !target?.imageUrl || isAnalyzing || aiInFlightRef.current) return
    aiInFlightRef.current = true
    setAiSending(true)
    startAnalyzing()
    patchImageMessage(msgId, { imageStatus: 'describing', content: '小知正在理解图片…' })
    try {
      const { description, summary } = await requestImageDescription(target.file, target.imageUrl)
      const contextText = buildImageContextText(summary, description)
      setImageContext({
        fileName: target.fileName, fileType: target.fileType, previewUrl: target.imageUrl,
        file: target.file, summary, description, contextText, messageId: msgId,
      })
      patchImageMessage(msgId, {
        imageStatus: 'ready',
        description,
        summary,
        content: summary,
        fullDescription: description,
      })
    } catch (err) {
      console.warn('[AI图片识别] 重新识别失败:', err?.message || err)
      patchImageMessage(msgId, { imageStatus: 'error', content: err?.message || '图片理解失败，请重试' })
    } finally {
      aiInFlightRef.current = false
      setAiSending(false)
      settleAnalyzing()
    }
  }

  // 图片识别中：占位文案与输入禁用都用它
  const imageProcessing = imageMessages.some((m) => m.kind === 'image-chat' && m.imageStatus === 'describing')

  // 按来源 Tab 取消息列表（知识问答附件 / 图片识别）
  const messagesOfTab = (tab) => (tab === 'qa' ? qaMessages : imageMessages)

  // 该消息之后最近一轮「追问 + 模型回答」，用于「最新问答 / 最新回答」片段
  const collectLatestQa = (msgId, tab = 'image') => {
    const list = messagesOfTab(tab)
    const startIdx = list.findIndex((m) => m.id === msgId)
    if (startIdx < 0) return null
    let question = ''
    let answer = ''
    let expansion = ''
    for (let i = startIdx + 1; i < list.length; i += 1) {
      const m = list[i]
      if (m.role === 'user' && String(m.content || '').trim()) question = String(m.content).trim()
      else if (m.role === 'ai' && !m.kind && String(m.content || '').trim()) {
        answer = String(m.content).trim()
        // 扩展建议与知识库回答分开保存，入库时单独成段（带「非知识库内容」前缀）
        expansion = String(m.expansion || '').trim()
      }
    }
    return answer ? { question, answer, expansion } : null
  }

  // 无附件场景：扩展建议挂在 RAG 回答本身，原始提问在该条消息之前（与 collectLatestQa 方向相反）
  // target 既接受消息 id，也接受消息对象：老会话 / 刚上屏的消息可能没有 id，用对象引用兜底
  const collectExpansionQa = (target, tab = 'qa') => {
    const list = messagesOfTab(tab)
    const isObj = !!target && typeof target === 'object'
    const idx = isObj
      ? (target.id ? list.findIndex((m) => m.id === target.id) : list.indexOf(target))
      : list.findIndex((m) => m.id === target)
    const msgObj = idx >= 0 ? list[idx] : (isObj ? target : null)
    const expansion = String(msgObj?.expansion || '').trim()
    if (!expansion) return null
    let question = ''
    for (let i = idx - 1; i >= 0; i -= 1) {
      const m = list[i]
      if (m.role === 'user' && String(m.content || '').trim()) {
        question = String(m.content).trim()
        break
      }
      if (m.role === 'ai' && !m.kind) break
    }
    return { question, answer: String(msgObj?.content || '').trim(), expansion }
  }

  // 知识问答附件之后的第一条助手回答，作为「问答摘要」（没有回答时回退到附件正文前 300 字）
  const collectQaSummary = (msgId) => {
    const startIdx = qaMessages.findIndex((m) => m.id === msgId)
    if (startIdx < 0) return ''
    for (let i = startIdx + 1; i < qaMessages.length; i += 1) {
      const m = qaMessages[i]
      if (m.role === 'ai' && !m.kind && String(m.content || '').trim()) return String(m.content).trim().slice(0, 300)
    }
    const docMsg = qaMessages[startIdx]
    return String(docMsg?.fullText || '').trim().slice(0, 300)
  }

  // 最近一次入库使用的阶段目录（仅前端记忆，用于默认推荐）
  const recentSaveNodeKey = (workspaceId) => `kb_ai_image_save_node_${workspaceId || 'default'}`

  // 「存入知识库」弹窗：create 首次存入 / update 更新同一条 / copy 另存为新条目
  // 数据取自被点击的那条消息，避免多条图片/附件时串用最新一条
  // sourceTab：'qa' 知识问答附件 / 'image' 图片识别；决定目标列表与保存片段
  const openImageSave = (msg, mode = 'create', sourceTab = activeTab) => {
    const tab = sourceTab === 'qa' ? 'qa' : 'image'
    const isDocMsg = msg?.kind === 'doc-chat'
    const isQaMsg = isDocMsg && tab === 'qa'
    // 无附件场景：知识库为空时的回答 + 扩展建议，只写入提问与扩展建议正文
    const isExpansionMsg = !isDocMsg && !!String(msg?.expansion || '').trim()
    const expansionQa = isExpansionMsg ? collectExpansionQa(msg, tab) : null
    if (!msg?.description && !msg?.fullText && !isExpansionMsg) return
    // 从历史恢复的会话只有概览/文字，原文件已过期时无法重新入库，给出明确提示而不是无反应
    if (!msg?.file && !isExpansionMsg) {
      notify?.(isDocMsg ? '原附件已过期，请重新上传后再存入知识库' : '原图已过期，请重新上传图片后再存入知识库')
      return
    }
    if (mode === 'create' && msg.saved) return
    if (mode !== 'create' && !msg.saved) return
    const saved = msg.saved || null
    // 默认保存到当前所在工作区；更新模式锁定该资源原本所在工作区
    const workspace = mode === 'update'
      ? workspaces.find((w) => w.id === saved?.workspaceId) || currentWorkspace || null
      : currentWorkspace || null
    const currentNodeId = activeView.startsWith('node:') ? activeView.split(':').slice(1).join(':') : ''
    const defaultSegments = isExpansionMsg ? DEFAULT_EXPANSION_SAVE_SEGMENTS : isQaMsg ? DEFAULT_QA_SAVE_SEGMENTS : isDocMsg ? DEFAULT_DOC_SAVE_SEGMENTS : DEFAULT_SAVE_SEGMENTS
    const defaultName = isExpansionMsg
      ? (String(expansionQa?.question || '').replace(/\s+/g, ' ').trim()
        ? `扩展建议：${String(expansionQa.question).replace(/\s+/g, ' ').trim().slice(0, 16)}`
        : '扩展建议：通用经验')
      : String(msg.fileName || '').replace(/\.[^.]+$/, '') || msg.fileName || (isDocMsg ? '附件资料' : '图片资料')
    saveTargetMsgRef.current = msg
    // 每次打开弹窗都重置一键存入的待执行标记，避免上次残留导致本次打开即被自动提交/关闭
    quickSavePendingRef.current = false
    // 每次打开弹窗都重置查重选择，避免上次的「替换 / 另存」沿用到另一条内容
    dupActionRef.current = ''
    setDupTarget(null)
    setDupDiff(null)
    // 同会话绑定：每次打开弹窗重置；仅扩展建议首次存入时查询当前会话是否已绑定文章/资源
    bindingReqRef.current += 1
    sessionBindingRef.current = null
    bindingPromiseRef.current = null
    setSessionBinding(null)
    setAppendChoice('append')
    if (isExpansionMsg && mode === 'create') {
      const reqId = bindingReqRef.current
      const convId = ensureConversationId()
      bindingPromiseRef.current = findConversationBinding(convId)
        .then((binding) => {
          if (reqId !== bindingReqRef.current) return null
          sessionBindingRef.current = binding || null
          setSessionBinding(binding || null)
          // 追加模式：下方选择区默认对齐「上次存入」的目录 / 分类 / 专题
          if (binding) {
            const boundNodeId = binding.resource?.stage_no || ''
            const boundCategory = binding.resource?.category || ''
            const boundTopicId = binding.article?.topic_id || ''
            setImageSaveForm((prev) => ({
              ...prev,
              ...(boundNodeId ? { nodeId: boundNodeId } : {}),
              ...(boundCategory ? { category: boundCategory } : {}),
              ...(boundTopicId ? { topicId: boundTopicId } : {}),
            }))
          }
          return binding || null
        })
        .catch(() => null)
    }
    setSaveSourceTab(tab)
    setSaveSourceType(isExpansionMsg ? 'expansion' : isQaMsg ? 'qa' : isDocMsg ? 'doc' : 'image')
    setImageSaveMode(mode)
    setImageSaveTargetId(msg.id)
    setImageSaveForm({
      workspaceId: workspace?.id || '',
      nodeId: mode === 'create' ? currentNodeId : (saved?.nodeId || ''),
      // 专题目录：扩展建议默认挂默认专题；其他场景新建默认不归入，更新/另存回填上次选择
      topicId: mode === 'create'
        ? (isExpansionMsg ? DEFAULT_TOPIC_OPTION : '')
        : (saved?.topicId || (isExpansionMsg ? DEFAULT_TOPIC_OPTION : '')),
      category: mode === 'create' ? '其他分类' : (saved?.category || '其他分类'),
      // 资源名称默认取文件名（去掉扩展名）；更新/另存默认沿用原名称
      name: mode === 'create' ? defaultName : (saved?.name || defaultName),
      isP0: mode === 'create' ? false : !!saved?.isP0,
      segments: mode === 'create' ? { ...defaultSegments } : { ...(saved?.segments || defaultSegments) },
    })
    setImageSaveOptions({ nodes: [], categories: [], topics: [] })
    // 有工作区时立即进入加载态，避免首帧误闪「还没有目录」空状态
    setImageSaveOptionsLoading(!!workspace?.id)
    setImageSaveError('')
    setImageSaveCancelled(false)
    setSaveModalOpen(true)
  }

  // 弹窗内切换「追加到同一篇 / 另存为新条目」：切回追加时，选择区恢复为上次存入的目录 / 分类 / 专题
  const handleAppendChoiceChange = (choice) => {
    setAppendChoice(choice)
    const binding = sessionBindingRef.current
    if (choice !== 'append' || !binding) return
    const boundNodeId = binding.resource?.stage_no || ''
    const boundCategory = binding.resource?.category || ''
    const boundTopicId = binding.article?.topic_id || ''
    setImageSaveForm((prev) => ({
      ...prev,
      ...(boundNodeId ? { nodeId: boundNodeId } : {}),
      ...(boundCategory ? { category: boundCategory } : {}),
      topicId: boundTopicId || DEFAULT_TOPIC_OPTION,
    }))
  }

  // 入库前置创建的目录同步到左侧目录树：失效缓存 + 乐观追加，避免侧边栏看不到新目录
  const syncCreatedNodeToTree = (node, workspace) => {
    if (!node?.id) return
    const treeStore = useTreeStore.getState()
    treeStore.invalidateTreeCache(workspace?.platform || currentPlatform)
    treeStore.optimisticAppendNode(node)
  }

  // 默认入库结构命名：工作区「我的知识库」/ 目录「默认目录」(优先复用未分类) / 分类「其他分类」
  const DEFAULT_WORKSPACE_NAME = '我的知识库'
  const DEFAULT_NODE_NAME = '默认目录'
  const DEFAULT_NODE_ALIAS = '未分类'
  const DEFAULT_CATEGORY_NAME = '其他分类'

  // 默认专题：按标题复用，缺失才创建（幂等）；失败返回 null，不阻断入库
  const ensureDefaultTopic = async (node) => {
    if (!node?.id) return null
    try {
      const rows = (await fetchTopicsByStage(node.id)) || []
      const hit = rows.find((t) => t.title === DEFAULT_TOPIC_TITLE)
      if (hit) return hit
      return await insertTopic({
        title: DEFAULT_TOPIC_TITLE,
        description: '知识库为空时沉淀的 AI 扩展建议',
        stageId: node.id,
        sortOrder: 999,
      })
    } catch (err) {
      console.warn('[AI入库] 创建默认专题失败:', err)
      return null
    }
  }

  // 一键补齐默认入库结构（幂等）：先查后建，命中即复用，重复点击不会重复创建
  const ensureDefaultSaveStructure = async (presetWorkspace = null) => {
    // 1) 工作区：按 name / platform 匹配复用，没有才创建「我的知识库」
    let workspace = presetWorkspace
      || workspaces.find((w) => w.name === DEFAULT_WORKSPACE_NAME || w.platform === DEFAULT_WORKSPACE_NAME)
      || null
    if (!workspace?.id) {
      workspace = await createWorkspace({
        platform: DEFAULT_WORKSPACE_NAME,
        name: DEFAULT_WORKSPACE_NAME,
        description: '默认知识库',
      })
      if (!workspace?.id) throw new Error('创建知识库失败，请稍后重试')
    }
    // 2) 阶段目录：优先「默认目录」，其次复用已有「未分类」，都没有才新建
    const nodeRows = (await fetchTreeNodes(workspace.platform, workspace.id)) || []
    let node = nodeRows.find((n) => n.name === DEFAULT_NODE_NAME)
      || nodeRows.find((n) => n.name === DEFAULT_NODE_ALIAS)
      || null
    if (!node) {
      try {
        node = await insertTreeNode({
          parent_id: null,
          name: DEFAULT_NODE_NAME,
          node_type: 'dir',
          sort_order: 999,
          workspaceId: workspace.id,
        }, workspace.platform)
      } catch (err) {
        // 并发重复点击时可能刚被创建：重新读一次，命中即复用
        const retried = (await fetchTreeNodes(workspace.platform, workspace.id)) || []
        node = retried.find((n) => n.name === DEFAULT_NODE_NAME) || retried.find((n) => n.name === DEFAULT_NODE_ALIAS) || null
        if (!node) throw err
      }
      if (node) syncCreatedNodeToTree(node, workspace)
    }
    // 3) 业务分类：复用「其他分类」，缺失才创建
    let categories = (await fetchCategories(workspace.id, workspace.platform)) || []
    let category = categories.find((c) => c.name === DEFAULT_CATEGORY_NAME) || null
    if (!category) {
      try {
        category = await insertCategory({
          name: DEFAULT_CATEGORY_NAME,
          platform: workspace.platform,
          workspaceId: workspace.id,
          sortOrder: 999,
        })
      } catch (err) {
        const retried = (await fetchCategories(workspace.id, workspace.platform)) || []
        category = retried.find((c) => c.name === DEFAULT_CATEGORY_NAME) || null
        if (!category) throw err
      }
      if (category) categories = [...categories.filter((c) => c.name !== DEFAULT_CATEGORY_NAME), category]
    }
    // 4) 默认专题：扩展建议/回答默认归入这里，专题详情页才能看到
    const topic = await ensureDefaultTopic(node)
    return { workspace, node, category, topic, nodes: nodeRows, categories }
  }

  // 一键创建并存入：补齐默认结构 → 回填表单 → 由 pendingQuickSave effect 继续当前入库
  const handleQuickSetupAndSave = async () => {
    if (saveSetupRef.current || saveSetupBusy || imageSavingRef.current) return
    saveSetupRef.current = true
    setSaveSetupBusy(true)
    setImageSaveError('')
    setImageSaveCancelled(false)
    try {
      const { workspace, node, category, topic, nodes, categories } = await ensureDefaultSaveStructure()
      setImageSaveOptions({
        nodes: node ? [node, ...nodes.filter((n) => n.id !== node.id)] : nodes,
        categories,
        topics: topic ? [topic] : [],
      })
      setImageSaveForm({
        ...imageSaveForm,
        workspaceId: workspace.id,
        nodeId: node?.id || '',
        // 冷启动一键创建：扩展建议直接落到默认专题；其他场景仍默认不归入专题
        topicId: saveSourceType === 'expansion' ? (topic?.id || DEFAULT_TOPIC_OPTION) : '',
        category: category?.name || DEFAULT_CATEGORY_NAME,
      })
      quickSavePendingRef.current = true
      quickSetupWorkspaceRef.current = workspace
      // 记录本次新建/复用的默认目录：入库成功后据此派发左侧目录引导
      structGuidePendingRef.current = node?.id
        ? { nodeId: node.id, workspaceId: workspace.id, name: node.name || DEFAULT_NODE_NAME }
        : null
    } catch (err) {
      console.error('[AI图片入库] 一键创建默认结构失败:', err)
      setImageSaveError(`一键创建失败：${err?.message || '请稍后重试'}`)
    } finally {
      saveSetupRef.current = false
      setSaveSetupBusy(false)
    }
  }

  // 有工作区但无目录：行内新建目录 / 使用默认目录，创建后自动回填阶段目录并继续入库
  const handleCreateSaveNode = async (name) => {
    if (saveSetupRef.current || saveSetupBusy) return false
    const workspace = workspaces.find((w) => w.id === imageSaveForm.workspaceId)
    if (!workspace) {
      setImageSaveError('请先在弹窗内创建知识库')
      return false
    }
    saveSetupRef.current = true
    setSaveSetupBusy(true)
    setImageSaveError('')
    try {
      const node = await insertTreeNode({
        parent_id: null,
        name: String(name || '').trim() || '默认目录',
        node_type: 'dir',
        sort_order: 999,
        workspaceId: workspace.id,
      }, workspace.platform)
      syncCreatedNodeToTree(node, workspace)
      setImageSaveOptions((prev) => ({
        ...prev,
        nodes: [...prev.nodes.filter((n) => n.id !== node.id), node],
        topics: [],
      }))
      setImageSaveForm((prev) => ({
        ...prev,
        nodeId: node.id,
        // 扩展建议仍默认沉淀到默认专题（入库时自动补建）；其他场景保持不归入
        topicId: saveSourceType === 'expansion' ? DEFAULT_TOPIC_OPTION : '',
      }))
      notify?.(`已新建目录「${node.name}」`)
      return true
    } catch (err) {
      setImageSaveError(`新建目录失败：${err.message}`)
      return false
    } finally {
      saveSetupRef.current = false
      setSaveSetupBusy(false)
    }
  }

  // 弹窗内快捷新增业务场景分类：写入 kb_categories，成功后回填选项并选中（同名则直接复用）
  const handleCreateSaveCategory = async (name) => {
    if (saveSetupRef.current || saveSetupBusy) return false
    const workspace = workspaces.find((w) => w.id === imageSaveForm.workspaceId)
    if (!workspace?.id) {
      setImageSaveError('请先选择知识库')
      return false
    }
    const trimmed = String(name || '').trim().slice(0, 20)
    if (!trimmed) return false
    const dup = (imageSaveOptions.categories || []).find((c) => String(c.name || '').trim().toLowerCase() === trimmed.toLowerCase())
    if (dup) {
      setImageSaveForm((prev) => ({ ...prev, category: dup.name }))
      notify?.(`已选择已有分类「${dup.name}」`)
      return true
    }
    saveSetupRef.current = true
    setSaveSetupBusy(true)
    setImageSaveError('')
    try {
      const created = await insertCategory({
        name: trimmed,
        platform: workspace.platform,
        workspaceId: workspace.id,
        sortOrder: 999,
      })
      const categoryName = created?.name || trimmed
      setImageSaveOptions((prev) => ({
        ...prev,
        categories: [
          ...(prev.categories || []).filter((c) => c.name !== categoryName),
          created || { name: categoryName, is_active: true },
        ],
      }))
      setImageSaveForm((prev) => ({ ...prev, category: categoryName }))
      notify?.(`已新增分类「${categoryName}」`)
      return true
    } catch (err) {
      setImageSaveError(`新增分类失败：${err.message}`)
      return false
    } finally {
      saveSetupRef.current = false
      setSaveSetupBusy(false)
    }
  }

  // 弹窗内快捷新增专题目录：挂到当前阶段目录下，成功后回填选项并选中（同名则直接复用）
  const handleCreateSaveTopic = async (title) => {
    if (saveSetupRef.current || saveSetupBusy) return false
    const workspace = workspaces.find((w) => w.id === imageSaveForm.workspaceId)
    const nodeId = imageSaveForm.nodeId
    if (!workspace?.id || !nodeId) {
      setImageSaveError('请先选择阶段目录，再新增专题')
      return false
    }
    const trimmed = String(title || '').trim().slice(0, 30)
    if (!trimmed) return false
    const dup = (imageSaveOptions.topics || []).find((t) => String(t.title || '').trim().toLowerCase() === trimmed.toLowerCase())
    if (dup) {
      setImageSaveForm((prev) => ({ ...prev, topicId: dup.id }))
      notify?.(`已选择已有专题「${dup.title}」`)
      return true
    }
    saveSetupRef.current = true
    setSaveSetupBusy(true)
    setImageSaveError('')
    try {
      const created = await insertTopic({
        stageId: nodeId,
        title: trimmed,
        description: '',
        sortOrder: 999,
      })
      setImageSaveOptions((prev) => ({
        ...prev,
        topics: [...(prev.topics || []).filter((t) => t.id !== created.id), created],
      }))
      setImageSaveForm((prev) => (prev.nodeId === nodeId ? { ...prev, topicId: created.id } : prev))
      notify?.(`已新增专题「${created.title || trimmed}」`)
      return true
    } catch (err) {
      setImageSaveError(`新增专题失败：${err.message}`)
      return false
    } finally {
      saveSetupRef.current = false
      setSaveSetupBusy(false)
    }
  }

  // 按「上次保存的片段选择 + 当前最新问答」重算正文，用于判断是否有未保存的新分析
  const buildCurrentSavedText = (msg, sourceTab = 'image') => {
    const saved = msg?.saved
    if (!saved) return ''
    const seg = saved.segments || DEFAULT_SAVE_SEGMENTS
    // 无附件场景：正文只由提问与扩展建议拼成，签名逻辑与之保持一致
    if (saved.expansionOnly) return buildExpansionSearchText(seg, { qa: collectExpansionQa(msg, sourceTab) })
    const qa = collectLatestQa(msg.id, sourceTab)
    // 知识问答附件：问答摘要 + 最新回答
    if (msg?.kind === 'doc-chat' && sourceTab === 'qa') {
      return buildQaSearchText(
        { ...seg, latest: !!seg.latest && !!qa },
        { summary: collectQaSummary(msg.id), full: msg.fullText, qa },
      )
    }
    // 文档附件：内容摘要 + 最新问答 + 完整解析正文
    if (msg?.kind === 'doc-chat') {
      return buildDocSearchText(
        { ...seg, latest: !!seg.latest && !!qa },
        { summary: String(msg.fullText || '').slice(0, 300), full: msg.fullText, qa },
      )
    }
    const { theme, analysis } = splitImageSummary(msg.summary || msg.content)
    return buildImageSearchText(
      { ...seg, latest: !!seg.latest && !!qa },
      { theme, analysis, full: msg.description, qa },
    )
  }

  const hasNewSavedContent = (msg, sourceTab = 'image') => {
    if (!msg?.saved) return false
    return buildCurrentSavedText(msg, sourceTab) !== (msg.saved.searchText || '')
  }

  // 已存入 · 查看：优先跳到生成的专题笔记，其次跳到资源所在阶段目录
  const handleViewSavedImage = (msg) => {
    const { nodeId, topicId, articleId } = msg?.saved || {}
    if (nodeId && topicId && articleId) {
      onNavigate?.(`article:${nodeId}:${topicId}:custom:${articleId}`)
      return
    }
    if (!nodeId) {
      notify?.('无法定位已存入的目录')
      return
    }
    onNavigate?.(`node:${nodeId}`)
  }

  // 更新已存入内容：没有新分析时只提示，不重复写库
  const handleUpdateSavedImage = (msg, sourceTab = 'image') => {
    if (!msg?.saved) {
      openImageSave(msg, 'create', sourceTab)
      return
    }
    // 同会话追加后的消息：正文已并入整篇文章，禁止用单轮内容覆盖整篇
    if (msg.saved.appended) {
      notify?.('该内容已追加到同一篇文章，如需修改请到文章详情页编辑或使用「AI 一键整理」')
      return
    }
    if (!hasNewSavedContent(msg, sourceTab)) {
      notify?.('当前内容已存入，无新增内容')
      return
    }
    openImageSave(msg, 'update', sourceTab)
  }

  // 「存入知识库」操作意图：短句命中保存/归档类说法时走入库弹窗，不走 RAG 检索
  const SAVE_INTENT_RE = /(存入|保存|归档|放入|放进|存到|添加到)/

  const isSaveIntent = (text) => {
    const t = String(text || '').trim()
    if (!t || t.length > 30) return false
    return SAVE_INTENT_RE.test(t)
  }

  // 工作空间切换后重新拉取对应目录和分类；晚返回的旧请求不会覆盖新选择
  useEffect(() => {
    if (!saveModalOpen) return
    const workspaceId = imageSaveForm.workspaceId
    const workspace = workspaces.find((w) => w.id === workspaceId)
    if (!workspace) {
      setImageSaveOptions({ nodes: [], categories: [], topics: [] })
      setImageSaveOptionsLoading(false)
      return
    }
    let cancelled = false
    setImageSaveOptionsLoading(true)
    // 失败后重新打开弹窗时保留失败原因，等用户改动表单再清空
    if (!restoreSaveErrorRef.current) setImageSaveError('')
    Promise.all([
      fetchTreeNodes(workspace.platform, workspace.id),
      fetchCategories(workspace.id, workspace.platform),
    ])
      .then(([nodes, categories]) => {
        if (cancelled) return
        const activeCategories = (categories || []).filter((c) => c.is_active)
        setImageSaveOptions({ nodes: nodes || [], categories: activeCategories, topics: [] })
        setImageSaveForm((prev) => {
          if (prev.workspaceId !== workspaceId) return prev
          const currentNodeId = workspace.id === currentWorkspace?.id && activeView.startsWith('node:')
            ? activeView.split(':').slice(1).join(':')
            : ''
          let recentNodeId = ''
          try { recentNodeId = localStorage.getItem(recentSaveNodeKey(workspace.id)) || '' } catch {}
          // 默认推荐顺序：当前所在目录 → 上次入库用的目录 → 第一个目录（扁平列表，不展开整树）
          const nodeId = [prev.nodeId, currentNodeId, recentNodeId].find((id) => id && (nodes || []).some((n) => n.id === id))
            || nodes?.[0]?.id
            || ''
          const category = prev.category === '其他分类' || activeCategories.some((c) => c.name === prev.category)
            ? prev.category
            : activeCategories[0]?.name || '其他分类'
          return { ...prev, nodeId, category }
        })
      })
      .catch((err) => {
        if (!cancelled) setImageSaveError(`目录或分类加载失败：${err?.message || '请稍后重试'}`)
      })
      .finally(() => {
        if (!cancelled) {
          setImageSaveOptionsLoading(false)
          // 只保护「重新打开弹窗」这一轮，后续再拉取恢复正常清空
          restoreSaveErrorRef.current = false
        }
      })
    return () => { cancelled = true }
  }, [saveModalOpen, imageSaveForm.workspaceId, workspaces, activeView, currentWorkspace?.id])

  // 阶段目录变化后拉取该目录下的专题（「所属专题目录」可选，不展开整棵树）
  useEffect(() => {
    if (!saveModalOpen) return
    const nodeId = imageSaveForm.nodeId
    const workspace = workspaces.find((w) => w.id === imageSaveForm.workspaceId)
    if (!nodeId || !workspace || workspace.platform !== currentPlatform) {
      setImageSaveOptions((prev) => ({ ...prev, topics: [] }))
      return
    }
    let cancelled = false
    fetchTopicsByStage(nodeId)
      .then((rows) => {
        if (cancelled) return
        setImageSaveOptions((prev) => ({ ...prev, topics: rows || [] }))
        setImageSaveForm((prev) => {
          if (prev.nodeId !== nodeId || !prev.topicId) return prev
          // 已选专题不在当前目录下时清空，避免把笔记写到错的专题；「默认专题」哨兵值不依赖已有专题列表
          const exists = prev.topicId === DEFAULT_TOPIC_OPTION || (rows || []).some((t) => t.id === prev.topicId)
          return exists ? prev : { ...prev, topicId: '' }
        })
      })
      .catch(() => {
        if (!cancelled) setImageSaveOptions((prev) => ({ ...prev, topics: [] }))
      })
    return () => { cancelled = true }
  }, [saveModalOpen, imageSaveForm.nodeId, imageSaveForm.workspaceId, workspaces, currentPlatform])

  // 入库结果写回目标消息：按来源 Tab 落到对应消息列表
  // target 可传消息 id 或消息对象：老会话消息没有 id 时按对象引用精确回写，避免写到别的消息上
  const patchSaveTargetMessage = (target, patch) => {
    const isObj = !!target && typeof target === 'object'
    const hit = (m) => (isObj ? m === target : m.id === target)
    if (saveSourceTab === 'qa') setQaMessages((prev) => prev.map((m) => (hit(m) ? { ...m, ...patch } : m)))
    else setImageMessages((prev) => prev.map((m) => (hit(m) ? { ...m, ...patch } : m)))
  }

  // 入库提示：图片识别 Tab 追加对话提示；知识问答 Tab 用 Toast，避免被当成检索回答
  const appendSaveHint = (content) => {
    if (saveSourceTab === 'qa') {
      notify?.(content)
      return
    }
    setImageMessages((prev) => [...prev, {
      role: 'ai',
      id: `image-hint-${Date.now()}`,
      kind: 'image-hint',
      content,
      results: [],
    }])
  }

  // 入库成功后的引导消息（两个 Tab 都进对话区）：展示保存路径 + 去改名 / 新建 / 继续提问
  const appendSaveGuide = (label, { nodeId = '', workspaceId = '' } = {}) => {
    const guide = {
      role: 'ai',
      id: `save-guide-${Date.now()}`,
      kind: 'save-guide',
      content: label,
      guideNodeId: nodeId,
      guideWorkspaceId: workspaceId,
      results: [],
    }
    if (saveSourceTab === 'qa') setQaMessages((prev) => [...prev, guide])
    else setImageMessages((prev) => [...prev, guide])
  }

  const handleImageSave = async () => {
    if (imageSavingRef.current) return
    // 目标消息按来源 Tab 查找，找不到时退回打开弹窗时记录的引用
    // id 为空（老会话消息）时不做 id 匹配，避免误命中列表首条无关消息
    const image = (!!imageSaveTargetId && messagesOfTab(saveSourceTab).find((m) => m.id === imageSaveTargetId)) || saveTargetMsgRef.current
    const workspace = workspaces.find((w) => w.id === imageSaveForm.workspaceId)
      // 一键创建后 workspaces 上下文可能晚一拍：兜底使用刚创建/复用的工作区，避免误报「请选择工作区」
      || (quickSetupWorkspaceRef.current?.id === imageSaveForm.workspaceId ? quickSetupWorkspaceRef.current : null)
    let node = imageSaveOptions.nodes.find((n) => n.id === imageSaveForm.nodeId)
    const resourceName = imageSaveForm.name.trim()
    // 无附件场景：只存提问与扩展建议正文，不校验也不上传任何文件
    const expansionOnly = saveSourceType === 'expansion'
    const expansionQa = expansionOnly && image ? collectExpansionQa(image, saveSourceTab) : null
    if (!image || (expansionOnly
      ? !expansionQa
      : (image.kind === 'doc-chat' ? (image.docStatus !== 'ready' || !image.file || !image.fullText) : (image.imageStatus !== 'ready' || !image.file || !image.description)))) {
      setImageSaveError(expansionOnly ? '扩展建议正文为空，请重新生成后再存入' : '识别结果不可用，请重新上传后再存入')
      return
    }
    if (imageSaveMode === 'create' && image.saved) return
    if (imageSaveMode !== 'create' && !image.saved) {
      setImageSaveError('该图片尚未存入知识库，请先执行「存入知识库」')
      return
    }
    if (!workspace) {
      setImageSaveError('请选择知识库 / 工作区')
      return
    }
    if (!node) {
      // 有工作区但没有目录（或目录已被删除）：自动补齐「默认目录」后继续，不卡住确认
      try {
        const ensured = await ensureDefaultSaveStructure(workspace)
        node = ensured.node
        setImageSaveOptions({
          nodes: node ? [node, ...ensured.nodes.filter((n) => n.id !== node.id)] : ensured.nodes,
          categories: ensured.categories,
          topics: imageSaveOptions.topics || [],
        })
        setImageSaveForm((prev) => ({
          ...prev,
          nodeId: node?.id || '',
          category: prev.category || ensured.category?.name || DEFAULT_CATEGORY_NAME,
        }))
      } catch (err) {
        console.error('[AI图片入库] 自动创建默认目录失败:', err)
        setImageSaveError(`自动创建默认目录失败：${err?.message || '请稍后重试'}`)
        return
      }
    }
    if (!node) {
      setImageSaveError('请选择有效的阶段目录')
      return
    }
    if (!resourceName) {
      setImageSaveError('请输入资源名称')
      return
    }

    // 按勾选片段拼检索正文：未勾选的内容不写库（图片 / 文档 / 知识问答附件走各自的拼接规则）
    const isQa = saveSourceType === 'qa'
    const isDoc = image.kind === 'doc-chat'
    // 专题笔记摘要：图片取概览主题句，文档取正文前 120 字，知识问答取问答摘要，扩展建议取原始提问
    const articleTheme = expansionOnly
      ? String(expansionQa?.question || '').slice(0, 120)
      : isQa
        ? (collectQaSummary(image.id) || String(image.fullText || '').slice(0, 120))
        : isDoc
          ? String(image.fullText || '').slice(0, 120)
          : splitImageSummary(image.summary || image.content).theme
    const defaultSegments = expansionOnly ? DEFAULT_EXPANSION_SAVE_SEGMENTS : isQa ? DEFAULT_QA_SAVE_SEGMENTS : isDoc ? DEFAULT_DOC_SAVE_SEGMENTS : DEFAULT_SAVE_SEGMENTS
    const segments = imageSaveForm.segments || defaultSegments
    const latestQa = expansionOnly ? expansionQa : collectLatestQa(image.id, saveSourceTab)
    let searchText = ''
    if (expansionOnly) {
      searchText = buildExpansionSearchText(segments, { qa: latestQa })
    } else if (isQa) {
      searchText = buildQaSearchText(
        { ...segments, latest: !!segments.latest && !!latestQa },
        { summary: collectQaSummary(image.id), full: image.fullText, qa: latestQa },
      )
    } else if (isDoc) {
      searchText = buildDocSearchText(
        { ...segments, latest: !!segments.latest && !!latestQa },
        { summary: String(image.fullText || '').slice(0, 300), full: image.fullText, qa: latestQa },
      )
    } else {
      const { theme, analysis } = splitImageSummary(image.summary || image.content)
      searchText = buildImageSearchText(
        { ...segments, latest: !!segments.latest && !!latestQa },
        { theme, analysis, full: image.description, qa: latestQa },
      )
    }
    if (!String(searchText || '').trim()) {
      setImageSaveError(expansionOnly ? '至少保留一个文本片段，否则该条目无法被检索' : '至少保留一个文本片段，否则该图片无法被检索')
      return
    }
    // 本次是否写入了扩展建议：入库后用于在会话卡片上标注「含扩展建议（非知识库内容）」
    const includesExpansion = !!(segments.expansion && latestQa?.expansion)

    // 同会话追加：等待打开弹窗时的绑定查询完成（默认追加到同一篇）
    if (expansionOnly && imageSaveMode === 'create' && appendChoice === 'append' && bindingPromiseRef.current) {
      try { await bindingPromiseRef.current } catch (_) { /* 查询失败按首次存入处理 */ }
    }
    const hasSessionBinding = !!(sessionBindingRef.current?.article || sessionBindingRef.current?.resource)

    // 查重：同一问题反复存入时先确认「替换 / 另存 / 取消」，避免堆重复条目与重复文章
    // 同会话已绑定文章时改走「追加到同一篇 / 另存为新条目」选择，不再查重
    if (imageSaveMode === 'create' && !dupActionRef.current && !(expansionOnly && hasSessionBinding)) {
      if (dupCheckingRef.current) return
      dupCheckingRef.current = true
      try {
        const dup = await findDuplicateSaveTarget({
          name: resourceName,
          question: expansionOnly ? expansionQa?.question : latestQa?.question,
          excludeResourceId: image.saved?.resourceId || '',
        })
        if (dup?.resource) {
          setDupDiff({
            beforeLen: String(dup.resource.search_text || '').length,
            afterLen: String(searchText || '').length,
            preview: String(dup.resource.search_text || '').replace(/\s+/g, ' ').trim().slice(0, 40),
          })
          setDupTarget({
            resourceId: dup.resource.id,
            name: dup.resource.name || resourceName,
            nodeId: dup.resource.stage_no || '',
            category: dup.resource.category || '',
            isP0: String(dup.resource.tags || '').toUpperCase() === 'P0',
            article: dup.article || null,
            // 旧正文快照：替换成功后用于「撤销替换」恢复
            oldSearchText: String(dup.resource.search_text || ''),
            fileType: dup.resource.file_type || '',
            fileName: dup.resource.file_name || '',
            fileUrl: dup.resource.file_url || '',
            storagePath: dup.resource.storage_path || '',
          })
          return
        }
      } finally {
        dupCheckingRef.current = false
      }
    }
    // 查重选择「另存为新条目」或弹窗内明确选择「另存为新条目」：借用现有 copy 分支，只新增不覆盖
    const saveMode = imageSaveMode === 'create' && (dupActionRef.current === 'copy' || (expansionOnly && hasSessionBinding && appendChoice === 'new')) ? 'copy' : imageSaveMode

    imageSavingRef.current = true
    setImageSaving(true)
    setImageSaveError('')
    setImageSaveCancelled(false)
    // 校验已全部通过：立即收起弹窗，保存过程只保留轻量提示，不整屏挂着一个弹窗
    setSaveModalOpen(false)
    const selectedTopic = imageSaveOptions.topics.find((t) => t.id === imageSaveForm.topicId)
      // 扩展建议选了「默认专题」或该专题还没建：补建/复用默认专题后再写文章
      || (expansionOnly && imageSaveForm.topicId === DEFAULT_TOPIC_OPTION ? await ensureDefaultTopic(node) : null)
      || null
    const baseLabel = `${workspace.name || workspace.platform} / ${node.name} / ${imageSaveForm.category || '其他分类'}`
    const savedLabel = selectedTopic ? `${baseLabel} / 专题：${selectedTopic.title}` : baseLabel
    // 专题笔记：选中专题时，把勾选的分析文字同步写成一篇文章（图片作为附件）
    const syncTopicArticle = async ({ fileUrl, path, existingArticleId, bindConversation = false }) => {
      if (!selectedTopic) return existingArticleId || ''
      const payload = {
        topicId: selectedTopic.id,
        title: resourceName,
        // 专题笔记正文：search_text（纯文本，RAG 口径）转成 HTML 入库；超长截到 5 万字，避免文章页渲染过重
        content: markdownLiteToHtml(String(searchText || '').slice(0, 50000)),
        summary: articleTheme || String(searchText).slice(0, 120),
        tags: imageSaveForm.isP0 ? 'P0' : null,
        wordCount: String(searchText).length,
        attachmentPath: path,
        attachmentUrl: fileUrl,
        attachmentName: image.file?.name || null,
        // 首次存入：文章与当前 AI 会话绑定，后续追问存入默认追加到这一篇
        ...(bindConversation ? { aiConversationId: ensureConversationId() } : {}),
      }
      if (existingArticleId) {
        await updateKbArticle(existingArticleId, payload)
        await syncTopicArticleCount(selectedTopic.id)
        return existingArticleId
      }
      const created = await insertKbArticle(payload)
      // 专题卡片「篇正文」按真实文章数重算，新增后立即同步
      await syncTopicArticleCount(selectedTopic.id)
      return created?.id || ''
    }
    // 保存失败需要把弹窗重新打开（恢复勾选与表单内容）；成功后不复原
    let reopenModalOnFail = false
    try {
      // 同会话追加：当前会话已绑定文章/资源 → 本轮「提问 + 扩展建议」追加到同一篇，不新建资源/文章
      if (expansionOnly && imageSaveMode === 'create' && appendChoice === 'append' && hasSessionBinding) {
        const binding = sessionBindingRef.current
        const oldResource = binding?.resource || null
        const oldArticle = binding?.article || null
        const baseText = String(oldResource?.search_text ?? oldArticle?.content ?? '')
        const round = countExpansionRounds(baseText) + 1
        const block = buildExpansionRoundBlock(round, searchText)
        const nextText = appendTextBlock(baseText, block)
        let updatedResource = null
        if (oldResource?.id) {
          updatedResource = await updateStageResource(oldResource.id, { searchText: nextText })
        }
        let articleId = oldArticle?.id || ''
        let articleTitle = oldArticle?.title || ''
        let boundArticle = oldArticle
        let articleError = ''
        if (oldArticle?.id) {
          try {
            // 文章正文按 HTML 块追加：旧内容（存量纯文本先转 HTML）与轮次块之间保留分段，避免标题与上段粘连
            const oldArticleHtml = articleContentToHtml(String(oldArticle.content || baseText)).trim()
            const blockHtml = markdownLiteToHtml(block)
            const nextContent = (oldArticleHtml && blockHtml ? `${oldArticleHtml}\n${blockHtml}` : (oldArticleHtml || blockHtml)).slice(0, 50000)
            await updateKbArticle(oldArticle.id, {
              content: nextContent,
              wordCount: htmlToPlainText(nextText).length,
            })
            if (oldArticle.topic_id) await syncTopicArticleCount(oldArticle.topic_id)
          } catch (articleErr) {
            articleError = articleErr?.message || '专题笔记追加失败'
            console.error('[AI图片入库] 追加时专题笔记更新失败:', articleErr)
          }
        } else if (selectedTopic) {
          // 首次存入未选专题（仅资源），本次选了专题：补建一篇文章并沿用会话绑定
          try {
            const created = await insertKbArticle({
              topicId: selectedTopic.id,
              title: resourceName,
              content: markdownLiteToHtml(nextText.slice(0, 50000)),
              summary: articleTheme || nextText.slice(0, 120),
              tags: imageSaveForm.isP0 ? 'P0' : null,
              wordCount: htmlToPlainText(nextText).length,
              aiConversationId: ensureConversationId(),
            })
            articleId = created?.id || ''
            articleTitle = created?.title || resourceName
            boundArticle = created || null
            await syncTopicArticleCount(selectedTopic.id)
          } catch (articleErr) {
            articleError = articleErr?.message || '专题笔记写入失败'
            console.error('[AI图片入库] 追加时补建专题笔记失败:', articleErr)
          }
        }
        const nextBinding = {
          article: boundArticle,
          resource: updatedResource ? { ...oldResource, ...updatedResource } : oldResource,
        }
        if (nextBinding.article || nextBinding.resource) {
          sessionBindingRef.current = nextBinding
          setSessionBinding(nextBinding)
        }
        const appendCategory = updatedResource?.category || oldResource?.category || imageSaveForm.category || '其他分类'
        const appendLabel = `${workspace.name || workspace.platform} / ${node.name} / ${appendCategory}`
        patchSaveTargetMessage(image, {
          saved: {
            resourceId: oldResource?.id || '',
            nodeId: oldResource?.stage_no || node.id,
            workspaceId: workspace.id,
            platform: workspace.platform,
            name: updatedResource?.name || oldResource?.name || articleTitle || resourceName,
            category: appendCategory,
            isP0: String(oldResource?.tags || '').toUpperCase() === 'P0',
            topicId: oldArticle?.topic_id || selectedTopic?.id || '',
            articleId,
            fileType: oldResource?.file_type || 'note',
            fileName: oldResource?.file_name || '',
            fileUrl: oldResource?.file_url || '',
            storagePath: oldResource?.storage_path || '',
            segments: { ...segments },
            searchText: nextText,
            label: appendLabel,
            expansionOnly: true,
            // 追加后的消息只保留「查看已存入」：避免单轮「更新」覆盖整篇正文
            appended: true,
          },
          saveError: '',
        })
        const appendTitle = articleTitle || oldResource?.name || resourceName
        appendSaveHint(`已追加到${articleTitle ? '文章' : '资源'}「${appendTitle}」（第 ${round} 轮）${includesExpansion ? '（含扩展建议，非知识库内容）' : ''}${articleError ? `（专题笔记追加失败：${articleError}）` : ''}`)
        setImageSaveTargetId('')
        dupActionRef.current = ''
        setSaveModalOpen(false)
        setOpen(false)
        try {
          onImageSaved?.({
            entry: {
              id: oldResource?.id || '',
              nodeId: oldResource?.stage_no || node.id,
              title: updatedResource?.name || oldResource?.name || resourceName,
              category: appendCategory,
              updated: formatDate(updatedResource?.created_at || new Date().toISOString()),
              type: '上传',
              fileType: oldResource?.file_type || 'note',
              fileName: oldResource?.file_name || '',
              fileUrl: oldResource?.file_url || '',
              objectPath: oldResource?.storage_path || '',
              view: 'forms',
              downloadable: false,
              source: 'kb_stage_resources',
            },
            platform: workspace.platform,
            workspaceId: workspace.id,
            nodeId: oldResource?.stage_no || node.id,
            mode: 'update',
          })
        } catch (refreshErr) {
          console.warn('[AI图片入库] 追加成功，但局部刷新失败:', refreshErr)
        }
        return
      }

      // 替换已有相似条目：保留原 id / 目录 / 分类 / P0，只更新正文与 search_text，不新增记录
      if (imageSaveMode === 'create' && dupActionRef.current === 'replace' && dupTarget) {
        const dup = dupTarget
        const dupNode = imageSaveOptions.nodes.find((n) => n.id === dup.nodeId) || node
        // 替换前保存旧版本快照：原正文 + 同名专题文章全文（撤销时恢复），只保留最近一次
        let undoSnap = null
        try {
          const oldArticle = dup.article?.id ? await fetchKbArticleById(dup.article.id) : null
          undoSnap = {
            ts: Date.now(),
            resourceId: dup.resourceId,
            nodeId: dup.nodeId,
            workspaceId: workspace.id,
            platform: workspace.platform,
            name: dup.name,
            category: dup.category || '',
            isP0: dup.isP0,
            fileType: dup.fileType || '',
            fileName: dup.fileName || '',
            fileUrl: dup.fileUrl || '',
            storagePath: dup.storagePath || '',
            msgId: image?.id || '',
            tab: saveSourceTab,
            oldSearchText: String(dup.oldSearchText || ''),
            oldArticle: oldArticle
              ? {
                  id: oldArticle.id,
                  content: oldArticle.content || '',
                  summary: oldArticle.summary || '',
                  wordCount: oldArticle.word_count ?? 0,
                  topicId: oldArticle.topic_id || '',
                }
              : null,
          }
        } catch (snapErr) {
          // 快照失败不阻断替换，只是本次不可撤销
          console.warn('[AI图片入库] 替换前保存旧版本快照失败:', snapErr)
        }
        const updated = await updateStageResource(dup.resourceId, { searchText })
        // 同名专题文章存在时同步更新正文（不存在不新建，避免又堆一篇）
        let articleId = dup.article?.id || ''
        let articleError = ''
        if (dup.article?.id) {
          try {
            await updateKbArticle(dup.article.id, {
              content: markdownLiteToHtml(String(searchText || '').slice(0, 50000)),
              summary: articleTheme || String(searchText).slice(0, 120),
              wordCount: String(searchText).length,
            })
            // 专题「篇正文」按真实文章数重算，替换后立即同步
            if (dup.article.topic_id) await syncTopicArticleCount(dup.article.topic_id)
          } catch (articleErr) {
            articleError = articleErr?.message || '专题笔记更新失败'
            console.error('[AI图片入库] 替换时专题笔记更新失败:', articleErr)
          }
        }
        const dupLabel = `${workspace.name || workspace.platform} / ${dupNode?.name || '原目录'} / ${updated?.category || dup.category || '其他分类'}`
        patchSaveTargetMessage(image, {
          saved: {
            resourceId: dup.resourceId,
            nodeId: dup.nodeId,
            workspaceId: workspace.id,
            platform: workspace.platform,
            name: updated?.name || dup.name,
            category: updated?.category || dup.category || '其他分类',
            isP0: dup.isP0,
            topicId: dup.article?.topic_id || '',
            articleId,
            fileType: updated?.file_type || (expansionOnly ? 'note' : 'png'),
            fileName: updated?.file_name || image.file?.name || '',
            fileUrl: updated?.file_url || '',
            storagePath: updated?.storage_path || '',
            segments: { ...segments },
            searchText,
            label: dupLabel,
            expansionOnly,
          },
          saveError: '',
        })
        appendSaveHint(`已用本次内容替换「${dup.name}」（${dupLabel}）${includesExpansion ? '（含扩展建议，非知识库内容）' : ''}${articleError ? `（专题笔记更新失败：${articleError}）` : ''}`)
        // 登记撤销快照：覆盖上一条，连续替换只回退最近一次
        if (undoSnap) {
          writeReplaceUndo(userId, undoSnap)
          setUndoReplace(undoSnap)
        }
        setImageSaveTargetId('')
        setDupTarget(null)
        setDupDiff(null)
        dupActionRef.current = ''
        setSaveModalOpen(false)
        // 保持面板打开，展示「已用本次内容替换」与撤销入口
        try {
          onImageSaved?.({
            entry: {
              id: dup.resourceId,
              nodeId: dup.nodeId,
              title: updated?.name || dup.name,
              category: updated?.category || dup.category || '其他分类',
              updated: formatDate(updated?.created_at || new Date().toISOString()),
              type: '上传',
              fileType: updated?.file_type || (expansionOnly ? 'note' : 'png'),
              fileName: updated?.file_name || image.fileName,
              fileUrl: updated?.file_url || '',
              objectPath: updated?.storage_path || '',
              view: 'forms',
              downloadable: !expansionOnly,
              source: 'kb_stage_resources',
            },
            platform: workspace.platform,
            workspaceId: workspace.id,
            nodeId: dup.nodeId,
            mode: 'update',
          })
        } catch (refreshErr) {
          console.warn('[AI图片入库] 替换成功，但局部刷新失败:', refreshErr)
        }
        return
      }

      // 更新：只改这一条资源的正文与元信息，不重传文件、不新增记录
      if (imageSaveMode === 'update') {
        const updated = await updateStageResource(image.saved.resourceId, {
          name: resourceName,
          category: imageSaveForm.category || '其他分类',
          nodeId: node.id,
          searchText,
          tags: imageSaveForm.isP0 ? 'P0' : null,
        })
        // 已选专题：有旧笔记就更新，没有就补建一篇
        let articleId = image.saved.articleId || ''
        let articleError = ''
        try {
          articleId = await syncTopicArticle({
            fileUrl: image.saved.fileUrl,
            path: image.saved.storagePath,
            existingArticleId: articleId,
          })
        } catch (articleErr) {
          articleError = articleErr?.message || '专题笔记写入失败'
          console.error('[AI图片入库] 专题笔记更新失败:', articleErr)
        }
        patchSaveTargetMessage(image, {
          saved: {
            ...image.saved,
            nodeId: node.id,
            workspaceId: workspace.id,
            platform: workspace.platform,
            name: updated?.name || resourceName,
            category: updated?.category || imageSaveForm.category || '其他分类',
            isP0: !!imageSaveForm.isP0,
            topicId: selectedTopic?.id || image.saved.topicId || '',
            articleId,
            segments: { ...segments },
            searchText,
            label: savedLabel,
          },
          saveError: '',
        })
        appendSaveHint(`已更新：${savedLabel}${includesExpansion ? '（含扩展建议，非知识库内容）' : ''}${articleError ? `（专题笔记写入失败：${articleError}）` : ''}`)
        setImageSaveTargetId('')
        setSaveModalOpen(false)
        try {
          onImageSaved?.({
            entry: {
              id: image.saved.resourceId,
              nodeId: node.id,
              title: resourceName,
              category: imageSaveForm.category || '其他分类',
              updated: formatDate(updated?.created_at || new Date().toISOString()),
              type: '上传',
              fileType: image.saved.fileType || (expansionOnly ? 'note' : 'png'),
              fileName: image.saved.fileName || image.fileName,
              fileUrl: image.saved.fileUrl,
              objectPath: image.saved.storagePath,
              view: 'forms',
              downloadable: !expansionOnly,
              source: 'kb_stage_resources',
            },
            platform: workspace.platform,
            workspaceId: workspace.id,
            nodeId: node.id,
            mode: 'update',
          })
        } catch (refreshErr) {
          console.warn('[AI图片入库] 更新成功，但局部刷新失败:', refreshErr)
        }
        return
      }

      // 新建 / 另存：另存复用已上传的文件，不重复占存储
      let fileUrl = saveMode === 'copy' ? (image.saved?.fileUrl || '') : ''
      let path = saveMode === 'copy' ? (image.saved?.storagePath || '') : ''
      let ext = saveMode === 'copy' ? (image.saved?.fileType || 'png') : ''
      let uploadedByThisSave = false
      if (expansionOnly) {
        // 无附件：不占存储，file_name / file_url / storage_path / size 全部留空（正确性由正文与分类承载）
        ext = 'note'
      } else if (!fileUrl || !path) {
        ext = (image.file.name.split('.').pop() || 'png').toLowerCase()
        const rand = Math.random().toString(36).slice(2, 8)
        const objectPath = `stage-resources/${Date.now()}-${rand}.${ext}`
        const uploaded = await uploadFile(objectPath, image.file)
        fileUrl = uploaded.url
        path = uploaded.path
        uploadedByThisSave = true
      }

      let saved
      try {
        saved = await insertStageResource({
          platform: workspace.platform,
          nodeId: node.id,
          name: resourceName,
          fileName: expansionOnly ? null : image.file.name,
          fileType: ext,
          size: expansionOnly ? null : `${(image.file.size / 1024).toFixed(1)} KB`,
          fileUrl,
          storagePath: path,
          category: imageSaveForm.category || '其他分类',
          searchText,
          tags: imageSaveForm.isP0 ? 'P0' : null,
          // 扩展建议首次存入：资源写入会话 ID；「另存为新条目」不改变原会话绑定
          aiConversationId: expansionOnly && saveMode !== 'copy' ? ensureConversationId() : null,
        })
      } catch (dbErr) {
        if (uploadedByThisSave) {
          try { await removeFile(path) } catch (rollbackErr) {
            console.warn('[AI图片入库] 数据库写入失败后，存储文件回滚失败:', rollbackErr)
          }
        }
        throw dbErr
      }

      // 记住本次入库目录，下次默认推荐
      try { localStorage.setItem(recentSaveNodeKey(workspace.id), node.id) } catch {}

      // 选中专题时同步生成该专题下的一篇笔记（图片作为附件）
      let articleId = ''
      let articleError = ''
      try {
        articleId = await syncTopicArticle({
          fileUrl: saved.file_url || fileUrl,
          path: saved.storage_path || path,
          existingArticleId: '',
          bindConversation: expansionOnly && saveMode !== 'copy',
        })
      } catch (articleErr) {
        articleError = articleErr?.message || '专题笔记写入失败'
        console.error('[AI图片入库] 专题笔记写入失败:', articleErr)
      }

      const entry = {
        id: saved.id,
        nodeId: node.id,
        title: saved.name || resourceName,
        category: saved.category || '其他分类',
        updated: formatDate(saved.created_at),
        type: '上传',
        fileType: saved.file_type || ext,
        fileName: saved.file_name || image.file?.name || '',
        fileUrl: saved.file_url || fileUrl,
        objectPath: saved.storage_path || path,
        view: 'forms',
        downloadable: !expansionOnly,
        source: 'kb_stage_resources',
      }
      const savedMeta = {
        resourceId: saved.id,
        nodeId: node.id,
        workspaceId: workspace.id,
        platform: workspace.platform,
        name: saved.name || resourceName,
        category: saved.category || imageSaveForm.category || '其他分类',
        isP0: !!imageSaveForm.isP0,
        topicId: selectedTopic?.id || '',
        articleId,
        fileType: saved.file_type || ext,
        fileName: saved.file_name || image.file?.name || '',
        fileUrl: saved.file_url || fileUrl,
        storagePath: saved.storage_path || path,
        segments: { ...segments },
        searchText,
        label: savedLabel,
        expansionOnly,
      }
      if (saveMode === 'copy') {
        // 另存只新增记录，不改变原资源的「已存入」指向
        // 查重里选择「另存为新条目」时，把该消息指向新条目，后续更新始终落在同一条
        patchSaveTargetMessage(image, imageSaveMode === 'create' ? { saved: savedMeta, saveError: '' } : { saveError: '' })
        appendSaveHint(`已另存为：${savedLabel}${includesExpansion ? '（含扩展建议，非知识库内容）' : ''}${articleError ? `（专题笔记写入失败：${articleError}）` : ''}`)
      } else {
        // 入库结果写回该条消息（含内容签名，用于判断后续是否有新分析）
        patchSaveTargetMessage(image, { saved: savedMeta, saveError: '' })
        appendSaveHint(`已存入：${savedLabel}${includesExpansion ? '（含扩展建议，非知识库内容）' : ''}${articleError ? `（专题笔记写入失败：${articleError}）` : ''}`)
        // 存入成功后的引导：提示保存路径 + 去改名 / 新建 / 继续提问（先存入，结构可后整理）
        if (imageSaveMode === 'create') appendSaveGuide(savedLabel, { nodeId: node.id, workspaceId: workspace.id })
        // 扩展建议首次存入成功：记录会话绑定，后续追问存入默认追加到这一篇
        if (expansionOnly) {
          const nextBinding = {
            article: articleId ? { id: articleId, title: resourceName, topic_id: selectedTopic?.id || '', content: String(searchText || '').slice(0, 50000) } : null,
            resource: saved,
          }
          sessionBindingRef.current = nextBinding
          setSessionBinding(nextBinding)
        }
      }
      setImageSaveTargetId('')
      setSaveModalOpen(false)
      dupActionRef.current = ''
      // 一键创建并存入成功：弹窗关闭后派发一次左侧目录引导（指向新建的默认目录）
      if (structGuidePendingRef.current) {
        const guideDetail = structGuidePendingRef.current
        structGuidePendingRef.current = null
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('kb-guide-new-default-node', { detail: guideDetail }))
        }, 300)
      }
      // 存入成功（非另存为）：收起 AI 助手面板，把注意力交给左侧新建的目录与引导
      if (saveMode !== 'copy') setOpen(false)
      try {
        onImageSaved?.({ entry, platform: workspace.platform, workspaceId: workspace.id, nodeId: node.id })
      } catch (refreshErr) {
        console.warn('[AI图片入库] 保存成功，但局部刷新失败:', refreshErr)
      }
    } catch (err) {
      // 失败/取消时收起查重弹窗，露出弹窗内的错误提示；dupActionRef 保留，重试直接沿用上次选择
      setDupTarget(null)
      // 主动取消（AbortError）不算入库失败：不写红色系统错误，也不把消息标记为保存失败
      if (err?.name === 'AbortError') {
        console.warn('[AI图片入库] 保存已取消:', err)
        setImageSaveCancelled(true)
        setImageSaveError('操作已取消，图片和表单已保留，可再次点击「确认存入」')
        reopenModalOnFail = true
      } else {
        console.error('[AI图片入库] 保存失败:', err)
        const failMsg = err?.message || '存入失败，请重试'
        setImageSaveCancelled(false)
        setImageSaveError(failMsg)
        // 失败原因也回到对话区，并保留该消息供重试（存储文件已回滚，不会写半条数据）
        if (image) patchSaveTargetMessage(image, { saveError: failMsg })
        reopenModalOnFail = true
      }
    } finally {
      imageSavingRef.current = false
      setImageSaving(false)
      // 一键创建的工作区兜底只在本次入库期间有效，入库结束后恢复「已删除工作区」的正常清理
      quickSetupWorkspaceRef.current = null
      // 失败 / 取消：恢复弹窗，勾选与表单内容原样保留，可直接重试
      if (reopenModalOnFail) {
        restoreSaveErrorRef.current = true
        setSaveModalOpen(true)
      }
    }
  }

  // 查重弹窗操作：替换原内容（保留原条目）/ 另存为新条目 / 取消（表单与图片原样保留）
  const handleDupReplace = () => {
    if (!dupTarget || imageSavingRef.current || dupCheckingRef.current) return
    dupActionRef.current = 'replace'
    handleImageSave()
  }
  const handleDupSaveNew = () => {
    if (!dupTarget || imageSavingRef.current || dupCheckingRef.current) return
    dupActionRef.current = 'copy'
    handleImageSave()
  }
  const handleDupCancel = () => {
    if (imageSavingRef.current) return
    dupActionRef.current = ''
    setDupTarget(null)
    setDupDiff(null)
  }

  // 撤销替换：恢复旧正文与旧专题文章，刷新专题计数与列表；过期或失败给出明确提示
  const handleUndoReplace = async () => {
    const snap = undoReplace
    if (!snap || !snap.resourceId || undoBusyRef.current) return
    if (Date.now() - snap.ts > UNDO_REPLACE_TTL_MS) {
      clearReplaceUndo(userId)
      setUndoReplace(null)
      notify?.('撤销已过期，旧版本不再保留')
      return
    }
    undoBusyRef.current = true
    setUndoBusy(true)
    try {
      // 只回写正文与检索文本，名称 / 目录 / 分类 / P0 保持原条目不变
      await updateStageResource(snap.resourceId, { searchText: snap.oldSearchText })
      if (snap.oldArticle?.id) {
        await updateKbArticle(snap.oldArticle.id, {
          content: snap.oldArticle.content,
          summary: snap.oldArticle.summary,
          wordCount: snap.oldArticle.wordCount,
        })
        if (snap.oldArticle.topicId) await syncTopicArticleCount(snap.oldArticle.topicId)
      }
      // 会话内「已存入」签名同步回旧值，避免后续「更新」误判为无变化
      if (snap.msgId) {
        const patch = (list) => list.map((m) => (m.id === snap.msgId && m.saved ? { ...m, saved: { ...m.saved, searchText: snap.oldSearchText } } : m))
        if (snap.tab === 'qa') setQaMessages(patch)
        else setImageMessages(patch)
      }
      clearReplaceUndo(userId)
      setUndoReplace(null)
      notify?.(`已撤销替换：「${snap.name}」已恢复为替换前内容`)
      // 通知专题 / 文章页重新拉取，刷新正文与「篇正文」计数
      onRefreshContent?.()
      try {
        onImageSaved?.({
          entry: {
            id: snap.resourceId,
            nodeId: snap.nodeId,
            title: snap.name,
            category: snap.category || '其他分类',
            updated: formatDate(new Date().toISOString()),
            type: '上传',
            fileType: snap.fileType || 'note',
            fileName: snap.fileName || '',
            fileUrl: snap.fileUrl || '',
            objectPath: snap.storagePath || '',
            view: 'forms',
            downloadable: !!snap.fileUrl,
            source: 'kb_stage_resources',
          },
          platform: snap.platform || currentPlatform,
          workspaceId: snap.workspaceId,
          nodeId: snap.nodeId,
          mode: 'update',
        })
      } catch (refreshErr) {
        console.warn('[AI图片入库] 撤销成功，但局部刷新失败:', refreshErr)
      }
    } catch (err) {
      console.error('[AI图片入库] 撤销替换失败:', err)
      notify?.(`撤销失败：${err?.message || '请稍后重试'}`)
    } finally {
      undoBusyRef.current = false
      setUndoBusy(false)
    }
  }

  // 关闭撤销卡片：快照一并清除，避免之后再次出现
  const dismissUndoReplace = () => {
    if (undoBusyRef.current) return
    clearReplaceUndo(userId)
    setUndoReplace(null)
  }

  // 一键创建并存入：默认结构回填到 state 后再触发一次真正入库（此时读到的 workspace/node 才是新值）
  useEffect(() => {
    if (!quickSavePendingRef.current) return
    if (!saveModalOpen) {
      quickSavePendingRef.current = false
      return
    }
    if (!imageSaveForm.workspaceId || !imageSaveForm.nodeId) return
    quickSavePendingRef.current = false
    handleImageSave()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveModalOpen, imageSaveForm.workspaceId, imageSaveForm.nodeId])

  // 表单指向的工作区已被删除时：关闭弹窗并清掉旧工作区/目录/分类缓存
  // 注意：完全没有工作区时不关弹窗，否则空状态（一键创建并存入）会被立刻关掉，表现为「弹窗一闪而过」
  useEffect(() => {
    // 一键创建并存入进行中（含刚回填工作区的同一帧）：工作区列表可能还没刷新，
    // 此时不能按「工作区已删除」把弹窗关掉并清空表单，否则会吞掉这次入库
    if (quickSavePendingRef.current || saveSetupBusy || imageSavingRef.current) return
    if (imageSaveForm.workspaceId && quickSetupWorkspaceRef.current?.id === imageSaveForm.workspaceId) return
    const staleFormWorkspace = !!imageSaveForm.workspaceId
      && !workspaces.some((w) => w.id === imageSaveForm.workspaceId)
    if (staleFormWorkspace) {
      if (saveModalOpen) setSaveModalOpen(false)
      setImageSaveTargetId('')
      setImageSaveError('')
      setImageSaveCancelled(false)
      setImageSaveOptions({ nodes: [], categories: [], topics: [] })
      setImageSaveForm((prev) => ({ ...prev, workspaceId: '', nodeId: '', topicId: '', category: '' }))
    }
    // 已无任何工作区：只清理残留的“上次入库目录”缓存，弹窗保持打开以展示空状态
    if (workspaces.length === 0) {
      try {
        Object.keys(localStorage)
          .filter((k) => k.startsWith('kb_ai_image_save_node_'))
          .forEach((k) => localStorage.removeItem(k))
      } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaces, imageSaveForm.workspaceId, saveModalOpen])

  const sendMessage = () => {
    const text = input.trim()
    // aiInFlightRef 是同步锁：挡住同一 tick 内的重复提交（状态更新有延迟）
    if (!text || isAnalyzing || imageProcessing || aiInFlightRef.current) return

    // 图片识别 Tab：统一走图片追问（含「存入知识库」操作意图识别，命中后不调 RAG）
    if (activeTab === 'image') {
      sendImageFollowUp(text)
      return
    }

    // 知识问答 Tab：附件仍在解析时不允许发送，避免落成一张「未解析正文」的附件卡
    if (qaAttachment?.status === 'parsing') {
      notify?.('附件正在解析，请稍候再发送')
      return
    }

    // 知识问答 Tab：只带文字历史，不带任何图片上下文
    const attText = String(qaAttachment?.text || '').trim().slice(0, DOC_PROMPT_LIMIT)
    // 附件正文随提问一起提交（纯前端注入，不改后端 RAG 逻辑）
    const questionForModel = attText
      ? `【用户上传的附件《${qaAttachment.fileName}》内容节选】\n${attText}\n\n【用户问题】${text}`
      : text
    if (qaAttachment && !attText) notify?.('该附件未解析正文，将仅按文件名与问题检索')
    const att = qaAttachment
    setQaAttachment(null)
    setQaInput('')
    // 附件（文档 / 图片）落成一条附件卡消息，便于查看解析结果、继续追问与「存入知识库」
    let docCard = null
    if (att) {
      const docId = `qa-doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const isReady = att.status === 'ready' && !!String(att.text || '').trim()
      if (att.file) docFileCacheRef.current[docId] = att.file
      docCard = {
        role: 'ai',
        id: docId,
        kind: 'doc-chat',
        docStatus: isReady ? 'ready' : 'error',
        fileName: att.fileName,
        fileType: att.fileType,
        file: att.file || null,
        content: isReady ? buildDocSummary(att.text) : (EXTRACT_FAIL_TEXT[att.errorReason] || EXTRACT_FAIL_TEXT.PARSE_ERROR),
        fullText: isReady ? att.text : '',
        docStats: att.stats || null,
        docTruncated: String(att.text || '').length > DOC_PREVIEW_LIMIT,
        docErrorReason: isReady ? '' : (att.errorReason || 'PARSE_ERROR'),
        results: [],
      }
    }
    setQaMessages((prev) => [...prev, { role: 'user', content: text }, ...(docCard ? [docCard] : [])])
    recordHistory(text, 'free')
    runThinkingFlow(() => buildRetrievalAnswer(questionForModel, null))
  }

  // 图片识别 Tab 的追问 / 存入意图
  const sendImageFollowUp = (rawText) => {
    const text = String(rawText || '').trim()
    if (!text || isAnalyzing || aiInFlightRef.current) return

    // 1) 操作意图：存入知识库 / 保存 / 归档 → 不发检索请求，直接打开入库弹窗
    if (isSaveIntent(text)) {
      setImageMessages((prev) => [...prev, { role: 'user', content: text }])
      setImageInput('')
      const target = [...imageMessages].reverse().find((m) => m.kind === 'image-chat' && m.imageStatus === 'ready')
      if (!target?.description) {
        setImageMessages((prev) => [...prev, {
          role: 'ai', kind: 'image-hint', content: '请先上传图片并完成识别，再存入知识库。', results: [],
        }])
        return
      }
      if (target.saved) {
        // 已存入：有新增分析走更新，没有则只提示，不重复写库
        if (!hasNewSavedContent(target)) {
          notify?.('当前内容已存入，无新增内容')
          setImageMessages((prev) => [...prev, {
            role: 'ai', kind: 'image-hint', content: '当前内容已存入，无新增内容；如需沉淀新结论，请先在对话中继续追问。', results: [],
          }])
          return
        }
        openImageSave(target, 'update')
        setImageMessages((prev) => [...prev, {
          role: 'ai', kind: 'image-hint', content: '已为你打开更新设置，可把最新分析合并进已存入的资源。', results: [],
        }])
        return
      }
      openImageSave(target, 'create')
      setImageMessages((prev) => [...prev, {
        role: 'ai', kind: 'image-hint', content: '已为你打开入库设置，确认保存位置后即可存入知识库。', results: [],
      }])
      return
    }

    // 2) 尚无图片上下文：提示先上传，不发起检索
    if (!imageContext?.description) {
      setImageMessages((prev) => [...prev,
        { role: 'user', content: text },
        { role: 'ai', kind: 'image-hint', content: '请先在上方上传图片，我会基于图片内容回答你的追问。', results: [] },
      ])
      setImageInput('')
      return
    }

    // 3) 正常追问：携带当前图片上下文 + 本 Tab 最近历史
    setImageMessages((prev) => [...prev, { role: 'user', content: text }])
    setImageInput('')
    recordHistory(text, 'free', 'image')
    runThinkingFlow(() => buildRetrievalAnswer(text, {
      previewUrl: imageContext.previewUrl,
      source: {
        type: 'resource',
        sourceType: 'temporary-image',
        temporary: true,
        id: imageContext.messageId || 'temp-image-session',
        title: imageContext.fileName,
        fileName: imageContext.fileName,
        fileType: imageContext.fileType,
        category: '临时图片',
        content: imageContext.contextText,
      },
    }))
  }

  // 粘贴 / 拖拽统一入口（仅图片识别 Tab，只收图片）
  useEffect(() => {
    if (!open || activeTab !== 'image') return
    const onPaste = (e) => {
      const files = Array.from(e.clipboardData?.files || [])
      const img = files.find((f) => String(f.type || '').startsWith('image/'))
      if (!img) return
      e.preventDefault()
      handleImageFile(img)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeTab, isAnalyzing])

  const handleDrop = (e) => {
    if (activeTab !== 'image') return
    e.preventDefault()
    const files = Array.from(e.dataTransfer?.files || [])
    const img = files.find((f) => String(f.type || '').startsWith('image/'))
    if (img) handleImageFile(img)
  }

  const handleKeyDown = (e) => {
    // 中文输入法拼写中按 Enter 只是上屏候选词，不能当成发送，否则会发出「图」「图里的」这类半截问题
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  // ===== 临时测试模式（仅用于诊断思考动画，不影响正式逻辑）=====
  // 控制台调用：window.__testRobotState('thinking')
  useEffect(() => {
    const testRobotState = (state) => {
      if (state !== 'thinking') {
        console.warn('[AI测试] __testRobotState 目前仅支持 "thinking"，收到：', state)
        return
      }
      const log = (tag) => {
        const v = perchVideoRef.current
        console.log('[AI测试]', tag, {
          src: v?.src || '',
          paused: v?.paused,
          currentTime: v?.currentTime != null ? Number(v.currentTime).toFixed(2) : null,
          duration: v?.duration != null ? Number(v.duration).toFixed(2) : null,
          readyState: v?.readyState,
          networkState: v?.networkState,
          error: v?.error ? { code: v.error.code, message: v.error.message } : null,
        })
      }

      console.log('[AI测试] 先探测 ai-thinking.webm 是否存在')
      fetch('/assets/images/ai-thinking.webm', { method: 'HEAD' })
        .then((r) => console.log('[AI测试] ai-thinking.webm →', r.status, r.ok ? '存在(OK)' : '不存在(NOT FOUND)'))
        .catch((e) => console.error('[AI测试] ai-thinking.webm 探测失败：', e))

      console.log('[AI测试] 强制进入 thinking，持续 3s（随后 answered 2s，再回 idle）')
      setRobotState('thinking')

      setTimeout(() => {
        const v = perchVideoRef.current
        log('thinking 初始检查（期望 src=/assets/images/ai-thinking.webm）')
        if (v?.error) {
          console.error('[AI测试] ai-thinking.webm 加载失败，当前 src =', v?.src || '(空)')
        } else {
          console.log('[AI测试] ai-thinking.webm 加载正常')
        }
      }, 800)

      setTimeout(() => log('thinking 中期检查（约6s：一个完整循环后仍应循环播放）'), 6000)

      setTimeout(() => {
        console.log('[AI测试] 6.5s 到，切到 answered')
        setRobotState('answered')
        setTimeout(() => {
          console.log('[AI测试] answered 2s 到，切回 idle/perch')
          setRobotState('idle')
          setTimeout(() => log('恢复 idle 后检查（期望切回 ai-perch.webm）'), 300)
        }, 2000)
      }, 6500)
    }

    window.__testRobotState = testRobotState
    return () => {
      if (window.__testRobotState === testRobotState) delete window.__testRobotState
    }
  }, [setRobotState])

  // 引导问题：每次打开面板按当前工作区状态重新生成 2-4 条（候选池与抽取规则见 lib/aiGuideQuestions.js）
  const [guideQuestions, setGuideQuestions] = useState(() => generateGuideQuestions({ failed: true }))
  useEffect(() => {
    if (!open || !workspacesLoaded) return
    let cancelled = false
    const build = async () => {
      const lastKeys = loadLastGuideKeys(userId, currentPlatform)
      const apply = (ctx) => {
        const next = generateGuideQuestions(ctx, lastKeys)
        if (cancelled) return
        setGuideQuestions(next)
        saveLastGuideKeys(userId, currentPlatform, next.map((q) => q.key))
      }
      try {
        if (!workspaces.length || !currentWorkspace) {
          apply({ workspaceCount: 0 })
          return
        }
        const [nodes, stats, resources, p0Items] = await Promise.all([
          fetchTreeNodes(currentPlatform),
          fetchOverviewStats(),
          fetchAllStageResources(),
          fetchP0Items(),
        ])
        const checklistData = loadP0Checklist(userId, currentPlatform)
        const customCount = (checklistData.customItems?.length || 0) + (checklistData.groups?.length || 0)
        const hints = { userId, autoCount: p0Items?.length || 0, customCount }
        const checklistEnabled = resolveWorkspaceP0Enabled(currentWorkspace, hints)
        const checklistName = resolveChecklistName(currentWorkspace, hints)
        // 待完成数与检查项页面同口径：已归入模块的自动项 + 自定义项，减去已勾选
        const assignedAutoKeys = (p0Items || [])
          .filter((a) => {
            const keys = [a.key || `auto:${a.id}`, ...(a.aliasKeys || [])]
            return keys.some((k) => checklistData.assignments?.[k])
          })
          .map((a) => a.key || `auto:${a.id}`)
        const customKeys = (checklistData.customItems || []).map((c) => `custom:${c.id}`)
        const itemKeys = [...assignedAutoKeys, ...customKeys]
        const checkedCount = itemKeys.filter((k) => checklistData.checked?.[k]).length
        apply({
          workspaceCount: workspaces.length,
          nodeCount: nodes?.length || 0,
          articleCount: stats?.articleCount || 0,
          resourceCount: Math.max(stats?.resourceCount || 0, resources?.length || 0),
          checklistEnabled,
          checklistName,
          checklistPending: itemKeys.length - checkedCount,
        })
      } catch (e) {
        console.warn('[AI引导问题] 生成失败，回退固定问题:', e?.message || e)
        if (!cancelled) setGuideQuestions(generateGuideQuestions({ failed: true }))
      }
    }
    build()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspacesLoaded, currentPlatform, currentWorkspace?.id])


  // 附件图标：按真实文件后缀取图标与配色（与附件列表保持一致）
  const resourceIconMeta = (r) => {
    const ext = String(r.fileName || r.title || '').split('.').pop().toLowerCase()
    // 文本笔记没有文件名，图标按 file_type 取
    const meta = FILE_TYPE_META[r.fileType === 'note' ? 'note' : ext]
    if (meta) return { Icon: meta.Icon, cls: meta.iconClass, bg: meta.badgeClass.split(' ')[0] }
    return { Icon: FileIcon, cls: 'text-sky-600', bg: 'bg-sky-50' }
  }

  // 「重新解析」：取回原文件 → 按格式抽取正文（图片走 VLM，文档走本地解析）→ 回写 kb_stage_resources.search_text
  const retryExtractSource = async (r) => {
    if (!r?.id || retryingSourceIds[r.id]) return
    setRetryingSourceIds((prev) => ({ ...prev, [r.id]: true }))
    try {
      const fileResp = await fetch(`/api/files/${r.id}?token=${encodeURIComponent(getAuthToken())}`)
      if (!fileResp.ok) throw new Error(`读取文件失败（HTTP ${fileResp.status}）`)
      const blob = await fileResp.blob()
      const fileName = r.fileName || r.title || 'file'
      const extracted = await extractResourceTextDetailed(new File([blob], fileName, { type: blob.type || '' }))
      if (!extracted.text) throw new Error(EXTRACT_FAIL_TEXT[extracted.reason] || '该文件没有可解析的正文')
      const upResp = await fetch('/api/db/kb_stage_resources/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({
          values: { search_text: text },
          filters: [{ op: 'eq', column: 'id', value: r.id }],
        }),
      })
      if (!upResp.ok) throw new Error(`写入检索正文失败（HTTP ${upResp.status}）`)
      setRetriedSourceIds((prev) => ({ ...prev, [r.id]: true }))
      notify?.('正文已解析，可用于检索')
    } catch (e) {
      console.warn('[retryExtractSource] 失败:', e?.message || e)
      notify?.(`解析失败：${e?.message || '请稍后重试'}`)
    } finally {
      setRetryingSourceIds((prev) => {
        const next = { ...prev }
        delete next[r.id]
        return next
      })
    }
  }

  // 附件卡片：圆角浅色背景 + 图标/名称/文件名/分类 + 预览/下载小按钮
  const renderResourceCard = (r, j) => {
    if (r.sourceType === 'temporary-image' && r.temporary) {
      return (
        <div key={r.id || j} className="rounded-xl border border-blue-100/80 bg-blue-50/60 p-3">
          <div className="flex items-start gap-2.5">
            {r.previewUrl ? (
              <img src={r.previewUrl} alt={r.fileName || r.title} className="h-12 w-12 shrink-0 rounded-lg border border-blue-100 object-cover" />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white text-sky-600">
                <FileIcon className="h-5 w-5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-gray-800">{r.title || r.fileName}</div>
              <div className="mt-0.5 truncate text-xs text-gray-400">{r.fileName}</div>
              <span className="mt-1.5 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-600">临时图片</span>
            </div>
          </div>
          {r.content && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-gray-500">{r.content}</p>}
        </div>
      )
    }

    const { Icon, cls, bg } = resourceIconMeta(r)
    // 文本笔记（扩展建议）没有原文件：按 note 类型走正文预览，不算「缺少预览字段」
    const isNote = r.fileType === 'note'
    // 判断预览所需字段是否齐全
    const canPreview = isNote ? !!r.id : !!(r.id && (r.fileUrl || r.fileName))
    const handleCardClick = () => {
      if (!canPreview) {
        console.warn('[RAG source] 附件缺少预览字段，无法定位来源:', r)
        notify?.('无法定位来源，缺少文件 ID 或下载地址')
        return
      }
      try {
        setPreviewResource({
          id: r.id,
          fileName: isNote ? '' : (r.fileName || r.title),
          fileType: r.fileType || '',
          name: r.title,
          fileUrl: r.fileUrl || '',
        })
      } catch (err) {
        console.warn('[RAG source] 打开预览失败:', err)
        notify?.('打开文件预览失败')
      }
    }
    return (
      <div
        key={r.id || j}
        onClick={handleCardClick}
        className={`rounded-xl border p-3 transition ${
          canPreview
            ? 'cursor-pointer border-blue-100/80 bg-blue-50/60 hover:border-blue-300 hover:shadow-md'
            : 'cursor-not-allowed border-dashed border-gray-200 bg-gray-50/50 opacity-70'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${bg}`}>
            <Icon className={`h-4 w-4 ${cls}`} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-gray-800">{r.title}</div>
            {canPreview ? (
              <>
                <div className="mt-0.5 truncate text-xs text-gray-400">{isNote ? '文本笔记 · 非知识库内容' : (r.fileName || r.summary)}</div>
                <span className="mt-1.5 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-600">
                  {r.category || '其他分类'}
                </span>
                {/* 真实类型：表格 / 图片 / 演示 / 文档 / 附件（按文件扩展名判断，不统一显示为附件） */}
                <span className="ml-1 mt-1.5 inline-block rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
                  {resourceTypeLabel(r.fileName || r.title, r.fileType)}
                </span>
                {/* 仅文件名/标题命中、没有可解析正文的附件：明确标注 + 提供单张重新解析入口 */}
                {r.hasContent === false && !retriedSourceIds[r.id] && (
                  <span
                    className="ml-1 mt-1.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-600"
                    title={canExtractText(r.fileName || r.title)
                      ? '未解析正文：可能为扫描件或解析失败，可点击「重新解析」重试'
                      : '老版 doc/ppt 格式不支持正文解析，仅作附件保存'}
                  >
                    未解析正文
                  </span>
                )}
                {r.hasContent === false && !retriedSourceIds[r.id] && canExtractText(r.fileName || r.title) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      retryExtractSource(r)
                    }}
                    disabled={!!retryingSourceIds[r.id]}
                    className="ml-1 mt-1.5 inline-block rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-600 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {retryingSourceIds[r.id] ? '解析中…' : '重新解析'}
                  </button>
                )}
              </>
            ) : (
              <span className="mt-0.5 block text-xs font-medium text-red-400">无法定位来源</span>
            )}
          </div>
        </div>
        {canPreview && (
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              onClick={(e) => {
                e.stopPropagation()
                handleCardClick()
              }}
              className="flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
            >
              <EyeIcon className="h-3.5 w-3.5" />
              {isNote ? '查看' : '预览'}
            </button>
            {/* 文本笔记没有原文件：不提供下载 */}
            {!isNote && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  downloadFile({ fileUrl: r.fileUrl, fileName: r.fileName, title: r.title })
                }}
                className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-500 transition hover:border-blue-200 hover:text-blue-600"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                下载
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  // 非附件类结果（文章 / 专题 / 目录）的来源卡片
  const renderLinkCard = (r, j) => {
    // 判断跳转所需 ID 是否齐全
    const canNavigate =
      (r.type === 'article' && r.stageNo && r.topicId && r.articleId) ||
      (r.type === 'topic' && r.stageNo && r.topicId) ||
      (r.type === 'dir' && r.nodeId)
    const handleClick = () => {
      if (!canNavigate) {
        // 缺 ID：不静默，打印完整字段 + Toast 提示
        console.warn('[RAG source] 来源缺少跳转字段，无法定位来源:', r)
        notify?.('无法定位来源，缺少必要的 ID 字段')
        return
      }
      try {
        if (r.type === 'topic' && r.stageNo && r.topicId) onNavigate(`topic:${r.stageNo}:${r.topicId}`)
        else if (r.type === 'dir' && r.nodeId) onNavigate(`node:${r.nodeId}`)
        else if (r.type === 'article' && r.stageNo && r.topicId && r.articleId) onNavigate(`article:${r.stageNo}:${r.topicId}:custom:${r.articleId}`)
      } catch (err) {
        console.warn('[RAG source] 跳转失败:', err)
        notify?.('跳转来源页面失败')
      }
    }
    return (
      <button
        key={r.id || j}
        onClick={handleClick}
        className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
          canNavigate
            ? 'cursor-pointer border-gray-100 bg-gray-50/70 hover:border-blue-300 hover:bg-blue-50/60 hover:shadow-sm'
            : 'cursor-not-allowed border-dashed border-gray-200 bg-gray-50/50 opacity-70'
        }`}
      >
        {r.type === 'article' ? (
          <FileIcon className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
        ) : r.type === 'dir' ? (
          <FolderIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        ) : (
          <BookIcon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-gray-800">{r.title}</span>
          {canNavigate ? (
            <>
              <span className="mt-0.5 line-clamp-2 block text-xs text-gray-400">{r.summary}</span>
              <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${r.type === 'article' ? 'bg-blue-50 text-blue-600' : r.type === 'dir' ? 'bg-amber-50 text-amber-600' : 'bg-indigo-50 text-indigo-600'}`}>
                {r.type === 'article' ? '文章' : r.type === 'dir' ? '目录' : '专题'}
              </span>
            </>
          ) : (
            <span className="mt-0.5 block text-xs font-medium text-red-400">无法定位来源</span>
          )}
        </span>
      </button>
    )
  }

  const SOURCE_LABELS = { article: '文章', dir: '目录', topic: '专题', resource: '附件' }

  // 紧凑单行目录行（仅用于「当前工作空间下共有 X 个目录」这类纯目录列表）
  const renderDirRow = (r, j) => (
    <button
      key={r.id || j}
      onClick={() => { if (r.type === 'dir' && r.nodeId) onNavigate(`node:${r.nodeId}`) }}
      className="flex w-full items-center gap-2.5 rounded-lg border border-gray-100 bg-white px-3 text-left transition hover:border-blue-200 hover:bg-blue-50/60"
      style={{ minHeight: 40, height: 44 }}
    >
      <FolderIcon className="h-4 w-4 shrink-0 text-amber-500" />
      <span className="min-w-0 flex-1 truncate text-sm text-gray-700">{r.title}</span>
      <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 text-gray-300" />
    </button>
  )

  // 入库弹窗派生状态：当前勾选片段、是否有最新问答、是否至少保留一个文本片段
  const saveSegments = imageSaveForm.segments
    || (saveSourceType === 'expansion' ? DEFAULT_EXPANSION_SAVE_SEGMENTS : saveSourceType === 'qa' ? DEFAULT_QA_SAVE_SEGMENTS : saveSourceType === 'doc' ? DEFAULT_DOC_SAVE_SEGMENTS : DEFAULT_SAVE_SEGMENTS)
  // 目标消息：id 为空时直接回退到打开弹窗时记录的对象，避免误命中列表首条无关消息
  const saveTargetMessage = (!!imageSaveTargetId && messagesOfTab(saveSourceTab).find((m) => m.id === imageSaveTargetId)) || saveTargetMsgRef.current || null
  // 扩展建议挂在回答本身，问题在该条消息之前，取法与其他片段相反
  const saveLatestQa = saveTargetMessage
    ? (saveSourceType === 'expansion'
      ? collectExpansionQa(saveTargetMessage, saveSourceTab)
      : collectLatestQa(saveTargetMessage.id, saveSourceTab))
    : null
  // 扩展建议场景里的「基于知识库回答」：非空且不是拒答兜底文案时才算有知识库依据
  const saveKbAnswerAvailable = saveSourceType === 'expansion'
    && !!String(saveLatestQa?.answer || '').trim()
    && !/未找到|没有找到|未检索到/.test(String(saveLatestQa.answer))
  const saveHasTextSegment = saveSourceType === 'expansion'
    ? !!(saveSegments.latest || (saveSegments.expansion && saveLatestQa?.expansion) || (saveSegments.kbAnswer && saveKbAnswerAvailable))
    : saveSourceType === 'qa'
      ? !!(saveSegments.summary || saveSegments.full || (saveSegments.latest && saveLatestQa) || (saveSegments.expansion && saveLatestQa?.expansion))
      : !!(
        saveSegments.overview
        || saveSegments.analysis
        || (saveSegments.latest && saveLatestQa)
        || (saveSegments.expansion && saveLatestQa?.expansion)
        || saveSegments.full
      )

  return (
    <>
      {/* 触发按钮：右下角悬浮机器人（可拖拽，待机透明视频，短距离点击展开面板）。
          「显示 AI 知识助手」偏好关闭时入口隐藏；面板打开时即便关闭开关也保留面板，
          直到用户手动关闭（此时 open=false 且 assistantEnabled=false → 入口消失）。 */}
      {!open && assistantEnabled && (
        <button
          ref={robotRef}
          onPointerDown={handleDragStart}
          onMouseEnter={() => setRobotHovered(true)}
          onMouseLeave={() => setRobotHovered(false)}
          style={{
            background: 'transparent',
            ...(robotPos
              ? { left: robotPos.x, top: robotPos.y, right: 'auto', bottom: 'auto' }
              : { right: '24px', bottom: '24px' }),
          }}
          className={`pointer-events-none fixed z-[100] border-0 bg-transparent p-0 shadow-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          {/* 悬停提示气泡（默认隐藏，悬停淡入，点击/拖拽/移出时消失） */}
          <div
            className={`pointer-events-none absolute bottom-full right-0 mb-3 transition-all duration-200 ${
              robotHovered && !dragging ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
            }`}
          >
            <div className="kb-tooltip-float relative" style={{ filter: 'drop-shadow(0 8px 16px rgba(17, 24, 39, 0.12))' }}>
              <div className="whitespace-nowrap rounded-xl bg-white px-3.5 py-2 text-sm font-medium text-[#333333]">
                随时可以问我知识库的问题
              </div>
              <span className="absolute -bottom-[5px] right-7 h-3 w-3 rotate-45 bg-white" />
            </div>
          </div>

          <div className="kb-ai-float pointer-events-none">
            <video
              src="/assets/images/ai-idle.webm"
              autoPlay
              loop
              muted
              playsInline
              disablePictureInPicture
              className="pointer-events-none h-auto w-[117px] max-sm:w-[94px] object-contain"
              style={{ background: 'transparent', filter: 'drop-shadow(0 6px 16px rgba(37, 99, 235, 0.18))' }}
            />
          </div>
          {/* 可交互命中层：只覆盖机器人本体，视频四周的透明区域不拦截下方按钮（点击/拖拽事件冒泡到按钮） */}
          <span
            aria-hidden="true"
            className="pointer-events-auto absolute left-[12px] right-[12px] top-[34px] bottom-0"
          />
        </button>
      )}

      {/* 对话面板 */}
      {open && (
        <div
          ref={panelRef}
          onDragOver={(e) => { if (activeTab === 'image') e.preventDefault() }}
          onDrop={handleDrop}
          className="kb-ai-panel-in fixed bottom-6 right-6 z-[110] flex h-[620px] w-[480px] flex-col overflow-hidden rounded-2xl bg-white shadow-[0_0_30px_rgba(37,99,235,0.2)]"
        >
          {/* 头部：头像 + 标题 + 历史 / 清空 / 关闭（Tab 胶囊在输入框上方） */}
          <div className="flex items-center gap-3 border-b border-gray-100 bg-white px-4 py-3">
              <AIRobotAvatar size="sm" />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold text-gray-900">AI 知识助手</h3>
                <p className="truncate text-xs text-gray-400">
                  {workspaces.length === 0 ? '未创建工作空间' : currentWorkspace?.name || currentPlatform}
                </p>
              </div>
              {/* 历史询问：两个 Tab 共用入口，列表内按标签区分来源 */}
              <button
                onClick={() => setShowHistory((v) => !v)}
                title="历史询问"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  showHistory ? 'bg-blue-50 text-blue-600' : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
                }`}
              >
                <ClockIcon className="h-4 w-4" />
              </button>
              <button
                onClick={clearChat}
                title="新建对话 / 清空当前会话"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
              <button
                onClick={() => setOpen(false)}
                title="关闭"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
          </div>

          {/* 内容区：欢迎卡片 + 快捷问题（未对话） 或 消息列表（已对话） */}
          <div ref={listRef} className="flex-1 overflow-y-auto bg-[#f7f8fa] px-4 py-4">
            {showHistory ? (
              <div className="flex h-full flex-col">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-gray-800">历史询问</h4>
                  <div className="flex items-center gap-3">
                    {history.length > 0 && (
                      <button
                        onClick={clearHistory}
                        className="text-xs font-medium text-gray-400 transition hover:text-red-500"
                      >
                        清空全部
                      </button>
                    )}
                    <button
                      onClick={() => setShowHistory(false)}
                      className="text-xs font-medium text-gray-400 transition hover:text-blue-600"
                    >
                      返回对话
                    </button>
                  </div>
                </div>
                {history.length === 0 ? (
                  <PageState type="empty" compact title="暂无历史询问" description="去问问小知吧" />
                ) : (
                  <div className="space-y-2">
                    {history.map((h, i) => {
                      const isImage = h.tab === 'image'
                      const title = h.title || h.text
                      const showSub = !!String(h.text || '').trim() && h.text !== title
                      return (
                        <button
                          key={`${h.ts}-${i}`}
                          onClick={() => askFromHistory(h)}
                          disabled={isAnalyzing}
                          className="group flex w-full items-center gap-3 rounded-xl border border-gray-100 bg-white px-3.5 py-3 text-left shadow-sm transition hover:border-blue-200 hover:shadow disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {/* 图片会话回放缩略图；知识问答用时钟图标占位 */}
                          {isImage && h.thumbnail ? (
                            <img
                              src={h.thumbnail}
                              alt={title}
                              className="h-10 w-10 shrink-0 rounded-lg border border-gray-100 object-cover"
                            />
                          ) : (
                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${isImage ? 'bg-sky-50 text-sky-600' : 'bg-blue-50 text-blue-600'}`}>
                              {isImage ? <FileIcon className="h-4 w-4" /> : <ClockIcon className="h-4 w-4" />}
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span
                                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                                  isImage ? 'bg-sky-50 text-sky-600' : 'bg-blue-50 text-blue-600'
                                }`}
                              >
                                {isImage ? '图片识别' : '知识问答'}
                              </span>
                              {isImage && h.saved && (
                                <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600">已存入</span>
                              )}
                              <span className="truncate text-sm font-medium text-gray-700">{title}</span>
                            </span>
                            <span className="mt-1 flex items-center gap-2 text-[11px] text-gray-400">
                              <span className="shrink-0">{formatHistoryTime(h.ts)}</span>
                              {showSub && <span className="min-w-0 truncate">{h.text}</span>}
                            </span>
                          </span>
                          <span
                            onClick={(e) => {
                              e.stopPropagation()
                              removeHistory(h.ts)
                            }}
                            title="删除该条历史"
                            className="shrink-0 rounded-md p-1 text-gray-300 transition hover:bg-red-50 hover:text-red-500"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </span>
                          <svg className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 18l6-6-6-6" />
                          </svg>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            ) : messages.length === 0 ? (
              activeTab === 'image' ? (
                <ImageTabWelcome
                  onPick={() => imageInputRef.current?.click()}
                  disabled={isAnalyzing}
                  hint={imageUploadHint}
                />
              ) : (
                <QaWelcomePanel questions={guideQuestions} onAsk={handleGuideQuestion} disabled={isAnalyzing} />
              )
            ) : (
              <div className="space-y-3">
                {messages.map((m, i) => {
                  if (m.role === 'user') {
                    const hasImage = !!(m.imageThumbnail || m.imageUrl || m.fileName)
                    const openImagePreview = () => {
                      if (!m.imageUrl) { notify?.('原图已过期，仅保留概览与文字内容'); return }
                      setPreviewResource({ id: '', fileName: m.fileName || '图片', name: m.fileName || '图片', previewUrl: m.imageUrl })
                    }
                    return (
                      <div
                        key={i}
                        className="flex justify-end"
                        ref={i === messages.length - 1 ? userMsgAnchorRef : null}
                      >
                        <div className="flex max-w-[80%] flex-col items-end gap-1.5">
                          {hasImage && (
                            <button
                              type="button"
                              onClick={openImagePreview}
                              title={m.imageUrl ? '点击预览图片' : (m.fileName || '图片')}
                              className={`flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 p-1.5 pr-2.5 text-left transition ${
                                m.imageUrl ? 'cursor-pointer hover:border-blue-300 hover:bg-blue-50' : 'cursor-default'
                              }`}
                            >
                              {m.imageThumbnail ? (
                                <img src={m.imageThumbnail} alt={m.fileName || '图片'} className="h-10 w-10 shrink-0 rounded-lg border border-white object-cover" />
                              ) : (
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-sky-600">
                                  <FileIcon className="h-4 w-4" />
                                </span>
                              )}
                              <span className="max-w-[150px] truncate text-xs font-medium text-gray-600">{m.fileName || '图片'}</span>
                            </button>
                          )}
                          {!!m.attachment && (
                            <span
                              className={`flex items-center gap-1.5 rounded-xl border px-2 py-1 text-xs ${
                                m.attachment.status === 'ready'
                                  ? 'border-blue-100 bg-blue-50/70 text-gray-600'
                                  : 'border-amber-200 bg-amber-50 text-amber-700'
                              }`}
                              title={m.attachment.status === 'ready' ? '已解析正文，回答基于该附件' : '未解析正文，仅按文件名与问题检索'}
                            >
                              <FileIcon className="h-3.5 w-3.5" />
                              <span className="max-w-[170px] truncate">{m.attachment.fileName}</span>
                              <span>{m.attachment.status === 'ready' ? '已解析' : m.attachment.status === 'parsing' ? '解析中' : '未解析正文'}</span>
                            </span>
                          )}
                          {!!String(m.content || '').trim() && (
                            <div className="whitespace-pre-wrap rounded-2xl rounded-br-sm bg-blue-600 px-3.5 py-2.5 text-sm text-white shadow-sm">
                              {m.content}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  }

                  // 文档消息：解析中 / 摘要（可展开完整正文）/ 未解析正文 + 重试
                  if (m.kind === 'doc-chat') {
                    const isParsing = m.docStatus === 'parsing'
                    const isErr = m.docStatus === 'error'
                    const bodyText = expandedImageFull[m.id] ? (m.fullText || m.content) : (m.content || '')
                    return (
                      <div key={i} className="flex justify-start">
                        <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 shadow-sm">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <XiaozhiSpark />
                            <span className="text-xs font-medium text-blue-600">{isParsing ? '小知正在解析文档…' : '小知回答'}</span>
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">{resourceTypeLabel(m.fileName, m.fileType)}</span>
                            {!isParsing && !isErr && !!m.fullText && (
                              <>
                                <span className="text-[11px] text-gray-400">{String(m.fullText).length} 字</span>
                                {!!m.docStats?.pages && (
                                  <span className={`text-[11px] ${m.docStats.emptyPages ? 'text-amber-600' : 'text-gray-400'}`}>
                                    共 {m.docStats.pages} 页{m.docStats.emptyPages ? `，${m.docStats.emptyPages} 页无文本层（可能为扫描件，未 OCR）` : ''}
                                  </span>
                                )}
                                {m.docTruncated && (
                                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-600">已截断</span>
                                )}
                              </>
                            )}
                          </div>
                          {isParsing ? (
                            <div className="mt-1.5 flex items-center gap-2 text-sm text-gray-500">
                              <span className="flex items-center gap-1">
                                <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" />
                                <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" style={{ animationDelay: '0.15s' }} />
                                <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" style={{ animationDelay: '0.3s' }} />
                              </span>
                              小知正在解析文档…
                            </div>
                          ) : isErr ? (
                            <div className="mt-1.5">
                              <span className="mb-1 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-600">未解析正文</span>
                              <p className="text-sm text-gray-600">{m.content || EXTRACT_FAIL_TEXT.PARSE_ERROR}</p>
                              {canExtractText(m.fileName) && (
                                <button
                                  type="button"
                                  onClick={() => retryDocUnderstanding(m.id)}
                                  className="mt-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                                >
                                  重新解析
                                </button>
                              )}
                            </div>
                          ) : (
                            <>
                              <div
                                className="mt-1.5 space-y-1.5 overflow-hidden"
                                style={expandedImageFull[m.id] ? undefined : { maxHeight: '10.5rem' }}
                              >
                                {String(bodyText || '').split(/\n+/).map((s) => s.trim()).filter(Boolean).map((p, k) => (
                                  <p key={k} className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{renderInlineMarkdown(p)}</p>
                                ))}
                              </div>
                              {String(m.fullText || '').length > 300 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedImageFull((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                                  className="mt-1.5 text-xs font-medium text-blue-600 transition hover:text-blue-700"
                                >
                                  {expandedImageFull[m.id] ? '收起' : `展开完整内容（${String(m.fullText || '').length} 字）`}
                                </button>
                              )}
                              {/* 与图片一致：继续提问 + 存入知识库 */}
                              <div className="mt-2.5 flex items-center gap-2 border-t border-gray-100 pt-2">
                                <button
                                  type="button"
                                  onClick={() => { inputRef.current?.focus() }}
                                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600"
                                >
                                  继续提问
                                </button>
                                {m.saved ? (
                                  <button
                                    type="button"
                                    onClick={() => handleViewSavedImage(m)}
                                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-600 transition hover:bg-emerald-100"
                                  >
                                    已存入 · 查看
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openImageSave(m, 'create', activeTab)}
                                    className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-blue-700"
                                  >
                                    存入知识库
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  }

                  // 图片消息：理解中 / 概览（含继续提问、存入知识库）/ 失败重试，全部在对话区内完成
                  if (m.kind === 'image-chat') {
                    const isDescribing = m.imageStatus === 'describing'
                    const isError = m.imageStatus === 'error'
                    const openPreview = () => {
                      if (!m.imageUrl) { notify?.('原图已过期，仅保留概览与文字内容'); return }
                      setPreviewResource({ id: '', fileName: m.fileName || '图片', name: m.fileName || '图片', previewUrl: m.imageUrl })
                    }
                    return (
                      <div key={i} className="flex justify-start">
                        <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 shadow-sm">
                          <div className="flex items-center gap-1.5">
                            <XiaozhiSpark />
                            <span className="text-xs font-medium text-blue-600">{isDescribing ? '小知正在理解图片…' : '小知回答'}</span>
                          </div>
                          {isDescribing ? (
                            <div className="mt-1.5 flex items-center gap-2 text-sm text-gray-500">
                              <span className="flex items-center gap-1">
                                <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" />
                                <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" style={{ animationDelay: '0.15s' }} />
                                <span className="kb-typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" style={{ animationDelay: '0.3s' }} />
                              </span>
                              小知正在理解图片…
                            </div>
                          ) : isError ? (
                            <div className="mt-1.5">
                              <p className="text-sm text-red-500">图片未解析成功：{m.content || '请稍后重试'}</p>
                              {m.file && (
                                <button
                                  type="button"
                                  onClick={() => retryImageUnderstanding(m.id)}
                                  className="mt-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                                >
                                  重新识别
                                </button>
                              )}
                            </div>
                          ) : (
                            <>
                              {/* 默认只展示精简概览：最多 8 行，超出裁切；完整识别内容放进折叠区 */}
                              <div
                                className="mt-1.5 space-y-1.5 overflow-hidden"
                                style={expandedImageFull[m.id] ? undefined : { maxHeight: '10.5rem' }}
                              >
                                {String(m.content || '').split(/\n+/).map((s) => s.trim()).filter(Boolean).map((p, k) => (
                                  <p key={k} className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{renderInlineMarkdown(p)}</p>
                                ))}
                              </div>
                              {!!m.fullDescription && m.fullDescription !== m.content && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedImageFull((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                                    className="mt-1.5 text-xs font-medium text-blue-600 transition hover:text-blue-700"
                                  >
                                    {expandedImageFull[m.id] ? '收起完整识别内容' : '展开完整识别内容'}
                                  </button>
                                  {expandedImageFull[m.id] && (
                                    <div className="scrollbar-thin mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-gray-50 px-2.5 py-2 text-xs leading-5 text-gray-500">
                                      {m.fullDescription}
                                    </div>
                                  )}
                                </>
                              )}
                              {!!m.saveError && (
                                <div className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-red-600">
                                  存入失败：{m.saveError}
                                </div>
                              )}
                              {/* 推荐追问：图片识别完成后的常见继续问法 */}
                              {!m.saved && (
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                  {IMAGE_FOLLOW_UPS.map((q) => (
                                    <button
                                      key={q}
                                      type="button"
                                      onClick={() => sendImageFollowUp(q)}
                                      disabled={isAnalyzing || aiSending}
                                      className="rounded-full border border-blue-100 bg-blue-50/60 px-2.5 py-1 text-[11px] font-medium text-blue-600 transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      {q}
                                    </button>
                                  ))}
                                </div>
                              )}
                              {/* 来源：只显示当前临时图片，不混知识库文章 */}
                              <div className="mt-2.5 border-t border-gray-100 pt-2">
                                <div className="mb-1.5 text-[11px] text-gray-400">来源</div>
                                <button
                                  type="button"
                                  onClick={openPreview}
                                  title={m.imageUrl ? '点击预览图片' : (m.fileName || '图片')}
                                  className={`flex w-full items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-2.5 py-2 text-left transition ${
                                    m.imageUrl ? 'hover:border-blue-300' : 'cursor-default'
                                  }`}
                                >
                                  {m.imageThumbnail ? (
                                    <img src={m.imageThumbnail} alt={m.fileName || '图片'} className="h-8 w-8 shrink-0 rounded-md border border-white object-cover" />
                                  ) : (
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white text-sky-600">
                                      <FileIcon className="h-4 w-4" />
                                    </span>
                                  )}
                                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-gray-700">{m.fileName || '图片'}</span>
                                  <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-600">{m.imageUrl ? '临时图片' : '原图已过期'}</span>
                                </button>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => inputRef.current?.focus()}
                                  className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                                >
                                  继续提问
                                </button>
                                {!m.saved ? (
                                  <button
                                    type="button"
                                    onClick={() => openImageSave(m, 'create')}
                                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700"
                                  >
                                    {m.saveError ? '重试存入' : '存入知识库'}
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleViewSavedImage(m)}
                                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100"
                                    >
                                      已存入 · 查看
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateSavedImage(m)}
                                      className={`rounded-lg px-3 py-1.5 text-xs font-medium text-white transition ${
                                        hasNewSavedContent(m) ? 'bg-blue-600 hover:bg-blue-700' : 'bg-gray-300 hover:bg-gray-400'
                                      }`}
                                    >
                                      更新已存入内容
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openImageSave(m, 'copy')}
                                      className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600"
                                    >
                                      另存为新条目
                                    </button>
                                  </>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  }

                  // 图片识别 Tab 的追问回答 / 提示消息：底部固定 [继续提问] [存入知识库]，来源只显示当前临时图片
                  if (activeTab === 'image') {
                    if (m.kind === 'save-guide') {
                      return (
                        <SaveGuideCard
                          key={i}
                          label={String(m.content || '')}
                          onGoRename={() => {
                            if (!m.guideNodeId) return
                            onNavigate?.(`node:${m.guideNodeId}`)
                            // 派发给侧边栏：直接打开该目录的重命名输入框
                            window.dispatchEvent(new CustomEvent('kb-open-rename-node', { detail: { nodeId: m.guideNodeId } }))
                          }}
                          onGoCreate={() => {
                            onNavigate?.('admin')
                            notify?.('目录在左侧目录树右键新建，业务分类在管理中心「分类」新增')
                          }}
                          onContinue={() => inputRef.current?.focus()}
                        />
                      )
                    }
                    if (m.kind === 'image-hint') {
                      return (
                        <div key={i} className="flex justify-start">
                          <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 shadow-sm">
                            <div className="flex items-center gap-1.5">
                              <XiaozhiSpark />
                              <span className="text-xs font-medium text-blue-600">小知</span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{renderInlineMarkdown(String(m.content || ''))}</p>
                          </div>
                        </div>
                      )
                    }

                    const followParagraphs = String(m.content || '').split(/\n+/).map((s) => s.trim()).filter(Boolean)
                    const followNoAnswer = String(m.content || '').includes('知识库中未找到相关信息')
                    const followKey = `${activeTab}:${i}`
                    const latestImageMsg = [...imageMessages].reverse().find((mm) => mm.kind === 'image-chat' && mm.imageStatus === 'ready')
                    const openPreviewSource = () => {
                      const url = imageContext?.previewUrl
                      if (!url) return
                      setPreviewResource({ id: '', fileName: imageContext?.fileName || '图片', name: imageContext?.fileName || '图片', previewUrl: url })
                    }
                    return (
                      <div key={i} className="flex justify-start">
                        <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 shadow-sm">
                          <div className="flex items-center gap-1.5">
                            <XiaozhiSpark />
                            <span className="text-xs font-medium text-blue-600">小知回答</span>
                          </div>
                          <div className="mt-1.5 space-y-1.5">
                            {(followParagraphs.length ? followParagraphs : ['']).map((p, k) => (
                              <p key={k} className={`whitespace-pre-wrap text-sm leading-relaxed text-gray-700 ${
                                !expandedAnswers[followKey] && k > 5 ? 'hidden' : ''
                              }`}>{renderInlineMarkdown(p)}</p>
                            ))}
                            {followParagraphs.length > 6 && (
                              <button
                                onClick={() => setExpandedAnswers((prev) => ({ ...prev, [followKey]: !prev[followKey] }))}
                                className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                              >
                                {expandedAnswers[followKey] ? '收起' : `展开全文（${followParagraphs.length - 6} 段）`}
                              </button>
                            )}
                          </div>

                          {/* 来源：仅当前临时图片卡片（未找到时不挂来源） */}
                          {!!imageContext?.previewUrl && !followNoAnswer && (
                            <div className="mt-2.5 border-t border-gray-100 pt-2">
                              <div className="mb-1.5 text-[11px] text-gray-400">来源</div>
                              <button
                                type="button"
                                onClick={openPreviewSource}
                                className="flex w-full items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-2.5 py-2 text-left transition hover:border-blue-300"
                              >
                                <img src={imageContext.previewUrl} alt={imageContext.fileName || '图片'} className="h-8 w-8 shrink-0 rounded-md border border-white object-cover" />
                                <span className="min-w-0 flex-1 truncate text-xs font-medium text-gray-700">{imageContext.fileName || '图片'}</span>
                                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-600">临时图片</span>
                              </button>
                            </div>
                          )}

                          {/* 每条助手回答底部固定操作区 */}
                          <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-2">
                            <button
                              type="button"
                              onClick={() => inputRef.current?.focus()}
                              className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                            >
                              继续提问
                            </button>
                            {!latestImageMsg?.saved ? (
                              <button
                                type="button"
                                onClick={() => latestImageMsg && openImageSave(latestImageMsg, 'create')}
                                disabled={!latestImageMsg?.file}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
                              >
                                存入知识库
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleViewSavedImage(latestImageMsg)}
                                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100"
                                >
                                  已存入 · 查看
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateSavedImage(latestImageMsg)}
                                  className={`rounded-lg px-3 py-1.5 text-xs font-medium text-white transition ${
                                    hasNewSavedContent(latestImageMsg) ? 'bg-blue-600 hover:bg-blue-700' : 'bg-gray-300 hover:bg-gray-400'
                                  }`}
                                >
                                  更新已存入内容
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openImageSave(latestImageMsg, 'copy')}
                                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600"
                                >
                                  另存为新条目
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  }

                  // 存入成功引导（知识问答 Tab）：与图片识别 Tab 使用同一张引导卡片
                  if (m.kind === 'save-guide') {
                    return (
                      <SaveGuideCard
                        key={i}
                        label={String(m.content || '')}
                        onGoRename={() => {
                          if (!m.guideNodeId) return
                          onNavigate?.(`node:${m.guideNodeId}`)
                          // 派发给侧边栏：直接打开该目录的重命名输入框
                          window.dispatchEvent(new CustomEvent('kb-open-rename-node', { detail: { nodeId: m.guideNodeId } }))
                        }}
                        onGoCreate={() => {
                          onNavigate?.('admin')
                          notify?.('目录在左侧目录树右键新建，业务分类在管理中心「分类」新增')
                        }}
                        onContinue={() => inputRef.current?.focus()}
                      />
                    )
                  }

                  const prev = messages[i - 1]
                  const queryText = prev && prev.role === 'user' ? prev.content : ''
                  // RAG 拒答（正文即固定拒答句）时：不再渲染任何来源卡片，避免无关资料造成误导
                  const isRagNoAnswer = String(m.content || '').includes('知识库中未找到相关信息')
                  const results = isRagNoAnswer ? [] : (Array.isArray(m.results) ? m.results : [])
                  const resourceResults = results.filter((r) => r.type === 'resource')
                  const otherResults = results.filter((r) => r.type !== 'resource')
                  // 是否为纯目录列表（仅 dir 类型，无附件）：决定用紧凑行渲染 + 隐藏底部来源标签
                  const dirOnly = otherResults.length > 0 && otherResults.every((r) => r.type === 'dir') && resourceResults.length === 0
                  const isNoResult = m.content === EMPTY_RESULT_MSG
                  // 仅「纯附件罗列」的快捷问题/降级列表才走附件推荐卡；RAG 真实回答即使来源全是附件，也要保留正文
                  const isListOnlyText = /^为你找到/.test(String(m.content || '').trim())
                  // 后端「短关键词纯附件模式」返回「为你找到以下相关资料：」，走普通回答卡（文案 + 附件卡片），
                  // 不复用「为你找到以下附件 共 N 个」那张推荐卡，避免返回文案被替换
                  const isKeywordSources = /^为你找到以下相关资料/.test(String(m.content || '').trim())
                  const isAttachmentOnly = results.length > 0 && resourceResults.length === results.length && isListOnlyText && !isKeywordSources

                  // 1) 无结果兜底卡：浅蓝卡片 + 小知图标 + 两个可点击建议
                  if (isNoResult) {
                    return (
                      <div key={i} className="flex justify-start">
                        <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-blue-100 bg-gradient-to-br from-blue-50 to-sky-50 p-3.5 shadow-sm">
                          <div className="flex items-start gap-2.5">
                            <AIRobotAvatar size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-blue-600">小知</div>
                              <p className="mt-1 text-sm leading-relaxed text-gray-700">
                                暂时没找到和“<span className="font-medium text-blue-600">{queryText}</span>”相关的资料
                              </p>
                              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                <button
                                  onClick={() => {
                                    inputRef.current?.focus()
                                    inputRef.current?.select?.()
                                  }}
                                  className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-50"
                                >
                                  换个关键词
                                </button>
                                <button
                                  onClick={(e) => handleQuickQuestion('tree', '查看知识库目录', e)}
                                  disabled={isAnalyzing}
                                  className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  查看全部目录
                                </button>
                                {prev?.helpGuide && (
                                  <button
                                    onClick={() => onNavigate?.('help')}
                                    className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-50"
                                  >
                                    查看帮助中心
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  }

                  // 2) 附件推荐卡：标题「为你找到以下附件」 + 附件卡片列表
                  if (isAttachmentOnly) {
                    return (
                      <div key={i} className="flex justify-start">
                        <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white p-3.5 shadow-sm">
                          <div className="flex items-center gap-1.5">
                            <XiaozhiSpark />
                            <span className="text-xs font-medium text-blue-600">小知回答</span>
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-1.5">
                            <span className="text-sm font-medium text-gray-800">为你找到以下附件</span>
                            <span className="text-xs text-gray-400">共 {resourceResults.length} 个</span>
                          </div>
                          <div className="mt-2.5 space-y-2">
                            {resourceResults.map((r, j) => renderResourceCard(r, j))}
                          </div>
                        </div>
                      </div>
                    )
                  }

                  // 3) 普通回答卡：白色圆角气泡 + 顶部「小知回答」 + 正文分段 + 来源标签
                  // RAG 拒答：后端返回内容里只要含拒答句，前端只展示这一句，丢弃任何延伸解释
                  const paragraphs = isRagNoAnswer
                    ? ['知识库中未找到相关信息。']
                    : String(m.content || '').split(/\n+/).map((s) => s.trim()).filter(Boolean)
                  const sourceCounts = {}
                  results.forEach((r) => {
                    const label = SOURCE_LABELS[r.type]
                    if (label) sourceCounts[label] = (sourceCounts[label] || 0) + 1
                  })
                  const sourceTags = Object.entries(sourceCounts).map(([label, count]) => ({ label, count }))
                  return (
                    <div key={i} className="flex justify-start">
                      <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-3 shadow-sm">
                        <div className="flex items-center gap-1.5">
                          <XiaozhiSpark />
                          <span className="text-xs font-medium text-blue-600">小知回答</span>
                          {m.ragAnswer && (
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">基于知识库</span>
                          )}
                        </div>
                        {/* 图片概览消息：缩略图 + 文件名 + 临时图片标识，点击缩略图可预览 */}
                        {(m.imageThumbnail || m.fileName) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!m.imageUrl) { notify?.('原图已过期，仅保留概览与文字内容'); return }
                              setPreviewResource({ id: '', fileName: m.fileName || '图片', name: m.fileName || '图片', previewUrl: m.imageUrl })
                            }}
                            title={m.imageUrl ? '点击预览图片' : (m.fileName || '图片')}
                            className="mt-1.5 flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-1.5 pr-2.5 text-left transition hover:border-blue-300"
                          >
                            {m.imageThumbnail ? (
                              <img src={m.imageThumbnail} alt={m.fileName || '图片'} className="h-10 w-10 shrink-0 rounded-lg border border-white object-cover" />
                            ) : (
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-sky-600">
                                <FileIcon className="h-4 w-4" />
                              </span>
                            )}
                            <span className="min-w-0">
                              <span className="block max-w-[180px] truncate text-xs font-medium text-gray-600">{m.fileName || '图片'}</span>
                              <span className="mt-0.5 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-600">临时图片</span>
                            </span>
                          </button>
                        )}
                        <div className="mt-1.5 space-y-1.5">
                          {(paragraphs.length ? paragraphs : ['']).map((p, k) => (
                            <p key={k} className={`whitespace-pre-wrap text-sm leading-relaxed text-gray-700 ${
                              !expandedAnswers[`${activeTab}:${i}`] && k > 5 ? 'hidden' : ''
                            }`}>{renderInlineMarkdown(p)}</p>
                          ))}
                          {paragraphs.length > 6 && (
                            <button
                              onClick={() => setExpandedAnswers((prev) => ({ ...prev, [`${activeTab}:${i}`]: !prev[`${activeTab}:${i}`] }))}
                              className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                            >
                              {expandedAnswers[`${activeTab}:${i}`] ? '收起' : `展开全文（${paragraphs.length - 6} 段）`}
                            </button>
                          )}
                          {isRagNoAnswer && prev?.helpGuide && activeTab === 'qa' && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <span className="text-xs text-gray-400">操作指引可到帮助中心查看</span>
                              <button
                                type="button"
                                onClick={() => onNavigate?.('help')}
                                className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-600 shadow-sm transition hover:bg-blue-50"
                              >
                                查看帮助中心
                              </button>
                            </div>
                          )}
                        </div>
                        {(() => {
                          if (!dirOnly) {
                            return (
                              <div className="mt-2.5 space-y-2">
                                {otherResults.map((r, j) => renderLinkCard(r, j))}
                                {resourceResults.map((r, j) => renderResourceCard(r, j))}
                              </div>
                            )
                          }
                          const COLLAPSED_LIMIT = 8
                          const isExpanded = !!expandedDirLists[`${activeTab}:${i}`]
                          const visible = isExpanded ? otherResults : otherResults.slice(0, COLLAPSED_LIMIT)
                          const hiddenCount = otherResults.length - visible.length
                          return (
                            <div className="mt-2.5 space-y-1.5">
                              {visible.map((r, j) => renderDirRow(r, j))}
                              {hiddenCount > 0 && (
                                <button
                                  onClick={() => setExpandedDirLists((prev) => ({ ...prev, [`${activeTab}:${i}`]: !prev[`${activeTab}:${i}`] }))}
                                  className="flex w-full items-center justify-center gap-1 rounded-lg bg-blue-50/50 px-3 py-2 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                                >
                                  {isExpanded ? '收起' : `查看全部 ${otherResults.length} 个目录 →`}
                                </button>
                              )}
                            </div>
                          )
                        })()}
                        {/* 纯目录列表（已用紧凑行渲染）不再显示底部「来源：目录 ×N」标签，避免冗余 */}
                        {!dirOnly && sourceTags.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-2">
                            <span className="text-[11px] text-gray-400">来源</span>
                            {sourceTags.map((t) => (
                              <span key={t.label} className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">
                                {t.label}{t.count > 1 ? ` ×${t.count}` : ''}
                              </span>
                            ))}
                          </div>
                        )}
                        {/* 扩展回答：与知识库依据、来源卡片严格分开；默认不生成，需用户点击 */}
                        {m.ragAnswer && (
                          m.expansion ? (
                            <div className="mt-3.5 rounded-xl border border-dashed border-amber-200/60 bg-amber-50/30 p-4">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-semibold text-amber-700/90">扩展建议</span>
                                <span className="shrink-0 text-[10px] font-normal text-amber-600/60">
                                  {m.expansionLabel || '非知识库内容，仅供参考'}
                                </span>
                              </div>
                              <div className="mt-2 space-y-2">
                                {String(m.expansion).split(/\n+/).map((s) => s.trim()).filter(Boolean).map((p, k) => (
                                  <p key={k} className="whitespace-pre-wrap text-xs leading-[1.6] text-gray-600">{renderInlineMarkdown(p)}</p>
                                ))}
                              </div>
                              {/* 扩展建议可单独沉淀：入库后带「非知识库内容」前缀，不与知识库依据混写 */}
                              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/50 pt-2">
                                <span className="text-[10px] text-amber-600/70">存入后仍标记为非知识库内容，不会当成知识库事实引用</span>
                                <div className="flex shrink-0 items-center gap-2">
                                  {m.saved ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleViewSavedImage(m)}
                                        className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-700 transition hover:bg-amber-50"
                                      >
                                        查看已存入
                                      </button>
                                      {!m.saved.appended && (
                                        <button
                                          type="button"
                                          onClick={() => handleUpdateSavedImage(m, activeTab)}
                                          className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-700 transition hover:bg-amber-50"
                                        >
                                          更新
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openImageSave(m, 'create', activeTab)}
                                      className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-amber-600"
                                    >
                                      存入知识库
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-gray-100 pt-2">
                              <span className="text-[11px] text-gray-400">需要更多思路？可补充一段通用经验</span>
                              <button
                                type="button"
                                onClick={() => handleExpandAnswer(i, m)}
                                disabled={!!expandingAnswers[`${activeTab}:${i}`]}
                                title="生成非知识库内容的通用建议，仅供参考"
                                className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-700 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {expandingAnswers[`${activeTab}:${i}`] ? '正在生成扩展建议…' : '扩展回答'}
                              </button>
                            </div>
                          )
                        )}
                        {/* 知识问答：基于附件的回答底部提供「存入知识库」（附件原文件 + 问答摘要 + 最新回答） */}
                        {activeTab === 'qa' && (() => {
                          const docMsg = messages.slice(0, i).reverse().find((mm) => mm.kind === 'doc-chat' && mm.docStatus === 'ready')
                          if (!docMsg) return null
                          return (
                            <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-2">
                              <button
                                type="button"
                                onClick={() => inputRef.current?.focus()}
                                className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                              >
                                继续提问
                              </button>
                              {!docMsg.saved ? (
                                <button
                                  type="button"
                                  onClick={() => openImageSave(docMsg, 'create', 'qa')}
                                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700"
                                  title={docMsg.file ? '保存附件与问答内容到知识库' : '原附件已过期，请重新上传'}
                                >
                                  存入知识库
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleViewSavedImage(docMsg)}
                                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100"
                                  >
                                    已存入 · 查看
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateSavedImage(docMsg, 'qa')}
                                    className={`rounded-lg px-3 py-1.5 text-xs font-medium text-white transition ${
                                      hasNewSavedContent(docMsg, 'qa') ? 'bg-blue-600 hover:bg-blue-700' : 'bg-gray-300 hover:bg-gray-400'
                                    }`}
                                  >
                                    更新已存入内容
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openImageSave(docMsg, 'copy', 'qa')}
                                    className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:border-blue-300 hover:text-blue-600"
                                  >
                                    另存为新条目
                                  </button>
                                </>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  )
                })}
                {isAnalyzing && !(activeTab === 'image' && imageProcessing) && (
                  <AiTypingPlaceholder text={activeTab === 'image' ? '小知正在思考…' : '小知正在检索知识库…'} />
                )}
              </div>
            )}
            {/* 替换成功后的撤销入口：只在替换发生的 Tab 展示，10 分钟内可撤销（刷新后也可恢复） */}
            {!showHistory && undoReplace && undoReplace.tab === activeTab && (
              <div className="mt-3">
                <SaveUndoCard
                  name={undoReplace.name}
                  expired={Date.now() - undoReplace.ts > UNDO_REPLACE_TTL_MS}
                  busy={undoBusy}
                  onUndo={handleUndoReplace}
                  onDismiss={dismissUndoReplace}
                />
              </div>
            )}
          </div>

          {/* 底部区：Tab 胶囊（左对齐）+ 输入行；历史视图下隐藏 */}
          {!showHistory && (
            <div className="border-t border-gray-100 bg-white px-3 pb-3 pt-2">
              <div className="px-1 pb-2">
                <AIChatTabs activeTab={activeTab} onChange={switchTab} />
              </div>
              {/* 知识问答 Tab：待发送的文档附件 */}
              {activeTab === 'qa' && !!qaAttachment && (
                <div className="mb-2 flex items-center gap-2 px-1">
                  <span
                    className={`flex min-w-0 items-center gap-1.5 rounded-xl border px-2 py-1 text-xs ${
                      qaAttachment.status === 'ready'
                        ? 'border-blue-100 bg-blue-50/70 text-gray-600'
                        : 'border-amber-200 bg-amber-50 text-amber-700'
                    }`}
                    title={qaAttachment.status === 'ready' ? '已解析正文，回答将基于该附件' : (EXTRACT_FAIL_TEXT[qaAttachment.errorReason] || '未解析正文')}
                  >
                    <FileIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[160px] truncate">{qaAttachment.fileName}</span>
                    <span className="shrink-0">
                      {qaAttachment.status === 'parsing'
                        ? '解析中…'
                        : qaAttachment.status === 'ready'
                          ? `已解析 ${String(qaAttachment.text || '').length} 字`
                          : (canExtractText(qaAttachment.fileName) ? '未解析正文·重试' : '未解析正文')}
                    </span>
                  </span>
                  {qaAttachment.status === 'empty' && canExtractText(qaAttachment.fileName) && (
                    <button
                      type="button"
                      onClick={() => qaAttachInputRef.current?.click()}
                      className="shrink-0 rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
                    >
                      重新选择
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQaAttachment(null)}
                    className="shrink-0 rounded-lg px-1.5 py-1 text-xs text-gray-400 transition hover:text-gray-600"
                    title="移除附件"
                  >
                    ×
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept={IMAGE_ONLY_ACCEPT}
                  onChange={handleImageSelect}
                  className="hidden"
                />
                <input
                  ref={qaAttachInputRef}
                  type="file"
                  accept={QA_ATTACH_ACCEPT}
                  onChange={handleQaAttachSelect}
                  className="hidden"
                />
                {/* 知识问答 Tab：附件入口（左侧回形针，支持文档与图片） */}
                {activeTab === 'qa' && (
                  <button
                    type="button"
                    onClick={() => qaAttachInputRef.current?.click()}
                    disabled={isAnalyzing || qaAttachment?.status === 'parsing'}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition hover:border-blue-300 hover:text-blue-600 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-300"
                    title="上传附件（PDF/Word/Excel/PPT/TXT/MD/CSV 或 JPG/PNG/WebP 图片，最大 20MB）"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                  </button>
                )}
                {/* 上传入口：图片 Tab 且已有图片后显示，用于继续换一张 */}
                {activeTab === 'image' && !!imageContext?.description && (
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={isAnalyzing}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition hover:border-blue-300 hover:text-blue-600 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-300"
                    title="继续上传图片"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                  </button>
                )}
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={isAnalyzing || aiSending || (activeTab === 'image' && !imageContext?.description)}
                  placeholder={
                    activeTab === 'image'
                      ? (isAnalyzing
                        ? '小知正在处理…'
                        : imageContext?.description
                          ? '针对这张图片继续提问…'
                          : '请先上传图片')
                      : (isAnalyzing
                        ? '小知正在检索...'
                        : qaAttachment?.status === 'ready' ? '基于附件提问，输入你想要问的问题' : '输入你想要问的问题')
                  }
                  className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm outline-none transition placeholder:text-gray-300 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:bg-gray-50"
                />
                <button
                  type="button"
                  onClick={sendMessage}
                  disabled={!input.trim() || isAnalyzing || aiSending || imageProcessing || (activeTab === 'qa' && qaAttachment?.status === 'parsing')}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef4ff] text-blue-600 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-300"
                  title="发送"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 2L11 13" />
                    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
                  </svg>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 趴框机器人：面板展开时趴在顶部边缘，悬停播放，空闲停在首帧（置于面板之后，由面板白色顶栏自然遮挡其下半身） */}
      {open && (
        <div
          className="pointer-events-auto fixed z-[105]"
          style={{ right: '209px', bottom: '636px', width: '110px' }}
          onMouseEnter={handlePerchEnter}
        >
          {perchFailed ? (
            <img
              src="/assets/images/ai-perch.png"
              alt="小知"
              className="h-auto w-full object-contain"
              style={{ background: 'transparent' }}
            />
          ) : (
            <video
              key={perchSrc}
              ref={perchVideoRef}
              src={perchSrc}
              preload="auto"
              muted
              playsInline
              disablePictureInPicture
              onError={() => {
                if (perchSrc === PERCH_VIDEO.idle) setPerchFailed(true)
                else setBrokenSources((prev) => (prev.includes(perchSrc) ? prev : [...prev, perchSrc]))
              }}
              onCanPlay={() => {
                // 源真正加载成功后，清除针对该源的历史「失败」标记，让误判自愈
                setBrokenSources((prev) => (prev.includes(perchSrc) ? prev.filter((s) => s !== perchSrc) : prev))
                // answered 素材就绪时，把实测时长写进 ref（单位 ms），并据此重排兜底定时器：
                // 兜底原本在 setRobotState('answered') 当刻就已排好（此时只能拿到默认 4000ms），
                // 对 5.066s 的素材来说 5000ms 会提前卸载仍在播放的视频元素 → ERR_ABORTED。
                if (perchSrc === PERCH_VIDEO.answered) {
                  const v = perchVideoRef.current
                  if (v && Number.isFinite(v.duration) && v.duration > 0) {
                    answeredDurationRef.current = Math.ceil(v.duration * 1000)
                  }
                  if (robotState === 'answered') {
                    scheduleAnsweredIdleFallback(answeredDurationRef.current + 1000)
                  }
                }
              }}
              onEnded={() => {
                // 播放到结尾后自然停在尾帧（即趴框姿态），不再 seek 回首帧，
                // 避免透明 webm 重解码导致的停顿/闪烁感。
                idleOnceRef.current = false
                // answered 动画完整播完 → 不立即切 idle，改为：
                //   hold 500ms（停在完成姿态）→ fade-out 200ms（opacity → 0）
                //   → setRobotState('idle') 触发 video 重建（新元素挂载时 opacity 直接为 0）
                //   → 清掉 fade-in 状态，让新元素从 0 过渡到 1（200ms 淡入）
                if (robotState === 'answered') {
                  clearAnsweredExitTimer()
                  // 播放正常结束，后续交由过渡定时器驱动，清掉兜底避免重复切状态
                  clearAnsweredIdleFallback()
                  setAnsweredExitPhase('hold')
                  answeredExitTimerRef.current = setTimeout(() => {
                    setAnsweredExitPhase('fade-out')
                    answeredExitTimerRef.current = setTimeout(() => {
                      // 切回 idle，video 元素因 key 变化重建
                      setRobotState('idle')
                      setAnsweredExitPhase('fade-in')
                      // 清掉 fade-in 状态 → opacity 从 0 → 1 的 200ms transition
                      answeredExitTimerRef.current = setTimeout(() => {
                        setAnsweredExitPhase(null)
                        answeredExitTimerRef.current = null
                      }, 200)
                    }, 200)
                  }, 500)
                }
              }}
              className="h-auto w-full object-contain"
              style={{
                background: 'transparent',
                // answered 播完后的「停留 0.5s → 淡出 200ms → 切 idle → 淡入 200ms」过渡
                // fade-out：旧 answered 视频透明度 → 0
                // fade-in：新 idle 视频刚挂载时从 0 → 1（用 transition 实现淡入）
                opacity: answeredExitPhase === 'fade-out' || answeredExitPhase === 'fade-in' ? 0 : 1,
                transition: 'opacity 200ms ease-in-out',
              }}
            />
          )}
        </div>
      )}

      {/* 保存轻提示：弹窗已收起，保存过程只保留这一条底部悬浮胶囊，不遮挡任何操作 */}
      {imageSaving && createPortal(
        <div
          data-save-saving-hint
          className="pointer-events-none fixed bottom-6 left-1/2 z-[140] flex -translate-x-1/2 items-center gap-2 rounded-full border border-blue-100 bg-white/95 px-4 py-2 text-[13px] text-gray-600 shadow-[0_8px_24px_rgba(37,99,235,0.16)] backdrop-blur"
        >
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-blue-100 border-t-blue-600" />
          正在保存到知识库…
        </div>,
        document.body
      )}

      {/* 图片确认入库：识别完成后才选择工作空间、目录与分类 */}
      <ImageSaveModal
        open={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        form={imageSaveForm}
        onFormChange={(patch) => {
          setImageSaveForm((prev) => ({ ...prev, ...patch }))
          setImageSaveError('')
          setImageSaveCancelled(false)
        }}
        options={{
          workspaces,
          workspaceCount: workspaces.length,
          nodes: imageSaveOptions.nodes,
          categories: imageSaveOptions.categories,
          topics: imageSaveOptions.topics || [],
        }}
        optionsLoading={imageSaveOptionsLoading}
        setupBusy={saveSetupBusy}
        onQuickSetupAndSave={handleQuickSetupAndSave}
        onCreateNode={handleCreateSaveNode}
        onCreateCategory={handleCreateSaveCategory}
        onCreateTopic={handleCreateSaveTopic}
        error={imageSaveError}
        errorCancelled={imageSaveCancelled}
        saving={imageSaving}
        onConfirm={handleImageSave}
        segments={saveSegments}
        onSegmentToggle={(key, checked) => {
          if (key === 'image') return
          setImageSaveForm((prev) => ({
            ...prev,
            segments: { ...(prev.segments || saveSegments), [key]: checked },
          }))
        }}
        onSegmentQuick={(mode) => {
          const canExpand = !!saveLatestQa?.expansion
          let next
          if (saveSourceType === 'expansion') {
            // 无附件场景：提问 / 知识库回答 / 扩展建议三项，默认勾选提问与扩展建议
            next = mode === 'clear'
              ? { latest: false, kbAnswer: false, expansion: false }
              : { latest: true, kbAnswer: mode === 'all' && saveKbAnswerAvailable, expansion: true }
          } else if (saveSourceType === 'qa') {
            // 知识问答附件：附件必存，问答摘要 / 最新回答按快捷项切换；扩展建议只在「全选」时带上
            next = mode === 'clear'
              ? { image: true, summary: false, full: false, latest: false, expansion: false }
              : { image: true, summary: true, full: mode === 'all', latest: true, expansion: mode === 'all' && canExpand }
          } else if (mode === 'all') next = { image: true, overview: true, analysis: true, latest: true, full: true, expansion: canExpand }
          else if (mode === 'key') next = { image: true, overview: true, analysis: true, latest: true, full: false, expansion: false }
          else next = { image: true, overview: false, analysis: false, latest: false, full: false, expansion: false }
          setImageSaveForm((prev) => ({ ...prev, segments: next }))
        }}
        hasLatestQa={!!saveLatestQa}
        hasExpansion={!!saveLatestQa?.expansion}
        hasKbAnswer={saveKbAnswerAvailable}
        sourceType={saveSourceType}
        mode={imageSaveMode}
        sessionBinding={sessionBinding}
        appendChoice={appendChoice}
        onAppendChoiceChange={handleAppendChoiceChange}
        workspaceLabel={
          workspaces.find((w) => w.id === imageSaveForm.workspaceId)?.name
          || currentWorkspace?.name
          || ''
        }
        canConfirm={
          !imageSaving
          && !imageSaveOptionsLoading
          && !!imageSaveForm.workspaceId
          && !!imageSaveForm.name.trim()
          && saveHasTextSegment
        }
      />

      {/* 存入前查重：已有相似内容时先确认替换 / 另存 / 取消，避免堆重复条目与重复文章 */}
      <DuplicateSaveDialog
        open={!!dupTarget}
        existingName={dupTarget?.name || ''}
        diff={dupDiff}
        busy={imageSaving}
        onReplace={handleDupReplace}
        onSaveNew={handleDupSaveNew}
        onCancel={handleDupCancel}
      />

      {/* 对话内附件「预览」弹窗 */}
      {previewResource && (
        <FilePreviewModal resource={previewResource} onClose={() => setPreviewResource(null)} />
      )}
    </>
  )
}

export default function App() {
  const routerNavigate = useNavigate()
  const location = useLocation()
  // 最新地址栏路径：navigate 可能在异步确认/后退拦截后被调用，闭包里的 location 会过期
  const pathnameRef = useRef(location.pathname)
  pathnameRef.current = location.pathname
  const confirm = useConfirm()
  const [view, setView] = useState('overview')
  // 帮助中心 / 管理中心：全局侧栏默认收起（宽度归零），点击顶栏按钮才展开；切换视图自动收起
  const collapseSideNav = view === 'help' || String(view || '').startsWith('help:') || view === 'admin' || String(view || '').startsWith('admin-')
  const [sideNavOpen, setSideNavOpen] = useState(false)
  useEffect(() => {
    setSideNavOpen(false)
  }, [view])
  const [templateCenterBusy, setTemplateCenterBusy] = useState(false)
  const [search, setSearch] = useState('')
  // 多端知识库平台（B端 / C端 / 小程序端），默认 B端；优先读取 localStorage 持久化的上次选择
  const PLATFORM_STORAGE_KEY = 'current_workspace'
  const readSavedPlatform = () => {
    try {
      return localStorage.getItem(PLATFORM_STORAGE_KEY) || 'B端'
    } catch {
      return 'B端'
    }
  }
  const [currentPlatform, _setCurrentPlatform] = useState(readSavedPlatform)

  // 启动时清理 localStorage 中残留的旧值「B端」：
  // 真实工作空间记录的 platform 为工作空间名称（如「B端知识库」），不再是硬编码端代码「B端」。
  // 旧代码可能把「B端」写进 current_workspace，导致与 kb_workspaces.platform 对不上，
  // 进而 currentWorkspace 为 null、目录树/角标/管理中心数量全部为空。
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PLATFORM_STORAGE_KEY)
      if (saved && saved === 'B端') {
        localStorage.removeItem(PLATFORM_STORAGE_KEY)
        console.warn('[启动清理] localStorage.current_workspace 残留旧代码「B端」，已清除，将按偏好/首个工作空间回填')
      }
    } catch {
      // localStorage 不可用时静默降级
    }
  }, [])

  // 切换端时：进入加载中状态（带全屏遮罩）+ 请求锁（防止连续切换时旧请求回写）
  const [switchLoading, setSwitchLoading] = useState(false)
  const switchLockRef = useRef(0)
  // AI 助手会话重置信号：工作空间被删除时递增 epoch，通知 AIChatWidget 丢弃该空间的会话
  const [aiReset, setAiReset] = useState({ id: '', epoch: 0 })
  // 删除工作空间时的全屏锁：await 删除期间阻止切换工作空间/刷新等并发操作
  const [deletingWorkspace, setDeletingWorkspace] = useState(false)
  // 初始化数据加载（登录/切账号/会话恢复）：全局「加载中」状态，覆盖登录页与主界面
  // 只要在发起初始化数据请求即为 true，数据彻底返回前绝不渲染引导页或卡片
  const [isInitialLoading, setIsInitialLoading] = useState(false)
  // 标记「首次 currentPlatform 变化 effect」，mount 时不弹遮罩
  const firstPlatformRunRef = useRef(true)
  // 登录时按偏好恢复工作空间：标记由 loadLoginData 统一加载，避免 [currentPlatform] effect 再重复加载一次
  const prefResolvingRef = useRef(false)

  // 切换工作空间：同时更新全局状态 + localStorage + 服务端偏好（active_workspace_id）
  const setCurrentPlatform = (platform, workspaceId) => {
    if (!platform) return
    // 记录当前工作空间 id，供新增内容时写入 workspace_id
    const wsId = workspaceId || workspaces.find((w) => w.platform === platform)?.id
    if (wsId) setCurrentWorkspaceId(wsId)
    if (platform === currentPlatform) return
    _setCurrentPlatform(platform)
    try {
      localStorage.setItem(PLATFORM_STORAGE_KEY, platform)
    } catch {
      // localStorage 不可用（如隐私模式）时静默降级，不影响切换本身
    }
    // 记录「上次启用的工作空间」，退出后再次登录自动恢复
    if (wsId) saveActiveWorkspace(wsId)
  }
  const [uploadedForms, setUploadedForms] = useState([])
  const [uploadedFormsLoading, setUploadedFormsLoading] = useState(false)
  const [overviewStats, setOverviewStats] = useState(null) // 首页总览聚合统计（一次性拉取）
  const [dynamicCategories, setDynamicCategories] = useState([]) // kb_categories 动态分类列表
  const [formsCategory, setFormsCategory] = useState(null) // 从首页分类卡片带参跳转到手边表单时，预选中的分类
  const [appToast, setAppToast] = useState('')
  const [user, setUser] = useState(null) // 当前登录用户（Supabase Auth session.user）
  const [authReady, setAuthReady] = useState(false) // 是否已完成会话恢复/初始检查
  const [workspaces, setWorkspaces] = useState([]) // kb_workspaces 表动态工作空间列表
  // 工作空间是否已完成过一次真实拉取：用于区分「还在加载中（[] 只是初始值）」与「确实没有工作空间」，
  // 避免冷启动/深链时把尚未加载完的空列表误判为无工作空间而弹回总览
  const [workspacesLoaded, setWorkspacesLoaded] = useState(false)
  const [sidebarRefreshSignal, setSidebarRefreshSignal] = useState(0) // 文章/附件变化时 +1，触发 Sidebar 重新拉角标
  // 专题 / 文章页内容刷新信号：撤销替换等后台写入后 +1，让当前页面重新拉取正文与计数
  const [contentRefreshSignal, setContentRefreshSignal] = useState(0)
  const mainRef = useRef(null)
  // 文章编辑页离开守卫：ArticleView 编辑时写入 { isEditing, isDirty, isSaving }，卸载/退出编辑后清空
  const leaveGuardRef = useRef(null)
  // 用户已确认「放弃修改并退出」后放行一次跳转，避免守卫重复弹窗
  const bypassLeaveGuardRef = useRef(false)
  // 主动退出登录标记：登出过程中不把当前页面暂存为「登录后回跳目标」，
  // 保证用户退出后再次登录统一进入总览（有数据→总览，无数据→总览的创建空间引导）
  const loggingOutRef = useRef(false)
  // 统一离开确认弹窗：true = 放弃修改继续离开
  const confirmLeave = () =>
    confirm({
      title: '有未保存的修改',
      desc: '离开后，当前修改将不会保存。',
      confirmText: '放弃修改并退出',
      cancelText: '继续编辑',
      variant: 'danger',
    })
  // 当前自定义节点的元信息（由 NodeDetailView 拉取后回传，供顶栏显示真实名称）
  const [currentNodeMeta, setCurrentNodeMeta] = useState(null)

  // 当前激活的工作空间对象：从 workspaces 中匹配 currentPlatform（含 id，供 workspace_id 过滤使用）
  const currentWorkspace = workspaces.find((w) => w.platform === currentPlatform) || null

  // === URL ↔ view 双向同步 ===

  // 1) URL → view（浏览器前进/后退或直接输入 URL 时）
  //    有未保存修改时统一拦截：先还原地址栏，再弹统一确认，确认后才切换视图
  const urlToView = (path) => {
    if (path === '/' || path === '/overview') return 'overview'
    if (path === '/admin') return 'admin'
    if (path === '/admin/users') return 'admin-users'
    if (path === '/admin/templates') return 'admin-templates'
    if (path === '/admin/workspaces') return 'admin-workspaces'
    if (path === '/admin/categories') return 'admin-categories'
    if (path === '/admin/menu-permissions') return 'admin-menu-permissions'
    if (path === '/admin/system') return 'admin-system'
    if (path === '/profile') return 'profile'
    if (path === '/forms') return 'forms'
    if (path === '/p0') return 'p0'
    if (path === '/pending') return 'pending'
    if (path === '/recent') return 'recent'
    if (path === '/help') return 'help'
    if (path === '/template-center') return 'kb-templates'
    if (path.startsWith('/stage/')) return `stage:${path.split('/')[2]}`
    if (path.startsWith('/topic/')) {
      const parts = path.split('/').filter(Boolean) // ['topic', '00', '01']
      return parts.length >= 3 ? `topic:${parts[1]}:${parts[2]}` : null
    }
    if (path.startsWith('/article/')) {
      const parts = path.split('/').filter(Boolean) // ['article', '00', '01', '1']
      return parts.length >= 4 ? `article:${parts[1]}:${parts[2]}:${parts[3]}` : null
    }
    if (path.startsWith('/node/')) return `node:${path.split('/')[2]}`
    return null
  }

  useEffect(() => {
    const target = urlToView(location.pathname)
    if (!target) return
    const guard = leaveGuardRef.current
    if (guard && guard.isEditing && target !== view) {
      if (guard.isSaving) {
        setAppToast('正在保存，请稍候')
        routerNavigate(viewToUrl(view))
        return
      }
      if (guard.isDirty) {
        // 先把地址栏还原到当前文章，保证视图与 URL 一致
        routerNavigate(viewToUrl(view))
        ;(async () => {
          const ok = await confirmLeave()
          if (ok) {
            bypassLeaveGuardRef.current = true
            navigate(target)
          }
        })()
        return
      }
    }
    setView(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  // 2) view → URL（view 状态变化时同步到地址栏）
  const viewToUrl = (v) => {
    if (v === 'overview') return '/'
    if (v === 'admin') return '/admin'
    if (v === 'admin-users') return '/admin/users'
    if (v === 'admin-templates') return '/admin/templates'
    if (v === 'admin-workspaces') return '/admin/workspaces'
    if (v === 'admin-categories') return '/admin/categories'
    if (v === 'admin-menu-permissions') return '/admin/menu-permissions'
    if (v === 'admin-system') return '/admin/system'
    if (v === 'profile') return '/profile'
    if (v === 'forms') return '/forms'
    if (v === 'p0') return '/p0'
    if (v === 'pending') return '/pending'
    if (v === 'recent') return '/recent'
    if (v === 'help') return '/help'
    if (v === 'kb-templates') return '/template-center'
    if (v.startsWith('help:')) return `/help?module=${v.split(':')[1]}`
    if (v.startsWith('stage:')) return `/stage/${v.split(':')[1]}`
    if (v.startsWith('topic:')) {
      const [, stageNo, topicNo] = v.split(':')
      return `/topic/${stageNo}/${topicNo}`
    }
    if (v.startsWith('article:')) {
      const parts = v.split(':')
      // article:00:01:1 或 article:00:01:custom:xxx
      if (parts[3] === 'custom') return `/article/${parts[1]}/${parts[2]}/custom:${parts[4] || ''}`
      return `/article/${parts[1]}/${parts[2]}/${parts[3]}`
    }
    if (v.startsWith('node:')) return `/node/${v.split(':').slice(1).join(':')}`
    return '/'
  }

  // 全局 toast 自动消失
  useEffect(() => {
    if (!appToast) return
    const t = setTimeout(() => setAppToast(''), 2600)
    return () => clearTimeout(t)
  }, [appToast])

  // === Supabase Auth：会话恢复 + 状态监听 + 路由守卫 ===

  const isLoginPath = location.pathname === '/login'

  // 恢复会话 + 监听登录状态变化（避免直接依赖数据函数导致死循环）
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthReady(true)
      return
    }
    let mounted = true
    // 1) 立即恢复本地会话（刷新后不闪登录页）
    getCurrentSession().then((session) => {
      if (mounted) {
        setUser(session?.user ?? null)
        setAuthReady(true)
      }
    })
    // 2) 监听后续状态变化（登录/登出/令牌刷新）
    // 注意：此处不再无条件 setIsInitialLoading(true)——令牌刷新(TOKEN_REFRESHED)、
    // 用户更新等事件都会携带 session 触发本回调，若每次置 true 又无对应复位点，
    // 已完成的初始化会被重新拉回「加载中」，导致全屏遮罩死锁。加载态统一由
    // startLogin / loadLoginData 置位，并由其 finally 或下方兜底定时器复位。
    const { data } = onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setAuthReady(true)
    })
    return () => {
      mounted = false
      data?.subscription?.unsubscribe?.()
    }
  }, [])

  // 静默清理 Storage：登录/会话恢复后，后台尝试清一次回收站彻底删除产生的物理文件（限流 1 小时）
  useEffect(() => {
    if (!user) return
    runQueuedStorageCleanup()
  }, [user])

  // 路由守卫：未登录 → /login（暂存深链，登录后回跳）；已登录 → 消费回跳目标或回总览
  useEffect(() => {
    if (!isSupabaseConfigured || !authReady) return
    if (!user) {
      if (isLoginPath) {
        loggingOutRef.current = false
        return
      }
      // 主动退出登录：不暂存回跳目标，直接去登录页，登录后统一落在总览
      if (loggingOutRef.current) {
        routerNavigate('/login', { replace: true })
        return
      }
      // 未登录访问深链：先记住目标路径，登录成功后原路返回（普通页面不覆盖、不清除，交给时效控制）
      if (isAppRoutePath(location.pathname)) {
        saveReturnTo(`${location.pathname}${location.search || ''}`)
      }
      routerNavigate('/login', { replace: true })
      return
    }
    loggingOutRef.current = false
    // 已登录：只要还存在未消费的回跳目标就回到该页面（只回跳一次）。
    // 不依赖当前是否停在 /login——登录流程可能把地址重置成 /，此时同样要回跳。
    const target = consumeReturnTo()
    if (target) {
      routerNavigate(target, { replace: true })
      return
    }
    if (isLoginPath) routerNavigate('/', { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSupabaseConfigured, authReady, user, isLoginPath])

  // === 极简平台缓存（切回时秒出） ===
  const platformCacheRef = useRef(new Map()) // platform → { uploadedForms, overviewStats, dynamicCategories }
  const PLATFORM_CACHE_TTL = 5 * 60 * 1000
  const platformCacheTSRef = useRef(new Map())

  // === 统一的「切换端 / 登录 → 全量刷新」函数 ===
  // 1) 立刻清空旧数据（防止旧数据残留误导）
  // 2) 展示全屏加载遮罩（switchLoading；登录路径由 isInitialLoading 统一承担遮罩）
  // 3) 用请求锁（switchLockRef）拦截旧请求晚回包的覆盖
  // 4) 并行发起：uploadedForms / overviewStats / categories / 目录树 / 工作空间
  // 5) 平台缓存命中时直接秒出，跳过所有网络请求
  // 6) persistUserId 传入时写入 localStorage 快照（二次登录秒出）
  const reloadAllForPlatform = async (platform, { silent = false, persistUserId = null, keepData = false } = {}) => {
    if (!platform) return
    const token = ++switchLockRef.current

    // 0) 缓存命中：秒出
    const cached = platformCacheRef.current.get(platform)
    const cacheAge = Date.now() - (platformCacheTSRef.current.get(platform) || 0)
    if (cached && cacheAge < PLATFORM_CACHE_TTL) {
      if (token !== switchLockRef.current) return
      setCurrentWorkspaceId(workspaces.find((w) => w.platform === platform)?.id || null)
      setUploadedForms(cached.uploadedForms)
      setOverviewStats(cached.overviewStats)
      setDynamicCategories(cached.dynamicCategories)
      setSidebarRefreshSignal((n) => n + 1)
      return
    }

    // 1) 清空旧数据（二次登录有持久快照时 keepData=true，保留快照避免闪烁）
    if (!keepData) {
      setUploadedForms([])
      setOverviewStats(null)
      setDynamicCategories([])
    }

    // 2) 展示遮罩
    if (!silent) setSwitchLoading(true)

    // 3) 注入 platform
    setPlatform(platform)

    try {
      // 工作空间列表【独立拉取、独立兜底】：绝不能放进下面的 Promise.all 里——
      // 否则资源/统计/分类任一请求超时会把整个 Promise.all 拖进 catch，
      // 连带把已经成功返回的 wsRows 一起丢弃，导致 workspaces 保持空 → 欢迎页/暂无工作空间（间歇性数据消失）。
      // wsRowsCache 供下方 snapshot 使用（避免读闭包陈旧的 workspaces state）。
      let wsRowsCache = null
      const wsRows = await fetchWorkspaces().catch(() => null)
      if (token !== switchLockRef.current) return
      if (wsRows) {
        wsRowsCache = wsRows
        setWorkspaces(wsRows) // null=请求失败，保留旧值不覆盖；[]=真删空，同步清空
        setWorkspacesLoaded(true) // 已完成一次真实拉取（含「确实为空」）
      } else {
        wsRowsCache = workspaces // 失败时用当前 state 兜底写缓存
      }

      // 工作空间列表确认已空（非请求失败）：清空本端内容并跳过资源/统计/分类/目录树查询，
      // 不再发起 kb_stage_resources / kb_topics / kb_articles 等请求，避免读到已删除空间的孤儿数据。
      if (wsRows && wsRows.length === 0) {
        setUploadedForms([])
        setOverviewStats(null)
        setDynamicCategories([])
        useTreeStore.getState().resetAll()
        platformCacheRef.current.delete(platform)
        platformCacheTSRef.current.delete(platform)
        return
      }

      // 当前端实际工作空间 id：从最新 wsRowsCache 按 platform 精确匹配。
      // 不能直接用闭包里的 currentWorkspace——异步切端时它仍是旧端对象，会导致取回旧端分类。
      const wsId = (wsRowsCache || []).find((w) => w.platform === platform)?.id
      setCurrentWorkspaceId(wsId || null)

      // ===== 调试日志：打印加载时的全局状态 =====
      console.log('[reloadAllForPlatform]', {
        platform,
        wsId,
        wsRowsCount: wsRowsCache?.length || 0,
        wsNames: wsRowsCache?.map((w) => w.name) || [],
      })

      // 并行发起（互不依赖）：资源 / 统计 / 分类 / 目录树，一次性拿全
      const [stageResourceRows, stats, catRows] = await withTimeout(
        Promise.all([
          fetchAllStageResources(wsId),
          fetchOverviewStats(),
          fetchCategories(wsId, platform),
          useTreeStore.getState().loadTree(platform, wsId).catch(() => []),
        ]),
        8000,
        '切换端数据加载',
      )
      // 请求锁：只接受最新一次切换的回包，旧的直接丢弃
      if (token !== switchLockRef.current) return

      const stageResourceEntries = (stageResourceRows || [])
        .filter((r) => (r.name || r.file_name) && r.file_type !== 'note')
        .map((r) => ({
          id: r.id,
          nodeId: r.stage_no,
          title: r.name || (r.file_name || '').replace(/\.[^.]+$/, ''),
          category: r.category || '其他分类',
          updated: formatDate(r.created_at),
          type: '上传',
          fileType: r.file_type,
          fileName: r.file_name,
          fileUrl: r.file_url || '',
          objectPath: r.storage_path || '',
          view: 'forms',
          downloadable: !!r.file_url,
          // 供「手边表单」等列表标注「未解析正文」
          hasContent: !!String(r.search_text || '').trim() || !!r.edited_content,
          hasEdited: !!(r.edited_at || r.edited_content),
          editedAt: r.edited_at || null,
          source: 'kb_stage_resources',
        }))
      setUploadedForms(stageResourceEntries)
      setOverviewStats(stats)
      setDynamicCategories(catRows || [])
      // 注意：workspaces 已在上面独立步骤里写入（不被本 Promise.all 超时拖死），此处不再重复 set

      // 写入内存平台缓存（下次切回秒出）
      const snapshot = {
        uploadedForms: stageResourceEntries,
        overviewStats: stats,
        dynamicCategories: catRows || [],
        workspaces: wsRowsCache || [],
      }
      platformCacheRef.current.set(platform, snapshot)
      platformCacheTSRef.current.set(platform, Date.now())

      // 写入 localStorage 持久快照（退出后再切回原账号秒出）
      if (persistUserId) {
        writeSnapshot(persistUserId, platform, {
          ...snapshot,
          treeNodes: useTreeStore.getState().treeNodes,
          badgesMap: useTreeStore.getState().badgesMap,
          ts: Date.now(),
        })
      }

      // 触发 Sidebar 重新拉角标（一次）
      setSidebarRefreshSignal((n) => n + 1)
    } catch (err) {
      if (token !== switchLockRef.current) return
      setAppToast(`切换端数据加载失败：${err.message}`)
    } finally {
      if (token === switchLockRef.current) setSwitchLoading(false)
    }
  }

  // === 兜底定时器：全屏遮罩绝不永久遮挡 ===
  // 无论初始化(isInitialLoading)还是切换(switchLoading)，一旦进入加载态超 8 秒仍未复位，
  // 强制关闭遮罩，让用户至少能看到页面。正常流程会在成功/失败后提前复位，清理该定时器。
  useEffect(() => {
    if (!isInitialLoading) return
    const t = setTimeout(() => setIsInitialLoading(false), 8000)
    return () => clearTimeout(t)
  }, [isInitialLoading])

  useEffect(() => {
    if (!switchLoading) return
    const t = setTimeout(() => setSwitchLoading(false), 8000)
    return () => clearTimeout(t)
  }, [switchLoading])

  // === 切后台 / 切回：强制复位 Loading，杜绝「后台休眠 → 请求挂起 → 加载死锁」 ===
  // 切走时不再主动 abortAllRequests()：主动中止会让控制台反复出现 net::ERR_ABORTED，
  // 改为仅递增 switchLockRef 让旧 token 失效（晚回包直接丢弃），读取请求由 8s 超时自然结束；
  // 切回时先兜底复位遮罩并静默刷新一次。
  useEffect(() => {
    if (!user) return
    const onVisibility = () => {
      if (document.hidden) {
        // 切走：旧 token 失效，晚回包直接丢弃
        switchLockRef.current++
        setSwitchLoading(false)
        setUploadedFormsLoading(false)
      } else {
        // 切回：先兜底复位所有遮罩（后台期间 8s 定时器可能被浏览器节流而延迟触发），
        // 再静默刷新当前端数据；5 分钟内有缓存时直接秒出，不发网络请求
        setSwitchLoading(false)
        setIsInitialLoading(false)
        setUploadedFormsLoading(false)
        reloadAllForPlatform(currentPlatform, { silent: true })
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPlatform, user])

  // 登录/注册点击「提交」时立即调用：立刻全屏遮罩 + 立刻失效在途旧请求 + 清空旧账号内存态
  const startLogin = () => {
    setIsInitialLoading(true)
    switchLockRef.current++ // 使所有在途/挂起的旧请求 token 失效，回包直接丢弃
    useTreeStore.getState().resetAll() // 清目录树 + 失效 tree 在途请求 + 清 tree 内存缓存
    platformCacheRef.current.clear()
    platformCacheTSRef.current.clear()
    setUploadedForms([])
    setOverviewStats(null)
    setDynamicCategories([])
    setWorkspaces([])
    setWorkspacesLoaded(false)
  }

  // 把持久缓存快照直接灌回状态（二次登录秒出；快照含 workspaces，避免误判为引导页）
  const applySnapshot = (snap) => {
    setUploadedForms(snap.uploadedForms || [])
    setOverviewStats(snap.overviewStats || null)
    setDynamicCategories(snap.dynamicCategories || [])
    setWorkspaces(snap.workspaces || [])
    if (snap.treeNodes) useTreeStore.getState().hydrate(snap.treeNodes, snap.badgesMap || {})
  }

  // 登录成功/会话恢复后：一次性并行加载全部初始化数据（含持久缓存秒出 + 后台静默更新）。
  // 进入即置 isInitialLoading=true，无论新号老号，数据彻底返回前保持「加载中」遮罩，绝不渲染引导页或卡片。
  const loadLoginData = async (userId) => {
    setIsInitialLoading(true)
    // 0) 先读用户偏好：确定本次要恢复的工作空间（拿到偏好前不渲染目录/总览，避免先闪默认端再跳回）
    let platform = currentPlatform
    try {
      const [pref, wsResult] = await withTimeout(
        Promise.all([
          fetchUserPreference().catch(() => null),
          fetchWorkspaces().then((rows) => ({ rows })).catch(() => ({ error: true })),
        ]),
        8000,
        '用户偏好加载',
      )
      const wsList = Array.isArray(wsResult?.rows) ? wsResult.rows : []
      const wsLoadFailed = !!wsResult?.error
      if (wsList.length) {
        setWorkspaces(wsList)
      } else if (!wsLoadFailed) {
        // 确认账号下已无工作空间（而非网络失败）：强制清空残留本地缓存，
        // 杜绝「上次激活端」与持久快照里已删除工作空间的幽灵状态在下次加载时复活。
        setWorkspaces([])
        try { localStorage.removeItem(PLATFORM_STORAGE_KEY) } catch {}
        try {
          Object.keys(localStorage)
            .filter((k) => k.startsWith(`${SNAPSHOT_PREFIX}${userId}`))
            .forEach((k) => localStorage.removeItem(k))
        } catch {}
      }
      // 拉取成功（含「确实为空」）才算工作空间就绪；请求失败保持 false，避免误弹回总览
      if (!wsLoadFailed) setWorkspacesLoaded(true)
      let target = null
      // 1) 优先按用户偏好 active_workspace_id（workspace_id）定位工作空间
      if (pref?.active_workspace_id && wsList.some((w) => w.id === pref.active_workspace_id)) {
        target = wsList.find((w) => w.id === pref.active_workspace_id)?.platform
      }
      // 2) 兼容旧 localStorage：若 saved 值能匹配某工作空间.platform，则直接采用
      if (!target) {
        const saved = (() => { try { return localStorage.getItem(PLATFORM_STORAGE_KEY) } catch { return null } })()
        if (saved && wsList.some((w) => w.platform === saved)) target = saved
      }
      // 3) 无记录 / 记录失效 → 默认第一个工作空间；连工作空间都没有则保持现状（走引导页）
      if (!target && wsList.length) target = wsList[0].platform
      if (target && target !== currentPlatform) {
        prefResolvingRef.current = true // 抑制 [currentPlatform] effect，避免重复加载
        _setCurrentPlatform(target)
        try { localStorage.setItem(PLATFORM_STORAGE_KEY, target) } catch {}
        platform = target
      }
    } catch {
      // 偏好/工作空间读取失败则回退到 currentPlatform，不影响登录
    }

    // 1) 持久缓存命中：先秒出数据（含 workspaces/tree），遮罩仍保持到后台刷新完成
    const snap = readSnapshot(userId, platform)
    if (snap) applySnapshot(snap)
    // 2) 后台拉最新（keepData 避免有快照时闪烁清空）
    try {
      await reloadAllForPlatform(platform, { silent: true, persistUserId: userId, keepData: !!snap })
    } finally {
      setIsInitialLoading(false)
    }
    // 3) 异步清理历史遗留的「幽灵目录节点 / 幽灵正文数据 / 孤儿附件」（不影响遮罩关闭与首屏渲染；内部查询失败时自动放弃）
    deleteOrphanTreeNodes()
    deleteOrphanContentRows()
    deleteOrphanStageResources()

    // 4) 控制台打印一次当前会话关键标识，便于与 SQLite 表对齐排查：
    //    user_id / workspace_id / platform，以及 kb_workspaces / kb_tree_nodes 是否能对上。
    // 注意：wsList 定义在上方 try 块内，此处用 workspaces state 兜底取值
    const wsListForLog = (() => { try { return workspaces || [] } catch { return [] } })()
    const activeWs = wsListForLog.find((w) => w.platform === platform) || null
    console.info('[知识库会话]', {
      user_id: userId,
      workspace_id: activeWs?.id || null,
      platform: platform || null,
      workspaces_count: wsListForLog.length,
      active_workspace_name: activeWs?.name || null,
      active_workspace_platform: activeWs?.platform || null,
      localStorage_current_workspace: (() => { try { return localStorage.getItem(PLATFORM_STORAGE_KEY) } catch { return null } })(),
    })
  }

  // 从 Supabase 拉取所有配套资源（唯一数据源：kb_stage_resources）
  // 用于切回 forms 视图时的静默刷新（不影响切换端时的遮罩）
  const refreshUploadedFormsSilent = async () => {
    setUploadedFormsLoading(true)
    try {
      const stageResourceRows = await fetchAllStageResources()
      const stageResourceEntries = (stageResourceRows || [])
        .filter((r) => (r.name || r.file_name) && r.file_type !== 'note')
        .map((r) => ({
          id: r.id,
          nodeId: r.stage_no,
          title: r.name || (r.file_name || '').replace(/\.[^.]+$/, ''),
          category: r.category || '其他分类',
          updated: formatDate(r.created_at),
          type: '上传',
          fileType: r.file_type,
          fileName: r.file_name,
          fileUrl: r.file_url || '',
          objectPath: r.storage_path || '',
          view: 'forms',
          downloadable: !!r.file_url,
          // 供「手边表单」等列表标注「未解析正文」
          hasContent: !!String(r.search_text || '').trim() || !!r.edited_content,
          hasEdited: !!(r.edited_at || r.edited_content),
          editedAt: r.edited_at || null,
          source: 'kb_stage_resources',
        }))
      setUploadedForms(stageResourceEntries)
    } catch (err) {
      setAppToast(`加载上传列表失败：${err.message}`)
    } finally {
      setUploadedFormsLoading(false)
    }
  }

  // 拉取启用的知识库模板（弹窗 / 模板中心数据源）；接口失败时保留内置模板兜底
  const refreshKbTemplates = async () => {
    try {
      const list = await fetchKbTemplates()
      setRuntimeTemplates(list)
    } catch (err) {
      if (isAbortedRequestError(err)) return
      console.warn('[refreshKbTemplates] 使用内置模板兜底:', err?.message)
    }
  }

  // 登录 / 切换账号后加载模板；退出登录时清空运行时模板
  useEffect(() => {
    if (!user) {
      clearRuntimeTemplates()
      return
    }
    refreshKbTemplates()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  // 拉取工作空间列表（动态端切换器）
  const refreshWorkspaces = async () => {
    try {
      const rows = await fetchWorkspaces()
      setWorkspaces(rows || [])
    } catch (err) {
      // 页面重载 / HMR 热更新 / 切后台导致请求被中止：属正常现象，不打日志也不弹 toast
      if (isAbortedRequestError(err)) return
      console.error('[refreshWorkspaces]', err)
      setAppToast(`工作空间加载失败：${err.message}`)
    }
  }

  // 工作区级 P0 必查开关：写入 kb_workspaces.p0_enabled 并刷新全局工作空间（隐藏/恢复，不删除已有 P0 数据）
  const setWorkspaceP0Enabled = async (workspaceId, enabled) => {
    if (!workspaceId) return null
    const updated = await updateWorkspace(workspaceId, { p0Enabled: !!enabled })
    await refreshWorkspaces()
    return updated
  }

  // 新手引导：当前页创建工作空间，按所选模板幂等初始化目录/分类/专题/P0，再刷新并自动切换
  const handleCreateWorkspace = async (payload) => {
    const templateId = payload?.templateId || ''
    const template = getKbTemplate(templateId)
    const preset = template?.workspacePreset || {}
    // 模板页不填平台标识/显示名：默认取 tpl-{模板id} 与模板预置名称，创建后可在管理中心修改
    const defaultPlatform = payload.platform || (template ? `tpl-${template.id}` : '')
    // 检查项为工作区级功能：产品研发/电商运营默认启用，通用空白不启用；名称与模式由模板提供默认值
    const p0Enabled = payload.p0Enabled ?? (template ? isTemplateP0Enabled(templateId) : false)
    const checklistName = template ? (template.checklistName || null) : (payload.checklistName || null)
    const checklistMode = template ? (template.checklistMode || 'general') : (payload.checklistMode || 'general')
    const basePayload = {
      ...payload,
      platform: defaultPlatform,
      name: payload.name || preset.name || '我的知识库',
      description: payload.description || preset.description || '',
      icon: payload.icon || preset.icon || '知',
      color: payload.color || preset.color || '#2563eb',
      sortOrder: payload.sortOrder ?? 99,
      isActive: payload.isActive ?? true,
      p0Enabled,
      checklistName,
      checklistMode,
    }
    let created
    try {
      created = await insertWorkspace(basePayload)
    } catch (err) {
      // 平台标识唯一约束冲突：追加短时间戳自动重试一次
      const msg = String(err?.message || '')
      if (!/duplicate|unique|唯一|已存在|23505/i.test(msg)) throw err
      created = await insertWorkspace({ ...basePayload, platform: `${defaultPlatform || 'tpl'}-${Date.now().toString(36)}` })
    }
    const platform = created?.platform || basePayload.platform
    let summary = null
    let templateError = ''
    if (template && !template.isBlank && created?.id) {
      try {
        const applied = await applyKbTemplate({ templateId, workspace: created, includeP0: p0Enabled })
        summary = applied.summary
      } catch (err) {
        console.error('[handleCreateWorkspace] 模板初始化失败:', err)
        templateError = err?.message || '未知错误'
      }
    }
    await refreshWorkspaces()
    // 目录树缓存清理 + 主动拉取：新建端与当前端同名时 setCurrentPlatform 会提前返回，
    // 必须显式刷新目录树，确保模板初始化的目录立即出现在侧边栏。
    const treeStore = useTreeStore.getState()
    treeStore.invalidateTreeCache(platform)
    if (created?.id) treeStore.invalidateTreeCache(`${platform}:${created.id}`)
    platformCacheRef.current.delete(platform)
    platformCacheTSRef.current.delete(platform)
    // 注意：不再写 has_seen_newbie_tip —— 新建工作空间下左侧本就没有知识库目录，
    // 此时正是需要「+ 新增知识库」引导气泡的时机。
    setCurrentPlatform(platform, created?.id)
    if (created?.id) saveActiveWorkspace(created.id)
    await treeStore.loadTree(platform, created?.id).catch(() => [])
    setSidebarRefreshSignal((n) => n + 1)
    refreshOverviewStatsSilent()
    return {
      workspace: created,
      templateId: templateId || 'blank',
      templateName: template?.name || '',
      checklistName: template?.checklistName || '',
      summary,
      templateError,
    }
  }

  // 模板中心选择模板：复用与创建弹窗完全一致的 handleCreateWorkspace 初始化流程
  const handleTemplateCenterApply = async (templateId) => {
    if (templateCenterBusy) return false
    setTemplateCenterBusy(true)
    try {
      const result = await handleCreateWorkspace({
        sortOrder: 99,
        isActive: true,
        templateId,
      })
      setAppToast(buildTemplateResultMessage(result))
      return true
    } catch (e) {
      setAppToast(`创建失败：${e.message}`)
      return false
    } finally {
      setTemplateCenterBusy(false)
    }
  }

  // 管理中心「套用模板补充目录」成功后：刷新当前空间目录树缓存 / 总览统计 / 侧边栏角标
  const handleTemplateApplied = (platform) => {
    const targetPlatform = platform || currentPlatform
    const treeStore = useTreeStore.getState()
    treeStore.invalidateTreeCache(targetPlatform)
    if (currentWorkspace?.id) treeStore.invalidateTreeCache(`${currentPlatform}:${currentWorkspace.id}`)
    const targetWs = workspaces.find((w) => w.platform === targetPlatform)
      || (currentWorkspace?.platform === targetPlatform ? currentWorkspace : null)
    if (targetWs?.id) treeStore.invalidateTreeCache(`${targetPlatform}:${targetWs.id}`)
    platformCacheRef.current.delete(targetPlatform)
    platformCacheTSRef.current.delete(targetPlatform)
    refreshOverviewStatsSilent()
    setSidebarRefreshSignal((n) => n + 1)
    setContentRefreshSignal((n) => n + 1)
  }

  // 静默刷新总览统计 + 分类（切回 forms 视图、管理中心增删分类后用，不阻塞、不清空旧数据）
  const refreshOverviewStatsSilent = async () => {
    try {
      const [stats, catRows] = await Promise.all([
        fetchOverviewStats(),
        fetchCategories(currentWorkspace?.id, currentPlatform),
      ])
      setOverviewStats(stats)
      setDynamicCategories(catRows || [])
      // 同步更新平台缓存，避免下次切换端命中旧分类
      const cached = platformCacheRef.current.get(currentPlatform)
      if (cached) {
        platformCacheRef.current.set(currentPlatform, {
          ...cached,
          overviewStats: stats,
          dynamicCategories: catRows || [],
        })
        platformCacheTSRef.current.set(currentPlatform, Date.now())
      }
    } catch (err) {
      console.warn('[refreshOverviewStatsSilent]', err?.message)
    }
  }

  // AI 图片确认入库后的局部联动：目标工作空间失效缓存；当前工作空间立即刷新目录、手边表单与 P0
  const handleAIImageSaved = ({ entry, platform, workspaceId, nodeId, mode = 'create' }) => {
    platformCacheRef.current.delete(platform)
    platformCacheTSRef.current.delete(platform)
    const treeStore = useTreeStore.getState()
    treeStore.invalidateTreeCache(platform)
    if (workspaceId) treeStore.invalidateTreeCache(`${platform}:${workspaceId}`)

    const isCurrentWorkspace = workspaceId ? workspaceId === currentWorkspace?.id : platform === currentPlatform
    if (!isCurrentWorkspace) return
    setUploadedForms((prev) => [entry, ...prev.filter((f) => f.id !== entry.id)])
    // 替换 / 更新不新增资源，目录角标数量不变
    if (nodeId && mode !== 'update') treeStore.updateNodeBadge(nodeId, { resourceCount: 1 })
    setSidebarRefreshSignal((n) => n + 1)
    // 存入/追加/另存/更新成功后，立即刷新专题页与文章详情页（文章列表、正文、字数与篇数）
    setContentRefreshSignal((n) => n + 1)
    refreshOverviewStatsSilent()
  }

  // ---- 切换端：触发统一 reloadAllForPlatform ----
  useEffect(() => {
    if (firstPlatformRunRef.current) {
      // mount 首次 currentPlatform effect 跳过（登录后由 [user?.id] effect 统一加载一次）
      firstPlatformRunRef.current = false
      return
    }
    // 登录按偏好恢复工作空间时，由 loadLoginData 统一加载，这里消费标记后跳过，避免双重加载
    if (prefResolvingRef.current) {
      prefResolvingRef.current = false
      return
    }
    reloadAllForPlatform(currentPlatform)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPlatform])

  // ---- 登录成功：一次性并行加载全部初始化数据（含持久缓存秒出 + 后台静默更新） ----
  // 依赖仅 [user?.id]，登录切换只触发一次，杜绝死循环
  useEffect(() => {
    if (!user) return
    loadLoginData(user.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  // ---- 每次切到「手边表单」视图时静默刷新一次（保持左侧删除后立即生效） ----
  useEffect(() => {
    if (view === 'forms') {
      refreshUploadedFormsSilent()
      refreshOverviewStatsSilent()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  const searching = search.trim().length > 0

  // 右上角「退出登录」：调用 signOut 后跳登录页
  const handleLogout = async () => {
    // 标记为主动退出：后续认证状态变化不再记录回跳目标
    loggingOutRef.current = true
    try {
      await signOutUser()
    } catch (err) {
      loggingOutRef.current = false
      setAppToast(`退出失败：${err.message}`)
      return
    }
    // === 清空所有内存缓存，防止下一个登录账号看到上一个账号的残留数据 ===
    // 1) 清平台缓存（per-platform 的 uploadedForms / stats / categories）
    platformCacheRef.current.clear()
    platformCacheTSRef.current.clear()
    // 2) 使在途请求 token 失效（旧请求回包直接丢弃）
    switchLockRef.current++
    // 3) 重置 App 级数据 state
    setUploadedForms([])
    setOverviewStats(null)
    setDynamicCategories([])
    setUser(null)
    // 主动退出：清掉未登录深链的回跳目标，避免下次登录被带到别人/旧的页面
    clearReturnTo()
    // 4) 清空 treeStore（Zustand）里的目录树 + 其内部缓存
    useTreeStore.getState().resetAll()
    routerNavigate('/login', { replace: true })
  }

  const navigate = async (v, category) => {
    // 统一离开守卫：面包屑 / 左侧菜单 / 文档链接 / 退出登录等所有跳转都先过这里
    const bypassGuard = bypassLeaveGuardRef.current
    bypassLeaveGuardRef.current = false
    const guard = leaveGuardRef.current
    if (!bypassGuard && guard && guard.isEditing && v !== view) {
      if (guard.isSaving) {
        setAppToast('正在保存，请稍候')
        return
      }
      if (guard.isDirty) {
        const ok = await confirmLeave()
        if (!ok) return
      }
    }
    if (v === 'logout') {
      handleLogout()
      return
    }
    setSearch('')
    // 切走 node 视图时清空之前缓存的节点元信息，避免顶栏残留旧标题
    if (!v.startsWith('node:')) setCurrentNodeMeta(null)
    // 手边表单带分类参数跳转：category 为字符串则预选，为 undefined / null 则展示全部
    if (v === 'forms') setFormsCategory(typeof category === 'string' ? category : null)
    else setFormsCategory(null)
    setView(v)
    // 同步 URL（不重复 push，如果 URL 已经相同则跳过；用 ref 取最新路径，避免异步场景闭包过期）
    const url = viewToUrl(v)
    if (pathnameRef.current !== url) {
      routerNavigate(url)
    }
  }

  const goOverview = () => navigate('overview')

  // 左侧搜索：从「无关键词」切到「有关键词」会卸载文章编辑页，同样走统一离开守卫
  const handleSearch = async (next) => {
    const nextText = String(next || '')
    const enteringSearch = nextText.trim().length > 0 && search.trim().length === 0
    if (enteringSearch) {
      const guard = leaveGuardRef.current
      if (guard && guard.isEditing) {
        if (guard.isSaving) {
          setAppToast('正在保存，请稍候')
          return
        }
        if (guard.isDirty) {
          const ok = await confirmLeave()
          if (!ok) return
        }
      }
    }
    setSearch(nextText)
  }

  // 删除工作空间成功后：清空残留状态、回退/切换激活端、切回总览切断子路由（由管理中心删除流程调用）
  const handleWorkspaceDeleted = async (deletedPlatform, deletedWorkspaceId) => {
    setDeletingWorkspace(true)
    switchLockRef.current++ // 使删除前发起的在途请求全部失效，防止旧回包覆盖回写
    try {
      const isCurrentDeleted = currentPlatform === deletedPlatform
      if (isCurrentDeleted) {
        // 1) 立即清空当前端残留数据（目录树 / 文章 / 统计 / 分类 / 节点元信息）
        useTreeStore.getState().resetAll()
        setUploadedForms([])
        setOverviewStats(null)
        setDynamicCategories([])
        setCurrentNodeMeta(null)
      } else {
        // 1b) 删除的是「非当前激活端」：只失效该端的目录树缓存，
        //     防止 5 分钟缓存 TTL 内切回该端时从缓存读到已被物理删除的幽灵节点。
        useTreeStore.getState().invalidateTreeCache(deletedPlatform)
      }
      // 2) 刷新工作空间列表（currentWorkspace 立即重算；侧边栏下拉同步更新）
      const rows = (await fetchWorkspaces()) || []
      setWorkspaces(rows)
      setWorkspacesLoaded(true)
      // 3) 删除的是当前激活端：回退到剩余首个工作空间（触发 [currentPlatform] effect 重新加载）
      if (isCurrentDeleted && rows.length > 0 && rows[0]?.platform) {
        _setCurrentPlatform(rows[0].platform)
        try { localStorage.setItem(PLATFORM_STORAGE_KEY, rows[0].platform) } catch {}
      }
      // 3b) 已无任何工作空间：清掉残留的“上次激活工作空间”，避免旧平台值继续作为兜底展示
      if (rows.length === 0) {
        try { localStorage.removeItem(PLATFORM_STORAGE_KEY) } catch {}
      }
      // 3c) 被删工作空间的历史询问快照一并清掉，避免删除后历史列表残留旧会话
      try { localStorage.removeItem(`kb_ai_history_${deletedPlatform}`) } catch {}
      // 3d) 通知 AI 助手：丢弃被删工作空间的会话（删的是当前空间时立即回到空白初始态）
      setAiReset((prev) => ({ id: deletedWorkspaceId || '', epoch: prev.epoch + 1 }))
      // 4) 删除的是当前激活端：切回总览，切断停留在被删空间下文章/目录等子路由
      if (isCurrentDeleted) navigate('overview')
      // 5) 清理已删除平台遗留的「幽灵目录节点」与「幽灵正文数据」
      //    （kb_tree_nodes + kb_stage_resources / kb_topics，不碰其它正文表）
      await deleteOrphanTreeNodes()
      await deleteOrphanContentRows()
    } finally {
      setDeletingWorkspace(false)
    }
  }

  // 工作空间被全部删除（或登录后无任何工作空间）时，自动回到总览的新手引导页，
  // 避免停留在管理中心空面板等残留页面。
  // 注意：管理中心（view === 'admin'）是无工作空间时唯一需要进入的页面，
  // 它本身就是用来创建第一个端的入口，因此绝不能被这个守卫弹回总览。
  useEffect(() => {
    // 工作空间列表尚未完成首次真实拉取时（冷启动/深链首帧）不做判断，
    // 否则会把「加载中的空数组」误当成「确实没有工作空间」，把深链页面弹回总览
    if (!authReady || isInitialLoading || !workspacesLoaded) return
    if (workspaces.length === 0 && view !== 'overview' && !view.startsWith('admin') && view !== 'help' && view !== 'kb-templates' && !view.startsWith('help:')) {
      navigate('overview')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaces.length, workspacesLoaded, view, authReady, isInitialLoading])

  // 顶栏标题：node:xxx 时优先用 NodeDetailView 拉取到的真实节点名，未拉到前留空（内容区已有 LoadingDots）
  // 搜索时留空，因为 SearchView 内部已渲染「搜索结果」标题，避免重复
  const pageTitle = searching
    ? ''
    : view.startsWith('node:')
      ? (currentNodeMeta?.name || '')
      : titleFor(view, currentWorkspace, { userId: user?.id })

  // 切换视图时主内容滚动回顶部
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [view, searching])

  // 视图 → 菜单权限 key（前端路由守卫；接口层仍有二次校验）
  const viewMenuKey = (v) => {
    if (v === 'overview') return 'dashboard'
    if (v === 'forms') return 'handform'
    if (v === 'p0') return 'checklist'
    if (v === 'recent') return 'recent'
    if (v === 'admin-templates') return 'templates'
    if (v === 'admin-users') return 'user_management'
    if (v === 'admin-workspaces') return 'workspace_management'
    if (v === 'admin-categories') return 'category_management'
    if (v === 'admin-menu-permissions') return 'menu_permissions'
    if (v === 'admin-system') return 'system_settings'
    if (v === 'help' || v.startsWith('help:')) return 'help'
    if (
      ['knowledge', 'kb-templates', 'pending', 'meta', 'archive'].includes(v)
      || v.startsWith('node:')
      || v.startsWith('stage:')
      || v.startsWith('topic:')
      || v.startsWith('article:')
    ) return 'knowledge'
    return null
  }
  const hasMenu = (key) => {
    if (!key) return true
    if (!Array.isArray(user?.menus)) return true
    return user.menus.includes(key)
  }

  const renderView = () => {
    const requiredMenu = viewMenuKey(view)
    if (requiredMenu && !hasMenu(requiredMenu)) return <NoPermissionView onNavigate={navigate} />
    if (view === 'admin' || view.startsWith('admin-')) {
      const adminItems = getAdminCenterItems(user)
      if (view === 'admin' && !hasMenu('workspace_management') && !hasMenu('category_management')) {
        return <NoPermissionView onNavigate={navigate} />
      }
      if (adminItems.length === 0) return <NoPermissionView onNavigate={navigate} />
      const activeAdminKey = view === 'admin' || view === 'admin-categories'
        ? (adminItems.find((i) => i.key === 'workspace_management')?.key || adminItems[0]?.key)
        : adminItems.find((i) => i.view === view)?.key
      let adminContent = null
      if (view === 'admin' || view === 'admin-workspaces') {
        adminContent = <AdminView user={user} initialTab={view === 'admin' ? undefined : 'workspace'} notify={setAppToast} onNavigate={navigate} onWorkspacesChanged={refreshWorkspaces} onCategoriesChanged={refreshOverviewStatsSilent} onWorkspaceDeleted={handleWorkspaceDeleted} onTemplateApplied={handleTemplateApplied} />
      } else if (view === 'admin-categories') {
        adminContent = <AdminView user={user} initialTab="category" notify={setAppToast} onNavigate={navigate} onWorkspacesChanged={refreshWorkspaces} onCategoriesChanged={refreshOverviewStatsSilent} onWorkspaceDeleted={handleWorkspaceDeleted} onTemplateApplied={handleTemplateApplied} />
      } else if (view === 'admin-menu-permissions') {
        adminContent = <MenuPermissionsView user={user} notify={setAppToast} onNavigate={navigate} onUserUpdated={setUser} />
      } else if (view === 'admin-system') {
        adminContent = <SystemSettingsView user={user} onNavigate={navigate} />
      } else if (view === 'admin-users') {
        adminContent = <AdminUsersView user={user} notify={setAppToast} onNavigate={navigate} />
      } else if (view === 'admin-templates') {
        adminContent = <AdminTemplatesView user={user} notify={setAppToast} onNavigate={navigate} onTemplatesChanged={refreshKbTemplates} />
      }
      return (
        <AdminCenterShell items={adminItems} activeKey={activeAdminKey} onNavigate={navigate}>
          {adminContent}
        </AdminCenterShell>
      )
    }
    if (view === 'profile') return <ProfileView user={user} notify={setAppToast} onBack={goOverview} onUserUpdated={setUser} />
    if (view === 'help' || view.startsWith('help:')) return <HelpCenterView user={user} />
    if (view === 'kb-templates')
      return (
        <TemplateSelectorPage
          busy={templateCenterBusy}
          onApply={handleTemplateCenterApply}
          onBack={goOverview}
          onCreated={goOverview}
        />
      )
    if (view === 'overview') return <OverviewView onNavigate={navigate} formCount={uploadedForms.length} overviewStats={overviewStats} dynamicCategories={dynamicCategories} notify={setAppToast} onWorkspaceCreated={handleCreateWorkspace} isInitialLoading={isInitialLoading} />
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
          nodeId={view.split(':').slice(1).join(':') || 'unknown'}
          onOverview={goOverview}
          onNavigate={navigate}
          notify={setAppToast}
          onResourceUploaded={(entry) => {
            setUploadedForms((prev) => [entry, ...prev])
            if (entry.nodeId) {
              useTreeStore.getState().updateNodeBadge(entry.nodeId, { resourceCount: 1 })
              useTreeStore.getState().invalidateTreeCache(currentPlatform)
            }
            refreshOverviewStatsSilent()
            // 资源可能勾选了 P0 必查：刷新 P0 自查自动汇入与侧边栏角标
            setSidebarRefreshSignal((n) => n + 1)
          }}
          onResourceDeleted={({ id, nodeId }) => {
            setUploadedForms((prev) => prev.filter((f) => f.id !== id))
            if (nodeId) {
              useTreeStore.getState().updateNodeBadge(nodeId, { resourceCount: -1 })
              useTreeStore.getState().invalidateTreeCache(currentPlatform)
            }
            refreshOverviewStatsSilent()
            setSidebarRefreshSignal((n) => n + 1)
          }}
          onResourceCategoriesChanged={refreshOverviewStatsSilent}
          onTopicsChanged={refreshOverviewStatsSilent}
          onNodeMetaLoaded={setCurrentNodeMeta}
          refreshSignal={sidebarRefreshSignal}
        />
      )
    if (view === 'forms')
      return (
        <FormsView
          key={formsCategory || '__all__'}
          onOverview={goOverview}
          onNavigate={navigate}
          extraForms={uploadedForms}
          initialCategory={formsCategory}
          dynamicCats={dynamicCategories}
          onDeleteForm={async (entry) => {
            try {
              // 软删除：只改 DB 标记，不删 Storage 文件，文件可在回收站恢复
              const result = await softDeleteStageResource(entry.id)
              if (result.ok) {
                // 只有数据库操作成功，才从本地列表移除
                setUploadedForms((prev) => prev.filter((f) => f.id !== entry.id))
                if (entry.nodeId) {
                  useTreeStore.getState().updateNodeBadge(entry.nodeId, { resourceCount: -1 })
                  useTreeStore.getState().invalidateTreeCache(currentPlatform)
                }
                refreshOverviewStatsSilent()
                setAppToast('已移入回收站（可在回收站恢复）')
              } else {
                // 删除失败：不修改本地列表，让用户看到错误提示
                setAppToast(`删除失败：${result.error}`)
              }
            } catch (err) {
              setAppToast(`删除失败：${err.message}`)
            }
          }}
        />
      )
    if (view === 'p0')
      return (
        <P0ChecklistView
          onOverview={goOverview}
          onNavigate={navigate}
          notify={setAppToast}
          refreshSignal={sidebarRefreshSignal}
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
    if (view === 'recent') return <RecentView onOverview={goOverview} onNavigate={navigate} entries={uploadedForms} loading={uploadedFormsLoading} />
    if (view.startsWith('stage:'))
      return (
        <StageView
          no={view.split(':')[1]}
          onOverview={goOverview}
          onNavigate={navigate}
          extraForms={uploadedForms}
          notify={setAppToast}
          onTopicsChanged={refreshOverviewStatsSilent}
        />
      )
    if (view.startsWith('topic:')) {
      const [, stageNo, topicNo] = view.split(':')
      // node 模式（stageNo 不是数字阶段号）→ 返回 node 视图；系统阶段模式 → 返回 stage 视图
      const backTarget = /^\d{2}$/.test(stageNo) ? `stage:${stageNo}` : `node:${stageNo}`
      return (
        <TopicView
          stageNo={stageNo}
          topicNo={topicNo}
          refreshSignal={contentRefreshSignal}
          onBack={() => navigate(backTarget)}
          onNavigate={navigate}
          notify={setAppToast}
          onDataChanged={() => setSidebarRefreshSignal((n) => n + 1)}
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
          refreshSignal={contentRefreshSignal}
          onBack={() => navigate(`topic:${stageNo}:${topicNo}`)}
          onNavigate={navigate}
          notify={setAppToast}
          onDataChanged={() => setSidebarRefreshSignal((n) => n + 1)}
          leaveGuardRef={leaveGuardRef}
          confirmLeave={confirmLeave}
        />
      )
    }
    return <OverviewView onNavigate={navigate} formCount={uploadedForms.length} overviewStats={overviewStats} dynamicCategories={dynamicCategories} notify={setAppToast} onWorkspaceCreated={handleCreateWorkspace} />
  }

  return (
    <PlatformContext.Provider value={{ currentPlatform, setCurrentPlatform, workspaces, currentWorkspace, createWorkspace: handleCreateWorkspace, setWorkspaceP0Enabled }}>
      {!authReady ? (
        // 会话恢复中：极简 loading，避免闪登录页/闪主界面
        <div className="flex h-screen items-center justify-center bg-[#f5f6f8]">
          <PageState type="loading" />
        </div>
      ) : isSupabaseConfigured && !user ? (
        // 未登录：整页登录/注册
        <LoginView notify={setAppToast} onLoginStart={startLogin} onLoginAbort={() => setIsInitialLoading(false)} />
      ) : (
        <div key={currentWorkspace?.id || 'empty'} className="flex h-screen overflow-hidden bg-[#f5f6f8] text-gray-900">
          <Sidebar
            activeView={view}
            menus={user?.menus}
            onNavigate={navigate}
            search={search}
            onSearch={handleSearch}
            notify={setAppToast}
            formCount={uploadedForms.length}
            overviewStats={overviewStats}
            refreshSignal={sidebarRefreshSignal}
            switching={switchLoading}
            collapsed={collapseSideNav && !sideNavOpen}
            drawer={collapseSideNav && sideNavOpen}
            onCollapseSideNav={() => setSideNavOpen(false)}
          />

          {/* 右侧主区域：固定 header + 独立滚动内容 */}
          <div className="flex min-w-0 flex-1 flex-col">
            {/* 顶部栏（固定 66px，不随内容滚动） */}
            <header className="flex h-[66px] shrink-0 items-center justify-between border-b border-gray-200 bg-white px-[30px]">
              <div className="flex min-w-0 items-center gap-2">
                {collapseSideNav && (
                  <button
                    type="button"
                    onClick={() => setSideNavOpen((v) => !v)}
                    title={sideNavOpen ? '收起侧栏' : '展开侧栏'}
                    aria-label={sideNavOpen ? '收起侧栏' : '展开侧栏'}
                    aria-expanded={sideNavOpen}
                    className="-ml-6 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 transition hover:bg-blue-50 hover:text-[#2968E6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2968E6]"
                  >
                    <svg className="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <line x1="9" y1="4" x2="9" y2="20" />
                    </svg>
                  </button>
                )}
                {collapseSideNav && pageTitle && (
                  <h1 className="min-w-0 truncate text-lg font-semibold text-gray-900">{pageTitle}</h1>
                )}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-3">
                <TopbarActions onNavigate={navigate} user={user} />
              </div>
            </header>

            {/* 内容区（独立滚动） */}
            <main ref={mainRef} className="scrollbar-thin min-w-0 flex-1 overflow-y-auto">
              <div className="mx-auto flex min-h-full w-full flex-col px-[30px] py-6">
                {searching ? (
                  <SearchView keyword={search} onNavigate={navigate} extraEntries={uploadedForms} />
                ) : (
                  renderView()
                )}
              </div>
            </main>
          </div>

          {/* 切换端时：全屏加载遮罩（复用 PageState loading） */}
          {switchLoading && <PageState type="loading" mask />}
        </div>
      )}

      {/* 初始化加载：全屏蓝色「加载中」遮罩（覆盖登录页与主界面；数据彻底返回前绝不渲染引导页/卡片） */}
      {isInitialLoading && (
        <div className="fixed inset-0 z-[9999] bg-white/30 backdrop-blur-md">
          <LoadingDots />
        </div>
      )}

      {/* 删除工作空间：全屏 Loading 锁（覆盖删除弹窗，阻止切换工作空间/刷新等并发操作） */}
      {deletingWorkspace && (
        <div className="fixed inset-0 z-[9999] bg-white/40 backdrop-blur-md">
          <LoadingDots />
        </div>
      )}

      {/* AI 助手悬浮面板：仅已登录会话（user 存在）且非登录页时渲染。
          退出登录 / 切换账号时 user 变为 null，条件失效 → 组件立即卸载，
          内部 open / messages / robotState 状态随之销毁并清空。 */}
      {user && !isLoginPath && (
        <AIChatWidget
          onNavigate={navigate}
          activeView={view}
          userId={user.id}
          notify={setAppToast}
          onImageSaved={handleAIImageSaved}
          onRefreshContent={() => setContentRefreshSignal((n) => n + 1)}
          workspacesLoaded={workspacesLoaded}
          aiReset={aiReset}
        />
      )}

      {/* 全局二次确认弹窗（useConfirm() 唤起，替代 window.confirm/alert） */}
      <GlobalConfirmDialog />

      {/* 全局输入弹窗（usePrompt() 唤起，替代 window.prompt） */}
      <GlobalPromptDialog />

      {/* 全局 Toast（登录/注册/退出错误也走这里） */}
      {appToast && (
        <div className="fixed right-6 top-6 z-[120] flex items-center gap-2 rounded-lg border border-blue-100 bg-white px-4 py-3 text-sm text-gray-700 shadow-lg">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 text-blue-600">
            <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
              <path d="M2 6.5 L4.8 9 L10 3.5" />
            </svg>
          </span>
          {appToast}
        </div>
      )}
    </PlatformContext.Provider>
  )
}