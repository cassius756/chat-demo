import { readArchive, readEntry, skipEntry, ArchiveError } from './chat/history/zipReader.js'
import {
  deriveAccentPalette,
  mixColors,
  relativeLuminance,
  validateThemePackage,
  type ThemePackage,
} from './themes.js'

/**
 * Telegram 主题导入：把 .attheme（Android 键值文本）与 .tdesktop-theme/.tdesktop-palette
 * （桌面 ZIP/调色板文本）映射为本项目的主题包。只取关键映射键，其余忽略；
 * 深色块由浅色映射派生（背景亮度反转、品牌色保留）。
 */

type Palette = Record<string, string>

const argbToHex = (value: string): string | null => {
  const hex = value.replace('#', '').trim()
  if (!/^[0-9a-fA-F]{6}$/.test(hex) && !/^[0-9a-fA-F]{8}$/.test(hex)) {
    return null
  }
  // Android attheme 是 #AARRGGBB，取后 6 位 RGB
  return '#' + hex.slice(-6).toLowerCase()
}

/** 解析 .attheme 文本（每行 `key: #AARRGGBB`；渐变键取两色均值） */
export const parseAtTheme = (text: string): Palette => {
  const palette: Palette = {}
  for (const line of text.split(/\r?\n/)) {
    const separator = line.indexOf(':')
    if (separator <= 0) {
      continue
    }
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    const hex = value.includes('-') ? averageGradient(value) : argbToHex(value)
    if (key && hex) {
      palette[key] = hex
    }
  }
  return palette
}

/**
 * 提取 .attheme 末尾的壁纸：无键名的超长 base64 段，解码首字节为图片魔数才采纳。
 * 返回 data URL；无壁纸返回 null。
 */
export const extractAtThemeWallpaper = (text: string): string | null => {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    // 壁纸是超长 base64（JPEG/PNG/WebP），排除键值行与短行
    if (trimmed.length < 1000 || trimmed.includes(':')) {
      continue
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
      continue
    }
    const prefix = trimmed.slice(0, 32)
    if (prefix.startsWith('/9j/')) {
      return 'data:image/jpeg;base64,' + trimmed
    }
    if (prefix.startsWith('iVBOR')) {
      return 'data:image/png;base64,' + trimmed
    }
    if (prefix.startsWith('UklGR')) {
      return 'data:image/webp;base64,' + trimmed
    }
  }
  return null
}

/** 解析 colors.tdesktop-palette 文本（每行 `key: rrggbb`，支持 // 注释） */
export const parseDesktopPalette = (text: string): Palette => {
  const palette: Palette = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) {
      continue
    }
    const separator = line.indexOf(':')
    if (separator <= 0) {
      continue
    }
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    const hex = value.startsWith('#') ? argbToHex(value) : argbToHex('#' + value)
    if (key && hex) {
      palette[key] = hex
    }
  }
  return palette
}

/** 渐变键取两色均值：`chat_outBubbleGradient: #FF5ABA45-#FFA8C756` */
const averageGradient = (value: string): string | null => {
  const parts = value.split('-').map((part) => argbToHex(part))
  if (parts.length !== 2 || parts.some((part) => part === null)) {
    return null
  }
  const [a, b] = parts as [string, string]
  return mixColors(a, b, 0.5)
}

/** Android attheme 键 → 主题包键 */
const AT_MAP: Record<string, string> = {
  windowBackgroundWhite: 'bgBase',
  windowBackgroundWhiteBlackText: 'labelPrimary',
  windowBackgroundWhiteGrayText: 'labelSecondary',
  windowBackgroundWhiteBlueText: 'brandText',
  chat_inBubble: 'bgLayer3',
  chat_outBubble: 'brandPrimary',
  chat_messageTextIn: 'labelPrimary',
  chat_messageTextOut: 'labelPrimary',
  chat_inTimeText: 'labelTertiary',
  divider: 'borderL2',
  chat_inBubbleShadow: 'borderL1',
}

/** 桌面 palette 键 → 主题包键 */
const DESKTOP_MAP: Record<string, string> = {
  windowBg: 'bgBase',
  windowBgOver: 'bgLayer2',
  windowFg: 'labelPrimary',
  windowSubTextFg: 'labelSecondary',
  windowBoldTextFg: 'labelPrimary',
  windowActiveText: 'brandText',
  windowActiveBg: 'brandPrimary',
  msgInBg: 'bgLayer3',
  msgOutBg: 'brandPrimary',
  historyTextInFg: 'labelPrimary',
  historyTextOutFg: 'labelPrimary',
  menuBg: 'bgLayer3',
  menuFg: 'labelPrimary',
  menuBorder: 'borderL2',
  boxBg: 'bgLayer2',
  barBg: 'bgBase',
  barFg: 'labelPrimary',
  windowBgRipple: 'borderL1',
}

