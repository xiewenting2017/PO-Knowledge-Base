// ============ 行业知识库内置模板（MVP 常量配置，不建数据库表） ============
// 说明：
//   - 模板只描述「要初始化成什么样」，初始化时由 templateInit.js 写入现有业务表
//   - 模板产物均为普通数据（节点 is_system=false、P0 模块 isCustom=true），创建后可自由改名/增删/移动
//   - stages 对应 kb_tree_nodes（顶层节点 + children 子节点）；topics 对应 kb_topics（挂在所在节点下）
//   - categories 对应 kb_categories；p0Modules 对应 localStorage 中的 P0 自查模块与检查项

export const BLANK_TEMPLATE_ID = 'blank'
export const DEFAULT_TEMPLATE_ID = 'product-rd'

const PRODUCT_RD = {
  id: 'product-rd',
  name: '产品研发',
  badge: '推荐',
  description: '从需求到发布，沉淀团队的产品决策、技术方案与交付经验。',
  icon: '研',
  iconType: 'layers',
  color: '#2563eb',
  p0Enabled: true,
  checklistName: 'P0 必查',
  checklistMode: 'p0',
  isBlank: false,
  workspacePreset: {
    name: '产品研发知识库',
    description: '产品从战略规划到研发上线的完整知识体系',
    icon: '研',
    color: '#2563eb',
  },
  categories: [
    { name: '市场与战略类', description: '市场洞察、竞品分析与商业化战略', icon: '📊', color: '#eff6ff', sortOrder: 0 },
    { name: '需求与调研类', description: '需求采集、用户调研与竞品分析', icon: '🔍', color: '#eef2ff', sortOrder: 1 },
    { name: '规划与设计类', description: '产品规划、方案设计与原型规范', icon: '🧩', color: '#f0f9ff', sortOrder: 2 },
    { name: '研发与交付类', description: '研发协同、测试验收与发布上线', icon: '🛠️', color: '#ecfdf5', sortOrder: 3 },
    { name: '运营与商业化类', description: '数据运营、增长与客户成功', icon: '📈', color: '#fff7ed', sortOrder: 4 },
  ],
  stages: [
    {
      name: '战略定位与规划',
      description: '产品定位、路线图、商业模式与北极星指标的顶层规划',
      sortOrder: 0,
      topics: [{ title: '战略定位与规划总览', description: '本阶段目标、关键产出与评审要点', sortOrder: 0 }],
      children: [
        { name: '产品定位与价值主张', description: '目标客户、核心价值与差异化定位', sortOrder: 0 },
        { name: '产品路线图 Roadmap', description: '版本节奏、里程碑与资源规划', sortOrder: 1 },
        { name: '商业模式与定价', description: '收费模式、定价策略与成本结构', sortOrder: 2 },
      ],
    },
    {
      name: '市场分析与需求获取',
      description: '市场规模、客户研究与竞品替代方案的输入沉淀',
      sortOrder: 1,
      topics: [{ title: '市场分析与需求获取总览', description: '市场机会与需求来源的汇总入口', sortOrder: 0 }],
      children: [
        { name: '市场规模与行业趋势', description: '市场规模测算与行业趋势判断', sortOrder: 0 },
        { name: '客户研究与访谈', description: '客户画像、访谈记录与洞察沉淀', sortOrder: 1 },
        { name: '竞品与替代方案', description: '竞品分析、替代方案与差异化机会', sortOrder: 2 },
      ],
    },
    {
      name: '需求管理与定义',
      description: '需求收集、澄清拆解、优先级评估与 PRD 撰写',
      sortOrder: 2,
      topics: [{ title: '需求管理与定义总览', description: '需求池、优先级与 PRD 的汇总入口', sortOrder: 0 }],
      children: [
        { name: '需求收集与需求池', description: '多渠道需求收集与统一需求池管理', sortOrder: 0 },
        { name: '需求澄清与拆解', description: '需求澄清、场景拆解与范围确认', sortOrder: 1 },
        { name: '需求优先级评估', description: '价值、成本与紧急度的评估方法', sortOrder: 2 },
        { name: 'PRD、用户故事与验收', description: 'PRD 模板、用户故事与验收标准', sortOrder: 3 },
      ],
    },
    {
      name: '方案设计',
      description: '业务架构、功能权限、原型交互、数据建模与非功能性设计',
      sortOrder: 3,
      topics: [{ title: '方案设计总览', description: '方案评审与设计文档的汇总入口', sortOrder: 0 }],
      children: [
        { name: '业务架构与流程', description: '业务架构、核心流程与角色分工', sortOrder: 0 },
        { name: '功能与权限设计', description: '功能清单、权限模型与数据范围', sortOrder: 1 },
        { name: '原型与交互设计', description: '原型规范、交互说明与走查记录', sortOrder: 2 },
        { name: '数据埋点与建模', description: '数据模型、埋点方案与指标口径', sortOrder: 3 },
      ],
    },
    {
      name: '研发协同与交付',
      description: '需求评审、排期跟踪、联调验收与变更协同',
      sortOrder: 4,
      topics: [{ title: '研发协同与交付总览', description: '评审、排期与验收记录的汇总入口', sortOrder: 0 }],
      children: [
        { name: '需求与技术评审', description: '评审记录、技术方案与决策留痕', sortOrder: 0 },
        { name: '排期与风险跟踪', description: '迭代排期、依赖与风险跟踪', sortOrder: 1 },
        { name: '联调与 UAT 验收', description: '联调问题、UAT 用例与验收结论', sortOrder: 2 },
      ],
    },
    {
      name: '上线与推广',
      description: '发布检查、灰度发布、培训材料与退市策略',
      sortOrder: 5,
      topics: [{ title: '上线与推广总览', description: '上线检查与发布记录的汇总入口', sortOrder: 0 }],
      children: [
        { name: '发布前检查', description: '上线检查清单与回滚预案', sortOrder: 0 },
        { name: '灰度与正式发布', description: '灰度策略、发布节奏与监控', sortOrder: 1 },
        { name: '发布说明与培训', description: '发布说明、操作手册与培训材料', sortOrder: 2 },
      ],
    },
    {
      name: '数据与功能迭代',
      description: '埋点验证、数据看板、A/B 实验与版本复盘',
      sortOrder: 6,
      topics: [{ title: '数据与功能迭代总览', description: '数据复盘与迭代计划的汇总入口', sortOrder: 0 }],
      children: [
        { name: '数据埋点与指标体系', description: '埋点校验、指标体系与口径维护', sortOrder: 0 },
        { name: '数据看板与归因', description: '核心看板、异常分析与归因结论', sortOrder: 1 },
        { name: '版本复盘与功能迭代', description: '版本复盘、问题清单与迭代计划', sortOrder: 2 },
      ],
    },
  ],
  p0Modules: [
    {
      title: '需求评审与验收',
      desc: '需求进入研发前必须确认的关键检查项',
      items: [
        { title: '需求验收标准明确', desc: '每条需求都有可验证的验收标准' },
        { title: '优先级与范围已确认', desc: '本期范围与优先级已和业务方对齐' },
        { title: '相关方评审通过', desc: '业务、设计、研发评审结论已留痕' },
      ],
    },
    {
      title: '上线前检查',
      desc: '版本发布前必须确认的关键检查项',
      items: [
        { title: '回滚预案准备就绪', desc: '回滚步骤、负责人和触发条件明确' },
        { title: '数据兼容与迁移已验证', desc: '历史数据兼容、迁移与灰度验证完成' },
        { title: '监控与告警已配置', desc: '核心接口与业务指标监控已配置' },
      ],
    },
    {
      title: '数据安全与合规',
      desc: '数据使用与上线合规的关键检查项',
      items: [
        { title: '敏感数据权限已收敛', desc: '敏感字段访问权限与脱敏方案确认' },
        { title: '合规与隐私条款已确认', desc: '隐私政策、授权与合规要求已核对' },
      ],
    },
    {
      title: '客诉与应急',
      desc: '上线后客诉与突发问题的响应检查项',
      items: [
        { title: '客诉升级机制明确', desc: '客诉分级、升级路径与响应时限明确' },
        { title: '应急预案与联系人已同步', desc: '应急处理人与联系方式已同步到相关方' },
      ],
    },
  ],
}

