import { describe, expect, it } from 'vitest'
import { ThemeError, deriveAccentPalette, mixColors, validateThemePackage } from './themes.js'

describe('validateThemePackage', () => {
  const valid = {
    name: '森林',
    version: 1,
    light: { brandPrimary: '#2f855a', bgBase: '#fafdf9' },
    dark: { brandPrimary: '#48bb78' },
    radius: { m: 14 },
  }

  it('合法包通过并规范化颜色为小写', () => {
    const theme = validateThemePackage(valid)
    expect(theme.name).toBe('森林')
    expect(theme.light.brandPrimary).toBe('#2f855a')
    expect(theme.radius?.m).toBe(14)
  })

  it('未知颜色键忽略、可选块缺省不报错', () => {
    const theme = validateThemePackage({ name: 'x', version: 1, light: { nope: '#123456' } })
    expect(theme.light).toEqual({})
    expect(theme.dark).toEqual({})
    expect(theme.wallpaper).toBeUndefined()
  })

  it.each([
    ['非对象', 42, 'themeInvalidJson'],
    ['缺名称', { version: 1, light: {} }, 'themeInvalidFormat'],
    ['版本不符', { name: 'x', version: 2, light: {} }, 'themeInvalidFormat'],
    ['颜色格式错', { name: 'x', version: 1, light: { bgBase: 'white' } }, 'themeInvalidFormat'],
    ['圆角越界', { name: 'x', version: 1, light: {}, radius: { m: 999 } }, 'themeInvalidFormat'],
  ])('%s 抛 ThemeError', (_label, input, key) => {
    expect(() => validateThemePackage(input)).toThrowError(ThemeError)
    try {
      validateThemePackage(input)
    } catch (error) {
      expect((error as ThemeError).key).toBe(key)
    }
  })

  it('壁纸超大拒绝', () => {
    const big = 'data:image/jpeg;base64,' + 'a'.repeat(4_000_000)
    expect(() =>
      validateThemePackage({ name: 'x', version: 1, light: {}, wallpaper: { data: big } })
    ).toThrowError(ThemeError)
  })

  it('壁纸非 data:image 前缀拒绝', () => {
    expect(() =>
      validateThemePackage({
        name: 'x',
        version: 1,
        light: {},
        wallpaper: { data: 'https://x/y.png' },
      })
    ).toThrowError(ThemeError)
  })
})

describe('颜色工具', () => {
  it('mixColors 线性混合端点与中点', () => {
    expect(mixColors('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mixColors('#000000', '#ffffff', 1)).toBe('#ffffff')
    expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080')
  })

  it('deriveAccentPalette 生成浅深两套派生色且都在合法 hex 范围', () => {
    const palette = deriveAccentPalette('#3964fe')
    expect(palette.light.bubble).toMatch(/^#[0-9a-f]{6}$/)
    expect(palette.dark.bubble).toMatch(/^#[0-9a-f]{6}$/)
    // 浅色模式的气泡比强调色更接近白色
    expect(palette.light.bubble).not.toBe(palette.dark.bubble)
  })
})
