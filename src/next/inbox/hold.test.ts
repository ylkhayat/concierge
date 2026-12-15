import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hold, pillOf } from './hold.ts'

const rows = (...keys: string[]) => keys.map((key) => ({ key, why: key }))

test('nothing waits out while the live list is what is shown', () => {
  const h = hold(rows('a', 'b'), rows('a', 'b'))
  assert.deepEqual([h.rows.map((r) => r.key), h.added, h.moved, h.pending], [['a', 'b'], 0, false, false])
  assert.equal(pillOf(h), '')
})

test('a new row waits behind the pill: what is on screen does not move', () => {
  const h = hold(rows('a', 'b'), rows('n', 'a', 'm', 'b'))
  assert.deepEqual(
    h.rows.map((r) => r.key),
    ['a', 'b'],
  )
  assert.deepEqual([h.added, h.moved, h.pending, pillOf(h)], [2, false, true, '2 new'])
})

test('a new order waits too', () => {
  const h = hold(rows('a', 'b', 'c'), rows('c', 'a', 'b'))
  assert.deepEqual(
    h.rows.map((r) => r.key),
    ['a', 'b', 'c'],
  )
  assert.deepEqual([h.added, h.moved, pillOf(h)], [0, true, 'New order'])
})

test('a row that stopped waiting stays in its place, marked gone', () => {
  const h = hold(rows('a', 'b', 'c'), rows('a', 'c'))
  assert.deepEqual(
    h.rows.map((r) => [r.key, !!r.gone]),
    [
      ['a', false],
      ['b', true],
      ['c', false],
    ],
  )
  assert.deepEqual([h.added, h.moved, h.pending, pillOf(h)], [0, false, true, 'Clear done'])
})

test('a row still live is drawn as it is now: its words change in place', () => {
  const h = hold(rows('a'), [{ key: 'a', why: 'now red' }])
  assert.equal(h.rows[0].why, 'now red')
  assert.equal(h.pending, false)
})
