import card from '../prisma/data/nj/bergen/overpeck-card.json' with { type: 'json' }

const courseId = 'overpeck'
export const layout = card.par.map((par, i) => ({
  courseId, number: i + 1, par, strokeIndex: card.strokeIndex[i],
}))
export const tees = card.tees.map(({color, rating, slope, yards}) => ({
  courseId, color, rating, slope,
  distances: yards.map((yards, i) => ({ courseId, color, number: i + 1, yards })),
}))
