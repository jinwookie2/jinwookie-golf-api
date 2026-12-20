import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bag, bagInput } from './bag.js'

test('bag requires a signed session for reads and writes', async () => {
  for (const method of ['GET', 'PUT'])
    assert.equal((await bag(null).request('/', { method })).status, 401)
})

test('bag accepts empty and full bags and rejects invalid updates', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    id: crypto.randomUUID(), name: 'Club ' + i, carry: null, loft: null,
  }))
  const valid = (clubs: unknown[]) => bagInput.safeParse({ clubs }).success
  assert.ok(valid([]) && valid(rows))
  assert.ok(valid([{ ...rows[0], loft: 10.5, carry: 220 }]))
  assert.ok(!valid([...rows, { ...rows[0], id: crypto.randomUUID(), name: 'Extra' }]))
  for (const change of [{ name: ' club 1 ' }, { id: rows[1].id }, { loft: 91 }, { carry: -1 }, { name: ' ' }])
    assert.ok(!valid([{ ...rows[0], ...change }, rows[1]]))
  assert.ok(!bagInput.safeParse({ clubs: [], owner: 'other' }).success)
})
