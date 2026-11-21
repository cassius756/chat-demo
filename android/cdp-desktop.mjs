/**
 * 在真机 WebView 上临时模拟桌面视口（CDP Emulation.setDeviceMetricsOverride），
 * 用于验证桌面布局（右侧面板 400px + 遮罩等）。用后记得 clear 恢复。
 * 用法：node cdp-desktop.mjs <ws-url> <set|clear> [表达式文件]
 */
import { readFileSync } from 'node:fs'

const [wsUrl, mode, exprFile] = process.argv.slice(2)
if (!wsUrl || !mode) {
  throw new Error('usage: node cdp-desktop.mjs <ws-url> <set|clear> [expr-file]')
}

const ws = new WebSocket(wsUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})

let nextId = 1
const pending = new Map()
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(String(event.data))
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) {
      reject(new Error(msg.error.message))
    } else {
      resolve(msg.result)
    }
  }
})

if (mode === 'set') {
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await new Promise((r) => setTimeout(r, 800))
} else if (mode === 'clear') {
  await send('Emulation.clearDeviceMetricsOverride')
  await new Promise((r) => setTimeout(r, 400))
}

if (exprFile) {
  const expression = exprFile.startsWith('@')
    ? readFileSync(exprFile.slice(1), 'utf8')
    : exprFile
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  console.log(JSON.stringify(result.result?.value ?? result, null, 2))
}
ws.close()
