import { Hono } from 'hono'
import type { PrismaClient } from '@prisma/client'
import { start, score } from '../schemas/rounds.js'
import { createRound, editScorecard } from '../services/rounds.js'

type Operation = 'compact-history' | 'create' | 'finish' | 'hole' | 'unconditional-delete' | 'bag'

// Fixed labels only. Never log request bodies, session details or resource IDs.
export function legacyRequest(operation: Operation) {
  console.info('golf.legacy', operation)
}

export function legacyRounds(db: PrismaClient, requireVersions: boolean) {
  const api = new Hono<{ Variables: { userId: string } }>()
  api.post('/', async (c) => {
    legacyRequest('create')
    if (requireVersions) return c.json({ error: 'Use PUT /api/rounds/{id}' }, 410)
    const input = start.safeParse(await c.req.json().catch(() => null))
    if (!input.success)
      return c.json({ error: 'Expected courseId, color and playedOn (YYYY-MM-DD)' }, 400)
    const round = await createRound(db, c.var.userId, input.data)
    return round ? c.json(round, 201) : c.json({ error: 'Unknown course or tee' }, 404)
  })
  api.put('/:id/finish', async (c) => {
    legacyRequest('finish')
    if (requireVersions) return c.json({ error: 'Use PATCH /api/rounds/{id}' }, 410)
    const result = await editScorecard(db, c.var.userId, c.req.param('id'), { finished: true })
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json({ finished: true })
  })
  api.put('/:id/holes/:number', async (c) => {
    legacyRequest('hole')
    if (requireVersions) return c.json({ error: 'Use PATCH /api/rounds/{id}' }, 410)
    const number = Number(c.req.param('number'))
    const input = score.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: input.error.issues[0].message }, 400)
    if (!Number.isInteger(number) || number < 1 || number > 18)
      return c.json({ error: 'Invalid hole' }, 400)
    const result = await editScorecard(db, c.var.userId, c.req.param('id'), {
      number,
      score: input.data,
    })
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json({ scores: result.scores, summary: result.summary })
  })
  return api
}
