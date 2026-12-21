/**
 * SQLite → PostgreSQL 数据搬迁 SQL 生成器（第 6 步）
 * ------------------------------------------------------------
 * 用法：
 *   node migrations/migrate-sqlite-to-pg.mjs            # 打印到控制台
 *   node migrations/migrate-sqlite-to-pg.mjs out.sql    # 写入文件后交给 psql 执行
 *
 * 特点：
 *   - 只读打开 SQLite（po-knowledge-base.db 不改动，作为回滚备份）
 *   - 严格按外键依赖顺序生成 INSERT（kb_tree_nodes 按父子深度排序）
 *   - 单事务：BEGIN → TRUNCATE ... RESTART IDENTITY CASCADE → 插入 → setval → 行数自检 → COMMIT
 *   - 幂等：重复执行结果一致（每次先清空再导入）
 *   - 类型转换：0/1 → true/false；'YYYY-MM-DD HH:MM:SS' → 补 +08:00；ISO 原样
 */
import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const DB_FILE = path.join(PROJECT_ROOT, 'po-knowledge-base.db')

const outFile = process.argv[2] || ''
if (!fs.existsSync(DB_FILE)) {
  console.error(`找不到 SQLite 文件：${DB_FILE}`)
  process.exit(1)
}

const db = new Database(DB_FILE, { readonly: true })

// 每张表只迁 PG 实际存在的列（顺序与 postgres_schema.sql 一致）
const PLAN = [
  { table: 'kb_users', cols: ['id', 'email', 'password_hash', 'name', 'created_at', 'updated_at'] },
  { table: 'kb_workspaces', cols: ['id', 'user_id', 'platform', 'name', 'description', 'icon', 'color', 'sort_order', 'is_active', 'created_at'] },
  { table: 'kb_user_preferences', cols: ['user_id', 'active_workspace_id', 'updated_at'] },
  { table: 'kb_categories', cols: ['id', 'user_id', 'workspace_id', 'platform', 'name', 'description', 'icon', 'color', 'sort_order', 'is_active', 'created_at'] },
  { table: 'kb_tree_nodes', cols: ['id', 'user_id', 'workspace_id', 'platform', 'parent_id', 'name', 'description', 'node_type', 'sort_order', 'is_system', 'is_deleted', 'deleted_at', 'created_at', 'updated_at'] },
  { table: 'kb_sessions', cols: ['token', 'user_id', 'expires_at', 'created_at'] },
  { table: 'kb_topics', cols: ['id', 'user_id', 'platform', 'stage_id', 'no', 'title', 'description', 'article_count', 'status', 'sort_order', 'is_deleted', 'deleted_at', 'created_at', 'updated_at'] },
  { table: 'kb_articles', cols: ['id', 'user_id', 'platform', 'topic_id', 'title', 'summary', 'content', 'tags', 'word_count', 'attachment_path', 'attachment_url', 'attachment_name', 'embedding', 'is_deleted', 'deleted_at', 'created_at', 'updated_at'] },
  { table: 'kb_stage_resources', cols: ['id', 'user_id', 'platform', 'stage_no', 'name', 'file_name', 'file_type', 'size', 'file_url', 'storage_path', 'category', 'is_deleted', 'deleted_at', 'created_at', 'search_text', 'tags'] },
  { table: 'article_attachments', cols: ['id', 'user_id', 'article_id', 'file_name', 'file_url', 'file_type', 'object_path', 'created_at'] },
  { table: 'kb_entries', cols: ['id', 'user_id', 'platform', 'entry_type', 'title', 'content', 'link_url', 'created_at', 'updated_at'] },
  { table: 'kb_storage_purge_queue', cols: ['id', 'resource_id', 'storage_path', 'file_url', 'purged_at'] },
]

const BOOL_COLUMNS = new Set(['is_active', 'is_system', 'is_deleted'])
const INT_COLUMNS = new Set(['sort_order', 'article_count', 'word_count', 'id'])

