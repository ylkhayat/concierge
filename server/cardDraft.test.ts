import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldSoFar } from './discussions.ts'

test('a card being written: each field as far as it has come', () => {
  assert.equal(fieldSoFar('', 'status'), undefined)
  assert.equal(fieldSoFar('{"status": "Ready for', 'status'), 'Ready for')
  assert.equal(fieldSoFar('{"status": "Ready", "short": "Bills no', 'status'), 'Ready')
  assert.equal(fieldSoFar('{"status": "Ready", "short": "Bills no', 'short'), 'Bills no')
  assert.equal(fieldSoFar('{"status": "Ready", "short": "a \\"quote\\" and\\nline', 'short'), 'a "quote" and\nline')
  // cut in the middle of an escape: what came before it
  assert.equal(fieldSoFar('{"short": "half \\', 'short'), 'half ')
  assert.equal(fieldSoFar('{"short": "caf\\u00', 'short'), 'caf')
})
