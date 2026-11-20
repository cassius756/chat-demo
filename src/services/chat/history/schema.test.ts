import { describe, expect, it } from 'vitest'
import { BackupError } from './errors.js'
import { checkManifest, readSessionFile } from './schema.js'

const validSessionFile = {
  id: 's1',
  title: '标题',
  pinned: false,
  current_message_id: 2,
  inserted_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-02T03:04:05.270Z',
  messages: [
    {
      id: 1,
      parent_id: null,
      role: 'USER',
      status: 'FINISHED',
      thinking_enabled: false,
      search_enabled: false,
      accumulated_token_usage: 10,
      inserted_at: '2026-11-01T00:00:01Z',
      fragments: [{ type: 'REQUEST', content: '你好' }],
    },
    {
      id: 2,
      parent_id: 1,
      role: 'ASSISTANT',
      status: 'FINISHED',
      thinking_enabled: false,
      search_enabled: false,
      accumulated_token_usage: 30,
      inserted_at: '2026-11-01T00:00:02Z',
      fragments: [{ type: 'RESPONSE', content: '回答' }],
    },
  ],
}

describe('checkManifest', () => {
  it('接受当前版本', () => {
    expect(() => checkManifest({ export_format_version: 3 })).not.toThrow()
  })

  it.each([
    ['未来版本', { export_format_version: 4 }, 'backupNewerVersion'],
    ['旧版本', { export_format_version: 2 }, 'backupInvalidVersion'],
    ['缺字段', {}, 'backupInvalidVersion'],
    ['非对象', 42, 'backupIncomplete'],
  ])('%s 抛对应错误', (_label, input, key) => {
    try {
      checkManifest(input)
      expect.unreachable('应当抛出 BackupError')
    } catch (error) {
      expect(error).toBeInstanceOf(BackupError)
      expect((error as BackupError).key).toBe(key)
    }
  })
})

describe('readSessionFile', () => {
  it('校验通过时保留定义字段', () => {
    const file = readSessionFile(validSessionFile)
    expect(file.id).toBe('s1')
    expect(file.current_message_id).toBe(2)
    expect(file.messages).toHaveLength(2)
    expect(file.messages[1].fragments[0]).toEqual({ type: 'RESPONSE', content: '回答' })
  })

  it('未知片段类型被丢弃、容器字段不合法报错', () => {
    const withUnknown = structuredClone(validSessionFile)
    withUnknown.messages[1].fragments.push({ type: 'NOT_A_TYPE', content: 'x' })
    const file = readSessionFile(withUnknown)
    expect(file.messages[1].fragments).toHaveLength(1)

    const broken = structuredClone(validSessionFile)
    broken.messages[1].role = 'SYSTEM' as never
    expect(() => readSessionFile(broken)).toThrow(BackupError)
  })

  it('消息树约束在 toLocalSession 层校验：角色交替与父存在性', async () => {
    const reversed = structuredClone(validSessionFile)
    // 交换父子：2 作为 1 的父，产生 ASSISTANT→ASSISTANT 的违规链
    reversed.messages[0].parent_id = 2
    reversed.messages[1].parent_id = null
    const file = readSessionFile(reversed)
    const { toLocalSession } = await import('./toLocal.js')
    expect(() => toLocalSession(file)).toThrow(BackupError)
  })
})
