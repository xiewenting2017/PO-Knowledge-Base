-- ============================================================
-- 多端知识库（B端 / C端 / 小程序端）platform 字段迁移
-- 使用方式：Supabase 控制台 → SQL Editor → 整体粘贴执行一次
-- ============================================================

-- 1) kb_tree_nodes：左侧知识目录树
alter table if exists kb_tree_nodes
  add column if not exists platform text not null default 'B端';

create index if not exists idx_kb_tree_nodes_platform
  on kb_tree_nodes(platform);

-- 2) kb_topics：专题表
alter table if exists kb_topics
  add column if not exists platform text not null default 'B端';

create index if not exists idx_kb_topics_platform
  on kb_topics(platform);

-- 3) kb_articles：富文本文章
alter table if exists kb_articles
  add column if not exists platform text not null default 'B端';

create index if not exists idx_kb_articles_platform
  on kb_articles(platform);

-- 4) kb_stage_resources：配套资源（手边表单）
alter table if exists kb_stage_resources
  add column if not exists platform text not null default 'B端';

create index if not exists idx_kb_stage_resources_platform
  on kb_stage_resources(platform);

-- ============================================================
-- 可选：把历史数据统一标记为 'B端'（因为之前没有 platform 字段，
-- 老数据默认都是 B端知识库内容）
-- ============================================================
update kb_tree_nodes       set platform = 'B端' where platform is null or platform = '';
update kb_topics          set platform = 'B端' where platform is null or platform = '';
update kb_articles        set platform = 'B端' where platform is null or platform = '';
update kb_stage_resources set platform = 'B端' where platform is null or platform = '';
