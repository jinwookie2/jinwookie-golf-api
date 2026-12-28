import darlington from '../../prisma/data/nj/bergen/darlington-card.json' with { type: 'json' }
import valley from '../../prisma/data/nj/bergen/valley-brook-card.json' with { type: 'json' }
import rockleigh from '../../prisma/data/nj/bergen/rockleigh-red-white-card.json' with { type: 'json' }
import overpeck from '../../prisma/data/nj/bergen/overpeck-card.json' with { type: 'json' }

type Card = Omit<typeof overpeck, 'tees'> & {
  rankByNine?: boolean
  tees: (typeof overpeck.tees[number] & { parOverrides?: Record<string, number> })[]
}
function build(courseId: string, card: Card) {
  const layout = card.par.map((par, i) => ({
    courseId, number: i + 1, par,
    nineStrokeIndex: card.rankByNine ? card.strokeIndex[i] : null,
    strokeIndex: card.rankByNine ? 2 * card.strokeIndex[i] - (i < 9 ? 1 : 0) : card.strokeIndex[i],
  }))
  const tees = card.tees.map(({color, rating, slope, yards, parOverrides}) => ({
    courseId, color, rating, slope,
    distances: yards.map((yards, i) => ({ courseId, color, number: i + 1, yards, parOverride: parOverrides?.[i+1] ?? null })),
  }))
  return { layout, tees }
}
export const cards = new Map([
  ['darlington', build('darlington', darlington)],
  ['valley-brook', build('valley-brook', valley)],
  ['overpeck', build('overpeck', overpeck)],
  ['rockleigh-red-white', build('rockleigh-red-white', rockleigh)],
])
