import darlington from '../../prisma/data/nj/bergen/darlington.json' with { type: 'json' }
import valley from '../../prisma/data/nj/bergen/valley-brook.json' with { type: 'json' }
import rockleigh from '../../prisma/data/nj/bergen/rockleigh-red-white.json' with { type: 'json' }
import overpeck from "../../prisma/data/nj/bergen/overpeck.json" with { type: "json" }
import type { Course } from '@prisma/client'

export const scope = { operator: 'Bergen County', state: 'NJ', holes: 18 }

export const courses: Course[] = [
  darlington, overpeck, rockleigh,
  {
    id: 'soldier-hill', name: 'Soldier Hill', municipality: 'Emerson', ...scope,
    address: null, zip: null, phone: null, website: null,
  },
  valley,
]
