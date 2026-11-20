import { useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { updateSessionSettings } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import styles from './SessionSettingsDialog.module.css'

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
 * 会话设置：每个对话页独立入口（标题栏齿轮），集中承载会话信息、系统提示词、
 * 参数覆盖与用量查看。提示词与参数均为会话属性，只在对话页面 UI 修改，不经对话内容。
 */
export const SessionSettingsDialog = ({
  session,
  onClose,
}: {
  session: Session
  onClose: () => void
}) => {
  const t = useTranslate()
  const usage = useSessionUsage(session)
  const [promptValue, setPromptValue] = useState(session.systemPrompt ?? '')
  const formatNumber = (value: number) => value.toLocaleString()
  const formatTime = (ms: number) => new Date(ms).toLocaleString()

  const paramValue = (value: boolean | undefined) =>
    value === undefined ? 'global' : value ? 'on' : 'off'
  const setParam = (key: 'thinking' | 'search', value: string) =>
    updateSessionSettings(session.id, {
      [key]: value === 'global' ? undefined : value === 'on',
    })

  const maxTokens =
    session.maxOutputTokens !== undefined ? String(session.maxOutputTokens) : 'unlimited'

  return (
    <Modal title={t('sessionSettingsTitle')} onClose={onClose} closable>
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
                <span>{t('usageStatsCacheWrite', { count: formatNumber(usage.cacheWrite) })}</span>
              </div>
            </>
          )}
        </section>
      </div>
    </Modal>
  )
}
