import { courseMaps } from '../data/maps.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { cards, teeExtras } from '../data/card.js'
import { courses as samples, scope } from '../data/catalog.js'

const include = {
  layout: { orderBy: { number: 'asc' } },
  tees: { include: { distances: { orderBy: { number: 'asc' } } } },
} as const

type Scorecard = Pick<Prisma.CourseGetPayload<{ include: typeof include }>, 'layout' | 'tees'>

function teeOptions(data: Scorecard) {
  return data.tees
    .map(({ courseId, color, rating, slope, distances }) => ({
      ...teeExtras(courseId, color),
      color,
      rating,
      slope,
      yards: distances.map((d) => d.yards),
      pars: distances.map((d, i) => d.parOverride ?? data.layout[i].par),
      total: distances.reduce((sum, d) => sum + d.yards, 0),
    }))
    .sort((a, b) => b.total - a.total)
}

type Database = PrismaClient | null

export async function listCourses(db: Database) {
  return db ? db.course.findMany({ where: scope, orderBy: { name: 'asc' } }) : samples
}

export async function getCourse(db: Database, id: string) {
  return db
    ? db.course.findFirst({ where: { ...scope, id } })
    : samples.find((course) => course.id === id)
}

export async function playableCourses(db: Database, withMaps = false) {
  const rows = db
    ? await db.course.findMany({ where: scope, orderBy: { name: 'asc' }, include })
    : samples.map((course) => ({ ...course, ...cards.get(course.id) }))

  const playable = rows.flatMap(({ id, name, holes, layout, tees }) => {
    if (
      !layout ||
      layout.length !== holes ||
      !tees ||
      layout.some((hole, i) => hole.number !== i + 1 || hole.par <= 0)
    )
      return []
    const complete = tees.filter(
      (tee) =>
        tee.distances.length === holes &&
        tee.distances.every(
          (d, i) => d.number === i + 1 && d.yards > 0 && (d.parOverride ?? layout[i].par) > 0,
        ),
    )
    if (!complete.length) return []
    return [{ id, name, tees: teeOptions({ layout, tees: complete }) }]
  })
  if (!withMaps) return playable
  const maps = db ? await db.holeMap.findMany({
    where: { courseId: { in: playable.map(course => course.id) } },
    orderBy: { number: 'asc' },
  }) : playable.flatMap(({ id }) => (courseMaps.get(id) ?? []).map(({number, ...geometry}) => ({ courseId: id, number, geometry })))
  return playable.map(course => {
    const holes = maps.filter(row => row.courseId === course.id)
      .map(({number, geometry}) => ({ ...geometry as object, number }))
    return holes.length ? { ...course, maps: holes } : course
  })
}

export async function courseCard(
  db: Database,
  id: string,
  resource: 'tees' | 'scorecard',
  color?: string,
) {
  const data = db
    ? await db.course.findFirst({
        where: { ...scope, id },
        include,
      })
    : cards.get(id)
  if (!data?.tees.length) return { error: 'Scorecard unavailable' }
  const options = teeOptions(data)
  if (resource === 'tees') return options.map(({ yards, ...tee }) => tee)
  const selected = options.filter((t) => color === undefined || t.color === color)
  if (!selected.length) return { error: 'Unknown tee' }
  return {
    id,
    strokeIndexSource: data.layout[0]?.nineStrokeIndex ? 'calculated' : 'scorecard',
    holes: data.layout.map((h, i) => ({
      ...h, par: selected[0].pars[i],
      strokeIndex: selected[0].strokeIndexes?.[i] ?? h.strokeIndex,
    })),
    tees: selected,
  }
}
