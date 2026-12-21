// 初始化本地测试账号（test@test.com / 123456 / 米修）
// 用途：kb_users 为空导致无法登录时，写入一条可用测试账号。
// 运行：node init-local-user.js
// 严格限制：仅操作本地 PostgreSQL（.env 的 DATABASE_URL）中的 kb_users，不触碰其他模块。
// 说明：密码哈希格式（scrypt:盐:hash）与 server/pg-db.js 完全一致，已有账号可正常登录。

import 'dotenv/config'
import pg from 'pg'
import crypto from 'crypto'

const DATABASE_URL = String(process.env.DATABASE_URL || '').trim()
if (!DATABASE_URL) {
  console.error('未找到 DATABASE_URL，请检查项目根目录 .env（需先执行 migrations/postgres_schema.sql 建表）')
  process.exit(1)
}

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

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 })

async function main() {
  const email = EMAIL.trim().toLowerCase()
  const passwordHash = hashPassword(PASSWORD)

  const existing = await pool.query('SELECT id FROM kb_users WHERE lower(email) = $1', [email])
  if (existing.rowCount > 0) {
    await pool.query(
      'UPDATE kb_users SET password_hash = $1, name = $2, updated_at = now() WHERE lower(email) = $3',
      [passwordHash, NAME, email],
    )
    console.log(`已更新账号：${EMAIL}（密码已重置为 ${PASSWORD}）`)
  } else {
    const id = crypto.randomBytes(16).toString('hex')
    await pool.query(
      'INSERT INTO kb_users (id, email, password_hash, name) VALUES ($1, $2, $3, $4)',
      [id, email, passwordHash, NAME],
    )
    console.log(`已创建账号：${EMAIL} / ${PASSWORD}（name: ${NAME}）`)
  }

  // 读回校验：用 verifyPassword 同款逻辑确认该账号的密码可匹配
  const { rows } = await pool.query('SELECT * FROM kb_users WHERE lower(email) = $1', [email])
  const row = rows[0]
  if (row && verifyPassword(PASSWORD, row.password_hash)) {
    console.log(`校验通过：账号 ${row.email} 已就绪，可用 ${EMAIL} / ${PASSWORD} 登录。`)
  } else {
    console.error('校验失败：账号不存在或密码哈希未正确写入。')
    process.exitCode = 1
  }
}

main()
  .catch((e) => {
    console.error('执行失败：', e.message)
    process.exitCode = 1
  })
  .finally(() => pool.end())