import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { requireAuth } from '../middleware/auth.js'
import type { PrismaClient } from '@prisma/client'
import { legacyRounds, legacyRequest } from './legacy.js'
import { shotTrack } from '../services/shots.js'
import {
  listRounds,
  saveRound,
  readRound,
  deleteRound,
  patchRound,
} from '../services/rounds.js'

const origin = process.env.GOLF_WEB_ORIGIN || 'https://jinwookie-golf-web.vercel.app'
export function rounds(db: PrismaClient | null, requireVersions = false) {
  const api = new Hono()
    .use(
      '*',
      cors({
        origin,
        allowHeaders: ['Authorization', 'Content-Type', 'If-Match'],
        allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      }),
    )
    .use('*', requireAuth)
  api.use('*', async (c, next) => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    await next()
  })
  // A snapshot is bounded separately from single-hole edits.
  api.put('/:id', bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
    const result = await saveRound(
      db!,
      c.var.userId,
      c.req.param('id'),
      await c.req.json().catch(() => null),
    )
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json(result)
  })
  api.use('*', bodyLimit({ maxSize: 8192 }))
  // Mount after authentication, database availability and the small body limit.
  api.route('/', legacyRounds(db!, requireVersions))
  const trackPath = '/:id/holes/:number/shots'
  api.on(['GET', 'PUT'], trackPath, async (c) => {
    const number = Number(c.req.param('number'))
    if (!Number.isInteger(number) || number < 1 || number > 18)
      return c.json({ error: 'Invalid hole' }, 400)
    const roundId = c.req.param('id')
    const owner = c.var.userId
    const result = await shotTrack(
      db!,
      owner,
      roundId,
      number,
      c.req.method === 'GET' ? undefined : () => c.req.json().catch(() => null),
    )
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json(result)
  })
  api.get('/', async (c) => {
    const page = await listRounds(db!, c.var.userId, c.req.query('before'))
    // Compatibility projection for installed clients using the original index.
    if (c.req.query('sync') === '1') {
      legacyRequest('compact-history')
      const rounds = page.rounds.map(({ id, version }) => ({ id, version }))
      return c.json({ rounds, before: page.before })
    }
    return c.json(page)
  })
  api.patch('/:id', async (c) => {
    const result = await patchRound(
      db!,
      c.var.userId,
      c.req.param('id'),
      await c.req.json().catch(() => null),
    )
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json(result)
  })
  api.delete('/:id', async (c) => {
    const expected = c.req.header('If-Match')
    if (expected === undefined) {
      legacyRequest('unconditional-delete')
      if (requireVersions) return c.json({ error: 'If-Match required' }, 428)
    }
    const status = await deleteRound(db!, c.var.userId, c.req.param('id'), expected)
    if (status === 404) return c.json({ error: 'Round not found' }, 404)
    if (status === 409) return c.json({ error: 'Round changed' }, 409)
    return c.body(null, 204)
  })
  api.get('/:id', async (c) => {
    const row = await readRound(db!, c.var.userId, c.req.param('id'))
    return row ? c.json(row) : c.json({ error: 'Round not found' }, 404)
  })
  return api
}
