import { courses } from './courses.js'
import { bag } from './bag.js'
import { docs } from './docs.js'
import { rounds } from './rounds.js'
import { Hono } from 'hono'
import { PrismaClient } from '@prisma/client'

const db = process.env.DATABASE_URL ? new PrismaClient() : null
const app = new Hono()
app.get('/docs', docs)
app.route('/api/bag', bag(db))
app.route('/api/rounds', rounds(db))
app.route('/api/courses', courses(db))
app.get('/api/health', c => c.json({ status: 'ok', source: db ? 'postgres' : 'sample' }))
export default app
