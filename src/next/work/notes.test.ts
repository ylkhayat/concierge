import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerStands } from './notes.ts'

test('a card says what became of your answer: kept, sent, or what the agent said of it', () => {
  assert.deepEqual(answerStands({ held: true }, false), { sent: false, words: 'Kept as a note' })
  assert.deepEqual(answerStands({ held: true }, true), { sent: false, words: 'Kept as a note, not sent yet' })
  assert.deepEqual(answerStands({}, true), { sent: true, words: 'Sent to its agent' })
  const at = '2026-01-01T00:00:00.000Z'
  assert.equal(answerStands({ answer: { state: 'done', text: 'It is in.', at } }, true).words, 'Done: It is in.')
  assert.equal(answerStands({ answer: { state: 'needs-you', at } }, true).words, 'Needs you')
})
