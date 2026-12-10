-- ============================================================
-- kb_user_preferences：保存每个用户「上次启用的工作空间」(active_workspace_id)
-- 目标：登录后自动回到该用户上次使用的知识库，而不是固定回 B端。
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴全部 → Run
-- 幂等：可重复执行。
-- ============================================================

-- ① 建表（user_id 主键 = 每用户一行；active_workspace_id 可为空，表示还没启用过）
create table if not exists public.kb_user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active_workspace_id uuid,
  updated_at timestamptz not null default now()
);

-- ② 加速按 user_id 过滤
create index if not exists idx_kb_user_preferences_user on kb_user_preferences(user_id);

-- ③ 自动写入 user_id 的触发器（与 kb_workspaces 等表一致，防止插入时 user_id 为空撞 RLS）
--    这里直接 create or replace 定义函数，保证本迁移自包含、独立可执行。
create or replace function public.set_auth_user_id() returns trigger as $$
begin
  if new.user_id is null then
    new.user_id := auth.uid();
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_set_user_id_preferences on kb_user_preferences;
create trigger trg_set_user_id_preferences
  before insert on kb_user_preferences
  for each row execute function public.set_auth_user_id();

-- ④ 开启 RLS：仅本人可读/可写（upsert 需要 insert + update 两条策略）
alter table kb_user_preferences enable row level security;

drop policy if exists "kb_user_preferences_select_own" on kb_user_preferences;
drop policy if exists "kb_user_preferences_insert_own" on kb_user_preferences;
drop policy if exists "kb_user_preferences_update_own" on kb_user_preferences;

create policy "kb_user_preferences_select_own" on kb_user_preferences
  for select to authenticated using (auth.uid() = user_id);
create policy "kb_user_preferences_insert_own" on kb_user_preferences
  for insert to authenticated with check (auth.uid() = user_id);
create policy "kb_user_preferences_update_own" on kb_user_preferences
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- 说明：
-- - active_workspace_id 不建外键：登录恢复时先读偏好、再校验该工作空间是否属于本人，
--   工作空间被删除或被切换账号时不会因外键约束报错，前端会回退到「第一个工作空间 / 引导页」。
-- - 未执行本迁移时，前端 fetchUserPreference 会捕获「表不存在」并静默降级，不影响登录。
-- ============================================================