import { create } from 'zustand'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 本机设置，存 localStorage：API Key、API 服务地址、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
type Settings = {
  apiKey: string | null
  /** 自定义 API 服务地址；空串表示使用构建期默认地址（https://api.deepseek.com） */
  apiOrigin: string
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
  /** 强调色：default 官方蓝 | auto 跟随系统（Android 12+ 动态取色）| #rrggbb 自定义 */
  accent: string
  /** 界面字号档位（缩放根字号） */
  fontSize: 's' | 'm' | 'l' | 'xl'
  /** 控件密度 */
  density: 'comfortable' | 'compact'
  /** 动效：auto 跟随系统减弱动效偏好，on/off 显式开关 */
  motion: 'auto' | 'on' | 'off'
  /** 聊天背景：theme 跟随主题包 | custom 用户自传壁纸 | #rrggbb 纯色 */
  chatBackground: string
  /** 生效的主题包 id；default 为内置主题 */
  activeThemeId: string
}

const KEYS = {
  apiKey: 'chat-demo:api-key',
  apiOrigin: 'chat-demo:api-origin',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  siderCollapsed: 'chat-demo:sider-collapsed',
  accent: 'chat-demo:accent',
  fontSize: 'chat-demo:font-size',
  density: 'chat-demo:density',
  motion: 'chat-demo:motion',
  chatBackground: 'chat-demo:chat-background',
  activeThemeId: 'chat-demo:active-theme',
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 校验 #rrggbb 颜色值；非法返回空串 */
export const normalizeAccent = (value: string): string => {
  const trimmed = value.trim().toLowerCase()
  return /^#[0-9a-f]{6}$/.test(trimmed) ? trimmed : ''
}

/** 兼容旧布尔存储：'false' → off，其余 → auto（跟随系统） */
const initialMotion = (saved: string | null): 'auto' | 'on' | 'off' =>
  saved === 'off' || saved === 'false' ? 'off' : saved === 'on' || saved === 'true' ? 'on' : 'auto'

const initialEnum = <T extends string>(
  values: readonly T[],
  fallback: T,
  saved: string | null
): T => ((values as readonly string[]).includes(saved ?? '') ? (saved as T) : fallback)

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/**
 * 规范化自定义 API 地址：去空白与尾部斜杠，保留协议/主机/路径（支持带子路径的网关）；
 * 非 http(s)、含查询串或无法解析的一律归为空串（即回落默认地址）。
 */
export const normalizeApiOrigin = (value: string): string => {
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) {
    return ''
  }
  try {
    const url = new URL(trimmed)
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.search || url.hash) {
      return ''
    }
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return ''
  }
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

export const useSettings = create<Settings>(() => ({
  apiKey: read(KEYS.apiKey),
  apiOrigin: normalizeApiOrigin(read(KEYS.apiOrigin) ?? ''),
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  accent: normalizeAccent(read(KEYS.accent) ?? ''),
  fontSize: initialEnum(['s', 'm', 'l', 'xl'], 'm', read(KEYS.fontSize)),
  density: initialEnum(['comfortable', 'compact'], 'comfortable', read(KEYS.density)),
  motion: initialMotion(read(KEYS.motion)),
  chatBackground: normalizeAccent(read(KEYS.chatBackground) ?? '') || 'theme',
  activeThemeId: read(KEYS.activeThemeId) ?? 'default',
}))

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setApiKey = (apiKey: string | null) => {
  write(KEYS.apiKey, apiKey)
  useSettings.setState({ apiKey })
}

export const setApiOrigin = (apiOrigin: string) => {
  const normalized = normalizeApiOrigin(apiOrigin)
  write(KEYS.apiOrigin, normalized || null)
  useSettings.setState({ apiOrigin: normalized })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

export const setAccent = (accent: string) => {
  const normalized = accent === 'auto' ? 'auto' : normalizeAccent(accent)
  write(KEYS.accent, normalized || null)
  useSettings.setState({ accent: normalized })
}

export const setFontSize = (fontSize: Settings['fontSize']) => {
  write(KEYS.fontSize, fontSize)
  useSettings.setState({ fontSize })
}

export const setDensity = (density: Settings['density']) => {
  write(KEYS.density, density)
  useSettings.setState({ density })
}

export const setMotion = (motion: Settings['motion']) => {
  write(KEYS.motion, motion)
  useSettings.setState({ motion })
}

export const setChatBackground = (chatBackground: string) => {
  const normalized =
    chatBackground === 'theme' || chatBackground === 'custom'
      ? chatBackground
      : normalizeAccent(chatBackground)
  write(KEYS.chatBackground, normalized.match(/^#/) ? normalized : null)
  useSettings.setState({ chatBackground: normalized || 'theme' })
}

export const setActiveThemeId = (activeThemeId: string) => {
  write(KEYS.activeThemeId, activeThemeId !== 'default' ? activeThemeId : null)
  useSettings.setState({ activeThemeId })
}
