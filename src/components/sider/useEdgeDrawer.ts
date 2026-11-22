import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { resolveDrawerDrop } from './drawerGesture.js'

/**
 * 常驻挂载的边缘面板手势（左/右对称）：面板打开时横拖关闭、屏幕边缘反向滑拉出。
 * 拖拽中位移/阴影/遮罩以内联样式跟手（transition 归零），松手按位移比例与速度
 * （resolveDrawerDrop）决定去留并回落到类规则过渡。横向意图判定后才接管，纵向滚动不受影响。
 *
 * 方向约定：openSign 为「向开方向」的符号——左面板右滑为开（+1），右面板左滑为开（-1）。
 * out（0..width）统一表示面板已拉出的距离；transform = translateX((out - width) * openSign)。
 */

/** 弹层/菜单打开时不抢手势（面板自身 role="dialog" 不经此路径） */
const GHOST_GUARD = '[role="dialog"], [role="menu"], [role="listbox"], [class*="overlay-"]'

/** 边缘热区宽度（px） */
const EDGE_ZONE = 24

/** 关闭过渡期内忽略边缘拉出，避免过渡中途跳变 */
const SETTLE_MS = 300

type DragSession = {
  width: number
  startX: number
  startY: number
  lastX: number
  lastT: number
  axis: 'x' | 'y' | null
}

const createDragSession = (width: number, clientX: number, clientY: number): DragSession => ({
  width,
  startX: clientX,
  startY: clientY,
  lastX: clientX,
  lastT: performance.now(),
  axis: null,
})

const trackVelocity = (session: DragSession, clientX: number) => {
  const now = performance.now()
  const velocity = (clientX - session.lastX) / Math.max(now - session.lastT, 1)
  session.lastX = clientX
  session.lastT = now
  return velocity
}

/** 轴意图判定：横向才接管（纵向滚动放行）；needOpenDir 要求首移朝开方向 */
const claimAxis = (
  openSign: number,
  session: DragSession,
  dx: number,
  dy: number,
  needOpenDir: boolean
): boolean => {
  if (session.axis) {
    return true
  }
  if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
    return false
  }
  session.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
  if (session.axis !== 'x') {
    return false
  }
  return !(needOpenDir && dx * openSign <= 0)
}

/** 面板拖拽的 DOM 副作用：跟手位移/阴影/遮罩 + 主内容同步推挤 + 松手清内联 */
const makeDragStyles = (
  openSign: number,
  startingOpen: boolean,
  dragVar: '--drawer-drag' | '--panel-drag',
  shadowVar: string,
  drawerRef: RefObject<HTMLDivElement | null>,
  maskRef: RefObject<HTMLDivElement | null>
) => ({
  /** 把「已拉出距离」写进面板位移、阴影、遮罩与主内容位移 */
  trackOut: (out: number, width: number) => {
    const drawer = drawerRef.current
    if (!drawer) {
      return
    }
    const progress = out / width
    drawer.style.transform = `translateX(${(out - width) * openSign}px)`
    drawer.style.setProperty(shadowVar, String(progress))
    if (maskRef.current) {
      maskRef.current.style.opacity = String(progress)
    }
    // 已打开时主内容类已给了一份 width 推挤，拖拽增量需扣掉，避免位移翻倍
    const dragShift = (out - (startingOpen ? width : 0)) * openSign
    document.documentElement.style.setProperty(dragVar, `${dragShift}px`)
    document.documentElement.style.setProperty('--main-transition', '0ms')
  },
  /** 拖拽落点：清内联样式后由 CSS transition 归位 */
  release: () => {
    if (drawerRef.current) {
      drawerRef.current.style.transform = ''
      drawerRef.current.style.removeProperty(shadowVar)
    }
    if (maskRef.current) {
      maskRef.current.style.opacity = ''
    }
    document.documentElement.style.removeProperty(dragVar)
    document.documentElement.style.removeProperty('--main-transition')
  },
})

