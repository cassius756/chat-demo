import { useSettings } from '../services/settings.js'

/**
 * 外观引擎（精简版）：字号 / 密度 / 动效注入为根样式与全局 CSS。
 * 颜色与主题一律使用 theme.css 的默认设计令牌，不再有主题包、强调色与聊天背景机制。
 */

const FONT_SCALE: Record<string, number> = { s: 0.9, m: 1, l: 1.15, xl: 1.3 }
const COMPACT_HEIGHTS = `
  body { --ds-control-height-xl: 40px; --ds-control-height-l: 36px; --ds-control-height-m: 32px; --ds-control-height-s: 28px; --ds-control-height-xs: 24px; }
`
const MOTION_OFF = `
  body { --ds-transition-duration: 0s; --ds-transition-duration-slow: 0s; }
  body[data-motion-off] *,
  body[data-motion-off] *::before,
  body[data-motion-off] *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
`

const setStyle = (id: string, css: string | null) => {
  let element = document.getElementById(id) as HTMLStyleElement | null
  if (!css) {
    element?.remove()
    return
  }
  if (!element) {
    element = document.createElement('style')
    element.id = id
    document.head.appendChild(element)
  }
  element.textContent = css
}

/** 主题系统移除后遗留的存储键，启动时清一次避免误导后续排查 */
const LEGACY_KEYS = ['chat-demo:accent', 'chat-demo:chat-background', 'chat-demo:active-theme']

const applyAppearance = () => {
  const { fontSize, density, motion } = useSettings.getState()
  // 字号（rem token 跟随根字号缩放）
  document.documentElement.style.fontSize = `${16 * (FONT_SCALE[fontSize] ?? 1)}px`
  setStyle('app-density-style', density === 'compact' ? COMPACT_HEIGHTS : null)
  // 动效：auto 跟随系统减弱动效偏好
  const motionOff =
    motion === 'off' ||
    (motion === 'auto' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  setStyle('app-motion-style', motionOff ? MOTION_OFF : null)
  document.body.toggleAttribute('data-motion-off', motionOff)
}

let subscribed = false

/** 应用启动时调用一次；订阅设置与系统动效偏好变化自动重新注入 */
export const setupAppearance = () => {
  if (subscribed) {
    return
  }
  subscribed = true
  for (const key of LEGACY_KEYS) {
    try {
      localStorage.removeItem(key)
    } catch {
      // 存储不可用时跳过清理
    }
  }
  useSettings.subscribe(applyAppearance)
  window
    .matchMedia('(prefers-reduced-motion: reduce)')
    .addEventListener('change', applyAppearance)
  applyAppearance()
}
