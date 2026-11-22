import clsx from 'clsx'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setDraftSettings, useDraftSettings } from '../../services/chat/draftSettings.js'
import { estimateSessionCost, formatCost } from '../../services/chat/pricing.js'
import { DEFAULT_SYSTEM_PROMPT } from '../../services/chat/prompt.js'
import { updateSessionSettings } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { IconCloseOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal, registerOverlay } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { useMobileSider } from '../sider/mobileSiderState.js'
import { useEdgeDrawer } from '../sider/useEdgeDrawer.js'
import {
  clearPendingPrompt,
  closeSessionSettings,
  openSessionSettings,
  readPendingPrompt,
  useSessionSettings,
  writePendingPrompt,
} from './sessionSettingsState.js'
import styles from './SessionSettingsPanel.module.css'

const MAX_TOKEN_OPTIONS = [4096, 8192, 16384, 32768]

/** 本会话用量：遍历全部消息（含分支）的 usage 聚合；面板关闭时不扫描。 */
const useSessionUsage = (session: Session | undefined, enabled: boolean) =>
  useMemo(() => {
    const totals = { inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheWrite: 0 }
    if (!enabled) {
      return { ...totals, replies: 0 }
    }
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
  }, [session?.messages, enabled])

/**
 * 会话设置右侧边栏：只负责会话属性，不再重复输入框已有的深度思考/搜索开关。
 * 有活跃会话时编辑会话属性；主页（无会话）时编辑新对话草稿，发送第一条消息创建会话时应用。
 */
