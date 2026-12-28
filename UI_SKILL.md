# UI Skill / Design System — PO-Knowledge Base

> 本规范是全系统唯一的 UI 标准。**新增页面/组件前必须先读本文件，复用 `src/components/ui/` 下的公共组件，禁止再自行发明按钮、输入框、弹窗、卡片、标签、空状态样式。**

---

## 1. 颜色 Token（唯一来源：`tailwind.config.js` + `src/index.css` 的 `:root`）

| 用途 | Token | 值 |
|---|---|---|
| 品牌主色 | `primary-600` / `--color-primary` | `#2563eb` |
| 主色 hover | `primary-700` | `#1d4ed8` |
| 主色 active | `primary-800` | `#1e40af` |
| 主色浅底 | `primary-50` | `#eff6ff` |
| 页面背景 | `surface-page` / `--color-bg-page` | `#f8fafc` |
| 卡片背景 | `surface-card` / `bg-white` | `#ffffff` |
| 卡片浅底 | `surface-subtle` | `#f1f5f9` |
| 边框 | `border-slate-200` / `--color-border` | `#e2e8f0` |
| 主文字 | `text-slate-900` / `--color-text` | `#0f172a` |
| 次文字 | `text-slate-500` / `--color-text-secondary` | `#64748b` |
| 危险色 | `danger-600` / `--color-danger` | `#dc2626` |
| 成功色 | `success-600` / `--color-success` | `#16a34a` |
| 警告色 | `warning-600` / `--color-warning` | `#d97706` |

**禁止事项：** 页面内禁止硬编码 `#xxx`、`bg-blue-600`、`text-red-500`、`border-gray-200` 等旧色值；一律使用上表 token。

---

## 2. 圆角 / 阴影 / 间距

| 用途 | 类名 |
|---|---|
| 卡片圆角 | `rounded-2xl`（1rem） |
| 按钮圆角 | `rounded-lg`（0.5rem） |
| 卡片阴影 | `shadow-card`（静态）/ `shadow-card-hover`（悬浮） |
| 弹窗阴影 | `shadow-dialog` |
| Toast 阴影 | `shadow-toast` |
| 页面横向间距 | `px-page-x`（1.5rem） |
| 页面纵向间距 | `py-page-y`（1.25rem） |
| 卡片内边距 | `p-card`（1.25rem） |
| 表单字段间距 | `space-y-4`（--space-field） |

---

## 3. 公共组件 API（`src/components/ui/`）

统一从 `src/components/ui/index.js` 导入。

### Button
```jsx
import { Button } from './components/ui'

<Button variant="primary" onClick={...}>保存</Button>
<Button variant="secondary" size="sm" onClick={...}>取消</Button>
<Button variant="danger" loading={submitting}>删除中…</Button>
<Button variant="text" iconOnly onClick={...}><CloseIcon /></Button>
```
- `variant`: `primary` | `secondary` | `danger` | `text`
- `size`: `sm`(h-8) | `md`(h-10) | `lg`(h-11)
- `loading`: 显示旋转图标，自动 disabled
- `disabled`: 0.6 opacity
- 交互：hover 变色 / focus-visible 蓝色光圈 / active 深色

### Input / Textarea / Select
```jsx
import { Input, Textarea, Select, FieldLabel, FieldError } from './components/ui'

<FieldLabel htmlFor="name" required>名称</FieldLabel>
<Input id="name" value={...} onChange={...} error={!!err} placeholder="..." />
<FieldError>{err}</FieldError>

<Select value={...} onChange={...}>
  <option>待补充</option>
</Select>
```
- 统一 h-10 / rounded-lg / border-slate-200
- focus: `border-primary-500` + 蓝色光圈 `ring-primary-500/20`
- error: 红框 `border-danger-500` + 红色光圈

### Card
```jsx
import { Card, CardHeader, CardTitle, CardDescription } from './components/ui'

<Card variant="hover" padding="md" onClick={...}>...</Card>
```
- `variant`: `default`（静态白卡）| `hover`（悬浮上浮）| `flat`（无边框阴影）
- `padding`: `none` | `sm` | `md` | `lg`

### Modal / ConfirmDialog
```jsx
import { Modal, ConfirmDialog } from './components/ui'

<Modal open={open} onClose={close} title="新增专题" size="md" footer={<>...</>}>
  <div>表单内容</div>
</Modal>

<ConfirmDialog
  open={open}
  title="删除专题"
  description="确定要删除专题「xxx」吗？"
  variant="danger"
  confirmText="确认删除"
  cancelText="取消"
  onConfirm={...}
  onCancel={...}
/>
```
- `size`: `sm` | `md` | `lg` | `xl` | `full`
- 自动：居中 + 遮罩 + 缩放淡入 + ESC 关闭 + 点遮罩关闭
- 全局命令式弹窗：`const confirm = useConfirm()` / `const prompt = usePrompt()`（见 `src/store/confirmStore.js`）

