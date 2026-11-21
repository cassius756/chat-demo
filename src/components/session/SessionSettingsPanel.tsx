import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setDraftSettings, useDraftSettings } from '../../services/chat/draftSettings.js'
import { updateSessionSettings } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { IconCloseOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { registerOverlay } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { useMobileSider } from '../sider/mobileSiderState.js'
import { useEdgeDrawer } from '../sider/useEdgeDrawer.js'
import {
  closeSessionSettings,
  openSessionSettings,
  useSessionSettings,
} from './sessionSettingsState.js'
import styles from './SessionSettingsPanel.module.css'

const MAX_TOKEN_OPTIONS = [4096, 8192, 16384, 32768]

/** 本会话用量：遍历全部消息（含分支）的 usage 聚合 */
const useSessionUsage = (session: Session | undefined) =>
  useMemo(() => {
    const totals = { inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheWrite: 0 }
    let replies = 0
    for (const message of session?.messages ?? []) {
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
  }, [session?.messages])

/**
 * 会话设置右侧边栏：Telegram 式从右缘滑入，与左侧抽屉同形态（移动端 300px + 遮罩 +
 * 主内容后退，桌面 400px + 遮罩）。有活跃会话时编辑会话属性；主页（无会话）时编辑
 * 新对话草稿，发送第一条消息创建会话时应用。
 */
export const SessionSettingsPanel = ({ session }: { session?: Session }) => {
  const t = useTranslate()
  const open = useSessionSettings((state) => state.open)
  const draft = useDraftSettings((state) => state.draft)
  const titleId = useId()
  const usage = useSessionUsage(session)
  const [promptValue, setPromptValue] = useState((session ?? draft).systemPrompt ?? '')
  const formatNumber = (value: number) => value.toLocaleString()
  const formatTime = (ms: number) => new Date(ms).toLocaleString()

  // Esc 关闭：仅打开时入遮盖层栈，只响应最上层（面板内 Select 展开时其捕获 Esc 优先）
  useEffect(() => (open ? registerOverlay(closeSessionSettings) : undefined), [open])

  // 手势：横拖面板关闭、右缘左滑拉出（与左侧抽屉镜像）；抽屉打开时不抢右缘手势
  const drawerOpen = useMobileSider((state) => state.open)
  const panelRef = useRef<HTMLDivElement>(null)
  const maskRef = useRef<HTMLDivElement>(null)
  const { onDrawerPointerDown, dragging } = useEdgeDrawer({
    side: 'right',
    open,
    onOpen: openSessionSettings,
    onClose: closeSessionSettings,
    drawerRef: panelRef,
    maskRef,
    shadowVar: '--panel-shadow',
    enabled: !drawerOpen,
  })

  const paramValue = (value: boolean | undefined) =>
    value === undefined ? 'global' : value ? 'on' : 'off'
  const applySettings = (patch: {
    systemPrompt?: string
    thinking?: boolean
    search?: boolean
    maxOutputTokens?: number
  }) => (session ? updateSessionSettings(session.id, patch) : setDraftSettings(patch))
  const setParam = (key: 'thinking' | 'search', value: string) =>
    applySettings({ [key]: value === 'global' ? undefined : value === 'on' })

  const current = session ?? draft
  const maxTokens =
    current.maxOutputTokens !== undefined ? String(current.maxOutputTokens) : 'unlimited'

  return (
    <>
      <div
        ref={maskRef}
        className={clsx(styles.mask, open && !dragging && styles.maskOpen)}
        onMouseDown={(event) => event.target === event.currentTarget && closeSessionSettings()}
      />
      <div
        ref={panelRef}
        className={clsx(styles.panel, open && styles.panelOpen, dragging && styles.noTransition)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onPointerDown={onDrawerPointerDown}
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
          {session ? (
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
          ) : (
            <div className={styles.description}>{t('sessionSettingsDraftHint')}</div>
          )}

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
                disabled={!current.systemPrompt && !promptValue.trim()}
                onClick={() => {
                  applySettings({ systemPrompt: undefined })
                  setPromptValue('')
                }}
              >
                {t('sessionPromptFollowGlobal')}
              </Button>
              <Button
                size="s"
                disabled={(promptValue.trim() || '') === (current.systemPrompt ?? '')}
                onClick={() => applySettings({ systemPrompt: promptValue })}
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
                value={paramValue(current.thinking)}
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
                value={paramValue(current.search)}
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
                  applySettings({
                    maxOutputTokens: value === 'unlimited' ? undefined : Number(value),
                  })
                }
              />
            </div>
          </section>

          {session ? (
            <section>
              <h3 className={styles.sectionTitle}>{t('sessionSettingsUsage')}</h3>
              {usage.replies === 0 ? (
                <div className={styles.description}>{t('usageStatsEmpty')}</div>
              ) : (
                <>
                  <div className={styles.usageTotals}>
                    <span>
                      {t('usageStatsSessions', {
                        count: '1',
                        messages: formatNumber(usage.replies),
                      })}
                    </span>
                  </div>
                  <div className={styles.usageTotals}>
                    <span>{t('usageStatsInput', { count: formatNumber(usage.inputTokens) })}</span>
                    <span>
                      {t('usageStatsOutput', { count: formatNumber(usage.outputTokens) })}
                    </span>
                    <span>
                      {t('usageStatsCacheRead', { count: formatNumber(usage.cacheRead) })}
                    </span>
                    <span>
                      {t('usageStatsCacheWrite', { count: formatNumber(usage.cacheWrite) })}
                    </span>
                  </div>
                </>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </>
  )
}
