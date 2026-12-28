// 帮助中心内容数据（全站统一帮助入口 /help 使用）
// 说明：
// - 线上数据以 kb_help_articles 表为准（管理员可编辑，保存后立即生效）
// - 本文件同时作为接口失败 / 表为空时的静态兜底，以及迁移 seed 的初始数据来源
// 字段说明：
// - modules[].id：模块标识，同时作为 /help?module=xxx 的路由参数
// - items[].steps：文字步骤（有序列表）
// - items[].image：截图，src 为空时页面展示「截图待补充」占位框
// - items[].video：短视频，预留 url / poster / duration / caption 字段；url 支持直链或嵌入链接，不做文件上传
// - items[].faqs：常见问题
export const HELP_MODULES = [
  {
    id: 'start',
    title: '新手入门 / 快速开始',
    desc: '第一次使用知识库时的最短上手路径。',
    items: [
      {
        id: 'start-workspace',
        title: '创建工作空间',
        steps: [
          '进入总览页，点击「新增知识库」或页面中的新手引导卡片。',
          '填写工作空间名称，系统会自动生成默认阶段目录。',
          '左上角可切换当前工作空间，切换后各页面数据随之刷新。',
        ],
        image: { src: '', alt: '创建工作空间截图', caption: '总览页新建工作空间入口' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: '还没有工作空间能直接用吗？', a: '可以。存入知识或使用 AI 助手时会引导一键创建默认结构。' },
          { q: '可以创建多个工作空间吗？', a: '可以，工作空间之间数据互相隔离，通过左上角切换。' },
        ],
      },
      {
        id: 'start-navigate',
        title: '页面导航与面包屑',
        steps: [
          '左侧栏可进入总览、手边表单、P0 必查等固定页面。',
          '在目录树中点击阶段 / 专题 / 文章逐级下钻。',
          '顶部面包屑显示当前层级，可点击上级返回对应目录。',
        ],
        image: { src: '', alt: '页面导航截图', caption: '左侧目录树与顶部面包屑' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: '为什么面包屑里显示「未命名节点」？', a: '该节点尚未填写名称，重命名后会显示真实名称。' },
        ],
      },
    ],
  },
  {
    id: 'catalog',
    title: '知识库目录与模板',
    desc: '阶段、专题、文章与高频模板的组织方式。',
    items: [
      {
        id: 'catalog-structure',
        title: '目录层级说明',
        steps: [
          '知识库按「阶段 → 专题 → 文章」组织内容。',
          '可在阶段 / 专题上使用「新增」按钮创建下级目录。',
          '目录名称可重命名，删除前请确认目录下没有需要保留的内容。',
        ],
        image: { src: '', alt: '目录层级截图', caption: '阶段 / 专题 / 文章三级目录' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: '目录名称支持修改吗？', a: '支持，在目录节点上打开更多菜单即可重命名。' },
        ],
      },
      {
        id: 'catalog-template',
        title: '使用高频模板',
        steps: [
          '进入「高频模板」页面查看已有模板。',
          '按需取用模板内容，再在对应专题下补充为文章。',
        ],
        image: { src: '', alt: '高频模板截图', caption: '高频模板列表' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [],
      },
    ],
  },
  {
    id: 'forms',
    title: '手边表单与上传',
    desc: '资源上传、自动归类与多附件管理。',
    items: [
      {
        id: 'forms-upload',
        title: '上传配套资源',
        steps: [
          '在知识库节点下点击上传，选择本地文件。',
          '上传前可勾选「P0 必查」，该资源会同步汇入 P0 自查清单。',
          '上传完成后资源会按业务场景自动归类到手边表单。',
          '同一篇文章可维护多个附件，在详情页附件区纵向查看与删除。',
        ],
        image: { src: '', alt: '上传资源截图', caption: '节点上传配套资源' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: '为什么表单没有分类？', a: '未识别到业务分类的资源统一归入「其他分类」，不会被丢弃。' },
          { q: '删除资源后能恢复吗？', a: '删除采用软删除，文件保留在存储中，可后续恢复。' },
        ],
      },
      {
        id: 'forms-preview',
        title: '在线预览与下载',
        steps: [
          '在资源列表点击条目即可打开预览。',
          '带原文件的附件走在线预览，纯文本 / 扩展建议直接展示正文。',
          '预览弹窗内可下载原文件；无文件的文本类型不显示下载。',
        ],
        image: { src: '', alt: '资源预览截图', caption: '附件在线预览弹窗' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [],
      },
    ],
  },
  {
    id: 'p0',
    title: 'P0 自查说明',
    desc: 'P0 必查标记与自查清单的处理方式。',
    items: [
      {
        id: 'p0-check',
        title: '处理「待自查」条目',
        steps: [
          '先处理「待自查」，确认原文或检查依据后再勾选。',
          '勾选后进度会随清单实时更新，顶部统计与侧边栏角标同步变化。',
          '可在清单中新增 / 编辑检查项，并将条目归入对应模块。',
        ],
        image: { src: '', alt: 'P0 自查截图', caption: 'P0 必查页自查清单' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: 'P0 标记在哪里设置？', a: '在文章详情或资源上传时开启 P0 开关，统一以 tags = P0 为准。' },
          { q: '归入模块会改动 P0 标记吗？', a: '不会，归入模块只调整自查清单里的归类关系。' },
        ],
      },
    ],
  },
  {
    id: 'ai',
    title: 'AI 助手（知识问答 / 图片识别）',
    desc: '小知对话面板的知识问答与图片识别能力。',
    items: [
      {
        id: 'ai-qa',
        title: '知识问答',
        steps: [
          '点击右下角机器人打开 AI 助手，默认在「知识问答」页签。',
          '输入问题后，助手会检索当前知识库并给出回答与来源卡片。',
          '点击来源卡片可跳转到对应文章 / 专题，附件来源可打开在线预览。',
          '回答较长时默认折叠，点击展开查看完整内容。',
        ],
        image: { src: '', alt: 'AI 知识问答截图', caption: '小知知识问答与来源卡片' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: '为什么提示未找到相关信息？', a: '当前知识库没有匹配内容，可补充文档或换个问法。' },
          { q: '扩展建议会被当成知识库事实引用吗？', a: '不会，扩展建议标注为非知识库内容，不参与事实引用。' },
        ],
      },
      {
        id: 'ai-image',
        title: '图片识别',
        steps: [
          '切换到「图片识别」页签并上传图片。',
          '助手会返回图片的精简识别概览，可展开查看完整识别内容。',
          '识别结果可存入知识库，选择保存内容包括提问与识别正文。',
        ],
        image: { src: '', alt: '图片识别截图', caption: '图片识别与存入弹窗' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [],
      },
    ],
  },
  {
    id: 'permissions',
    title: '用户管理与权限',
    desc: '管理员账号管理与登录权限说明。',
    items: [
      {
        id: 'permissions-users',
        title: '管理用户',
        steps: [
          '管理员进入「管理中心 → 用户管理」。',
          '可新增用户、重置密码、启用 / 停用用户。',
          '停用用户后其登录会话立即失效，需要重新启用才能登录。',
        ],
        image: { src: '', alt: '用户管理截图', caption: '管理中心用户管理列表' },
        video: { url: '', poster: '', duration: '', caption: '' },
        faqs: [
          { q: '普通用户能看到用户管理吗？', a: '不能，用户管理仅对管理员角色可见。' },
          { q: '可以自行注册账号吗？', a: '当前仅支持管理员预置账号，登录页不提供注册入口。' },
        ],
      },
    ],
  },
]

