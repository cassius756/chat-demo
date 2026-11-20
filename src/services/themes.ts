import type { DBSchema, IDBPDatabase } from 'idb'
import { createId } from '../utils/id.js'

/**
 * 主题包：一份 JSON 文件同时适用于桌面浏览器、PWA 与 Android WebView（同一套 CSS 变量）。
 * 颜色键为语义白名单（camelCase），导入时校验，防止任意 CSS 注入。
 */
export const THEME_COLOR_KEYS = {
  brandPrimary: '--dsw-alias-brand-primary',
  brandText: '--dsw-alias-brand-text',
  bgBase: '--dsw-alias-bg-base',
  bgLayer2: '--dsw-alias-bg-layer-2',
  bgLayer3: '--dsw-alias-bg-layer-3',
  labelPrimary: '--dsw-alias-label-primary',
  labelSecondary: '--dsw-alias-label-secondary',
  labelTertiary: '--dsw-alias-label-tertiary',
  borderL1: '--dsw-alias-border-l1',
  borderL2: '--dsw-alias-border-l2',
  bubble: '--dsw-specific-bubble',
} as const

export type ThemeColorKey = keyof typeof THEME_COLOR_KEYS
export type ThemeColors = Partial<Record<ThemeColorKey, string>>

export const RADIUS_KEYS = ['s', 'm', 'l', 'xl', 'pill'] as const
export type RadiusKey = (typeof RADIUS_KEYS)[number]

export type ThemePackage = {
  name: string
  version: 1
  light: ThemeColors
  /** 缺省时深色模式只应用品牌色类覆盖，背景与文字保持系统深色默认 */
  dark?: ThemeColors
  radius?: Partial<Record<RadiusKey, number>>
  wallpaper?: { data: string; tiled?: boolean }
}

export class ThemeError extends Error {
  constructor(readonly key: 'themeInvalidJson' | 'themeInvalidFormat' | 'themeTooLarge') {
    super(key)
    this.name = 'ThemeError'
  }
}

/** 壁纸 data URL 的大小上限（字符数，约 2.5MB 图片） */
const MAX_WALLPAPER_LENGTH = 3_500_000

const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

const readColors = (value: unknown, error: () => never): ThemeColors => {
  if (value === undefined || value === null) {
    return {}
  }
  if (typeof value !== 'object') {
    error()
  }
  const colors: ThemeColors = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!Object.hasOwn(THEME_COLOR_KEYS, key)) {
      continue // 未知键忽略（向前兼容）
    }
    if (raw === null || raw === undefined) {
      continue
    }
    if (!isHexColor(raw)) {
      error()
    }
    colors[key as ThemeColorKey] = raw.toLowerCase()
  }
  return colors
}

/** 校验并规范化主题包 JSON（未知颜色键忽略，壁纸超限拒绝） */
export const validateThemePackage = (value: unknown): ThemePackage => {
  const error = (): never => {
    throw new ThemeError('themeInvalidFormat')
  }
  if (typeof value !== 'object' || value === null) {
    throw new ThemeError('themeInvalidJson')
  }
  const raw = value as Record<string, unknown>
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    error()
  }
  const name = (raw.name as string).trim().slice(0, 40)
  if (raw.version !== 1) {
    error()
  }
  const light = readColors(raw.light, error)
  const dark = readColors(raw.dark, error)
  let radius: ThemePackage['radius']
  if (raw.radius !== undefined) {
    if (typeof raw.radius !== 'object' || raw.radius === null) {
      error()
    }
    radius = {}
    for (const [key, rawValue] of Object.entries(raw.radius as Record<string, unknown>)) {
      if (!RADIUS_KEYS.includes(key as RadiusKey)) {
        continue
      }
      if (
        typeof rawValue === 'number' &&
        Number.isFinite(rawValue) &&
        rawValue >= 0 &&
        rawValue <= 100
      ) {
        radius[key as RadiusKey] = Math.round(rawValue)
      } else {
        error()
      }
    }
  }
  let wallpaper: ThemePackage['wallpaper']
  if (raw.wallpaper !== undefined && raw.wallpaper !== null) {
    if (typeof raw.wallpaper !== 'object') {
      error()
    }
    const wp = raw.wallpaper as { data?: unknown; tiled?: unknown }
    if (typeof wp.data === 'string' && wp.data.startsWith('data:image/')) {
      if (wp.data.length > MAX_WALLPAPER_LENGTH) {
        throw new ThemeError('themeTooLarge')
      }
      wallpaper = { data: wp.data, tiled: wp.tiled === true }
    } else {
      error()
    }
  }
  return { name, version: 1, light, dark, radius, wallpaper }
}

