import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import {
  BUILT_IN_THEMES,
  clearWallpaper,
  loadThemes,
  saveTheme,
  saveWallpaper,
  themeContrastWarning,
  deleteTheme as removeStoredTheme,
  type StoredTheme,
} from '../../services/themes.js'
import { themeFileToPackage } from '../../services/telegramTheme.js'
import {
  setActiveThemeId,
  setAccent,
  setChatBackground,
  setDensity,
  setFontSize,
  setMotion,
  useSettings,
} from '../../services/settings.js'
import styles from './Settings.module.css'

const ACCENT_PRESETS = [
  '#3964fe', // 官方蓝（默认）
  '#2f855a',
  '#7c5cd6',
  '#e0644c',
  '#d6417c',
  '#0f9db0',
  '#b7791f',
  '#5a6b7c',
]

const BACKGROUND_PRESETS = ['#f4f6f8', '#faf5ef', '#eef4f1', '#f7eef5', '#eef2fa', '#fdf0ee']

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

/** 主题条目的双色预览点 */
const ThemeSwatch = ({ brand, bg }: { brand?: string; bg?: string }) => (
  <span className={styles.themeSwatch}>
    <span style={{ background: brand ?? '#3964fe' }} />
    <span style={{ background: bg ?? '#ffffff' }} />
  </span>
)

