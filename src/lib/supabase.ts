/**
 * Supabase 客户端初始化 + 数据访问封装
 * ------------------------------------------------------------
 *  建表 SQL（在 Supabase 控制台 → SQL Editor 中执行一次）：
 *
 *  -- 正文表
 *  create table articles (
 *    id          uuid primary key default gen_random_uuid(),
 *    title       text not null,
 *    subtitle    text,
 *    content     text,
 *    stage_no    text,
 *    topic_no    text,
 *    image_url   text,
 *    created_at   timestamptz default now(),
 *    updated_at   timestamptz default now()
 *  );
 *
 *  -- 正文附件表
 *  create table article_attachments (
 *    id          uuid primary key default gen_random_uuid(),
 *    article_id  uuid not null references articles(id) on delete cascade,
 *    file_name   text not null,
 *    file_url    text not null,
 *    file_type   text,
 *    object_path text not null,
 *    created_at   timestamptz default now()
 *  );
 *  create index idx_article_attachments_article on article_attachments(article_id);
 *
 *  -- 通用条目表：待补充 / 元信息与规范 / 源料归档 三个新页面共用
 *  -- entry_type 取值：pending / meta / archive
 *  create table kb_entries (
 *    id          uuid primary key default gen_random_uuid(),
 *    entry_type  text not null,
 *    title       text not null,
 *    content     text,
 *    link_url    text,
 *    created_at   timestamptz default now(),
 *    updated_at   timestamptz default now()
 *  );
 *  create index idx_kb_entries_type on kb_entries(entry_type, updated_at desc);
 *
 *  -- 左侧知识目录树节点（支持新增/编辑/删除/拖拽排序）
 *  -- parent_id 为 null 表示顶级节点；is_deleted=true 表示进回收站
 *  create table kb_tree_nodes (
 *    id          uuid primary key default gen_random_uuid(),
 *    parent_id   uuid references kb_tree_nodes(id) on delete cascade,
 *    name        text not null,
 *    node_type   text not null default 'dir',   -- dir / doc / form
 *    sort_order  int not null default 0,
 *    is_system   boolean not null default false,  -- 系统锁定节点（00-10 阶段）
 *    is_deleted  boolean not null default false,  -- 软删除（回收站）
 *    deleted_at  timestamptz,
 *    created_at  timestamptz default now(),
 *    updated_at  timestamptz default now()
 *  );
 *  create index idx_kb_tree_parent on kb_tree_nodes(parent_id, sort_order);
 *  create index idx_kb_tree_alive on kb_tree_nodes(is_deleted, parent_id);
 *
 *  -- 放开 anon 读写（未做登录，先保证能用；如需收窄请在 RLS 中自行配置）
 *  alter table articles enable row level security;
 *  alter table article_attachments enable row level security;
 *  alter table kb_entries enable row level security;
 *  alter table kb_tree_nodes enable row level security;
 *  create policy "anon all" on articles for all using (true) with check (true);
 *  create policy "anon all" on article_attachments for all using (true) with check (true);
 *  create policy "anon all" on kb_entries for all using (true) with check (true);
 *  create policy "anon all" on kb_tree_nodes for all using (true) with check (true);
 *
 *  -- ============================================================
 *  -- Storage 权限 SQL（bucket 名：attachments，anon 读写）
 *  -- 在 SQL Editor 整段执行即可，不用去 Storage UI 里手工点：
 *  -- ============================================================
 *
 *  -- 1) 开启 storage.objects 的 RLS（没开的话 policy 不生效）
 *  alter table storage.objects enable row level security;
 *
 *  -- 2) 已存在同名旧 policy 时先删掉，避免重复执行报错
 *  drop policy if exists "anon read attachments" on storage.objects;
 *  drop policy if exists "anon insert attachments" on storage.objects;
 *  drop policy if exists "anon update attachments" on storage.objects;
 *  drop policy if exists "anon delete attachments" on storage.objects;
 *
 *  -- 3) 读：允许匿名读取 attachments bucket 下的所有文件（Public bucket 也依赖这条 policy）
 *  create policy "anon read attachments" on storage.objects
 *    for select to anon
 *    using (bucket_id = 'attachments');
 *
 *  -- 4) 写：允许匿名上传到 images/、uploads/、attachments/ 三个子目录
 *  --    （前端约定的 object_path 前缀，和 src/App.jsx 里 uploadFile 调用保持一致）
 *  create policy "anon insert attachments" on storage.objects
 *    for insert to anon
 *    with check (
 *      bucket_id = 'attachments'
 *      and (
 *        name like 'images/%'
 *        or name like 'uploads/%'
 *        or name like 'attachments/%'
 *      )
 *    );
 *
 *  -- 5) 更新（覆盖同名文件）
 *  create policy "anon update attachments" on storage.objects
 *    for update to anon
 *    using (bucket_id = 'attachments')
 *    with check (bucket_id = 'attachments');
 *
 *  -- 6) 删除（删除正文/附件时同步清 Storage）
 *  create policy "anon delete attachments" on storage.objects
 *    for delete to anon
 *    using (bucket_id = 'attachments');
 *
 *  Bucket：控制台 → Storage → New bucket，名称填 attachments，勾选 Public。
 * ------------------------------------------------------------
 */
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
// 使用 Supabase 新密钥体系的变量名（sb_publishable_... 开头）
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
export const BUCKET_NAME = import.meta.env.VITE_SUPABASE_BUCKET?.trim() || 'attachments'

// 配置是否完整（未填密钥时导出一个带提示的状态，便于 UI 弹 Toast）
export const isSupabaseConfigured = Boolean(url && publishableKey)

// ---- 请求层熔断（底层兜底，杜绝「后台休眠 → fetch 挂起 → Loading 永不复位」死锁） ----
// Supabase 所有请求底层都经过这份 fetch：
//   1) 8s 超时自动 abort（超时熔断，promise 必然 settled，外层 finally 才能复位 Loading）
//   2) 登记到 activeRequests，供切后台统一 abortAllRequests() 主动中断在途请求
const REQUEST_TIMEOUT_MS = 8000
const activeRequests = new Set()

/** 主动中止当前所有在途请求（document 切后台时调用，避免旧请求挂起假死） */
export function abortAllRequests() {
  for (const ctrl of activeRequests) {
    try { ctrl.abort() } catch {}
  }
  activeRequests.clear()
}

/** 包装原生 fetch：注入 AbortController + 8s 超时；上游若传了 signal 则一并联动。 */
function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController()
  const upstream = init.signal
  const onUpstreamAbort = () => controller.abort()
  if (upstream) {
    if (upstream.aborted) controller.abort()
    else upstream.addEventListener('abort', onUpstreamAbort, { once: true })
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  activeRequests.add(controller)
  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer)
    activeRequests.delete(controller)
    if (upstream) upstream.removeEventListener('abort', onUpstreamAbort)
  })
}

export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey, { global: { fetch: fetchWithTimeout } })
  : null

// ============ 多端知识库平台（B端 / C端 / 小程序端） ============
// 由 App.jsx 在 currentPlatform 变化时调用 setPlatform() 注入。
// 所有查询自动加 .eq('platform', currentPlatform)，所有插入自动写入 platform。
let currentPlatform = 'B端'
export function setPlatform(p) {
  currentPlatform = p || 'B端'
}
export function getPlatform() {
  return currentPlatform
}