const ECOMMERCE_OPS = {
  id: 'ecommerce-ops',
  name: '电商运营',
  badge: '行业',
  description: '串联选品、上架、营销与复盘，让运营流程和经验可复用。',
  icon: '商',
  iconType: 'bag',
  color: '#16a34a',
  p0Enabled: true,
  checklistName: '检查项',
  checklistMode: 'general',
  isBlank: false,
  workspacePreset: {
    name: '电商运营知识库',
    description: '电商从商品上架到大促复盘的全流程知识体系',
    icon: '商',
    color: '#ea580c',
  },
  categories: [
    { name: '商品管理', description: '商品规划、上架规范与供应商管理', icon: '📦', color: '#fff7ed', sortOrder: 0 },
    { name: '内容与流量', description: '店铺运营、搜索推荐与内容直播', icon: '📣', color: '#eff6ff', sortOrder: 1 },
    { name: '活动营销', description: '日常促销、大促策划与会员复购', icon: '🎯', color: '#fef3c7', sortOrder: 2 },
    { name: '订单履约', description: '订单处理、仓储发货与物流异常', icon: '🚚', color: '#ecfdf5', sortOrder: 3 },
    { name: '客服售后', description: '客服 SOP、评价口碑与投诉纠纷', icon: '💬', color: '#f5f3ff', sortOrder: 4 },
    { name: '数据分析', description: '经营看板、转化分析与财务结算', icon: '📊', color: '#f0f9ff', sortOrder: 5 },
    { name: '风控合规', description: '价格库存红线、平台规则与隐私合规', icon: '🛡️', color: '#fef2f2', sortOrder: 6 },
  ],
  stages: [
    {
      name: '商品与供应链',
      description: '商品规划、上架规范、供应商与库存管理',
      sortOrder: 0,
      topics: [{ title: '商品与供应链总览', description: '商品规划与供应链管理的汇总入口', sortOrder: 0 }],
      children: [
        { name: '商品规划与上架', description: '商品结构、上架流程与信息规范', sortOrder: 0 },
        { name: '供应商管理', description: '供应商准入、评估与合作管理', sortOrder: 1 },
        { name: '库存与调拨', description: '安全库存、补货与仓间调拨', sortOrder: 2 },
      ],
    },
    {
      name: '店铺与流量',
      description: '店铺基础运营、搜索推荐流量与内容直播运营',
      sortOrder: 1,
      topics: [{ title: '店铺与流量总览', description: '店铺运营与流量获取的汇总入口', sortOrder: 0 }],
      children: [
        { name: '店铺基础运营', description: '店铺装修、页面结构与基础设置', sortOrder: 0 },
        { name: '搜索与推荐流量', description: '关键词、搜索排名与推荐流量运营', sortOrder: 1 },
        { name: '内容与直播运营', description: '内容种草、短视频与直播脚本', sortOrder: 2 },
      ],
    },
    {
      name: '营销与活动',
      description: '日常促销、大促活动策划与会员复购运营',
      sortOrder: 2,
      topics: [{ title: '营销与活动总览', description: '活动策划与复盘记录的汇总入口', sortOrder: 0 }],
      children: [
        { name: '日常促销活动', description: '日常优惠、满减与组合玩法', sortOrder: 0 },
        { name: '大促活动策划', description: '大促节奏、货品规划与资源排期', sortOrder: 1 },
        { name: '会员与复购运营', description: '会员体系、私域触达与复购提升', sortOrder: 2 },
      ],
    },
    {
      name: '订单与履约',
      description: '订单处理、仓储发货与物流异常处理',
      sortOrder: 3,
      topics: [{ title: '订单与履约总览', description: '订单履约流程与异常的汇总入口', sortOrder: 0 }],
      children: [
        { name: '订单处理流程', description: '下单、支付、审核与异常订单处理', sortOrder: 0 },
        { name: '仓储发货管理', description: '拣货、打包、发货时效与 WMS 规范', sortOrder: 1 },
        { name: '物流与签收异常', description: '物流时效、丢件破损与签收异常', sortOrder: 2 },
      ],
    },
    {
      name: '客服与口碑',
      description: '客服 SOP、评价口碑与投诉纠纷处理',
      sortOrder: 4,
      topics: [{ title: '客服与口碑总览', description: '客服话术与口碑管理的汇总入口', sortOrder: 0 }],
      children: [
        { name: '客服 SOP 与话术', description: '常见问题话术、接待流程与质检', sortOrder: 0 },
        { name: '评价与口碑管理', description: '评价引导、差评处理与口碑维护', sortOrder: 1 },
        { name: '纠纷与投诉处理', description: '平台纠纷、投诉升级与赔付规范', sortOrder: 2 },
      ],
    },
    {
      name: '数据与经营',
      description: '经营看板、转化分析、人群运营与财务结算',
      sortOrder: 5,
      topics: [{ title: '数据与经营总览', description: '经营指标与复盘会议的汇总入口', sortOrder: 0 }],
      children: [
        { name: '经营日报与看板', description: '核心经营指标、日报模板与看板', sortOrder: 0 },
        { name: '转化与人群分析', description: '流量转化漏斗与人群分层分析', sortOrder: 1 },
        { name: '财务结算与对账', description: '平台结算、成本核算与对账流程', sortOrder: 2 },
      ],
    },
    {
      name: '风险与合规',
      description: '价格库存红线、平台规则与数据隐私合规',
      sortOrder: 6,
      topics: [{ title: '风险与合规总览', description: '平台规则与风险检查的汇总入口', sortOrder: 0 }],
      children: [
        { name: '价格与库存红线', description: '最低价、折扣与超卖风险控制', sortOrder: 0 },
        { name: '广告法与平台规则', description: '禁用词、宣传规范与平台处罚规则', sortOrder: 1 },
        { name: '数据与隐私合规', description: '用户数据授权、隐私政策与信息安全', sortOrder: 2 },
      ],
    },
  ],
  p0Modules: [
    {
      title: '商品上架检查',
      desc: '商品上架前必须确认的关键检查项',
      items: [
        { title: '标题与主图符合平台规范', desc: '标题关键词、主图尺寸与违禁词已检查' },
        { title: '价格与库存核对无误', desc: '售价、活动价与可售库存已核对' },
        { title: '类目与属性填写完整', desc: '类目选择与必填属性已完整准确' },
      ],
    },
    {
      title: '大促活动检查',
      desc: '大促上线前必须确认的关键检查项',
      items: [
        { title: '活动价格与库存已确认', desc: '活动价、库存与限购规则已确认' },
        { title: '优惠券与满减规则已校验', desc: '优惠叠加、门槛与有效期已校验' },
        { title: '客服话术与排班已就位', desc: '大促话术、应急口径与排班已同步' },
      ],
    },
    {
      title: '价格与库存红线',
      desc: '价格与库存操作的红线检查项',
      items: [
        { title: '最低价与折扣红线已确认', desc: '破价风险、最低价与折扣下限已确认' },
        { title: '超卖与缺货处理预案', desc: '超卖拦截、缺货通知与补货预案明确' },
      ],
    },
    {
      title: '售后与合规',
      desc: '售后处理与合规宣传的检查项',
      items: [
        { title: '退换货规则与时效明确', desc: '退换货条件、时效与运费规则明确' },
        { title: '广告禁用词已排查', desc: '详情页、标题与直播话术无违禁表述' },
        { title: '用户数据授权与隐私合规', desc: '用户信息使用范围与授权链路合规' },
      ],
    },
  ],
}

