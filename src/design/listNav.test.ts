import assert from 'node:assert/strict'
import { test } from 'node:test'
import { move, navKey, typeTo } from './listNav.ts'

test('the arrows move through a list and wrap at its ends', () => {
  assert.equal(move('next', -1, 3), 0)
  assert.equal(move('next', 2, 3), 0)
  assert.equal(move('prev', 0, 3), 2)
  assert.equal(move('prev', -1, 3), 2)
  assert.equal(move('first', 2, 3), 0)
  assert.equal(move('last', 0, 3), 2)
  assert.equal(move('next', 0, 0), -1)
})
test('a column moves with up and down, a row with left and right (and up and down too)', () => {
  assert.equal(navKey('ArrowDown'), 'next')
  assert.equal(navKey('ArrowRight'), undefined)
  assert.equal(navKey('ArrowRight', 'row'), 'next')
  assert.equal(navKey('ArrowUp', 'row'), 'prev')
  assert.equal(navKey('Home'), 'first')
  assert.equal(navKey('a'), undefined)
})
test('typing goes to the next row that starts with the letters', () => {
  const rows = ['Rebase', 'Reply', 'Publish', 'Stop', 'Restart']
  assert.equal(typeTo('p', 0, rows), 2)
  assert.equal(typeTo('r', 0, rows), 1) // not the one it is on
  assert.equal(typeTo('rr', 1, rows), 4) // the same letter again: the next of them
  assert.equal(typeTo('res', 0, rows), 4)
  assert.equal(typeTo('re', 0, rows), 0) // typing on may stay
  assert.equal(typeTo('x', 0, rows), -1)
  assert.equal(typeTo('s', -1, rows), 3)
})
