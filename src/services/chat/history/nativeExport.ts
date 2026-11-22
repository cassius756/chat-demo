/**
 * Android WebView 不处理 `a[download]` 的 blob 下载：点击后既没有 DownloadListener，
 * 也不会落到系统下载器。原生壳通过 `HistoryExport` JS 接口接收分块 Base64，
 * 写入缓存文件后交给系统分享面板（用户可保存到“文件”/网盘）。
 */

type NativeExportBridge = {
  begin(name: string, mime: string): boolean
  append(base64: string): boolean
  finish(): boolean
  cancel(): void
}

const bridge = (): NativeExportBridge | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { HistoryExport?: NativeExportBridge }).HistoryExport

/** 原生桥存在时才走分享；桌面浏览器继续用 blob 下载 */
export const canNativeExport = (): boolean => typeof bridge()?.begin === 'function'

/** 每块 512KB：单次跨 JS 桥的字符串保持在 ~683KB Base64，避免大 ZIP 一次性进内存 */
const CHUNK_SIZE = 512 * 1024
/** `String.fromCharCode` 的参数个数上限，取保守值 */
const STRING_CHUNK = 0x2000

const toBase64 = (bytes: Uint8Array): string => {
  const parts: string[] = []
  for (let offset = 0; offset < bytes.length; offset += STRING_CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + STRING_CHUNK)))
  }
  return btoa(parts.join(''))
}

/** 把归档分块交给原生壳，结束后弹出系统分享面板 */
export const shareNativeArchive = async (
  blob: Blob,
  name: string,
  mime = 'application/zip'
): Promise<void> => {
  const native = bridge()
  if (!native || !native.begin(name, mime)) {
    throw new Error('Native history export is unavailable')
  }
  try {
    for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
      const buffer = await blob.slice(offset, offset + CHUNK_SIZE).arrayBuffer()
      if (!native.append(toBase64(new Uint8Array(buffer)))) {
        throw new Error('Failed to write the exported archive')
      }
    }
    if (!native.finish()) {
      throw new Error('Failed to finish the exported archive')
    }
  } catch (error) {
    native.cancel()
    throw error
  }
}
