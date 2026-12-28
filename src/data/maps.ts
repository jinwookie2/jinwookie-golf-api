import overpeck from '../../prisma/data/nj/bergen/overpeck-map.json' with { type: 'json' }
import rockleigh from '../../prisma/data/nj/bergen/rockleigh-red-white-map.json' with { type: 'json' }

export const courseMaps = new Map([
  ['overpeck', overpeck],
  ['rockleigh-red-white', rockleigh],
])
