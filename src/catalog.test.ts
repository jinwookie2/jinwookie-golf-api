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

test('Rockleigh uses Red and White nines and tee-specific pars', async () => {
  const path = '/api/courses/rockleigh-red-white/scorecard'
  const { holes, tees } = await (await app.request(path)).json()
  assert.equal(holes.length, 18)
  assert.equal(tees.length, 4)
  assert.deepEqual(holes.map((h: {strokeIndex:number}) => h.strokeIndex), [11,17,3,15,9,7,1,13,5,14,2,8,16,10,4,18,6,12])
  for (const start of [0, 9]) {
    assert.deepEqual(holes.slice(start,start+9).map((h: {nineStrokeIndex:number}) => h.nineStrokeIndex).sort(), [1,2,3,4,5,6,7,8,9])
  }
  for (const [i,t] of tees.entries()) {
    const sum = (a: number[]) => a.reduce((x,y) => x+y,0)
    assert.equal(t.yards.length,18)
    assert.equal(sum(t.yards.slice(0,9)), [3529,3244,3003,2669][i])
    assert.equal(t.total,[6812,6298,5798,5254][i])
    assert.equal(sum(t.pars), i === 0 ? 71 : 72)
    const filtered = await (await app.request(path+'?tee='+t.color)).json()
    assert.equal(filtered.holes[16].par,i === 0 ? 4 : 5)
  }
})

test('API explorer shows versioned writes and prevents external connections', async () => {
  const res = await app.request('/docs')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-security-policy')!, /connect-src 'self'/)
  const html = await res.text()
  assert.equal(html.match(/\['(GET|POST|PUT|PATCH)',/g)?.length, 10)
  assert.match(html, /Sign in with Clerk/)
  assert.match(html, /session.getToken/)
  assert.doesNotMatch(html, /Session JWT only/)
  assert.match(html, /Create or replace round/)
  assert.match(html, /Edit scorecard/)
  assert.doesNotMatch(html, /Start round|Finish round|Save hole/)
})

test('playable catalog includes all five complete scorecards', async () => {
  const response = await app.request('/api/courses/catalog')
  assert.equal(response.status, 200)
  const rows = await response.json() as { id: string; name: string; tees: unknown[] }[]
  assert.deepEqual(rows.map(row => row.id), ['darlington', 'overpeck', 'rockleigh-red-white', 'soldier-hill', 'valley-brook'])
  for (const row of rows) {
    const card = await app.request('/api/courses/' + row.id + '/scorecard')
    assert.deepEqual(row.tees, (await card.json() as { tees: unknown[] }).tees)
    assert.ok(row.name)
  }
})

test('optional hole maps cover Overpeck and only the Red nine at Rockleigh', async () => {
  const [darlington, course, other] = await (await app.request('/api/courses/catalog?maps=1')).json()
  assert.equal(darlington.id, 'darlington')
  assert.equal(darlington.maps, undefined)
  assert.equal(other.id, 'rockleigh-red-white')
  assert.deepEqual(other.maps.map((m: {number: number}) => m.number), [1,2,3,4,5,6,7,8,9])
  assert.ok(other.tees.every((t: {yards: number[]}) => t.yards.length === 18))
  assert.equal(course.maps.length, 18)
  for (const [index, map] of course.maps.entries()) {
    assert.equal(map.number, index + 1)
    assert.deepEqual(Object.keys(map.tees).sort(), ['black','gold','red','white'])
    assert.equal(map.tees.black.verified, false)
    assert.deepEqual(map.path.at(-1), map.green)
    assert.deepEqual(map.outline.at(-1), map.outline[0])
  }
  assert.equal((await (await app.request('/api/courses/catalog')).json())[1].maps, undefined)
})

test('Valley Brook county card and all 18 map entries agree', async () => {
  const rows = await (await app.request('/api/courses/catalog?maps=1')).json()
  const course = rows.find((c: {id: string}) => c.id === 'valley-brook')
  assert.deepEqual(course.tees.map((t: {total:number}) => t.total), [6211,5751,4790])
  assert.equal(course.maps.length, 18)
  for (const [index, m] of course.maps.entries()) {
    assert.equal(m.number,index+1)
    assert.deepEqual(Object.keys(m.tees).sort(), ['burgundy','gold','green'])
    assert.deepEqual(m.path.at(-1),m.green)
    assert.equal(m.tees.green.verified,false)
  }
})

test('Darlington has four complete tees and a par 72 layout', async () => {
  const { holes, tees } = await (await app.request('/api/courses/darlington/scorecard')).json()
  assert.equal(holes.length, 18)
  assert.equal(holes.reduce((sum: number, h: { par: number }) => sum + h.par, 0), 72)
  assert.deepEqual(holes.map((h: { strokeIndex: number }) => h.strokeIndex),
    [9,17,11,13,15,3,7,5,1,2,8,18,12,10,14,16,4,6])
  assert.equal(tees.length, 4)
  assert.equal(tees[3].yards[4], 191)
  assert.equal(holes[8].par, 5)
  for (const [i, tee] of tees.entries()) {
    assert.equal(tee.color, ['black', 'white', 'gold', 'red'][i])
    assert.equal(tee.yards.length, 18)
    assert.equal(tee.total, [6809,6310,5697,5278][i])
    assert.equal(tee.yards.slice(0,9).reduce((a:number,b:number) => a+b), [3376,3134,2823,2614][i])
  }
})

test('Soldier Hill matches the county card including Red handicaps', async () => {
  const path = '/api/courses/soldier-hill/scorecard'
  const { holes, tees } = await (await app.request(path)).json()
  assert.equal(holes.length, 18)
  assert.equal(holes.reduce((sum: number, h: { par: number }) => sum + h.par, 0), 71)
  assert.equal(tees.length, 4)
  for (const [i, tee] of tees.entries()) {
    assert.equal(tee.color, ['black','white','gold','red'][i])
    assert.equal(tee.yards.length, 18)
    assert.equal(tee.total, [6749,6225,5260,5105][i])
    assert.equal(tee.yards.slice(0,9).reduce((a:number,b:number) => a+b), [3297,3036,2580,2466][i])
    assert.equal(tee.rating, [72.8,70.1,65.9,69.7][i])
    assert.equal(tee.slope, [130,127,118,123][i])
  }
  assert.deepEqual([tees[1].womenRating, tees[1].womenSlope], [75.8,134])
  assert.deepEqual([tees[2].womenRating, tees[2].womenSlope], [70.4,126])
  const red = await (await app.request(path + '?tee=red')).json()
  assert.equal(holes[2].strokeIndex, 9)
  assert.deepEqual(red.holes.map((h: { strokeIndex: number }) => h.strokeIndex),
    [3,17,5,13,7,1,9,15,11,4,18,10,14,6,2,16,12,8])
})
