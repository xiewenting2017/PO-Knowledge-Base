/**
 * 本地 PostgreSQL → Supabase PostgreSQL 数据搬迁（路径 A：只迁库）
 * ------------------------------------------------------------
 * 用法：
 *   node migrations/migrate-local-pg-to-supabase.mjs --check      # 只读：连接 + 冲突检查
 *   node migrations/migrate-local-pg-to-supabase.mjs --dry-run    # 只读：统计将写入多少行
 *   node migrations/migrate-local-pg-to-supabase.mjs --apply      # 写云端（幂等，ON CONFLICT DO NOTHING）
 * 可选：--allow-existing  云端同名表已有数据时仍继续（默认中止，绝不覆盖）
 *
 * 连接：
 *   源库 = DATABASE_URL（本地）
 *   目标 = SUPABASE_DB_URL（云端，强制 SSL）
 *   任何日志都不打印连接串/密码，只打印 host 与库名
 */
import 'dotenv/config'
import pg from 'pg'

const { Pool } = pg

const SOURCE_URL = String(process.env.DATABASE_URL || '').trim()
const TARGET_URL = String(process.env.SUPABASE_DB_URL || '').trim()
const MODE = process.argv.includes('--apply')
  ? 'apply'
  : process.argv.includes('--dry-run')
    ? 'dry-run'
    : 'check'
const ALLOW_EXISTING = process.argv.includes('--allow-existing')

// 12 张业务表：严格按外键依赖顺序（父表在前）
const PLAN = [
  { table: 'kb_users', pk: 'id', cols: ['id', 'email', 'password_hash', 'name', 'created_at', 'updated_at'] },
  { table: 'kb_workspaces', pk: 'id', cols: ['id', 'user_id', 'platform', 'name', 'description', 'icon', 'color', 'sort_order', 'is_active', 'created_at'] },
  { table: 'kb_user_preferences', pk: 'user_id', cols: ['user_id', 'active_workspace_id', 'updated_at'] },
  { table: 'kb_categories', pk: 'id', cols: ['id', 'user_id', 'workspace_id', 'platform', 'name', 'description', 'icon', 'color', 'sort_order', 'is_active', 'created_at'] },
  { table: 'kb_tree_nodes', pk: 'id', cols: ['id', 'user_id', 'workspace_id', 'platform', 'parent_id', 'name', 'description', 'node_type', 'sort_order', 'is_system', 'is_deleted', 'deleted_at', 'created_at', 'updated_at'] },
  { table: 'kb_sessions', pk: 'token', cols: ['token', 'user_id', 'expires_at', 'created_at'] },
  { table: 'kb_topics', pk: 'id', cols: ['id', 'user_id', 'platform', 'stage_id', 'no', 'title', 'description', 'article_count', 'status', 'sort_order', 'is_deleted', 'deleted_at', 'created_at', 'updated_at'] },
  { table: 'kb_articles', pk: 'id', cols: ['id', 'user_id', 'platform', 'topic_id', 'title', 'summary', 'content', 'tags', 'word_count', 'attachment_path', 'attachment_url', 'attachment_name', 'embedding', 'is_deleted', 'deleted_at', 'created_at', 'updated_at'] },
  { table: 'kb_stage_resources', pk: 'id', cols: ['id', 'user_id', 'platform', 'stage_no', 'name', 'file_name', 'file_type', 'size', 'file_url', 'storage_path', 'category', 'is_deleted', 'deleted_at', 'created_at', 'search_text', 'tags'] },
  { table: 'article_attachments', pk: 'id', cols: ['id', 'user_id', 'article_id', 'file_name', 'file_url', 'file_type', 'object_path', 'created_at'] },
  { table: 'kb_entries', pk: 'id', cols: ['id', 'user_id', 'platform', 'entry_type', 'title', 'content', 'link_url', 'created_at', 'updated_at'] },
  { table: 'kb_storage_purge_queue', pk: 'id', cols: ['id', 'resource_id', 'storage_path', 'file_url', 'purged_at'] },
]
const BUSINESS_TABLES = PLAN.map((p) => p.table)