export const useEdgeDrawer = ({
  side,
  open,
  onOpen,
  onClose,
  drawerRef,
  maskRef,
  shadowVar,
  enabled = true,
}: {
  side: 'left' | 'right'
  open: boolean
  onOpen: () => void
  onClose: () => void
  drawerRef: RefObject<HTMLDivElement | null>
  maskRef: RefObject<HTMLDivElement | null>
  /** 拖拽中驱动阴影伪元素的内联 CSS 变量名 */
  shadowVar: string
  /** false 时禁用边缘拉出（用于面板互斥：对侧面板开着时不抢手势） */
  enabled?: boolean
}) => {
  const openSign = side === 'left' ? 1 : -1
  const [dragging, setDragging] = useState(false)
  const settleUntilRef = useRef(0)
  useEffect(() => {
    if (!open) {
      settleUntilRef.current = performance.now() + SETTLE_MS
    }
  }, [open])

  /** 面板打开时：横向拖动面板本体可关闭（挂在面板 onPointerDown） */
  const onDrawerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!open || event.button !== 0) {
      return
    }
    const drawer = drawerRef.current
    if (!drawer) {
      return
    }
    const { trackOut, release } = makeDragStyles(
      openSign,
      true,
      side === 'left' ? '--drawer-drag' : '--panel-drag',
      shadowVar,
      drawerRef,
      maskRef
    )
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
      if (!claimAxis(openSign, session, dx, dy, false)) {
        if (session.axis) {
          cleanup()
        }
        return
      }
      if (!claimed) {
        claimed = true
        setDragging(true)
        drawer.setPointerCapture(move.pointerId)
      }
      velocity = trackVelocity(session, move.clientX)
      // 关闭方向位移（朝关方向的距离，非负）
      const out = Math.min(session.width, Math.max(0, (session.startX - move.clientX) * openSign))
      trackOut(out, session.width)
    }
    const onUp = () => {
      cleanup()
      if (!claimed) {
        return
      }
      const dxClosed = (session.startX - session.lastX) * openSign
      setDragging(false)
      release()
      if (resolveDrawerDrop(dxClosed, session.width, -velocity * openSign)) {
        onClose()
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // 面板关闭时：从屏幕边缘反向滑可拉出（另一侧面板打开或关闭过渡期不抢手势）
  useEffect(() => {
    if (open || !enabled) {
      return
    }
    const onDown = (down: PointerEvent) => {
      const atEdge =
        side === 'left' ? down.clientX <= EDGE_ZONE : down.clientX >= window.innerWidth - EDGE_ZONE
      if (!atEdge || performance.now() < settleUntilRef.current) {
        return
      }
      const target = down.target as HTMLElement | null
      if (!target || target.closest(GHOST_GUARD)) {
        return
      }
      const drawer = drawerRef.current
      if (!drawer) {
        return
      }
      const { trackOut, release } = makeDragStyles(
        openSign,
        false,
        side === 'left' ? '--drawer-drag' : '--panel-drag',
        shadowVar,
        drawerRef,
        maskRef
      )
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
        if (!claimAxis(openSign, session, dx, dy, true)) {
          if (session.axis) {
            cleanup()
          }
          return
        }
        if (!claimed) {
          claimed = true
          setDragging(true)
        }
        velocity = trackVelocity(session, move.clientX)
        // 拉出方向位移
        const out = Math.min(session.width, Math.max(0, (move.clientX - session.startX) * openSign))
        trackOut(out, session.width)
      }
      const onUp = () => {
        cleanup()
        if (!claimed) {
          return
        }
        const dxOpen = (session.lastX - session.startX) * openSign
        setDragging(false)
        release()
        if (resolveDrawerDrop(dxOpen, session.width, velocity * openSign)) {
          onOpen()
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointerdown', onDown, { passive: true })
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open, enabled, side, openSign, onOpen, drawerRef, maskRef, shadowVar])

  return { onDrawerPointerDown, dragging }
}