const BLANK = {
  id: BLANK_TEMPLATE_ID,
  name: '通用空白',
  badge: '空白',
  description: '不预置任何内容，从零搭建符合你团队习惯的知识结构。',
  icon: '空',
  iconType: 'doc',
  color: '#64748b',
  p0Enabled: false,
  checklistName: '检查项',
  checklistMode: 'general',
  isBlank: true,
  workspacePreset: {
    name: '我的知识库',
    description: '',
    icon: '知',
    color: '#2563eb',
  },
  categories: [],
  stages: [],
  p0Modules: [],
}

export const KB_TEMPLATES = [PRODUCT_RD, ECOMMERCE_OPS, BLANK]

export function getKbTemplate(id) {
  return KB_TEMPLATES.find((t) => t.id === id) || null
}

// 只有产品研发模板默认启用 P0 必查；电商运营、通用空白默认不启用
export function isTemplateP0Enabled(templateId) {
  const tpl = getKbTemplate(templateId)
  return !!(tpl && tpl.p0Enabled)
}

// 模板规模统计（用于卡片与预览区展示）
export function getTemplateStats(template) {
  if (!template) {
    return { stageCount: 0, childCount: 0, topicCount: 0, categoryCount: 0, p0ModuleCount: 0, p0ItemCount: 0 }
  }
  const stages = template.stages || []
  let childCount = 0
  let topicCount = 0
  stages.forEach((s) => {
    childCount += (s.children || []).length
    topicCount += (s.topics || []).length
    ;(s.children || []).forEach((c) => { topicCount += (c.topics || []).length })
  })
  const p0Modules = template.p0Modules || []
  return {
    stageCount: stages.length,
    childCount,
    topicCount,
    categoryCount: (template.categories || []).length,
    p0ModuleCount: p0Modules.length,
    p0ItemCount: p0Modules.reduce((sum, m) => sum + (m.items || []).length, 0),
  }
}
