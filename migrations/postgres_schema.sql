-- ============================================================
-- PO-Knowledge Base · PostgreSQL 建表脚本（本地纯 PG 版）
-- ------------------------------------------------------------
-- 适用：本机 PostgreSQL 13+（当前环境为 PostgreSQL 19，服务 postgresql-x64-19）
-- 说明：
--   - 本文件与 Supabase 版（migrations/postgres_schema.supabase.sql）字段一一对应，
--     仅移除线上专有语法，不改字段语义
--   - id / user_id 统一用 TEXT，保持本地 32 位无连字符 hex（与 SQLite 现网数据一致）
--   - 布尔列（is_deleted / is_system / is_active）用 BOOLEAN
--   - 时间戳统一用 TIMESTAMPTZ
--   - 全部语句幂等（IF NOT EXISTS），可重复执行
--   - 不包含 RLS、policy、auth.uid()、GRANT TO anon/authenticated/service_role
-- ============================================================

-- 0. 本地用户（替代 Supabase Auth；密码为 scrypt:<salt>:<hash>）
CREATE TABLE IF NOT EXISTS kb_users (
  id            TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT,
  role          TEXT NOT NULL DEFAULT 'user',      -- user / admin（管理员可预置账号）
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,     -- 停用后不可登录，已有 session 失效
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_users_email_lower ON kb_users (lower(email));

-- 1. 本地会话（token 为随机串）
CREATE TABLE IF NOT EXISTS kb_sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES kb_users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_sessions_user ON kb_sessions(user_id);

-- 2. 工作空间
CREATE TABLE IF NOT EXISTS kb_workspaces (
  id          TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id     TEXT,
  platform    TEXT NOT NULL,
  name        TEXT NOT NULL,
  description TEXT,
  icon        TEXT DEFAULT '知',
  color       TEXT DEFAULT '#2563eb',
  sort_order  INTEGER DEFAULT 999,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, platform)
);
CREATE INDEX IF NOT EXISTS idx_kb_workspaces_user ON kb_workspaces(user_id);

-- 3. 用户偏好
CREATE TABLE IF NOT EXISTS kb_user_preferences (
  user_id             TEXT PRIMARY KEY,
  active_workspace_id TEXT,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. 表单分类
CREATE TABLE IF NOT EXISTS kb_categories (
  id           TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id      TEXT,
  workspace_id TEXT REFERENCES kb_workspaces(id) ON DELETE CASCADE,
  platform     TEXT DEFAULT 'B端',
  name         TEXT NOT NULL,
  description  TEXT,
  icon         TEXT DEFAULT '📁',
  color        TEXT DEFAULT '#eff6ff',
  sort_order   INTEGER DEFAULT 999,
  is_active    BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name)
);
CREATE INDEX IF NOT EXISTS idx_kb_categories_user ON kb_categories(user_id);
CREATE INDEX IF NOT EXISTS idx_kb_categories_workspace ON kb_categories(workspace_id);

