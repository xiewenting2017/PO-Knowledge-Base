// ============ 12 个阶段（B端产品全流程） ============
export const stages = [
  { no: '00', title: '市场洞察与需求捕获', desc: '行业趋势、竞品分析与客户诉求的持续沉淀', articles: 16, tables: 5 },
  { no: '01', title: '用户研究与需求分析', desc: '用户画像、访谈纪要、需求拆解与优先级建模', articles: 18, tables: 7 },
  { no: '02', title: '产品规划与路线图', desc: '产品目标、版本节奏与 OKR 对齐的规划方法', articles: 14, tables: 4 },
  { no: '03', title: '需求管理 (PRD)', desc: '需求评审、PRD 撰写规范与变更追踪流程', articles: 21, tables: 9 },
  { no: '04', title: '产品设计与原型', desc: '功能设计、信息架构与高保真原型输出规范', articles: 17, tables: 6 },
  { no: '05', title: '交互与用户体验', desc: '交互规范、可用性测试与设计系统管理', articles: 15, tables: 5 },
  { no: '06', title: '技术方案与评审', desc: '与研发协同、技术方案评审与风险识别', articles: 12, tables: 3 },
  { no: '07', title: '项目开发与迭代', desc: '敏捷流程、进度跟踪与跨团队协作机制', articles: 19, tables: 8 },
  { no: '08', title: '测试验收与质量', desc: '验收标准、测试用例与质量门禁管理', articles: 11, tables: 4 },
  { no: '09', title: '产品发布与上线', desc: 'GTM 策略、发布检查清单与运营承接', articles: 13, tables: 5 },
  { no: '10', title: '数据运营与增长', desc: '指标体系、埋点分析与增长策略复盘', articles: 16, tables: 6 },
  { no: '11', title: '客户成功与支持', desc: '客户成功、FAQ 与售后知识的结构化沉淀', articles: 20, tables: 7 },
]

// ============ 顶部数据卡片 ============
export const stats = [
  { value: '421', unit: '', label: 'md 文件' },
  { value: '192', unit: '', label: '篇正文' },
  { value: '79', unit: '', label: '个表单' },
  { value: '63,573', unit: '', label: '双向链接' },
  { value: '185.8', unit: '万字', label: '累计字数' },
  { value: '13', unit: '', label: '知识领域' },
]

// ============ 手边表单分类（按业务场景） ============
export const formCategories = [
  { label: '市场与战略类', count: 16, desc: '市场洞察、竞品分析与商业化战略' },
  { label: '需求与调研类', count: 16, desc: '需求采集、用户调研与竞品分析' },
  { label: '规划与设计类', count: 18, desc: '产品规划、方案设计与原型规范' },
  { label: '研发与交付类', count: 15, desc: '研发协同、测试验收与发布上线' },
  { label: '运营与商业化类', count: 14, desc: '数据运营、增长与客户成功' },
]

// ============ 侧边栏导航 ============
export const navSections = [
  { title: null, items: [{ label: '总览', count: 421, icon: 'grid', view: 'overview' }] },
  {
    title: '快捷入口',
    items: [
      { label: '手边表单', count: 79, icon: 'form', view: 'forms' },
      { label: 'P0 必查', count: 18, icon: 'alert', view: 'p0' },
      { label: '高频模板', count: 37, icon: 'layers', view: 'templates' },
    ],
  },
  {
    title: '知识库目录',
    items: [
      { label: '库索引与总目录', count: 421, icon: 'book', view: 'index' },
      ...stages.map((s) => ({
        label: `${s.no} ${s.title}`,
        count: s.articles,
        icon: 'folder',
        view: `stage:${s.no}`,
      })),
    ],
  },
]

// ============ Mock 数据生成 ============
const REL_TIME = ['今天', '昨天', '3 天前', '1 周前', '2 周前', '1 个月前', '2 个月前', '3 个月前']

const ARTICLE_TOPICS = [
  '方法论与最佳实践',
  '实战案例与复盘',
  '模板与检查清单',
  '常见问题与避坑',
  '关键指标与衡量',
  '协同流程与规范',
  '工具与效率技巧',
  '决策要点与评审',
  '数据洞察与解读',
  '落地执行与复盘机制',
]

const FORM_TYPES = ['清单', '模板', '框架', '速查表']

// 真实模板文件（位于 public/assets/templates/），清单标题 → 真实文件名
const REAL_TEMPLATES = {
  市场规模测算表: '市场规模测算表.xlsx',
  竞品分析报告模板: '竞品分析报告模板.docx',
  波特五力分析框架: '波特五力分析.docx',
  需求采集清单: '需求采集清单.xlsx',
  需求池管理框架: '需求池.xlsx',
}

// 根据文件名后缀推导 fileType
function fileTypeOf(fileName) {
  const ext = fileName.split('.').pop().toLowerCase()
  return ['docx', 'xlsx', 'md'].includes(ext) ? ext : 'md'
}

