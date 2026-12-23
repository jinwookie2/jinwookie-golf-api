import type { PrismaClient } from '@prisma/client'
import type { BagInput } from '../schemas/bag.js'

export async function readBag(db: PrismaClient, owner: string) {
  const row = await db.bag.findUnique({ where: { owner } })
  return { clubs: row?.clubs ?? [], exists: !!row }
}

export async function saveBag(db: PrismaClient, owner: string, { clubs, expected }: BagInput) {
  if (expected === undefined) {
    await db.bag.upsert({ where: { owner }, create: { owner, clubs }, update: { clubs } })
    return true
  }
  // Compare and write atomically, including a race to create the first bag.
  const result =
    expected === null
      ? await db.bag.createMany({ data: [{ owner, clubs }], skipDuplicates: true })
      : await db.bag.updateMany({ where: { owner, clubs: { equals: expected } }, data: { clubs } })
  return result.count > 0
}