-- 5. 目录树节点
CREATE TABLE IF NOT EXISTS kb_tree_nodes (
  id           TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id      TEXT,
  workspace_id TEXT REFERENCES kb_workspaces(id) ON DELETE SET NULL,
  platform     TEXT NOT NULL DEFAULT 'B端',
  parent_id    TEXT REFERENCES kb_tree_nodes(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  description  TEXT,
  node_type    TEXT NOT NULL DEFAULT 'dir',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  is_system    BOOLEAN NOT NULL DEFAULT false,
  is_deleted   BOOLEAN NOT NULL DEFAULT false,
  deleted_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_tree_parent ON kb_tree_nodes(parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_kb_tree_alive ON kb_tree_nodes(is_deleted, parent_id);
CREATE INDEX IF NOT EXISTS idx_kb_tree_platform ON kb_tree_nodes(platform);
CREATE INDEX IF NOT EXISTS idx_kb_tree_workspace ON kb_tree_nodes(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kb_tree_user ON kb_tree_nodes(user_id);

-- 6. 专题
CREATE TABLE IF NOT EXISTS kb_topics (
  id            TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id       TEXT,
  platform      TEXT NOT NULL DEFAULT 'B端',
  stage_id      TEXT NOT NULL REFERENCES kb_tree_nodes(id) ON DELETE CASCADE,
  no            TEXT,
  title         TEXT NOT NULL,
  description   TEXT,
  article_count INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT '待补充',
  sort_order    INTEGER NOT NULL DEFAULT 999,
  is_deleted    BOOLEAN NOT NULL DEFAULT false,
  deleted_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_topics_stage ON kb_topics(stage_id);
CREATE INDEX IF NOT EXISTS idx_kb_topics_platform ON kb_topics(platform);
CREATE INDEX IF NOT EXISTS idx_kb_topics_user ON kb_topics(user_id);

-- 7. 文章
CREATE TABLE IF NOT EXISTS kb_articles (
  id              TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id         TEXT,
  platform        TEXT NOT NULL DEFAULT 'B端',
  topic_id        TEXT REFERENCES kb_topics(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  summary         TEXT,
  content         TEXT,
  tags            TEXT,
  word_count      INTEGER NOT NULL DEFAULT 0,
  attachment_path TEXT,
  attachment_url  TEXT,
  attachment_name TEXT,
  embedding       TEXT,
  is_deleted      BOOLEAN NOT NULL DEFAULT false,
  deleted_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_articles_topic ON kb_articles(topic_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_articles_platform ON kb_articles(platform);
CREATE INDEX IF NOT EXISTS idx_kb_articles_user ON kb_articles(user_id);

-- 8. 阶段配套资源
CREATE TABLE IF NOT EXISTS kb_stage_resources (
  id           TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id      TEXT,
  platform     TEXT NOT NULL DEFAULT 'B端',
  stage_no     TEXT NOT NULL,
  name         TEXT NOT NULL,
  file_name    TEXT,
  file_type    TEXT,
  size         TEXT,
  file_url     TEXT,
  storage_path TEXT,
  category     TEXT DEFAULT '其他分类',
  is_deleted   BOOLEAN NOT NULL DEFAULT false,
  deleted_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_stage ON kb_stage_resources(stage_no, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_platform ON kb_stage_resources(platform);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_user ON kb_stage_resources(user_id);

-- 9. 通用条目
CREATE TABLE IF NOT EXISTS kb_entries (
  id          TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id     TEXT,
  platform    TEXT NOT NULL DEFAULT 'B端',
  entry_type  TEXT NOT NULL,
  title       TEXT NOT NULL,
  content     TEXT,
  link_url    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_entries_type ON kb_entries(entry_type, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_entries_user ON kb_entries(user_id);

-- 10. 正文附件
CREATE TABLE IF NOT EXISTS article_attachments (
  id          TEXT PRIMARY KEY DEFAULT (replace(gen_random_uuid()::text, '-', '')),
  user_id     TEXT,
  article_id  TEXT NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
  file_name   TEXT NOT NULL,
  file_url    TEXT NOT NULL,
  file_type   TEXT,
  object_path TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_article_attachments_article ON article_attachments(article_id);

-- 11. Storage 清理队列
CREATE TABLE IF NOT EXISTS kb_storage_purge_queue (
  id           BIGSERIAL PRIMARY KEY,
  resource_id  TEXT,
  storage_path TEXT UNIQUE,
  file_url     TEXT,
  purged_at    TIMESTAMPTZ
);

-- 12. 与 SQLite 现网对齐的增量列（幂等；SQLite 曾用 ALTER 补齐）
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS search_text TEXT;  -- 附件正文/表格文本，供 AI 助手检索
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS tags TEXT;         -- P0 必查资源标记，与 kb_articles.tags 语义一致
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS edited_content TEXT;         -- 在线编辑后的表格/文本结构 JSON
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;       -- 最近一次保存编辑的时间
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS edit_history TEXT;           -- 旧版本快照 JSON 数组，用于撤销
ALTER TABLE kb_stage_resources ADD COLUMN IF NOT EXISTS original_search_text TEXT;   -- 首次编辑前的 search_text，用于恢复原文件