export const SessionSettingsPanel = ({ session }: { session?: Session }) => {
  const t = useTranslate()
  const open = useSessionSettings((state) => state.open)
  const draft = useDraftSettings((state) => state.draft)
  const titleId = useId()
  const current = session ?? draft
  const promptKey = session?.id ?? 'draft'
  const [promptValue, setPromptValue] = useState(
    () => readPendingPrompt(promptKey) ?? current.systemPrompt ?? ''
  )
  const [discardOpen, setDiscardOpen] = useState(false)
  const usage = useSessionUsage(session, open)
  const cost = useMemo(
    () => (open ? estimateSessionCost(session?.messages ?? []) : null),
    [open, session?.messages]
  )
  const savedPrompt = (current.systemPrompt ?? '').trim()
  const dirty = (promptValue.trim() || '') !== savedPrompt
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const formatNumber = (value: number) => value.toLocaleString()
  const formatTime = (ms: number) => new Date(ms).toLocaleString()

  const applySettings = (patch: { systemPrompt?: string; maxOutputTokens?: number }) =>
    session ? updateSessionSettings(session.id, patch) : setDraftSettings(patch)

  const updatePrompt = (value: string) => {
    setPromptValue(value)
    if ((value.trim() || '') !== savedPrompt) {
      writePendingPrompt(promptKey, value)
    } else {
      clearPendingPrompt(promptKey)
    }
  }

  const confirmPrompt = () => {
    const value = promptValue.trim()
    applySettings({ systemPrompt: value || undefined })
    clearPendingPrompt(promptKey)
    setPromptValue(value)
  }

  const restorePrompt = () => {
    applySettings({ systemPrompt: undefined })
    clearPendingPrompt(promptKey)
    setPromptValue('')
  }

  // 面板内关闭优先走这里：提示词有未保存修改时先确认，避免静默丢弃。
  const requestClose = useCallback(() => {
    if (dirtyRef.current) {
      setDiscardOpen(true)
      return
    }
    closeSessionSettings()
  }, [])

  // Esc 关闭：仅打开时入遮盖层栈，只响应最上层（面板内 Select 展开时其捕获 Esc 优先）
  useEffect(() => (open ? registerOverlay(requestClose) : undefined), [open, requestClose])

  // 手势：横拖面板关闭、右缘左滑拉出（与左侧抽屉镜像）；抽屉打开时不抢右缘手势
  const drawerOpen = useMobileSider((state) => state.open)
  const panelRef = useRef<HTMLDivElement>(null)
  const maskRef = useRef<HTMLDivElement>(null)
  const { onDrawerPointerDown, dragging } = useEdgeDrawer({
    side: 'right',
    open,
    onOpen: openSessionSettings,
    onClose: requestClose,
    drawerRef: panelRef,
    maskRef,
    shadowVar: '--panel-shadow',
    enabled: !drawerOpen,
  })

  // 关闭态从键盘/读屏树中移除，避免 Tab 进入屏幕外的面板
  useEffect(() => {
    const panel = panelRef.current
    if (panel) {
      ;(panel as HTMLDivElement & { inert: boolean }).inert = !open
    }
  }, [open])

  const maxTokens =
    current.maxOutputTokens && current.maxOutputTokens > 0
      ? String(current.maxOutputTokens)
      : 'unlimited'
  const maxTokenOptions = [
    { value: 'unlimited', label: t('sessionSettingsMaxTokensUnlimited') },
    ...MAX_TOKEN_OPTIONS.map((value) => ({
      value: String(value),
      label: formatNumber(value),
    })),
  ]
  if (
    current.maxOutputTokens &&
    current.maxOutputTokens > 0 &&
    !MAX_TOKEN_OPTIONS.includes(current.maxOutputTokens)
  ) {
    maxTokenOptions.push({
      value: String(current.maxOutputTokens),
      label: formatNumber(current.maxOutputTokens),
    })
  }

  const discardPrompt = () => {
    clearPendingPrompt(promptKey)
    setPromptValue(current.systemPrompt ?? '')
    setDiscardOpen(false)
    closeSessionSettings()
  }

  return (
    <>
      <div
        ref={maskRef}
        className={clsx(styles.mask, open && !dragging && styles.maskOpen)}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            requestClose()
          }
        }}
        onPointerDownCapture={onDrawerPointerDown}
      />
      <div
        ref={panelRef}
        className={clsx(styles.panel, open && styles.panelOpen, dragging && styles.noTransition)}
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-labelledby={titleId}
        onPointerDownCapture={onDrawerPointerDown}
      >
        <div className={styles.header}>
          <div id={titleId} className={styles.title}>
            {session ? t('sessionSettingsTitle') : t('sessionSettingsDraftTitle')}
          </div>
          <IconButton
            size="xl"
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={requestClose}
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
            <div className={styles.description}>
              {session ? t('sessionPromptDescription') : t('sessionPromptDraftDescription')}
            </div>
            <textarea
              className={styles.promptInput}
              placeholder={DEFAULT_SYSTEM_PROMPT}
              aria-label={t('sessionSettingsPrompt')}
              spellCheck={false}
              value={promptValue}
              onChange={(event) => updatePrompt(event.target.value)}
            />
            <div className={styles.rowActions}>
              {dirty ? <span className={styles.dirtyHint}>{t('sessionPromptUnsaved')}</span> : null}
              <Button
                variant="outlined"
                size="s"
                disabled={!current.systemPrompt && !promptValue.trim()}
                onClick={restorePrompt}
              >
                {t('sessionPromptFollowGlobal')}
              </Button>
              <Button size="s" disabled={!dirty} onClick={confirmPrompt}>
                {t('confirm')}
              </Button>
            </div>
          </section>

          <section>
            <h3 className={styles.sectionTitle}>{t('sessionSettingsParams')}</h3>
            <div className={styles.paramRow}>
              <span>{t('sessionSettingsMaxTokens')}</span>
              <Select
                ariaLabel={t('sessionSettingsMaxTokens')}
                value={maxTokens}
                options={maxTokenOptions}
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
                <div className={styles.description}>
                  {session.messages.length > 0
                    ? t('sessionUsageNoDetails')
                    : t('usageStatsEmpty')}
                </div>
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
                  <div className={styles.usageTotals}>
                    <span>
                      {t('sessionUsageCost', {
                        cost:
                          cost && cost.pricedReplies > 0 ? formatCost(cost.total) : '—',
                      })}
                    </span>
                  </div>
                  <div className={styles.description}>{t('sessionUsageCostHint')}</div>
                  {cost && cost.unpricedReplies > 0 ? (
                    <div className={styles.description}>{t('sessionUsageCostPartial')}</div>
                  ) : null}
                </>
              )}
            </section>
          ) : null}
        </div>
      </div>
      {discardOpen ? (
        <Modal
          title={t('sessionPromptDiscardTitle')}
          onClose={() => setDiscardOpen(false)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setDiscardOpen(false)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" onClick={discardPrompt}>
                {t('sessionPromptDiscard')}
              </Button>
            </>
          }
        >
          {t('sessionPromptDiscardDescription')}
        </Modal>
      ) : null}
    </>
  )
}
