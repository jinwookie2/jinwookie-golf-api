import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { requireAuth } from './auth.js'
import type { PrismaClient } from '@prisma/client'
import { start, score } from './round-input.js'
import {
  shotTrack,
  createRound,
  listRounds,
  saveRound,
  readRound,
  deleteRound,
  patchRound,
  editScorecard,
} from './services/rounds.js'

const origin = process.env.GOLF_WEB_ORIGIN || 'https://jinwookie-golf-web.vercel.app'
export function rounds(db: PrismaClient | null) {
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
  api.post('/', async (c) => {
    const input = start.safeParse(await c.req.json().catch(() => null))
    if (!input.success)
      return c.json({ error: 'Expected courseId, color and playedOn (YYYY-MM-DD)' }, 400)
    const round = await createRound(db!, c.var.userId, input.data)
    return round ? c.json(round, 201) : c.json({ error: 'Unknown course or tee' }, 404)
  })
  api.get('/', async (c) => {
    const page = await listRounds(db!, c.var.userId, c.req.query('before'))
    // Compatibility projection for installed clients using the original index.
    if (c.req.query('sync') === '1') {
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
  api.put('/:id/finish', async (c) => {
    const result = await editScorecard(db!, c.var.userId, c.req.param('id'), { finished: true })
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json({ finished: true })
  })
  api.delete('/:id', async (c) => {
    const expected = c.req.header('If-Match')
    const status = await deleteRound(db!, c.var.userId, c.req.param('id'), expected)
    if (status === 404) return c.json({ error: 'Round not found' }, 404)
    if (status === 409) return c.json({ error: 'Round changed' }, 409)
    return c.body(null, 204)
  })
  api.get('/:id', async (c) => {
    const row = await readRound(db!, c.var.userId, c.req.param('id'))
    return row ? c.json(row) : c.json({ error: 'Round not found' }, 404)
  })
  api.put('/:id/holes/:number', async (c) => {
    const number = Number(c.req.param('number'))
    const input = score.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: input.error.issues[0].message }, 400)
    if (!Number.isInteger(number) || number < 1 || number > 18)
      return c.json({ error: 'Invalid hole' }, 400)
    const result = await editScorecard(db!, c.var.userId, c.req.param('id'), {
      number,
      score: input.data,
    })
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json({ scores: result.scores, summary: result.summary })
  })
  return api
}
