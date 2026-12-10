-- ============================================================
-- kb_workspaces 改为「按用户隔离」：新增 user_id + 唯一约束 + RLS
-- 目标：新注册用户默认是「白板」，看不到任何预设工作空间。
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴全部 → Run
-- 注意：下方「回填」里的主账号邮箱请改成你自己的主账号（旧数据归属）。
-- ============================================================

-- ① 删除旧的「全局放开」策略（fixed_rls_policies.sql / add_admin_tables.sql 里建的）
drop policy if exists "ws_all"              on kb_workspaces;
drop policy if exists "kb_workspaces_select_all" on kb_workspaces;
drop policy if exists "kb_workspaces_write_all"  on kb_workspaces;
drop policy if exists "ws_select" on kb_workspaces;
drop policy if exists "ws_insert" on kb_workspaces;
drop policy if exists "ws_update" on kb_workspaces;
drop policy if exists "ws_delete" on kb_workspaces;

-- ② 新增 user_id 列（关联 auth.users，删用户时级联清理该用户的工作空间）
alter table kb_workspaces
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

-- ③ 回填历史数据：把现有工作空间全部归属到主账号（改成你的主账号邮箱）
update kb_workspaces
set user_id = (select id from auth.users where lower(email) = lower('test@test.com') limit 1)
where user_id is null;

-- ④ 平台标识从「全局唯一」改为「用户内唯一」
--    否则 A 用户建了「B端」后，B 用户就再也建不了自己的「B端」了。
alter table kb_workspaces drop constraint if exists kb_workspaces_platform_key;
alter table kb_workspaces drop constraint if exists kb_workspaces_user_platform_key;
alter table kb_workspaces
  add constraint kb_workspaces_user_platform_key unique (user_id, platform);

-- ⑤ 加速按 user_id 过滤
create index if not exists idx_kb_workspaces_user on kb_workspaces(user_id);

-- ⑥ 开启 RLS，并替换为「仅本人可见/可写」的策略（数据隔离最后一道防线）
alter table kb_workspaces enable row level security;

drop policy if exists "ws_select_own" on kb_workspaces;
drop policy if exists "ws_insert_own" on kb_workspaces;
drop policy if exists "ws_update_own" on kb_workspaces;
drop policy if exists "ws_delete_own" on kb_workspaces;

create policy "ws_select_own" on kb_workspaces
  for select to authenticated using (auth.uid() = user_id);
create policy "ws_insert_own" on kb_workspaces
  for insert to authenticated with check (auth.uid() = user_id);
create policy "ws_update_own" on kb_workspaces
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ws_delete_own" on kb_workspaces
  for delete to authenticated using (auth.uid() = user_id);

-- ⑦ 自动写入 user_id 的触发器（与 kb_tree_nodes 等 4 表一致，防止插入时 user_id 为空撞 RLS）
--    这里直接 create or replace 定义函数，保证本迁移自包含、独立可执行；
--    即使你没跑过 add_auth_user_id_rls.sql，也不会再报「函数不存在」。
create or replace function public.set_auth_user_id() returns trigger as $$
begin
  if new.user_id is null then
    new.user_id := auth.uid();
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_set_user_id_workspaces on kb_workspaces;
create trigger trg_set_user_id_workspaces
  before insert on kb_workspaces
  for each row execute function public.set_auth_user_id();

-- ============================================================
-- 验证查询（整段执行，确认迁移生效）
-- ============================================================

-- 1) user_id 列是否存在
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'kb_workspaces'
  and column_name = 'user_id';

-- 2) 回填后还有多少 user_id 为 null 的「幽灵」工作空间
select count(*) as null_user_ws_count from kb_workspaces where user_id is null;

-- 3) RLS 是否开启 + 策略生效
select relname as table_name,
       relrowsecurity as rls_enabled,
       relforcerowsecurity as force_rls
from pg_class
where relname = 'kb_workspaces';

select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'kb_workspaces';