const FORM_POOLS = {
  市场与战略类: [
    '市场调研计划清单', '竞品分析报告模板', '波特五力分析框架', '市场规模测算表',
    'SWOT 分析清单', '商业化战略模板', '市场进入策略框架', '行业趋势速查表',
    'TAM/SAM/SOM 测算清单', '竞品功能对比模板', '商业模式画布框架', '目标客群速查表',
    '定价策略评估清单', '市场进入时机模板', '战略一致性评估框架', '渠道策略速查表',
  ],
  需求与调研类: [
    '需求采集清单', '用户访谈提纲模板', '竞品分析框架', '用户画像速查表',
    '需求调研计划清单', '问卷设计模板', '需求池管理框架', '调研结论速查表',
    '利益相关者访谈清单', '焦点小组方案模板', '需求优先级评估框架', '痛点与机会速查表',
    '走访观察记录清单', '可用性测试脚本模板', '需求价值评分框架', '需求排期速查表',
  ],
  规划与设计类: [
    '产品路线图模板', 'PRD 撰写清单', '信息架构设计框架', '原型规范速查表',
    '版本规划清单', '功能规格说明模板', '用户体验设计框架', '设计系统速查表',
    '产品定位声明清单', '功能优先级矩阵模板', '业务流程梳理框架', '交互状态速查表',
    'MVP 范围界定清单', '用户故事撰写模板', '北极星指标设计框架', '页面元素速查表',
    '需求映射覆盖清单', '设计验收评审模板',
  ],
  研发与交付类: [
    '需求评审清单', '技术方案模板', '敏捷协作框架', '发布检查速查表',
    '测试验收清单', '迭代复盘模板', '质量门禁框架', '上线操作速查表',
    '冲刺计划清单', '接口文档模板', '缺陷分级框架', '环境配置速查表',
    '灰度发布清单', '变更控制模板', '工时估算速查表',
  ],
  运营与商业化类: [
    '埋点验收清单', '运营策略模板', '增长飞轮框架', '核心指标速查表',
    '客诉复盘清单', '数据报告模板', '商业化定价框架', '客户成功速查表',
    '指标字典清单', '活动复盘模板', '漏斗分析框架', '关键指标看板速查表',
    '客户健康度清单', '续约与增购模板',
  ],
}

const TEMPLATE_TITLES = [
  '产品需求文档模板', '竞品分析报告模板', '项目立项书模板', '用户画像模板',
  '埋点需求模板', '功能规格说明模板', '发布说明模板', '数据报告模板',
]

const P0_TITLES = [
  '产品需求评审要点',
  '上线前风险检查清单',
  '核心指标口径定义',
  '客诉红线与升级机制',
  '版本发布回滚预案',
  '数据安全与合规底线',
  '关键决策记录模板',
  '里程碑对齐会议纪要',
  '重大缺陷判定标准',
  '北极星指标看板',
]

// 循环标题池生成 count 条 mock 条目
function gen(pool, count, label, types) {
  const list = []
  for (let i = 0; i < count; i++) {
    const cycle = Math.floor(i / pool.length)
    const base = pool[i % pool.length]
    const item = {
      id: `${label}-${i + 1}`,
      title: cycle === 0 ? base : `${base}（${cycle}）`,
      category: label,
      updated: REL_TIME[i % REL_TIME.length],
    }
    if (types) {
      item.type = types[i % types.length]
    }
    list.push(item)
  }
  return list
}

// 某阶段的文章列表
export function getStageArticles(no) {
  const stage = stages.find((s) => s.no === no) || stages[0]
  const list = []
  for (let i = 0; i < stage.articles; i++) {
    list.push({
      id: `${stage.no}-a${i + 1}`,
      title: ARTICLE_TOPICS[i % ARTICLE_TOPICS.length],
      category: '正文',
      group: stage.title,
      view: `stage:${stage.no}`,
      updated: REL_TIME[(i + 3) % REL_TIME.length],
    })
  }
  return list
}

// 79 个表单（按业务分类分组），有真实模板文件的才可下载
export function getAllForms() {
  return formCategories
    .flatMap((c) => gen(FORM_POOLS[c.label], c.count, c.label, FORM_TYPES))
    .map((f) => {
      const fileName = REAL_TEMPLATES[f.title]
      return fileName
        ? {
            ...f,
            view: 'forms',
            fileName,
            fileType: fileTypeOf(fileName),
            filePath: `/assets/templates/${fileName}`,
            downloadable: true,
          }
        : { ...f, view: 'forms' }
    })
}

// 高频模板（独立模板库 37 项）
export function getTemplates() {
  return gen(TEMPLATE_TITLES, 37, '高频模板', ['模板']).map((t) => ({ ...t, view: 'templates' }))
}

// P0 必查 18 项
export function getP0Items() {
  return gen(P0_TITLES, 18, 'P0 必查').map((p) => ({ ...p, view: 'p0' }))
}

// 全库可搜索条目（用于搜索视图）
export function getAllEntries() {
  const articles = stages.flatMap((s) => getStageArticles(s.no))
  const forms = getAllForms()
  const p0 = getP0Items()
  return [...articles, ...forms, ...p0]
}

// 按关键字过滤全库条目（按标题去重，避免循环生成的重复内容）
export function searchEntries(keyword) {
  const kw = keyword.trim().toLowerCase()
  if (!kw) return []
  const seen = new Set()
  return getAllEntries().filter((e) => {
    if (!e.title.toLowerCase().includes(kw)) return false
    // 归一化标题，去除「（N）」之类的循环后缀后再去重
    const base = e.title.replace(/[（(][^）)]*[）)]/, '').trim()
    if (seen.has(base)) return false
    seen.add(base)
    return true
  })
}