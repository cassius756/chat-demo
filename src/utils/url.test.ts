import { describe, expect, it } from 'vitest'
import { isWebUrl } from './url.js'

describe('isWebUrl', () => {
  it.each([
    ['https://example.com', true],
    ['http://example.com/path?q=1', true],
    ['ftp://example.com', false],
    ['javascript:alert(1)', false],
    ['example.com', false],
    ['', false],
  ])('%s -> %s', (input, expected) => {
    expect(isWebUrl(input)).toBe(expected)
  })
})
