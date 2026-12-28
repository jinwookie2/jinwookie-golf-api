import valley from '../../prisma/data/nj/bergen/valley-brook-map.json' with { type: 'json' }
import overpeck from '../../prisma/data/nj/bergen/overpeck-map.json' with { type: 'json' }
import rockleigh from '../../prisma/data/nj/bergen/rockleigh-red-white-map.json' with { type: 'json' }

export const courseMaps = new Map<string, ({number: number} & Record<string, import('@prisma/client').Prisma.InputJsonValue>)[]>([
  ['valley-brook', valley],
  ['overpeck', overpeck],
  ['rockleigh-red-white', rockleigh],
])