// 判断错误是否为「列不存在」（platform 列尚未加时 PGRST204）
export function isColumnNotExistError(err) {
  return /column .*does not exist|PGRST204/i.test(err?.message || '')
}

// 通用：先按 platform 查询，如果 platform 列不存在则降级为不带 platform 重试。
// qBuilder: (withPlatform: boolean) => PostgrestFilterBuilder
export async function queryWithPlatformFallback(qBuilder) {
  let { data, error } = await qBuilder(true)
  if (error && isColumnNotExistError(error)) {
    // platform 列不存在 → 降级不带 platform
    const retry = await qBuilder(false)
    data = retry.data
    error = retry.error
  }
  return { data, error }
}

// 统一错误文案：把 Supabase / 网络异常转成友好中文
function friendlyError(err, fallback = '操作失败') {
  if (!isSupabaseConfigured) {
    return '尚未配置 Supabase：请在项目根目录 .env 中填写 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY'
  }
  const msg = err?.message || err?.error_description || ''
  if (/fetch failed|Failed to fetch|NetworkError|Network Error/i.test(msg)) {
    return '网络请求失败，请检查网络连接后重试'
  }
  // 仅当 HTTP 状态码明确是 401/403 且消息里有 "JWT"/"api key"/"invalid (token|api key)" 等明确认证措辞时，才提示密钥问题
  // 避免误把 "primary key"、"foreign key"、"Row Level Security" 等无关报错归类成密钥问题
  if (
    (err?.status === 401 || err?.status === 403) &&
    /\b(JWT|api key|invalid token|invalid api key|invalid character|malformed)\b/i.test(msg)
  ) {
    return 'Supabase 密钥无效或未填写正确，请检查 .env 中的 VITE_SUPABASE_PUBLISHABLE_KEY'
  }
  return `${fallback}：${msg || '未知错误'}`
}

// ============ Auth（Supabase Authentication） ============

// 把 Supabase Auth 错误转成友好中文
function friendlyAuthError(err) {
  const msg = err?.message || ''
  if (/already registered|already been registered/i.test(msg)) return '该邮箱已被注册，请直接登录'
  if (/password should be at least|at least \d+ characters|must be at least \d+ characters/i.test(msg)) return '密码太短，至少需要 6 个字符'
  if (/invalid login credentials/i.test(msg)) return '邮箱或密码错误'
  if (/email not confirmed|not confirmed/i.test(msg)) return '邮箱尚未验证，请先查收验证邮件'
  if (/rate limit|too many requests/i.test(msg)) return '操作过于频繁，请稍后再试'
  if (/valid email|invalid email|Invalid email/i.test(msg)) return '请输入有效的邮箱地址'
  return `认证失败：${msg || '未知错误'}`
}

/** 注册：把「称呼」写入 options.data */
export async function signUpUser(email, password, name) {
  if (!supabase) throw new Error(friendlyError(null, '注册失败'))
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  })
  if (error) throw new Error(friendlyAuthError(error))
  return data
}

/** 登录 */
export async function signInUser(email, password) {
  if (!supabase) throw new Error(friendlyError(null, '登录失败'))
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(friendlyAuthError(error))
  return data
}

/** 退出登录 */
export async function signOutUser() {
  if (!supabase) throw new Error(friendlyError(null, '退出失败'))
  const { error } = await supabase.auth.signOut()
  if (error) throw new Error(friendlyAuthError(error))
}

/** 读取当前会话（无会话返回 null） */
export async function getCurrentSession() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session
}

/** 监听登录状态变化 */
export function onAuthStateChange(cb) {
  if (!supabase) return { data: { subscription: { unsubscribe: () => {} } } }
  return supabase.auth.onAuthStateChange(cb)
}

/** 发送「重置密码」邮件（忘记密码） */
export async function resetPasswordForEmail(email) {
  if (!supabase) throw new Error(friendlyError(null, '发送失败'))
  const { error } = await supabase.auth.resetPasswordForEmail(email)
  if (error) throw new Error(friendlyAuthError(error))
}

/** 更新当前登录用户资料（如「称呼」name），返回更新后的 user */
export async function updateUserProfile({ name }) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const { data, error } = await supabase.auth.updateUser({ data: { name } })
  if (error) throw new Error(friendlyAuthError(error))
  return data.user
}

/** 获取当前登录用户 id（用于数据隔离：查询过滤 / 插入归属；未登录返回 null） */
export async function getCurrentUserId() {
  if (!supabase) return null
  try {
    const { data } = await supabase.auth.getUser()
    return data?.user?.id ?? null
  } catch {
    return null
  }
}

// ============ Storage ============

/** 上传文件到 attachments bucket，返回 { url, path } */
export async function uploadFile(path, file) {
  if (!supabase) throw new Error(friendlyError(null, '上传失败'))
  const { error } = await supabase.storage.from(BUCKET_NAME).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  })
  if (error) throw new Error(friendlyError(error, '上传失败'))
  const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path)
  return { url: data.publicUrl, path }
}

/** 删除 bucket 中的对象。返回 { ok, error }，让调用方能判断 Storage 文件是否真的删掉了 */
export async function removeFile(path) {
  if (!supabase) return { ok: false, error: 'Supabase 未初始化' }
  if (!path) return { ok: false, error: '缺少 storage path' }
  const { error } = await supabase.storage.from(BUCKET_NAME).remove([path])
  if (error) {
    console.warn('[removeFile] failed:', error.message, 'path=', path)
    return { ok: false, error: error.message }
  }
  return { ok: true, error: null }
}

// ============ articles ============

/** 拉取某专题下的正文列表 */
export async function fetchArticles(stageNo, topicNo) {
  if (!supabase) throw new Error(friendlyError(null, '加载失败'))
  const uid = await getCurrentUserId()
  if (!uid) return []
  let q = supabase
    .from('articles')
    .select('*')
    .eq('user_id', uid)
    .order('updated_at', { ascending: false })
  if (stageNo !== undefined) q = q.eq('stage_no', stageNo)
  if (topicNo !== undefined) q = q.eq('topic_no', topicNo)
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error, '加载正文失败'))
  return data || []
}

/** 新增正文 */
export async function insertArticle(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('articles')
    .insert({ ...payload, user_id: uid })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增正文失败'))
  return data
}

/** 更新正文 */
export async function updateArticle(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('articles')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新正文失败'))
  return data
}

/** 删除正文（连带删除其 Storage 附件） */
export async function deleteArticle(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  // 先取附件路径
  try {
    const { data: atts } = await supabase
      .from('article_attachments')
      .select('object_path')
      .eq('article_id', id)
      .eq('user_id', uid)
    if (atts?.length) {
      await supabase.storage.from(BUCKET_NAME).remove(atts.map((a) => a.object_path))
    }
  } catch { /* 忽略 */ }
  const { error } = await supabase.from('articles').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除正文失败'))
}

// ============ article_attachments ============

/** 拉取某正文的附件列表 */
export async function fetchAttachments(articleId) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await supabase
    .from('article_attachments')
    .select('*')
    .eq('article_id', articleId)
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 写入一条附件记录 */
export async function insertAttachment(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存附件失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('article_attachments')
    .insert({ ...payload, user_id: uid })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '保存附件失败'))
  return data
}

/** 删除附件（含 Storage 文件） */
export async function deleteAttachment(id, objectPath) {
  if (!supabase) return
  const uid = await getCurrentUserId()
  if (!uid) return
  if (objectPath) await removeFile(objectPath)
  await supabase.from('article_attachments').delete().eq('id', id).eq('user_id', uid)
}

