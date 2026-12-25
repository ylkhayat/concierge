import assert from 'node:assert/strict'
import { test } from 'node:test'
import { movedWords, sigOf, snapOf, standOf, type Dep } from './deps.ts'

const dep = (id: string, v: unknown, label = id): Dep => ({
  id,
  kind: 'setting',
  label,
  value: String(v),
  sig: sigOf(v),
})

test('what a thing rests on: the same while nothing moved, then changed or new, and nothing known with no snapshot', () => {
  const then = [dep('appetite', 6, 'Appetite'), dep('method', 'agile', 'Method')]
  const snap = snapOf(then)
  assert.deepEqual(
    standOf(then, snap).map((d) => d.state),
    ['same', 'same'],
  )
  const now = [dep('appetite', 4, 'Appetite'), dep('method', 'agile', 'Method'), dep('plan:x', 'Knows me', 'Knows me')]
  const stand = standOf(now, snap)
  assert.deepEqual(
    stand.map((d) => d.state),
    ['changed', 'same', 'new'],
  )
  assert.equal(movedWords(stand), 'Appetite (now: 4); Knows me (now: Knows me), new')
  assert.deepEqual(
    standOf(now, undefined).map((d) => d.state),
    ['same', 'same', 'same'],
  )
  // the same value is the same letters, whatever made it
  assert.equal(sigOf({ a: 1 }), sigOf({ a: 1 }))
  assert.notEqual(sigOf({ a: 1 }), sigOf({ a: 2 }))
})
