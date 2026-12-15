import assert from 'node:assert/strict'
import { test } from 'node:test'
import { add, due, taken, type Outbox } from './outbox.ts'

const T0 = '2026-01-01T00:00:00.000Z',
  at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString()

test('a wake is owed until a session takes it', () => {
  const box: Outbox = {}
  const id = add(box, 'exec:r1', 'The watch held: CI is green', T0)
  assert.deepEqual(
    due(box, 'exec:r1', Date.parse(T0)).map((o) => o.text),
    ['The watch held: CI is green'],
  )
  assert.deepEqual(due(box, 'o/r#1', Date.parse(T0)), [])
  assert.equal(taken(box, id), true)
  assert.deepEqual(due(box, 'exec:r1', Date.parse(T0)), [])
  assert.equal(taken(box, id), false) // taken once
})

test('the same text to the same run is owed once; another text or another run is its own', () => {
  const box: Outbox = {}
  const a = add(box, 'exec:r1', 'result', T0),
    b = add(box, 'exec:r1', 'result', at(5))
  assert.equal(a, b)
  assert.equal(box[a].at, T0) // its first time stands: the day counts from when it was first owed
  assert.notEqual(add(box, 'exec:r1', 'another result', at(6)), a)
  assert.notEqual(add(box, 'exec:r2', 'result', at(7)), a)
  assert.deepEqual(
    due(box, undefined, Date.parse(at(8))).map((o) => [o.key, o.text]),
    [
      ['exec:r1', 'result'],
      ['exec:r1', 'another result'],
      ['exec:r2', 'result'],
    ],
  ) // oldest first
})

test('what nobody took in a day is dropped, on a read and on the next add', () => {
  const box: Outbox = {}
  add(box, 'exec:r1', 'old', T0)
  add(box, 'exec:r1', 'newer', at(23 * 60))
  assert.deepEqual(
    due(box, 'exec:r1', Date.parse(at(24 * 60 + 1))).map((o) => o.text),
    ['newer'],
  )
  add(box, 'o/r#1', 'x', at(48 * 60))
  assert.deepEqual(
    Object.values(box).map((o) => o.text),
    ['x'],
  )
})
