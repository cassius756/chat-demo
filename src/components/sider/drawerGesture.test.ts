import { describe, expect, it } from 'vitest'
import { resolveDrawerDrop } from './drawerGesture.js'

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
