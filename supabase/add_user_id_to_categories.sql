-- ============================================================
-- kb_categories（手边表单类型）按用户隔离
-- 运行前提：已执行 add_user_id_to_workspaces.sql（依赖 auth.users 与 set_auth_user_id）
-- 主账号邮箱默认 test@test.com，如不同请先替换第 23 行附近
-- 本脚本可重复执行（幂等）
-- ============================================================

-- ① 移除旧的「全员可见」策略，避免与下面按用户过滤的策略叠加
drop policy if exists "cat_all" on kb_categories;
drop policy if exists "kb_categories_select_all" on kb_categories;
drop policy if exists "kb_categories_write_all" on kb_categories;
drop policy if exists "cat_select" on kb_categories;
drop policy if exists "cat_insert" on kb_categories;
drop policy if exists "cat_update" on kb_categories;
drop policy if exists "cat_delete" on kb_categories;

-- ② 新增 user_id 列（级联：删用户即删其分类）
alter table kb_categories
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

-- ③ 回填 user_id：优先取所属工作空间的 user_id，取不到则落到主账号
update kb_categories c
set user_id = coalesce(
  (select w.user_id from kb_workspaces w where w.id = c.workspace_id),
  (select id from auth.users where lower(email) = lower('test@test.com') limit 1)
)
where c.user_id is null;

-- ④ 回填 workspace_id（历史数据可能有 NULL）：按 platform + 同用户匹配
update kb_categories c
set workspace_id = w.id
from kb_workspaces w
where c.workspace_id is null
  and w.platform = c.platform
  and w.user_id = c.user_id;

-- ⑤ 索引
create index if not exists idx_kb_categories_user on kb_categories(user_id);

-- ⑥ 开启 RLS 并建立按用户隔离的策略
alter table kb_categories enable row level security;

drop policy if exists "cat_select_own" on kb_categories;
drop policy if exists "cat_insert_own" on kb_categories;
drop policy if exists "cat_update_own" on kb_categories;
drop policy if exists "cat_delete_own" on kb_categories;

create policy "cat_select_own" on kb_categories
  for select to authenticated using (auth.uid() = user_id);

create policy "cat_insert_own" on kb_categories
  for insert to authenticated with check (auth.uid() = user_id);

create policy "cat_update_own" on kb_categories
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "cat_delete_own" on kb_categories
  for delete to authenticated using (auth.uid() = user_id);

-- ⑦ auto user_id 触发器（重复 create or replace 保证幂等）
create or replace function public.set_auth_user_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is null then
    new.user_id := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_set_user_id_categories on kb_categories;
create trigger trg_set_user_id_categories
  before insert on kb_categories
  for each row execute function public.set_auth_user_id();

-- ⑧ 验证：rls_enabled 与 force_rls 应为 true，ghost_categories 应为 0
select relname, relrowsecurity as rls_enabled, relforcerowsecurity as force_rls
from pg_class
where relname = 'kb_categories';

select count(*) filter (where user_id is null) as ghost_categories
from kb_categories;