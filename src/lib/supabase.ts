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
 *  -- 用户上传的表单/模板（手边表单库）
 *  create table user_uploads (
 *    id          uuid primary key default gen_random_uuid(),
 *    file_name   text not null,
 *    file_url    text not null,
 *    file_type   text,
 *    category    text,
 *    stage_no    text,
 *    object_path text not null,
 *    created_at   timestamptz default now()
 *  );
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
 *  alter table user_uploads enable row level security;
 *  alter table kb_entries enable row level security;
 *  alter table kb_tree_nodes enable row level security;
 *  create policy "anon all" on articles for all using (true) with check (true);
 *  create policy "anon all" on article_attachments for all using (true) with check (true);
 *  create policy "anon all" on user_uploads for all using (true) with check (true);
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
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
export const BUCKET_NAME = import.meta.env.VITE_SUPABASE_BUCKET?.trim() || 'attachments'

// 配置是否完整（未填密钥时导出一个带提示的状态，便于 UI 弹 Toast）
export const isSupabaseConfigured = Boolean(url && anonKey)

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey)
  : null

// 统一错误文案：把 Supabase / 网络异常转成友好中文
function friendlyError(err, fallback = '操作失败') {
  if (!isSupabaseConfigured) {
    return '尚未配置 Supabase：请在项目根目录 .env 中填写 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY'
  }
  const msg = err?.message || err?.error_description || ''
  if (/fetch failed|Failed to fetch|NetworkError|Network Error/i.test(msg)) {
    return '网络请求失败，请检查网络连接后重试'
  }
  if (err?.status === 401 || /JWT|invalid|key/i.test(msg)) {
    return 'Supabase 密钥无效或未填写正确，请检查 .env 中的 ANON_KEY'
  }
  return `${fallback}：${msg || '未知错误'}`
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

/** 删除 bucket 中的对象 */
export async function removeFile(path) {
  if (!supabase) return
  try {
    await supabase.storage.from(BUCKET_NAME).remove([path])
  } catch {
    /* 忽略删除失败 */
  }
}

// ============ articles ============

/** 拉取某专题下的正文列表 */
export async function fetchArticles(stageNo, topicNo) {
  if (!supabase) throw new Error(friendlyError(null, '加载失败'))
  let q = supabase
    .from('articles')
    .select('*')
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
  const { data, error } = await supabase
    .from('articles')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增正文失败'))
  return data
}

/** 更新正文 */
export async function updateArticle(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const { data, error } = await supabase
    .from('articles')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新正文失败'))
  return data
}

/** 删除正文（连带删除其 Storage 附件） */
export async function deleteArticle(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  // 先取附件路径
  try {
    const { data: atts } = await supabase
      .from('article_attachments')
      .select('object_path')
      .eq('article_id', id)
    if (atts?.length) {
      await supabase.storage.from(BUCKET_NAME).remove(atts.map((a) => a.object_path))
    }
  } catch { /* 忽略 */ }
  const { error } = await supabase.from('articles').delete().eq('id', id)
  if (error) throw new Error(friendlyError(error, '删除正文失败'))
}

// ============ article_attachments ============

/** 拉取某正文的附件列表 */
export async function fetchAttachments(articleId) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('article_attachments')
    .select('*')
    .eq('article_id', articleId)
    .order('created_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 写入一条附件记录 */
export async function insertAttachment(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存附件失败'))
  const { data, error } = await supabase
    .from('article_attachments')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '保存附件失败'))
  return data
}

/** 删除附件（含 Storage 文件） */
export async function deleteAttachment(id, objectPath) {
  if (!supabase) return
  if (objectPath) await removeFile(objectPath)
  await supabase.from('article_attachments').delete().eq('id', id)
}

// ============ user_uploads（手边表单库） ============

/** 拉取用户上传的所有表单 */
export async function fetchUserUploads() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('user_uploads')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 写入一条用户上传记录 */
export async function insertUserUpload(payload) {
  if (!supabase) throw new Error(friendlyError(null, '上传失败'))
  const { data, error } = await supabase
    .from('user_uploads')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '上传失败'))
  return data
}

