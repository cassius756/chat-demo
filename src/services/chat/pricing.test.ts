import { describe, expect, it } from 'vitest'
import { estimateSessionCost, estimateUsageCost, formatCost, isPeakTime } from './pricing.js'
import type { MessageUsage } from '../api/types.js'

const usage = (overrides: Partial<MessageUsage> = {}): MessageUsage => ({
  input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens: 0,
  ...overrides,
})

// 2026-11-23 周一，01:30 UTC = 北京时间 09:30
const mondayMorning = Date.parse('2026-11-23T01:30:00Z')
const mondayNoon = Date.parse('2026-11-23T04:30:00Z')
const mondayEvening = Date.parse('2026-11-23T10:00:00Z')
const sundayMorning = Date.parse('2026-11-22T02:00:00Z')
const nationalDayMorning = Date.parse('2026-10-01T02:00:00Z')

describe('isPeakTime', () => {
  it('北京时间工作日高峰时段', () => {
    expect(isPeakTime(mondayMorning)).toBe(true)
  })

  it('午休、18:00 后与周末为空闲', () => {
    expect(isPeakTime(mondayNoon)).toBe(false)
    expect(isPeakTime(mondayEvening)).toBe(false)
    expect(isPeakTime(sundayMorning)).toBe(false)
  })

  it('2026 法定节假日按空闲计', () => {
    expect(isPeakTime(nationalDayMorning)).toBe(false)
  })
})

describe('estimateUsageCost', () => {
  it('Flash 空闲价：输入 1M + 缓存命中 1M + 输出 1M', () => {
    const cost = estimateUsageCost(
      usage({ input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, output_tokens: 1_000_000 }),
      'deepseek-flash',
      mondayNoon
    )
    expect(cost).toBeCloseTo(1 + 0.02 + 4, 8)
  })

  it('Flash 高峰价：缓存写入按未命中输入计费', () => {
    const cost = estimateUsageCost(
      usage({ cache_creation_input_tokens: 1_000_000, output_tokens: 1_000_000 }),
      'deepseek-flash',
      mondayMorning
    )
    expect(cost).toBeCloseTo(2 + 8, 8)
  })

  it('v4-pro 使用自己的价格', () => {
    const cost = estimateUsageCost(
      usage({ input_tokens: 1_000_000, output_tokens: 1_000_000 }),
      'deepseek-v4-pro',
      mondayNoon
    )
    expect(cost).toBeCloseTo(4.5 + 13.5, 8)
  })

  it('未知模型返回 undefined', () => {
    expect(estimateUsageCost(usage(), 'unknown', mondayNoon)).toBeUndefined()
  })
})

describe('estimateSessionCost', () => {
  it('只聚合有 usage 的 assistant 消息，并统计无法定价的条数', () => {
    const result = estimateSessionCost([
      { role: 'user', createdAt: mondayNoon },
      {
        role: 'assistant',
        createdAt: mondayNoon,
        model: 'deepseek-flash',
        usage: usage({ input_tokens: 1_000_000 }),
      },
      { role: 'assistant', createdAt: mondayNoon, model: 'unknown', usage: usage() },
      { role: 'assistant', createdAt: mondayNoon, model: 'deepseek-flash' },
    ])
    expect(result.pricedReplies).toBe(1)
    expect(result.unpricedReplies).toBe(1)
    expect(result.total).toBeCloseTo(1, 8)
  })
})

describe('formatCost', () => {
  it('小额保留 4 位，常规保留 2 位', () => {
    expect(formatCost(0)).toBe('¥0')
    expect(formatCost(0.0012)).toBe('¥0.0012')
    expect(formatCost(0.1234)).toBe('¥0.123')
    expect(formatCost(1.234)).toBe('¥1.23')
  })
})
