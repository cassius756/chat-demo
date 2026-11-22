/** Android 原生轻触反馈；浏览器环境无操作 */
type HapticsBridge = { tap(): void }

const haptics = (): HapticsBridge | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { Haptics?: HapticsBridge }).Haptics

export const hapticTap = () => {
  haptics()?.tap()
}
