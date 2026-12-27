import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeWords, hasCodeWords, plainWords } from './codeWords.ts'

test('a line is cut where its backticks are', () => {
  assert.deepEqual(codeWords('Where is `createSeat` defined?'), [
    { text: 'Where is ' },
    { text: 'createSeat', code: true },
    { text: ' defined?' },
  ])
  assert.deepEqual(codeWords('`a b`, then `c`'), [
    { text: 'a b', code: true },
    { text: ', then ' },
    { text: 'c', code: true },
  ])
  assert.deepEqual(codeWords('nothing here'), [{ text: 'nothing here' }])
  assert.deepEqual(codeWords(''), [])
})
test('one backtick, a fence and a backtick in a word are words', () => {
  for (const s of ['it`s 5` long', '```ts', 'press ` to open', '` spaced `', 'a``b', 'one `\nline`'])
    assert.ok(!hasCodeWords(s), s)
})
test('read aloud, the marks are gone', () => {
  assert.equal(plainWords('Why does `createSeat` call `audit.log`?'), 'Why does createSeat call audit.log?')
})
