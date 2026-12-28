import valley from '../../prisma/data/nj/bergen/valley-brook.json' with { type: 'json' }
import rockleigh from '../../prisma/data/nj/bergen/rockleigh-red-white.json' with { type: 'json' }
import overpeck from "../../prisma/data/nj/bergen/overpeck.json" with { type: "json" }
import type { Course } from '@prisma/client'

export const scope = { operator: 'Bergen County', state: 'NJ', holes: 18 }

export const courses: Course[] = [
  { id: 'darlington', name: 'Darlington', municipality: 'Mahwah' },
  { id: 'soldier-hill', name: 'Soldier Hill', municipality: 'Emerson' },
].map(course => ({ ...course, ...scope, address: null, zip: null, phone: null, website: null }))
courses.splice(1, 0, overpeck, rockleigh)
courses.push(valley)
