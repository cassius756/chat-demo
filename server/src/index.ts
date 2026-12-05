import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { pathToFileURL } from 'node:url'
import { getPool, initSchema, type SessionRow } from './db.js'

/**
 * chat-demo 私有会话持久化服务（v2A）。
 *
 * 位置：只监听 127.0.0.1，由 tailscale serve 挂载到 https://…:8443/data（仅 tailnet 可达，
 * WireGuard 设备身份即访问控制）。客户端 sync.ts 以同源相对路径 /data 访问，无 CORS。
 *
 * 模型：会话级快照 + LWW。会话整文档（含消息树）以 jsonb 存储，按 Session.updatedAt
 * （客户端 epoch ms）判定新旧；删除走墓碑（deleted_sessions），客户端据此清理本地并避免
 * "本地残留 → 重新上传" 的复活。附件原件按客户端本地 id 存 bytea，上传随会话保存、
 * 下载按需回源（客户端本地 miss 时才 GET）。
 */

/** 会话 JSON 上限：单会话消息树极难超过，防御性截断 */
const SESSION_BODY_LIMIT = 16 * 1024 * 1024
/** 附件上限：与网关 client_max_body_size 对齐（语音 8MiB + 图片余量） */
const FILE_BODY_LIMIT = 32 * 1024 * 1024
/** 墓碑保留期：超过后可清理，此时所有设备都已同步过删除 */
const TOMBSTONE_RETENTION_DAYS = 90

/** 客户端 id 为 UUID 或时间戳+随机串，统一按此校验路由参数 */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

type RouteHandler = (request: IncomingMessage, response: ServerResponse, id: string) => void

const json = (response: ServerResponse, status: number, body: unknown) => {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(payload)
}

/** 读请求体（字节），超限返回 null 并回 413。 */
const readBody = async (
  request: IncomingMessage,
  response: ServerResponse,
  limit: number
): Promise<Buffer | null> => {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request) {
    const bytes = chunk as Uint8Array
    size += bytes.length
    if (size > limit) {
      json(response, 413, { error: 'payload too large' })
      return null
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

/** 会话文档的最小结构校验；不做深度校验，客户端打开时会走 normalizeSession。 */
const parseSessionPayload = (raw: Buffer, expectedId: string) => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.toString('utf8'))
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null
  }
  const session = parsed as Record<string, unknown>
  if (session.id !== expectedId || typeof session.updatedAt !== 'number' || !Array.isArray(session.messages)) {
    return null
  }
  return session as unknown as { id: string; updatedAt: number; messages: unknown[]; [key: string]: unknown }
}

const handleSync = async (_request: IncomingMessage, response: ServerResponse) => {
  // 先清过期墓碑（结果丢弃），再取现存墓碑；两者不能合成一条 RETURNING——那返回的是被清除的行
  await getPool().query('DELETE FROM deleted_sessions WHERE deleted_at < now() - $1::interval', [
    `${TOMBSTONE_RETENTION_DAYS} days`,
  ])
  const [sessions, deleted] = await Promise.all([
    getPool().query('SELECT id, updated_at, data FROM sessions'),
    getPool().query('SELECT id FROM deleted_sessions'),
  ])
  const rows = sessions.rows as SessionRow[]
  json(response, 200, {
    sessions: rows.map((row) => ({
      id: row.id,
      updatedAt: Number(row.updated_at),
      createdAt: Number(row.data.createdAt ?? 0),
      title: typeof row.data.title === 'string' ? row.data.title : '',
    })),
    deleted: (deleted.rows as { id: string }[]).map((row) => row.id),
  })
}

const handleGetSession = async (response: ServerResponse, id: string) => {
  const result = await getPool().query('SELECT data FROM sessions WHERE id = $1', [id])
  const row = result.rows[0] as SessionRow | undefined
  if (!row) {
    json(response, 404, { error: 'not found' })
    return
  }
  response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(row.data))
}

const handlePutSession = async (request: IncomingMessage, response: ServerResponse, id: string) => {
  const body = await readBody(request, response, SESSION_BODY_LIMIT)
  if (!body) {
    return
  }
  const session = parseSessionPayload(body, id)
  if (!session) {
    json(response, 400, { error: 'invalid session payload' })
    return
  }
  // 墓碑存在即拒绝重建：id 是随机生成的，同 id 复活只可能是同步协议外的异常写入
  const tombstone = await getPool().query('SELECT 1 FROM deleted_sessions WHERE id = $1', [id])
  if (tombstone.rowCount) {
    json(response, 409, { ok: false, reason: 'tombstoned' })
    return
  }
  // LWW：incoming.updatedAt >= 已存值才覆盖；等号让"重命名不改 updatedAt"的镜像也能落地
  const result = await getPool().query(
    `INSERT INTO sessions (id, updated_at, data) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET updated_at = $2, data = $3, server_updated_at = now()
     WHERE sessions.updated_at <= $2`,
    [id, session.updatedAt, JSON.stringify(session)]
  )
  json(response, 200, { ok: true, applied: result.rowCount === 1 })
}

