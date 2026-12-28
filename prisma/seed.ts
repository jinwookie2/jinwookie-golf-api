import soldierHill from './data/nj/bergen/soldier-hill.json' with { type: 'json' }
import darlington from './data/nj/bergen/darlington.json' with { type: 'json' }
import valley from './data/nj/bergen/valley-brook.json' with { type: 'json' }
import { courseMaps } from '../src/data/maps.js'
import { PrismaClient } from '@prisma/client'
import rockleigh from './data/nj/bergen/rockleigh-red-white.json' with { type: 'json' }
import overpeck from './data/nj/bergen/overpeck.json' with { type: 'json' }
import { cards } from '../src/data/card.js'

const db = new PrismaClient()
async function seed(course: typeof overpeck) {
  const { layout, tees } = cards.get(course.id)!
  await db.$transaction([
    // Rename the original tee before upserting. The foreign keys cascade to rounds and distances.
    ...(course.id === darlington.id ? [db.tee.updateMany({
      where: { courseId: course.id, color: 'blue' }, data: { color: 'black' },
    })] : []),
    db.course.upsert({ where: { id: course.id }, create: course, update: course }),
    ...layout.map(h => db.hole.upsert({
      where: { courseId_number: { courseId: h.courseId, number: h.number } },
      create: h, update: h,
    })),
    ...(courseMaps.get(course.id) ?? []).map(({ number, ...geometry }) => {
      const key = { courseId: course.id, number }
      return db.holeMap.upsert({
        where: { courseId_number: key }, create: { ...key, geometry }, update: { geometry },
      })
    }),
    ...tees.map(({ distances, ...t }) => db.tee.upsert({
      where: { courseId_color: { courseId: t.courseId, color: t.color } },
      create: t, update: t,
    })),
    ...tees.flatMap(t => t.distances.map(({ yards, parOverride, ...key }) => db.teeHole.upsert({
      where: { courseId_color_number: key }, create: { ...key, yards, parOverride }, update: { yards, parOverride },
    }))),
  ])
  console.log('Imported', course.name, layout.length, 'holes', tees.length, 'tees')
}
try {
  for (const course of [darlington, overpeck, rockleigh, soldierHill, valley]) await seed(course)
} finally {
  await db.$disconnect()
}