const fromPalette = (palette: Palette, map: Record<string, string>) => {
  const colors: Record<string, string> = {}
  for (const [paletteKey, themeKey] of Object.entries(map)) {
    const value = palette[paletteKey]
    if (value) {
      colors[themeKey] = value
    }
  }
  return colors
}

/** 深色块派生：背景类亮度反转，文字按背景适配，品牌色保留并微调气泡 */
const deriveDark = (light: Record<string, string>): Record<string, string> => {
  const dark: Record<string, string> = {}
  for (const [key, value] of Object.entries(light)) {
    if (key === 'brandPrimary' || key === 'brandText') {
      dark[key] = value
      continue
    }
    const lightness = relativeLuminance(value)
    if (key === 'bgBase' || key === 'bgLayer2' || key === 'bgLayer3' || key === 'bubble') {
      dark[key] = lightness > 0.4 ? mixColors(value, '#101216', 0.86) : value
    } else {
      // 文字与边框：浅色字转深色字
      dark[key] = lightness > 0.4 ? mixColors(value, '#101216', 0.78) : value
    }
  }
  if (light.brandPrimary) {
    dark.bubble = deriveAccentPalette(light.brandPrimary).dark.bubble
  }
  return dark
}

const buildPackage = (light: Record<string, string>, name: string): ThemePackage =>
  validateThemePackage({
    name,
    version: 1,
    light,
    dark: deriveDark(light),
  })

/** 从 .attheme 文本构建主题包（含末尾壁纸提取） */
export const atThemeToPackage = (text: string, name: string): ThemePackage => {
  const themePackage = buildPackage(fromPalette(parseAtTheme(text), AT_MAP), name)
  const wallpaper = extractAtThemeWallpaper(text)
  if (wallpaper && wallpaper.length <= 3_500_000) {
    return validateThemePackage({ ...themePackage, wallpaper: { data: wallpaper } })
  }
  return themePackage
}

/** 从桌面调色板文本构建主题包 */
export const desktopPaletteToPackage = (text: string, name: string): ThemePackage =>
  buildPackage(fromPalette(parseDesktopPalette(text), DESKTOP_MAP), name)

const asText = async (blob: Blob) => new TextDecoder().decode(await blob.arrayBuffer())

/** 从主题文件（三种 Telegram 格式或本项目 JSON）构建主题包 */
export const themeFileToPackage = async (file: File): Promise<ThemePackage> => {
  const lower = file.name.toLowerCase()
  try {
    if (lower.endsWith('.json')) {
      return validateThemePackage(JSON.parse(await asText(file)))
    }
    if (lower.endsWith('.attheme')) {
      return atThemeToPackage(await asText(file), file.name.replace(/\.attheme$/i, ''))
    }
    if (lower.endsWith('.tdesktop-palette')) {
      return desktopPaletteToPackage(
        await asText(file),
        file.name.replace(/\.tdesktop-palette$/i, '')
      )
    }
    if (lower.endsWith('.tdesktop-theme')) {
      // ZIP：colors.tdesktop-palette + 可选 background.jpg
      let paletteText = ''
      let background: string | undefined
      for await (const entry of readArchive(file)) {
        const path = entry.path.replace(/\\/g, '/').toLowerCase()
        if (path.endsWith('colors.tdesktop-palette')) {
          paletteText = await asText(await readEntry(entry))
        } else if (/\.(jpe?g|png|webp)$/.test(path) && !background) {
          const blob = await readEntry(entry)
          if (blob.size > 0 && blob.size < 2_500_000) {
            background = await blobToDataUrl(blob)
          }
        } else {
          await skipEntry(entry)
        }
      }
      if (!paletteText) {
        throw new Error('palette not found')
      }
      const themePackage = desktopPaletteToPackage(
        paletteText,
        file.name.replace(/\.tdesktop-theme$/i, '')
      )
      if (background) {
        return validateThemePackage({ ...themePackage, wallpaper: { data: background } })
      }
      return themePackage
    }
    throw new Error('unsupported extension')
  } catch (error) {
    if (error instanceof ArchiveError) {
      throw error
    }
    throw new Error(`invalid theme file: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
