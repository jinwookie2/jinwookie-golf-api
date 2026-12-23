import { z } from 'zod'

const club = z.strictObject({
  id: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[^\x00-\x1f]+$/),
  carry: z.int().min(1).max(600).nullable(),
  loft: z.number().min(0).max(90).nullable(),
})

export const bagInput = z.strictObject({
  expected: z.array(club).nullable().optional(),
  clubs: z
    .array(club)
    .refine((rows) => new Set(rows.map((c) => c.id)).size === rows.length)
    .refine((rows) => new Set(rows.map((c) => c.name.toLowerCase())).size === rows.length),
})

export type BagInput = z.infer<typeof bagInput>
