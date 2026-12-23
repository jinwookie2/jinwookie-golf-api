import { golfClient, newRoundId } from '../client/golf.js'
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
    const write = (rows: typeof clubs, expected: typeof clubs) => app.request('/api/bag', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clubs: rows, expected }),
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
      assert.equal((await write(clubs, [])).status, 200)
      assert.equal((await syncWrite([], [])).status, 409)
      assert.deepEqual(await syncRead(), { clubs, exists: true })
      assert.equal((await write([...clubs, ...clubs], clubs)).status, 400)
      assert.deepEqual(await read(token), { clubs, exists: true })
      assert.deepEqual(await read(await sign('user_' + crypto.randomUUID())), { clubs: [], exists: false })
      assert.equal((await write([], clubs)).status, 200)
      assert.deepEqual(await read(token), { clubs: [], exists: true })
    } finally {
      await db.bag.deleteMany({ where: { owner } })
    }
  })
  await t.test('retired routes and missing preconditions cannot mutate data', async () => {
    const { rounds } = await import('./routes/rounds.js')
    const { bag } = await import('./routes/bag.js')
    const strict = rounds(db)
    const bags = bag(db)
    const id = newRoundId(() => crypto.randomUUID())
    const path = '/' + id
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
    const write = (url: string, method: string, body?: unknown) =>
      strict.request(url, { method, headers, body: JSON.stringify(body) })
    const input = { courseId: 'overpeck', color: 'white', playedOn: '2026-06-02' }
    try {
      assert.equal((await strict.request('/', { method: 'POST' })).status, 401)
      assert.equal((await write('/', 'POST', input)).status, 404)
      const created = await write(path, 'PUT', {
        ...input, expected: null, scores: [], tracks: [], finished: false,
      })
      assert.equal(created.status, 200)
      const initial = await created.json()
      assert.equal((await write(path + '/finish', 'PUT')).status, 404)
      assert.equal((await write(path + '/holes/1', 'PUT', { strokes: 4 })).status, 404)
      assert.equal((await write(path, 'DELETE')).status, 428)
      const updated = await write(path, 'PATCH', {
        expected: initial.scoreVersion, change: { number: 1, score: { strokes: 4 } },
      })
      assert.equal(updated.status, 200)
      const { version } = await updated.json()
      const removed = await strict.request(path, {
        method: 'DELETE', headers: { ...headers, 'If-Match': '"' + version + '"' },
      })
      assert.equal(removed.status, 204)
      const save = (body: unknown) =>
        bags.request('/', { method: 'PUT', headers, body: JSON.stringify(body) })
      assert.equal((await save({ clubs: [] })).status, 400)
      assert.equal((await save({ clubs: [], expected: null })).status, 200)
    } finally {
      await db.round.deleteMany({ where: { owner, id } })
      await db.bag.deleteMany({ where: { owner } })
    }
  })
  await t.test('shared reads and conditional edits across clients', async () => {
    const id = newRoundId(() => crypto.randomUUID())
    const { rounds } = golfClient(async (url, options) => app.request(url, {
      method: options.method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type':'application/json',
        ...(options.ifMatch ? { 'If-Match': options.ifMatch } : {}) },
      body: JSON.stringify(options.body),
    }))
    const path = '/' + id
    const input = { courseId: 'overpeck', color: 'white', playedOn: '2026-06-02',
      finished: false, scores: [], tracks: [] }
    try {
      const initial = await (await rounds.save(id,null,input)).json()
      assert.equal(initial.version.length, 64)
      const list = await (await rounds.list()).json()
      assert.equal(list.rounds[0].version, initial.version)
      assert.equal(list.rounds[0].summary.holesPlayed, 0)
      const change = { number: 1, score: { strokes: 4 } }
      const patch = { expected: initial.scoreVersion, change }
      assert.equal((await request(path, 'PATCH', { change })).status, 400)
      assert.equal((await request(path, 'PATCH', patch, other)).status, 404)
      const shots = await request(path + '/holes/1/shots', 'PUT', { revision: 0, marks: [] })
      assert.equal(shots.status, 200)
      const writes = await Promise.all([request(path,'PATCH',patch), request(path,'PATCH',patch)])
      assert.deepEqual(writes.map(r=>r.status).sort(), [200,409])
      const current = await (await rounds.get(id)).json()
      assert.equal(current.summary.strokes, 4)
      assert.equal(current.data.scores[0].score.strokes, 4)
      assert.notEqual(current.version, initial.version)
      assert.equal((await request(path,'PUT',{...input, expected: initial.version})).status,409)
      assert.equal((await rounds.patch(id,current.scoreVersion,{finished:true})).status,200)
      assert.equal((await (await request(path)).json()).data.finished,true)
      assert.equal((await rounds.remove(id,current.version)).status,409)
      const latest=await (await rounds.get(id)).json()
      assert.equal((await rounds.remove(id,latest.version)).status,204)
    } finally {
      await db.round.deleteMany({ where: { owner, id } })
    }
  })
  await t.test('conditional sync, stale web edits, retry and round isolation', async () => {
    const id = crypto.randomUUID()
    const path = '/' + id
    const mark = {
      lat: 40, lng: -74, accuracyMeters: 6, at: '2026-06-01T10:00:00Z',
      club: { name: 'Driver', id: crypto.randomUUID() },
    }
    const data = {
      courseId: 'overpeck', color: 'white', playedOn: '2026-06-01', finished: false,
      scores: [{ number: 1, score: { strokes: 5, chips: 0, gir: false, girMiss: 'long' } }],
      tracks: [{ number: 1, marks: [mark] }],
    }
    const put = (expected: string | null, changes = {}, auth = token) =>
      request(path, 'PUT', { ...data, ...changes, expected }, auth)
    const fetch = async () => (await request(path)).json()
    try {
      assert.equal((await put(null, { tracks: [{ number: 19, marks: [mark] }] })).status, 400)
      assert.equal((await put(null, { scores: [{ number: 3, score: { strokes: 4, drive: 'hit' } }] })).status, 400)
      assert.equal((await put(null, { steps: 3000 })).status, 400)
      assert.equal((await put(null, { walk: [] })).status, 400)
      const created = await put(null)
      assert.equal(created.status, 200)
      assert.equal((await put(null)).status, 409)
      assert.equal((await put(null, {}, other)).status, 409)
      const initial = await created.json()
      assert.equal(initial.tee.pars.length, 18)
      assert.equal(initial.data.scores[0].score.chips, 0)
      assert.equal(initial.data.tracks[0].marks[0].club.id, mark.club.id)
      assert.equal((await request(path, 'GET', undefined, other)).status, 404)
      assert.equal((await put(initial.version, {}, other)).status, 409)
      const page = await (await request('?sync=1')).json()
      assert.deepEqual(page, await (await request('')).json())
      assert.equal(page.rounds[0].version, initial.version)
      assert.equal((await (await request(path)).json()).scores[0].girMiss, 'long')
      const shots = path + '/holes/1/shots'
      const saved = await (await request(shots)).json()
      assert.equal(saved.revision, 1)
      assert.equal((await request(path, 'PATCH', { expected: initial.scoreVersion, change: { number: 2, score: { strokes: 4 } } })).status, 200)
      assert.equal((await put(initial.version)).status, 409)
      const afterScore = await fetch()
      assert.equal((await request(shots, 'PUT', { revision: 1, marks: [] })).status, 200)
      assert.equal((await put(afterScore.version)).status, 409)
      const current = await fetch()
      const edits = await Promise.all([put(current.version), put(current.version)])
      assert.deepEqual(edits.map(r => r.status).sort(), [200, 409])
      const synced = await fetch()
      assert.equal((await put(synced.version, { scores: [], finished: true })).status, 200)
      const done = await fetch()
      assert.equal(done.data.scores.length, 0)
      assert.equal((await put(done.version)).status, 409)
      assert.equal((await put(done.version, { tracks: [], scores: [], finished: true })).status, 200)
      assert.equal((await (await request(shots)).json()).revision, 4)
      const remove = (v: string) => app.request('/api/rounds' + path, {
        method: 'DELETE', headers: { Authorization: 'Bearer ' + token, 'If-Match': '"' + v + '"' },
      })
      assert.equal((await remove(done.version)).status, 409)
      const { version } = await fetch()
      assert.equal((await remove(version)).status, 204)
      assert.equal((await remove(version)).status, 204)
      assert.equal((await put(version)).status, 409)
    } finally {
      await db.round.deleteMany({ where: { owner, id } })
    }
  })
  const created = await request('/' + crypto.randomUUID(), 'PUT', {
    expected: null, scores: [], tracks: [], finished: false,
    courseId: 'rockleigh-red-white',
    color: 'white',
    playedOn: '2026-06-01',
  })
  assert.equal(created.status, 200)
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
  const path = '/' + id
  async function patch(change: unknown, jwt = token) {
    const { scoreVersion } = await (await request(path)).json()
    return request(path, 'PATCH', { expected: scoreVersion, change }, jwt)
  }
  const saveHole = (score: unknown, number = 17, jwt = token) => patch({ number, score }, jwt)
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
  assert.equal((await saveHole(data, 17, other)).status, 404)
  assert.equal((await request('/' + id, 'GET', undefined, other)).status, 404)
  assert.equal((await saveHole({ ...data, strokes: 4 })).status, 400)
  assert.equal((await saveHole(data)).status, 200)
  const edited = await (await saveHole({ ...data, drive: 'hit' })).json()
  assert.equal(edited.scores[0].girMiss, "short")
  assert.equal((await saveHole({ ...data, gir: true })).status, 400)
  const cleared = await (await saveHole({ ...data, drive: "hit", girMiss: undefined })).json()
  assert.equal(cleared.scores[0].girMiss, null)
  assert.equal(edited.summary.par, 5)
  assert.equal(edited.summary.strokes, 6)
  assert.equal(edited.summary.drivingAccuracy.percent, 100)
  assert.equal(edited.summary.greensideBunkerShots.total, 1)
  assert.equal((await saveHole(data, 4)).status, 400)
  assert.equal((await saveHole({ strokes: 3, gir: true }, 4)).status, 200)
  const read = await request('/' + id)
  assert.match(read.headers.get('Cache-Control')!, /no-store/)
  const { scores, summary } = await read.json()
  assert.equal(scores.length, 2)
  assert.equal(summary.toPar, 1)
  assert.equal(summary.gir.percent, 50)
  assert.deepEqual(summary.putts, { holes: 1, total: 2 })
  assert.equal(summary.drivingAccuracy.attempts, 1)
  assert.equal((await patch({ finished: true }, other)).status, 404)
  assert.equal((await (await request('/' + id)).json()).finished, false)
  assert.equal((await patch({ finished: true })).status, 200)
  assert.equal((await patch({ finished: true })).status, 200)
  const history = (await (await request('')).json()).rounds[0]
  assert.equal(history.id, id)
  assert.equal(history.finished, true)
  assert.equal(history.summary.holesPlayed, 2)
  assert.equal((await (await request('/' + id)).json()).finished, true)
  assert.equal((await request('/' + id, 'DELETE', undefined, 'bad')).status, 401)
  const remove = (jwt = token) => app.request('/api/rounds/' + id, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + jwt, 'If-Match': '"' + history.version + '"' },
  })
  assert.equal((await remove(other)).status, 204)
  assert.equal(await db.score.count({ where: { roundId: id } }), 2)
  assert.equal((await remove()).status, 204)
  assert.equal(await db.score.count({ where: { roundId: id } }), 0)
  assert.equal(await db.round.count({ where: { id } }), 0)
  assert.equal((await remove()).status, 204)
  assert.equal((await request('/' + id)).status, 404)
})
