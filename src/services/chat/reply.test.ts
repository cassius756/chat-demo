import { describe, expect, it } from 'vitest'
import type { ContentBlockDelta, MessageStreamEvent, OutputBlockStart } from '../api/types.js'
import type { AssistantMessage, FileAttachment, UserMessage } from './types.js'
import {
  applyEvent,
  canContinueReply,
  getContextRounds,
  getReplyText,
  getThinkingSeconds,
  settleReply,
  toRequestMessages,
} from './reply.js'

// ---------- 夹具 ----------

let seq = 0
const nextId = (prefix: string) => `${prefix}-${++seq}`

const file = (overrides: Partial<FileAttachment> = {}): FileAttachment => ({
  id: nextId('file'),
  serverId: 'file-abc',
  name: 'a.png',
  size: 100,
  isImage: true,
  mimeType: 'image/png',
  ...overrides,
})

const user = (overrides: Partial<UserMessage> & { id?: string } = {}): UserMessage => ({
  id: nextId('u'),
  role: 'user',
  content: '你好',
  files: [],
  createdAt: 1,
  ...overrides,
})

const reply = (overrides: Partial<AssistantMessage> & { id?: string } = {}): AssistantMessage => ({
  id: nextId('a'),
  role: 'assistant',
  createdAt: 1,
  model: null,
  prefix: true,
  status: 'pending',
  blocks: [],
  ...overrides,
})

const usage = (n: number) => ({
  input_tokens: n,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens: n,
})

const citation = (url: string) => ({
  type: 'web_search_result_location' as const,
  url,
  title: null,
  cited_text: '',
  encrypted_index: '',
})

const readLinkTool = (id: string) => ({
  type: 'server_tool_use' as const,
  id,
  name: 'deepseek_read_url' as const,
  input: { action: 'read_link' as const, url: 'https://example.com' },
  caller: { type: 'direct' as const },
  kind: 'read_link' as const,
})

const readLinkResult = (toolUseId: string, signature?: string) => ({
  type: 'web_fetch_tool_result' as const,
  tool_use_id: toolUseId,
  content: {
    type: 'web_fetch_result' as const,
    url: 'https://example.com',
    content: {
      type: 'document' as const,
      source: { type: 'text' as const, media_type: 'text/plain' as const, data: '' },
      title: null,
    },
    published_at: null,
  },
  kind: 'read_link' as const,
  ...(signature !== undefined ? { signature } : {}),
})

/** 把一组流式事件依次应用到一条初始回复上 */
const applyEvents = (events: MessageStreamEvent[], initial = reply()) => {
  const indexes = new Map<number, number>()
  return events.reduce((acc, event) => applyEvent(acc, event, 1000, indexes), initial)
}

const blockStart = (index: number, content_block: OutputBlockStart): MessageStreamEvent => ({
  type: 'content_block_start',
  index,
  content_block,
})

const blockDelta = (index: number, delta: ContentBlockDelta): MessageStreamEvent => ({
  type: 'content_block_delta',
  index,
  delta,
})

// ---------- applyEvent ----------

