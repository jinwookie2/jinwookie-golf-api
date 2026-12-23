import type { Prisma, PrismaClient } from '@prisma/client'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { cards } from './card.js'
import { courses as samples, scope } from './catalog.js'

const include = {
  layout: { orderBy: { number: 'asc' } },
  tees: { include: { distances: { orderBy: { number: 'asc' } } } },
} as const

type Scorecard = Pick<Prisma.CourseGetPayload<{ include: typeof include }>, 'layout' | 'tees'>

function teeOptions(data: Scorecard) {
  return data.tees.map(({color, rating, slope, distances}) => ({
    color, rating, slope, yards: distances.map(d => d.yards),
    pars: distances.map((d, i) => d.parOverride ?? data.layout[i].par),
    total: distances.reduce((sum, d) => sum + d.yards, 0),
  })).sort((a, b) => b.total - a.total)
}

export function courses(db: PrismaClient | null) {
  const api = new Hono()
  api.use('*', cors({ allowMethods: ['GET'] }))

  api.get('/', async c => {
    const rows = db ? await db.course.findMany({ where: scope, orderBy: { name: 'asc' } }) : samples
    return c.json(rows)
  })

  api.get('/catalog', async c => {
    const rows = db
      ? await db.course.findMany({ where: scope, orderBy: { name: 'asc' }, include })
      : samples.map(course => ({ ...course, ...cards.get(course.id) }))

    return c.json(rows.flatMap(({ id, name, holes, layout, tees }) => {
      if (!layout || layout.length !== holes || !tees ||
          layout.some((hole, i) => hole.number !== i + 1 || hole.par <= 0)) return []
      const complete = tees.filter(tee => tee.distances.length === holes &&
        tee.distances.every((d, i) => d.number === i + 1 && d.yards > 0 &&
          (d.parOverride ?? layout[i].par) > 0))
      if (!complete.length) return []
      return [{ id, name, tees: teeOptions({ layout, tees: complete }) }]
    }))
  })

  api.get('/:id', async c => {
    const id = c.req.param('id')
    const row = db ? await db.course.findFirst({ where: { ...scope, id } }) : samples.find(x => x.id === id)
    return row ? c.json(row) : c.json({ error: 'Course not found' }, 404)
  })

  api.get('/:id/:resource', async c => {
    const { id, resource } = c.req.param()
    if (!['tees', 'scorecard'].includes(resource)) return c.notFound()
    const data = db ? await db.course.findFirst({
      where: { ...scope, id },
      include,
    }) : cards.get(id)
    if (!data?.tees.length) return c.json({ error: 'Scorecard unavailable' }, 404)
    const color = c.req.query('tee')?.toLowerCase()
    const options = teeOptions(data)
    if (resource === 'tees') return c.json(options.map(({yards, ...tee}) => tee))
    const selected = options.filter(t => color === undefined || t.color === color)
    if (!selected.length) return c.json({ error: 'Unknown tee' }, 404)
    return c.json({ id, strokeIndexSource: data.layout[0]?.nineStrokeIndex ? "calculated" : "scorecard", holes: data.layout.map((h,i) => ({ ...h, par: selected[0].pars[i] })), tees: selected })
  })

  return api
}
