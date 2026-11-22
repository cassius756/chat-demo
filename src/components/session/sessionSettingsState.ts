import { create } from 'zustand'
import { closeMobileSider } from '../sider/mobileSiderState.js'

/** 会话设置右侧边栏：会话页齿轮打开；打开时收起移动端抽屉（同时只留一个面板） */
export const useSessionSettings = create(() => ({ open: false }))

export const openSessionSettings = () => {
  closeMobileSider()
  useSessionSettings.setState({ open: true })
}

export const closeSessionSettings = () => useSessionSettings.setState({ open: false })

/**
 * 未保存的系统提示词按会话暂存：关闭面板、切换会话、再打开时恢复，
 * 避免 textarea 里的修改被静默丢弃；使用内存 Map，刷新页面后清空。
 */
const pendingPrompts = new Map<string, string>()

export const readPendingPrompt = (key: string) => pendingPrompts.get(key)

export const writePendingPrompt = (key: string, value: string) => {
  pendingPrompts.set(key, value)
}

export const clearPendingPrompt = (key: string) => {
  pendingPrompts.delete(key)
}
