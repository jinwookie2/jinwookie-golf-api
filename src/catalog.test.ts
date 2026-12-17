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

test('Overpeck matches printed totals and stroke indexes', async () => {
  const path = '/api/courses/overpeck/scorecard'
  const { holes, tees } = await (await app.request(path)).json()
  assert.equal(holes.length, 18)
  assert.equal(holes.reduce((sum: number, h: { par: number }) => sum + h.par, 0), 72)
  assert.equal(new Set(holes.map((h: {strokeIndex:number}) => h.strokeIndex)).size, 18)
  assert.equal(tees.length, 4)
  for (const [i, t] of tees.entries()) {
    assert.equal(t.yards.length, 18)
    assert.equal(t.total, [6584,6195,5856,5193][i])
    assert.equal(t.yards.slice(0,9).reduce((a:number,b:number) => a+b), [3230,3043,2870,2603][i])
  }
  assert.equal(tees[2].rating, null)
  assert.equal(tees[2].slope, null)
  assert.deepEqual((await (await app.request(path+'?tee=white')).json()).tees, [tees[1]])
  assert.equal((await app.request(path+'?tee=blue')).status, 404)
})
