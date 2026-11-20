import { useState } from 'react'
import { useSettings, setSystemPrompt } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './Settings.module.css'

/** 全局系统提示词：自定义助手身份与风格；空 = 官方默认身份，会话级可单独覆盖 */
export const SystemPromptSetting = () => {
  const t = useTranslate()
  const systemPrompt = useSettings((state) => state.systemPrompt)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')

  const save = () => {
    setSystemPrompt(value)
    setValue('')
    setEditing(false)
  }

  return (
    <div className={styles.cell}>
      <div className={styles.apiKey}>
        <div className={styles.label}>{t('systemPromptLabel')}</div>
        {!editing ? (
          <div className={styles.apiKeySaved}>
            <span className={styles.apiKeyMask}>{systemPrompt || t('systemPromptDefault')}</span>
            <button
              type="button"
              className={styles.confirm}
              onClick={() => {
                setSystemPrompt('')
              }}
              disabled={!systemPrompt}
            >
              {t('systemPromptReset')}
            </button>
            <button
              type="button"
              className={styles.confirm}
              onClick={() => {
                setValue(systemPrompt)
                setEditing(true)
              }}
            >
              {t('systemPromptEdit')}
            </button>
          </div>
        ) : (
          <div className={styles.systemPromptInput}>
            <textarea
              placeholder={t('systemPromptPlaceholder')}
              spellCheck={false}
              autoFocus
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                // Ctrl/Cmd+Enter 保存，普通 Enter 保持换行
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  save()
                }
              }}
            />
            <div className={styles.systemPromptActions}>
              <button type="button" className={styles.confirm} onClick={() => setEditing(false)}>
                {t('cancel')}
              </button>
              <button type="button" className={styles.confirm} onClick={save}>
                {t('confirm')}
              </button>
            </div>
          </div>
        )}
        <div className={styles.description}>{t('systemPromptDescription')}</div>
      </div>
    </div>
  )
}