### Badge / Tag
```jsx
import { Badge, Tag } from './components/ui'

<Badge variant="success" size="sm">启用中</Badge>
<Tag variant="primary" size="sm">DOCX</Tag>
```
- `variant`: `neutral` | `primary`(info) | `success` | `warning` | `danger`
- `size`: `sm` | `md`
- Badge 胶囊形；Tag 小圆角方形

### Tabs
```jsx
import { Tabs } from './components/ui'

<Tabs
  tabs={[{ key: 'a', label: '工作空间', count: 3 }, { key: 'b', label: '分类' }]}
  value={tab}
  onChange={setTab}
  variant="line"  // 或 'pill'
/>
```

### Table
```jsx
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from './components/ui'

<Table>
  <TableHead><TableRow><TableHeaderCell>名称</TableHeaderCell></TableRow></TableHead>
  <TableBody>
    <TableRow><TableCell>xxx</TableCell></TableRow>
  </TableBody>
</Table>
```

### Toast
```jsx
import { Toast } from './components/ui'

<Toast message="保存成功" type="success" onClose={() => setToast('')} />
```
- `type`: `info` | `success` | `warning` | `error`
- 默认 2.6s 自动关闭

### PageState（三态统一）
```jsx
import PageState from './components/PageState'

<PageState type="loading" />
<PageState type="empty" title="暂无历史询问" description="去问问小知吧" />
<PageState type="error" description={err} onRetry={reload} />
<PageState type="loading" mask />  {/* 全屏遮罩 */}
```
- 禁止再自行写「暂无数据」占位卡片，一律用 PageState。

---

## 4. 使用示例（标准表单页）

```jsx
import { Button, Input, Textarea, Select, FieldLabel, FieldError, Card } from './components/ui'

<Card variant="default" padding="lg">
  <form className="space-y-4" onSubmit={...}>
    <div>
      <FieldLabel htmlFor="t" required>标题</FieldLabel>
      <Input id="t" error={!!err} />
      <FieldError>{err}</FieldError>
    </div>
    <div>
      <FieldLabel>描述</FieldLabel>
      <Textarea rows={3} />
    </div>
    <div className="flex justify-end gap-2 pt-2">
      <Button variant="secondary">取消</Button>
      <Button variant="primary" type="submit" loading={saving}>保存</Button>
    </div>
  </form>
</Card>
```

---

## 5. 强制规则（Code Review 时会检查）

1. ❌ 禁止在页面内写 `<button className="bg-blue-600 ...">` 等散落按钮 → 用 `<Button variant="primary">`。
2. ❌ 禁止写 `<input className="border-gray-200 ...">` → 用 `<Input>` / `<Textarea>` / `<Select>`。
3. ❌ 禁止写 `fixed inset-0` 弹窗遮罩 → 用 `<Modal>` 或 `<ConfirmDialog>`。
4. ❌ 禁止写 `window.confirm` / `window.alert` / `window.prompt` → 用 `useConfirm()` / `usePrompt()`。
5. ❌ 禁止写「暂无数据 / 暂无记录」占位 div → 用 `<PageState type="empty" />`。
6. ❌ 禁止硬编码 `#xxx`、`bg-blue-xxx`、`text-red-xxx` → 用本规范 token。
7. ✅ 同类交互（hover / focus / disabled / loading / 错误提示）必须保持一致。

---

## 6. 表单 / 弹窗 / 下拉规范（以「存入知识库」弹窗为基准实现）

> 基准实现：[src/App.jsx](src/App.jsx) 中的 `ImageSaveModal` 与 `SaveSelect`。新增弹窗表单必须沿用同一套尺寸与节奏，不得另起一套。

### 6.1 弹窗结构

| 项 | 规范 |
|---|---|
| 最大宽度 | `max-w-2xl`（672px），双列表单用；单列表单可用 `max-w-md` |
| 最大高度 | `max-h-[80vh]`，超出只滚弹窗内部，页面不跟随滚动 |
| 布局 | `flex flex-col overflow-hidden`：头部固定 / 主体滚动 / 底部按钮固定 |
| 头部 | `shrink-0 px-5 pt-5`，标题 `text-base font-semibold`，描述 `mt-1 text-xs text-gray-400` |
| 主体 | `scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2 pt-4` |
| 底部 | `shrink-0 border-t border-gray-100 px-5 py-4`，按钮右对齐 `gap-2` |
| 遮罩 | `fixed inset-0 z-[130] flex items-center justify-center bg-black/40 p-4` |

### 6.2 表单字段尺寸与间距（固定节奏）

