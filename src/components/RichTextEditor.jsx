import { useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import { TextStyle, FontSize } from '@tiptap/extension-text-style'
import { uploadFile } from '../lib/supabase'
import { usePrompt } from '../store/confirmStore'

// 字号选项（px）
const FONT_SIZES = [12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48]

// 工具栏按钮样式
const btnClass = (active) =>
  `flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-medium transition ${
    active
      ? 'bg-blue-100 text-blue-700'
      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
  }`

// 富文本编辑器（TipTap 封装）
export default function RichTextEditor({ content, onChange, placeholder = '开始写作…', notify }) {
  const prompt = usePrompt()
  // 字号下拉当前显示值
  const [currentSize, setCurrentSize] = useState('')
  // 图片上传 loading 状态
  const [uploading, setUploading] = useState(false)
  // 隐藏的 file input（多图选择）
  const fileInputRef = useRef(null)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        placeholder: false,
      }),
      Placeholder.configure({
        placeholder,
        emptyEditorClass: 'is-editor-empty text-gray-400',
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-blue-600 underline underline-offset-2',
        },
      }),
      Image.configure({
        HTMLAttributes: {
          class: 'rounded-lg max-w-full my-3',
        },
      }),
      TextStyle,
      FontSize,
    ],
    content: content || '',
    onUpdate: ({ editor }) => {
      onChange?.(editor.getHTML())
    },
  })

  // 选区变化时同步下拉框显示当前字号
  useEffect(() => {
    if (!editor) return
    const updateSize = () => {
      const attrs = editor.getAttributes('textStyle')
      // 官方 FontSize 存的是 '16px'，解析成纯数字方便下拉匹配
      const raw = attrs.fontSize || ''
      setCurrentSize(raw.replace('px', ''))
    }
    editor.on('selectionUpdate', updateSize)
    editor.on('transaction', updateSize)
    return () => {
      editor.off('selectionUpdate', updateSize)
      editor.off('transaction', updateSize)
    }
  }, [editor])

  if (!editor) return null

  // 插入链接
  const handleLink = async () => {
    const url = await prompt({
      title: '插入链接',
      desc: '输入链接地址（https://…）',
      placeholder: 'https://example.com',
      initialValue: 'https://',
      confirmText: '插入',
    })
    if (url) {
      editor.chain().focus().setLink({ href: url }).run()
    }
  }

  // 上传图片：触发隐藏的 file input（支持多选）
  const handleImageClick = () => {
    fileInputRef.current?.click()
  }

  // 真正处理选中的文件：并行上传到 Supabase Storage，然后按顺序插入编辑器
  const handleImageFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    // 清掉 input 的 value，否则选同一组文件不会再触发 onChange
    e.target.value = ''
    if (!files.length) return

    setUploading(true)
    try {
      // 并行上传，保持原始顺序（Promise.all 按数组顺序 resolve）
      const uploads = files.map(async (file) => {
        const ext = (file.name.split('.').pop() || 'png').toLowerCase()
        const rand = Math.random().toString(36).slice(2, 8)
        const safePath = `images/${Date.now()}-${rand}.${ext}`
        const { url } = await uploadFile(safePath, file)
        return url
      })
      const urls = await Promise.all(uploads)

      // 把所有图片一次性插到光标处，每张图之间换行（<p></p> 作为分隔）
      const chain = editor.chain().focus()
      urls.forEach((url, idx) => {
        chain.setImage({ src: url })
        // 最后一张之后不再加空段落，避免末尾多个空行
        if (idx < urls.length - 1) {
          chain.insertContent('<p></p>')
        }
      })
      chain.run()
    } catch (err) {
      console.error('[图片上传失败]', err)
      notify?.(`图片上传失败：${err?.message || err}`)
    } finally {
      setUploading(false)
    }
  }

  // 选择字号：传空串则清除自定义字号（回到正文默认 14px）
  const handleFontSizeChange = (e) => {
    const v = e.target.value
    if (!v) {
      editor.chain().focus().unsetFontSize().run()
    } else {
      editor.chain().focus().setFontSize(`${v}px`).run()
    }
    setCurrentSize(v)
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      {/* 工具栏 */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-100 bg-gray-50/50 px-3 py-2">
        {/* 字号下拉 */}
        <select
          value={currentSize}
          onChange={handleFontSizeChange}
          className="h-8 rounded-md border border-gray-200 bg-white px-1.5 text-xs text-gray-700 outline-none hover:bg-gray-100 focus:border-blue-400"
          title="字号"
        >
          <option value="">正文</option>
          {FONT_SIZES.map((s) => (
            <option key={s} value={s}>
              {s}px
            </option>
          ))}
        </select>
        <div className="mx-1 h-5 w-px bg-gray-200" />

        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={btnClass(editor.isActive('bold'))}
          title="加粗"
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={btnClass(editor.isActive('italic'))}
          title="斜体"
        >
          <em>I</em>
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={btnClass(editor.isActive('strike'))}
          title="删除线"
        >
          <s>S</s>
        </button>
        <div className="mx-1 h-5 w-px bg-gray-200" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={btnClass(editor.isActive('heading', { level: 2 }))}
          title="二级标题"
        >
          H2
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          className={btnClass(editor.isActive('heading', { level: 3 }))}
          title="三级标题"
        >
          H3
        </button>
        <div className="mx-1 h-5 w-px bg-gray-200" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={btnClass(editor.isActive('bulletList'))}
          title="无序列表"
        >
          • 列表
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={btnClass(editor.isActive('orderedList'))}
          title="有序列表"
        >
          1. 列表
        </button>
        <div className="mx-1 h-5 w-px bg-gray-200" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={btnClass(editor.isActive('blockquote'))}
          title="引用块"
        >
          ❝ 引用
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          className={btnClass(editor.isActive('codeBlock'))}
          title="代码块"
        >
          &lt;/&gt; 代码
        </button>
        <div className="mx-1 h-5 w-px bg-gray-200" />
        <button
          type="button"
          onClick={handleLink}
          className={btnClass(editor.isActive('link'))}
          title="插入链接"
        >
          🔗 链接
        </button>
        <button
          type="button"
          onClick={handleImageClick}
          disabled={uploading}
          className={`${btnClass(false)} disabled:cursor-not-allowed disabled:opacity-50`}
          title="插入图片（可多选）"
        >
          {uploading ? '上传中…' : '🖼 图片'}
        </button>
        {/* 隐藏的多图 file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleImageFiles}
        />
        <div className="mx-1 h-5 w-px bg-gray-200" />
        <button
          type="button"
          onClick={() => editor.chain().focus().undo().run()}
          className={btnClass(false)}
          title="撤销"
        >
          ↩ 撤销
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().redo().run()}
          className={btnClass(false)}
          title="重做"
        >
          ↪ 重做
        </button>
      </div>

      {/* 编辑区 */}
      <div className="prose prose-sm max-w-none px-5 py-4 text-sm leading-7 text-gray-700 focus:outline-none">
        <EditorContent editor={editor} />
      </div>

      {/* TipTap 编辑器默认样式覆盖 */}
      <style>{`
        .ProseMirror { min-height: 240px; outline: none; }
        .ProseMirror p { margin: 0.5rem 0; }
        .ProseMirror h2 { font-size: 1.25rem; font-weight: 700; margin-top: 1.25rem; margin-bottom: 0.5rem; color: #111827; }
        .ProseMirror h3 { font-size: 1.05rem; font-weight: 600; margin-top: 1rem; margin-bottom: 0.4rem; color: #1f2937; }
        .ProseMirror ul, .ProseMirror ol { padding-left: 1.5rem; margin: 0.5rem 0; }
        .ProseMirror blockquote {
          border-left: 4px solid #3b82f6;
          background: rgba(59, 130, 246, 0.06);
          padding: 0.75rem 1rem;
          margin: 0.75rem 0;
          border-radius: 0 0.5rem 0.5rem 0;
        }
        .ProseMirror pre {
          background: #1f2937;
          color: #e5e7eb;
          padding: 1rem;
          border-radius: 0.5rem;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 0.8rem;
          overflow-x: auto;
        }
        .ProseMirror.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: #9ca3af;
          pointer-events: none;
          height: 0;
        }
      `}</style>
    </div>
  )
}
