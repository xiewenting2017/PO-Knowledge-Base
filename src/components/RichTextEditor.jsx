import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'

// 工具栏按钮样式
const btnClass = (active) =>
  `flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-medium transition ${
    active
      ? 'bg-blue-100 text-blue-700'
      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
  }`

// 富文本编辑器（TipTap 封装）
export default function RichTextEditor({ content, onChange, placeholder = '开始写作…' }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        // 禁用默认的 placeholder 行为，使用我们的扩展
        placeholder: false,
      }),
      Placeholder.configure({
        placeholder,
        emptyEditorClass: 'is-editor-empty text-gray-400',
      }),
    ],
    content: content || '',
    onUpdate: ({ editor }) => {
      onChange?.(editor.getHTML())
    },
  })

  if (!editor) return null

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      {/* 工具栏 */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-100 bg-gray-50/50 px-3 py-2">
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
