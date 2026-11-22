import { describe, expect, it } from 'vitest'
import type { SessionSummary } from './types.js'
import { filterSessions } from './sessionGroups.js'

const session = (id: string, title: string): SessionSummary => ({
  id,
  title,
  createdAt: 1,
  updatedAt: 1,
})

describe('filterSessions', () => {
  const sessions = [session('a', 'Python 学习'), session('b', 'Java 面试'), session('c', '无关')]

  it('按标题过滤且忽略大小写', () => {
    expect(filterSessions(sessions, 'python').map((item) => item.id)).toEqual(['a'])
    expect(filterSessions(sessions, 'JAVA').map((item) => item.id)).toEqual(['b'])
  })

  it('首尾空白不影响结果，空查询返回原列表', () => {
    expect(filterSessions(sessions, '  面试  ').map((item) => item.id)).toEqual(['b'])
    expect(filterSessions(sessions, '   ')).toBe(sessions)
  })

  it('没有匹配时返回空数组', () => {
    expect(filterSessions(sessions, '不存在')).toEqual([])
  })
})
