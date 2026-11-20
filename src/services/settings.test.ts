import { describe, expect, it } from 'vitest'
import { normalizeApiOrigin } from './settings.js'

describe('normalizeApiOrigin', () => {
  it.each([
    ['https://api.deepseek.com', 'https://api.deepseek.com'],
    ['https://api.deepseek.com/', 'https://api.deepseek.com'],
    ['  https://gw.example.com/  ', 'https://gw.example.com'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
    ['https://gw.example.com/v1/', 'https://gw.example.com/v1'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeApiOrigin(input)).toBe(expected)
  })

  it.each([
    ['空串与空白归为默认', '   '],
    ['非 http(s) 协议拒绝', 'ftp://example.com'],
    ['javascript 协议拒绝', 'javascript:alert(1)'],
    ['带查询串拒绝', 'https://example.com?a=1'],
    ['带片段拒绝', 'https://example.com#top'],
    ['无法解析拒绝', 'not a url'],
  ])('%s -> 空串', (_label, input) => {
    expect(normalizeApiOrigin(input)).toBe('')
  })
})
