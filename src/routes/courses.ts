import type { PrismaClient } from '@prisma/client'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { courseCard, getCourse, listCourses, playableCourses } from '../services/courses.js'

export function courses(db: PrismaClient | null) {
  const api = new Hono()
  api.use('*', cors({ allowMethods: ['GET'] }))

  api.get('/', async (c) => c.json(await listCourses(db)))
  api.get('/catalog', async (c) => c.json(await playableCourses(db, c.req.query('maps') === '1')))

  api.get('/:id', async (c) => {
    const row = await getCourse(db, c.req.param('id'))
    return row ? c.json(row) : c.json({ error: 'Course not found' }, 404)
  })

  api.get('/:id/:resource', async (c) => {
    const { id, resource } = c.req.param()
    if (resource !== 'tees' && resource !== 'scorecard') return c.notFound()
    const result = await courseCard(db, id, resource, c.req.query('tee')?.toLowerCase())
    return 'error' in result ? c.json(result, 404) : c.json(result)
  })

  return api
}
