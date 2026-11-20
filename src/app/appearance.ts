import { Capacitor } from '@capacitor/core'
import { useSettings } from '../services/settings.js'
import {
  deriveAccentPalette,
  loadTheme,
  THEME_COLOR_KEYS,
  type ThemePackage,
} from '../services/themes.js'

/**
 * 外观引擎：把设置（强调色/字号/密度/动效/背景/主题包）注入为 CSS 变量与根样式。
 * 桌面浏览器、PWA 与 Android WebView 共用同一套注入——一份外观两端生效。
 */

const FONT_SCALE: Record<string, number> = { s: 0.9, m: 1, l: 1.15, xl: 1.3 }
const COMPACT_HEIGHTS = `
  body { --ds-control-height-xl: 40px; --ds-control-height-l: 36px; --ds-control-height-m: 32px; --ds-control-height-s: 28px; --ds-control-height-xs: 24px; }
`
const MOTION_OFF = `
  body { --ds-transition-duration: 0s; --ds-transition-duration-slow: 0s; }
`

let themeCache: { id: string; data: ThemePackage | null } | null = null
let applySeq = 0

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

const themeCss = (theme: ThemePackage): string => {
  const block = (colors: ThemePackage['light']) =>
    Object.entries(colors)
      .map(([key, value]) => `${THEME_COLOR_KEYS[key as keyof typeof THEME_COLOR_KEYS]}: ${value};`)
      .join('\n')
  const rules: string[] = []
  if (Object.keys(theme.light).length > 0) {
    rules.push(`body {\n${block(theme.light)}\n}`)
  }
  const darkColors = theme.dark ?? {}
  // 无深色块时仅应用品牌类覆盖，背景与文字保持系统深色默认
  const brandOnly = Object.keys(darkColors).length === 0
  const effectiveDark = brandOnly
    ? (Object.fromEntries(
        Object.entries(theme.light).filter(([key]) => key === 'brandPrimary' || key === 'brandText')
      ) as ThemePackage['light'])
    : darkColors
  if (Object.keys(effectiveDark).length > 0) {
    rules.push(`body[data-ds-dark-theme] {\n${block(effectiveDark)}\n}`)
  }
  if (theme.radius) {
    const radius = Object.entries(theme.radius)
      .map(([key, value]) => `--ds-radius-${key}: ${value}px;`)
      .join('\n')
    rules.push(`body {\n${radius}\n}`)
  }
  return rules.join('\n')
}

const accentCss = (accent: string): string | null => {
  const palette = deriveAccentPalette(accent)
  const { light, dark } = palette
  return `
body {
  --dsw-alias-brand-primary: ${accent};
  --dsw-alias-brand-text: ${accent};
  --dsw-alias-brand-primary-invert: ${accent};
  --dsw-alias-button-primary-hover: ${light.primaryHover};
  --dsw-alias-button-ghost-active-fill: ${light.ghostFill};
  --dsw-alias-button-ghost-active-border: ${light.ghostBorder};
  --dsw-alias-button-ghost-active-hover: ${light.ghostHover};
  --dsw-specific-bubble: ${light.bubble};
}
body[data-ds-dark-theme] {
  --dsw-alias-brand-primary: ${accent};
  --dsw-alias-brand-text: ${accent};
  --dsw-alias-brand-primary-invert: ${accent};
  --dsw-alias-button-primary-hover: ${dark.primaryHover};
  --dsw-alias-button-ghost-active-fill: ${dark.ghostFill};
  --dsw-alias-button-ghost-active-border: ${dark.ghostBorder};
  --dsw-alias-button-ghost-active-hover: ${dark.ghostHover};
  --dsw-specific-bubble: ${dark.bubble};
}
`
}

const resolveAccentHex = async (setting: string): Promise<string> => {
  if (/^#[0-9a-f]{6}$/.test(setting)) {
    return setting
  }
  if (setting === 'auto' && Capacitor.isNativePlatform()) {
    try {
      const { PlatformColor } = await import('./platformColor.js')
      const { hex } = await PlatformColor.getAccent()
      if (/^#[0-9a-f]{6}$/.test(hex)) {
        return hex
      }
    } catch {
      // 原生取色不可用，回落默认
    }
  }
  return ''
}

