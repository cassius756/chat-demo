import type { MessageUsage } from '../api/types.js'

/** 人民币 / 百万 tokens；缓存写入按缓存未命中输入计费。 */
type TokenRates = {
  cacheHit: number
  input: number
  output: number
}

type ModelRates = {
  offPeak: TokenRates
  peak: TokenRates
}

/** 价格表按 2026-11-22 的公开价配置；只用于本地估算，不替代官方账单。 */
const RATES: Record<string, ModelRates> = {
  'deepseek-flash': {
    offPeak: { cacheHit: 0.02, input: 1, output: 4 },
    peak: { cacheHit: 0.04, input: 2, output: 8 },
  },
  'deepseek-v4-pro': {
    offPeak: { cacheHit: 0.15, input: 4.5, output: 13.5 },
    peak: { cacheHit: 0.3, input: 9, output: 27 },
  },
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000

/**
 * 北京时间周一至周五 9:00–12:00、14:00–18:00 为高峰，其余为空闲。
 * 未内置中国法定节假日表：节假日按工作日计，UI 明确标注“未扣除法定节假日”。
 */
export const isPeakTime = (timestamp: number): boolean => {
  const beijing = new Date(timestamp + BEIJING_OFFSET_MS)
  const weekday = beijing.getUTCDay()
  if (weekday === 0 || weekday === 6) {
    return false
  }
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
  return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60)
}

/** 计算单条回复的估算费用（元）；模型未知或时间非法时返回 undefined。 */
export const estimateUsageCost = (
  usage: MessageUsage,
  model: string | null | undefined,
  at: number
): number | undefined => {
  const rates = RATES[model ?? 'deepseek-flash']
  if (!rates || !Number.isFinite(at)) {
    return undefined
  }
  const rate = isPeakTime(at) ? rates.peak : rates.offPeak
  return (
    (usage.input_tokens * rate.input +
      usage.cache_creation_input_tokens * rate.input +
      usage.cache_read_input_tokens * rate.cacheHit +
      usage.output_tokens * rate.output) /
    1_000_000
  )
}

export type SessionCost = {
  total: number
  pricedReplies: number
  unpricedReplies: number
}

/** 聚合一个会话全部回答（含分支）的估算费用。 */
export const estimateSessionCost = (
  messages: { role: string; createdAt: number; model?: string | null; usage?: MessageUsage }[]
): SessionCost => {
  let total = 0
  let pricedReplies = 0
  let unpricedReplies = 0
  for (const message of messages) {
    if (message.role !== 'assistant' || !message.usage) {
      continue
    }
    const cost = estimateUsageCost(message.usage, message.model, message.createdAt)
    if (cost === undefined) {
      unpricedReplies += 1
    } else {
      total += cost
      pricedReplies += 1
    }
  }
  return { total, pricedReplies, unpricedReplies }
}

/** 小额费用保留 4 位，避免显示成 ¥0.00。 */
export const formatCost = (cost: number): string => {
  if (cost <= 0) {
    return '¥0'
  }
  if (cost < 0.01) {
    return `¥${cost.toFixed(4)}`
  }
  if (cost < 1) {
    return `¥${cost.toFixed(3)}`
  }
  return `¥${cost.toFixed(2)}`
}
