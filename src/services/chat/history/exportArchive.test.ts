import { describe, expect, it, vi } from 'vitest'
import type { Session } from '../types.js'

vi.mock('../db.js', () => ({
  loadFile: vi.fn(async (id: string) =>
    id === 'f1' ? new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }) : undefined
  ),
}))

import { exportArchive } from './exportArchive.js'
import { readEntry, readArchive } from './zipReader.js'

const session = (): Session => ({
  id: 's1',
  title: '导出测试',
  createdAt: Date.UTC(2026, 10, 1),
  updatedAt: Date.UTC(2026, 10, 2),
  systemPrompt: '测试提示词',
  maxOutputTokens: 4096,
  messages: [
    {
      id: 'u1',
      role: 'user',
      content: '你好',
      files: [
        { id: 'f1', serverId: 'srv-1', name: '图.png', size: 4, isImage: true, mimeType: 'image/png' },
      ],
      createdAt: Date.UTC(2026, 10, 1),
      selectedChildId: 'a1',
    },
    {
      id: 'a1',
      role: 'assistant',
      createdAt: Date.UTC(2026, 10, 1, 0, 0, 1),
      model: 'deepseek-flash',
      thinking: false,
      search: false,
      prefix: false,
      status: 'done',
      stopReason: 'end_turn',
      blocks: [{ type: 'text', text: '回答' }],
    },
  ],
  rootMessageId: 'u1',
})

const readEntries = async (blob: Blob) => {
  const file = new File([blob], 'history.zip', { type: 'application/zip' })
  const entries = new Map<string, Blob>()
  for await (const entry of readArchive(file)) {
    entries.set(entry.path, await readEntry(entry))
  }
  return entries
}

describe('exportArchive', () => {
  it('生成可读取的 ZIP，保留会话设置与图片原件', async () => {
    const blob = await exportArchive([session()])
    const entries = await readEntries(blob)
    const entry = (name: string) => {
      const value = entries.get(name)
      if (!value) {
        throw new Error(`Missing archive entry: ${name}`)
      }
      return value
    }

    expect([...entries.keys()]).toEqual([
      'manifest.json',
      'chat_sessions/s1.json',
      'chat_session_index.json',
      'chat_sessions/s1_files/f1_图.png',
    ])

    const manifest = JSON.parse(await entry('manifest.json').text()) as {
      export_format_version: number
    }
    expect(manifest.export_format_version).toBe(3)

    const data = JSON.parse(await entry('chat_sessions/s1.json').text()) as {
      session_settings: Record<string, unknown>
    }
    expect(data.session_settings).toEqual({
      system_prompt: '测试提示词',
      thinking: null,
      search: null,
      max_output_tokens: 4096,
    })

    expect(new Uint8Array(await entry('chat_sessions/s1_files/f1_图.png').arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4])
    )
  })
})
