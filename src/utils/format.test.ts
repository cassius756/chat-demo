import { describe, expect, it } from 'vitest'
import { formatDate, formatTime, monthKey } from './format.js'

// formatDate/monthKey 按本机时区取年月日；CI 建议 TZ=UTC 保持确定性
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0).getTime()

describe('formatDate', () => {
  it('按分隔符格式化为 YYYY{sep}MM{sep}DD', () => {
    expect(formatDate(local(2026, 11, 20), '-')).toBe('2026-11-20')
    expect(formatDate(local(2025, 1, 3), '/')).toBe('2025/01/03')
  })

  it('无效输入返回 null', () => {
    expect(formatDate(new Date('invalid').getTime())).toBeNull()
  })
})

describe('monthKey', () => {
  it('同月同 key、跨月不同 key', () => {
    expect(monthKey(local(2026, 11, 1))).toBe(monthKey(local(2026, 11, 30)))
    expect(monthKey(local(2026, 11, 1))).not.toBe(monthKey(local(2026, 12, 1)))
  })
})

describe('formatTime', () => {
  it('补零到 HH:mm', () => {
    expect(formatTime(new Date(2026, 10, 21, 9, 5).getTime())).toBe('09:05')
    expect(formatTime(new Date(2026, 10, 21, 23, 59).getTime())).toBe('23:59')
  })

  it('无效输入返回 null', () => {
    expect(formatTime('invalid')).toBeNull()
  })
})
