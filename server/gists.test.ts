import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigOf } from './deps.ts'
import { LONG, gistOf, todoOf } from './gists.ts'

test('gists: a short comment is its own summary; a long one is summarised once, by its words', () => {
  const long = 'x'.repeat(LONG + 1),
    other = 'y'.repeat(LONG + 1)
  assert.deepEqual(todoOf(['short', undefined, long, long, other], {}), [long, other])
  const kept = { [sigOf(long)]: 'It is all x.' }
  assert.deepEqual(todoOf([long, other], kept), [other])
  assert.equal(gistOf(long, kept), 'It is all x.')
  assert.equal(gistOf(`${long}!`, kept), undefined) // an edited comment is not the one that was summarised
  assert.equal(gistOf('short', { [sigOf('short')]: 'never read' }), undefined)
})
