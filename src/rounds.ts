import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { PrismaClient, Score } from '@prisma/client'
import { z } from 'zod'

const origin = process.env.GOLF_WEB_ORIGIN || 'https://jinwookie-golf-web.vercel.app'
import { issuer, parties } from './clerk.js'
const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer))

function trustedServer(value?: string) {
  const secret = process.env.GOLF_INTERNAL_API_SECRET
  if (!secret || secret.length < 32 || !value) return false
  const expected = Buffer.from(secret)
  const actual = Buffer.from(value)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

async function authenticate(token: string, serverSecret?: string) {
  const { payload } = await jwtVerify(token, keys, {
    issuer,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'sub', 'sid', 'azp', 'iat'],
  })
  if (
    typeof payload.azp !== 'string' || !payload.azp ||
    (!parties.has(payload.azp) && !trustedServer(serverSecret)) ||
    payload.sts === 'pending' ||
    typeof payload.sid !== 'string' ||
    !payload.sid.startsWith('sess_') ||
    typeof payload.sub !== 'string' ||
    !payload.sub.startsWith('user_')
  )
    return null
  return payload.sub
}

const start = z.strictObject({
  courseId: z.string().min(1).max(100),
  color: z.string().min(1).max(30).toLowerCase(),
  playedOn: z.iso.date(),
})
const count = z.int().min(0).max(99).nullish().default(null)
const score = z
  .strictObject({
    strokes: z.int().min(1).max(99),
    drive: z.enum(['hit', 'left', 'right', 'short', 'long', 'miss']).nullish().default(null),
    gir: z.boolean().nullish().default(null),
    putts: count,
    chips: count,
    greensideBunkerShots: count,
    penalties: count,
  })
  .refine(
    (s) =>
      (s.putts ?? 0) + (s.chips ?? 0) + (s.greensideBunkerShots ?? 0) + (s.penalties ?? 0) <
      s.strokes,
    'Include at least one tee shot in strokes',
  )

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
  scores: { orderBy: { number: 'asc' } },
} as const

export function rounds(db: PrismaClient | null, verify = authenticate) {
  const api = new Hono<{ Variables: { owner: string } }>()
  api.use(
    '*',
    cors({
      origin,
      allowHeaders: ['Authorization', 'Content-Type'],
      allowMethods: ['GET', 'POST', 'PUT'],
    }),
  )
  api.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
    const owner = token && (await verify(token, c.req.header('X-Golf-Internal-Secret')).catch(() => null))
    if (!owner) return c.json({ error: 'Sign in required' }, 401)
    if (!db) return c.json({ error: 'Database unavailable' }, 503)
    c.set('owner', owner)
    await next()
  })
  api.use('*', bodyLimit({ maxSize: 8192 }))
  api.post('/', async (c) => {
    const input = start.safeParse(await c.req.json().catch(() => null))
    if (!input.success)
      return c.json({ error: 'Expected courseId, color and playedOn (YYYY-MM-DD)' }, 400)
    const { courseId, color, playedOn } = input.data
    const tee = await db!.tee.findUnique({ where: { courseId_color: { courseId, color } } })
    if (!tee) return c.json({ error: 'Unknown course or tee' }, 404)
    const round = await db!.round.create({
      data: { owner: c.get('owner'), courseId, color, playedOn: new Date(playedOn) },
      select: fields,
    })
    return c.json({ ...round, summary: summarize([]) }, 201)
  })
  api.get('/', async (c) => {
    const cursor = c.req.query('before')
    const rows = await db!.round.findMany({
      where: { owner: c.get('owner'), ...(cursor ? { id: { lt: cursor } } : {}) },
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
  api.get('/:id', async (c) => {
    const row = await db!.round.findFirst({
      where: { owner: c.get('owner'), id: c.req.param('id') },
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
      where: { owner: c.get('owner'), id: c.req.param('id') },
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
    const [, scores] = await db!.$transaction([
      db!.score.upsert({
        where: { roundId_number: { roundId, number } },
        create: { roundId, number, par, ...input.data },
        update: input.data,
      }),
      db!.score.findMany({ where: { roundId }, orderBy: { number: 'asc' } }),
    ])
    return c.json({ scores, summary: summarize(scores) })
  })
  return api
}
