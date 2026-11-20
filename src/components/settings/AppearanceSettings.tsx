import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import {
  loadThemes,
  saveTheme,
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

/** 外观设置：主题包（导入/导出/切换）+ 强调色 + 字号 + 密度 + 聊天背景 + 动效 */
export const AppearanceSettings = () => {
  const t = useTranslate()
  const settings = useSettings()
  const [themes, setThemes] = useState<StoredTheme[] | null>(null)
  const [exportUrl, setExportUrl] = useState<string | null>(null)
  const importRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void loadThemes()
      .then(setThemes)
      .catch(() => setThemes([]))
  }, [])

  useEffect(() => {
    return () => {
      if (exportUrl) {
        URL.revokeObjectURL(exportUrl)
      }
    }
  }, [exportUrl])

  const importTheme = async (file: File) => {
    try {
      const theme = await themeFileToPackage(file)
      const stored = await saveTheme(theme)
      setThemes(await loadThemes())
      setActiveThemeId(stored.id)
      showToast({ key: 'themeImported', params: { name: stored.name } })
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

  const exportTheme = async () => {
    if (settings.activeThemeId === 'default') {
      return
    }
    const stored = themes?.find((item) => item.id === settings.activeThemeId)
    if (!stored) {
      return
    }
    if (exportUrl) {
      URL.revokeObjectURL(exportUrl)
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(stored.data, null, 2)], { type: 'application/json' })
    )
    setExportUrl(url)
    requestAnimationFrame(() => {
      const link = document.createElement('a')
      link.href = url
      link.download = `${stored.name || 'theme'}.json`
      link.click()
    })
  }

  return (
    <>
      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceThemePackage')}</div>
          <div className={styles.themeList}>
            <button
              type="button"
              className={
                settings.activeThemeId === 'default' ? styles.themeActive : styles.themeItem
              }
              onClick={() => setActiveThemeId('default')}
            >
              {t('appearanceThemeDefault')}
            </button>
            {(themes ?? []).map((theme) => (
              <span key={theme.id} className={styles.themeItemWrap}>
                <button
                  type="button"
                  className={
                    settings.activeThemeId === theme.id ? styles.themeActive : styles.themeItem
                  }
                  onClick={() => setActiveThemeId(theme.id)}
                >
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
                      setThemes(await loadThemes())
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
              onClick={() => void exportTheme()}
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
          <div className={styles.description}>{t('themePackageHint')}</div>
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
          <Select
            ariaLabel={t('appearanceChatBackground')}
            value={settings.chatBackground}
            options={[
              { value: 'theme', label: t('appearanceChatBackgroundTheme') },
              ...ACCENT_PRESETS.slice(0, 6).map((color) => ({ value: color, label: color })),
            ]}
            onChange={(value) => setChatBackground(value)}
          />
          <div className={styles.description}>{t('appearanceChatBackgroundHint')}</div>
        </div>
      </div>

      <div className={styles.cell}>
        <div className={styles.apiKey}>
          <div className={styles.label}>{t('appearanceMotion')}</div>
          <Select
            ariaLabel={t('appearanceMotion')}
            value={settings.motion ? 'on' : 'off'}
            options={[
              { value: 'on', label: t('appearanceMotionOn') },
              { value: 'off', label: t('appearanceMotionOff') },
            ]}
            onChange={(value) => setMotion(value === 'on')}
          />
        </div>
      </div>
    </>
  )
}
