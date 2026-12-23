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