function quote(v) {
  return `'${String(v).replace(/'/g, "''")}'`
}

function formatValue(col, v) {
  if (v === null || v === undefined) return 'NULL'
  if (BOOL_COLUMNS.has(col)) return v === 1 || v === true || v === '1' ? 'TRUE' : 'FALSE'
  if (INT_COLUMNS.has(col) && typeof v === 'number') return String(v)
  if (typeof v === 'number') return String(v)
  const s = String(v)
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return quote(s) // ISO（自带时区）
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return quote(`${s}+08`) // 本地时间 → 显式 +08:00
  return quote(s)
}

// 目录树按父子深度排序，保证 parent_id 外键先父后子
function sortTreeNodes(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const depthOf = (id, seen = new Set()) => {
    const row = byId.get(id)
    if (!row || !row.parent_id) return 0
    if (seen.has(id)) return 0 // 防御：异常环
    seen.add(id)
    return 1 + depthOf(row.parent_id, seen)
  }
  return rows
    .map((r) => ({ r, d: depthOf(r.id) }))
    .sort((a, b) => a.d - b.d || String(a.r.id).localeCompare(String(b.r.id)))
    .map((x) => x.r)
}

const lines = []
lines.push('\\encoding UTF8')
lines.push('\\set ON_ERROR_STOP on')
lines.push('SET standard_conforming_strings = on;')
lines.push('SET client_min_messages = warning;')
lines.push('BEGIN;')
lines.push('')
lines.push('-- 幂等清空（当前 PG 已验证为空，清空不丢已有数据）')
lines.push(`TRUNCATE ${PLAN.map((p) => `"${p.table}"`).join(', ')} RESTART IDENTITY CASCADE;`)
lines.push('')

const counts = {}
for (const { table, cols } of PLAN) {
  let rows = db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM "${table}"`).all()
  if (table === 'kb_tree_nodes') rows = sortTreeNodes(rows)
  counts[table] = rows.length
  const colSql = cols.map((c) => `"${c}"`).join(', ')
  lines.push(`-- ${table}: ${rows.length} 行`)
  for (const row of rows) {
    const values = cols.map((c) => formatValue(c, row[c])).join(', ')
    lines.push(`INSERT INTO "${table}" (${colSql}) VALUES (${values});`)
  }
  lines.push('')
}

// 重置自增序列（唯一 BIGSERIAL 表）
lines.push(`SELECT setval(
  pg_get_serial_sequence('kb_storage_purge_queue', 'id'),
  COALESCE((SELECT MAX(id) FROM kb_storage_purge_queue), 1),
  (SELECT MAX(id) IS NOT NULL FROM kb_storage_purge_queue)
);`)
lines.push('')

// 事务内行数自检：任何一张表不等则抛错回滚
lines.push('DO $$')
lines.push('BEGIN')
for (const [table, n] of Object.entries(counts)) {
  lines.push(`  IF (SELECT COUNT(*) FROM "${table}") <> ${n} THEN`)
  lines.push(`    RAISE EXCEPTION '行数不一致: ${table} 期望 ${n}，实际 %', (SELECT COUNT(*) FROM "${table}");`)
  lines.push('  END IF;')
}
lines.push('END $$;')
lines.push('')
lines.push('COMMIT;')
lines.push('')
lines.push('-- 提交后概览')
for (const [table, n] of Object.entries(counts)) {
  lines.push(`SELECT '${table}' AS table_name, COUNT(*) AS rows FROM "${table}";`)
}

const sql = lines.join('\n') + '\n'
if (outFile) {
  fs.writeFileSync(outFile, sql, 'utf-8')
  console.log(`已生成：${outFile}`)
  console.log(`表数 ${PLAN.length}，总行数 ${Object.values(counts).reduce((a, b) => a + b, 0)}`)
  for (const [t, n] of Object.entries(counts)) console.log(`  ${t}\t${n}`)
} else {
  process.stdout.write(sql)
}
db.close()
