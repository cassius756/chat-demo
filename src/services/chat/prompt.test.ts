import { describe, expect, it } from 'vitest'
import { DEFAULT_SYSTEM_PROMPT, resolveSystemPrompt } from './prompt.js'

describe('resolveSystemPrompt', () => {
  it('会话未设置（或空白）时用官方默认', () => {
    expect(resolveSystemPrompt(undefined)).toBe(DEFAULT_SYSTEM_PROMPT)
    expect(resolveSystemPrompt('   ')).toBe(DEFAULT_SYSTEM_PROMPT)
  })

  it('会话级设置覆盖默认', () => {
    expect(resolveSystemPrompt('会话身份')).toBe('会话身份')
  })
})