/** 删除一条用户上传（含 Storage 文件） */
export async function deleteUserUpload(id, objectPath) {
  if (!supabase) return
  if (objectPath) await removeFile(objectPath)
  await supabase.from('user_uploads').delete().eq('id', id)
}

// ============ kb_entries（待补充 / 元信息 / 源料归档） ============

/** 拉取某一类条目（entryType: 'pending' | 'meta' | 'archive'） */
export async function fetchKbEntries(entryType) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_entries')
    .select('*')
    .eq('entry_type', entryType)
    .order('updated_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 新增一条条目 */
export async function insertKbEntry(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const { data, error } = await supabase
    .from('kb_entries')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增失败'))
  return data
}

/** 更新一条条目 */
export async function updateKbEntry(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const { data, error } = await supabase
    .from('kb_entries')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新失败'))
  return data
}

/** 删除一条条目 */
export async function deleteKbEntry(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const { error } = await supabase.from('kb_entries').delete().eq('id', id)
  if (error) throw new Error(friendlyError(error, '删除失败'))
}

// ============ kb_tree_nodes（左侧知识目录树） ============

/** 拉取所有未删除的树节点 */
export async function fetchTreeNodes() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .select('*')
    .eq('is_deleted', false)
    .order('sort_order', { ascending: true })
  if (error) return []
  return data || []
}

/** 拉取回收站中的节点 */
export async function fetchDeletedNodes() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .select('*')
    .eq('is_deleted', true)
    .order('deleted_at', { ascending: false })
  if (error) return []
  return data || []
}

/** 新增节点 */
export async function insertTreeNode(payload) {
  if (!supabase) throw new Error(friendlyError(null, '新增失败'))
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .insert(payload)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增节点失败'))
  return data
}

/** 更新节点（重命名 / 改父 / 改顺序） */
export async function updateTreeNode(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '更新失败'))
  const { data, error } = await supabase
    .from('kb_tree_nodes')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新节点失败'))
  return data
}

/** 软删除（进回收站）：把节点及其所有后代 is_deleted 置 true */
export async function softDeleteTreeNode(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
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
  if (error) throw new Error(friendlyError(error, '删除节点失败'))
}

/** 回收站恢复 */
export async function restoreTreeNode(id) {
  if (!supabase) throw new Error(friendlyError(null, '恢复失败'))
  const { error } = await supabase
    .from('kb_tree_nodes')
    .update({ is_deleted: false, deleted_at: null })
    .eq('id', id)
  if (error) throw new Error(friendlyError(error, '恢复节点失败'))
}

/** 彻底删除（回收站里用） */
export async function purgeTreeNode(id) {
  if (!supabase) return
  await supabase.from('kb_tree_nodes').delete().eq('id', id)
}

// ============ kb_articles（富文本文章） ============

/** 按文章 id 拉取单条文章 */
export async function fetchArticleById(id) {
  if (!supabase) throw new Error(friendlyError(null, '加载失败'))
  const { data, error } = await supabase
    .from('kb_articles')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw new Error(friendlyError(error, '加载文章失败'))
  return data
}

/** 按专题 id 拉取文章列表 */
export async function fetchArticlesByTopic(topicId) {
  if (!supabase) return []
  let q = supabase
    .from('kb_articles')
    .select('id, title, summary, tags, word_count, updated_at')
    .order('updated_at', { ascending: false })
  if (topicId) q = q.eq('topic_id', topicId)
  const { data, error } = await q
  if (error) return []
  return data || []
}

/** 新增文章 */
export async function insertKbArticle(payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const { data, error } = await supabase
    .from('kb_articles')
    .insert({ ...payload, updated_at: new Date().toISOString() })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '新增文章失败'))
  return data
}

/** 更新文章（标题 / 摘要 / 富文本 / 标签 / 字数） */
export async function updateKbArticle(id, payload) {
  if (!supabase) throw new Error(friendlyError(null, '保存失败'))
  const { data, error } = await supabase
    .from('kb_articles')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error(friendlyError(error, '更新文章失败'))
  return data
}

/** 删除文章 */
export async function deleteKbArticle(id) {
  if (!supabase) throw new Error(friendlyError(null, '删除失败'))
  const { error } = await supabase.from('kb_articles').delete().eq('id', id)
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
