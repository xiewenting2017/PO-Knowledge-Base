-- ============================================================
-- PO-Knowledge Base · SQLite 建表脚本
-- 根据当前项目功能（多端知识库 / 目录树 / 专题 / 文章 / 附件 / 回收站 / 管理中心）整理
-- 使用方式：
--   sqlite3 po-knowledge-base.db < supabase/sqlite_schema.sql
--   或：python -c "import sqlite3;c=sqlite3.connect('po-knowledge-base.db');c.executescript(open('supabase/sqlite_schema.sql',encoding='utf-8').read());c.commit()"
-- 说明：
--   - SQLite 无 uuid 类型，统一用 TEXT 存 UUID 字符串（默认值用 lower(hex(randomblob(16))) 生成）
--   - SQLite 无 timestamptz，统一用 TEXT 存 ISO8601 时间字符串（默认 CURRENT_TIMESTAMP）
--   - 已开启外键约束（PRAGMA foreign_keys = ON），级联行为与 Supabase 版保持一致
-- ============================================================

PRAGMA foreign_keys = ON;

-- ------------------------------------------------------------
-- 0. 工作空间（多端知识库：B端 / C端 / 小程序端）
--    按 user_id 隔离；同一用户下 platform 唯一
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_workspaces (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT,                                    -- 关联 auth 用户（SQLite 无 auth.users，保留文本 id）
  platform    TEXT NOT NULL,                           -- B端 / C端 / 小程序端
  name        TEXT NOT NULL,
  description TEXT,
  icon        TEXT DEFAULT '知',
  color       TEXT DEFAULT '#2563eb',
  sort_order  INTEGER DEFAULT 999,
  is_active   INTEGER NOT NULL DEFAULT 1,              -- 0/1 代替 boolean
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, platform)
);
CREATE INDEX IF NOT EXISTS idx_kb_workspaces_user ON kb_workspaces(user_id);

-- ------------------------------------------------------------
-- 1. 用户偏好：记录每个用户上次启用的工作空间
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_user_preferences (
  user_id             TEXT PRIMARY KEY,                -- 每用户一行
  active_workspace_id TEXT,                            -- 不建外键（与线上一致，避免工作空间被删时报错）
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------
-- 2. 表单分类（手边表单类型，按 user_id + workspace_id 隔离）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_categories (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id      TEXT,
  workspace_id TEXT REFERENCES kb_workspaces(id) ON DELETE CASCADE,
  platform     TEXT DEFAULT 'B端',
  name         TEXT NOT NULL,
  description  TEXT,
  icon         TEXT DEFAULT '📁',
  color        TEXT DEFAULT '#eff6ff',
  sort_order   INTEGER DEFAULT 999,
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, name)
);
CREATE INDEX IF NOT EXISTS idx_kb_categories_user ON kb_categories(user_id);
CREATE INDEX IF NOT EXISTS idx_kb_categories_workspace ON kb_categories(workspace_id);

