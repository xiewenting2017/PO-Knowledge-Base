-- ============================================================
-- 修复：跑完 20261208_kb_articles_topic_uuid.sql 之后
--       kb_articles 等表的 anon/authenticated GRANT 被 ALTER TABLE 重置
-- 症状：permission denied for table kb_articles (42501)
-- 使用：Supabase SQL Editor → 整段执行一次（幂等，可重复执行）
-- ============================================================

-- 1) kb_articles / kb_topics
grant select, insert, update, delete on public.kb_articles to anon;
grant select, insert, update, delete on public.kb_articles to authenticated;
grant select, insert, update, delete on public.kb_topics  to anon;
grant select, insert, update, delete on public.kb_topics  to authenticated;

-- 2) 其他项目用到的表（保险）
grant select, insert, update, delete on public.kb_tree_nodes      to anon;
grant select, insert, update, delete on public.kb_tree_nodes      to authenticated;
grant select, insert, update, delete on public.kb_stage_resources to anon;
grant select, insert, update, delete on public.kb_stage_resources to authenticated;

-- 3) sequence 权限
grant usage on all sequences in schema public to anon;
grant usage on all sequences in schema public to authenticated;

-- 4) 验证：应返回 32 行（4 表 × 2 角色 × 4 权限）
-- select table_name, grantee, privilege_type
-- from information_schema.role_table_grants
-- where table_schema = 'public'
--   and table_name in ('kb_articles','kb_topics','kb_tree_nodes','kb_stage_resources')
--   and grantee in ('anon','authenticated')
-- order by table_name, grantee, privilege_type;
