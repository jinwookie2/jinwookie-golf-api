import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Prisma, PrismaClient, Score } from '@prisma/client'
import { z } from 'zod'
import { start, score } from '../round-input.js'
import { marks, trackInput, trackView } from '../shots.js'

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

const number = z.int().min(1).max(18)
const holes = <T extends { number: number }>(list: T[]) =>
  list.every((h, i) => !i || list[i - 1].number < h.number)
const snapshot = start.extend({
  expected: z.string().length(64).nullable(),
  finished: z.boolean(),
  scores: z.array(z.strictObject({ number, score })).max(18).refine(holes),
  tracks: z.array(z.strictObject({ number, marks })).max(18).refine(holes),
})

const select = {
  id: true,
  courseId: true,
  color: true,
  playedOn: true,
  finished: true,
  scores: { orderBy: { number: 'asc' } },
  tracks: { orderBy: { number: 'asc' }, select: { number: true, revision: true } },
} as const
type Row = Prisma.RoundGetPayload<{ select: typeof select }>

// A cheap index covers all content changes, including partial writes.
// Shot revision numbers avoid returning GPS data for already-cached rounds.
function version(row: Row) {
  const { id, courseId, color, playedOn, finished, scores, tracks } = row
  const revisions = tracks.map((t) => [t.number, t.revision])
  return createHash('sha256')
    .update(JSON.stringify([id, courseId, color, playedOn, finished, scores, revisions]))
    .digest('hex')
}

export async function listRounds(
  db: PrismaClient,
  owner: string,
  before?: string,
) {
  const rows = await db.round.findMany({
    select,
    where: { owner, ...(before ? { id: { lt: before } } : {}) },
    orderBy: { id: 'desc' },
    take: 51,
  })
  return {
    rounds: rows.slice(0, 50).map((row) => {
      const { tracks, scores, ...metadata } = row
      return { ...metadata, version: version(row), summary: summarize(scores) }
    }),
    before: rows.length > 50 ? rows[49].id : null,
  }
}

type DB = Prisma.TransactionClient

async function read(tx: DB, owner: string, id: string) {
  const row = await tx.round.findFirst({
    where: { id, owner },
    select: {
      ...select,
      tracks: { orderBy: { number: 'asc' }, select: { number: true, revision: true, marks: true } },
      tee: {
        select: {
          course: { select: { name: true } },
          distances: {
            orderBy: { number: 'asc' },
            select: { yards: true, parOverride: true, hole: { select: { par: true } } },
          },
        },
      },
    },
  })
  if (!row) return null
  const { courseId, color, finished, tee } = row
  return {
    id,
    version: version(row),
    // Shot tracks have their own revisions. Editing shots must not invalidate a score form.
    scoreVersion: version({ ...row, tracks: [] }),
    courseId,
    color,
    playedOn: row.playedOn,
    finished,
    scores: row.scores,
    summary: summarize(row.scores),
    course: tee.course.name,
    tee: {
      color,
      yards: tee.distances.map((d) => d.yards),
      pars: tee.distances.map((d) => d.parOverride ?? d.hole.par),
    },
    data: {
      courseId,
      color,
      playedOn: row.playedOn.toISOString().slice(0, 10),
      finished,
      scores: row.scores.map(({ roundId, par, number, ...score }) => ({ number, score })),
      tracks: row.tracks.flatMap(({ number, marks: list }) => {
        const track = marks.parse(list)
        return track.length ? [{ number, marks: track }] : []
      }),
    },
  }
}

export function readRound(db: PrismaClient, owner: string, id: string) {
  return db.$transaction((tx) => read(tx, owner, id), { isolationLevel: 'RepeatableRead' })
}

async function lockRound(tx: DB, owner: string, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Round" WHERE id=${id} AND owner=${owner} FOR UPDATE`
  return rows.length === 1
}

export async function deleteRound(db: PrismaClient, owner: string, id: string, expected?: string) {
  return db.$transaction(async (tx) => {
    if (!(await lockRound(tx, owner, id))) return expected === undefined ? 404 : 204
    if (expected !== undefined) {
      const row = await tx.round.findFirstOrThrow({ where: { owner, id }, select })
      if (expected !== '"' + version(row) + '"') return 409
    }
    await tx.round.delete({ where: { owner, id } })
    return 204
  })
}

class RoundError extends Error {
  constructor(
    public status: 400 | 404 | 409,
    message: string,
  ) {
    super(message)
  }
}

