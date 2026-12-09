-- ============================================================
-- kb_categories 增加 workspace_id 字段（多端分类隔离）
-- 目标：让「表单分类」与「工作空间」绑定，A 端只见 A 端分类、B 端只见 B 端分类。
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴全部 → Run
-- ============================================================

-- 1. 新增 workspace_id 字段（外键关联 kb_workspaces.id）
--    级联删除：删除工作空间时，其下的分类一并删除（分类属于工作空间配置）。
alter table kb_categories
  add column if not exists workspace_id uuid references kb_workspaces(id) on delete cascade;

-- 2. 回填：把已有的分类，按 platform 字段映射到对应工作空间的 id
update kb_categories c
set workspace_id = w.id
from kb_workspaces w
where c.workspace_id is null
  and w.platform = c.platform;

-- 3. 唯一约束从 (platform, name) 改为 (workspace_id, name)
--    这样同名分类可以在不同工作空间各自存在，互不冲突。
alter table kb_categories
  drop constraint if exists kb_categories_platform_name_key;
alter table kb_categories
  drop constraint if exists kb_categories_workspace_name_key;
alter table kb_categories
  add constraint kb_categories_workspace_name_key unique (workspace_id, name);

-- 4. 索引：加速按 workspace_id 过滤
create index if not exists idx_kb_categories_workspace_id
  on kb_categories (workspace_id);

-- 5. 授权：允许 anon / authenticated 读写（与现有 RLS 策略一致）
grant all on kb_categories to anon, authenticated;

-- 说明：
-- - kb_categories 的 platform 字段仍保留，仅用于「workspace_id 尚未写入」时的降级过滤。
-- - 前端 fetchCategories(workspaceId, platform) 优先按 workspace_id 过滤，
--   若 workspace_id 列不存在（PGRST204）会自动回退到 platform 过滤，平滑过渡。