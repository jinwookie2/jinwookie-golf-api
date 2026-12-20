import { bag } from './bag.js'
import { docs } from './docs.js'
import { rounds } from './rounds.js'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { PrismaClient } from '@prisma/client'
import { courses, scope } from './catalog.js'

const db = process.env.DATABASE_URL ? new PrismaClient() : null
const app = new Hono()
app.get('/docs', docs)
app.route('/api/bag', bag(db))
app.route('/api/rounds', rounds(db))
app.use('/api/courses', cors({ allowMethods: ['GET'] }))
app.use('/api/courses/*', cors({ allowMethods: ['GET'] }))
app.get('/api/health', c => c.json({ status: 'ok', source: db ? 'postgres' : 'sample' }))
app.get('/api/courses', async c => {
  const rows = db ? await db.course.findMany({ where: scope, orderBy: { name: 'asc' } }) : courses
  return c.json(rows)
})
app.get('/api/courses/:id', async c => {
  const id = c.req.param('id')
  const row = db ? await db.course.findFirst({ where: { ...scope, id } }) : courses.find(x => x.id === id)
  return row ? c.json(row) : c.json({ error: 'Course not found' }, 404)
})

import { cards } from './card.js'

app.get('/api/courses/:id/:resource', async c => {
  const { id, resource } = c.req.param()
  if (!['tees', 'scorecard'].includes(resource)) return c.notFound()
  const data = db ? await db.course.findFirst({
    where: { ...scope, id },
    include: {
      layout: { orderBy: { number: 'asc' } },
      tees: { include: { distances: { orderBy: { number: 'asc' } } } },
    },
  }) : cards.get(id)
  if (!data?.tees.length) return c.json({ error: 'Scorecard unavailable' }, 404)
  const color = c.req.query('tee')?.toLowerCase()
  const options = data.tees.map(({color, rating, slope, distances}) => ({
    color, rating, slope, yards: distances.map(d => d.yards),
    pars: distances.map((d, i) => d.parOverride ?? data.layout[i].par),
    total: distances.reduce((sum, d) => sum + d.yards, 0),
  })).sort((a, b) => b.total - a.total)
  if (resource === 'tees') return c.json(options.map(({yards, ...tee}) => tee))
  const selected = options.filter(t => color === undefined || t.color === color)
  if (!selected.length) return c.json({ error: 'Unknown tee' }, 404)
  return c.json({ id, strokeIndexSource: data.layout[0]?.nineStrokeIndex ? "calculated" : "scorecard", holes: data.layout.map((h,i) => ({ ...h, par: selected[0].pars[i] })), tees: selected })
})
export default app