// 规范化单个条目，保证图片 / 视频 / FAQ / 步骤字段齐全
export function normalizeHelpItem(item = {}, fallbackId = '') {
  const it = item && typeof item === 'object' ? item : {}
  const img = it.image && typeof it.image === 'object' ? it.image : {}
  const vid = it.video && typeof it.video === 'object' ? it.video : {}
  return {
    id: String(it.id || fallbackId || `item-${Date.now()}`),
    title: String(it.title || ''),
    steps: Array.isArray(it.steps) ? it.steps.map((s) => String(s ?? '')) : [],
    image: { src: String(img.src || ''), alt: String(img.alt || ''), caption: String(img.caption || '') },
    video: {
      url: String(vid.url || ''),
      poster: String(vid.poster || vid.poster_url || ''),
      duration: String(vid.duration || ''),
      caption: String(vid.caption || ''),
    },
    faqs: Array.isArray(it.faqs)
      ? it.faqs.filter((f) => f && typeof f === 'object').map((f) => ({ q: String(f.q || ''), a: String(f.a || '') }))
      : [],
    sort: Number.isFinite(Number(it.sort)) ? Number(it.sort) : 0,
  }
}

// kb_help_articles 行 → 页面模块结构（与 HELP_MODULES 同形，附带 sortOrder / mediaUrl / isPublished 供保存沿用）
export function helpRowToModule(row) {
  const content = row?.content && typeof row.content === 'object' ? row.content : {}
  const items = Array.isArray(content.items)
    ? content.items
        .map((it, i) => normalizeHelpItem(it, `${row.module_key}-${i}`))
        .sort((a, b) => a.sort - b.sort)
    : []
  const posterUrl = String(row.poster_url || '').trim()
  // 模块级 poster_url 镜像首个条目封面，读取时优先于条目内旧字段
  if (posterUrl && items.length > 0) {
    items[0] = { ...items[0], video: { ...items[0].video, poster: posterUrl } }
  }
  return {
    id: String(row.module_key || ''),
    title: String(row.title || ''),
    desc: String(content.desc || ''),
    items,
    sortOrder: Number(row.sort_order) || 0,
    mediaUrl: String(row.media_url || ''),
    screenshotUrl: String(row.screenshot_url || ''),
    videoUrl: String(row.video_url || ''),
    posterUrl,
    videoCaption: String(row.video_caption || ''),
    videoDuration: String(row.video_duration || ''),
    isPublished: row.is_published !== false,
  }
}

// 服务端数据 → 页面模块列表；接口失败或返回为空时回退静态 HELP_MODULES
export function resolveHelpModules(rows) {
  if (Array.isArray(rows) && rows.length > 0) {
    return rows
      .map(helpRowToModule)
      .filter((m) => m.id && m.title)
      .sort((a, b) => a.sortOrder - b.sortOrder)
  }
  return HELP_MODULES.map((m, i) => ({
    ...m,
    items: (m.items || [])
      .map((it, idx) => normalizeHelpItem(it, `${m.id}-${idx}`))
      .sort((a, b) => a.sort - b.sort),
    sortOrder: i,
    mediaUrl: '',
    screenshotUrl: '',
    videoUrl: '',
    posterUrl: '',
    videoCaption: '',
    videoDuration: '',
    isPublished: true,
  }))
}

