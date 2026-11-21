import { create } from 'zustand'

/** 移动端顶栏随滚动收起/露出：上滑浏览历史时收起腾出阅读空间，下滑或近底时露出 */
export const useHeaderReveal = create(() => ({ hidden: false }))

export const setHeaderHidden = (hidden: boolean) => {
  if (useHeaderReveal.getState().hidden !== hidden) {
    useHeaderReveal.setState({ hidden })
  }
}