-- ------------------------------------------------------------
-- 3. 左侧知识目录树节点
--    parent_id 为 NULL 表示顶级节点；is_deleted=1 表示进回收站
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_tree_nodes (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT,
  workspace_id TEXT,                                -- 关联 kb_workspaces.id（迁移到 PostgreSQL 后优先用此列关联）
  platform    TEXT NOT NULL DEFAULT 'B端',          -- 仅作显示/兼容，不再作为主查询条件
  parent_id   TEXT REFERENCES kb_tree_nodes(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  node_type   TEXT NOT NULL DEFAULT 'dir',             -- dir / doc / form
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_system   INTEGER NOT NULL DEFAULT 0,              -- 系统锁定节点（00-10 阶段）
  is_deleted  INTEGER NOT NULL DEFAULT 0,              -- 软删除（回收站）
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_tree_parent ON kb_tree_nodes(parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_kb_tree_alive ON kb_tree_nodes(is_deleted, parent_id);
CREATE INDEX IF NOT EXISTS idx_kb_tree_platform ON kb_tree_nodes(platform);
CREATE INDEX IF NOT EXISTS idx_kb_tree_user ON kb_tree_nodes(user_id);

-- ------------------------------------------------------------
-- 4. 专题表（专题目录，stage_id 关联 kb_tree_nodes.id）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_topics (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id       TEXT,
  platform      TEXT NOT NULL DEFAULT 'B端',
  stage_id      TEXT NOT NULL,                         -- 关联节点 id (kb_tree_nodes.id)
  no            TEXT,                                  -- 专题编号（如 01 / 02）
  title         TEXT NOT NULL,
  description   TEXT,
  article_count INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT '待补充',        -- 待补充 / 草稿中 / 已完成评审
  sort_order    INTEGER NOT NULL DEFAULT 999,
  is_deleted    INTEGER NOT NULL DEFAULT 0,
  deleted_at    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_topics_stage ON kb_topics(stage_id);
CREATE INDEX IF NOT EXISTS idx_kb_topics_platform ON kb_topics(platform);
CREATE INDEX IF NOT EXISTS idx_kb_topics_user ON kb_topics(user_id);

-- ------------------------------------------------------------
-- 5. 文章表（富文本内容）
--    topic_id 关联 kb_topics.id（UUID）；早期为 text，已迁移为 uuid
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_articles (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id         TEXT,
  platform        TEXT NOT NULL DEFAULT 'B端',
  topic_id        TEXT REFERENCES kb_topics(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  summary         TEXT,
  content         TEXT,                                -- 富文本 HTML（TipTap 输出）
  tags            TEXT,                                -- 标签，例如 'P0'
  word_count      INTEGER NOT NULL DEFAULT 0,
  attachment_path TEXT,                                -- 附件在 Storage 里的真实路径
  attachment_url  TEXT,                                -- 附件公开下载 URL
  attachment_name TEXT,                                -- 附件原始文件名
  embedding       TEXT,                                -- 预留：向量检索 embedding（后续接入嵌入模型 + sqlite-vec）
  is_deleted      INTEGER NOT NULL DEFAULT 0,
  deleted_at      TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_articles_topic ON kb_articles(topic_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_articles_platform ON kb_articles(platform);
CREATE INDEX IF NOT EXISTS idx_kb_articles_user ON kb_articles(user_id);

-- ------------------------------------------------------------
-- 6. 阶段配套资源表（节点详情页的「配套资源」列表）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_stage_resources (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id      TEXT,
  platform     TEXT NOT NULL DEFAULT 'B端',
  stage_no     TEXT NOT NULL,                          -- 关联阶段编号 / 节点 ID
  name         TEXT NOT NULL,                          -- 资源名称（用户填写）
  file_name    TEXT,                                   -- 原始文件名
  file_type    TEXT,                                   -- 文件类型图标分类，例如 'docx' / 'xlsx' / 'md'
  size         TEXT,                                   -- 展示用大小，例如 '12.5 KB'
  file_url     TEXT,                                   -- 公开下载 URL（Supabase Storage）
  storage_path TEXT,                                   -- Storage 内对象路径，用于彻底删除时清理物理文件
  category     TEXT DEFAULT '其他分类',
  search_text  TEXT,                                   -- 从 docx/xlsx/md/txt 抽取的正文，供 AI 助手按内容检索
  tags         TEXT,                                   -- 标签，例如 'P0'（与 kb_articles.tags 语义一致）
  is_deleted   INTEGER NOT NULL DEFAULT 0,
  deleted_at   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_stage ON kb_stage_resources(stage_no, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_platform ON kb_stage_resources(platform);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_user ON kb_stage_resources(user_id);
CREATE INDEX IF NOT EXISTS idx_kb_stage_resources_tags ON kb_stage_resources(tags);

-- ------------------------------------------------------------
-- 7. 通用条目表（待补充 / 元信息与规范 / 源料归档 共用）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_entries (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT,
  platform    TEXT NOT NULL DEFAULT 'B端',
  entry_type  TEXT NOT NULL,                           -- pending / meta / archive
  title       TEXT NOT NULL,
  content     TEXT,
  link_url    TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_entries_type ON kb_entries(entry_type, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_entries_user ON kb_entries(user_id);

-- ------------------------------------------------------------
-- 8. 正文附件表（articles 的附件明细）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS article_attachments (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT,
  article_id  TEXT NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
  file_name   TEXT NOT NULL,
  file_url    TEXT NOT NULL,
  file_type   TEXT,
  object_path TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_article_attachments_article ON article_attachments(article_id);

-- ------------------------------------------------------------
-- 9. Storage 清理队列（回收站 7 天自动彻底删除后，待清理的物理文件）
--    purged_at 为 NULL 表示待清理；前端启动后静默读取并删除物理文件
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kb_storage_purge_queue (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id  TEXT,
  storage_path TEXT UNIQUE,
  file_url     TEXT,
  purged_at    TEXT
);

-- ------------------------------------------------------------
-- 10. 回收站清理触发器：附件被物理删除前，先把 storage_path 登记进清理队列
--     （对应 Supabase 版的 capture_deleted_storage 触发器）
-- ------------------------------------------------------------
CREATE TRIGGER IF NOT EXISTS trg_capture_deleted_storage
BEFORE DELETE ON kb_stage_resources
FOR EACH ROW
WHEN OLD.storage_path IS NOT NULL
BEGIN
  INSERT INTO kb_storage_purge_queue (resource_id, storage_path, file_url)
  VALUES (OLD.id, OLD.storage_path, OLD.file_url)
  ON CONFLICT (storage_path) DO UPDATE SET
    purged_at    = NULL,
    resource_id  = excluded.resource_id,
    file_url     = excluded.file_url;
END;

-- ============================================================
-- 初始化默认数据（可选，按需保留）
-- ============================================================
INSERT OR IGNORE INTO kb_workspaces (platform, name, description, icon, color, sort_order)
VALUES
  ('B端',     'B端产品知识库',   '面向 B端产品全流程的个人知识资产库', '知', '#2563eb', 1),
  ('C端',     'C端产品知识库',   '面向 C端产品的增长与体验知识库',     '知', '#7c3aed', 2),
  ('小程序端', '小程序端知识库', '微信 / 支付宝小程序产品与运营知识库', '知', '#059669', 3);
