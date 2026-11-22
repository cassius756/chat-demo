import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CreateMessageRequest, MessageStreamEvent } from '../api/types.js'

/**
 * 发送 → 流式归并 → 收尾落盘的编排测试。
 * 只 mock 存储与网络，保留真实的树/投影/状态机逻辑，避免为测试引入 IndexedDB 实现。
 */
const db = vi.hoisted(() => ({
  saveSession: vi.fn(async () => {}),
}))

vi.mock('./db.js', () => ({
  loadSessionSummaries: vi.fn(async () => []),
  loadSession: vi.fn(async () => undefined),
  saveSession: db.saveSession,
  renameSession: vi.fn(async () => {}),
  updateSessionSettings: vi.fn(async () => {}),
  deleteSession: vi.fn(async () => {}),
  saveFiles: vi.fn(async () => {}),
  loadFile: vi.fn(async () => undefined),
  clearStaging: vi.fn(async () => {}),
  addStagingSession: vi.fn(async () => {}),
  saveStagingFiles: vi.fn(async () => {}),
  updateStagingFileTypes: vi.fn(async () => {}),
  commitStaging: vi.fn(async () => []),
  reportStorageError: vi.fn(() => () => {}),
}))

vi.mock('../api/client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client.js')>()
  async function* stream(apiKey: string, body: CreateMessageRequest, signal: AbortSignal) {
    // 参数只为保持与真实签名一致；请求体通过 mock.calls 断言。
    void apiKey
    void body
    void signal
    const events: MessageStreamEvent[] = [
      { type: 'message_start', message: { id: 'm1', model: 'deepseek-flash' } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: '你好' },
      },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } },
      { type: 'message_stop' },
    ]
    yield* events
  }
  return { ...actual, streamMessage: vi.fn(stream) }
})

import { streamMessage } from '../api/client.js'
import { useSettings } from '../settings.js'
import { setDraftText } from './drafts.js'
import { useChatStore, sendMessage } from './store.js'

const sessionOf = (id: string) => useChatStore.getState().sessionCache[id]

describe('sendMessage 编排', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    useSettings.setState({ apiKey: 'test-key' })
    useChatStore.setState({
      ready: true,
      initError: false,
      importingHistory: false,
      sessions: [],
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
      streaming: {},
    })
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('新对话发送后把流式正文收尾并落盘', async () => {
    setDraftText(null, '你好')
    expect(sendMessage(null)).toBe(true)

    await vi.waitFor(() => {
      const id = useChatStore.getState().activeId
      expect(id).not.toBeNull()
      const session = sessionOf(id as string)
      expect(session?.messages.at(-1)).toMatchObject({ role: 'assistant', status: 'done' })
    })

    const id = useChatStore.getState().activeId as string
    const session = sessionOf(id)
    expect(session?.messages.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(session?.messages[0]).toMatchObject({ role: 'user', content: '你好' })
    expect(session?.messages[1]).toMatchObject({
      role: 'assistant',
      stopReason: 'end_turn',
      blocks: [{ type: 'text', text: '你好' }],
    })

    const request = vi.mocked(streamMessage).mock.calls[0]?.[1] as CreateMessageRequest
    expect(request.messages.at(-1)).toEqual({ role: 'user', content: '你好' })
    expect(db.saveSession).toHaveBeenCalled()
  })
})
