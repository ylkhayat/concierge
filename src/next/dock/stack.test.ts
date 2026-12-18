import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStack, stackOf } from './stack.ts'

test('one layer shows whole; none shows nothing', () => {
  assert.deepEqual(stackOf({}), { card: 'off', strip: 'off' })
  assert.deepEqual(stackOf({ card: 5 }), { card: 'full', strip: 'off' })
  assert.deepEqual(stackOf({ strip: 5 }), { card: 'off', strip: 'full' })
})
test('two want to show: the newer is whole, the older folds to its line, never both whole', () => {
  assert.deepEqual(stackOf({ card: 9, strip: 5 }), { card: 'full', strip: 'line' })
  assert.deepEqual(stackOf({ card: 5, strip: 9 }), { card: 'line', strip: 'full' })
  assert.deepEqual(stackOf({ card: 5, strip: 5 }), { card: 'full', strip: 'line' })
})
test('the store tells only on a change of form', () => {
  const s = createStack()
  let n = 0
  s.subscribe(() => n++)
  s.want('strip', 1)
  s.want('strip', 1)
  assert.equal(n, 1)
  s.want('card', 2)
  assert.deepEqual(s.get(), { card: 'full', strip: 'line' })
  s.want('card', undefined)
  assert.deepEqual(s.get(), { card: 'off', strip: 'full' })
  s.setHeight(40)
  s.setHeight(40)
  assert.equal(n, 4)
})
