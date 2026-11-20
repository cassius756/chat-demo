import { useState } from 'react'
import { IconEditOutline16 } from '../base/icons.js'
import { getApiOrigin } from '../../services/api/client.js'
import { useSettings } from '../../services/settings.js'
import { IconButton } from '../base/IconButton.js'
import { useApiOriginForm } from './useApiOriginForm.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './Settings.module.css'

/** API 服务地址：显示当前生效地址，可自定义（网关/中转）或恢复默认 */
export const ApiOriginField = () => {
  const t = useTranslate()
  const apiOrigin = useSettings((state) => state.apiOrigin)
  const [editing, setEditing] = useState(false)
  const form = useApiOriginForm(() => setEditing(false))
  const effective = apiOrigin || getApiOrigin()

  return (
    <div className={styles.cell}>
      <div className={styles.apiKey}>
        <div className={styles.label}>{t('apiOriginLabel')}</div>
        {!editing ? (
          <div className={styles.apiKeySaved}>
            <span className={styles.apiKeyMask}>{effective}</span>
            {apiOrigin ? (
              <button
                type="button"
                className={styles.confirm}
                onClick={() => {
                  form.setValue('')
                  void form.submit()
                }}
              >
                {t('apiOriginReset')}
              </button>
            ) : null}
            <IconButton
              tone="primary"
              icon={<IconEditOutline16 />}
              tooltip={t('apiOriginEdit')}
              onClick={() => setEditing(true)}
            />
          </div>
        ) : (
          <div className={styles.apiKeyInput}>
            <input
              type="text"
              inputMode="url"
              placeholder={t('apiOriginPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              value={form.value}
              onChange={(event) => form.setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  void form.submit()
                }
              }}
              onBlur={() => {
                // 没有输入就离开，回到展示状态
                if (!form.value.trim()) {
                  setEditing(false)
                }
              }}
            />
            <span className={styles.divider} />
            <button
              type="button"
              className={styles.confirm}
              disabled={form.verifying}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void form.submit()}
            >
              {form.verifying ? t('apiOriginVerifying') : t('confirm')}
            </button>
          </div>
        )}
        {editing && form.error ? <div className={styles.error}>{form.error}</div> : null}
      </div>
    </div>
  )
}
