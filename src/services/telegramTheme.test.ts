import { describe, expect, it } from 'vitest'
import {
  atThemeToPackage,
  desktopPaletteToPackage,
  extractAtThemeWallpaper,
  parseAtTheme,
  parseDesktopPalette,
} from './telegramTheme.js'

describe('parseAtTheme', () => {
  it('解析键值并从 #AARRGGBB 取 RGB', () => {
    const palette = parseAtTheme('chat_outBubble: #FF2F855A\nchat_inBubble: #FFEFF6F1\n')
    expect(palette.chat_outBubble).toBe('#2f855a')
    expect(palette.chat_inBubble).toBe('#eff6f1')
  })

  it('跳过壁纸 base64 段与非颜色行', () => {
    const palette = parseAtTheme('wallpaper: \nsome junk line\nchat_messageTextIn: #FF000000\n')
    expect(Object.keys(palette)).toEqual(['chat_messageTextIn'])
  })
})

describe('parseDesktopPalette', () => {
  it('解析 rrggbb 无井号格式并支持 // 注释', () => {
    const palette = parseDesktopPalette('// comment\nwindowBg: ffffff\nwindowActiveText: 3964fe\n')
    expect(palette.windowBg).toBe('#ffffff')
    expect(palette.windowActiveText).toBe('#3964fe')
  })
})

describe('atThemeToPackage', () => {
  it('映射关键键并派生深色块', () => {
    const theme = atThemeToPackage(
      'windowBackgroundWhite: #FFFFFFFF\nchat_outBubble: #FF2F855A\nchat_inBubble: #FFEFF6F1\n',
      '绿色'
    )
    expect(theme.name).toBe('绿色')
    expect(theme.light.bgBase).toBe('#ffffff')
    expect(theme.light.brandPrimary).toBe('#2f855a')
    expect(theme.dark?.brandPrimary).toBe('#2f855a')
    // 深色模式背景被压暗
    expect(theme.dark?.bgBase).not.toBe('#ffffff')
  })
})

describe('desktopPaletteToPackage', () => {
  it('映射桌面键', () => {
    const theme = desktopPaletteToPackage(
      'windowBg: f0f4f8\nmsgOutBg: 5b8def\nwindowSubTextFg: 808080\n',
      'Blue'
    )
    expect(theme.light.bgBase).toBe('#f0f4f8')
    expect(theme.light.brandPrimary).toBe('#5b8def')
    expect(theme.light.labelSecondary).toBe('#808080')
  })
})

describe('attheme 壁纸与渐变', () => {
  it('渐变键取两色均值', () => {
    const palette = parseAtTheme('chat_outBubbleGradient: #FF5ABA45-#FFA8C756\n')
    // (#5ABA45 + #A8C756) / 2 ≈ #81b04d
    expect(palette.chat_outBubbleGradient).toBe('#81c14e')
  })

  it('提取末尾 JPEG 壁纸段', () => {
    const fakeJpeg = '/9j/' + 'A'.repeat(1200)
    const wallpaper = extractAtThemeWallpaper(`chat_inBubble: #FFEFF6F1\n${fakeJpeg}\n`)
    expect(wallpaper).toBe('data:image/jpeg;base64,' + fakeJpeg)
  })

  it('无壁纸与短行误判返回 null', () => {
    expect(extractAtThemeWallpaper('chat_inBubble: #FFEFF6F1')).toBeNull()
    expect(extractAtThemeWallpaper('shortbase64line')).toBeNull()
  })
})
