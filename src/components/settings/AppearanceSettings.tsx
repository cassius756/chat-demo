import { useTranslate } from '../../i18n/index.js'
import { Select } from '../base/Select.js'
import { setDensity, setFontSize, setMotion, useSettings } from '../../services/settings.js'
import styles from './Settings.module.css'

/** 外观设置：字号 + 密度 + 动效（颜色主题使用默认设计令牌，不提供自定义） */
export const AppearanceSettings = () => {
  const t = useTranslate()
  const settings = useSettings()

  return (
    <>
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
