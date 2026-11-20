import { describe, expect, it } from 'vitest'
import type { AssistantMessage, Message, Session, UserMessage } from './types.js'
import {
  appendBranch,
  buildMessageVersions,
  getVisibleMessages,
  normalizeSession,
  selectVersion,
} from './branches.js'

// ---------- 夹具 ----------

let seq = 0
const nextId = (prefix: string) => `${prefix}-${++seq}`

const user = (id?: string): UserMessage => ({
  id: id ?? nextId('u'),
  role: 'user',
  content: '问',
  files: [],
  createdAt: 1,
})

const assistant = (id?: string): AssistantMessage => ({
  id: id ?? nextId('a'),
  role: 'assistant',
  createdAt: 1,
  model: null,
  prefix: false,
  status: 'done',
  blocks: [{ type: 'text', text: '答' }],
})

/** u1 → a1 → u2 → a2 的线性会话（rootMessageId 为 undefined） */
const linearSession = (): Session => {
  const [u1, a1, u2, a2] = [user('u1'), assistant('a1'), user('u2'), assistant('a2')]
  return {
    id: 's1',
    title: '会话',
    createdAt: 1,
    updatedAt: 1,
    messages: [u1, a1, u2, a2],
  }
}

// ---------- normalizeSession ----------

describe('normalizeSession', () => {
  it('把线性列表规范为分支树：首条为根，链式连接，保留内容', () => {
    const session = linearSession()
    const normalized = normalizeSession(session)
    expect(normalized.rootMessageId).toBe('u1')
    expect(normalized.messages.map((m) => [m.id, m.parentId, m.selectedChildId])).toEqual([
      ['u1', null, 'a1'],
      ['a1', 'u1', 'u2'],
      ['u2', 'a1', 'a2'],
      ['a2', 'u2', undefined],
    ])
  })

  it('已是树结构（rootMessageId 非 undefined）时原样返回', () => {
    const session = { ...linearSession(), rootMessageId: null }
    expect(normalizeSession(session)).toBe(session)
  })
})

// ---------- getVisibleMessages ----------

describe('getVisibleMessages', () => {
  it('沿 selectedChildId 遍历当前路径', () => {
    const session = normalizeSession(linearSession())
    expect(getVisibleMessages(session).map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2'])
  })

  it('rootMessageId 为 null 的空会话返回空数组', () => {
    const session = { ...linearSession(), rootMessageId: null }
    expect(getVisibleMessages(session)).toEqual([])
  })
})

// ---------- appendBranch ----------

describe('appendBranch', () => {
  it('新分支挂在指定父节点下并选中，旧分支原样保留', () => {
    const session = normalizeSession(linearSession())
    const [q, a] = [user('u2b'), assistant('a2b')]
    const next = appendBranch(session, 'a1', [q, a])
    // 父节点改选新分支
    expect(next.messages.find((m) => m.id === 'a1')).toMatchObject({ selectedChildId: 'u2b' })
    // 旧分支未被修改
    expect(next.messages.find((m) => m.id === 'u2')).toMatchObject({ selectedChildId: 'a2' })
    // 新消息链式连接
    expect(next.messages.find((m) => m.id === 'u2b')).toMatchObject({
      parentId: 'a1',
      selectedChildId: 'a2b',
    })
    expect(next.messages.find((m) => m.id === 'a2b')).toMatchObject({
      parentId: 'u2b',
      selectedChildId: undefined,
    })
    // 当前路径切到新分支
    expect(getVisibleMessages(next).map((m) => m.id)).toEqual(['u1', 'a1', 'u2b', 'a2b'])
  })

  it('parentId 为 null 时新消息成为根', () => {
    const session = normalizeSession(linearSession())
    const next = appendBranch(session, null, [user('u0')])
    expect(next.rootMessageId).toBe('u0')
    expect(getVisibleMessages(next).map((m) => m.id)).toEqual(['u0'])
  })
})

// ---------- selectVersion ----------

describe('selectVersion', () => {
  it('切到兄弟版本并恢复该版本记住的后续分支', () => {
    const session = normalizeSession(linearSession())
    const withNew = appendBranch(session, 'a1', [user('u2b'), assistant('a2b')])
    // 先切回旧分支，再切到新分支
    const backToOld = selectVersion(withNew, 'u2')
    expect(getVisibleMessages(backToOld).map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2'])
    const toNew = selectVersion(backToOld, 'u2b')
    expect(getVisibleMessages(toNew).map((m) => m.id)).toEqual(['u1', 'a1', 'u2b', 'a2b'])
  })

  it('目标不在当前路径的兄弟关系里时原样返回', () => {
    const session = normalizeSession(linearSession())
    const orphan = user('orphan')
    const withOrphan: Session = { ...session, messages: [...session.messages, orphan] }
    expect(selectVersion(withOrphan, 'orphan')).toBe(withOrphan)
  })
})

// ---------- buildMessageVersions ----------

describe('buildMessageVersions', () => {
  const versioned = (): Session => {
    const session = normalizeSession(linearSession())
    return appendBranch(session, 'a1', [user('u2b'), assistant('a2b')])
  }

  it('按父节点收集兄弟版本，索引正确', () => {
    const versions = buildMessageVersions(versioned(), new Map())
    // a1 下有两个兄弟提问版本
    expect(versions.get('u2')?.ids).toEqual(['u2', 'u2b'])
    expect(versions.get('u2')?.index).toBe(0)
    expect(versions.get('u2b')?.index).toBe(1)
    // 无兄弟的节点单版本
    expect(versions.get('u1')?.ids).toEqual(['u1'])
  })

  it('会话未变化时复用旧 Map 与旧对象（引用相等）', () => {
    const session = versioned()
    const first = buildMessageVersions(session, new Map())
    const second = buildMessageVersions(session, first)
    expect(second).toBe(first)
    expect(second.get('u2')).toBe(first.get('u2'))
  })

  it('新增消息后受影响的组换新对象，未受影响的保持引用', () => {
    const session = versioned()
    const first = buildMessageVersions(session, new Map())
    const next = appendBranch(session, 'a2b', [user('u3'), assistant('a3')])
    const second = buildMessageVersions(next, first)
    expect(second).not.toBe(first)
    // a2b 名下出现新兄弟组 [u3]，u3 名下出现 [a3]（父子不是兄弟，分组按 parent）
    expect(second.get('u3')?.ids).toEqual(['u3'])
    expect(second.get('a3')?.ids).toEqual(['a3'])
    // 未受影响的组复用旧对象
    expect(second.get('u2')).toBe(first.get('u2'))
    expect(second.get('a2b')).toBe(first.get('a2b'))
  })
})

// ---------- 类型守卫补充 ----------

describe('消息树完整性', () => {
  it('appendBranch 后全部消息仍可从根到达或挂在非选中分支', () => {
    const session = normalizeSession(linearSession())
    const next = appendBranch(session, 'u2', [assistant('a2c')])
    const visible = new Set(getVisibleMessages(next).map((m: Message) => m.id))
    // 当前路径 4 条；旧 a2 变为非选中分支，仍保留在存储里
    expect(visible.size).toBe(4)
    expect(next.messages).toHaveLength(5)
  })
})
