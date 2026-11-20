/**
 * 原生壳（Capacitor）适配，仅在 App 内生效；浏览器中第一个动态导入即返回，不进入打包主链路。
 * 返回键两段行为：移动端侧边栏打开时先关闭，否则退出应用。
 */
export const setupNative = async () => {
  const { Capacitor } = await import('@capacitor/core')
  if (!Capacitor.isNativePlatform()) {
    return
  }
  const [{ App }, { closeMobileSider, useMobileSider }] = await Promise.all([
    import('@capacitor/app'),
    import('../components/sider/mobileSiderState.js'),
  ])
  void App.addListener('backButton', () => {
    if (useMobileSider.getState().open) {
      closeMobileSider()
      return
    }
    void App.exitApp()
  })
}
