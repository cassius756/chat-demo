// 通过 CDP 在 App 的 WebView 里执行 JS 表达式，绕开输入法做确定性测试
// 用法：node cdp-eval.mjs '<js expression>'
const target =
  process.argv[2] ?? 'ws://127.0.0.1:9222/devtools/page/524260D1216C78AB1AE706DBF997F543'
const exprArg = process.argv[3] ?? '1+1'
// 以 @ 开头表示从文件读取表达式，规避 shell 转义问题
const expr = exprArg.startsWith('@')
  ? (await import('node:fs')).readFileSync(exprArg.slice(1), 'utf8')
  : exprArg
const ws = new WebSocket(target)
let seq = 0
const pending = new Map()
ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message)
    pending.delete(message.id)
  }
}
await new Promise((resolve) => {
  ws.onopen = resolve
})
const call = {
  id: ++seq,
  method: 'Runtime.evaluate',
  params: { expression: expr, returnByValue: true, awaitPromise: true },
}
const reply = await new Promise((resolve) => {
  pending.set(call.id, resolve)
  ws.send(JSON.stringify(call))
})
if (reply.result?.exceptionDetails) {
  console.error(
    'EXCEPTION:',
    JSON.stringify(
      reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails,
      null,
      1
    )
  )
  process.exit(1)
}
console.log(JSON.stringify(reply.result?.result?.value ?? null, null, 1))
ws.close()
