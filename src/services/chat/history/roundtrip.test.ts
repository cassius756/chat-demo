import { describe, expect, it } from 'vitest'
import { getVisibleMessages } from '../branches.js'
import type { AssistantMessage, Session, UserMessage } from '../types.js'
import { toSessionFile } from './toArchive.js'
import { toLocalSession } from './toLocal.js'

// ---------- 夹具：本地会话（一轮对话 + 思考 + 阅读链接） ----------

const question: UserMessage = {
  id: 'u1',
  role: 'user',
  content: '总结这个页面',
  files: [
    { id: 'img-1', serverId: null, name: '图.png', size: 10, isImage: true, mimeType: 'image/png' },
  ],
  createdAt: Date.UTC(2026, 10, 1, 0, 0, 0),
}

const answer: AssistantMessage = {
  id: 'a1',
  role: 'assistant',
  createdAt: Date.UTC(2026, 10, 1, 0, 0, 1),
  model: null,
  prefix: false,
  status: 'done',
  stopReason: 'end_turn',
  blocks: [
    { type: 'thinking', thinking: '先想想', signature: 'sig', startedAt: 0, endedAt: 3000 },
    {
      type: 'server_tool_use',
      id: 'srvtoolu_rl_1_aa',
      name: 'deepseek_read_url',
      input: { action: 'read_link', url: 'https://example.com' },
      caller: { type: 'direct' },
      kind: 'read_link',
    },
    {
      type: 'web_fetch_tool_result',
      tool_use_id: 'srvtoolu_rl_1_aa',
      kind: 'read_link',
      content: {
        type: 'web_fetch_result',
        url: 'https://example.com',
        content: {
          type: 'document',
          source: { type: 'text', media_type: 'text/plain', data: '' },
          title: '示例页',
        },
        published_at: null,
      },
      signature: 'sig-read-link',
    },
    { type: 'text', text: '这是页面总结。' },
  ],
}

const session: Session = {
  id: 's1',
  title: '导入导出',
  createdAt: question.createdAt,
  updatedAt: answer.createdAt,
  systemPrompt: '你是测试助手',
  thinking: true,
  search: false,
  maxOutputTokens: 4096,
  messages: [question, answer],
}

describe('导出 → 导入往返', () => {
  const exported = toSessionFile(session, ({ isImage }) =>
    isImage ? 'chat_sessions/s1_files/img-1_图.png' : null
  )
  const imported = toLocalSession(exported)

  it('往返后当前路径保持 一问一答', () => {
    const visible = getVisibleMessages(imported.session)
    expect(visible.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect((visible[0] as UserMessage).content).toBe('总结这个页面')
  })

  it('正文内容保留', () => {
    const replyMessage = getVisibleMessages(imported.session)[1] as AssistantMessage
    const text = replyMessage.blocks
      .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
      .map((block) => block.text)
      .join('')
    expect(text).toBe('这是页面总结。')
  })

  it('思考内容与耗时不丢失', () => {
    const replyMessage = getVisibleMessages(imported.session)[1] as AssistantMessage
    const thinking = replyMessage.blocks.find(
      (block): block is Extract<typeof block, { type: 'thinking' }> => block.type === 'thinking'
    )
    expect(thinking?.thinking).toBe('先想想')
    expect(thinking?.elapsedSeconds).toBe(3)
  })

  it('阅读链接签名原样保留（供后续请求恢复网页上下文）', () => {
    const replyMessage = getVisibleMessages(imported.session)[1] as AssistantMessage
    const readLink = replyMessage.blocks.find(
      (block): block is Extract<typeof block, { type: 'web_fetch_tool_result' }> =>
        block.type === 'web_fetch_tool_result'
    )
    expect(readLink?.signature).toBe('sig-read-link')
    expect(readLink?.kind).toBe('read_link')
  })

  it('图片附件元数据保留、原件路径进 images 映射（以路径为键）', () => {
    const importedQuestion = getVisibleMessages(imported.session)[0] as UserMessage
    expect(importedQuestion.files[0]).toMatchObject({ name: '图.png', isImage: true })
    expect(imported.images.get('chat_sessions/s1_files/img-1_图.png')).toBe('img-1')
  })

  it('导出会话满足 schema 校验（再导入不抛错即通过）', () => {
    // toLocalSession 内部走 schema 校验，能构造出合法 session 说明导出格式自洽
    expect(imported.session.id).toBe('s1')
  })

  it('会话级设置随归档往返', () => {
    expect(imported.session).toMatchObject({
      systemPrompt: '你是测试助手',
      thinking: true,
      search: false,
      maxOutputTokens: 4096,
    })
  })

  it('全部未设置时不写扩展字段，保持官方归档形状', () => {
    const plain = toSessionFile(
      {
        ...session,
        systemPrompt: undefined,
        thinking: undefined,
        search: undefined,
        maxOutputTokens: undefined,
      },
      () => null
    )
    expect(plain.session_settings).toBeUndefined()
  })
})
