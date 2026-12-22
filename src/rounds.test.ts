import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { PrismaClient } from '@prisma/client'

test('private scorekeeping', { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const key = await exportJWK(publicKey)
  const server = createServer((_, res) =>
    res.end(JSON.stringify({ keys: [{ ...key, kid: 'local' }] })),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const issuer = (process.env.CLERK_ISSUER = 'http://127.0.0.1:' + addr.port)
  const origin = (process.env.GOLF_WEB_ORIGIN = 'https://test.example')
  assert.equal(new URL(process.env.TEST_DATABASE_URL!).hostname, '127.0.0.1')
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  const { default: app } = await import('./index.js')
  const db = new PrismaClient()
  const sign = (sub: string, azp = origin) =>
    new SignJWT({ azp, sid: 'sess_test' })
      .setSubject(sub)
      .setIssuer(issuer)
      .setProtectedHeader({ alg: 'RS256', kid: 'local' })
      .setIssuedAt()
      .setExpirationTime('1m')
      .sign(privateKey)
  const owner = 'user_' + crypto.randomUUID()
  const token = await sign(owner)
  const other = await sign('user_other')
  const explorer = await sign(owner, 'https://jinwookie-golf-api.vercel.app')
  const request = (path: string, method = 'GET', data?: unknown, auth = token) =>
    app.request('/api/rounds' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + auth,
        Origin: origin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    })
  assert.equal((await request('', 'GET', undefined, 'bad')).status, 401)
  assert.equal(
    (await request('', 'GET', undefined, await sign(owner, 'https://wrong.example'))).status,
    401,
  )
  assert.equal((await request('', 'GET', undefined, explorer)).status, 200)
  await t.test('bag persists for its owner only', async () => {
    const clubs = Array.from({ length: 100 }, (_, i) => ({
      id: crypto.randomUUID(), name: 'Club ' + i, carry: 230, loft: 10.5,
    }))
    const read = async (jwt: string) => (await app.request('/api/bag', {
      headers: { Authorization: 'Bearer ' + jwt },
    })).json()
    const write = (rows: typeof clubs) => app.request('/api/bag', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clubs: rows }),
    })
    const headers = {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-Golf-Account': owner,
    }
    const syncRead = async () => (await app.request('/api/bag', { headers })).json()
    const syncWrite = (expected: typeof clubs | null, rows: typeof clubs) => app.request('/api/bag', {
      method: 'PUT', headers, body: JSON.stringify({ clubs: rows, expected }),
    })
    try {
      assert.deepEqual(await syncRead(), { clubs: [], exists: false })
      assert.equal((await syncWrite(null, clubs)).status, 200)
      assert.equal((await syncWrite(null, [])).status, 409)
      assert.equal((await syncWrite(clubs, [])).status, 200)
      assert.deepEqual(await syncRead(), { clubs: [], exists: true })
      assert.equal((await write(clubs)).status, 200)
      assert.equal((await syncWrite([], [])).status, 409)
      assert.deepEqual(await syncRead(), { clubs, exists: true })
      assert.equal((await write([...clubs, ...clubs])).status, 400)
      assert.deepEqual(await read(token), { clubs })
      assert.deepEqual(await read(await sign('user_' + crypto.randomUUID())), { clubs: [] })
      assert.equal((await write([])).status, 200)
      assert.deepEqual(await read(token), { clubs: [] })
    } finally {
      await db.bag.deleteMany({ where: { owner } })
    }
  })
  const created = await request('', 'POST', {
    courseId: 'rockleigh-red-white',
    color: 'white',
    playedOn: '2026-06-01',
  })
  assert.equal(created.status, 201)
  const { id } = await created.json()
  await t.test('private shot tracking, corrections and stale edits', async () => {
    const path = '/' + id + '/holes/1/shots'
    const start = { lat: 40, lng: -74, accuracyMeters: 5, at: '2026-06-01T10:00:00Z',
      club: { id: crypto.randomUUID(), name: 'Driver' } }
    const end = { ...start, lat: 40.002, club: null }
    const marks = [start, end]
    assert.equal((await request(path, 'GET', undefined, other)).status, 404)
    assert.equal((await request(path, 'PUT', { revision: 0, marks }, other)).status, 404)
    assert.deepEqual(await (await request(path)).json(), { revision: 0, marks: [], shots: [] })
    const writes = await Promise.all([0,0].map(revision => request(path, 'PUT', { revision, marks })))
    assert.deepEqual(writes.map(r => r.status).sort(), [200,409])
    const mid = { ...start, lat: 40.001, estimated: true }
    const updated = await request(path, 'PUT', { revision: 1, marks: [start, mid, end] })
    assert.equal(updated.status, 200)
    const saved = await (await request(path)).json()
    assert.equal(saved.shots.length, 2)
    assert.equal(saved.marks[1].estimated, true)
    assert.equal(saved.revision, 2)
    assert.equal(await db.score.count({ where: { roundId: id } }), 0)
  })
  t.after(async () => {
    await db.round.deleteMany({ where: { id, owner } })
    await db.$disconnect()
  })
  const path = '/' + id + '/holes/17'
  const data = {
    strokes: 6,
    drive: 'left',
    putts: 2,
    penalties: 1,
    chips: 1,
    greensideBunkerShots: 1,
    gir: false,
    girMiss: "short",
  }
  assert.equal((await request(path, 'PUT', data, other)).status, 404)
  assert.equal((await request('/' + id, 'GET', undefined, other)).status, 404)
  assert.equal((await request(path, 'PUT', { ...data, strokes: 4 })).status, 400)
  assert.equal((await request(path, 'PUT', data)).status, 200)
  const edited = await (await request(path, 'PUT', { ...data, drive: 'hit' })).json()
  assert.equal(edited.scores[0].girMiss, "short")
  assert.equal((await request(path, "PUT", { ...data, gir: true })).status, 400)
  const cleared = await (await request(path, "PUT", { ...data, drive: "hit", girMiss: undefined })).json()
  assert.equal(cleared.scores[0].girMiss, null)
  assert.equal(edited.summary.par, 5)
  assert.equal(edited.summary.strokes, 6)
  assert.equal(edited.summary.drivingAccuracy.percent, 100)
  assert.equal(edited.summary.greensideBunkerShots.total, 1)
  const par3 = '/' + id + '/holes/4'
  assert.equal((await request(par3, 'PUT', data)).status, 400)
  assert.equal((await request(par3, 'PUT', { strokes: 3, gir: true })).status, 200)
  const read = await request('/' + id)
  assert.match(read.headers.get('Cache-Control')!, /no-store/)
  const { scores, summary } = await read.json()
  assert.equal(scores.length, 2)
  assert.equal(summary.toPar, 1)
  assert.equal(summary.gir.percent, 50)
  assert.deepEqual(summary.putts, { holes: 1, total: 2 })
  assert.equal(summary.drivingAccuracy.attempts, 1)
  const finish = '/' + id + '/finish'
  assert.equal((await request(finish, 'PUT', undefined, other)).status, 404)
  assert.equal((await (await request('/' + id)).json()).finished, false)
  assert.equal((await request(finish, 'PUT')).status, 200)
  assert.equal((await request(finish, 'PUT')).status, 200)
  const history = (await (await request('')).json()).rounds[0]
  assert.equal(history.id, id)
  assert.equal(history.finished, true)
  assert.equal(history.summary.holesPlayed, 2)
  assert.equal((await (await request('/' + id)).json()).finished, true)
  assert.equal((await request('/' + id, 'DELETE', undefined, 'bad')).status, 401)
  assert.equal((await request('/' + id, 'DELETE', undefined, other)).status, 404)
  assert.equal(await db.score.count({ where: { roundId: id } }), 2)
  assert.equal((await request('/' + id, 'DELETE')).status, 204)
  assert.equal(await db.score.count({ where: { roundId: id } }), 0)
  assert.equal(await db.round.count({ where: { id } }), 0)
  assert.equal((await request('/' + id, 'DELETE')).status, 404)
  assert.equal((await request('/' + id)).status, 404)
})