function describe(url) {
  try {
    const u = new URL(url)
    return `${u.hostname}:${u.port || 5432}${u.pathname}`
  } catch {
    return '（地址解析失败）'
  }
}

function makePool(url, { ssl = false, max = 2 } = {}) {
  return new Pool({
    connectionString: url,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    application_name: 'po-kb-migrate',
    ...(ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  })
}

function assertIdent(name) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`非法标识符: ${name}`)
  return `"${name}"`
}

function sortTreeNodes(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const depthOf = (id, seen = new Set()) => {
    const row = byId.get(id)
    if (!row || !row.parent_id) return 0
    if (seen.has(id)) return 0
    seen.add(id)
    return 1 + depthOf(row.parent_id, seen)
  }
  return rows.map((r) => ({ r, d: depthOf(r.id) })).sort((a, b) => a.d - b.d).map((x) => x.r)
}

async function readSource(pool) {
  const data = {}
  for (const { table, cols } of PLAN) {
    const res = await pool.query(`SELECT ${cols.map(assertIdent).join(', ')} FROM ${assertIdent(table)}`)
    data[table] = table === 'kb_tree_nodes' ? sortTreeNodes(res.rows) : res.rows
  }
  return data
}

async function listTargetTables(pool) {
  const res = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name`,
  )
  const out = []
  for (const row of res.rows) {
    const t = row.table_name
    const c = await pool.query(`SELECT COUNT(*)::bigint AS c FROM ${assertIdent(t)}`)
    out.push({ table: t, rows: Number(c.rows[0].c) })
  }
  return out
}

async function connectAndProbe(pool, label) {
  const r = await pool.query(
    `SELECT version() AS version, current_database() AS db, current_user AS usr, inet_server_addr()::text AS addr`,
  )
  const v = r.rows[0]
  console.log(`  ${label}: 数据库=${v.db} 用户=${v.usr} 服务端地址=${v.addr || 'n/a'}`)
  console.log(`  ${label}: 版本=${String(v.version).split(',')[0]}`)
}

async function run() {
  if (!SOURCE_URL) throw new Error('缺少 DATABASE_URL（本地源库）')
  if (!TARGET_URL) throw new Error('缺少 SUPABASE_DB_URL（云端目标库）')

  console.log(`模式: ${MODE}${ALLOW_EXISTING ? '（允许同名表已有数据）' : ''}`)
  console.log(`源库: ${describe(SOURCE_URL)}`)
  console.log(`目标: ${describe(TARGET_URL)}（SSL 强制）`)

  const source = makePool(SOURCE_URL)
  const target = makePool(TARGET_URL, { ssl: true, max: 2 })

  try {
    console.log('\n[1] 连接探测')
    await connectAndProbe(source, '本地')
    await connectAndProbe(target, '云端')

    console.log('\n[2] 云端 public schema 现有表')
    const targetTables = await listTargetTables(target)
    if (targetTables.length === 0) {
      console.log('  （空，没有任何业务表）')
    } else {
      for (const t of targetTables) console.log(`  ${t.table}\t${t.rows} 行`)
    }

    const conflict = targetTables.filter((t) => BUSINESS_TABLES.includes(t.table))
    const conflictNonEmpty = conflict.filter((t) => t.rows > 0)
    const conflictEmpty = conflict.filter((t) => t.rows === 0)

    console.log('\n[3] 冲突检查（本次要迁的 12 张表）')
    if (conflict.length === 0) {
      console.log('  PASS：云端没有同名业务表')
    } else {
      if (conflictEmpty.length) console.log(`  同名但空表：${conflictEmpty.map((t) => t.table).join(', ')}（可继续，建表语句幂等）`)
      if (conflictNonEmpty.length) {
        console.log('  存在数据的同名表（绝不覆盖）:')
        for (const t of conflictNonEmpty) console.log(`    - ${t.table}: ${t.rows} 行`)
      }
    }

    if (MODE === 'check') {
      const ext = await target.query(`SELECT extname FROM pg_extension WHERE extname IN ('pgcrypto','uuid-ossp')`)
      console.log(`\n[4] 扩展: ${ext.rows.length ? ext.rows.map((r) => r.extname).join(', ') : '（无 pgcrypto/uuid-ossp，gen_random_uuid 为 PG 内置，不影响）'}`)
      console.log('\n检查结束（未写入任何数据）')
      return
    }

    console.log('\n[4] 源库行数')
    const data = await readSource(source)
    let total = 0
    for (const { table } of PLAN) {
      console.log(`  ${table}\t${data[table].length}`)
      total += data[table].length
    }
    console.log(`  合计 ${total} 行`)

    if (MODE === 'dry-run') {
      console.log('\n干跑结束（未写入任何数据）')
      return
    }

    // ---- apply ----
    if (conflictNonEmpty.length && !ALLOW_EXISTING) {
      throw new Error(`云端已有数据的同名表：${conflictNonEmpty.map((t) => `${t.table}(${t.rows})`).join(', ')}；如确认可合并请加 --allow-existing`)
    }
    const missing = []
    for (const t of BUSINESS_TABLES) {
      if (!targetTables.some((x) => x.table === t)) missing.push(t)
    }
    if (missing.length) {
      throw new Error(`云端缺少表：${missing.join(', ')}；请先执行 migrations/postgres_schema.sql 建表`)
    }

    console.log('\n[5] 写入云端（单事务 + ON CONFLICT DO NOTHING）')
    const client = await target.connect()
    try {
      await client.query('BEGIN')
      for (const { table, pk, cols } of PLAN) {
        const rows = data[table]
        if (!rows.length) { console.log(`  ${table}: 0 行（跳过）`); continue }
        const colSql = cols.map(assertIdent).join(', ')
        const holders = cols.map((_, i) => `$${i + 1}`).join(', ')
        const sql = `INSERT INTO ${assertIdent(table)} (${colSql}) VALUES (${holders}) ON CONFLICT (${assertIdent(pk)}) DO NOTHING`
        let inserted = 0
        for (const row of rows) {
          const vals = cols.map((c) => (row[c] === undefined ? null : row[c]))
          const res = await client.query(sql, vals)
          inserted += res.rowCount
        }
        console.log(`  ${table}: 源 ${rows.length} 行，写入 ${inserted} 行`)
      }

      // 序列重置（唯一 BIGSERIAL 表）
      const seq = await client.query(
        `SELECT setval(pg_get_serial_sequence('kb_storage_purge_queue','id'),
                       COALESCE((SELECT MAX(id) FROM kb_storage_purge_queue), 1),
                       (SELECT MAX(id) IS NOT NULL FROM kb_storage_purge_queue)) AS v`,
      )
      console.log(`  kb_storage_purge_queue 序列 → ${seq.rows[0].v}`)

      console.log('\n[6] 行数比对（源 vs 云）')
      let mismatch = 0
      for (const { table } of PLAN) {
        const c = await client.query(`SELECT COUNT(*)::bigint AS c FROM ${assertIdent(table)}`)
        const got = Number(c.rows[0].c)
        const want = data[table].length
        const same = got === want || ALLOW_EXISTING
        if (!same) mismatch++
        console.log(`  ${same ? 'OK  ' : 'DIFF'} ${table}\t源 ${want} / 云 ${got}`)
      }
      if (mismatch) throw new Error(`有 ${mismatch} 张表行数不一致，已回滚`)
      await client.query('COMMIT')
      console.log('\n迁移完成并已提交')
    } catch (e) {
      try { await client.query('ROLLBACK') } catch {}
      throw e
    } finally {
      client.release()
    }
  } finally {
    await source.end().catch(() => {})
    await target.end().catch(() => {})
  }
}

run().catch((e) => {
  console.error(`\n失败：${e.message}`)
  process.exitCode = 1
})