// ============ kb_entries（待补充 / 元信息 / 源料归档） ============

/** 拉取某一类条目（entryType: 'pending' | 'meta' | 'archive'） */
export async function fetchKbEntries(entryType) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  const { data, error } = await supabase
    .from('kb_entries')
    .select('*')
    .eq('entry_type', entryType)
    .eq('user_id', uid)
    .order('updated_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 新增一条条目 */
export async function insertKbEntry(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('kb_entries')
    .insert({ ...payload, user_id: uid })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增失败'))
  return data
}

/** 更新一条条目 */
export async function updateKbEntry(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('kb_entries')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新失败'))
  return data
}

/** 删除一条条目 */
export async function deleteKbEntry(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await supabase.from('kb_entries').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除失败'))
}

// ============ kb_tree_nodes（左侧知识目录树） ============

/** 拉取所有未删除的树节点 */
export async function fetchTreeNodes(platform = currentPlatform) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []

  // 严格按 platform 过滤。禁止"0 条就降级不按 platform"——
  // 那会把其他端（如 B端）的全套目录泄露到新端（如小程序端），破坏隔离。
  let { data, error } = await supabase
    .from('kb_tree_nodes')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', platform)
    .eq('is_deleted', false)
    .order('sort_order', { ascending: true })

  // platform 列不存在 → 降级不按 platform（仅在建表迁移早期用，一次性）
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_tree_nodes')
      .select('*')
      .eq('user_id', uid)
      .eq('is_deleted', false)
      .order('sort_order', { ascending: true })
    data = retry.data
    error = retry.error
  }

  if (error) return []
  return data || []
}

/** 拉取回收站中的节点 */
export async function fetchDeletedNodes() {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  let { data, error } = await supabase
    .from('kb_tree_nodes')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('is_deleted', true)
    .order('deleted_at', { ascending: false })
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_tree_nodes')
      .select('*')
      .eq('user_id', uid)
      .eq('is_deleted', true)
      .order('deleted_at', { ascending: false })
    data = retry.data
    error = retry.error
  }
  if (error) return []
  return data || []
}

/** 新增节点 */
export async function insertTreeNode(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  let { data, error } = await supabase
    .from('kb_tree_nodes')
    .insert({ ...payload, platform: currentPlatform, user_id: uid })
    .select()
    .single()
  // 容错：platform 列尚未加时降级为不带该字段
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_tree_nodes')
      .insert({ ...payload, user_id: uid })
      .select()
      .single()
    data = retry.data
    error = retry.error
  }
  if (error) throw new Error(friendlyError(error, '新增节点失败'))
  return data
}

/** 更新节点（重命名 / 改父 / 改顺序） */
export async function updateTreeNode(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新节点失败'))
  return data
}

/** 软删除（进回收站）：把节点及其所有后代 is_deleted 置 true */
export async function softDeleteTreeNode(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  // 先递归找出所有后代节点 id
  const allNodes = await fetchTreeNodes()
  const toDelete = new Set([id])
  let changed = true
  while (changed) {
    changed = false
    for (const n of allNodes) {
      if (n.parent_id && toDelete.has(n.parent_id) && !toDelete.has(n.id)) {
        toDelete.add(n.id)
        changed = true
      }
    }
  }
  const { error } = await supabase
    .from('kb_tree_nodes')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .in('id', [...toDelete])
    .eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除节点失败'))
}

/** 回收站恢复 */
export async function restoreTreeNode(id) {
  if (!supabase) throw new Error(friendlyError(null, '恢复失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await supabase
    .from('kb_tree_nodes')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', id)
    .eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '恢复节点失败'))
}

/** 彻底删除（回收站里用）
 * 强校验：只有当 is_deleted=true 时才执行 DELETE，防止误删正常节点。
 */
export async function purgeTreeNode(id) {
  if (!supabase) return
  const uid = await getCurrentUserId()
  if (!uid) return
  // 强校验：先查这条记录是否真的处于已删除状态
  const { data: record, error: fetchErr } = await supabase
    .from('kb_tree_nodes')
    .select('id, is_deleted')
    .eq('id', id)
    .eq('user_id', uid)
    .single()
  if (fetchErr || !record) {
    console.warn('[kb_tree_nodes purge] 记录不存在或查询失败，已跳过：', fetchErr?.message)
    return
  }
  if (record.is_deleted !== true) {
    console.warn('[kb_tree_nodes purge] 记录未处于已删除状态（is_deleted != true），已阻止彻底删除')
    return
  }
  // 校验通过：附加 is_deleted=true 条件做双重保险
  const { error } = await supabase
    .from('kb_tree_nodes')
    .delete()
    .eq('id', id)
    .eq('is_deleted', true)
    .eq('user_id', uid)
  if (error) console.warn('[kb_tree_nodes purge]', error.message)
}

// ============ kb_articles（富文本文章） ============

/** 按文章 id 拉取单条文章 */
export async function fetchArticleById(id) {
  if (!supabase) throw new Error(friendlyError(null, '加载失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  let { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('id', id)
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .single()
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_articles')
      .select('*')
      .eq('id', id)
      .eq('user_id', uid)
      .single()
    data = retry.data
    error = retry.error
  }
  if (error) throw new Error(friendlyError(error, '加载文章失败'))
  return data
}

/** 按专题 id 拉取文章列表 */
export async function fetchArticlesByTopic(topicId) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  let q = supabase
    .from('kb_articles')
    .select('id, title, summary, tags, word_count, updated_at')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .order('updated_at', { ascending: false })
  if (topicId) q = q.eq('topic_id', topicId)
  let { data, error } = await q
  // 容错：platform 列尚未加时降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    let q2 = supabase
      .from('kb_articles')
      .select('id, title, summary, tags, word_count, updated_at')
      .eq('user_id', uid)
      .order('updated_at', { ascending: false })
    if (topicId) q2 = q2.eq('topic_id', topicId)
    const retry = await q2
    data = retry.data
    error = retry.error
  }
  if (error) return []
  return data || []
}

/**
 * 把前端的驼峰字段映射成 kb_articles 表的蛇形列名，
 * 同时直接透传已经是蛇形的字段（兼容旧调用方）。
 */
function mapKbArticlePayload(payload) {
  if (!payload) return {}
  const out = {}
  // 驼峰 → 蛇形
  if (payload.topicId !== undefined)     out.topic_id     = payload.topicId
  if (payload.wordCount !== undefined)   out.word_count   = payload.wordCount
  if (payload.attachmentPath !== undefined) out.attachment_path = payload.attachmentPath
  if (payload.attachmentUrl !== undefined)  out.attachment_url  = payload.attachmentUrl
  if (payload.attachmentName !== undefined) out.attachment_name = payload.attachmentName
  // 蛇形直接透传
  const passthrough = [
    'title', 'summary', 'content', 'tags',
    'topic_id', 'word_count',
    'attachment_path', 'attachment_url', 'attachment_name',
  ]
  for (const k of passthrough) {
    if (payload[k] !== undefined) out[k] = payload[k]
  }
  return out
}

