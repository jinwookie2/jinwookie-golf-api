import { Hono } from 'hono'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import type { PrismaClient } from '@prisma/client'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

test('trusted server requests still require a valid Clerk session', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const key = await exportJWK(publicKey)
  const server = createServer((_, res) => res.end(JSON.stringify({ keys: [{ ...key, kid: 'test' }] })))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const issuer = process.env.CLERK_ISSUER = 'http://127.0.0.1:' + addr.port
  const primary = process.env.GOLF_WEB_ORIGIN = 'https://golf.example'
  const preview = 'https://golf-git-round-screen-team.vercel.app'
  const secret = randomBytes(32).toString('hex')
  const { rounds } = await import('./routes/rounds.js')
  const api = rounds({
    tee: { findUnique: async () => ({}) },
    round: { create: async ({ data }: { data: { owner: string } }) => ({ ...data, id: 'test' }) },
  } as unknown as PrismaClient)

  const sign = (azp: string | undefined, sts = 'active') =>
    new SignJWT({ azp, sid: 'sess_test', sts })
      .setIssuer(issuer).setSubject('user_test').setIssuedAt().setExpirationTime('1m')
      .setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey)

  const start = (token: string, key?: string, extra: Record<string, string> = {}) => api.request('/', {
    method: 'POST',
    headers: {
      ...extra,
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...(key && { 'X-Golf-Internal-Secret': key }),
    },
    body: JSON.stringify({ courseId: 'overpeck', color: 'white', playedOn: '2026-06-01' }),
  })

  const { bag } = await import('./routes/bag.js')
  const bags = bag({ bag: {
    findUnique: async () => null,
    createMany: async () => ({ count: 1 }),
    updateMany: async () => ({ count: 0 }),
  } } as unknown as PrismaClient)
  const native = await sign(undefined)
  const auth = { Authorization: 'Bearer ' + native, 'X-Golf-Account': 'user_test' }
  assert.equal((await start(native)).status, 401)
  const round = await start(native, undefined, auth)
  assert.equal(round.status, 201)
  assert.equal((await round.json()).owner, 'user_test')
  assert.equal((await bags.request('/', { headers: auth })).status, 200)
  for (const headers of [
    { ...auth, Origin: primary },
    { ...auth, 'X-Golf-Account': 'user_other' },
    { ...auth, Authorization: 'Bearer ' + await sign(preview) },
    { ...auth, Authorization: 'Bearer ' + await sign(undefined, 'pending') },
  ]) {
    assert.equal((await bags.request('/', { headers })).status, 401)
    assert.equal((await start(headers.Authorization.slice(7), undefined, headers)).status, 401)
  }
  const put = (expected: unknown) => bags.request('/', {
    method: 'PUT', headers: auth, body: JSON.stringify({ clubs: [], expected }),
  })
  assert.equal((await put(undefined)).status, 400)
  assert.equal((await put(null)).status, 200)
  assert.equal((await put([])).status, 409)

  const jwt = await sign(preview)
  delete process.env.GOLF_INTERNAL_API_SECRET
  assert.equal((await start(jwt, secret)).status, 401)
  assert.equal((await start(await sign(primary))).status, 201)
  process.env.GOLF_INTERNAL_API_SECRET = secret
  assert.equal((await start(jwt)).status, 401)
  assert.equal((await start(jwt, 'x'.repeat(secret.length))).status, 401)
  assert.equal((await start('bad', secret)).status, 401)
  assert.equal((await start(await sign(preview, 'pending'), secret)).status, 401)
  assert.equal((await start(await sign(''), secret)).status, 401)
  const response = await start(jwt, secret)
  assert.equal(response.status, 201)
  assert.equal((await response.json()).owner, 'user_test')
  const preflight = await api.request('/', { method: 'OPTIONS', headers: { Origin: preview } })
  assert.notEqual(preflight.headers.get('Access-Control-Allow-Origin'), preview)

  const { requireAuth } = await import('./middleware/auth.js')
  const profile = new Hono().get('/me', requireAuth, c => c.json({ id: c.var.userId }))
  const headers = { 'X-Golf-Internal-Secret': secret }
  const denied = await profile.request('/me', { headers })
  assert.equal(denied.status, 401)
  assert.equal(denied.headers.get('Cache-Control'), 'private, no-store')
  const allowed = await profile.request('/me', {
    headers: { ...headers, Authorization: 'Bearer ' + jwt },
  })
  assert.equal(allowed.status, 200)
  assert.deepEqual(await allowed.json(), { id: 'user_test' })
  assert.equal(allowed.headers.get('Cache-Control'), 'private, no-store')
})
