import { create } from 'zustand'
import { closeMobileSider } from '../sider/mobileSiderState.js'

/** 会话设置右侧边栏：会话页齿轮打开；打开时收起移动端抽屉（同时只留一个面板） */
export const useSessionSettings = create(() => ({ open: false }))

export const openSessionSettings = () => {
  closeMobileSider()
  useSessionSettings.setState({ open: true })
}

export const closeSessionSettings = () => useSessionSettings.setState({ open: false })