export async function saveRound(db: PrismaClient, owner: string, id: string, body: unknown) {
  const parsed = snapshot.safeParse(body)
  if (!z.uuid().safeParse(id).success || !parsed.success)
    return { status: 400, error: 'Invalid round snapshot' } as const
  const { courseId, color, playedOn, finished, scores, tracks, expected } = parsed.data
  try {
    return await db.$transaction(async (tx) => {
      if (expected === null) {
        const tee = await tx.tee.findUnique({ where: { courseId_color: { courseId, color } } })
        if (!tee) throw new RoundError(400, 'Unknown tee')
        // The caller persists the UUID before sending. Retrying cannot create a duplicate.
        const created = await tx.round.createMany({
          data: [{ id, owner, courseId, color, playedOn: new Date(playedOn) }],
          skipDuplicates: true,
        })
        if (!created.count) throw new RoundError(409, 'Round already exists')
      } else if (!(await lockRound(tx, owner, id))) throw new RoundError(409, 'Round changed')
      const current = await read(tx, owner, id)
      if (!current || (expected !== null && current.version !== expected))
        throw new RoundError(409, 'Round changed')
      const old = current.data
      if (
        old.courseId !== courseId ||
        old.color !== color ||
        old.playedOn !== playedOn ||
        (old.finished && !finished)
      )
        throw new RoundError(409, 'Round metadata changed')
      const pars = current.tee.pars
      if (
        tracks.some((t) => !pars[t.number - 1]) ||
        scores.some(
          ({ number, score }) =>
            !pars[number - 1] || (pars[number - 1] <= 3 && score.drive != null),
        )
      )
        throw new RoundError(400, 'Invalid hole or drive')
      if (!isDeepStrictEqual(old.scores, scores)) {
        await tx.score.deleteMany({ where: { roundId: id } })
        if (scores.length)
          await tx.score.createMany({
            data: scores.map(({ number, score }) => ({
              ...score,
              number,
              roundId: id,
              par: pars[number - 1],
            })),
          })
      }
      // Preserve empty rows and increment revisions, so an stale editor
      // cannot reintroduce a cleared track using revision zero.
      const changed = new Set([...old.tracks, ...tracks].map((t) => t.number))
      for (const number of changed) {
        const before = old.tracks.find((t) => t.number === number)?.marks ?? []
        const next = tracks.find((t) => t.number === number)?.marks ?? []
        if (isDeepStrictEqual(before, next)) continue
        const key = { roundId: id, number }
        await tx.shotTrack.upsert({
          where: { roundId_number: key },
          create: { ...key, marks: next },
          update: { marks: next, revision: { increment: 1 } },
        })
      }
      if (finished !== old.finished)
        await tx.round.update({ where: { id, owner }, data: { finished } })
      return (await read(tx, owner, id))!
    })
  } catch (error) {
    if (error instanceof RoundError) return { status: error.status, error: error.message }
    throw error
  }
}

const change = z.union([
  z.strictObject({ number, score }),
  z.strictObject({ finished: z.literal(true) }),
])
const patch = z.strictObject({ expected: z.string().length(64), change })

export async function patchRound(db: PrismaClient, owner: string, id: string, body: unknown) {
  const input = patch.safeParse(body)
  if (!input.success) return { status: 400, error: 'Invalid round change' } as const
  return editScorecard(db, owner, id, input.data.change, input.data.expected)
}

// Older hole and finish routes omit the precondition but take the same lock.
export async function editScorecard(
  db: PrismaClient,
  owner: string,
  id: string,
  edit: z.infer<typeof change>,
  expected?: string,
) {
  try {
    return await db.$transaction(async (tx) => {
      if (!(await lockRound(tx, owner, id))) throw new RoundError(404, 'Round not found')
      const current = await read(tx, owner, id)
      if (!current) throw new RoundError(404, 'Round not found')
      if (expected !== undefined && current.scoreVersion !== expected)
        throw new RoundError(409, 'Scorecard changed')
      if ('finished' in edit) {
        await tx.round.update({ where: { owner, id }, data: { finished: true } })
      } else {
        const { number, score } = edit
        const par = current.tee.pars[number - 1]
        if (!par) throw new RoundError(404, 'Unknown hole')
        if (par <= 3 && score.drive != null) throw new RoundError(400, 'Omit drive on par 3s')
        await tx.score.upsert({
          where: { roundId_number: { roundId: id, number } },
          create: { roundId: id, number, par, ...score },
          update: score,
        })
      }
      return (await read(tx, owner, id))!
    })
  } catch (error) {
    if (error instanceof RoundError) return { status: error.status, error: error.message }
    throw error
  }
}

// Compatibility for callers that rely on server-generated, time-ordered IDs.
export async function createRound(db: PrismaClient, owner: string, input: z.infer<typeof start>) {
  const { courseId, color, playedOn } = input
  const tee = await db.tee.findUnique({ where: { courseId_color: { courseId, color } } })
  if (!tee) return null
  const { tracks, ...fields } = select
  const row = await db.round.create({
    data: { owner, courseId, color, playedOn: new Date(playedOn) },
    select: fields,
  })
  return { ...row, summary: summarize([]) }
}

export async function shotTrack(
  db: PrismaClient,
  owner: string,
  roundId: string,
  number: number,
  loadBody?: () => Promise<unknown>,
) {
  const key = { roundId, number }
  const where = { roundId_number: key }
  const round = await db.round.findFirst({
    where: { id: roundId, owner, tee: { distances: { some: { number } } } },
    select: { finished: true },
  })
  if (!round) return { error: 'Hole not found', status: 404 } as const
  if (!loadBody) return trackView(await db.shotTrack.findUnique({ where }))
  if (round.finished) return { error: 'Round finished', status: 409 } as const
  const input = trackInput.safeParse(await loadBody())
  if (!input.success) return { error: 'Invalid shot track', status: 400 } as const
  const { revision, marks } = input.data
  const result = await db.$transaction(async (tx) => {
    // Serialize against round completion and concurrent first writes.
    const locked = (await tx.$queryRaw`SELECT id FROM "Round" WHERE id = ${roundId}
        AND owner = ${owner} AND NOT finished FOR UPDATE`) as unknown[]
    if (!locked.length) return null
    const current = await tx.shotTrack.findUnique({ where })
    if ((current?.revision ?? 0) !== revision) return null
    return tx.shotTrack.upsert({
      where,
      create: { ...key, marks },
      update: { marks, revision: { increment: 1 } },
    })
  })
  if (!result)
    return { error: 'Round or shots changed, reload before editing', status: 409 } as const
  return trackView(result)
}
