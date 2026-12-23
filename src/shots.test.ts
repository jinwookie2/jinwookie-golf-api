import test from 'node:test'
import assert from 'node:assert/strict'
import { marks } from './schemas/shots.js'
import { trackView } from './services/shots.js'

const tee = { lat: 0, lng: 0, accuracyMeters: 3, at: '2026-06-14T10:00:00Z',
  club: { id: 'c4d23fb2-1606-49d7-b683-94385f2e184a', name: 'Driver' } }
const ball = { ...tee, lat: .002, club: { ...tee.club, name: '7i' } }
const finish = { ...ball, lat: .0024, club: null }
test('club tap closes one shot and starts another, finish and undo preserve history', () => {
  const view = (list: unknown[]) => trackView({ revision: 1, marks: list }).shots
  assert.deepEqual(view([tee, ball]).map(s => s.distanceYards && Math.round(s.distanceYards)), [243,null])
  assert.deepEqual(view([tee, ball, finish]).map(s => Math.round(s.distanceYards!)), [243,49])
  assert.equal(view([tee])[0].distanceYards, null)
  assert.deepEqual(trackView(null).marks, [])
})
test('reject malformed positions, orphan finishes and reversed times', () => {
  for (const list of [[finish], [tee, finish, finish], [{...tee, lat: 91}],
    [tee, {...ball, at:'2025-01-01T00:00:00Z'}]]) assert.equal(marks.safeParse(list).success, false)
})