const syncChrome = (bgLight: string, bgDark: string) => {
  for (const [scheme, color] of [
    ['light', bgLight],
    ['dark', bgDark],
  ] as const) {
    let meta = document.querySelector(`meta[name="theme-color"][media*="${scheme}"]`)
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'theme-color')
      meta.setAttribute('media', `(prefers-color-scheme: ${scheme})`)
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', color)
  }
  if (Capacitor.isNativePlatform()) {
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    void import('./platformColor.js')
      .then(({ PlatformColor }) =>
        PlatformColor.setStatusBarColor({ hex: dark ? bgDark : bgLight })
      )
      .catch(() => {
        // 状态栏联动失败不影响应用
      })
  }
}

const currentBg = (isDark: boolean): string =>
  getComputedStyle(document.body)
    .getPropertyValue(isDark ? '--dsw-alias-bg-base' : '--dsw-alias-bg-base')
    .trim() || (isDark ? '#1f2024' : '#ffffff')

const applyAppearance = async () => {
  const seq = ++applySeq
  const settings = useSettings.getState()

  // 1. 主题包（id 变化才重新读库）
  if (!themeCache || themeCache.id !== settings.activeThemeId) {
    const data =
      settings.activeThemeId === 'default'
        ? null
        : ((await loadTheme(settings.activeThemeId))?.data ?? null)
    themeCache = { id: settings.activeThemeId, data }
  }
  const theme = themeCache.data
  setStyle('app-theme-style', theme ? themeCss(theme) : null)

  // 2. 强调色：显式设置 > 主题包品牌色 > 默认
  let accent = await resolveAccentHex(settings.accent)
  if (!accent && theme?.light.brandPrimary) {
    accent = theme.light.brandPrimary
  }
  setStyle('app-accent-style', accent ? accentCss(accent) : null)

  // 3. 字号（rem token 跟随根字号缩放）
  document.documentElement.style.fontSize = `${16 * (FONT_SCALE[settings.fontSize] ?? 1)}px`

  // 4. 密度 / 5. 动效
  setStyle('app-density-style', settings.density === 'compact' ? COMPACT_HEIGHTS : null)
  setStyle('app-motion-style', settings.motion ? null : MOTION_OFF)
  document.body.toggleAttribute('data-motion-off', !settings.motion)

  // 6. 聊天背景：主题包壁纸或纯色覆盖
  const rootStyle = document.documentElement.style
  if (settings.chatBackground !== 'theme') {
    rootStyle.setProperty('--app-chat-bg', settings.chatBackground)
    rootStyle.removeProperty('--app-chat-bg-image')
  } else if (theme?.wallpaper) {
    rootStyle.removeProperty('--app-chat-bg')
    rootStyle.setProperty('--app-chat-bg-image', `url("${theme.wallpaper.data}")`)
    rootStyle.setProperty('--app-chat-bg-repeat', theme.wallpaper.tiled ? 'repeat' : 'no-repeat')
    rootStyle.setProperty('--app-chat-bg-size', theme.wallpaper.tiled ? 'auto' : 'cover')
  } else {
    rootStyle.removeProperty('--app-chat-bg')
    rootStyle.removeProperty('--app-chat-bg-image')
  }

  // 7. 状态栏与地址栏染色（样式注入完成后再取生效值）
  if (seq === applySeq) {
    requestAnimationFrame(() => {
      if (seq !== applySeq) {
        return
      }
      syncChrome(currentBg(false), currentBg(true))
    })
  }
}

let subscribed = false

/** 应用启动时调用一次；订阅设置变化自动重新注入 */
export const setupAppearance = () => {
  if (subscribed) {
    return
  }
  subscribed = true
  useSettings.subscribe(() => void applyAppearance())
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    void applyAppearance()
  })
  void applyAppearance()
}
