import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { isLong, wordsOf } from './layout/give.ts'

test('the words of a part are its plain text, joined as the page shows them', () => {
  assert.equal(wordsOf('Approve'), 'Approve')
  assert.equal(wordsOf(['Approve ', 1000]), 'Approve 1000')
  assert.equal(wordsOf(12), '12')
})

test("a part that holds a node has no words of its own: the node is its caller's to cut", () => {
  assert.equal(wordsOf(['Approve ', createElement('span', { key: 'n' }, '12')]), undefined)
  assert.equal(wordsOf(undefined), undefined)
  assert.equal(wordsOf(false), undefined)
})

test('short words keep their width on a crowded line, long ones may be cut', () => {
  assert.equal(isLong('Go'), false)
  assert.equal(isLong('Running'), false)
  assert.equal(isLong('Waiting on you'), true)
  assert.equal(isLong(undefined), false)
})
