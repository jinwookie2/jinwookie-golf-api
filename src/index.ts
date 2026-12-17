import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { PrismaClient } from '@prisma/client'
import { courses, scope } from './catalog.js'

const db = process.env.DATABASE_URL ? new PrismaClient() : null
const app = new Hono()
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
export default app
