import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconPanelLeftOutline16, IconSettingsOutline16, NewChatIcon } from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, openMobileSider, useMobileSider } from './mobileSiderState.js'
import { resolveDrawerDrop } from './drawerGesture.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>{t('appName')}</div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.sessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  active={session.id === activeId}
                  onDelete={() => setDeleting(session)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
        <button
          type="button"
          className={styles.settings}
          onClick={() => {
            openSettings('general')
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 抽屉宽度缓存：跟手拖拽时把位移/速度写进内联样式，松手交给 transition 归位 */
type DrawerDragSession = {
  width: number
  startX: number
  startY: number
  lastX: number
  lastT: number
  axis: 'x' | 'y' | null
}

const createDragSession = (width: number, clientX: number, clientY: number): DrawerDragSession => ({
  width,
  startX: clientX,
  startY: clientY,
  lastX: clientX,
  lastT: performance.now(),
  axis: null,
})

const trackVelocity = (session: DrawerDragSession, clientX: number) => {
  const now = performance.now()
  const velocity = (clientX - session.lastX) / Math.max(now - session.lastT, 1)
  session.lastX = clientX
  session.lastT = now
  return velocity
}

/**
 * 移动端抽屉：常驻挂载、transform 过渡开合。支持拖拽关闭与左缘滑开，
 * 松手按位移比例与甩动速度决定去留；横向意图判定后才接管，纵向滚动不受影响。
 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  const drawerRef = useRef<HTMLDivElement>(null)
  const maskRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  // 关闭动画期间忽略左缘拖拽，避免过渡中途跳变
  const settleUntilRef = useRef(0)
  useEffect(() => {
    if (open) {
      return
    }
    settleUntilRef.current = performance.now() + 300
  }, [open])

  /** 拖拽过程中的公共落点：清内联样式后由 CSS transition 归位 */
  const releaseInlineStyles = () => {
    if (drawerRef.current) {
      drawerRef.current.style.transform = ''
      drawerRef.current.style.removeProperty('--drawer-shadow')
    }
    if (maskRef.current) {
      maskRef.current.style.opacity = ''
    }
  }

  // 抽屉打开时：横向拖动抽屉可关闭
  const onDrawerPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!open || event.button !== 0) {
      return
    }
    const drawer = drawerRef.current
    if (!drawer) {
      return
    }
    const session = createDragSession(drawer.offsetWidth, event.clientX, event.clientY)
    let velocity = 0
    let claimed = false
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - session.startX
      const dy = move.clientY - session.startY
      if (!session.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
          return
        }
        session.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
        if (session.axis !== 'x') {
          cleanup()
          return
        }
        claimed = true
        setDragging(true)
        drawer.setPointerCapture(move.pointerId)
      }
      if (!claimed) {
        return
      }
      velocity = trackVelocity(session, move.clientX)
      const clamped = Math.min(0, Math.max(-session.width, dx))
      const progress = Math.max(0, 1 + clamped / session.width)
      drawer.style.transform = `translateX(${clamped}px)`
      drawer.style.setProperty('--drawer-shadow', String(progress))
      if (maskRef.current) {
        maskRef.current.style.opacity = String(progress)
      }
    }
    const onUp = () => {
      cleanup()
      if (!claimed) {
        return
      }
      const dx = session.lastX - session.startX
      setDragging(false)
      releaseInlineStyles()
      // 关闭方向：位移与速度取反向绝对值
      if (resolveDrawerDrop(-dx, session.width, -velocity)) {
        closeMobileSider()
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // 抽屉关闭时：从屏幕左缘右滑可拉出（弹层/菜单打开时不抢手势）
  useEffect(() => {
    if (open) {
      return
    }
    const onDown = (down: PointerEvent) => {
      if (down.clientX > 24 || performance.now() < settleUntilRef.current) {
        return
      }
      const target = down.target as HTMLElement | null
      if (
        !target ||
        target.closest('[role="dialog"], [role="menu"], [role="listbox"], [class*="overlay-"]')
      ) {
        return
      }
      const drawer = drawerRef.current
      if (!drawer) {
        return
      }
      const session = createDragSession(drawer.offsetWidth, down.clientX, down.clientY)
      let velocity = 0
      let claimed = false
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      const onMove = (move: PointerEvent) => {
        const dx = move.clientX - session.startX
        const dy = move.clientY - session.startY
        if (!session.axis) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
            return
          }
          session.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
          if (session.axis !== 'x' || dx <= 0) {
            cleanup()
            return
          }
          claimed = true
          setDragging(true)
        }
        if (!claimed) {
          return
        }
        velocity = trackVelocity(session, move.clientX)
        const clamped = Math.min(session.width, Math.max(0, move.clientX - session.startX))
        const progress = clamped / session.width
        drawer.style.transform = `translateX(${clamped - session.width}px)`
        drawer.style.setProperty('--drawer-shadow', String(progress))
        if (maskRef.current) {
          maskRef.current.style.opacity = String(progress)
        }
      }
      const onUp = () => {
        cleanup()
        if (!claimed) {
          return
        }
        const dx = session.lastX - session.startX
        setDragging(false)
        releaseInlineStyles()
        if (resolveDrawerDrop(dx, session.width, velocity)) {
          openMobileSider()
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointerdown', onDown, { passive: true })
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])

  return (
    <>
      <div
        ref={maskRef}
        className={clsx(styles.drawerMask, open && !dragging && styles.drawerMaskOpen)}
        onClick={closeMobileSider}
      />
      <div
        ref={drawerRef}
        className={clsx(styles.drawer, open && styles.drawerOpen, dragging && styles.noTransition)}
        onPointerDown={onDrawerPointerDown}
      >
        <Sider mobile />
      </div>
    </>
  )
}
