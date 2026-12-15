// 初始化本地测试账号（test@test.com / 123456 / 米修）
// 用途：kb_users 为空导致无法登录时，写入一条可用测试账号。
// 运行：node init-local-user.js
// 严格限制：仅操作本地 SQLite（po-knowledge-base.db）与认证逻辑，不触碰其他模块。

import Database from 'better-sqlite3'
import crypto from 'crypto'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// 与 server/local-db.js 中 DB_FILE 指向同一数据库文件：项目根目录 po-knowledge-base.db
const PROJECT_ROOT = path.resolve(__dirname)
const DB_FILE = path.join(PROJECT_ROOT, 'po-knowledge-base.db')

const EMAIL = 'test@test.com'
const PASSWORD = '123456'
const NAME = '米修'

// ===== 与登录逻辑（server/local-db.js hashPassword / verifyPassword）完全一致 =====
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored || '').split(':')
    if (scheme !== 'scrypt' || !salt || !hash) return false
    const calc = crypto.scryptSync(String(password), salt, 64).toString('hex')
    const a = Buffer.from(calc, 'hex')
    const b = Buffer.from(hash, 'hex')
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

const db = new Database(DB_FILE)

// 确保认证表存在（幂等，与 server/local-db.js 启动逻辑一致）
const authSql = path.join(PROJECT_ROOT, 'supabase', 'sqlite_auth.sql')
if (fs.existsSync(authSql)) {
  db.exec(fs.readFileSync(authSql, 'utf-8'))
} else {
  db.exec(`
    CREATE TABLE IF NOT EXISTS kb_users (
      id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      name          TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
}

const email = EMAIL.trim().toLowerCase()
const passwordHash = hashPassword(PASSWORD)

const existing = db.prepare('SELECT id FROM kb_users WHERE email = ?').get(email)
if (existing) {
  db.prepare('UPDATE kb_users SET password_hash = ?, name = ? WHERE email = ?')
    .run(passwordHash, NAME, email)
  console.log(`已更新账号：${EMAIL}（密码已重置为 ${PASSWORD}）`)
} else {
  const id = crypto.randomBytes(16).toString('hex')
  db.prepare('INSERT INTO kb_users (id, email, password_hash, name) VALUES (?, ?, ?, ?)')
    .run(id, email, passwordHash, NAME)
  console.log(`已创建账号：${EMAIL} / ${PASSWORD}（name: ${NAME}）`)
}

// 读回校验：用 verifyPassword 同款逻辑确认该账号的密码可匹配
const row = db.prepare('SELECT * FROM kb_users WHERE email = ?').get(email)
if (row && verifyPassword(PASSWORD, row.password_hash)) {
  console.log(`校验通过：账号 ${row.email} 已就绪，可用 ${EMAIL} / ${PASSWORD} 登录。`)
} else {
  console.error('校验失败：账号不存在或密码哈希未正确写入。')
  process.exitCode = 1
}

db.close()