describe('applyEvent', () => {
  it('message_start 写入用量并将状态切到 streaming', () => {
    const result = applyEvents([
      { type: 'message_start', message: { id: 'm1', model: 'deepseek-flash', usage: usage(7) } },
    ])
    expect(result.status).toBe('streaming')
    expect(result.usage?.input_tokens).toBe(7)
  })

  it('thinking 块：start 记录开始时间，delta 累积思考与签名，stop 记录结束时间', () => {
    const result = applyEvents([
      blockStart(0, { type: 'thinking', thinking: '', signature: '' }),
      blockDelta(0, { type: 'thinking_delta', thinking: '先想' }),
      blockDelta(0, { type: 'thinking_delta', thinking: '一步' }),
      blockDelta(0, { type: 'signature_delta', signature: 'sig-1' }),
      { type: 'content_block_stop', index: 0 },
    ])
    expect(result.blocks).toEqual([
      {
        type: 'thinking',
        thinking: '先想一步',
        signature: 'sig-1',
        startedAt: 1000,
        endedAt: 1000,
      },
    ])
  })

  it('text 块：text_delta 拼接、citations_delta 追加引用', () => {
    const result = applyEvents([
      blockStart(1, { type: 'text', text: '' }),
      blockDelta(1, { type: 'text_delta', text: '回答' }),
      blockDelta(1, { type: 'text_delta', text: '正文' }),
      blockDelta(1, { type: 'citations_delta', citation: citation('https://a.dev') }),
    ])
    const block = result.blocks[0]
    expect(block).toMatchObject({ type: 'text', text: '回答正文' })
    if (block.type === 'text') {
      expect(block.citations).toEqual([citation('https://a.dev')])
    }
  })

  it('server_tool_use 与结果块按原样入列', () => {
    const tool = readLinkTool('srvtoolu_rl_1_ab')
    const result = applyEvents([blockStart(0, tool), blockStart(1, readLinkResult(tool.id, 's'))])
    expect(result.blocks.map((block) => block.type)).toEqual([
      'server_tool_use',
      'web_fetch_tool_result',
    ])
  })

  it('客户端 tool_use 块不入列并关闭续写前缀', () => {
    const result = applyEvents([
      blockStart(0, { type: 'tool_use', id: 't1', name: 'x', input: {} }),
    ])
    expect(result.blocks).toHaveLength(0)
    expect(result.prefix).toBe(false)
  })

  it('未知 index 的 delta 与 stop 是无害操作', () => {
    const result = applyEvents([
      blockDelta(9, { type: 'text_delta', text: '孤儿' }),
      { type: 'content_block_stop', index: 9 },
    ])
    expect(result.blocks).toHaveLength(0)
  })

  it('message_delta 更新结束原因与累计用量', () => {
    const result = applyEvents([
      blockStart(0, { type: 'text', text: '' }),
      {
        type: 'message_delta',
        delta: { stop_reason: 'max_tokens', stop_sequence: null },
        usage: usage(42),
      },
    ])
    expect(result.stopReason).toBe('max_tokens')
    expect(result.usage?.output_tokens).toBe(42)
  })

  it('续写时把前一阶段用量与新请求用量相加', () => {
    const base = usage(100)
    const initial = reply({ usage: base, status: 'streaming' })
    const indexes = new Map<number, number>()
    const afterStart = applyEvent(
      initial,
      { type: 'message_start', message: { id: 'm2', model: 'deepseek-flash', usage: usage(10) } },
      1000,
      indexes,
      base
    )
    const afterDelta = applyEvent(
      afterStart,
      {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: usage(20),
      },
      1000,
      indexes,
      base
    )
    expect(afterDelta.usage).toMatchObject({
      input_tokens: 120,
      output_tokens: 120,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    })
  })

  it('事件序号与本地块下标解耦：跳过的块不占位', () => {
    // 服务端 index 5 的块在本地应是第 0 个
    const result = applyEvents([blockStart(5, { type: 'text', text: '唯一' })])
    expect(result.blocks[0]).toMatchObject({ type: 'text', text: '唯一' })
  })
})

// ---------- settleReply ----------

describe('settleReply', () => {
  it('未结束的思考块以当前时间收尾', () => {
    const streaming = applyEvents([
      blockStart(0, { type: 'thinking', thinking: '', signature: '' }),
    ])
    const done = settleReply(streaming, 'done', 5000)
    const block = done.blocks[0]
    expect(block).toMatchObject({ type: 'thinking', endedAt: 5000 })
  })

  it('安全拒绝时丢弃已展示的思考与正文，仅保留工具块', () => {
    const streaming = applyEvents([
      blockStart(0, { type: 'thinking', thinking: '想', signature: '' }),
      blockStart(1, { type: 'text', text: '' }),
      blockStart(2, readLinkTool('srvtoolu_rl_2_cd')),
    ])
    const refused = settleReply({ ...streaming, stopReason: 'refusal' }, 'done', 5000)
    expect(refused.blocks.map((block) => block.type)).toEqual(['server_tool_use'])
  })
})

// ---------- getReplyText / getThinkingSeconds ----------

describe('getReplyText', () => {
  it('拼接全部文本块、忽略其他块', () => {
    const text = getReplyText(
      applyEvents([
        blockStart(0, { type: 'text', text: 'A' }),
        blockStart(1, { type: 'thinking', thinking: '想', signature: '' }),
        blockStart(2, { type: 'text', text: 'B' }),
      ])
    )
    expect(text).toBe('AB')
  })
})

describe('getThinkingSeconds', () => {
  it('至少 1 秒并四舍五入', () => {
    expect(getThinkingSeconds(0, 400)).toBe(1)
    expect(getThinkingSeconds(0, 1_600)).toBe(2)
  })
})

// ---------- canContinueReply ----------

