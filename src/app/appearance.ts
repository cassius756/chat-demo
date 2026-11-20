import { Capacitor } from '@capacitor/core'
import { useSettings } from '../services/settings.js'
import {
  deriveAccentPalette,
  findBuiltInTheme,
  loadTheme,
  loadWallpaper,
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
  body[data-motion-off] *,
  body[data-motion-off] *::before,
  body[data-motion-off] *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
`

let themeCache: { id: string; data: ThemePackage | null } | null = null
let customWallpaperCache: { data: string } | null | undefined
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

const accentCss = (accent: string): string => {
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

let manifestUrl: string | null = null

/** PWA manifest 动态化：以当前背景色生成 blob manifest，安装时读取最新配色 */
const syncManifest = (bgLight: string) => {
  let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
  const manifest = {
    name: 'ChatDemo',
    short_name: 'ChatDemo',
    display: 'standalone',
    start_url: '.',
    background_color: bgLight,
    theme_color: bgLight,
    icons: [
      { src: 'pwa/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'pwa/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' })
  )
  if (manifestUrl) {
    URL.revokeObjectURL(manifestUrl)
  }
  manifestUrl = url
  if (!link) {
    link = document.createElement('link')
    link.rel = 'manifest'
    document.head.appendChild(link)
  }
  link.href = url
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
  syncManifest(bgLight)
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

const currentBg = (): string =>
  getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-base').trim() || '#ffffff'

const resolveTheme = async (id: string): Promise<ThemePackage | null> => {
  if (id === 'default') {
    return null
  }
  const builtIn = findBuiltInTheme(id)
  if (builtIn) {
    return builtIn
  }
  return (await loadTheme(id))?.data ?? null
}

const applyChatBackground = async (
  setting: string,
  theme: ThemePackage | null,
  isDark: boolean
) => {
  const rootStyle = document.documentElement.style
  let imageData: string | undefined
  let tiled = false
  if (setting === 'custom') {
    if (customWallpaperCache === undefined) {
      try {
        customWallpaperCache = (await loadWallpaper()) ?? null
      } catch {
        customWallpaperCache = null
      }
    }
    imageData = customWallpaperCache?.data
  } else if (setting === 'theme') {
    imageData = theme?.wallpaper?.data
    tiled = theme?.wallpaper?.tiled === true
  }
  if (imageData) {
    rootStyle.removeProperty('--app-chat-bg')
    // 暗色模式给壁纸叠压暗层，避免亮色壁纸刺眼
    const dim = isDark ? 'linear-gradient(rgba(10, 12, 16, 0.55), rgba(10, 12, 16, 0.55)), ' : ''
    rootStyle.setProperty('--app-chat-bg-image', `${dim}url("${imageData}")`)
    rootStyle.setProperty('--app-chat-bg-repeat', tiled ? 'repeat' : 'no-repeat')
    rootStyle.setProperty('--app-chat-bg-size', tiled ? 'auto' : 'cover')
  } else if (/^#[0-9a-f]{6}$/.test(setting)) {
    rootStyle.setProperty('--app-chat-bg', setting)
    rootStyle.removeProperty('--app-chat-bg-image')
  } else {
    rootStyle.removeProperty('--app-chat-bg')
    rootStyle.removeProperty('--app-chat-bg-image')
  }
}

const applyAppearance = async () => {
  const seq = ++applySeq
  const settings = useSettings.getState()
  const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches

  // 1. 主题包（内置主题或存储主题；id 变化才重新读库）
  if (!themeCache || themeCache.id !== settings.activeThemeId) {
    themeCache = { id: settings.activeThemeId, data: await resolveTheme(settings.activeThemeId) }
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

  // 4. 密度 / 5. 动效（auto 跟随系统减弱动效偏好）
  setStyle('app-density-style', settings.density === 'compact' ? COMPACT_HEIGHTS : null)
  const motionOff =
    settings.motion === 'off' ||
    (settings.motion === 'auto' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  setStyle('app-motion-style', motionOff ? MOTION_OFF : null)
  document.body.toggleAttribute('data-motion-off', motionOff)

  // 6. 聊天背景：自传壁纸 / 主题包壁纸 / 纯色
  await applyChatBackground(settings.chatBackground, theme, isDark)

  // 7. 状态栏、地址栏与 PWA manifest（样式注入完成后再取生效值）
  if (seq === applySeq) {
    requestAnimationFrame(() => {
      if (seq !== applySeq) {
        return
      }
      const bgCurrent = currentBg()
      // 当前模式的 computed 值只反映本模式；另一模式从主题数据推断
      const themeBgDark = theme?.dark?.bgBase
      const themeBgLight = theme?.light.bgBase
      const bgLight = isDark ? (themeBgLight ?? '#ffffff') : bgCurrent
      const bgDark = isDark ? bgCurrent : (themeBgDark ?? '#1f2024')
      syncChrome(bgLight, bgDark)
    })
  }
}

let subscribed = false

/** 应用启动时调用一次；订阅设置与系统偏好变化自动重新注入 */
export const setupAppearance = () => {
  if (subscribed) {
    return
  }
  subscribed = true
  useSettings.subscribe(() => void applyAppearance())
  for (const query of ['(prefers-color-scheme: dark)', '(prefers-reduced-motion: reduce)']) {
    window.matchMedia(query).addEventListener('change', () => void applyAppearance())
  }
  void applyAppearance()
}
