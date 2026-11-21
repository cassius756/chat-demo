import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useSettings } from '../../services/settings.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { setHeaderHidden } from './scrollRevealState.js'
import { UserMessage, type GroupPos } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }
/** 连续消息分组：同角色且间隔不超过该值视为一组 */
const GROUP_GAP_MS = 5 * 60 * 1000

const dayStart = (value: number) => new Date(value).setHours(0, 0, 0, 0)

const sameGroup = (a: Message, b: Message) =>
  a.role === b.role &&
  Math.abs(b.createdAt - a.createdAt) <= GROUP_GAP_MS &&
  dayStart(b.createdAt) === dayStart(a.createdAt)

const groupPosition = (messages: Message[], index: number): GroupPos => {
  const prev = index > 0 ? messages[index - 1] : undefined
  const next = index < messages.length - 1 ? messages[index + 1] : undefined
  const current = messages[index]
  if (!current || (prev && !sameGroup(prev, current))) {
    return next && sameGroup(current, next) ? 'first' : 'single'
  }
  return next && sameGroup(current, next) ? 'mid' : 'last'
}

/** 分隔条与浮动日期的标签：今天/昨天/本地化月日（跨年补年份，Telegram 同款） */
const dateLabel = (value: number, locale: string, today: () => string, yesterday: () => string) => {
  const day = dayStart(value)
  const now = Date.now()
  if (day === dayStart(now)) {
    return today()
  }
  if (day === dayStart(now - 86_400_000)) {
    return yesterday()
  }
  const date = new Date(value)
  const otherYear = date.getFullYear() !== new Date(now).getFullYear()
  return locale === 'en-US'
    ? new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        ...(otherYear ? { year: 'numeric' } : {}),
      }).format(date)
    : `${otherYear ? `${date.getFullYear()}年` : ''}${date.getMonth() + 1}月${date.getDate()}日`
}

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  // FAB 与浮动日期的 UI 状态（跟随状态本体在 stickyRef）
  const [pinned, setPinned] = useState(true)
  const [datePill, setDatePill] = useState<string | null>(null)
  const pillRafRef = useRef(0)
  const pillHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const messages = getVisibleMessages(session)
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])

  /** Telegram 式浮动日期：滚动中找出视口顶部的消息日期，停止后淡出 */
  const updateDatePill = useCallback(() => {
    if (pillRafRef.current) {
      return
    }
    pillRafRef.current = requestAnimationFrame(() => {
      pillRafRef.current = 0
      if (stickyRef.current) {
        setDatePill(null)
        return
      }
      const scroll = scrollRef.current
      const column = contentRef.current
      if (!scroll || !column) {
        return
      }
      const base = scroll.getBoundingClientRect().top
      for (const child of Array.from(column.children)) {
        if (!(child instanceof HTMLElement) || !child.dataset.time) {
          continue
        }
        if (child.getBoundingClientRect().bottom > base + 28) {
          setDatePill(
            dateLabel(
              Number(child.dataset.time),
              locale,
              () => t('dateToday'),
              () => t('dateYesterday')
            )
          )
          if (pillHideTimerRef.current) {
            clearTimeout(pillHideTimerRef.current)
          }
          pillHideTimerRef.current = setTimeout(() => setDatePill(null), 900)
          return
        }
      }
    })
  }, [locale, t])

  useEffect(
    () => () => {
      if (pillRafRef.current) {
        cancelAnimationFrame(pillRafRef.current)
      }
      if (pillHideTimerRef.current) {
        clearTimeout(pillHideTimerRef.current)
      }
    },
    []
  )

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(scrollToBottom)
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    setPinned(true)
    setHeaderHidden(false)
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      setPinned(false)
      // 版本切换的锚定滚动可能引发一次 scrollTop 增大，避免被误判为浏览历史而收起顶栏
      setHeaderHidden(false)
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  /** Telegram 式回底按钮：平滑滚回底部并恢复跟随 */
  const jumpToBottom = useCallback(() => {
    const el = scrollRef.current
    stickyRef.current = true
    setPinned(true)
    setDatePill(null)
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      scrollTopRef.current = el.scrollHeight
    }
  }, [])

  // 跨移动端断点时切换滚动层，并保持输入框及当前阅读位置。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      // 向历史方向滚动 = scrollTop 减小（手指下滑、内容下移露出更早的消息）。
      // 程序性滚动（跟随底部/回底按钮）触发前已把 scrollTopRef 推进到终点，不会误判。
      const scrollingToHistory = el.scrollTop < scrollTopRef.current
      // 仅在离开底部看历史时停止跟随；布局或内容增高（sticky 滚动）保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (scrollingToHistory) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
      setPinned((value) => (value === stickyRef.current ? value : stickyRef.current))
      // Telegram 式顶栏：滚向历史时收起，滚回底部方向或近底时露出
      setHeaderHidden(scrollingToHistory && !nearBottom)
      updateDatePill()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile, scrollToBottom, updateDatePill])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  let previousDay = Number.NaN
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
        <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
          <div className={styles.pillTrack}>
            {datePill ? <div className={styles.datePill}>{datePill}</div> : null}
          </div>
          <div ref={contentRef} className={styles.column}>
            {messages.map((message, index) => {
              const day = dayStart(message.createdAt)
              const divider =
                messages.length > 0 && (index === 0 || day !== previousDay)
                  ? dateLabel(
                      message.createdAt,
                      locale,
                      () => t('dateToday'),
                      () => t('dateYesterday')
                    )
                  : null
              previousDay = day
              return (
                <div
                  key={message.id}
                  data-time={message.createdAt}
                  style={
                    index < 8
                      ? ({ '--stagger': `${index * 35}ms` } as React.CSSProperties)
                      : undefined
                  }
                >
                  {divider ? <div className={styles.dateDivider}>{divider}</div> : null}
                  {message.role === 'user' ? (
                    <UserMessage
                      sessionId={session.id}
                      message={message}
                      retryUploadId={uploadRetryId}
                      isFirst={index === 0}
                      isLast={index === lastIndex || index === lastIndex - 1}
                      busy={streaming}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                      groupPos={groupPosition(messages, index)}
                      time={message.createdAt}
                    />
                  ) : (
                    <AssistantMessage
                      sessionId={session.id}
                      message={message}
                      isLast={index === lastIndex}
                      streaming={streaming && index === lastIndex}
                      busy={streaming}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  )}
                </div>
              )
            })}
          </div>
          <div className={styles.fabTrack}>
            {messages.length > 0 && !pinned ? (
              <button
                type="button"
                className={styles.fab}
                aria-label={t('scrollToBottom')}
                onClick={jumpToBottom}
              >
                <IconChevronDownOutline14 />
              </button>
            ) : null}
          </div>
        </div>
        {footer}
      </div>
    </ScrollToBottomContext.Provider>
  )
}