| 元素 | 规范 |
|---|---|
| 字段标签 | `flex h-4 items-center text-xs font-medium text-gray-600`（固定 16px 高，保证左右列对齐） |
| 必填星号 | `<span className="text-red-500">*</span>` |
| 标签 → 控件 | `mt-2`（8px） |
| 控件高度 | 统一 `h-10`（40px），输入框 / 下拉 / 只读框一致 |
| 控件圆角 | `rounded-lg`；边框 `border-gray-300`；focus `border-blue-500 ring-2 ring-blue-100`；disabled `bg-gray-50` |
| 区块上下间距 | 统一 `26px`：网格行距 `gap-y-[26px]`，各区块 `mt-[26px]` |
| 双列布局 | `grid grid-cols-1 gap-x-4 gap-y-[26px] md:grid-cols-2`，小屏（<768px）自动折回单列 |

> 说明：标签统一用 flex 固定 16px 高，避免「行内 label + flex label」混用导致左右列错位 3–8px。

### 6.3 下拉选择（禁止依赖原生 select 样式）

原生 `<select>` 的展开列表高亮由系统绘制，无法改成主题色，因此：

- 需要自定义选中态的地方，使用自绘下拉 `SaveSelect`（button 触发器 + 绝对定位列表）。
- 展开列表：`absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto overscroll-contain rounded-lg border border-gray-200 bg-white py-1 shadow-lg`。
- **选中项 / 悬停项统一**：底色 `bg-blue-600/10`（主题蓝 10% 透明度），文字 `text-blue-600`（主色），选中项额外 `font-medium`。
- 选项行：`px-3 py-2 text-sm`，未选中 `text-gray-700`。
- 触发器：与表单控件同尺寸 `h-10`，右侧箭头 `ChevronDownIcon h-4 w-4`，**距控件右边缘 10px**（`right-2.5`），展开时 `rotate-180`。
- 交互：点击展开 / 再点收起；点击外部与 `Esc` 关闭；`disabled` 时不展开；保留 `role="listbox"` / `aria-selected`。

### 6.4 说明文字 / 备注图标

- 字段的补充说明不使用常驻小字（避免撑高弹窗），改为标签后的信息图标 + hover 气泡。
- 图标：`InfoIcon h-3.5 w-3.5 text-gray-400`，hover 变 `text-gray-600`，`cursor-help`。
- 气泡：`absolute right-0 top-full z-10 mt-1.5 w-64 rounded-lg bg-gray-800 px-2.5 py-1.5 text-[11px] leading-5 text-white shadow-lg`，`whitespace-normal break-words`。
- 显隐：`invisible opacity-0` → `group-hover:visible group-hover:opacity-100`，加 `pointer-events-none`。
- 气泡必须锚定 `right-0`（向右对齐、向左展开），防止被弹窗 `overflow-hidden` 截断。

### 6.5 长列表 / 内容选择区

- 复选框列表等可变高内容，固定 `max-h-[200px] overflow-y-auto overscroll-contain scrollbar-thin`，内部滚动，弹窗高度不随内容增长。

---

## 7. 提示卡片（TipCard，全站统一的右侧提示样式）

> 基准实现：P0 必查页「自查提示」卡（`src/App.jsx` 自查提示卡片）与手边表单页空态右侧提示卡，两处必须保持一致，不得再另起样式。

### 7.1 布局与宽度

- 仅作为页面右侧辅助栏使用，栏宽固定 `360px`：外层栅格用 `grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]`。
- 右侧栏内多张提示卡纵向排列，间距 `space-y-4`；卡片宽度随栏宽撑满 360px，不得压缩或拉伸。

### 7.2 卡片样式

| 元素 | 规范 |
|---|---|
| 容器 | `rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-blue-100/50 p-5 shadow-sm` |
| 头部 | `flex items-center gap-2` |
| 图标容器 | `flex h-8 w-8 items-center justify-center rounded-lg bg-white/70` |
| 图标 | `InfoIcon h-4 w-4 text-blue-600` |
| 标题 | `text-sm font-semibold text-gray-900`，格式为「2 字动作 + 提示」（如：自查提示、上传提示、手边表单提示） |
| 正文 | `mt-3 text-xs leading-relaxed text-gray-600`，1 句话说明「先…，再…。进度会随…实时更新。」不超过 40 字 |
| 引导链接 | `mt-3 flex items-center gap-1 text-xs font-medium text-blue-600 transition hover:text-blue-800`，文案固定 `查看使用指南 →`，点击统一跳转帮助中心 `/help?module=xxx`，不得再打开单页临时说明 |

### 7.3 强制规则

