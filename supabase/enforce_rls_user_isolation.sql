-- ============================================================
-- 强制 4 张核心表的行级安全（RLS）：auth.uid() = user_id
-- 数据库层面拦截「跨账号越权访问」，即使前端过滤被绕过也无法读到他人数据。
--
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴全部 → Run
-- 幂等：可重复执行，已存在的策略会先 drop 再重建。
-- ============================================================

-- ---------- 1. kb_tree_nodes（左侧目录树） ----------
alter table kb_tree_nodes enable row level security;
alter table kb_tree_nodes force row level security;

drop policy if exists "kb_tree_nodes_select_own" on kb_tree_nodes;
drop policy if exists "kb_tree_nodes_insert_own" on kb_tree_nodes;
drop policy if exists "kb_tree_nodes_update_own" on kb_tree_nodes;
drop policy if exists "kb_tree_nodes_delete_own" on kb_tree_nodes;

create policy "kb_tree_nodes_select_own" on kb_tree_nodes
  for select to authenticated using (auth.uid() = user_id);
create policy "kb_tree_nodes_insert_own" on kb_tree_nodes
  for insert to authenticated with check (auth.uid() = user_id);
create policy "kb_tree_nodes_update_own" on kb_tree_nodes
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "kb_tree_nodes_delete_own" on kb_tree_nodes
  for delete to authenticated using (auth.uid() = user_id);

-- ---------- 2. kb_topics（专题） ----------
alter table kb_topics enable row level security;
alter table kb_topics force row level security;

drop policy if exists "kb_topics_select_own" on kb_topics;
drop policy if exists "kb_topics_insert_own" on kb_topics;
drop policy if exists "kb_topics_update_own" on kb_topics;
drop policy if exists "kb_topics_delete_own" on kb_topics;

create policy "kb_topics_select_own" on kb_topics
  for select to authenticated using (auth.uid() = user_id);
create policy "kb_topics_insert_own" on kb_topics
  for insert to authenticated with check (auth.uid() = user_id);
create policy "kb_topics_update_own" on kb_topics
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "kb_topics_delete_own" on kb_topics
  for delete to authenticated using (auth.uid() = user_id);

-- ---------- 3. kb_articles（文章） ----------
alter table kb_articles enable row level security;
alter table kb_articles force row level security;

drop policy if exists "kb_articles_select_own" on kb_articles;
drop policy if exists "kb_articles_insert_own" on kb_articles;
drop policy if exists "kb_articles_update_own" on kb_articles;
drop policy if exists "kb_articles_delete_own" on kb_articles;

create policy "kb_articles_select_own" on kb_articles
  for select to authenticated using (auth.uid() = user_id);
create policy "kb_articles_insert_own" on kb_articles
  for insert to authenticated with check (auth.uid() = user_id);
create policy "kb_articles_update_own" on kb_articles
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "kb_articles_delete_own" on kb_articles
  for delete to authenticated using (auth.uid() = user_id);

-- ---------- 4. kb_stage_resources（上传文件 / 配套资源） ----------
alter table kb_stage_resources enable row level security;
alter table kb_stage_resources force row level security;

drop policy if exists "kb_stage_resources_select_own" on kb_stage_resources;
drop policy if exists "kb_stage_resources_insert_own" on kb_stage_resources;
drop policy if exists "kb_stage_resources_update_own" on kb_stage_resources;
drop policy if exists "kb_stage_resources_delete_own" on kb_stage_resources;

create policy "kb_stage_resources_select_own" on kb_stage_resources
  for select to authenticated using (auth.uid() = user_id);
create policy "kb_stage_resources_insert_own" on kb_stage_resources
  for insert to authenticated with check (auth.uid() = user_id);
create policy "kb_stage_resources_update_own" on kb_stage_resources
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "kb_stage_resources_delete_own" on kb_stage_resources
  for delete to authenticated using (auth.uid() = user_id);

-- ============================================================
-- 说明：
-- - force row level security：即使表 owner 也强制按 policy 过滤，防止误绕过。
-- - to authenticated：只对登录用户生效（anon 角色无 policy，查不到数据，符合隔离预期）。
-- - 4 张表都严格 auth.uid() = user_id，彻底在数据库层拦截跨账号越权。
-- ============================================================

-- 【验证】执行完后可跑这条，确认 4 张表都已开启 RLS：
-- select tablename, rowsecurity, forcerowsecurity
-- from pg_tables
-- where schemaname = 'public'
--   and tablename in ('kb_tree_nodes','kb_topics','kb_articles','kb_stage_resources');
