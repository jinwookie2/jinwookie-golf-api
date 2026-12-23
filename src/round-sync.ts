import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { start, score } from './round-input.js'
import { marks } from './shots.js'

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

// A cheap index covers all content changes, including legacy web writes.
// Shot revision numbers avoid returning GPS data for already-cached rounds.
function version(row: Row) {
  const { id, courseId, color, playedOn, finished, scores, tracks } = row
  const revisions = tracks.map((t) => [t.number, t.revision])
  return createHash('sha256')
    .update(JSON.stringify([id, courseId, color, playedOn, finished, scores, revisions]))
    .digest('hex')
}

export async function listSync(db: PrismaClient, owner: string, before?: string) {
  const rows = await db.round.findMany({
    select,
    where: { owner, ...(before ? { id: { lt: before } } : {}) },
    orderBy: { id: 'desc' },
    take: 51,
  })
  return {
    rounds: rows.slice(0, 50).map((row) => ({ id: row.id, version: version(row) })),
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

export function readSync(db: PrismaClient, owner: string, id: string) {
  return db.$transaction((tx) => read(tx, owner, id), { isolationLevel: 'RepeatableRead' })
}

export async function lockRound(tx: DB, owner: string, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Round" WHERE id=${id} AND owner=${owner} FOR UPDATE`
  return rows.length === 1
}

export async function deleteSync(db: PrismaClient, owner: string, id: string, expected: string) {
  return db.$transaction(async (tx) => {
    if (!(await lockRound(tx, owner, id))) return true
    const row = await tx.round.findFirstOrThrow({ where: { owner, id }, select })
    if (expected !== '"' + version(row) + '"') return false
    await tx.round.delete({ where: { owner, id } })
    return true
  })
}

class SyncError extends Error {
  constructor(
    public status: 400 | 409,
    message: string,
  ) {
    super(message)
  }
}

export async function saveSync(db: PrismaClient, owner: string, id: string, body: unknown) {
  const parsed = snapshot.safeParse(body)
  if (!z.uuid().safeParse(id).success || !parsed.success)
    return { status: 400, error: 'Invalid round snapshot' } as const
  const { courseId, color, playedOn, finished, scores, tracks, expected } = parsed.data
  try {
    return await db.$transaction(async (tx) => {
      if (expected === null) {
        const tee = await tx.tee.findUnique({ where: { courseId_color: { courseId, color } } })
        if (!tee) throw new SyncError(400, 'Unknown tee')
        // The phone persists the UUID before sending. Retrying cannot create a duplicate.
        const created = await tx.round.createMany({
          data: [{ id, owner, courseId, color, playedOn: new Date(playedOn) }],
          skipDuplicates: true,
        })
        if (!created.count) throw new SyncError(409, 'Round already exists')
      } else if (!(await lockRound(tx, owner, id))) throw new SyncError(409, 'Round changed')
      const current = await read(tx, owner, id)
      if (!current || (expected !== null && current.version !== expected))
        throw new SyncError(409, 'Round changed')
      const old = current.data
      if (
        old.courseId !== courseId ||
        old.color !== color ||
        old.playedOn !== playedOn ||
        (old.finished && !finished)
      )
        throw new SyncError(409, 'Round metadata changed')
      const pars = current.tee.pars
      if (
        tracks.some((t) => !pars[t.number - 1]) ||
        scores.some(
          ({ number, score }) =>
            !pars[number - 1] || (pars[number - 1] <= 3 && score.drive != null),
        )
      )
        throw new SyncError(400, 'Invalid hole or drive')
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
      // Preserve empty rows and increment revisions, so an older web editor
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
    if (error instanceof SyncError) return { status: error.status, error: error.message }
    throw error
  }
}
