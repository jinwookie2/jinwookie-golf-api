import { marks } from './shots.js'
import { z } from 'zod'

export const start = z.strictObject({
  courseId: z.string().min(1).max(100),
  color: z.string().min(1).max(30).toLowerCase(),
  playedOn: z.iso.date(),
})
const count = z.int().min(0).max(99).nullish().default(null)
export const score = z
  .strictObject({
    strokes: z.int().min(1).max(99),
    drive: z.enum(['hit', 'left', 'right', 'short', 'long', 'miss']).nullish().default(null),
    gir: z.boolean().nullish().default(null),
    girMiss: z.enum(['left', 'right', 'short', 'long']).nullish().default(null),
    putts: count,
    chips: count,
    greensideBunkerShots: count,
    penalties: count,
  })
  .refine((s) => s.girMiss == null || s.gir === false, 'A green miss direction requires gir=false')
  .refine(
    (s) =>
      (s.putts ?? 0) + (s.chips ?? 0) + (s.greensideBunkerShots ?? 0) + (s.penalties ?? 0) <
      s.strokes,
    'Include at least one tee shot in strokes',
  )

export const roundId = z.uuid()
const number = z.int().min(1).max(18)
const holes = <T extends { number: number }>(list: T[]) =>
  list.every((h, i) => !i || list[i - 1].number < h.number)
export const snapshot = start.extend({
  expected: z.string().length(64).nullable(),
  finished: z.boolean(),
  scores: z.array(z.strictObject({ number, score })).max(18).refine(holes),
  tracks: z.array(z.strictObject({ number, marks })).max(18).refine(holes),
})

export const change = z.union([
  z.strictObject({ number, score }),
  z.strictObject({ finished: z.literal(true) }),
])
export const patch = z.strictObject({ expected: z.string().length(64), change })
