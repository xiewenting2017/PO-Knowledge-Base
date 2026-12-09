-- ============================================================
-- 登录注册前准备：给 4 张核心表接入 user_id + 按用户隔离的 RLS
-- 目标数据库：Supabase (PostgreSQL)
-- 使用方式：Supabase 控制台 → SQL Editor，按顺序分 3 步执行
--   【第 ① 步】加列（可随时执行，幂等）
--   【第 ② 步】回填历史数据（务必先注册 test@test.com 再执行）
--   【第 ③ 步】替换为「仅本人」的 RLS 策略（改完匿名将无法读写，请确认应用已接登录）
-- ============================================================

-- ------------------------------------------------------------
-- ① 加 user_id 列（uuid，关联 auth.users.id；on delete cascade = 删用户时级联清理其数据）
-- ------------------------------------------------------------
alter table kb_tree_nodes      add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table kb_topics          add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table kb_articles        add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table kb_stage_resources add column if not exists user_id uuid references auth.users(id) on delete cascade;

create index if not exists idx_kb_tree_nodes_user      on kb_tree_nodes(user_id);
create index if not exists idx_kb_topics_user          on kb_topics(user_id);
create index if not exists idx_kb_articles_user        on kb_articles(user_id);
create index if not exists idx_kb_stage_resources_user on kb_stage_resources(user_id);

-- ------------------------------------------------------------
-- ② 回填历史数据（★★ 先注册 test@test.com 再执行本段 ★★）
--    请在 Authentication → Users 里确认 test@test.com 已存在，
--    否则子查询查不到 id，历史数据不会被绑定，之后就会被 RLS 挡住看不到。
-- ------------------------------------------------------------
update kb_tree_nodes
set user_id = (select id from auth.users where lower(email) = lower('test@test.com') limit 1)
where user_id is null;

update kb_topics
set user_id = (select id from auth.users where lower(email) = lower('test@test.com') limit 1)
where user_id is null;

update kb_articles
set user_id = (select id from auth.users where lower(email) = lower('test@test.com') limit 1)
where user_id is null;

update kb_stage_resources
set user_id = (select id from auth.users where lower(email) = lower('test@test.com') limit 1)
where user_id is null;

-- ------------------------------------------------------------
-- ③ 替换开放的「匿名全放开」策略为「只能读写本人数据」
--    ★ 改完后：匿名访问将看不到任何数据，应用必须登录后才能读写 ★
-- ------------------------------------------------------------
alter table kb_tree_nodes      enable row level security;
alter table kb_topics          enable row level security;
alter table kb_articles        enable row level security;
alter table kb_stage_resources enable row level security;

-- 删除旧的全放开策略
drop policy if exists "anon all"                     on kb_tree_nodes;
drop policy if exists "anon all"                     on kb_topics;
drop policy if exists "anon all on kb_articles"        on kb_articles;
drop policy if exists "anon all on kb_stage_resources" on kb_stage_resources;

-- 新建「仅本人」策略（select/insert/update/delete 一体）
create policy "own tree"      on kb_tree_nodes      for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own topics"    on kb_topics          for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own articles"  on kb_articles        for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own resources" on kb_stage_resources for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ------------------------------------------------------------
-- ④ 自动写入 user_id 的触发器：
--    插入时若未显式带 user_id，则自动绑定为当前登录用户 auth.uid()，
--    避免应用插入因 user_id 为空而撞上 RLS 的 with check 校验。
-- ------------------------------------------------------------
create or replace function public.set_auth_user_id() returns trigger as $$
begin
  if new.user_id is null then
    new.user_id := auth.uid();
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_set_user_id_tree      on kb_tree_nodes;
drop trigger if exists trg_set_user_id_topics    on kb_topics;
drop trigger if exists trg_set_user_id_articles  on kb_articles;
drop trigger if exists trg_set_user_id_resources on kb_stage_resources;

create trigger trg_set_user_id_tree      before insert on kb_tree_nodes      for each row execute function public.set_auth_user_id();
create trigger trg_set_user_id_topics    before insert on kb_topics          for each row execute function public.set_auth_user_id();
create trigger trg_set_user_id_articles  before insert on kb_articles        for each row execute function public.set_auth_user_id();
create trigger trg_set_user_id_resources before insert on kb_stage_resources for each row execute function public.set_auth_user_id();

-- ------------------------------------------------------------
-- ⑤ 权限：确保 authenticated 角色拥有表权限（登录后走 authenticated 角色）
-- ------------------------------------------------------------
grant select, insert, update, delete on public.kb_tree_nodes      to authenticated;
grant select, insert, update, delete on public.kb_topics          to authenticated;
grant select, insert, update, delete on public.kb_articles        to authenticated;
grant select, insert, update, delete on public.kb_stage_resources to authenticated;

-- ============================================================
-- 验证命令（逐条单独执行查看结果）
-- ============================================================
-- -- 1) 4 张表是否都有 user_id 列
-- select table_name, column_name, data_type
-- from information_schema.columns
-- where table_schema = 'public'
--   and table_name in ('kb_tree_nodes','kb_topics','kb_articles','kb_stage_resources')
--   and column_name = 'user_id';

-- -- 2) 历史数据是否已回填（每张表 user_id 为 null 的行数应为 0）
-- select 'kb_tree_nodes' t, count(*) filter (where user_id is null) as null_cnt from kb_tree_nodes
-- union all select 'kb_topics',      count(*) filter (where user_id is null) from kb_topics
-- union all select 'kb_articles',    count(*) filter (where user_id is null) from kb_articles
-- union all select 'kb_stage_resources', count(*) filter (where user_id is null) from kb_stage_resources;

-- -- 3) 确认新策略已生效（应能看到每条策略名）
-- select tablename, policyname from pg_policies
-- where schemaname = 'public'
--   and tablename in ('kb_tree_nodes','kb_topics','kb_articles','kb_stage_resources')
-- order by tablename, policyname;