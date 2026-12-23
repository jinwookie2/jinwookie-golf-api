import { courses } from './routes/courses.js'
import { bag } from './routes/bag.js'
import { docs } from './routes/docs.js'
import { rounds } from './routes/rounds.js'
import { Hono } from 'hono'
import { PrismaClient } from '@prisma/client'

const db = process.env.DATABASE_URL ? new PrismaClient() : null
const requireVersions = process.env.GOLF_REQUIRE_VERSIONS === 'true'
const app = new Hono()
app.get('/docs', docs)
app.route('/api/bag', bag(db, requireVersions))
app.route('/api/rounds', rounds(db, requireVersions))
app.route('/api/courses', courses(db))
app.get('/api/health', c => c.json({ status: 'ok', source: db ? 'postgres' : 'sample' }))
export default app
