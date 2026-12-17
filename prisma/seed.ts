import { PrismaClient } from '@prisma/client'
import course from './data/nj/bergen/overpeck.json' with { type: 'json' }
import { layout, tees } from '../src/card.js'

const db = new PrismaClient()
try {
  await db.$transaction([
    db.course.upsert({ where: { id: course.id }, create: course, update: course }),
    ...layout.map(h => db.hole.upsert({
      where: { courseId_number: { courseId: h.courseId, number: h.number } },
      create: h, update: h,
    })),
    ...tees.map(({ distances, ...t }) => db.tee.upsert({
      where: { courseId_color: { courseId: t.courseId, color: t.color } },
      create: t, update: t,
    })),
    ...tees.flatMap(t => t.distances.map(({ yards, ...key }) => db.teeHole.upsert({
      where: { courseId_color_number: key }, create: { ...key, yards }, update: { yards },
    }))),
  ])
  console.log('Imported Overpeck with 18 holes, 4 tees and 72 distances.')
} finally {
  await db.$disconnect()
}
