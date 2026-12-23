import { trackInput, trackView } from './shots.js'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { requireAuth } from './auth.js'
import type { PrismaClient, Score } from '@prisma/client'
import { start, score } from './round-input.js'
import { listSync, saveSync, readSync, deleteSync, lockRound } from './round-sync.js'

const origin = process.env.GOLF_WEB_ORIGIN || 'https://jinwookie-golf-web.vercel.app'
export function summarize(scores: Score[]) {
  const sum = (
    field: 'strokes' | 'par' | 'putts' | 'chips' | 'greensideBunkerShots' | 'penalties',
  ) => scores.reduce((n, s) => n + (s[field] ?? 0), 0)
  const tracked = (field: 'putts' | 'chips' | 'greensideBunkerShots' | 'penalties') => {
    const holes = scores.filter((s) => s[field] != null).length
    return { holes, total: holes ? sum(field) : null }
  }
  const rate = (values: boolean[]) => {
    const hits = values.filter(Boolean).length
    return {
      hits,
      attempts: values.length,
      percent: values.length ? Math.round((1000 * hits) / values.length) / 10 : null,
    }
  }
  return {
    holesPlayed: scores.length,
    strokes: sum('strokes'),
    par: sum('par'),
    toPar: sum('strokes') - sum('par'),
    putts: tracked('putts'),
    chips: tracked('chips'),
    greensideBunkerShots: tracked('greensideBunkerShots'),
    penalties: tracked('penalties'),
    drivingAccuracy: rate(
      scores.filter((s) => s.par > 3 && s.drive != null).map((s) => s.drive === 'hit'),
    ),
    gir: rate(scores.flatMap((s) => (s.gir == null ? [] : [s.gir]))),
  }
}

const fields = {
  id: true,
  courseId: true,
  color: true,
  playedOn: true,
  finished: true,
  scores: { orderBy: { number: 'asc' } },
} as const

