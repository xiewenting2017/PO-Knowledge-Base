-- ============================================================
-- PO-Knowledge Base · 本地认证表（SQLite）
-- 仅本地使用，替代 Supabase Auth；密码以 scrypt 哈希存储
-- 执行：node -e "import('./server/local-db.js')" 或由 server.js 启动时自动创建
-- ============================================================

CREATE TABLE IF NOT EXISTS kb_users (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,                       -- scrypt:<salt>:<hash>
  name          TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kb_sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES kb_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kb_sessions_user ON kb_sessions(user_id);
