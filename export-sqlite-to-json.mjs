// ============================================================
// export-sqlite-to-json.mjs
// 把本地 SQLite（po-knowledge-base.db）中所有 kb_* 表导出为 JSON，
// 同时生成对应的 PostgreSQL 建表 SQL（供线上 Supabase 直接执行）。
//
// 用法：
//   node export-sqlite-to-json.mjs
//
// 产物（写入 ./migrations/ 目录）：
//   - migrations/kb_workspaces.json
//   - migrations/kb_user_preferences.json
//   - migrations/kb_categories.json
//   - migrations/kb_tree_nodes.json
//   - migrations/kb_topics.json
//   - migrations/kb_articles.json
//   - migrations/kb_stage_resources.json
//   - migrations/kb_entries.json
//   - migrations/article_attachments.json
//   - migrations/postgres_schema.sql   ← PostgreSQL 建表语句
// ============================================================
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DB_FILE = path.join(__dirname, 'po-knowledge-base.db')
const OUT_DIR = path.join(__dirname, 'migrations')

const db = new Database(DB_FILE, { readonly: true })

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true })

// ---- 导出为 JSON ----
const TABLES = [
  'kb_workspaces',
  'kb_user_preferences',
  'kb_categories',
  'kb_tree_nodes',
  'kb_topics',
  'kb_articles',
  'kb_stage_resources',
  'kb_entries',
  'article_attachments',
]

const summary = []
for (const table of TABLES) {
  try {
    const rows = db.prepare(`SELECT * FROM "${table}"`).all()
    const outPath = path.join(OUT_DIR, `${table}.json`)
    fs.writeFileSync(outPath, JSON.stringify(rows, null, 2), 'utf-8')
    summary.push(`  ${table.padEnd(24)} ${String(rows.length).padStart(6)} rows  → migrations/${table}.json`)
  } catch (e) {
    summary.push(`  ${table.padEnd(24)} SKIP (${e.message})`)
  }
}

// ---- 生成 PostgreSQL 建表 SQL ----
// 关键映射：
//   SQLite TEXT PRIMARY KEY DEFAULT lower(hex(randomblob(16)))
//     → UUID PRIMARY KEY DEFAULT gen_random_uuid()
//   SQLite INTEGER 0/1 → BOOLEAN
//   SQLite TEXT 时间戳 → TIMESTAMPTZ DEFAULT now()
//   SQLite TEXT → TEXT
const postgresSchema = `-- ============================================================
-- PO-Knowledge Base · PostgreSQL 建表脚本（线上 Supabase）
-- 由 export-sqlite-to-json.mjs 自动生成；与 SQLite 版字段一一对应
-- 注意：
--   - id 统一为 UUID
--   - 布尔列（is_deleted / is_system / is_active）用 BOOLEAN
--   - 时间戳统一用 TIMESTAMPTZ
--   - platform 仅作显示/兼容，主关联走 workspace_id
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 0. 工作空间
CREATE TABLE IF NOT EXISTS kb_workspaces (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID,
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

-- 1. 用户偏好
CREATE TABLE IF NOT EXISTS kb_user_preferences (
  user_id             UUID PRIMARY KEY,
  active_workspace_id  UUID,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. 表单分类
CREATE TABLE IF NOT EXISTS kb_categories (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID,
  workspace_id UUID REFERENCES kb_workspaces(id) ON DELETE CASCADE,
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

-- 3. 目录树节点
CREATE TABLE IF NOT EXISTS kb_tree_nodes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID,
  workspace_id UUID REFERENCES kb_workspaces(id) ON DELETE SET NULL,
  platform    TEXT NOT NULL DEFAULT 'B端',
  parent_id   UUID REFERENCES kb_tree_nodes(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  node_type   TEXT NOT NULL DEFAULT 'dir',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_system   BOOLEAN NOT NULL DEFAULT false,
  is_deleted  BOOLEAN NOT NULL DEFAULT false,
  deleted_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kb_tree_parent ON kb_tree_nodes(parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_kb_tree_alive ON kb_tree_nodes(is_deleted, parent_id);
CREATE INDEX IF NOT EXISTS idx_kb_tree_platform ON kb_tree_nodes(platform);
CREATE INDEX IF NOT EXISTS idx_kb_tree_workspace ON kb_tree_nodes(workspace_id);
CREATE INDEX IF NOT EXISTS idx_kb_tree_user ON kb_tree_nodes(user_id);

-- 4. 专题
CREATE TABLE IF NOT EXISTS kb_topics (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID,
  platform      TEXT NOT NULL DEFAULT 'B端',
  stage_id      UUID NOT NULL REFERENCES kb_tree_nodes(id) ON DELETE CASCADE,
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

-- 5. 文章
CREATE TABLE IF NOT EXISTS kb_articles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID,
  platform        TEXT NOT NULL DEFAULT 'B端',
  topic_id        UUID REFERENCES kb_topics(id) ON DELETE CASCADE,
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

-- 6. 阶段配套资源
CREATE TABLE IF NOT EXISTS kb_stage_resources (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID,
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

-- 7. 通用条目
CREATE TABLE IF NOT EXISTS kb_entries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID,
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

-- 8. 正文附件
CREATE TABLE IF NOT EXISTS article_attachments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID,
  article_id  UUID NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
  file_name   TEXT NOT NULL,
  file_url    TEXT NOT NULL,
  file_type   TEXT,
  object_path TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_article_attachments_article ON article_attachments(article_id);

-- 9. Storage 清理队列
CREATE TABLE IF NOT EXISTS kb_storage_purge_queue (
  id           BIGSERIAL PRIMARY KEY,
  resource_id  TEXT,
  storage_path TEXT UNIQUE,
  file_url     TEXT,
  purged_at    TIMESTAMPTZ
);
`

fs.writeFileSync(path.join(OUT_DIR, 'postgres_schema.sql'), postgresSchema, 'utf-8')

db.close()

console.log('========================================')
console.log('  SQLite → JSON / PostgreSQL 导出完成')
console.log('========================================')
console.log(summary.join('\n'))
console.log(`\n  postgres_schema.sql → migrations/postgres_schema.sql`)
console.log(`\n输出目录: ${OUT_DIR}`)