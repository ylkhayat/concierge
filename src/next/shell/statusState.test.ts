import assert from 'node:assert/strict'
import { test } from 'node:test'
import { meWord, troubleOf } from './statusState.ts'

test('the foot of the rail says only what is wrong with the page: offline, then an old version', () => {
  assert.equal(troubleOf({ connected: true, stale: false }), undefined)
  assert.equal(troubleOf({ connected: false, stale: true })?.id, 'offline')
  assert.equal(troubleOf({ connected: true, stale: true })?.id, 'reload')
})
test('the dot on you says why: a machine down before a version to take', () => {
  assert.equal(meWord({ down: 0, behind: false }), undefined)
  assert.equal(meWord({ down: 0, behind: true }), 'Update')
  assert.equal(meWord({ down: 1, behind: true }), 'Machine down')
  assert.equal(meWord({ down: 2, behind: false }), '2 machines down')
})
