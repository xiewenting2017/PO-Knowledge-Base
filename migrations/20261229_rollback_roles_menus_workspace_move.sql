-- ============================================================
-- 回滚：20261229_add_roles_menus_workspace_move.sql
-- 说明：仅回滚本次新增的表与列；历史 admin 角色不会被改回。
-- ============================================================

DROP TABLE IF EXISTS kb_content_shares;
DROP TABLE IF EXISTS kb_role_menus;

DROP INDEX IF EXISTS idx_kb_entries_workspace;
DROP INDEX IF EXISTS idx_kb_tree_nodes_owner;
DROP INDEX IF EXISTS idx_article_attachments_owner;
DROP INDEX IF EXISTS idx_article_attachments_workspace;
DROP INDEX IF EXISTS idx_kb_stage_resources_category;
DROP INDEX IF EXISTS idx_kb_stage_resources_owner;
DROP INDEX IF EXISTS idx_kb_stage_resources_workspace;
DROP INDEX IF EXISTS idx_kb_articles_owner;
DROP INDEX IF EXISTS idx_kb_articles_workspace;
DROP INDEX IF EXISTS idx_kb_topics_owner;
DROP INDEX IF EXISTS idx_kb_topics_workspace;

ALTER TABLE kb_entries          DROP COLUMN IF EXISTS owner_id;
ALTER TABLE kb_entries          DROP COLUMN IF EXISTS workspace_id;
ALTER TABLE kb_tree_nodes       DROP COLUMN IF EXISTS owner_id;

ALTER TABLE article_attachments DROP COLUMN IF EXISTS share_mode;
ALTER TABLE article_attachments DROP COLUMN IF EXISTS source_workspace_id;
ALTER TABLE article_attachments DROP COLUMN IF EXISTS owner_id;
ALTER TABLE article_attachments DROP COLUMN IF EXISTS workspace_id;

ALTER TABLE kb_stage_resources  DROP COLUMN IF EXISTS share_mode;
ALTER TABLE kb_stage_resources  DROP COLUMN IF EXISTS source_workspace_id;
ALTER TABLE kb_stage_resources  DROP COLUMN IF EXISTS category_id;
ALTER TABLE kb_stage_resources  DROP COLUMN IF EXISTS owner_id;
ALTER TABLE kb_stage_resources  DROP COLUMN IF EXISTS workspace_id;

ALTER TABLE kb_articles         DROP COLUMN IF EXISTS share_mode;
ALTER TABLE kb_articles         DROP COLUMN IF EXISTS source_workspace_id;
ALTER TABLE kb_articles         DROP COLUMN IF EXISTS owner_id;
ALTER TABLE kb_articles         DROP COLUMN IF EXISTS workspace_id;

ALTER TABLE kb_topics           DROP COLUMN IF EXISTS share_mode;
ALTER TABLE kb_topics           DROP COLUMN IF EXISTS source_workspace_id;
ALTER TABLE kb_topics           DROP COLUMN IF EXISTS owner_id;
ALTER TABLE kb_topics           DROP COLUMN IF EXISTS workspace_id;
