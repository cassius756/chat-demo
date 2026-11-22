import { describe, expect, it } from 'vitest'
import {
  clampDrawerOut,
  closeDragOut,
  drawerDragShift,
  drawerTranslate,
  resolveDrawerDrop,
  shouldBlockNativePan,
} from './drawerGesture.js'

describe('resolveDrawerDrop', () => {
  const width = 300

  it('位移过阈值执行，不足回弹', () => {
    expect(resolveDrawerDrop(120, width, 0)).toBe(true) // 0.4 > 0.38
    expect(resolveDrawerDrop(100, width, 0)).toBe(false) // 0.33 < 0.38
  })

  it('快速甩动即使位移不足也执行', () => {
    expect(resolveDrawerDrop(30, width, 0.8)).toBe(true)
    expect(resolveDrawerDrop(30, width, -0.8)).toBe(false) // 逆向速度不算
  })

  it('零宽/极小宽度不会误判', () => {
    expect(resolveDrawerDrop(10, 0, 0)).toBe(true) // 宽度为 0 时任何位移都超阈值
    expect(resolveDrawerDrop(0, width, 0)).toBe(false)
  })
})

describe('抽屉拖拽几何', () => {
  const width = 300

  it('拉出距离夹在 0..width', () => {
    expect(clampDrawerOut(-10, width)).toBe(0)
    expect(clampDrawerOut(120, width)).toBe(120)
    expect(clampDrawerOut(999, width)).toBe(width)
    expect(clampDrawerOut(10, 0)).toBe(0)
  })

  it('打开拖拽的 out 从 0 递增', () => {
    expect(clampDrawerOut(0, width)).toBe(0)
    expect(clampDrawerOut(150, width)).toBe(150)
    expect(clampDrawerOut(300, width)).toBe(300)
  })

  it('关闭拖拽的 out 从 width 递减，而不是从 0 开始', () => {
    // 关闭拖拽传入的是「朝关闭方向滑过的距离」
    expect(closeDragOut(0, width)).toBe(width)
    expect(closeDragOut(150, width)).toBe(150)
    expect(closeDragOut(300, width)).toBe(0)
    // 反向拖动、超量拖动都不能越过边界
    expect(closeDragOut(-40, width)).toBe(width)
    expect(closeDragOut(400, width)).toBe(0)
  })

  it('面板位移在 openSign 两侧对称', () => {
    expect(drawerTranslate(0, width, 1)).toBe(-width)
    expect(drawerTranslate(width, width, 1)).toBe(0)
    expect(drawerTranslate(0, width, -1)).toBe(width)
    expect(drawerTranslate(width, width, -1)).toBeCloseTo(0, 5)
    expect(drawerTranslate(150, width, 1)).toBe(-150)
  })

  it('主内容附加位移：打开从 0 递增，关闭从 0 递减', () => {
    expect(drawerDragShift(0, width, false)).toBe(0)
    expect(drawerDragShift(width, width, false)).toBe(width)
    expect(drawerDragShift(width, width, true)).toBe(0)
    expect(drawerDragShift(150, width, true)).toBe(-150)
    expect(drawerDragShift(0, width, true)).toBe(-width)
  })

  it('边缘横滑只在朝开方向 / 关闭时两方向接管', () => {
    expect(shouldBlockNativePan(12, 2, 1)).toBe(true)
    expect(shouldBlockNativePan(-12, 2, 1)).toBe(false)
    expect(shouldBlockNativePan(-12, 2, 0)).toBe(true)
    expect(shouldBlockNativePan(12, 2, 0)).toBe(true)
    expect(shouldBlockNativePan(4, 1, 1)).toBe(false)
    expect(shouldBlockNativePan(8, 9, 1)).toBe(false)
  })
})
