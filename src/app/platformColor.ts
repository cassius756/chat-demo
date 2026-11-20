import { registerPlugin } from '@capacitor/core'

/** 原生平台能力：Android 动态取色（Material You）与状态栏联动；浏览器端为空实现 */
export interface PlatformColorPlugin {
  /** 系统 monet 强调色（Android 12+）；不支持时返回空串 */
  getAccent(): Promise<{ hex: string }>
  setStatusBarColor(options: { hex: string }): Promise<void>
}

export const PlatformColor = registerPlugin<PlatformColorPlugin>('PlatformColor')
