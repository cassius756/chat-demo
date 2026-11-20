import { describe, expect, it } from 'vitest'
import { zipSync, type Zippable } from 'fflate'
import { ArchiveError, readArchive, readEntry } from './zipReader.js'

const zipFile = (entries: Zippable, options?: { level?: 0 | 6 }) =>
  new File([zipSync(entries, { level: options?.level ?? 0 })], 'deepseek_data-test.zip')

const collect = async (file: File) => {
  const out: { path: string; bytes: Uint8Array }[] = []
  for await (const entry of readArchive(file)) {
    out.push({
      path: entry.path,
      bytes: new Uint8Array(await (await readEntry(entry)).arrayBuffer()),
    })
  }
  return out
}

const textEncoder = new TextEncoder()
const asText = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('readArchive', () => {
  it('按顺序读出 STORE 条目并还原内容', async () => {
    const entries = await collect(
      zipFile({
        'manifest.json': textEncoder.encode('{"export_format_version":3}'),
        'chat_sessions/a.json': textEncoder.encode('{"id":"a"}'),
      })
    )
    expect(entries.map((entry) => entry.path)).toEqual(['manifest.json', 'chat_sessions/a.json'])
    expect(asText(entries[0].bytes)).toBe('{"export_format_version":3}')
  })

  it('支持 DEFLATE 压缩条目', async () => {
    const long = '压缩内容-'.repeat(200)
    const entries = await collect(zipFile({ 'b.txt': textEncoder.encode(long) }, { level: 6 }))
    expect(asText(entries[0].bytes)).toBe(long)
  })

  it('非 ZIP 数据抛 ArchiveError', async () => {
    const notZip = new File([textEncoder.encode('plain text')], 'x.zip')
    await expect(collect(notZip)).rejects.toThrow(ArchiveError)
  })

  it('目录条目被跳过', async () => {
    const entries = await collect(zipFile({ 'dir/': new Uint8Array(0) }))
    expect(entries).toHaveLength(0)
  })

  it('数据被篡改后 CRC 校验失败', async () => {
    const bytes = zipSync({ 'data.bin': textEncoder.encode('important-payload') })
    // 篡改中央目录之前的本地文件数据区（STORE 布局：30 字节头 + 数据）
    const corrupted = new Uint8Array(bytes)
    corrupted[35] ^= 0xff
    const file = new File([corrupted], 'x.zip')
    await expect(collect(file)).rejects.toThrow(ArchiveError)
  })
})
