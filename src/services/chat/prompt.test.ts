import { describe, expect, it } from 'vitest'
import { DEFAULT_SYSTEM_PROMPT, resolveSystemPrompt } from './prompt.js'

describe('resolveSystemPrompt', () => {
  it('为空时用官方默认', () => {
    expect(resolveSystemPrompt('')).toBe(DEFAULT_SYSTEM_PROMPT)
    expect(resolveSystemPrompt('   ')).toBe(DEFAULT_SYSTEM_PROMPT)
  })

  it('全局设置覆盖默认', () => {
    expect(resolveSystemPrompt('全局身份')).toBe('全局身份')
  })
})
