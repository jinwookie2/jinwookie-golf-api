import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import type { PrismaClient } from '@prisma/client'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

test('round creation checks signed preview origins independently of CORS', async (t) => {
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
  const second = 'https://golf-abc-team.vercel.app'
  process.env.GOLF_WEB_PREVIEW_ORIGINS = preview + ', ' + second + ',https://*.vercel.app, ,http://invalid.vercel.app'
  process.env.GOLF_WEB_PROJECT_ID = 'prj_web'
  process.env.GOLF_VERCEL_TOKEN = 'test-only'
  process.env.GOLF_VERCEL_TEAM_ID = 'team_test'
  const branch = 'golf-git-new-feature-team.vercel.app'
  const unique = 'golf-hash-team.vercel.app'
  const deployment = { projectId: 'prj_web', readyState: 'READY', target: null, url: unique, alias: [branch] }
  const original = globalThis.fetch
  const queries: string[] = []
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    const url = new URL(input.toString())
    if (url.origin === issuer) return original(input, init)
    queries.push(url.origin + url.pathname)
    if (url.origin !== 'https://api.vercel.com' || url.searchParams.get('teamId') !== 'team_test' ||
        new Headers(init.headers).get('Authorization') !== 'Bearer test-only') throw Error('Unexpected request')
    const host = url.pathname.split('/').pop()
    if (url.pathname === '/v4/aliases/' + branch)
      return Response.json({ alias: branch, projectId: 'prj_web', deploymentId: 'dpl_test' })
    if (host === branch) return new Response(null, { status: 404 })
    if (host === unique || host === 'dpl_test') return Response.json(deployment)
    if (host === 'unavailable.vercel.app') throw Error('Offline')
    if (host === 'prod.vercel.app') return Response.json({ ...deployment, url: host, target: 'production' })
    if (host === 'pending.vercel.app') return Response.json({ ...deployment, url: host, readyState: 'BUILDING' })
    return Response.json({ ...deployment, url: host, projectId: 'prj_other' })
  })
  const { rounds } = await import('./rounds.js')
  const api = rounds({
    tee: { findUnique: async () => ({}) },
    round: { create: async () => ({ id: 'test' }) },
  } as unknown as PrismaClient)

  async function start(azp: string) {
    const jwt = await new SignJWT({ azp, sid: 'sess_test' })
      .setIssuer(issuer).setSubject('user_test').setIssuedAt().setExpirationTime('1m')
      .setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey)
    return api.request('/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
      body: JSON.stringify({ courseId: 'overpeck', color: 'white', playedOn: '2026-06-01' }),
    })
  }

  const allowed = [primary, preview, second, 'https://' + branch, 'https://' + unique]
  for (const origin of [...allowed, 'https://other.vercel.app', 'https://unavailable.vercel.app',
    'https://prod.vercel.app', 'https://pending.vercel.app',
    preview + '.example.com', 'http://invalid.vercel.app', 'https://*.vercel.app', '']) {
    const trusted = allowed.includes(origin)
    assert.equal((await start(origin)).status, trusted ? 201 : 401, origin)
    const preflight = await api.request('/', { method: 'OPTIONS', headers: { Origin: origin } })
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), trusted ? origin : null)
  }
  assert.equal(queries.filter(q => q.endsWith('/' + unique)).length, 1)
  assert.ok(queries.every(q => q.startsWith('https://api.vercel.com/') && !q.endsWith('/golf-abc-team.vercel.app')))
})
