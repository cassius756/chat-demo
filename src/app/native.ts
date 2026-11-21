/**
 * 原生壳（Capacitor）适配，仅在 App 内生效；浏览器中第一个动态导入即返回，不进入打包主链路。
 * 返回键链：弹窗/侧板等遮盖层 → 移动端侧边栏 → 退出应用。
 */
export const setupNative = async () => {
  const { Capacitor } = await import('@capacitor/core')
  if (!Capacitor.isNativePlatform()) {
    return
  }
  const [{ App }, { closeMobileSider, useMobileSider }, { closeTopOverlay }] = await Promise.all([
    import('@capacitor/app'),
    import('../components/sider/mobileSiderState.js'),
    import('../components/base/Modal.js'),
  ])
  void App.addListener('backButton', () => {
    if (closeTopOverlay()) {
      return
    }
    if (useMobileSider.getState().open) {
      closeMobileSider()
      return
    }
    void App.exitApp()
  })
}
