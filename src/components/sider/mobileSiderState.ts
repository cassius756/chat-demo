import { create } from 'zustand'
import { hapticTap } from '../../utils/haptics.js'

/** 移动端侧边栏抽屉：顶栏菜单按钮打开，点遮罩、切换会话或开启新对话后关闭 */
export const useMobileSider = create(() => ({ open: false }))

export const openMobileSider = () => {
  hapticTap()
  useMobileSider.setState({ open: true })
}

export const closeMobileSider = () => useMobileSider.setState({ open: false })
