import clsx from 'clsx'
import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { updateSessionSettings } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { IconCloseOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { registerOverlay } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { closeSessionSettings, useSessionSettings } from './sessionSettingsState.js'
import styles from './SessionSettingsPanel.module.css'

const MAX_TOKEN_OPTIONS = [4096, 8192, 16384, 32768]

/** 本会话用量：遍历全部消息（含分支）的 usage 聚合 */
const useSessionUsage = (session: Session) =>
  useMemo(() => {
    const totals = { inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheWrite: 0 }
    let replies = 0
    for (const message of session.messages) {
      const usage = message.role === 'assistant' ? message.usage : undefined
      if (!usage) {
        continue
      }
      replies += 1
      totals.inputTokens += usage.input_tokens
      totals.outputTokens += usage.output_tokens
      totals.cacheRead += usage.cache_read_input_tokens
      totals.cacheWrite += usage.cache_creation_input_tokens
    }
    return { ...totals, replies }
  }, [session.messages])

/**
 * 会话设置右侧边栏：Telegram 式从右缘滑入（桌面 400px + 遮罩，移动端全屏 + 主内容后退）。
 * 集中承载会话信息、系统提示词、参数覆盖与用量查看；入口仍是标题栏齿轮，按钮不变。
 */
export const SessionSettingsPanel = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const open = useSessionSettings((state) => state.open)
  const titleId = useId()
  const usage = useSessionUsage(session)
  const [promptValue, setPromptValue] = useState(session.systemPrompt ?? '')
  const formatNumber = (value: number) => value.toLocaleString()
  const formatTime = (ms: number) => new Date(ms).toLocaleString()

  // Esc 关闭：仅打开时入遮盖层栈，只响应最上层（面板内 Select 展开时其捕获 Esc 优先）
  useEffect(() => (open ? registerOverlay(closeSessionSettings) : undefined), [open])

  const paramValue = (value: boolean | undefined) =>
    value === undefined ? 'global' : value ? 'on' : 'off'
  const setParam = (key: 'thinking' | 'search', value: string) =>
    updateSessionSettings(session.id, {
      [key]: value === 'global' ? undefined : value === 'on',
    })

  const maxTokens =
    session.maxOutputTokens !== undefined ? String(session.maxOutputTokens) : 'unlimited'

  return (
    <>
      <div
        className={clsx(styles.mask, open && styles.maskOpen)}
        onMouseDown={(event) => event.target === event.currentTarget && closeSessionSettings()}
      />
      <div
        className={clsx(styles.panel, open && styles.panelOpen)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className={styles.header}>
          <div id={titleId} className={styles.title}>
            {t('sessionSettingsTitle')}
          </div>
          <IconButton
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={closeSessionSettings}
          />
        </div>
        <div className={styles.body}>
          <section>
            <h3 className={styles.sectionTitle}>{t('sessionSettingsInfo')}</h3>
            <dl className={styles.infoList}>
              <div>
                <dt>{t('sessionSettingsCreatedAt')}</dt>
                <dd>{formatTime(session.createdAt)}</dd>
              </div>
              <div>
                <dt>{t('sessionSettingsUpdatedAt')}</dt>
                <dd>{formatTime(session.updatedAt)}</dd>
              </div>
              <div>
                <dt>{t('sessionSettingsMessageCount')}</dt>
                <dd>{formatNumber(session.messages.length)}</dd>
              </div>
            </dl>
          </section>

          <section>
            <h3 className={styles.sectionTitle}>{t('sessionSettingsPrompt')}</h3>
            <div className={styles.description}>{t('sessionPromptDescription')}</div>
            <textarea
              className={styles.promptInput}
              placeholder={t('sessionPromptPlaceholder')}
              spellCheck={false}
              value={promptValue}
              onChange={(event) => setPromptValue(event.target.value)}
            />
            <div className={styles.rowActions}>
              <Button
                variant="outlined"
                size="s"
                disabled={!session.systemPrompt && !promptValue.trim()}
                onClick={() => {
                  updateSessionSettings(session.id, { systemPrompt: undefined })
                  setPromptValue('')
                }}
              >
                {t('sessionPromptFollowGlobal')}
              </Button>
              <Button
                size="s"
                disabled={(promptValue.trim() || '') === (session.systemPrompt ?? '')}
                onClick={() => updateSessionSettings(session.id, { systemPrompt: promptValue })}
              >
                {t('confirm')}
              </Button>
            </div>
          </section>

          <section>
            <h3 className={styles.sectionTitle}>{t('sessionSettingsParams')}</h3>
            <div className={styles.paramRow}>
              <span>{t('thinkingSwitch')}</span>
              <Select
                ariaLabel={t('thinkingSwitch')}
                value={paramValue(session.thinking)}
                options={[
                  { value: 'global', label: t('sessionSettingsFollowGlobal') },
                  { value: 'on', label: t('sessionSettingsOn') },
                  { value: 'off', label: t('sessionSettingsOff') },
                ]}
                onChange={(value) => setParam('thinking', value)}
              />
            </div>
            <div className={styles.paramRow}>
              <span>{t('search')}</span>
              <Select
                ariaLabel={t('search')}
                value={paramValue(session.search)}
                options={[
                  { value: 'global', label: t('sessionSettingsFollowGlobal') },
                  { value: 'on', label: t('sessionSettingsOn') },
                  { value: 'off', label: t('sessionSettingsOff') },
                ]}
                onChange={(value) => setParam('search', value)}
              />
            </div>
            <div className={styles.paramRow}>
              <span>{t('sessionSettingsMaxTokens')}</span>
              <Select
                ariaLabel={t('sessionSettingsMaxTokens')}
                value={maxTokens}
                options={[
                  { value: 'unlimited', label: t('sessionSettingsMaxTokensUnlimited') },
                  ...MAX_TOKEN_OPTIONS.map((value) => ({
                    value: String(value),
                    label: formatNumber(value),
                  })),
                ]}
                onChange={(value) =>
                  updateSessionSettings(session.id, {
                    maxOutputTokens: value === 'unlimited' ? undefined : Number(value),
                  })
                }
              />
            </div>
          </section>

          <section>
            <h3 className={styles.sectionTitle}>{t('sessionSettingsUsage')}</h3>
            {usage.replies === 0 ? (
              <div className={styles.description}>{t('usageStatsEmpty')}</div>
            ) : (
              <>
                <div className={styles.usageTotals}>
                  <span>
                    {t('usageStatsSessions', { count: '1', messages: formatNumber(usage.replies) })}
                  </span>
                </div>
                <div className={styles.usageTotals}>
                  <span>{t('usageStatsInput', { count: formatNumber(usage.inputTokens) })}</span>
                  <span>{t('usageStatsOutput', { count: formatNumber(usage.outputTokens) })}</span>
                  <span>{t('usageStatsCacheRead', { count: formatNumber(usage.cacheRead) })}</span>
                  <span>
                    {t('usageStatsCacheWrite', { count: formatNumber(usage.cacheWrite) })}
                  </span>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  )
}
