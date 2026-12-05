import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

/**
 * 集成测试：直接驱动编译产物（先 pnpm build），需要本机 PostgreSQL。
 * 运行：DATABASE_URL=postgres://chatdemo:…@127.0.0.1:5432/chatdemo_test pnpm test
 * 未提供 DATABASE_URL 时整体跳过（CI 环境无 PG）。
 */

const databaseUrl = process.env.DATABASE_URL ?? null
const mod = databaseUrl ? await import('../dist/index.js') : null
const dbMod = databaseUrl ? await import('../dist/db.js') : null

const baseUrl = () => `http://127.0.0.1:${port}`
let port = 0
let server = null

before(async () => {
  if (!mod) {
    return
  }
  server = await mod.start(0, databaseUrl)
  port = server.address().port
  await dbMod.getPool().query('TRUNCATE sessions, deleted_sessions, files')
})

after(async () => {
  if (server) {
    await dbMod.getPool().end()
    server.close()
  }
})

const session = (id, updatedAt, title = '') => ({
  id,
  title,
  createdAt: updatedAt - 1000,
  updatedAt,
  messages: [],
})

// Node 22 无 describe.skipIf，手动守卫：无 DATABASE_URL 时整组跳过
if (!databaseUrl) {
  it('persistence api (skipped: DATABASE_URL not set)', { skip: true }, () => {})
} else
describe('persistence api', () => {
  it('healthz responds ok', async () => {
    const res = await fetch(`${baseUrl()}/healthz`)
    assert.equal(res.status, 200)
    assert.equal((await res.json()).ok, true)
  })

  it('puts and gets a session round-trip', async () => {
    const doc = session('11111111-1111-4111-8111-111111111111', 1000, 'hello')
    const put = await fetch(`${baseUrl()}/sessions/${doc.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(doc),
    })
    assert.equal(put.status, 200)
    assert.equal((await put.json()).applied, true)

    const got = await fetch(`${baseUrl()}/sessions/${doc.id}`)
    assert.equal(got.status, 200)
    assert.deepEqual(await got.json(), doc)
  })

  it('rejects payload with mismatched id', async () => {
    const res = await fetch(`${baseUrl()}/sessions/22222222-2222-4222-8222-222222222222`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(session('other-id', 1)),
    })
    assert.equal(res.status, 400)
  })

  it('applies LWW: older incoming update is kept out', async () => {
    const id = '33333333-3333-4333-8333-333333333333'
    await fetch(`${baseUrl()}/sessions/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(session(id, 2000, 'newer')),
    })
    const stale = await fetch(`${baseUrl()}/sessions/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(session(id, 1000, 'older')),
    })
    assert.equal((await stale.json()).applied, false)
    const got = await (await fetch(`${baseUrl()}/sessions/${id}`)).json()
    assert.equal(got.title, 'newer')
  })

  it('delete creates tombstone and blocks resurrection', async () => {
    const id = '44444444-4444-4444-8444-444444444444'
    await fetch(`${baseUrl()}/sessions/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(session(id, 3000)),
    })
    const del = await fetch(`${baseUrl()}/sessions/${id}`, { method: 'DELETE' })
    assert.equal(del.status, 200)
    assert.equal((await fetch(`${baseUrl()}/sessions/${id}`)).status, 404)

    const resurrect = await fetch(`${baseUrl()}/sessions/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(session(id, 4000)),
    })
    assert.equal(resurrect.status, 409)

    const sync = await (await fetch(`${baseUrl()}/sync`)).json()
    assert.ok(sync.deleted.includes(id))
  })

  it('sync lists sessions and tombstones', async () => {
    const sync = await (await fetch(`${baseUrl()}/sync`)).json()
    const ids = sync.sessions.map((s) => s.id)
    assert.ok(ids.includes('11111111-1111-4111-8111-111111111111'))
    assert.ok(sync.sessions.every((s) => typeof s.updatedAt === 'number'))
  })

  it('files round-trip bytes and content type', async () => {
    const id = 'file-5555'
    const bytes = new Uint8Array([1, 2, 3, 4, 5])
    const put = await fetch(`${baseUrl()}/files/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'image/png' },
      body: bytes,
    })
    assert.equal(put.status, 200)

    const got = await fetch(`${baseUrl()}/files/${id}`)
    assert.equal(got.status, 200)
    assert.equal(got.headers.get('content-type'), 'image/png')
    assert.deepEqual(new Uint8Array(await got.arrayBuffer()), bytes)

    assert.equal((await fetch(`${baseUrl()}/files/missing`)).status, 404)
  })

  it('unknown routes and invalid ids are rejected', async () => {
    assert.equal((await fetch(`${baseUrl()}/nope`)).status, 404)
    assert.equal((await fetch(`${baseUrl()}/sessions/bad%20id`)).status, 400)
  })
})
