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

## 6. 文件索引

| 文件 | 作用 |
|---|---|
| [tailwind.config.js](tailwind.config.js) | 颜色 / 阴影 / 圆角 / 间距 token |
| [src/index.css](src/index.css) | `:root` CSS 变量 + body 背景 |
| [src/components/ui/index.js](src/components/ui/index.js) | 公共组件统一导出 |
| [src/components/PageState.jsx](src/components/PageState.jsx) | 三态空状态 |
| [src/store/confirmStore.js](src/store/confirmStore.js) | 全局 confirm / prompt 命令式 API |
| [src/components/GlobalConfirmDialog.jsx](src/components/GlobalConfirmDialog.jsx) | 全局确认弹窗（自动挂载一次） |
| [src/components/GlobalPromptDialog.jsx](src/components/GlobalPromptDialog.jsx) | 全局输入弹窗 |
