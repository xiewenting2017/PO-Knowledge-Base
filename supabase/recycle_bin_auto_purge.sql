-- ============================================================
-- 回收站「7 天后自动彻底删除」定时任务 + Storage 清理队列
-- 在 Supabase SQL Editor 整段执行一次即可。
-- 除 cron.schedule 外均为幂等（扩展 / 列 / 表 / 触发器都有保护），
-- 重复执行前若已有同名任务需先 unschedule，见文末说明。
-- ============================================================

-- 1) 开启 pg_cron（定时任务扩展）
--    若此处报权限错，请改到 控制台 → Database → Extensions → 开启 pg_cron
create extension if not exists pg_cron;

-- 2) 补齐软删所需列（仅补不存在的列；重复执行无害）
--    kb_tree_nodes / kb_stage_resources 本就有 is_deleted + deleted_at，无需处理
alter table public.kb_topics   add column if not exists is_deleted boolean not null default false;
alter table public.kb_topics   add column if not exists deleted_at timestamptz;
alter table public.kb_articles add column if not exists is_deleted boolean not null default false;
alter table public.kb_articles add column if not exists deleted_at timestamptz;

-- 3) Storage 清理队列：附件被物理删除前，触发器先把 storage_path 登记进来（purged_at 留空=待清理）。
--    前端在启动/登录后静默读取 purged_at IS NULL 的记录，删除物理文件后把 purged_at 置为 now()。
create table if not exists public.kb_storage_purge_queue (
  id           bigserial primary key,
  resource_id  uuid,
  storage_path text unique,
  file_url     text,
  purged_at    timestamptz
);

create or replace function public.capture_deleted_storage()
returns trigger language plpgsql as $$
begin
  if old.storage_path is not null then
    insert into public.kb_storage_purge_queue (resource_id, storage_path, file_url)
    values (old.id, old.storage_path, old.file_url)
    on conflict (storage_path) do update set purged_at = null, resource_id = excluded.resource_id, file_url = excluded.file_url;
  end if;
  return old;
end $$;

drop trigger if exists trg_capture_deleted_storage on public.kb_stage_resources;
create trigger trg_capture_deleted_storage
before delete on public.kb_stage_resources
for each row execute function public.capture_deleted_storage();

-- 4) 每日定时任务：每天 03:00（UTC）执行一次
--    注意：UTC 03:00 = 北京时间上午 11:00；如需「北京时间凌晨 3 点」请改成 '0 19 * * *'
select cron.schedule(
  'purge_recycle_bin_daily',
  '0 3 * * *',
  $$
  -- 附件：先删 DB 记录（上面的触发器已把 storage_path 记入清理队列）
  delete from public.kb_stage_resources
   where is_deleted = true
     and deleted_at < now() - interval '7 days';

  -- 文章（软删文章；无 deleted_at 时退回用 updated_at 兜底）
  delete from public.kb_articles
   where is_deleted = true
     and coalesce(deleted_at, updated_at) < now() - interval '7 days';

  -- 专题（kb_articles.topic_id 为 on delete cascade，会连带清掉该专题下的文章）
  delete from public.kb_topics
   where is_deleted = true
     and deleted_at < now() - interval '7 days';

  -- 目录（保守版）：仅当该节点下没有任何「未删 / 未到期」的直接子节点时才删除，
  -- 避免 parent_id 的 on delete cascade 把还没到 7 天的子节点一并误删。
  -- 到期子节点数量会跨多天逐层消化，不会被重复处理。
  delete from public.kb_tree_nodes t
   where t.is_deleted = true
     and t.deleted_at < now() - interval '7 days'
     and not exists (
       select 1 from public.kb_tree_nodes c
        where c.parent_id = t.id
          and (c.is_deleted = false
               or (c.is_deleted = true and c.deleted_at >= now() - interval '7 days'))
     );
  $$
);

-- ============================================================
-- 验证 / 管理：
--   select * from cron.job;                                            -- 看任务
--   select * from cron.job_run_details order by start_time desc limit 10; -- 看运行记录
--
-- 重复执行本脚本前，先删掉已有同名任务，否则 cron.schedule 会报「任务已存在」：
--   select cron.unschedule('purge_recycle_bin_daily');
-- ============================================================