import { beforeEach, describe, expect, it } from 'vitest'
import {
  setDraftSettings,
  takeDraftSettings,
  useDraftSettings,
} from './draftSettings.js'

describe('draftSettings', () => {
  beforeEach(() => {
    useDraftSettings.setState({ draft: {} })
  })

  it('合并提示词与输出上限，取走后清空', () => {
    setDraftSettings({ systemPrompt: '你是代码助手' })
    setDraftSettings({ maxOutputTokens: 8192 })

    expect(takeDraftSettings()).toEqual({
      systemPrompt: '你是代码助手',
      maxOutputTokens: 8192,
    })
    expect(takeDraftSettings()).toEqual({})
  })

  it('undefined 用于清除单项覆盖', () => {
    setDraftSettings({ systemPrompt: '旧提示词', maxOutputTokens: 4096 })
    setDraftSettings({ systemPrompt: undefined })

    expect(takeDraftSettings()).toEqual({ systemPrompt: undefined, maxOutputTokens: 4096 })
  })
})