describe('canContinueReply', () => {
  const withText = (overrides: Partial<AssistantMessage> = {}) =>
    applyEvents([blockStart(0, { type: 'text', text: '回答' })], reply(overrides))

  it('停止的回复可续写', () => {
    expect(canContinueReply(settleReply(withText(), 'stopped', 1))).toBe(true)
  })

  it('正常结束且达到输出上限可续写', () => {
    const r = settleReply({ ...withText(), stopReason: 'max_tokens' }, 'done', 1)
    expect(canContinueReply(r)).toBe(true)
  })

  it.each([
    ['正常结束（end_turn）', { status: 'done', stopReason: 'end_turn' }],
    ['出错', { status: 'error' }],
    ['被拒绝', { status: 'done', stopReason: 'refusal' }],
    ['客户端工具调用', { status: 'done', stopReason: 'tool_use' }],
  ])('%s 不可续写', (_label, overrides) => {
    expect(canContinueReply(withText(overrides as Partial<AssistantMessage>))).toBe(false)
  })

  it('prefix=false（如遇到客户端工具块）不可续写', () => {
    expect(canContinueReply(settleReply(withText({ prefix: false }), 'stopped', 1))).toBe(false)
  })

  it('含服务端工具块或模板正文的回复不可续写', () => {
    const withTool = applyEvents([blockStart(0, readLinkTool('srvtoolu_rl_3_ef'))])
    expect(canContinueReply(settleReply(withTool, 'stopped', 1))).toBe(false)
    const withTemplate = applyEvents([blockStart(0, { type: 'text', text: '提示' })], reply())
    const templateReply = {
      ...withTemplate,
      blocks: withTemplate.blocks.map((block) =>
        block.type === 'text' ? { ...block, isTemplate: true } : block
      ),
    }
    expect(canContinueReply(settleReply(templateReply, 'stopped', 1))).toBe(false)
  })
})

// ---------- getContextRounds ----------

describe('getContextRounds', () => {
  it('只保留提问后紧跟可用回答的成对轮次', () => {
    const good = reply({ id: 'good', status: 'done', stopReason: 'end_turn' })
    good.blocks = [{ type: 'text', text: '有回答' }]
    const refused = reply({ id: 'refused', status: 'done', stopReason: 'refusal' })
    const errored = reply({ id: 'err', status: 'error' })
    const rounds = getContextRounds([
      user({ id: 'q1' }),
      good,
      user({ id: 'q2' }),
      refused,
      user({ id: 'q3' }),
      errored,
      user({ id: 'q4' }),
    ])
    expect(rounds.map(([q]) => q.id)).toEqual(['q1'])
  })
})

// ---------- toRequestMessages ----------

