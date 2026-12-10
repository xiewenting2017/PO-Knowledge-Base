-- ============================================================
-- 回填 kb_stage_resources / kb_articles / kb_topics / kb_tree_nodes / kb_categories
-- 的 platform 字段（解决「按端过滤后统计为 0 / 与列表对不上」的问题）
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴全部 → Run（可重复执行，幂等）
-- ============================================================

-- ① 兜底加列：如果 add_platform_field.sql 没跑过，这里补上（与既有迁移对齐）
alter table if exists kb_tree_nodes       add column if not exists platform text not null default 'B端';
alter table if exists kb_topics            add column if not exists platform text not null default 'B端';
alter table if exists kb_articles          add column if not exists platform text not null default 'B端';
alter table if exists kb_stage_resources   add column if not exists platform text not null default 'B端';

-- kb_categories 的 platform 列是早期就有的（可空），这里不动它的定义，只做回填。

-- ② 回填内容表：platform 为 NULL / 空 的历史数据统一标记为 'B端'
--    （多端功能上线前所有老数据都是 B端知识库内容）
update kb_tree_nodes
   set platform = 'B端'
 where platform is null or platform = '';

update kb_topics
   set platform = 'B端'
 where platform is null or platform = '';

update kb_articles
   set platform = 'B端'
 where platform is null or platform = '';

update kb_stage_resources
   set platform = 'B端'
 where platform is null or platform = '';

-- ③ 回填 kb_categories：platform 为 NULL 时，优先从所属工作空间 (workspace_id → kb_workspaces.platform) 推导；
--    推不出来再降级为 'B端'。这样跨端分类的 platform 能与它真正所属的端对齐。
update kb_categories c
   set platform = coalesce(
         (select w.platform from kb_workspaces w where w.id = c.workspace_id limit 1),
         'B端'
       )
 where c.platform is null or c.platform = '';

-- ============================================================
-- 验证查询（整段执行，确认回填结果）
-- ============================================================

-- 1) 每张表还剩多少 platform 为 NULL / 空 的「幽灵」行（应为 0）
select 'kb_tree_nodes'        as table_name, count(*) filter (where platform is null or platform = '') as null_cnt from kb_tree_nodes
union all
select 'kb_topics',          count(*) filter (where platform is null or platform = '') from kb_topics
union all
select 'kb_articles',        count(*) filter (where platform is null or platform = '') from kb_articles
union all
select 'kb_stage_resources', count(*) filter (where platform is null or platform = '') from kb_stage_resources
union all
select 'kb_categories',      count(*) filter (where platform is null or platform = '') from kb_categories;

-- 2) 各端分布（用于核对管理中心「工作空间概况」的数字）
select 'kb_stage_resources' as table_name, platform, count(*) as cnt from kb_stage_resources group by platform
union all
select 'kb_articles',        platform, count(*) from kb_articles        group by platform
union all
select 'kb_topics',          platform, count(*) from kb_topics          group by platform
union all
select 'kb_categories',       platform, count(*) from kb_categories       group by platform
order by table_name, platform;
