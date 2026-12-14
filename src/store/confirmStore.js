import { create } from 'zustand'

// ============ 全局二次确认弹窗 + 输入弹窗（替代 window.confirm / window.alert / window.prompt） ============
// 用法 1：const confirm = useConfirm(); const ok = await confirm({ title, desc, variant })        // => boolean
// 用法 2：const prompt = usePrompt();   const url = await prompt({ title, placeholder, initialValue }) // => string | null
const useConfirmStore = create((set, get) => ({
  // ---- 确认弹窗 ----
  // 当前弹窗状态：{ open, title, desc, confirmText, cancelText, variant, resolve }
  confirmState: null,

  // 唤起确认弹窗，返回 Promise<boolean>（用户点「确定」= true，取消/点遮罩/Esc = false）
  confirm: (options = {}) =>
    new Promise((resolve) => {
      set({
        confirmState: {
          open: true,
          title: options.title || '确认操作',
          desc: options.desc || '',
          confirmText: options.confirmText || '确定',
          cancelText: options.cancelText || '取消',
          variant: options.variant || 'danger', // 'danger'（红） | 'primary'（蓝）
          resolve,
        },
      })
    }),

  // 关闭确认弹窗并结算结果；保留 open=false 的状态帧用于缩放/淡出动画，动画结束后卸载
  closeConfirm: (result) => {
    const { confirmState } = get()
    if (!confirmState) return
    if (confirmState.resolve) confirmState.resolve(result)
    set({ confirmState: { ...confirmState, open: false } })
    setTimeout(() => {
      set((s) => (s.confirmState && !s.confirmState.open ? { confirmState: null } : {}))
    }, 200)
  },

  // ---- 输入弹窗 ----
  // 当前弹窗状态：{ open, title, desc, placeholder, initialValue, confirmText, cancelText, maxLength, resolve }
  promptState: null,

  // 唤起输入弹窗，返回 Promise<string | null>（用户点「确定」= 输入文本，取消/点遮罩/Esc = null）
  prompt: (options = {}) =>
    new Promise((resolve) => {
      set({
        promptState: {
          open: true,
          title: options.title || '请输入',
          desc: options.desc || '',
          placeholder: options.placeholder || '',
          initialValue: options.initialValue || '',
          confirmText: options.confirmText || '确定',
          cancelText: options.cancelText || '取消',
          maxLength: options.maxLength || null,
          resolve,
        },
      })
    }),

  // 关闭输入弹窗并结算结果；与 confirm 同款动画
  closePrompt: (result) => {
    const { promptState } = get()
    if (!promptState) return
    if (promptState.resolve) promptState.resolve(result)
    set({ promptState: { ...promptState, open: false } })
    setTimeout(() => {
      set((s) => (s.promptState && !s.promptState.open ? { promptState: null } : {}))
    }, 200)
  },
}))

// React Hook：任一组件内 `const confirm = useConfirm()` 即可唤起
function useConfirm() {
  return useConfirmStore((s) => s.confirm)
}

// React Hook：任一组件内 `const prompt = usePrompt()` 即可唤起
function usePrompt() {
  return useConfirmStore((s) => s.prompt)
}

export { useConfirmStore, useConfirm, usePrompt }
export default useConfirm
