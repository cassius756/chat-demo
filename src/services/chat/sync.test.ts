import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mirrorDelete, mirrorSession, planSync, syncEnabled, syncWithServer } from './sync.js'
import type { Session, SessionSummary } from './types.js'

const summary = (id: string, updatedAt: number): SessionSummary => ({
  id,
  title: '',
  createdAt: updatedAt - 1,
  updatedAt,
})

describe('planSync', () => {
  it('pulls when remote is newer and pushes when local is newer', () => {
    const plan = planSync(
      [summary('a', 100), summary('b', 200)],
      [
        { id: 'a', updatedAt: 300 },
        { id: 'b', updatedAt: 100 },
      ],
      []
    )
    expect(plan.pull).toEqual(['a'])
    expect(plan.push).toEqual(['b'])
    expect(plan.tombstone).toEqual([])
  })

  it('pulls sessions missing locally', () => {
    const plan = planSync([], [{ id: 'new', updatedAt: 1 }], [])
    expect(plan.pull).toEqual(['new'])
  })

  it('pushes local sessions absent on the server (migration upload)', () => {
    const plan = planSync([summary('local-only', 5)], [], [])
    expect(plan.push).toEqual(['local-only'])
  })

  it('never pushes tombstoned sessions and marks them for local deletion', () => {
    const plan = planSync([summary('gone', 5), summary('kept', 5)], [], ['gone'])
    expect(plan.push).toEqual(['kept'])
    expect(plan.tombstone).toEqual(['gone'])
  })

  it('equal updatedAt is a no-op in both directions', () => {
    const plan = planSync([summary('same', 7)], [{ id: 'same', updatedAt: 7 }], [])
    expect(plan.pull).toEqual([])
    expect(plan.push).toEqual([])
  })
})

const session = (id: string, updatedAt: number): Session => ({
  id,
  title: 't',
  createdAt: updatedAt - 1,
  updatedAt,
  messages: [],
})

describe('mirror', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('debounces repeated mirrors into one PUT carrying the latest session', async () => {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith('/healthz')) {
        return new Response('{"ok":true}')
      }
      void init
      return new Response('{"ok":true}', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    expect(await syncEnabled()).toBe(true)

    mirrorSession(session('s1', 1))
    mirrorSession(session('s1', 2))
    mirrorSession(session('s1', 3))
    await vi.advanceTimersByTimeAsync(2500)

    const puts = fetchMock.mock.calls.filter(
      (call) => String(call[0]).includes('/sessions/s1') && call[1]?.method === 'PUT'
    )
    expect(puts).toHaveLength(1)
    expect(JSON.parse(String(puts[0]?.[1]?.body)).updatedAt).toBe(3)
  })

  it('mirrorDelete cancels a pending mirror', async () => {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      void url
      void init
      return new Response('{"ok":true}')
    })
    vi.stubGlobal('fetch', fetchMock)
    await syncEnabled()

    mirrorSession(session('s2', 1))
    mirrorDelete('s2')
    await vi.advanceTimersByTimeAsync(2500)

    const puts = fetchMock.mock.calls.filter(
      (call) => String(call[0]).includes('/sessions/s2') && call[1]?.method === 'PUT'
    )
    expect(puts).toHaveLength(0)
  })
})

describe('syncWithServer', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('returns null when /data is unreachable (sync disabled)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('offline')
    }))
    expect(await syncWithServer()).toBeNull()
  })
})
