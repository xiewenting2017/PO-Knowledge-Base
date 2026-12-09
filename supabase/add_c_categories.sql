-- ============================================================
-- 给 C 端补充 3 个默认分类（便于测试分类隔离）
-- 前置：需已执行 add_workspace_id_to_categories.sql（已加 workspace_id 字段与唯一约束）
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴 → Run
-- ============================================================

insert into kb_categories (platform, workspace_id, name, description, icon, color, sort_order)
values
  ('C端', (select id from kb_workspaces where platform = 'C端'), 'C端体验设计', 'C 端产品体验、交互与视觉设计', '🎨', '#f0fdf4', 1),
  ('C端', (select id from kb_workspaces where platform = 'C端'), 'C端用户增长', '拉新、促活、留存与增长实验',       '📈', '#fefce8', 2),
  ('C端', (select id from kb_workspaces where platform = 'C端'), 'C端数据分析', '埋点、漏斗与行为数据分析',           '📊', '#eff6ff', 3)
on conflict (workspace_id, name) do nothing;