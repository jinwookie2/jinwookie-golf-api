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

  for (const origin of [primary, preview, second, 'https://other.vercel.app',
    preview + '.example.com', 'http://invalid.vercel.app', 'https://*.vercel.app', '']) {
    const trusted = [primary, preview, second].includes(origin)
    assert.equal((await start(origin)).status, trusted ? 201 : 401, origin)
    const preflight = await api.request('/', { method: 'OPTIONS', headers: { Origin: origin } })
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), trusted ? origin : null)
  }
})
