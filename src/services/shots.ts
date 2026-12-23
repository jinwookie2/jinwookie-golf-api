import type { PrismaClient } from '@prisma/client'
import { marks, trackInput, type Mark } from '../schemas/shots.js'

function yards(a: Mark, b: Mark) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return (2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)))) / 0.9144
}

export function trackView(row: { revision: number; marks: unknown } | null) {
  const list = marks.parse(row?.marks ?? [])
  const shots = list.flatMap((start, i) => {
    if (!start.club) return []
    const end = list[i + 1]
    const distance = end ? yards(start, end) : null
    return [{ startIndex: i, distanceYards: distance }]
  })
  return { revision: row?.revision ?? 0, marks: list, shots }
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
