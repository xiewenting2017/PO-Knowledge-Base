-- ============================================================
-- 清理「小程序端 / 小程序产品知识库」名下的脏数据
-- 背景：之前 fetchTreeNodes 的兜底查询会把 B端目录泄露到新端。
--       现已修复前端隔离。本 SQL 用于清掉小程序端名下残留的
--       （可能是手动测试误建的）目录 / 专题 / 文章 / 附件，
--       让小程序端回到纯白板状态。
--
-- 使用方式：Supabase 控制台 → SQL Editor → 粘贴 → Run
-- 执行前可先把下面的 SELECT 跑一遍，确认要删的范围。
-- ============================================================

-- 【先确认范围】把 4 张表里 platform='小程序端' 的数据列出来看一眼：
-- select 'tree_nodes' as tbl, count(*) from kb_tree_nodes where platform = '小程序端'
-- union all
-- select 'topics', count(*) from kb_topics where platform = '小程序端'
-- union all
-- select 'articles', count(*) from kb_articles where platform = '小程序端'
-- union all
-- select 'stage_resources', count(*) from kb_stage_resources where platform = '小程序端';

-- ============================================================
-- 下面正式删除（按依赖顺序：先删子表，再删父表）
-- 注意：只删 platform='小程序端' 的行，绝不碰 B端/C端 数据。
-- ============================================================

-- 1) 先删文章（依附于专题/目录）
delete from kb_articles where platform = '小程序端';

-- 2) 删专题
delete from kb_topics where platform = '小程序端';

-- 3) 删配套资源 / 上传文件记录
delete from kb_stage_resources where platform = '小程序端';

-- 4) 最后删目录树节点（含父子）
delete from kb_tree_nodes where platform = '小程序端';

-- 5) （可选）如果小程序端的「工作空间」本身想删掉，放开下面这段：
-- delete from kb_workspaces where platform = '小程序端' and display_name like '%小程序产品知识库%';
-- 注意：删工作空间前，请先确认 kb_categories 已不依赖它（或会被级联删除）。
--       内置的「小程序端」默认工作空间不建议删，只删你自己新建的那个。

-- ============================================================
-- 执行完成后：小程序端即为空白板。
-- 左侧目录树会显示「暂无目录，点击下方新增」，右侧总览为 0。
-- 前端已修复隔离，新建工作空间不会再泄露其他端数据。
-- ============================================================
