/** 抽屉拖拽判定：位移超过抽屉宽度的该比例，或横向甩动达到该速度（px/ms）时执行拖拽意图 */
export const DRAWER_DROP_RATIO = 0.38
export const DRAWER_FLING_VELOCITY = 0.45

/**
 * 松手后是否执行拖拽方向的动作（开拖→打开，关拖→关闭）。
 * progress：沿拖拽方向的位移（恒为正）；velocity：沿拖拽方向的速度（px/ms，正值为顺向甩动）。
 */
export const resolveDrawerDrop = (progress: number, width: number, velocity: number): boolean => {
  const ratio = progress / Math.max(width, 1)
  return ratio >= DRAWER_DROP_RATIO || velocity >= DRAWER_FLING_VELOCITY
}
