-- ============================================================
-- 角色菜单权限 + 多工作空间内容归属 + 移动/分享结构预留
-- 说明：
--   - 全部为增量变更（新增表 / 新增列 / 回填），不改既有列语义
--   - 幂等：可重复执行
--   - 保留 platform 字段与既有数据，不删除、不重命名
-- ============================================================

-- 1. 角色 → 菜单权限矩阵（super_admin 固定全量，仅 template_admin / user 可配置）
CREATE TABLE IF NOT EXISTS kb_role_menus (
  role       TEXT NOT NULL,
  menu_key   TEXT NOT NULL,
  allowed    BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (role, menu_key)
);

-- 种子：36 行（3 角色 × 12 菜单），已存在则跳过，避免覆盖管理员配置
INSERT INTO kb_role_menus (role, menu_key, allowed) VALUES
  ('super_admin','dashboard',TRUE),('super_admin','handform',TRUE),('super_admin','checklist',TRUE),
  ('super_admin','recent',TRUE),('super_admin','knowledge',TRUE),('super_admin','templates',TRUE),
  ('super_admin','user_management',TRUE),('super_admin','workspace_management',TRUE),('super_admin','category_management',TRUE),
  ('super_admin','menu_permissions',TRUE),('super_admin','system_settings',TRUE),('super_admin','help',TRUE),
  ('template_admin','dashboard',TRUE),('template_admin','handform',TRUE),('template_admin','checklist',TRUE),
  ('template_admin','recent',TRUE),('template_admin','knowledge',TRUE),('template_admin','templates',TRUE),
  ('template_admin','user_management',FALSE),('template_admin','workspace_management',FALSE),('template_admin','category_management',FALSE),
  ('template_admin','menu_permissions',FALSE),('template_admin','system_settings',FALSE),('template_admin','help',TRUE),
  ('user','dashboard',TRUE),('user','handform',TRUE),('user','checklist',TRUE),
  ('user','recent',TRUE),('user','knowledge',TRUE),('user','templates',FALSE),
  ('user','user_management',FALSE),('user','workspace_management',FALSE),('user','category_management',FALSE),
  ('user','menu_permissions',FALSE),('user','system_settings',FALSE),('user','help',TRUE)
ON CONFLICT (role, menu_key) DO NOTHING;

-- 历史 admin 角色兼容映射为 super_admin
UPDATE kb_users SET role = 'super_admin', updated_at = now() WHERE role = 'admin';

-- 2. 内容表归属字段补齐（workspace_id / owner_id / 分享预留字段）
ALTER TABLE kb_topics            ADD COLUMN IF NOT EXISTS workspace_id        TEXT;
ALTER TABLE kb_topics            ADD COLUMN IF NOT EXISTS owner_id            TEXT;
ALTER TABLE kb_topics            ADD COLUMN IF NOT EXISTS source_workspace_id TEXT;
ALTER TABLE kb_topics            ADD COLUMN IF NOT EXISTS share_mode          TEXT NOT NULL DEFAULT 'private';

ALTER TABLE kb_articles          ADD COLUMN IF NOT EXISTS workspace_id        TEXT;
ALTER TABLE kb_articles          ADD COLUMN IF NOT EXISTS owner_id            TEXT;
ALTER TABLE kb_articles          ADD COLUMN IF NOT EXISTS source_workspace_id TEXT;
ALTER TABLE kb_articles          ADD COLUMN IF NOT EXISTS share_mode          TEXT NOT NULL DEFAULT 'private';

ALTER TABLE kb_stage_resources   ADD COLUMN IF NOT EXISTS workspace_id        TEXT;
ALTER TABLE kb_stage_resources   ADD COLUMN IF NOT EXISTS owner_id            TEXT;
ALTER TABLE kb_stage_resources   ADD COLUMN IF NOT EXISTS category_id         TEXT;
ALTER TABLE kb_stage_resources   ADD COLUMN IF NOT EXISTS source_workspace_id TEXT;
ALTER TABLE kb_stage_resources   ADD COLUMN IF NOT EXISTS share_mode          TEXT NOT NULL DEFAULT 'private';

ALTER TABLE article_attachments  ADD COLUMN IF NOT EXISTS workspace_id        TEXT;
ALTER TABLE article_attachments  ADD COLUMN IF NOT EXISTS owner_id            TEXT;
ALTER TABLE article_attachments  ADD COLUMN IF NOT EXISTS source_workspace_id TEXT;
ALTER TABLE article_attachments  ADD COLUMN IF NOT EXISTS share_mode          TEXT NOT NULL DEFAULT 'private';

