import { z } from 'zod'

const mark = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().nonnegative(),
  estimated: z.literal(true).optional(),
  at: z.iso.datetime(),
  club: z.strictObject({ id: z.uuid(), name: z.string().trim().min(1).max(40) }).nullable(),
})
export type Mark = z.infer<typeof mark>
export const marks = z
  .array(mark)
  .max(32)
  .refine((list) =>
    list.every(
      (m, i) =>
        (m.club || list[i - 1]?.club) && (!i || Date.parse(m.at) >= Date.parse(list[i - 1].at)),
    ),
  )
export const trackInput = z.strictObject({ revision: z.int().nonnegative(), marks })
