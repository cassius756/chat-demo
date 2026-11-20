import { describe, expect, it } from 'vitest'
import { DEFAULT_SYSTEM_PROMPT, resolveSystemPrompt } from './prompt.js'

describe('resolveSystemPrompt', () => {
  it('都为空时用官方默认', () => {
    expect(resolveSystemPrompt(undefined, '')).toBe(DEFAULT_SYSTEM_PROMPT)
    expect(resolveSystemPrompt('  ', '  ')).toBe(DEFAULT_SYSTEM_PROMPT)
  })

  it('全局设置覆盖默认，会话级覆盖全局', () => {
    expect(resolveSystemPrompt(undefined, '全局身份')).toBe('全局身份')
    expect(resolveSystemPrompt('会话身份', '全局身份')).toBe('会话身份')
  })

  it('会话级为空白时回落全局', () => {
    expect(resolveSystemPrompt('   ', '全局身份')).toBe('全局身份')
  })
})
