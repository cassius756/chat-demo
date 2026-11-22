import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import {
  clampDrawerOut,
  closeDragOut,
  drawerDragShift,
  drawerTranslate,
  resolveDrawerDrop,
  shouldBlockNativePan,
} from './drawerGesture.js'

/**
 * 常驻挂载的边缘面板手势（左/右对称）：面板打开时横拖关闭、屏幕边缘反向滑拉出。
 * 拖拽中位移/阴影/遮罩以内联样式跟手（transition 归零），松手按位移比例与速度
 * （resolveDrawerDrop）决定去留并回落到类规则过渡。横向意图判定后才接管，纵向滚动不受影响。
 *
 * 方向约定：openSign 为「向开方向」的符号——左面板右滑为开（+1），右面板左滑为开（-1）。
 * out（0..width）统一表示面板已拉出的距离；transform = translateX((out - width) * openSign)。
 * 打开拖拽的 out 从 0 递增，关闭拖拽的 out 从 width 递减；两者都直接来自同一条几何公式。
 */

/** 弹层/菜单打开时不抢手势（面板自身 role="dialog" 不经此路径） */
const GHOST_GUARD = '[role="dialog"], [role="menu"], [role="listbox"], [data-modal-overlay]'

/** 边缘热区宽度（px） */
const EDGE_ZONE = 24

/** 关闭过渡期内忽略边缘拉出，避免过渡中途跳变 */
const SETTLE_MS = 300

/** 拖拽结束后吞掉同一次触摸派生的 click，避免松手误触面板里的按钮/遮罩 */
const CLICK_GUARD_MS = 400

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

/**
 * 阻止浏览器把边缘横滑判成原生滚动：WebView 一旦接管横滚就会发出 pointercancel，
 * 后续 pointermove/up 全部丢失（消息列表等可滚动区域尤其明显）。
 * 命中横向意图后 preventDefault，并锁存到本次触摸结束。
 */
const blockNativePan = (startX: number, startY: number, direction: number) => {
  let latched = false
  const onTouchMove = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      return
    }
    const touch = event.touches[0]
    const dx = touch.clientX - startX
    const dy = touch.clientY - startY
    if (!latched && !shouldBlockNativePan(dx, dy, direction)) {
      return
    }
    latched = true
    if (event.cancelable) {
      event.preventDefault()
    }
  }
  window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
  return () => window.removeEventListener('touchmove', onTouchMove, true)
}

/** 拖拽松手后的一次性 click 拦截：避免滑动结束被当成点击（如会话项的更多按钮） */
const suppressNextClick = () => {
  let active = true
  const finish = () => {
    if (active) {
      active = false
      window.removeEventListener('click', stop, true)
    }
  }
  const stop = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    finish()
  }
  window.addEventListener('click', stop, true)
  window.setTimeout(finish, CLICK_GUARD_MS)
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
    const progress = width > 0 ? out / width : 0
    drawer.style.transform = `translateX(${drawerTranslate(out, width, openSign)}px)`
    drawer.style.setProperty(shadowVar, String(progress))
    if (maskRef.current) {
      maskRef.current.style.opacity = String(progress)
    }
    // 已打开时主内容类已给了一份 width 推挤，拖拽增量需扣掉，避免位移翻倍
    const dragShift = drawerDragShift(out, width, startingOpen) * openSign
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
  const dragVar = side === 'left' ? '--drawer-drag' : '--panel-drag'
  const [dragging, setDragging] = useState(false)
  const settleUntilRef = useRef(0)
  useEffect(() => {
    if (!open) {
      settleUntilRef.current = performance.now() + SETTLE_MS
    }
  }, [open])

  // 手势进行中组件被卸载（切页/返回）时清掉留在根元素上的内联位移
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty(dragVar)
    },
    [dragVar]
  )

  /** 面板打开时：横向拖动面板本体/遮罩可关闭（挂在 onPointerDownCapture） */
  const onDrawerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!open || event.button !== 0 || event.isPrimary === false) {
      return
    }
    const drawer = drawerRef.current
    if (!drawer) {
      return
    }
    const width = drawer.offsetWidth
    const { trackOut, release } = makeDragStyles(
      openSign,
      true,
      dragVar,
      shadowVar,
      drawerRef,
      maskRef
    )
    const session = createDragSession(width, event.clientX, event.clientY)
    const unblock =
      event.pointerType === 'touch' ? blockNativePan(event.clientX, event.clientY, 0) : () => {}
    let out = width
    let velocity = 0
    let claimed = false
    const cleanup = () => {
      unblock()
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
        try {
          drawer.setPointerCapture(move.pointerId)
        } catch {
          // 指针可能已被浏览器释放；window 监听仍能收到后续事件
        }
      }
      velocity = trackVelocity(session, move.clientX)
      // 关闭拖拽：out 从 width 递减到 0（不是从 0 递增）
      out = closeDragOut((session.startX - move.clientX) * openSign, width)
      trackOut(out, width)
    }
    const onUp = () => {
      cleanup()
      if (!claimed) {
        return
      }
      const closed = width - out
      setDragging(false)
      release()
      suppressNextClick()
      if (resolveDrawerDrop(closed, width, -velocity * openSign)) {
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
      if (down.button !== 0 || down.isPrimary === false) {
        return
      }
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
      const width = drawer.offsetWidth
      const { trackOut, release } = makeDragStyles(
        openSign,
        false,
        dragVar,
        shadowVar,
        drawerRef,
        maskRef
      )
      const session = createDragSession(width, down.clientX, down.clientY)
      const unblock =
        down.pointerType === 'touch'
          ? blockNativePan(down.clientX, down.clientY, openSign)
          : () => {}
      let out = 0
      let velocity = 0
      let claimed = false
      const cleanup = () => {
        unblock()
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
        out = clampDrawerOut((move.clientX - session.startX) * openSign, width)
        trackOut(out, width)
      }
      const onUp = () => {
        cleanup()
        if (!claimed) {
          return
        }
        setDragging(false)
        release()
        suppressNextClick()
        if (resolveDrawerDrop(out, width, velocity * openSign)) {
          onOpen()
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    // 捕获阶段：消息项/按钮即使对 pointerdown 做了 stopPropagation，也不影响边缘拉出
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true })
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [open, enabled, side, openSign, dragVar, onOpen, onClose, drawerRef, maskRef, shadowVar])

  return { onDrawerPointerDown, dragging }
}
