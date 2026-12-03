// ============ 11 个阶段（B端产品知识库新结构） ============
export const stages = [
  { no: '00', title: '战略定位与规划', desc: '产品定位、路线图、商业模式与北极星指标的顶层规划', articles: 16, tables: 4, subtopics: [
    { no: '01', title: '产品定位与价值主张', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: '产品路线图 Roadmap', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '商业模式与定价', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: '北极星指标体系', desc: '4 篇正文 · 已完成评审' },
  ]},
  { no: '01', title: '市场分析与需求获取', desc: '市场规模、客户研究与竞品替代方案的输入沉淀', articles: 14, tables: 3, subtopics: [
    { no: '01', title: '市场规模与行业趋势', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: '客户研究与访谈', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '竞品与替代方案', desc: '4 篇正文 · 已完成评审' },
  ]},
  { no: '02', title: '需求管理与定义', desc: '需求收集、澄清拆解、优先级评估与 PRD 撰写', articles: 18, tables: 5, subtopics: [
    { no: '01', title: '需求收集与需求池', desc: '5 篇正文 · 已完成评审' },
    { no: '02', title: '需求澄清与拆解', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '需求优先级评估', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: 'PRD、用户故事与验收', desc: '5 篇正文 · 已完成评审' },
  ]},
  { no: '03', title: '方案设计', desc: '业务架构、功能权限、原型交互、数据建模与非功能性设计', articles: 20, tables: 6, subtopics: [
    { no: '01', title: '业务架构与流程', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: '功能与权限设计', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '原型与交互设计', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: '数据埋点与建模', desc: '4 篇正文 · 已完成评审' },
    { no: '05', title: '非功能性设计', desc: '4 篇正文 · 已完成评审' },
  ]},
  { no: '04', title: '研发协同与交付', desc: '评审、排期、UAT 验收、变更与跨部门协同', articles: 19, tables: 5, subtopics: [
    { no: '01', title: '需求与技术评审', desc: '5 篇正文 · 已完成评审' },
    { no: '02', title: '排期和风险跟踪', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '联调与 UAT 验收', desc: '5 篇正文 · 已完成评审' },
    { no: '04', title: '变更与跨部门协同', desc: '5 篇正文 · 已完成评审' },
  ]},
  { no: '05', title: '上线与推广', desc: '发布检查、灰度发布、培训与退市策略', articles: 13, tables: 4, subtopics: [
    { no: '01', title: '发布前检查', desc: '3 篇正文 · 已完成评审' },
    { no: '02', title: '灰度与正式发布', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '发布说明与培训', desc: '3 篇正文 · 已完成评审' },
    { no: '04', title: '推广与产品退市', desc: '3 篇正文 · 已完成评审' },
  ]},
  { no: '06', title: '产品数据与功能迭代', desc: '埋点、数据看板、A/B 实验与版本复盘', articles: 16, tables: 5, subtopics: [
    { no: '01', title: '数据埋点与指标体系', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: '数据看板与归因', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: 'A/B 与灰度实验', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: '版本复盘与功能迭代', desc: '4 篇正文 · 已完成评审' },
  ]},
  { no: '07', title: '客户成功与经营', desc: '实施交付、VOC、客诉、续费增购与客户健康度', articles: 20, tables: 6, subtopics: [
    { no: '01', title: '实施与交付管理', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: 'VOC 与反馈闭环', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '客诉定位与处理', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: '续费增购与流失预警', desc: '4 篇正文 · 已完成评审' },
    { no: '05', title: '客户经营健康度', desc: '4 篇正文 · 已完成评审' },
  ]},
  { no: '08', title: '方法论、工具与执行规范', desc: '方法论、SOP、模板清单、调研工具与决策留痕', articles: 19, tables: 7, subtopics: [
    { no: '01', title: '产品方法论', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: '产品经理执行 SOP', desc: '4 篇正文 · 已完成评审' },
    { no: '03', title: '模板与清单库', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: '调研与分析工具', desc: '4 篇正文 · 已完成评审' },
    { no: '05', title: '决策、流转与留痕规范', desc: '3 篇正文 · 已完成评审' },
  ]},
  { no: '09', title: '个人资产与成长', desc: '案例作品集、述职晋升、读书笔记与团队培养', articles: 14, tables: 4, subtopics: [
    { no: '01', title: '案例与作品集', desc: '4 篇正文 · 已完成评审' },
    { no: '02', title: '述职与晋升', desc: '3 篇正文 · 已完成评审' },
    { no: '03', title: '学习与读书笔记', desc: '4 篇正文 · 已完成评审' },
    { no: '04', title: '团队与人才培养', desc: '3 篇正文 · 已完成评审' },
  ]},
  { no: '10', title: '行业与垂直场景实践', desc: '泛 SaaS、电商、供应链、业财、风控与 AI 实践', articles: 18, tables: 6, subtopics: [
    { no: '01', title: '泛 SaaS 与通用工具', desc: '3 篇正文 · 已完成评审' },
    { no: '02', title: '电商与零售', desc: '3 篇正文 · 已完成评审' },
    { no: '03', title: '供应链与履约（WMS / TMS）', desc: '3 篇正文 · 已完成评审' },
    { no: '04', title: '企业服务与业财', desc: '3 篇正文 · 已完成评审' },
    { no: '05', title: '风控与合规', desc: '3 篇正文 · 已完成评审' },
    { no: '06', title: 'AI 产品与智能化实践', desc: '3 篇正文 · 已完成评审' },
  ]},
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
      { label: '待补充', count: 0, icon: 'layers', view: 'pending' },
      { label: '最近更新', count: 50, icon: 'clock', view: 'recent' },
    ],
  },
  {
    title: '知识库目录',
    items: [
      ...stages.map((s) => ({
        label: `${s.no} ${s.title}`,
        count: s.articles,
        icon: 'folder',
        view: `stage:${s.no}`,
      })),
    ],
  },
  {
    title: '知识库管理',
    items: [
      { label: '元信息与规范', count: 0, icon: 'layers', view: 'meta' },
      { label: '源料归档', count: 0, icon: 'layers', view: 'archive' },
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

// 解析专题描述里的篇数，如 "4 篇正文 · 已完成评审" → 4
function topicCount(desc) {
  const m = (desc || '').match(/(\d+)\s*篇/)
  return m ? parseInt(m[1], 10) : 4
}

// 获取某阶段下某专题的元信息（无则返回 null）
export function getStageTopic(stageNo, topicNo) {
  const stage = stages.find((s) => s.no === stageNo)
  if (!stage) return null
  const topic = stage.subtopics?.find((t) => t.no === topicNo)
  if (!topic) return null
  return { stage, topic, count: topicCount(topic.desc) }
}

// 生成专题下级页面的正文列表
export function getTopicArticles(stageNo, topicNo) {
  const info = getStageTopic(stageNo, topicNo)
  if (!info) return []
  const { stage, topic, count } = info
  const list = []
  for (let i = 0; i < count; i++) {
    list.push({
      id: `${stageNo}-${topicNo}-a${i + 1}`,
      title: `${topic.title} · ${ARTICLE_TOPICS[(i + Number(topicNo)) % ARTICLE_TOPICS.length]}`,
      category: '正文',
      group: `${stage.title} / ${topic.title}`,
      view: `article:${stageNo}:${topicNo}:${i + 1}`,
      updated: REL_TIME[(i + Number(topicNo) + 2) % REL_TIME.length],
    })
  }
  return list
}

// 生成正文详情的 mock 内容
export function getArticleDetail(stageNo, topicNo, articleIdx) {
  const info = getStageTopic(stageNo, topicNo)
  if (!info) return null
  const { stage, topic } = info
  const idx = Number(articleIdx)
  const title = `${topic.title} · ${ARTICLE_TOPICS[(idx + Number(topicNo)) % ARTICLE_TOPICS.length]}`
  return {
    id: `${stageNo}-${topicNo}-a${idx}`,
    title,
    stageTitle: stage.title,
    stageNo,
    topicTitle: topic.title,
    topicNo,
    updated: REL_TIME[(idx + Number(topicNo) + 2) % REL_TIME.length],
    readTime: `${3 + (idx % 5)} 分钟阅读`,
    summary: `本文围绕「${topic.title}」中的「${ARTICLE_TOPICS[(idx + Number(topicNo)) % ARTICLE_TOPICS.length]}」展开，系统梳理了核心方法论、实操步骤与常见坑点，帮助你在「${stage.title}」阶段快速落地。`,
    sections: [
      { heading: '背景与适用场景', body: `在「${stage.title}」阶段，团队常常面临需要快速产出「${topic.title}」相关结论的压力。本文聚焦「${ARTICLE_TOPICS[(idx + Number(topicNo)) % ARTICLE_TOPICS.length]}」这一关键问题，给出可复用的分析框架与执行清单。` },
      { heading: '核心方法', body: `第一步：明确目标与边界；第二步：收集一手与二手数据；第三步：套用分析框架得出结论；第四步：评审并沉淀到知识库。每一步都配套了对应的模板与检查清单，可直接使用。` },
      { heading: '实操步骤', body: `1. 对齐干系人预期；2. 按模板收集信息；3. 结构化输出结论；4. 邀请评审并修订；5. 归档到本专题下，形成可检索的知识资产。` },
      { heading: '常见问题与避坑', body: `常见坑包括：数据口径不一致、样本偏差、过早下结论、缺少评审环节。建议每次分析后做一次复盘，并把结论回填到本文对应的模板里。` },
    ],
  }
}

// 生成某阶段的配套表单（mock），含可下载的真实模板文件
export function getStageForms(stageNo) {
  const stage = stages.find((s) => s.no === stageNo)
  if (!stage || !stage.forms) return []
  return stage.forms.map((title, i) => {
    const fileName = REAL_TEMPLATES[title]
    const base = {
      id: `${stageNo}-f${i + 1}`,
      title,
      category: stage.title,
      type: '清单',
      updated: REL_TIME[i % REL_TIME.length],
      view: 'forms',
    }
    if (fileName) {
      return {
        ...base,
        fileName,
        fileType: fileTypeOf(fileName),
        filePath: `/assets/templates/${fileName}`,
        downloadable: true,
      }
    }
    return base
  })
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