export function rounds(db: PrismaClient | null) {
  const api = new Hono().use('*', cors({
    origin,
    allowHeaders: ['Authorization', 'Content-Type'],
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
  })).use('*', requireAuth)
  api.use('*', async (c, next) => {
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    await next()
  })
  // A snapshot is bounded separately from the web's single-hole endpoints.
  api.put('/:id', bodyLimit({ maxSize: 512 * 1024 }), async c => {
    const result = await saveSync(db!, c.var.userId, c.req.param('id'), await c.req.json().catch(() => null))
    if ('error' in result) return c.json({ error: result.error }, result.status)
    return c.json(result)
  })
  api.use('*', bodyLimit({ maxSize: 8192 }))
  const trackPath = '/:id/holes/:number/shots'
  api.on(['GET', 'PUT'], trackPath, async c => {
    const number = Number(c.req.param('number'))
    if (!Number.isInteger(number) || number < 1 || number > 18)
      return c.json({ error: 'Invalid hole' }, 400)
    const roundId = c.req.param('id')
    const owner = c.var.userId
    const key = { roundId, number }
    const where = { roundId_number: key }
    const round = await db!.round.findFirst({
      where: { id: roundId, owner, tee: { distances: { some: { number } } } },
      select: { finished: true },
    })
    if (!round) return c.json({ error: 'Hole not found' }, 404)
    if (c.req.method === 'GET')
      return c.json(trackView(await db!.shotTrack.findUnique({ where })))
    if (round.finished) return c.json({ error: 'Round finished' }, 409)
    const input = trackInput.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'Invalid shot track' }, 400)
    const { revision, marks } = input.data
    const result = await db!.$transaction(async tx => {
      // Serialize against round completion and concurrent first writes.
      const locked = await tx.$queryRaw`SELECT id FROM "Round" WHERE id = ${roundId}
        AND owner = ${owner} AND NOT finished FOR UPDATE` as unknown[]
      if (!locked.length) return null
      const current = await tx.shotTrack.findUnique({ where })
      if ((current?.revision ?? 0) !== revision) return null
      return tx.shotTrack.upsert({
        where, create: { ...key, marks }, update: { marks, revision: { increment: 1 } },
      })
    })
    if (!result) return c.json({ error: 'Round or shots changed, reload before editing' }, 409)
    return c.json(trackView(result))
  })
  api.post('/', async (c) => {
    const input = start.safeParse(await c.req.json().catch(() => null))
    if (!input.success)
      return c.json({ error: 'Expected courseId, color and playedOn (YYYY-MM-DD)' }, 400)
    const { courseId, color, playedOn } = input.data
    const tee = await db!.tee.findUnique({ where: { courseId_color: { courseId, color } } })
    if (!tee) return c.json({ error: 'Unknown course or tee' }, 404)
    const round = await db!.round.create({
      data: { owner: c.var.userId, courseId, color, playedOn: new Date(playedOn) },
      select: fields,
    })
    return c.json({ ...round, summary: summarize([]) }, 201)
  })
  api.get('/', async (c) => {
    const cursor = c.req.query('before')
    if (c.req.query('sync') === '1') return c.json(await listSync(db!, c.var.userId, cursor))
    const rows = await db!.round.findMany({
      where: { owner: c.var.userId, ...(cursor ? { id: { lt: cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: 51,
      select: fields,
    })
    return c.json({
      rounds: rows
        .slice(0, 50)
        .map(({ scores, ...round }) => ({ ...round, summary: summarize(scores) })),
      before: rows.length > 50 ? rows[49].id : null,
    })
  })
  api.put('/:id/finish', async (c) => {
    const { count } = await db!.round.updateMany({
      where: { id: c.req.param('id'), owner: c.var.userId },
      data: { finished: true },
    })
    if (!count) return c.json({ error: 'Round not found' }, 404)
    return c.json({ finished: true })
  })
  api.delete('/:id', async (c) => {
    const expected = c.req.header('If-Match')
    if (expected !== undefined) {
      const result = await deleteSync(db!, c.var.userId, c.req.param('id'), expected)
      return result ? c.body(null, 204) : c.json({ error: 'Round changed' }, 409)
    }
    // The Score foreign key cascades deletion in the same transaction.
    const { count } = await db!.round.deleteMany({
      where: { id: c.req.param('id'), owner: c.var.userId },
    })
    if (!count) return c.json({ error: 'Round not found' }, 404)
    return c.body(null, 204)
  })
  api.get('/:id', async (c) => {
    if (c.req.query('sync') === '1') {
      const round = await readSync(db!, c.var.userId, c.req.param('id'))
      return round ? c.json(round) : c.json({ error: 'Round not found' }, 404)
    }
    const row = await db!.round.findFirst({
      where: { owner: c.var.userId, id: c.req.param('id') },
      select: fields,
    })
    return row
      ? c.json({ ...row, summary: summarize(row.scores) })
      : c.json({ error: 'Round not found' }, 404)
  })
  api.put('/:id/holes/:number', async (c) => {
    const number = Number(c.req.param('number'))
    const input = score.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: input.error.issues[0].message }, 400)
    if (!Number.isInteger(number) || number < 1 || number > 18)
      return c.json({ error: 'Invalid hole' }, 400)
    const round = await db!.round.findFirst({
      where: { owner: c.var.userId, id: c.req.param('id') },
    })
    if (!round) return c.json({ error: 'Round not found' }, 404)
    const key = { courseId: round.courseId, color: round.color, number }
    const hole = await db!.teeHole.findUnique({
      where: { courseId_color_number: key },
      include: { hole: true },
    })
    if (!hole) return c.json({ error: 'Unknown hole' }, 404)
    const par = hole.parOverride ?? hole.hole.par
    if (par <= 3 && input.data.drive != null) return c.json({ error: 'Omit drive on par 3s' }, 400)
    const roundId = round.id
    const scores = await db!.$transaction(async tx => {
      // Serialize writes from the web with compare-and-set snapshot updates.
      if (!await lockRound(tx, c.var.userId, roundId)) return null
      await tx.score.upsert({
        where: { roundId_number: { roundId, number } },
        create: { roundId, number, par, ...input.data },
        update: input.data,
      })
      return tx.score.findMany({ where: { roundId }, orderBy: { number: 'asc' } })
    })
    if (!scores) return c.json({ error: 'Round not found' }, 404)
    return c.json({ scores, summary: summarize(scores) })
  })
  return api
}
