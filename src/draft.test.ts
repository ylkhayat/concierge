import { test } from 'node:test'
import assert from 'node:assert/strict'
import { give, typedBy } from './draft.ts'

test('what a suggestion or an asked passage put in the box is not counted as words you typed', () => {
  give('pr:a', 'answer the open threads ')
  assert.equal(typedBy('pr:a', 'answer the open threads and keep it short'), 'and keep it short')
  assert.equal(typedBy('pr:a', 'answer the open threads'), 'answer the open threads') // (sent: the next is yours)
  give('pr:a', 'why $& so')
  assert.equal(typedBy('pr:a', 'why $& so'), '')
  assert.equal(typedBy('pr:b', ' mine '), 'mine')
})
