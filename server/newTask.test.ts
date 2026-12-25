import { test } from 'node:test'
import assert from 'node:assert/strict'
import { titleOf, TITLE_MAX } from './app/newTask.ts'

test('a ticket’s title is the words’ first sentence or line, with a capital, cut at a word', () => {
  assert.equal(titleOf('fix the flaky login test'), 'Fix the flaky login test')
  assert.equal(titleOf('Fix the flaky login test. It fails one run in ten on CI.'), 'Fix the flaky login test')
  assert.equal(titleOf('add a header row\nto the csv export, please'), 'Add a header row')
  assert.equal(titleOf('  rename   v2. to  v3  '), 'Rename v2. to v3') // a short "sentence" is no sentence
  const long = titleOf(`refactor ${'the billing proration path '.repeat(8)}`)
  assert.ok(long.length <= TITLE_MAX + 1 && long.endsWith('…') && !/\s…$/.test(long), long)
})
