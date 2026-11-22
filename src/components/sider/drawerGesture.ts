/** 抽屉拖拽判定：位移超过抽屉宽度的该比例，或横向甩动达到该速度（px/ms）时执行拖拽意图 */
export const DRAWER_DROP_RATIO = 0.38
export const DRAWER_FLING_VELOCITY = 0.45

/** 浏览器把触摸判成原生滚动前的横向位移（px）：命中后必须 preventDefault，否则 pointer 流会被 cancel */
export const NATIVE_PAN_SLOP = 6

/** 把位移夹到抽屉宽度内（width 为 0 时结果也为 0） */
export const clampDrawerOut = (value: number, width: number): number => {
  const max = Math.max(width, 0)
  return Math.min(max, Math.max(0, value))
}

/** out 是「面板已拉出的距离」：关闭拖拽从 width 递减到 0，而不是从 0 递增 */
export const closeDragOut = (closedDistance: number, width: number): number =>
  clampDrawerOut(width - Math.max(0, closedDistance), width)

/** 面板位移：out=0 时完全收起，out=width 时完全拉出 */
export const drawerTranslate = (out: number, width: number, openSign: number): number =>
  (out - width) * openSign

/**
 * 主内容跟随拖拽的附加位移。主内容打开态已由类规则推挤了一份 width，
 * 这里只补差值：关闭拖拽从 0 递减到 -width，打开拖拽从 0 递增到 width。
 */
export const drawerDragShift = (out: number, width: number, startingOpen: boolean): number =>
  out - (startingOpen ? width : 0)

/**
 * 是否需要阻止浏览器把这次触摸判成原生横滚。
 * direction 为开方向符号（打开拖拽只接管朝开方向；关闭拖拽传 0，两个方向都接管）。
 */
export const shouldBlockNativePan = (dx: number, dy: number, direction: number): boolean => {
  if (Math.abs(dx) < NATIVE_PAN_SLOP || Math.abs(dx) <= Math.abs(dy)) {
    return false
  }
  return direction === 0 || dx * direction > 0
}

/**
 * 松手后是否执行拖拽方向的动作（开拖→打开，关拖→关闭）。
 * progress：沿拖拽方向的位移（恒为正）；velocity：沿拖拽方向的速度（px/ms，正值为顺向甩动）。
 */
export const resolveDrawerDrop = (progress: number, width: number, velocity: number): boolean => {
  const ratio = progress / Math.max(width, 1)
  return ratio >= DRAWER_DROP_RATIO || velocity >= DRAWER_FLING_VELOCITY
}
