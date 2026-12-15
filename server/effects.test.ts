import { test } from 'node:test'
import assert from 'node:assert/strict'
import { onceIn } from './effects.ts'

test('an act is done once per key, again after its time, and old keys go', () => {
  const l: Record<string, string> = {},
    t = Date.parse('2026-01-01T00:00:00Z')
  assert.equal(onceIn(l, 'a', 1000, t), true)
  assert.equal(onceIn(l, 'a', 1000, t + 500), false)
  assert.equal(onceIn(l, 'b', 1000, t + 500), true)
  assert.equal(onceIn(l, 'a', 1000, t + 1500), true) // its time passed
  onceIn(l, 'c', 1000, t + 8 * 86_400_000)
  assert.deepEqual(Object.keys(l), ['c'])
})
