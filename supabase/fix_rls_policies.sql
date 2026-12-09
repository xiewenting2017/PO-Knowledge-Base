-- ============================================================
-- 修复 RLS 权限：kb_workspaces + kb_categories
-- 问题：401 permission denied for table kb_workspaces
-- 原因：RLS 已启用但策略未正确生效 / 角色未授权
-- ============================================================

-- 1. 先删除旧策略（如果存在），避免重复创建报错
drop policy if exists "ws_all" on kb_workspaces;
drop policy if exists "cat_all" on kb_categories;
drop policy if exists "kb_workspaces_select_all" on kb_workspaces;
drop policy if exists "kb_workspaces_write_all" on kb_workspaces;
drop policy if exists "kb_categories_select_all" on kb_categories;
drop policy if exists "kb_categories_write_all" on kb_categories;

-- 2. 确保 RLS 启用
alter table kb_workspaces enable row level security;
alter table kb_categories enable row level security;

-- 3. 创建放开读写的策略（anon + authenticated 都能访问）
create policy "ws_select" on kb_workspaces for select using (true);
create policy "ws_insert" on kb_workspaces for insert with check (true);
create policy "ws_update" on kb_workspaces for update using (true) with check (true);
create policy "ws_delete" on kb_workspaces for delete using (true);

create policy "cat_select" on kb_categories for select using (true);
create policy "cat_insert" on kb_categories for insert with check (true);
create policy "cat_update" on kb_categories for update using (true) with check (true);
create policy "cat_delete" on kb_categories for delete using (true);

-- 4. 关键：给 anon 和 authenticated 角色 GRANT 表权限
grant all on kb_workspaces to anon, authenticated;
grant all on kb_categories to anon, authenticated;