- 禁止给提示卡换底色、换圆角、加阴影变体或加编号步骤列表、插画等额外装饰。
- 空态引导按钮（如「了解添加方式 →」）可滚动定位并短暂高亮提示卡，高亮态用 `border-blue-300 ring-2 ring-blue-100`，不得改变卡片本身结构。
- 正文文案只替换业务内容，句式、字号、行距、间距必须与基准一致。

### 7.4 帮助中心（/help）

- 顶栏右上角问号图标与各页面「查看使用指南 →」统一进入帮助中心（`/help?module=xxx`），各页面不再写长说明。
- 普通用户只读，不显示编辑按钮；仅 `role=admin` 显示「编辑」，通过弹窗编辑模块标题、简介、步骤、截图/视频链接、常见问题。
- 内容存储在 `kb_help_articles`（一个模块一行），仅允许管理员通过 `/api/admin/help/articles` 写入，不加入通用 `/api/db` 白名单。
- 视频仅支持链接/嵌入（直链用 `video`，其它链接用 `iframe`）；管理员编辑弹窗支持本地上传图片（jpg/png/webp ≤10MB）与视频（mp4/webm ≤100MB，不做转码），复用 attachments bucket 的 `help/` 前缀，手动粘贴链接保留；无媒体时保留占位。
- 管理员保存后立即生效并可在 10 分钟内「撤销本次修改」（仅保留最近一次快照，sessionStorage）。

---

## 8. 搜索框（SearchBox，全站统一搜索与清除按钮）

> 基准实现：`src/components/SearchClearButton.jsx`（全局搜索框、手边表单搜索、帮助中心搜索共用的清除按钮）。**只要有搜索输入框，清除按钮必须复用该组件，不得再写「清除」文字按钮、不得复制粘贴样式或另造图标。**

### 8.1 清除按钮

| 元素 | 规范 |
|---|---|
| 组件 | `<SearchClearButton onClick={...} />`，禁止内联重写 |
| 显示时机 | 输入框有内容时显示，清空后隐藏 |
| 形状尺寸 | 20×20 圆形：`flex h-5 w-5 shrink-0 items-center justify-center rounded-full` |
| 颜色 | 底 `bg-gray-200`、图标 `text-gray-500`；hover：`bg-gray-300` + `text-gray-700` |
| 图标 | 3px 粗 ×：`h-3 w-3`、`strokeWidth={3}`、`d="M6 18L18 6M6 6l12 12"` |
| 定位（绝对定位） | `absolute right-2.5 top-1/2 -translate-y-1/2`，输入框右侧留白 `pr-9` |
| 定位（行内 flex） | 作为输入框 flex 子项放最右侧，默认 `shrink-0` |
| 无障碍 | 按钮统一 `type="button"` + `aria-label="清空搜索"`（组件内置） |
| 文案 | 禁止用「清除」文字作为搜索清除按钮 |

### 8.2 强制规则

1. 新增任何搜索框（全局搜索、页面内搜索、筛选区搜索、弹窗内搜索）都必须直接复用 `SearchClearButton`。
2. 清除行为只清空关键词本身，不得顺带修改其他筛选条件或路由。
3. 搜索放大镜图标固定 `h-4 w-4 text-gray-400`，输入框左侧留白 `pl-9`，与清除按钮对称。

---

## 9. 文件索引

| 文件 | 作用 |
|---|---|
| [tailwind.config.js](tailwind.config.js) | 颜色 / 阴影 / 圆角 / 间距 token |
| [src/index.css](src/index.css) | `:root` CSS 变量 + body 背景 |
| [src/components/ui/index.js](src/components/ui/index.js) | 公共组件统一导出 |
| [src/components/PageState.jsx](src/components/PageState.jsx) | 三态空状态 |
| [src/components/SearchClearButton.jsx](src/components/SearchClearButton.jsx) | 搜索框统一清除按钮（所有搜索框复用） |
| [src/store/confirmStore.js](src/store/confirmStore.js) | 全局 confirm / prompt 命令式 API |
| [src/components/GlobalConfirmDialog.jsx](src/components/GlobalConfirmDialog.jsx) | 全局确认弹窗（自动挂载一次） |
| [src/components/GlobalPromptDialog.jsx](src/components/GlobalPromptDialog.jsx) | 全局输入弹窗 |
| [src/App.jsx](src/App.jsx) | `ImageSaveModal` / `SaveSelect`：表单弹窗、自绘下拉的基准实现；「自查提示」卡：全局提示卡片（TipCard）的基准实现 |
| [src/helpContent.js](src/helpContent.js) | 帮助中心静态兜底数据 + `kb_help_articles` 行数据转换 |
| [src/components/HelpCenterView.jsx](src/components/HelpCenterView.jsx) | 帮助中心页面（只读展示 + 管理员编辑/撤销） |
