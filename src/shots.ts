import { z } from 'zod'

const mark = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().nonnegative(),
  estimated: z.literal(true).optional(),
  at: z.iso.datetime(),
  club: z.strictObject({ id: z.uuid(), name: z.string().trim().min(1).max(40) }).nullable(),
})
type Mark = z.infer<typeof mark>
export const marks = z.array(mark).max(32).refine(list => list.every((m, i) =>
  (m.club || list[i-1]?.club) && (!i || Date.parse(m.at) >= Date.parse(list[i-1].at))))
export const trackInput = z.strictObject({ revision: z.int().nonnegative(), marks })

function yards(a: Mark, b: Mark) {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h))) / 0.9144
}

export function trackView(row: { revision: number, marks: unknown } | null) {
  const list = marks.parse(row?.marks ?? [])
  const shots = list.flatMap((start, i) => {
    if (!start.club) return []
    const end = list[i+1]
    const distance = end ? yards(start, end) : null
    return [{ startIndex: i, distanceYards: distance }]
  })
  return { revision: row?.revision ?? 0, marks: list, shots }
}
