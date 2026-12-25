// 文章正文格式统一工具（无第三方依赖）：
// - kb_articles.content 统一存 HTML 富文本（与 TipTap 编辑器、AI 一键整理、详情页 prose 渲染一致）
// - 存量纯文本 / Markdown 文章在读取时做兼容渲染（不写库、不丢原文）
// - kb_stage_resources.search_text 仍保持纯文本，本文件只服务于文章正文

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// 行内 Markdown：**加粗**、`行内代码`
function renderInline(text) {
  let s = escapeHtml(text)
  s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/`([^`]+?)`/g, '<code>$1</code>')
  return s
}

// 是否已经是 HTML（按常见块级 / 行内标签判断，避免把含 < 的纯文本误判为 HTML）
export function looksLikeHtml(text) {
  const s = String(text || '')
  return /<\/?(?:p|div|h[1-6]|ul|ol|li|blockquote|pre|code|strong|em|b|i|br|img|a|table|thead|tbody|tr|td|th|span|hr|section|article)\b[^>]*>/i.test(s)
}

// 轻量 Markdown → HTML：
// 支持 **加粗**、# 标题、- / 1. 列表、> 引用、--- 分隔线、空行分段、单换行 <br />；
// 以及 AI 沉淀文章的【第 N 轮 · 追问】→ <h2>、【用户提问】/【知识库回答】/【扩展建议/非知识库内容】→ <h3>
export function markdownLiteToHtml(markdown) {
  const src = String(markdown || '').replace(/\r\n?/g, '\n')
  if (!src.trim()) return ''
  const lines = src.split('\n')
  const out = []
  let para = []
  let listType = ''
  let listItems = []
  let quoteLines = []

  const flushPara = () => {
    if (!para.length) return
    out.push(`<p>${para.map((l) => renderInline(l)).join('<br />')}</p>`)
    para = []
  }
  const flushList = () => {
    if (!listType || !listItems.length) {
      listType = ''
      listItems = []
      return
    }
    out.push(`<${listType}>${listItems.map((it) => `<li>${renderInline(it)}</li>`).join('')}</${listType}>`)
    listType = ''
    listItems = []
  }
  const flushQuote = () => {
    if (!quoteLines.length) return
    out.push(`<blockquote>${quoteLines.map((l) => `<p>${renderInline(l)}</p>`).join('')}</blockquote>`)
    quoteLines = []
  }
  const flushAll = () => {
    flushPara()
    flushList()
    flushQuote()
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) {
      flushAll()
      continue
    }
    // 多轮追问的轮次标题：【第 2 轮 · 追问】
    if (/^【第\s*\d+\s*轮[^】]*】/.test(line)) {
      flushAll()
      out.push(`<h2>${renderInline(line)}</h2>`)
      continue
    }
    // 结构化标记：【用户提问】/【知识库回答】/【扩展建议/非知识库内容】
    const markerMatch = line.match(/^【(用户提问|知识库回答|扩展建议[^】]*)】\s*(.*)$/)
    if (markerMatch) {
      flushAll()
      out.push(`<h3>${renderInline(`【${markerMatch[1]}】`)}</h3>`)
      if (markerMatch[2]) para.push(markerMatch[2])
      continue
    }
    // Markdown 标题
    const headMatch = line.match(/^(#{1,4})\s+(.*)$/)
    if (headMatch) {
      flushAll()
      const lvl = headMatch[1].length
      out.push(`<h${lvl}>${renderInline(headMatch[2])}</h${lvl}>`)
      continue
    }
    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushAll()
      out.push('<hr />')
      continue
    }
    // 引用
    const quoteMatch = line.match(/^>\s?(.*)$/)
    if (quoteMatch) {
      flushPara()
      flushList()
      quoteLines.push(quoteMatch[1])
      continue
    }
    // 无序列表
    const ulMatch = line.match(/^[-*+]\s+(.*)$/)
    if (ulMatch) {
      flushPara()
      flushQuote()
      if (listType !== 'ul') {
        flushList()
        listType = 'ul'
      }
      listItems.push(ulMatch[1])
      continue
    }
    // 有序列表
    const olMatch = line.match(/^\d+[.、)]\s+(.*)$/)
    if (olMatch) {
      flushPara()
      flushQuote()
      if (listType !== 'ol') {
        flushList()
        listType = 'ol'
      }
      listItems.push(olMatch[1])
      continue
    }
    // 普通段落行（连续行用 <br /> 保留换行）
    flushList()
    flushQuote()
    para.push(line)
  }
  flushAll()
  return out.join('\n')
}

// 任意已存文章正文 → HTML：已是 HTML 原样返回，纯文本 / Markdown 走轻量转换
export function articleContentToHtml(raw) {
  const text = String(raw ?? '')
  if (!text.trim()) return ''
  if (looksLikeHtml(text)) return text
  return markdownLiteToHtml(text)
}

// HTML 正文 → 可编辑纯文本（供 textarea 弹窗回显：保留换行、列表符号、引用标记）
export function htmlToEditableText(html) {
  const raw = String(html || '')
  if (!raw.trim()) return ''
  if (!looksLikeHtml(raw)) return raw
  let s = raw
  s = s.replace(/<br\s*\/?>/gi, '\n')
  s = s.replace(/<li[^>]*>/gi, '\n- ')
  s = s.replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr|section|article)>/gi, '\n')
  s = s.replace(/<\/(ul|ol|table)>/gi, '\n')
  s = s.replace(/<hr\s*\/?>/gi, '\n---\n')
  s = s.replace(/<[^>]+>/g, '')
  s = s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ')
  return s.trim()
}
