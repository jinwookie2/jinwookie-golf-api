import { legacyRequest } from './legacy.js'
import type { PrismaClient } from '@prisma/client'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { requireAuth } from './auth.js'

const club = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(40).regex(/^[^\x00-\x1f]+$/),
  carry: z.int().min(1).max(600).nullable(),
  loft: z.number().min(0).max(90).nullable(),
})

export const bagInput = z.strictObject({
  expected: z.array(club).nullable().optional(),
  clubs: z.array(club)
    .refine(rows => new Set(rows.map(c => c.id)).size === rows.length)
    .refine(rows => new Set(rows.map(c => c.name.toLowerCase())).size === rows.length),
})

export function bag(db: PrismaClient | null, requireVersions = false) {
  const api = new Hono().use('*', requireAuth)
  api.use('*', bodyLimit({ maxSize: 1024 * 1024 }))
  api.get('/', async c => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    const row = await db.bag.findUnique({ where: { owner: c.var.userId } })
    const clubs = row?.clubs ?? []
    return c.req.header('X-Golf-Account')
      ? c.json({ clubs, exists: !!row })
      : c.json({ clubs })
  })
  api.put('/', async c => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    const input = bagInput.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'Invalid bag' }, 400)
    const owner = c.var.userId
    const { clubs, expected } = input.data
    if (expected === undefined) {
      if (c.req.header('X-Golf-Account')) return c.json({ error: 'Missing bag snapshot' }, 400)
      legacyRequest('bag')
      if (requireVersions) return c.json({ error: 'Missing bag snapshot' }, 428)
      await db.bag.upsert({ where: { owner }, create: { owner, clubs }, update: { clubs } })
    } else {
      // Compare and write atomically, including a race to create the first bag.
      const result = expected === null
        ? await db.bag.createMany({ data: [{ owner, clubs }], skipDuplicates: true })
        : await db.bag.updateMany({ where: { owner, clubs: { equals: expected } }, data: { clubs } })
      if (!result.count) return c.json({ error: 'Bag changed' }, 409)
    }
    return c.json({ clubs })
  })
  return api
}
