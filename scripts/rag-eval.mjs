// ============================================================
// RAG 全局问答评测脚本
// 用法：node scripts/rag-eval.mjs
// 前提：后端已启动（默认 http://localhost:8787）
// 说明：逐题调用 POST /api/ai/rag-answer（stream=false，一次性 JSON）
//   - 内容命中：回答包含 expected_keypoints 中至少 1 个关键词
//   - 来源正确：返回的 sources 标题中至少 1 个命中 expected_sources
//   - 应拒答：expected_refusal=true 时，回答需为「知识库中未找到相关信息」
//   - 准确率 < 85% 时以非零码退出
// ============================================================
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const BASE_URL = process.env.RAG_EVAL_BASE_URL || 'http://localhost:8787'
const PASS_THRESHOLD = 0.85

const evalJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'rag-eval.json'), 'utf-8'))
const { cases } = evalJson
const meta = evalJson.meta || {}

const REFUSAL_TEXT = '知识库中未找到相关信息'

function includesAny(text, keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0) return false
  const t = String(text || '').toLowerCase()
  return keywords.some((k) => t.includes(String(k).toLowerCase()))
}

async function callRag(question) {
  const t0 = Date.now()
  let httpStatus = 0
  let data = null
  let error = null
  try {
    const resp = await fetch(`${BASE_URL}/api/ai/rag-answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        user_id: meta.user_id,
        platform: meta.platform,
        stream: false,
      }),
    })
    httpStatus = resp.status
    data = await resp.json()
  } catch (e) {
    error = e?.message || String(e)
  }
  return { elapsedMs: Date.now() - t0, httpStatus, data, error }
}

function judge(c, result) {
  const content = String(result?.data?.content || '')
  const sources = Array.isArray(result?.data?.sources) ? result.data.sources : []
  const sourceTitles = sources.map((s) => String(s?.title || ''))

  let contentHit = false
  let sourceHit = false
  let refusalHit = false

  if (c.expected_refusal) {
    // 应拒答：回答需为拒答文案（允许前缀/后缀微调，包含核心短语即可）
    refusalHit = content.includes(REFUSAL_TEXT)
  } else {
    contentHit = includesAny(content, c.expected_keypoints)
    sourceHit = sourceTitles.some((t) =>
      (c.expected_sources || []).some((es) => t.includes(es) || es.includes(t))
    )
  }

  // 题目「整体命中」判定：
  //  - 普通题：内容命中 且 来源命中
  //  - 应拒答题：拒答命中
  const passed = c.expected_refusal ? refusalHit : (contentHit && sourceHit)

  return { content, sourceTitles, contentHit, sourceHit, refusalHit, passed }
}

async function main() {
  console.log(`[rag-eval] 评测集：${cases.length} 题 | 后端：${BASE_URL} | 阈值：${PASS_THRESHOLD * 100}%\n`)

  let passedCount = 0
  const rows = []

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]
    const result = await callRag(c.question)
    const j = judge(c, result)
    if (j.passed) passedCount++

    rows.push({ idx: i + 1, ...c, ...j, elapsedMs: result.elapsedMs, error: result.error })
    const tag = j.passed ? 'PASS' : 'FAIL'
    console.log(`#${String(i + 1).padStart(2)} [${tag}] ${c.question}  (${result.elapsedMs}ms)`)
    if (c.expected_refusal) {
      console.log(`      期望拒答=${j.refusalHit} | 回答="${j.content.slice(0, 60)}"`)
    } else {
      console.log(`      内容命中=${j.contentHit} 来源命中=${j.sourceHit} | 来源=${j.sourceTitles.join(' / ') || '(无)'}`)
      console.log(`      回答="${j.content.slice(0, 80).replace(/\n/g, ' ')}"`)
    }
    if (result.error) console.log(`      请求异常: ${result.error}`)
  }

  const accuracy = passedCount / cases.length
  console.log('\n========== 汇总 ==========')
  console.log(`通过: ${passedCount}/${cases.length}  准确率: ${(accuracy * 100).toFixed(1)}%  阈值: ${PASS_THRESHOLD * 100}%`)

  const fails = rows.filter((r) => !r.passed)
  if (fails.length) {
    console.log('\n未通过题目：')
    for (const f of fails) {
      console.log(`  #${f.idx} ${f.question}  (内容=${f.contentHit} 来源=${f.sourceHit} 拒答=${f.refusalHit})`)
    }
  }

  if (accuracy < PASS_THRESHOLD) {
    console.error(`\n[rag-eval] 准确率 ${(accuracy * 100).toFixed(1)}% < ${PASS_THRESHOLD * 100}%，评测未通过`)
    process.exit(1)
  }
  console.log('\n[rag-eval] 评测通过')
  process.exit(0)
}

main().catch((e) => {
  console.error('[rag-eval] 运行异常:', e)
  process.exit(2)
})