/** 新增文章 */
export async function insertKbArticle(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const row = mapKbArticlePayload(payload)
  let { data, error } = await supabase
    .from('kb_articles')
    .insert({ ...row, platform: currentPlatform, user_id: uid, updated_at: new Date().toISOString() })
    .select()
    .single()
  // 老表没有 attachment_* 列 → 降级：去掉附件字段再插一次
  if (error && /attachment_(path|url|name)/i.test(error.message || '')) {
    const slim = { ...row, platform: currentPlatform, user_id: uid }
    delete slim.attachment_path
    delete slim.attachment_url
    delete slim.attachment_name
    ;({ data, error } = await supabase
      .from('kb_articles')
      .insert({ ...slim, updated_at: new Date().toISOString() })
      .select()
      .single())
  }
  // 老表没有 platform 列 → 再降级一次
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message || '')) {
    const slim = { ...row, user_id: uid }
    delete slim.platform
    ;({ data, error } = await supabase
      .from('kb_articles')
      .insert({ ...slim, updated_at: new Date().toISOString() })
      .select()
      .single())
  }
  if (error) throw new Error(friendlyError(error, '新增文章失败'))
  return data
}

/** 更新文章（标题 / 摘要 / 富文本 / 标签 / 字数） */
export async function updateKbArticle(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const row = mapKbArticlePayload(payload)
  let { data, error } = await supabase
    .from('kb_articles')
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  // 老表没有 attachment_* 列 → 降级：去掉附件字段再 update 一次
  if (error && /attachment_(path|url|name)/i.test(error.message || '')) {
    const slim = { ...row }
    delete slim.attachment_path
    delete slim.attachment_url
    delete slim.attachment_name
    ;({ data, error } = await supabase
      .from('kb_articles')
      .update({ ...slim, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', uid)
      .select()
      .single())
  }
  if (error) throw new Error(friendlyError(error, '更新文章失败'))
  return data
}

/** 删除文章 */
export async function deleteKbArticle(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await supabase.from('kb_articles').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除文章失败'))
}

/** 工具：从 HTML 中提取纯文本并计算字数（中文按字符计，英文按词计取折中：字符数） */
export function htmlToPlainText(html) {
  if (!html) return ''
  // 去掉 HTML 标签 + 解码常见实体
  const text = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
  return text.replace(/\s+/g, ' ').trim()
}

/** 估算阅读时间：按 300 字/分钟 */
export function estimateReadTime(wordCount) {
  if (!wordCount || wordCount <= 0) return '1 分钟阅读'
  const minutes = Math.max(1, Math.round(wordCount / 300))
  return `${minutes} 分钟阅读`
}

// ============================================================
// 配套资源（kb_stage_resources）
// ============================================================

/** 按节点 ID 查询配套资源列表（只取未删除的）
 * 容错：如果 is_deleted 列尚未在数据库中创建，降级为不带该条件查询
 */
export async function fetchStageResources(nodeId) {
  if (!supabase || !nodeId) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  // 优先用带 is_deleted 过滤的查询
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('stage_no', nodeId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
  // 如果 is_deleted 列不存在（PGRST204），降级为不带该条件
  if (error && /column .*is_deleted.* does not exist|PGRST204/i.test(error.message)) {
    console.warn('[fetchStageResources] is_deleted 列不存在，降级查询（请运行迁移 SQL）')
    const fallback = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('user_id', uid)
      .eq('platform', currentPlatform)
      .eq('stage_no', nodeId)
      .order('created_at', { ascending: false })
    data = fallback.data
    error = fallback.error
  }
  // 如果 platform 列不存在，最终降级为不带 platform
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('user_id', uid)
      .eq('stage_no', nodeId)
      .order('created_at', { ascending: false })
    data = retry.data
    error = retry.error
  }
  if (error) return []
  return data ?? []
}

/** 查询所有节点上传的配套资源（用于在手边表单页全局展示，只取未删除的）
 * 容错：如果 is_deleted 列尚未在数据库中创建，降级为不带该条件查询
 */
export async function fetchAllStageResources() {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  // 优先用带 is_deleted 过滤的查询
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
  // 如果 is_deleted 列不存在（PGRST204），降级为不带该条件
  if (error && /column .*is_deleted.* does not exist|PGRST204/i.test(error.message)) {
    console.warn('[fetchAllStageResources] is_deleted 列不存在，降级查询（请运行迁移 SQL）')
    const fallback = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('user_id', uid)
      .eq('platform', currentPlatform)
      .order('created_at', { ascending: false })
    data = fallback.data
    error = fallback.error
  }
  // 如果 platform 列不存在，最终降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
    data = retry.data
    error = retry.error
  }
  if (error) return []
  return data ?? []
}

/** 查询所有已删除的配套资源（用于回收站展示）
 * 容错：如果 deleted_at 列不存在，按 created_at 排序
 */
export async function fetchDeletedStageResources() {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  // 优先按 deleted_at 排序
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('is_deleted', true)
    .order('deleted_at', { ascending: false })
  // 如果 deleted_at 列不存在，降级为按 created_at 排序
  if (error && /column .*deleted_at.* does not exist|Could not find the 'deleted_at'/i.test(error.message)) {
    console.warn('[fetchDeletedStageResources] deleted_at 列不存在，降级为按 created_at 排序')
    const fallback = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('user_id', uid)
      .eq('platform', currentPlatform)
      .eq('is_deleted', true)
      .order('created_at', { ascending: false })
    data = fallback.data
    error = fallback.error
  }
  // 如果 platform 列不存在，最终降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_stage_resources')
      .select('*')
      .eq('user_id', uid)
      .eq('is_deleted', true)
      .order('created_at', { ascending: false })
    data = retry.data
    error = retry.error
  }
  if (error) {
    console.warn('[fetchDeletedStageResources] 查询失败：', error.message)
    return []
  }
  return data ?? []
}

/** 新增配套资源
 * 容错：如果新列（file_url / storage_path / category / is_deleted）尚未在数据库中创建，
 * 降级为只插入核心字段（stage_no / name / file_name / file_type / size），避免上传失败。
 */