describe('toRequestMessages', () => {
  const doneReply = (blocks: AssistantMessage['blocks']) =>
    reply({ id: nextId('a'), status: 'done', stopReason: 'end_turn', blocks })

  it('附件先于文本，图片与文档按类别映射 file_id', () => {
    const messages = toRequestMessages(
      [],
      user({
        content: '看图',
        files: [file({ serverId: 'img-1' }), file({ serverId: 'doc-1', isImage: false })],
      })
    )
    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'file', file_id: 'img-1' } },
          { type: 'document', source: { type: 'file', file_id: 'doc-1' } },
          { type: 'text', text: '看图' },
        ],
      },
    ])
  })

  it('本地无原件（serverId 为 null）的附件不进入请求', () => {
    const messages = toRequestMessages([], user({ files: [file({ serverId: null })] }))
    expect(messages).toEqual([{ role: 'user', content: '你好' }])
  })

  it('历史轮次：剔除思考、被剔除思考隔开的文本补空行、只回传带签名的 read_link 块', () => {
    const historyReply = doneReply([
      { type: 'text', text: '第一段' },
      { type: 'thinking', thinking: '历史思考', signature: 'old' },
      { type: 'text', text: '第二段' },
      readLinkTool('srvtoolu_rl_4_12'),
      readLinkResult('srvtoolu_rl_4_12', 'sig-ok'),
      { type: 'text', text: '引用后' },
    ])
    const messages = toRequestMessages(
      [user({ id: 'q0', content: '读链接' }), historyReply],
      user({ content: '下一问' })
    )
    const assistant = messages.find((m) => m.role === 'assistant')
    // 回传的调用块只带 type/id/name/input/kind（Pick，不含 caller）；
    // 紧跟工具块的正文不加空行（前一项不是文本）
    const toolParam = {
      type: 'server_tool_use',
      id: 'srvtoolu_rl_4_12',
      name: 'deepseek_read_url',
      input: { action: 'read_link', url: 'https://example.com' },
      kind: 'read_link',
    } as const
    expect(assistant?.content).toEqual([
      { type: 'text', text: '第一段' },
      // 被剔除的历史思考隔开的正文：另起新 text 块并以空行开头，保留原正文间距
      { type: 'text', text: '\n\n第二段' },
      toolParam,
      readLinkResult('srvtoolu_rl_4_12', 'sig-ok'),
      { type: 'text', text: '引用后' },
    ])
  })

  it('缺签名的 read_link 调用与结果都不回传', () => {
    const historyReply = doneReply([
      readLinkTool('srvtoolu_rl_5_34'),
      readLinkResult('srvtoolu_rl_5_34', ''),
      { type: 'text', text: '回答' },
    ])
    const messages = toRequestMessages(
      [user({ id: 'q0' }), historyReply],
      user({ content: '下一问' })
    )
    const assistant = messages.find((m) => m.role === 'assistant')
    expect(assistant?.content).toEqual([{ type: 'text', text: '回答' }])
  })

  it('孤立的 read_link 调用或结果都不回传，避免破坏配对的请求上下文', () => {
    const callOnly = doneReply([
      readLinkTool('srvtoolu_rl_6_56'),
      { type: 'text', text: '回答' },
    ])
    const callMessages = toRequestMessages(
      [user({ id: 'q0' }), callOnly],
      user({ content: '下一问' })
    )
    expect(callMessages.find((m) => m.role === 'assistant')?.content).toEqual([
      { type: 'text', text: '回答' },
    ])

    const resultOnly = doneReply([
      readLinkResult('srvtoolu_rl_7_78', 'sig-orphan'),
      { type: 'text', text: '回答' },
    ])
    const resultMessages = toRequestMessages(
      [user({ id: 'q0' }), resultOnly],
      user({ content: '下一问' })
    )
    expect(resultMessages.find((m) => m.role === 'assistant')?.content).toEqual([
      { type: 'text', text: '回答' },
    ])
  })

  it('失败的 read_link 结果仍与调用成对回传', () => {
    const failedResult = {
      type: 'web_fetch_tool_result' as const,
      tool_use_id: 'srvtoolu_rl_8_90',
      kind: 'read_link' as const,
      content: { type: 'web_fetch_tool_result_error' as const, error_code: 'unavailable' as const },
    }
    const historyReply = doneReply([
      readLinkTool('srvtoolu_rl_8_90'),
      failedResult,
      { type: 'text', text: '回答' },
    ])
    const messages = toRequestMessages(
      [user({ id: 'q0' }), historyReply],
      user({ content: '下一问' })
    )
    expect(messages.find((m) => m.role === 'assistant')?.content).toEqual([
      {
        type: 'server_tool_use',
        id: 'srvtoolu_rl_8_90',
        name: 'deepseek_read_url',
        input: { action: 'read_link', url: 'https://example.com' },
        kind: 'read_link',
      },
      failedResult,
      { type: 'text', text: '回答' },
    ])
  })

  it('latest_reminder 只在首次出现或变化时插入', () => {
    const r1 = { ...doneReply([{ type: 'text', text: 'A' }]), latestReminder: 'snap-1' }
    const r2 = { ...doneReply([{ type: 'text', text: 'B' }]), latestReminder: 'snap-1' }
    const r3 = { ...doneReply([{ type: 'text', text: 'C' }]), latestReminder: 'snap-2' }
    const messages = toRequestMessages(
      [user({ id: 'q1' }), r1, user({ id: 'q2' }), r2, user({ id: 'q3' }), r3],
      user({ content: '新问' }),
      undefined,
      false,
      'snap-2'
    )
    const reminders = messages.filter((m) => m.role === 'latest_reminder')
    expect(reminders.map((m) => (m as { content: string }).content)).toEqual(['snap-1', 'snap-2'])
  })

  it('续写：末尾 assistant 保留本轮思考与签名；无有效内容时不追加', () => {
    const prefix = {
      ...doneReply([
        { type: 'thinking', thinking: '本轮思考', signature: 'cur-sig' },
        { type: 'text', text: '已输出一半' },
      ]),
      status: 'stopped',
      prefix: true,
      thinking: true,
    } as const
    const withPrefix = toRequestMessages([], user({ content: '继续' }), prefix, true)
    expect(withPrefix.at(-1)).toMatchObject({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '本轮思考', signature: 'cur-sig' },
        { type: 'text', text: '已输出一半' },
      ],
    })

    const blankPrefix = { ...prefix, blocks: [{ type: 'text', text: '  ' }] } as AssistantMessage
    const withoutPrefix = toRequestMessages([], user({ content: '继续' }), blankPrefix, true)
    expect(withoutPrefix.at(-1)?.role).toBe('user')
  })
})
