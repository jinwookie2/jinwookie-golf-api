import { PrismaClient } from '@prisma/client'
import overpeck from './data/nj/bergen/overpeck.json' with { type: 'json' }

const courses = [overpeck]

const db = new PrismaClient()
try {
  await db.$transaction(courses.map(course => db.course.upsert({
    where: { id: course.id }, create: course, update: course,
  })))
} finally {
  await db.$disconnect()
}
