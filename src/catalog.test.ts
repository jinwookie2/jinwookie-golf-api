import { test } from 'node:test'
import assert from 'node:assert/strict'

delete process.env.DATABASE_URL
const { default: app } = await import('./index.js')

test('catalog contains only the five county layouts', async () => {
  const response = await app.request('/api/courses')
  assert.equal(response.status, 200)
  const rows = await response.json() as import('@prisma/client').Course[]
  assert.deepEqual(rows.map(x => x.id), [
    'darlington', 'overpeck', 'rockleigh-red-white', 'soldier-hill', 'valley-brook',
  ])
  for (const row of rows) {
    assert.equal(row.holes, 18)
    assert.equal(row.operator, 'Bergen County')
    assert.deepEqual(await (await app.request('/api/courses/' + row.id)).json(), row)
  }
})

test('excludes nine-hole layouts', async () => {
  for (const id of ['orchard-hills', 'rockleigh-blue']) {
    assert.equal((await app.request('/api/courses/' + id)).status, 404)
  }
})

test('public catalog is read only', async () => {
  assert.equal((await app.request('/api/courses', { method: 'POST' })).status, 404)
})