// ---------- 颜色工具（纯函数） ----------

const hexChannel = (hex: string, start: number): number =>
  Number.parseInt(hex.slice(start, start + 2), 16)

const hexToRgb = (hex: string): [number, number, number] => [
  hexChannel(hex, 1),
  hexChannel(hex, 3),
  hexChannel(hex, 5),
]

const rgbToHex = (rgb: [number, number, number]): string =>
  '#' + rgb.map((value) => value.toString(16).padStart(2, '0')).join('')

/** 线性混合：amount 为 toward 所占比例（0-1） */
export const mixColors = (from: string, toward: string, amount: number): string => {
  const a = hexToRgb(from)
  const b = hexToRgb(toward)
  return rgbToHex(
    [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * amount)) as [number, number, number]
  )
}

export const relativeLuminance = (hex: string): number => {
  const [r, g, b] = hexToRgb(hex).map((value) => {
    const srgb = value / 255
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** 由强调色生成浅色模式与深色模式下的派生色组（气泡/幽灵按钮底色等） */
export const deriveAccentPalette = (accent: string) => ({
  light: {
    bubble: mixColors(accent, '#ffffff', 0.9),
    ghostFill: mixColors(accent, '#ffffff', 0.88),
    ghostBorder: mixColors(accent, '#ffffff', 0.62),
    ghostHover: mixColors(accent, '#ffffff', 0.8),
    primaryHover: mixColors(accent, '#ffffff', 0.14),
  },
  dark: {
    bubble: mixColors(accent, '#14161a', 0.82),
    ghostFill: mixColors(accent, '#14161a', 0.84),
    ghostBorder: mixColors(accent, '#14161a', 0.58),
    ghostHover: mixColors(accent, '#14161a', 0.74),
    primaryHover: mixColors(accent, '#000000', 0.22),
  },
})

// ---------- 存储（IndexedDB themes 表，独立于会话数据） ----------

export interface ThemeDB extends DBSchema {
  themes: { key: string; value: StoredTheme }
}

export type StoredTheme = { id: string; name: string; data: ThemePackage }

let dbPromise: Promise<IDBPDatabase<ThemeDB>> | null = null

const getThemeDB = () =>
  (dbPromise ??= (async () => {
    const { openDB } = await import('idb')
    return openDB<ThemeDB>('chat-demo-themes', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('themes')) {
          db.createObjectStore('themes', { keyPath: 'id' })
        }
      },
    }).catch((error: unknown) => {
      dbPromise = null
      throw error
    })
  })())

export const saveTheme = async (data: ThemePackage, id?: string): Promise<StoredTheme> => {
  const theme: StoredTheme = { id: id ?? createId(), name: data.name, data }
  ;(await getThemeDB()).put('themes', theme)
  return theme
}

export const loadThemes = async (): Promise<StoredTheme[]> => (await getThemeDB()).getAll('themes')

export const deleteTheme = async (id: string): Promise<void> => {
  ;(await getThemeDB()).delete('themes', id)
}

export const loadTheme = async (id: string): Promise<StoredTheme | undefined> =>
  (await getThemeDB()).get('themes', id)