const handleDeleteSession = async (response: ServerResponse, id: string) => {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM sessions WHERE id = $1', [id])
    await client.query(
      `INSERT INTO deleted_sessions (id) VALUES ($1)
       ON CONFLICT (id) DO UPDATE SET deleted_at = now()`,
      [id]
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    client.release()
    throw error
  }
  client.release()
  json(response, 200, { ok: true })
}

const handleGetFile = async (response: ServerResponse, id: string) => {
  const result = await getPool().query('SELECT data, content_type FROM files WHERE id = $1', [id])
  const row = result.rows[0] as { data: Buffer; content_type: string } | undefined
  if (!row) {
    json(response, 404, { error: 'not found' })
    return
  }
  response.writeHead(200, {
    'content-type': row.content_type || 'application/octet-stream',
    'cache-control': 'no-store',
  })
  response.end(row.data)
}

const handlePutFile = async (request: IncomingMessage, response: ServerResponse, id: string) => {
  const body = await readBody(request, response, FILE_BODY_LIMIT)
  if (!body) {
    return
  }
  if (body.length === 0) {
    json(response, 400, { error: 'empty file' })
    return
  }
  const contentType = String(request.headers['content-type'] ?? '').split(',', 1)[0] || 'application/octet-stream'
  await getPool().query(
    `INSERT INTO files (id, content_type, size, data) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET content_type = $2, size = $3, data = $4, server_updated_at = now()`,
    [id, contentType, body.length, body]
  )
  json(response, 200, { ok: true })
}

const routes: { method: string; pattern: RegExp; handler: RouteHandler }[] = [
  { method: 'GET', pattern: /^\/healthz$/, handler: (_req, res) => json(res, 200, { ok: true }) },
  { method: 'GET', pattern: /^\/sync$/, handler: (req, res) => void handleSync(req, res) },
  {
    method: 'GET',
    pattern: /^\/sessions\/([^/]+)$/,
    handler: (_req, res, id) => void handleGetSession(res, id),
  },
  {
    method: 'PUT',
    pattern: /^\/sessions\/([^/]+)$/,
    handler: (req, res, id) => void handlePutSession(req, res, id),
  },
  {
    method: 'DELETE',
    pattern: /^\/sessions\/([^/]+)$/,
    handler: (_req, res, id) => void handleDeleteSession(res, id),
  },
  {
    method: 'GET',
    pattern: /^\/files\/([^/]+)$/,
    handler: (_req, res, id) => void handleGetFile(res, id),
  },
  {
    method: 'PUT',
    pattern: /^\/files\/([^/]+)$/,
    handler: (req, res, id) => void handlePutFile(req, res, id),
  },
]

const extractId = (match: RegExpMatchArray) => decodeURIComponent(match[1] ?? '')

export const createApp = async (): Promise<Server> => {
  await initSchema()
  return createServer((request, response) => {
    void (async () => {
      const url = request.url ?? '/'
      // 去掉查询串再匹配路由
      const path = url.split('?', 1)[0]
      for (const route of routes) {
        if (request.method !== route.method) {
          continue
        }
        const match = path.match(route.pattern)
        if (!match) {
          continue
        }
        const id = extractId(match)
        if (match.length > 1 && !ID_PATTERN.test(id)) {
          json(response, 400, { error: 'invalid id' })
          return
        }
        route.handler(request, response, id)
        return
      }
      json(response, 404, { error: 'not found' })
    })().catch((error: unknown) => {
      console.error('[server] request failed', error)
      if (!response.headersSent) {
        json(response, 500, { error: 'internal error' })
      } else {
        response.destroy()
      }
    })
  })
}

/** 供测试与生产共用：传入端口与连接串启动 */
export const start = async (port: number, databaseUrl: string): Promise<Server> => {
  process.env.DATABASE_URL = databaseUrl
  const server = await createApp()
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

const main = async () => {
  const port = Number(process.env.PORT ?? 9111)
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    console.error('[server] DATABASE_URL is required')
    process.exit(1)
  }
  const server = await start(port, databaseUrl)
  const shutdown = () => {
    server.close(() => {
      void getPool().end().then(() => process.exit(0))
    })
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
  console.log(`[server] chat-demo persistence listening on 127.0.0.1:${port}`)
}

const isDirectRun = (): boolean => {
  const entry = process.argv[1]
  if (!entry) {
    return false
  }
  try {
    return import.meta.url === pathToFileURL(entry).href
  } catch {
    return false
  }
}

if (isDirectRun()) {
  void main()
}
