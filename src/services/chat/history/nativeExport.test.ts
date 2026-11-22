import { afterEach, describe, expect, it, vi } from 'vitest'
import { canNativeExport, shareNativeArchive } from './nativeExport.js'

const decode = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

const fakeBridge = () => {
  const chunks: Uint8Array[] = []
  const bridge = {
    begin: vi.fn(() => true),
    append: vi.fn((base64: string) => {
      chunks.push(decode(base64))
      return true
    }),
    finish: vi.fn(() => true),
    cancel: vi.fn(),
  }
  return { bridge, chunks }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('native export bridge', () => {
  it('分块写入并在完成时交给原生分享', async () => {
    const { bridge, chunks } = fakeBridge()
    vi.stubGlobal('window', { HistoryExport: bridge })
    const bytes = new Uint8Array(600 * 1024)
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = index % 251
    }

    expect(canNativeExport()).toBe(true)
    await shareNativeArchive(new Blob([bytes]), 'deepseek_data-2026-11-22.zip')

    expect(bridge.begin).toHaveBeenCalledWith('deepseek_data-2026-11-22.zip', 'application/zip')
    expect(bridge.append.mock.calls.length).toBeGreaterThan(1)
    const written = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
    let offset = 0
    for (const chunk of chunks) {
      written.set(chunk, offset)
      offset += chunk.length
    }
    expect(written).toEqual(bytes)
    expect(bridge.finish).toHaveBeenCalledOnce()
    expect(bridge.cancel).not.toHaveBeenCalled()
  })

  it('写入失败时取消并抛出，界面可显示导出失败', async () => {
    const { bridge, chunks } = fakeBridge()
    bridge.finish.mockReturnValue(false)
    vi.stubGlobal('window', { HistoryExport: bridge })

    await expect(shareNativeArchive(new Blob([new Uint8Array([1, 2, 3])]), 'x.zip')).rejects.toThrow(
      'finish'
    )
    expect(chunks).toHaveLength(1)
    expect(bridge.cancel).toHaveBeenCalledOnce()
  })

  it('没有原生桥时走浏览器路径', () => {
    vi.stubGlobal('window', {})
    expect(canNativeExport()).toBe(false)
  })
})
