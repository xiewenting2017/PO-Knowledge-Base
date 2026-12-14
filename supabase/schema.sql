-- ============================================================
-- PO-Knowledge Base 数据库初始化脚本
-- 目标数据库：Supabase (PostgreSQL)
-- 使用方式：Supabase 控制台 → SQL Editor → 整体粘贴执行一次
-- ============================================================

-- ------------------------------------------------------------
-- 0. 左侧知识目录树节点（自定义知识库目录）
--    parent_id 为 null 表示顶级节点；is_deleted=true 表示进回收站
-- ------------------------------------------------------------
create table if not exists kb_tree_nodes (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references kb_tree_nodes(id) on delete cascade,
  name        text not null,
  description text,                                       -- 节点描述（可选）
  node_type   text not null default 'dir',                -- dir / doc / form
  sort_order  int not null default 0,
  is_system   boolean not null default false,            -- 系统锁定节点（00-10 阶段）
  is_deleted  boolean not null default false,            -- 软删除（回收站）
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_kb_tree_parent on kb_tree_nodes(parent_id, sort_order);
create index if not exists idx_kb_tree_alive  on kb_tree_nodes(is_deleted, parent_id);

-- ------------------------------------------------------------
-- 1. 专题表（专题目录，关联 kb_tree_nodes.id）
-- ------------------------------------------------------------
create table if not exists kb_topics (
  id            uuid primary key default gen_random_uuid(),
  stage_id      text not null,                            -- 关联节点 id (kb_tree_nodes.id)
  title         text not null,                            -- 专题名称
  description   text,                                     -- 专题描述
  article_count integer not null default 0,               -- 正文篇数
  status        text not null default '待补充',           -- 待补充 / 草稿中 / 已完成评审
  sort_order    integer not null default 999,
  is_deleted    boolean not null default false,
  deleted_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_kb_topics_stage on kb_topics(stage_id);

-- ------------------------------------------------------------
-- 2. 文章表（富文本内容）
--    topic_id 当前用 'stageNo-topicNo' 临时字符串，后续接入 kb_topics.uuid
-- ------------------------------------------------------------
create table if not exists kb_articles (
  id              uuid primary key default gen_random_uuid(),
  topic_id        text not null,                        -- 关联专题，例如 '00-01'
  title           text not null,                        -- 文章标题
  summary         text,                                 -- 摘要
  content         text,                                 -- 富文本 HTML（TipTap 输出）
  tags            text,                                 -- 标签，例如 'P0'
  word_count      int not null default 0,               -- 字数（保存时自动计算）
  attachment_path text,                                 -- 附件在 Storage 里的真实路径
  attachment_url  text,                                 -- 附件公开下载 URL
  attachment_name text,                                 -- 附件原始文件名
  updated_at      timestamptz not null default now(),
  created_at      timestamptz not null default now()
);

create index if not exists idx_kb_articles_topic on kb_articles(topic_id, updated_at desc);

-- 已存在的老表：补附件列（幂等，重复执行不会报错）
alter table kb_articles add column if not exists attachment_path text;
alter table kb_articles add column if not exists attachment_url  text;
alter table kb_articles add column if not exists attachment_name text;

-- ------------------------------------------------------------
-- 3. 阶段配套资源表（节点详情页的「配套资源」列表）
--    列名用 stage_no 而不是 node_id，避免 Supabase 自动加 UUID check 约束
-- ------------------------------------------------------------
create table if not exists kb_stage_resources (
  id          uuid primary key default gen_random_uuid(),
  stage_no    text not null,                              -- 关联阶段编号 / 节点 ID，例如 '00'
  name        text not null,                              -- 资源名称（用户填写）
  file_name   text,                                       -- 原始文件名
  file_type   text,                                       -- 文件类型图标分类，例如 'docx' / 'xlsx' / 'md'
  size        text,                                       -- 展示用大小，例如 '12.5 KB'
  file_url    text,                                       -- 公开下载 URL（Supabase Storage）
  storage_path text,                                      -- Storage 内的对象路径，用于彻底删除时清理物理文件
  category    text default '其他分类',                    -- 业务场景分类
  is_deleted  boolean not null default false,             -- 软删除标记（true = 进回收站）
  deleted_at  timestamptz,                                -- 软删除时间
  created_at  timestamptz not null default now()
);

create index if not exists idx_kb_stage_resources_stage on kb_stage_resources(stage_no, created_at desc);

-- ------------------------------------------------------------
-- 4. RLS（行级安全）放开匿名读写
--    注意：当前未做用户登录，先保证功能可用；后续接入登录后应改为只允许已登录用户访问
-- ------------------------------------------------------------
alter table kb_tree_nodes     enable row level security;
alter table kb_topics         enable row level security;
alter table kb_articles       enable row level security;
alter table kb_stage_resources enable row level security;

-- 老的同名 policy 先删掉，避免重复执行报错
drop policy if exists "anon all"               on kb_tree_nodes;
drop policy if exists "anon all"               on kb_topics;
drop policy if exists "anon all on kb_articles"        on kb_articles;
drop policy if exists "anon all on kb_stage_resources" on kb_stage_resources;

create policy "anon all"               on kb_tree_nodes     for all using (true) with check (true);
create policy "anon all"               on kb_topics         for all using (true) with check (true);
create policy "anon all on kb_articles"        on kb_articles       for all using (true) with check (true);
create policy "anon all on kb_stage_resources" on kb_stage_resources for all using (true) with check (true);

-- ============================================================
-- 5. 幽灵数据清理（维护用，按需执行）
--    删除「已无对应工作空间」的目录树孤儿节点，防止删完空间后左下角仍残留节点。
--    目录树通过 platform + user_id 关联工作空间（kb_tree_nodes 无 workspace_id 列）。
-- ============================================================

-- 5.1 清理所有用户的孤儿目录树节点（跨用户安全，只删无对应工作空间的行）
delete from kb_tree_nodes n
where not exists (
  select 1
  from kb_workspaces w
  where w.user_id = n.user_id
    and w.platform = n.platform
);

-- 5.2 仅清理某个账号的孤儿节点（把 uid 替换为目标用户 auth.uid）
delete from kb_tree_nodes n
where n.user_id = 'd5130002-387f-462d-b1b7-174615d6d7fe'
  and not exists (
    select 1
    from kb_workspaces w
    where w.user_id = n.user_id
      and w.platform = n.platform
  );

-- ============================================================
-- 完成
-- ============================================================
