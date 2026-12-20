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
  clubs: z.array(club).max(14)
    .refine(rows => new Set(rows.map(c => c.id)).size === rows.length)
    .refine(rows => new Set(rows.map(c => c.name.toLowerCase())).size === rows.length),
})

export function bag(db: PrismaClient | null) {
  const api = new Hono().use('*', requireAuth)
  api.use('*', bodyLimit({ maxSize: 8192 }))
  api.get('/', async c => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    const row = await db.bag.findUnique({ where: { owner: c.var.userId } })
    return c.json({ clubs: row?.clubs ?? [] })
  })
  api.put('/', async c => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    const input = bagInput.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'Invalid bag' }, 400)
    const owner = c.var.userId
    const { clubs } = input.data
    await db.bag.upsert({ where: { owner }, create: { owner, clubs }, update: { clubs } })
    return c.json({ clubs })
  })
  return api
}