ALTER TABLE kb_tree_nodes        ADD COLUMN IF NOT EXISTS owner_id            TEXT;
ALTER TABLE kb_entries           ADD COLUMN IF NOT EXISTS workspace_id        TEXT;
ALTER TABLE kb_entries           ADD COLUMN IF NOT EXISTS owner_id            TEXT;

-- 3. 回填 owner_id（沿用 user_id，保持兼容）
UPDATE kb_topics           SET owner_id = user_id WHERE owner_id IS NULL;
UPDATE kb_articles         SET owner_id = user_id WHERE owner_id IS NULL;
UPDATE kb_stage_resources  SET owner_id = user_id WHERE owner_id IS NULL;
UPDATE article_attachments SET owner_id = user_id WHERE owner_id IS NULL;
UPDATE kb_tree_nodes       SET owner_id = user_id WHERE owner_id IS NULL;
UPDATE kb_entries          SET owner_id = user_id WHERE owner_id IS NULL;

-- 4. 回填 workspace_id（按 user_id + platform 匹配既有工作空间；无匹配的孤儿数据保持 NULL 不动）
UPDATE kb_tree_nodes n
SET workspace_id = w.id
FROM kb_workspaces w
WHERE n.workspace_id IS NULL AND w.user_id = n.user_id AND w.platform = n.platform;

UPDATE kb_categories c
SET workspace_id = w.id
FROM kb_workspaces w
WHERE c.workspace_id IS NULL AND w.user_id = c.user_id AND w.platform = c.platform;

UPDATE kb_topics t
SET workspace_id = w.id
FROM kb_workspaces w
WHERE t.workspace_id IS NULL AND w.user_id = t.user_id AND w.platform = t.platform;

UPDATE kb_articles a
SET workspace_id = w.id
FROM kb_workspaces w
WHERE a.workspace_id IS NULL AND w.user_id = a.user_id AND w.platform = a.platform;

UPDATE kb_stage_resources r
SET workspace_id = w.id
FROM kb_workspaces w
WHERE r.workspace_id IS NULL AND w.user_id = r.user_id AND w.platform = r.platform;

UPDATE kb_entries e
SET workspace_id = w.id
FROM kb_workspaces w
WHERE e.workspace_id IS NULL AND w.user_id = e.user_id AND w.platform = e.platform;

UPDATE article_attachments att
SET workspace_id = a.workspace_id,
    owner_id = COALESCE(att.owner_id, a.owner_id)
FROM kb_articles a
WHERE att.article_id = a.id AND att.workspace_id IS NULL;

-- 5. 回填资源 category_id（按 workspace_id + 分类名匹配）
UPDATE kb_stage_resources r
SET category_id = c.id
FROM kb_categories c
WHERE r.category_id IS NULL AND r.workspace_id = c.workspace_id AND r.category = c.name;

-- 6. 索引
CREATE INDEX IF NOT EXISTS idx_kb_topics_workspace ON kb_topics(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kb_topics_owner ON kb_topics(owner_id);
CREATE INDEX IF NOT EXISTS idx_kb_articles_workspace ON kb_articles(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kb_articles_owner ON kb_articles(owner_id);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_workspace ON kb_stage_resources(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_owner ON kb_stage_resources(owner_id);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_category ON kb_stage_resources(category_id);
CREATE INDEX IF NOT EXISTS idx_article_attachments_workspace ON article_attachments(workspace_id);
CREATE INDEX IF NOT EXISTS idx_article_attachments_owner ON article_attachments(owner_id);
CREATE INDEX IF NOT EXISTS idx_kb_tree_nodes_owner ON kb_tree_nodes(owner_id);
CREATE INDEX IF NOT EXISTS idx_kb_entries_workspace ON kb_entries(workspace_id);

-- 7. 分享结构预留（本期只实现「复制到我的空间」，复杂引用共享/权限继承后续接入）
CREATE TABLE IF NOT EXISTS kb_content_shares (
  id                  TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  content_type        TEXT NOT NULL,              -- article / resource / topic / attachment
  content_id          TEXT NOT NULL,
  source_workspace_id TEXT,
  target_user_id      TEXT,
  target_workspace_id TEXT,
  target_folder_id    TEXT,
  target_topic_id     TEXT,
  permission          TEXT NOT NULL DEFAULT 'read',   -- read / edit
  share_mode          TEXT NOT NULL DEFAULT 'copy',   -- copy / reference
  created_by          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_kb_content_shares_content ON kb_content_shares(content_type, content_id);
CREATE INDEX IF NOT EXISTS idx_kb_content_shares_target ON kb_content_shares(target_user_id, target_workspace_id);

-- 校验
SELECT role, COUNT(*) FILTER (WHERE allowed) AS allowed_count FROM kb_role_menus GROUP BY role ORDER BY role;