export async function insertStageResource(payload) {
  if (!supabase) throw new Error(friendlyError(null, '上传失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  // 优先完整插入
  let { data, error } = await supabase
    .from('kb_stage_resources')
    .insert({
      platform: currentPlatform,
      user_id: uid,
      stage_no: payload.nodeId,
      name: payload.name,
      file_name: payload.fileName,
      file_type: payload.fileType,
      size: payload.size,
      file_url: payload.fileUrl || null,
      storage_path: payload.storagePath || null,
      category: payload.category || '其他分类',
    })
    .select()
    .single()
  // 如果是因为列不存在（PGRST204），降级为只插入核心字段
  if (error && /column .*(file_url|storage_path|category).* does not exist|PGRST204/i.test(error.message)) {
    console.warn('[insertStageResource] 新列不存在，降级为核心字段插入（请运行迁移 SQL）')
    const fallback = await supabase
      .from('kb_stage_resources')
      .insert({
        platform: currentPlatform,
        user_id: uid,
        stage_no: payload.nodeId,
        name: payload.name,
        file_name: payload.fileName,
        file_type: payload.fileType,
        size: payload.size,
      })
      .select()
      .single()
    data = fallback.data
    error = fallback.error
  }
  // 如果 platform 列不存在，最终降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_stage_resources')
      .insert({
        user_id: uid,
        stage_no: payload.nodeId,
        name: payload.name,
        file_name: payload.fileName,
        file_type: payload.fileType,
        size: payload.size,
      })
      .select()
      .single()
    data = retry.data
    error = retry.error
  }
  if (error) throw new Error(friendlyError(error, '上传资源失败'))
  return data
}

/** 软删除配套资源（只改 DB 标记，不删 Storage 文件）
 * 容错：如果 deleted_at 列不存在，只更新 is_deleted（不设置 deleted_at）
 */
export async function softDeleteStageResource(id) {
  if (!supabase || !id) return { ok: false, error: 'Supabase 未初始化' }
  const uid = await getCurrentUserId()
  if (!uid) return { ok: false, error: '登录已过期，请重新登录' }

  // 优先完整软删除（is_deleted + deleted_at）
  let { error } = await supabase
    .from('kb_stage_resources')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', uid)

  // 如果 deleted_at 列不存在，降级为只更新 is_deleted
  if (error && /column .*deleted_at.* does not exist|Could not find the 'deleted_at'/i.test(error.message)) {
    console.warn('[softDeleteStageResource] deleted_at 列不存在，降级为只更新 is_deleted')
    const fallback = await supabase
      .from('kb_stage_resources')
      .update({ is_deleted: true })
      .eq('id', id)
      .eq('user_id', uid)
    if (fallback.error) {
      console.warn('[softDeleteStageResource fallback is_deleted only]', fallback.error.message)
      return { ok: false, error: fallback.error.message }
    }
    return { ok: true, mode: 'soft' }
  }

  // 如果是 is_deleted 列不存在 → 明确报错，绝不默默物理删除
  if (error && /column .*is_deleted.* does not exist|Could not find the 'is_deleted'/i.test(error.message)) {
    console.error('[softDeleteStageResource] is_deleted 列不存在，请先执行数据库迁移 SQL')
    return {
      ok: false,
      error: '数据库缺少 is_deleted 列，无法软删除。请先在 Supabase SQL Editor 执行迁移 SQL',
    }
  }

  if (error) {
    console.warn('[kb_stage_resources softDelete]', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true, mode: 'soft' }
}

/** 恢复配套资源（从回收站恢复）
 * 容错：如果 deleted_at 列不存在，只更新 is_deleted=false
 */
export async function restoreStageResource(id) {
  if (!supabase || !id) return { ok: false, error: 'Supabase 未初始化' }
  const uid = await getCurrentUserId()
  if (!uid) return { ok: false, error: '登录已过期，请重新登录' }
  // 优先完整恢复
  let { error } = await supabase
    .from('kb_stage_resources')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', id)
    .eq('user_id', uid)
  // 如果 deleted_at 列不存在，降级为只更新 is_deleted
  if (error && /column .*deleted_at.* does not exist|Could not find the 'deleted_at'/i.test(error.message)) {
    const fallback = await supabase
      .from('kb_stage_resources')
      .update({ is_deleted: false })
      .eq('id', id)
      .eq('user_id', uid)
    if (fallback.error) {
      console.warn('[restoreStageResource fallback]', fallback.error.message)
      return { ok: false, error: fallback.error.message }
    }
    return { ok: true }
  }
  if (error) {
    console.warn('[kb_stage_resources restore]', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/** 彻底删除配套资源（同时删 Storage 物理文件 + DB 记录）
 * 强校验：只有当 is_deleted=true 时才执行，防止误删正常文件。
 * 容错：如果 is_deleted 列不存在，降级为直接按 id 删除（不做状态校验）。
 */
export async function purgeStageResource(id, storagePath) {
  if (!supabase || !id) return
  const uid = await getCurrentUserId()
  if (!uid) return
  // 强校验：先查这条记录是否真的处于已删除状态
  const { data: record, error: fetchErr } = await supabase
    .from('kb_stage_resources')
    .select('id, is_deleted')
    .eq('id', id)
    .eq('user_id', uid)
    .single()

  // 如果是因为 is_deleted 列不存在（PGRST204），降级为直接删除
  let skipCheck = false
  if (fetchErr && /column .*is_deleted.* does not exist|PGRST204/i.test(fetchErr.message)) {
    console.warn('[purgeStageResource] is_deleted 列不存在，跳过状态校验直接删除（请运行迁移 SQL）')
    skipCheck = true
  } else if (fetchErr || !record) {
    console.warn('[kb_stage_resources purge] 记录不存在或查询失败，已跳过：', fetchErr?.message)
    return
  } else if (record.is_deleted !== true) {
    console.warn('[kb_stage_resources purge] 记录未处于已删除状态（is_deleted != true），已阻止彻底删除')
    return
  }

  // 校验通过：先删 Storage 物理文件
  if (storagePath) {
    await removeFile(storagePath)
  }
  // 再删 DB 记录
  let deleteQuery = supabase.from('kb_stage_resources').delete().eq('id', id).eq('user_id', uid)
  // 只有列存在时才附加双重保险条件
  if (!skipCheck) {
    deleteQuery = deleteQuery.eq('is_deleted', true)
  }
  const { error } = await deleteQuery
  if (error) console.warn('[kb_stage_resources purge]', error.message)
}

// ============================================================
// kb_topics（专题表）+ kb_articles（文章表）
// 建表 SQL（在 Supabase SQL Editor 执行一次）：
//
// create table kb_topics (
//   id            uuid primary key default gen_random_uuid(),
//   stage_id      text not null,              -- 阶段编号，如 '00'
//   title         text not null,
//   article_count integer default 0,
//   status        text default '已完成评审',
//   sort_order    integer default 999,
//   created_at    timestamptz default now(),
//   updated_at    timestamptz default now()
// );
// create index idx_kb_topics_stage on kb_topics(stage_id);
//
// create table kb_articles (
//   id          uuid primary key default gen_random_uuid(),
//   topic_id    uuid not null references kb_topics(id) on delete cascade,
//   title       text not null,
//   summary     text,
//   content     text,                       -- HTML 格式
//   tags        text,
//   word_count  integer default 0,
//   updated_at  timestamptz default now(),
//   created_at  timestamptz default now()
// );
// create index idx_kb_articles_topic on kb_articles(topic_id, updated_at desc);
// ============================================================

/** 根据 stageId 查询专题列表（一级页面用） */
export async function fetchTopicsByStage(stageId) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  let { data, error } = await supabase
    .from('kb_topics')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('stage_id', stageId)
    // 兼容老表：如果没有 is_deleted 列就忽略；有则过滤掉已软删除
    .or('is_deleted.is.null,is_deleted.eq.false')
    .order('sort_order', { ascending: true })
  if (error) {
    // 降级：is_deleted 列可能还不存在，直接不带过滤再查一次
    const retry = await supabase
      .from('kb_topics')
      .select('*')
      .eq('user_id', uid)
      .eq('platform', currentPlatform)
      .eq('stage_id', stageId)
      .order('sort_order', { ascending: true })
    if (retry.error) console.warn('[kb_topics fetch]', retry.error.message)
    data = retry.data
    error = retry.error
  }
  // 如果 platform 列不存在，最终降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry2 = await supabase
      .from('kb_topics')
      .select('*')
      .eq('user_id', uid)
      .eq('stage_id', stageId)
      .order('sort_order', { ascending: true })
    if (retry2.error) console.warn('[kb_topics fetch no platform]', retry2.error.message)
    return retry2.data || []
  }
  return data || []
}

/** 新增专题 */
export async function insertTopic(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增专题失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  let { data, error } = await supabase
    .from('kb_topics')
    .insert({
      platform: currentPlatform,
      user_id: uid,
      title: payload.title,
      description: payload.description || null,
      stage_id: payload.stageId,
      article_count: payload.articleCount ?? 0,
      status: payload.status || '待补充',
      sort_order: payload.sortOrder ?? 999,
    })
    .select()
    .single()
  // 容错：platform 列尚未加时降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_topics')
      .insert({
        user_id: uid,
        title: payload.title,
        description: payload.description || null,
        stage_id: payload.stageId,
        article_count: payload.articleCount ?? 0,
        status: payload.status || '待补充',
        sort_order: payload.sortOrder ?? 999,
      })
      .select()
      .single()
    data = retry.data
    error = retry.error
  }
  if (error) throw new Error(friendlyError(error, '新增专题失败'))
  return data
}

/** 更新专题（重命名 / 改描述 / 改状态 / 篇数） */
export async function updateTopic(topicId, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新专题失败'))
  const update = { updated_at: new Date().toISOString() }
  if (payload.title !== undefined) update.title = payload.title
  if (payload.description !== undefined) update.description = payload.description
  if (payload.status !== undefined) update.status = payload.status
  if (payload.articleCount !== undefined) update.article_count = payload.articleCount
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('kb_topics')
    .update(update)
    .eq('id', topicId)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新专题失败'))
  return data
}

/** 软删除专题（标记 is_deleted=true）；若表无此列则降级为物理删除 */
export async function softDeleteTopic(topicId) {
  if (!supabase) throw new Error(friendlyError(null, '删除专题失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error: updateErr } = await supabase
    .from('kb_topics')
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq('id', topicId)
    .eq('user_id', uid)
  if (!updateErr) return { ok: true, softDeleted: true }
  // 表没有 is_deleted 列 → 降级物理删除
  const { error: delErr } = await supabase.from('kb_topics').delete().eq('id', topicId).eq('user_id', uid)
  if (delErr) throw new Error(friendlyError(delErr, '删除专题失败'))
  return { ok: true, softDeleted: false }
}

/** 根据 topicId 查询文章列表（二级页面用） */
export async function fetchArticlesByTopicId(topicId) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return []
  let { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('topic_id', topicId)
    .order('updated_at', { ascending: false })
  // 容错：platform 列不存在时降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_articles')
      .select('*')
      .eq('user_id', uid)
      .eq('topic_id', topicId)
      .order('updated_at', { ascending: false })
    data = retry.data
    error = retry.error
  }
  if (error) {
    console.warn('[kb_articles fetch]', error.message)
    return []
  }
  return data || []
}

/**
 * 聚合查询：一次性返回某个 stage 节点的统计信息。
 *
 * 返回：{
 *   topicCount,      // 该 stage 下专题总数
 *   articleCount,    // 该 stage 下文章总数（按 topic 反查）
 *   resourceCount,  // 该 stage 下附件总数
 *   tagCounts: { P0: n, P1: n, ... } // 按 tags 字段分组统计（内容分级）
 * }
 */
export async function fetchStageStats(stageId) {
  const fallback = { topicCount: 0, articleCount: 0, resourceCount: 0, tagCounts: {} }
  if (!supabase || !stageId) return fallback
  const uid = await getCurrentUserId()
  if (!uid) return fallback

  let topicCount = 0
  let articleCount = 0
  let resourceCount = 0
  const tagCounts = {}

  try {
    // 1) 专题数 + 拿 topicIds
    const { data: topics } = await queryWithPlatformFallback((withP) => {
      let q = supabase
        .from('kb_topics')
        .select('id')
        .eq('user_id', uid)
        .eq('stage_id', stageId)
        .or('is_deleted.is.null,is_deleted.eq.false')
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    })
    const topicIds = (topics || []).map((t) => t.id)
    topicCount = topicIds.length

    // 2) 文章数 + tags 分布（只统计 P0-P3 这四个标准分级）
    if (topicIds.length > 0) {
      const { data: articles } = await queryWithPlatformFallback((withP) => {
        let q = supabase
          .from('kb_articles')
          .select('tags')
          .eq('user_id', uid)
          .in('topic_id', topicIds)
        if (withP) q = q.eq('platform', currentPlatform)
        return q
      })
      articleCount = articles?.length || 0
      const LEVEL_RE = /^P([0-3])$/i // 只认 P0/P1/P2/P3，大小写不敏感
      ;(articles || []).forEach((a) => {
        const tags = a.tags
        let tagList = []
        if (Array.isArray(tags)) {
          tagList = tags
        } else if (typeof tags === 'string' && tags.trim()) {
          tagList = tags.split(/[,，\s]+/)
        }
        tagList.forEach((tag) => {
          if (!tag) return
          const t = tag.trim().toUpperCase()
          if (LEVEL_RE.test(t)) {
            tagCounts[t] = (tagCounts[t] || 0) + 1
          }
        })
      })
    }

    // 3) 附件数
    const { data: resources } = await queryWithPlatformFallback((withP) => {
      let q = supabase
        .from('kb_stage_resources')
        .select('id')
        .eq('user_id', uid)
        .eq('stage_no', stageId)
        .or('is_deleted.is.null,is_deleted.eq.false')
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    })
    resourceCount = resources?.length || 0
  } catch (e) {
    console.warn('[fetchStageStats]', e.message)
  }

  return { topicCount, articleCount, resourceCount, tagCounts }
}

/**
 * 聚合查询：一次性返回所有自定义 tree node 的文章数 & 附件数。
 * 避免左侧每个节点发 2 次请求（共 N 节点 → 2N 次）。
 *
 * 数据模型：
 *   kb_tree_nodes.id (uuid)
 *     ├─ kb_topics.stage_id = nodeId  → 该节点下有哪些专题
 *     │    └─ kb_articles.topic_id = topic.id → 每篇文章归属专题
 *     └─ kb_stage_resources.stage_no = nodeId → 附件直接挂在节点上
 *
 * 返回：{ [nodeId]: { articleCount, resourceCount } }
 */
export async function fetchNodeBadges(nodeIds) {
  if (!supabase || !Array.isArray(nodeIds) || nodeIds.length === 0) return {}
  const uid = await getCurrentUserId()
  if (!uid) return {}
  const result = {}
  nodeIds.forEach((id) => (result[id] = { articleCount: 0, resourceCount: 0 }))

  // 1) 拉所有 topics（按 stage_id in nodeIds）
  let topicsByNode = {}
  try {
    const { data: topics } = await queryWithPlatformFallback((withP) => {
      let q = supabase
        .from('kb_topics')
        .select('id, stage_id')
        .eq('user_id', uid)
        .in('stage_id', nodeIds)
        .or('is_deleted.is.null,is_deleted.eq.false')
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    })
    ;(topics || []).forEach((t) => {
      if (!topicsByNode[t.stage_id]) topicsByNode[t.stage_id] = []
      topicsByNode[t.stage_id].push(t.id)
    })
  } catch (e) {
    console.warn('[fetchNodeBadges topics]', e.message)
  }

  const allTopicIds = Object.values(topicsByNode).flat()

  // 2) 一次拉所有 articles（按 topic_id in allTopicIds）
  if (allTopicIds.length > 0) {
    try {
      const { data: articles } = await queryWithPlatformFallback((withP) => {
        let q = supabase
          .from('kb_articles')
          .select('topic_id')
          .eq('user_id', uid)
          .in('topic_id', allTopicIds)
        if (withP) q = q.eq('platform', currentPlatform)
        return q
      })
      // 建 topicId → nodeId 反查表
      const topicToNode = {}
      Object.entries(topicsByNode).forEach(([nodeId, tids]) => {
        tids.forEach((tid) => (topicToNode[tid] = nodeId))
      })
      ;(articles || []).forEach((a) => {
        const nodeId = topicToNode[a.topic_id]
        if (nodeId) result[nodeId].articleCount += 1
      })
    } catch (e) {
      console.warn('[fetchNodeBadges articles]', e.message)
    }
  }

  // 3) 一次拉所有 resources（按 stage_no in nodeIds）
  try {
    const { data: resources } = await queryWithPlatformFallback((withP) => {
      let q = supabase
        .from('kb_stage_resources')
        .select('stage_no')
        .eq('user_id', uid)
        .in('stage_no', nodeIds)
        .or('is_deleted.is.null,is_deleted.eq.false')
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    })
    ;(resources || []).forEach((r) => {
      if (result[r.stage_no]) result[r.stage_no].resourceCount += 1
    })
  } catch (e) {
    console.warn('[fetchNodeBadges resources]', e.message)
  }

  return result
}

/** 根据 articleId 查询单条文章（三级页面用，查 kb_articles 表） */
export async function fetchKbArticleById(articleId) {
  if (!supabase) return null
  const uid = await getCurrentUserId()
  if (!uid) return null
  let { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('user_id', uid)
    .eq('platform', currentPlatform)
    .eq('id', articleId)
    .single()
  // 容错：platform 列不存在时降级
  if (error && /column .*platform.* does not exist|PGRST204/i.test(error.message)) {
    const retry = await supabase
      .from('kb_articles')
      .select('*')
      .eq('user_id', uid)
      .eq('id', articleId)
      .single()
    data = retry.data
    error = retry.error
  }
  if (error) {
    console.warn('[kb_article fetch]', error.message)
    return null
  }
  return data
}

/**
 * 首页「总览」一次性聚合统计。
 * 只发 3 次请求，前端 reduce 出所有指标，避免页面循环发请求：
 *   1) kb_articles 全量（topic_id, updated_at）→ 文章总数、近 30 天文章数、按阶段号聚合
 *   2) kb_topics 全量（stage_id, updated_at）→ 专题总数、按阶段号聚合
 *   3) kb_stage_resources 全量（category, stage_no, updated_at, is_deleted）→ 附件总数、按 category 分组、按阶段号聚合、近 30 天文件数
 *
 * 返回结构：
 * {
 *   articleCount, topicCount, resourceCount,
 *   recentResourceCount,          // 近 30 天更新的文件数
 *   archivedNodeCount,           // 有内容（文章或专题）的阶段号数
 *   categoryCounts: { [category]: n },
 *   stageStats: { [stageNo]: { articles, resources } }
 * }
 */
export async function fetchOverviewStats() {
  const fallback = {
    articleCount: 0,
    topicCount: 0,
    resourceCount: 0,
    recentResourceCount: 0,
    archivedNodeCount: 0,
    categoryCounts: {},
    stageStats: {},
  }
  if (!supabase) return fallback
  const uid = await getCurrentUserId()
  if (!uid) return fallback

  const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000

  // 并行发起 3 个查询（互不依赖）
  const [articlesResult, topicsResult, resourcesResult] = await Promise.all([
    // 1) 文章全量
    queryWithPlatformFallback((withP) => {
      let q = supabase.from('kb_articles').select('topic_id, updated_at').eq('user_id', uid)
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    }).catch((e) => { console.warn('[fetchOverviewStats articles]', e?.message); return { data: null } }),

    // 2) 专题全量
    queryWithPlatformFallback((withP) => {
      let q = supabase
        .from('kb_topics')
        .select('id, stage_id, updated_at')
        .eq('user_id', uid)
        .or('is_deleted.is.null,is_deleted.eq.false')
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    }).catch((e) => { console.warn('[fetchOverviewStats topics]', e?.message); return { data: null } }),

    // 3) 附件全量
    queryWithPlatformFallback((withP) => {
      let q = supabase
        .from('kb_stage_resources')
        .select('category, stage_no, created_at, is_deleted')
        .eq('user_id', uid)
      if (withP) q = q.eq('platform', currentPlatform)
      return q
    }).catch((e) => { console.warn('[fetchOverviewStats resources]', e?.message); return { data: null } }),
  ])

  if (articlesResult?.error) console.warn('[fetchOverviewStats articles]', articlesResult.error.message)
  if (topicsResult?.error) console.warn('[fetchOverviewStats topics]', topicsResult.error.message)
  if (resourcesResult?.error) console.warn('[fetchOverviewStats resources]', resourcesResult.error.message)

  const articles = articlesResult?.data ?? []
  const topics = topicsResult?.data ?? []
  const resources = (resourcesResult?.data ?? []).filter((r) => r.is_deleted !== true)

  // ---- 前端 reduce ----
  const stageStats = {}
  const ensureStage = (no) => {
    if (!no) return null
    if (!stageStats[no]) stageStats[no] = { articles: 0, resources: 0 }
    return stageStats[no]
  }

  // 构建 topic_id → stage_no 映射（文章通过 topic_id 关联到阶段）
  const topicToStage = {}
  topics.forEach((t) => {
    if (t.id && t.stage_id) topicToStage[t.id] = t.stage_id
  })

  // 文章 → 按阶段聚合
  articles.forEach((a) => {
    const no = topicToStage[a.topic_id]
    const s = ensureStage(no)
    if (s) s.articles += 1
  })

  // 附件 → 按 category 分组 + 按阶段聚合 + 近 30 天
  const categoryCounts = {}
  let recentResourceCount = 0
  resources.forEach((r) => {
    const cat = r.category || '其他分类'
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1
    const s = ensureStage(r.stage_no)
    if (s) s.resources += 1
    const t = r.updated_at || r.created_at
    if (t && new Date(t).getTime() >= monthAgo) recentResourceCount += 1
  })

  // 有内容的阶段数：阶段下有文章或专题或附件
  const stageNos = new Set()
  Object.keys(stageStats).forEach((no) => {
    if (stageStats[no].articles > 0 || stageStats[no].resources > 0) stageNos.add(no)
  })
  topics.forEach((t) => {
    if (t.stage_id) stageNos.add(t.stage_id)
  })

  return {
    articleCount: articles.length,
    topicCount: topics.length,
    resourceCount: resources.length,
    recentResourceCount,
    archivedNodeCount: stageNos.size,
    categoryCounts,
    stageStats,
  }
}

// ============================================================
// 管理中心：工作空间（kb_workspaces）+ 表单分类（kb_categories）
// ============================================================

// ---- 管理中心大盘统计 ----
// 口径拆分（已确认历史数据 platform 已通过 backfill_platform_on_content_tables.sql 回填到位）：
//   - workspaceCount / categoryCount：账号级（跨所有端），由「账号概况」区块展示
//   - resourceCount / articleCount / topicCount：按 dashPlatform 过滤，由「工作空间概况」区块展示
// 传入 platform 时，仅后三项追加 .eq('platform', platform)。
export async function fetchGlobalDashboard(platform) {
  if (!supabase) {
    return { workspaceCount: 0, categoryCount: 0, resourceCount: 0, articleCount: 0, topicCount: 0 }
  }
  const uid = await getCurrentUserId()
  // 账号级：仅按 user_id 过滤（跨端总数）
  const accountLevel = (table) =>
    supabase.from(table).select('id', { count: 'exact', head: true }).eq('user_id', uid)
  // 空间级：user_id + platform 双重过滤；excludeDeleted 表带 is_deleted 软删，统计时排除已删行
  const workspaceLevel = (table, excludeDeleted = false) => {
    let q = supabase.from(table).select('id', { count: 'exact', head: true }).eq('user_id', uid)
    if (platform) q = q.eq('platform', platform)
    if (excludeDeleted) q = q.or('is_deleted.is.null,is_deleted.eq.false')
    return q
  }
  const [wsRes, catRes, resRes, artRes, topicRes] = await Promise.all([
    accountLevel('kb_workspaces'),
    accountLevel('kb_categories'),
    workspaceLevel('kb_stage_resources', true),
    workspaceLevel('kb_articles'),
    workspaceLevel('kb_topics', true),
  ])
  return {
    workspaceCount: wsRes.count || 0,
    categoryCount: catRes.count || 0,
    resourceCount: resRes.count || 0,
    articleCount: artRes.count || 0,
    topicCount: topicRes.count || 0,
  }
}

// ---- 工作空间（按 user_id 隔离；新用户默认无任何数据，即「白板」） ----
export async function fetchWorkspaces() {
  if (!supabase) throw new Error('Supabase 未配置')
  const uid = await getCurrentUserId()
  if (!uid) return [] // 未登录：返回空，前端显示「暂无工作空间」
  const { data, error } = await supabase
    .from('kb_workspaces')
    .select('*')
    .eq('user_id', uid)
    .order('sort_order', { ascending: true })
  if (error) {
    if (isColumnNotExistError(error)) return [] // user_id 列尚未加（未执行迁移）时降级为空白
    console.error('[fetchWorkspaces]', error)
    throw new Error(error.message || '查询 kb_workspaces 失败')
  }
  return data || []
}

export async function insertWorkspace(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { data, error } = await supabase
    .from('kb_workspaces')
    .insert({
      user_id: uid,
      platform: payload.platform,
      name: payload.name,
      description: payload.description || null,
      icon: payload.icon || '知',
      color: payload.color || '#2563eb',
      sort_order: payload.sortOrder ?? 999,
      is_active: payload.isActive ?? true,
    })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增工作空间失败'))
  return data
}

export async function updateWorkspace(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const update = {}
  if (payload.platform !== undefined) update.platform = payload.platform
  if (payload.name !== undefined) update.name = payload.name
  if (payload.description !== undefined) update.description = payload.description
  if (payload.icon !== undefined) update.icon = payload.icon
  if (payload.color !== undefined) update.color = payload.color
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  if (payload.isActive !== undefined) update.is_active = payload.isActive
  const { data, error } = await supabase
    .from('kb_workspaces')
    .update(update)
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新工作空间失败'))
  return data
}

export async function deleteWorkspace(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await supabase.from('kb_workspaces').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除工作空间失败'))
}

/**
 * 删除工作空间前的「查资产」防误删前置检查：
 * 按 platform 统计该工作空间下的目录节点 / 文章 / 附件数量。
 * 查询失败时降级返回全 0（前端按「空空间」走普通确认，不阻塞删除）。
 */
export async function countWorkspaceAssets(platform) {
  const empty = { nodeCount: 0, articleCount: 0, resourceCount: 0 }
  if (!supabase) return empty
  const uid = await getCurrentUserId()
  if (!uid) return empty

  const [nodeRes, articleRes, resourceRes] = await Promise.all([
    supabase
      .from('kb_tree_nodes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .eq('platform', platform)
      .eq('is_deleted', false),
    supabase
      .from('kb_articles')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .eq('platform', platform),
    supabase
      .from('kb_stage_resources')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .eq('platform', platform)
      .eq('is_deleted', false),
  ])

  return {
    nodeCount: nodeRes.count ?? 0,
    articleCount: articleRes.count ?? 0,
    resourceCount: resourceRes.count ?? 0,
  }
}

// ---- 用户偏好：上次启用的工作空间（登录后自动恢复到该工作空间） ----

/** 读取当前用户的偏好（active_workspace_id）。无记录/表未建/未登录均返回 null。 */
export async function fetchUserPreference() {
  if (!supabase) return null
  const uid = await getCurrentUserId()
  if (!uid) return null
  const { data, error } = await supabase
    .from('kb_user_preferences')
    .select('user_id, active_workspace_id, updated_at')
    .eq('user_id', uid)
    .maybeSingle()
  if (error) {
    // 表未建（未执行迁移）时静默降级，走「第一个工作空间 / B端」兜底
    if (/does not exist|schema cache|PGRST205|42P01/i.test(error?.message || '')) return null
    console.warn('[fetchUserPreference]', error)
    return null
  }
  return data
}

/** 记录「上次启用的工作空间」。切换/启用时调用，upsert 到 kb_user_preferences（按 user_id 唯一）。 */
export async function saveActiveWorkspace(activeWorkspaceId) {
  if (!supabase) return
  if (!activeWorkspaceId) return
  const uid = await getCurrentUserId()
  if (!uid) return
  const { error } = await supabase
    .from('kb_user_preferences')
    .upsert(
      { user_id: uid, active_workspace_id: activeWorkspaceId, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    )
  if (error) {
    console.warn('[saveActiveWorkspace]', error)
  }
}

// ---- 表单分类（按 user_id + workspace_id 隔离；platform 仅作无工作空间时的降级过滤） ----
export async function fetchCategories(workspaceId, platform) {
  if (!supabase) return []
  const uid = await getCurrentUserId()
  if (!uid) return [] // 未登录：返回空

  let q = supabase.from('kb_categories').select('*').eq('user_id', uid)
  if (workspaceId) q = q.eq('workspace_id', workspaceId)
  else if (platform) q = q.eq('platform', platform)
  q = q.order('sort_order', { ascending: true })

  const { data, error } = await q
  if (error) {
    if (isColumnNotExistError(error)) return [] // user_id/workspace_id 列尚未加（未执行迁移）
    console.warn('[fetchCategories]', error.message)
    return []
  }
  return data || []
}

export async function insertCategory(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')

  const insert = async (withWorkspace) => {
    const body: Record<string, unknown> = {
      user_id: uid,
      platform: payload.platform || currentPlatform,
      name: payload.name,
      description: payload.description || null,
      icon: payload.icon || '📁',
      color: payload.color || '#eff6ff',
      sort_order: payload.sortOrder ?? 999,
      is_active: payload.isActive ?? true,
    }
    if (withWorkspace && payload.workspaceId) body.workspace_id = payload.workspaceId
    return supabase.from('kb_categories').insert(body).select().single()
  }

  let { data, error } = await insert(true)
  if (error && isColumnNotExistError(error)) {
    ;({ data, error } = await insert(false))
  }
  if (error) throw new Error(friendlyError(error, '新增分类失败'))
  return data
}

export async function updateCategory(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const update = {}
  if (payload.platform !== undefined) update.platform = payload.platform
  if (payload.name !== undefined) update.name = payload.name
  if (payload.description !== undefined) update.description = payload.description
  if (payload.icon !== undefined) update.icon = payload.icon
  if (payload.color !== undefined) update.color = payload.color
  if (payload.sortOrder !== undefined) update.sort_order = payload.sortOrder
  if (payload.isActive !== undefined) update.is_active = payload.isActive
  const { data, error } = await supabase
    .from('kb_categories')
    .update(update)
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新分类失败'))
  return data
}

export async function deleteCategory(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const uid = await getCurrentUserId()
  if (!uid) throw new Error('登录已过期，请重新登录')
  const { error } = await supabase.from('kb_categories').delete().eq('id', id).eq('user_id', uid)
  if (error) throw new Error(friendlyError(error, '删除分类失败'))
}
