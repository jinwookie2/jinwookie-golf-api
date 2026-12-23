import { legacyRequest } from './legacy.js'
import type { PrismaClient } from '@prisma/client'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { bagInput } from '../schemas/bag.js'
import { readBag, saveBag } from '../services/bag.js'
import { requireAuth } from '../middleware/auth.js'

export function bag(db: PrismaClient | null, requireVersions = false) {
  const api = new Hono().use('*', requireAuth)
  api.use('*', bodyLimit({ maxSize: 1024 * 1024 }))
  api.get('/', async (c) => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    const snapshot = await readBag(db, c.var.userId)
    return c.req.header('X-Golf-Account') ? c.json(snapshot) : c.json({ clubs: snapshot.clubs })
  })
  api.put('/', async (c) => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    const input = bagInput.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'Invalid bag' }, 400)
    const owner = c.var.userId
    const { clubs, expected } = input.data
    if (expected === undefined) {
      if (c.req.header('X-Golf-Account')) return c.json({ error: 'Missing bag snapshot' }, 400)
      legacyRequest('bag')
      if (requireVersions) return c.json({ error: 'Missing bag snapshot' }, 428)
    }
    if (!(await saveBag(db, owner, input.data))) return c.json({ error: 'Bag changed' }, 409)
    return c.json({ clubs })
  })
  return api
}