/** 外观设置：主题包（内置/导入）+ 强调色 + 字号 + 密度 + 聊天背景 + 动效 */
export const AppearanceSettings = () => {
  const t = useTranslate()
  const settings = useSettings()
  const [themes, setThemes] = useState<StoredTheme[] | null>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const wallpaperRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void loadThemes()
      .then(setThemes)
      .catch(() => setThemes([]))
  }, [])

  const refreshThemes = async () => setThemes(await loadThemes())

  const importTheme = async (file: File) => {
    try {
      const theme = await themeFileToPackage(file)
      const stored = await saveTheme(theme)
      await refreshThemes()
      setActiveThemeId(stored.id)
      if (themeContrastWarning(theme)) {
        showToast({ key: 'themeLowContrast', type: 'error' })
      } else {
        showToast({ key: 'themeImported', params: { name: stored.name } })
      }
    } catch (error) {
      showToast({
        key:
          error instanceof Error && error.message.startsWith('invalid theme')
            ? 'themeInvalid'
            : 'themeImportFailed',
        type: 'error',
      })
    }
  }

  const uploadWallpaper = async (file: File) => {
    try {
      const data = await readFileAsDataUrl(file)
      if (data.length > 3_500_000) {
        showToast({ key: 'wallpaperTooLarge', type: 'error' })
        return
      }
      await saveWallpaper(data)
      setChatBackground('custom')
      showToast({ key: 'wallpaperApplied' })
    } catch {
      showToast({ key: 'themeImportFailed', type: 'error' })
    }
  }

  const exportTheme = () => {
    const builtIn = BUILT_IN_THEMES.find((item) => item.id === settings.activeThemeId)
    const stored = themes?.find((item) => item.id === settings.activeThemeId)
    const source = builtIn?.data ?? stored?.data
    if (!source) {
      return
    }
    // 导出包含用户当前的强调色覆盖（品牌色系），形成"当前生效外观"
    const accentOverride = /^#[0-9a-f]{6}$/.test(settings.accent)
      ? { brandPrimary: settings.accent, brandText: settings.accent }
      : {}
    const themePackage = {
      ...source,
      light: { ...source.light, ...accentOverride },
      dark: { ...(source.dark ?? {}), ...accentOverride },
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(themePackage, null, 2)], { type: 'application/json' })
    )
    requestAnimationFrame(() => {
      const link = document.createElement('a')
      link.href = url
      link.download = `${source.name || 'theme'}.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    })
  }

  const themeActive = (id: string) =>
    settings.activeThemeId === id ? styles.themeActive : styles.themeItem

  return (
    <>
      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceThemePackage')}</div>
          <div className={styles.themeList}>
            <button
              type="button"
              className={themeActive('default')}
              onClick={() => setActiveThemeId('default')}
            >
              {t('appearanceThemeDefault')}
            </button>
            {BUILT_IN_THEMES.map(({ id, data }) => (
              <button
                key={id}
                type="button"
                className={themeActive(id)}
                onClick={() => setActiveThemeId(id)}
              >
                <ThemeSwatch brand={data.light.brandPrimary} bg={data.light.bgBase} />
                {data.name}
              </button>
            ))}
            {(themes ?? []).map((theme) => (
              <span key={theme.id} className={styles.themeItemWrap}>
                <button
                  type="button"
                  className={themeActive(theme.id)}
                  onClick={() => setActiveThemeId(theme.id)}
                >
                  <ThemeSwatch brand={theme.data.light.brandPrimary} bg={theme.data.light.bgBase} />
                  {theme.name}
                </button>
                <button
                  type="button"
                  className={styles.themeDelete}
                  aria-label={t('delete')}
                  onClick={() => {
                    void removeStoredTheme(theme.id).then(async () => {
                      if (settings.activeThemeId === theme.id) {
                        setActiveThemeId('default')
                      }
                      await refreshThemes()
                    })
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className={styles.rowActions}>
            <Button
              variant="outlined"
              size="s"
              className={styles.cellButton}
              onClick={() => importRef.current?.click()}
            >
              {t('themeImport')}
            </Button>
            <Button
              variant="outlined"
              size="s"
              className={styles.cellButton}
              disabled={settings.activeThemeId === 'default'}
              onClick={exportTheme}
            >
              {t('themeExport')}
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".json,.attheme,.tdesktop-theme,.tdesktop-palette"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  void importTheme(file)
                }
              }}
            />
          </div>
          <div className={styles.description}>
            {/^#[0-9a-f]{6}$/.test(settings.accent)
              ? t('themeAccentOverrideHint')
              : t('themePackageHint')}
          </div>
        </div>
      </div>

      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceAccent')}</div>
          <div className={styles.swatches}>
            {ACCENT_PRESETS.map((color) => (
              <button
                key={color}
                type="button"
                className={settings.accent === color ? styles.swatchActive : styles.swatch}
                style={{ background: color }}
                aria-label={color}
                onClick={() => setAccent(color === ACCENT_PRESETS[0] ? '' : color)}
              />
            ))}
            {Capacitor.isNativePlatform() ? (
              <button
                type="button"
                className={settings.accent === 'auto' ? styles.swatchAutoActive : styles.swatchAuto}
                onClick={() => setAccent(settings.accent === 'auto' ? '' : 'auto')}
                title={t('appearanceAccentAuto')}
              >
                {t('appearanceAccentAuto')}
              </button>
            ) : null}
            <label className={styles.swatchCustom}>
              <input
                type="color"
                value={/^#[0-9a-f]{6}$/.test(settings.accent) ? settings.accent : ACCENT_PRESETS[0]}
                onChange={(event) => setAccent(event.target.value)}
              />
              <span>{t('appearanceAccentCustom')}</span>
            </label>
          </div>
        </div>
      </div>

      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceFontSize')}</div>
          <Select
            ariaLabel={t('appearanceFontSize')}
            value={settings.fontSize}
            options={[
              { value: 's', label: t('appearanceFontSizeS') },
              { value: 'm', label: t('appearanceFontSizeM') },
              { value: 'l', label: t('appearanceFontSizeL') },
              { value: 'xl', label: t('appearanceFontSizeXl') },
            ]}
            onChange={(value) => setFontSize(value as typeof settings.fontSize)}
          />
        </div>
      </div>

      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceDensity')}</div>
          <Select
            ariaLabel={t('appearanceDensity')}
            value={settings.density}
            options={[
              { value: 'comfortable', label: t('appearanceDensityComfortable') },
              { value: 'compact', label: t('appearanceDensityCompact') },
            ]}
            onChange={(value) => setDensity(value as typeof settings.density)}
          />
        </div>
      </div>

      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceChatBackground')}</div>
          <div className={styles.swatches}>
            <button
              type="button"
              className={
                settings.chatBackground === 'theme' ? styles.swatchAutoActive : styles.swatchAuto
              }
              onClick={() => setChatBackground('theme')}
            >
              {t('appearanceChatBackgroundTheme')}
            </button>
            {BACKGROUND_PRESETS.map((color) => (
              <button
                key={color}
                type="button"
                className={settings.chatBackground === color ? styles.swatchActive : styles.swatch}
                style={{ background: color }}
                aria-label={color}
                onClick={() => setChatBackground(color)}
              />
            ))}
            <label className={styles.swatchCustom}>
              <input
                type="color"
                value={
                  /^#[0-9a-f]{6}$/.test(settings.chatBackground)
                    ? settings.chatBackground
                    : BACKGROUND_PRESETS[0]
                }
                onChange={(event) => setChatBackground(event.target.value)}
              />
            </label>
          </div>
          <div className={styles.rowActions}>
            <Button
              variant="outlined"
              size="s"
              className={styles.cellButton}
              onClick={() => wallpaperRef.current?.click()}
            >
              {t('wallpaperUpload')}
            </Button>
            {settings.chatBackground === 'custom' ? (
              <Button
                variant="outlined"
                size="s"
                className={styles.cellButton}
                onClick={() => {
                  void clearWallpaper()
                  setChatBackground('theme')
                }}
              >
                {t('wallpaperClear')}
              </Button>
            ) : null}
            <input
              ref={wallpaperRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  void uploadWallpaper(file)
                }
              }}
            />
          </div>
          <div className={styles.description}>{t('appearanceChatBackgroundHint')}</div>
        </div>
      </div>

      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceMotion')}</div>
          <Select
            ariaLabel={t('appearanceMotion')}
            value={settings.motion}
            options={[
              { value: 'auto', label: t('appearanceMotionAuto') },
              { value: 'on', label: t('appearanceMotionOn') },
              { value: 'off', label: t('appearanceMotionOff') },
            ]}
            onChange={(value) => setMotion(value as typeof settings.motion)}
          />
        </div>
      </div>
    </>
  )
}
