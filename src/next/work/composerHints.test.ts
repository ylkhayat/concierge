import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitHints, hintsOf } from './composerHints.ts'

test('hints: "c" only when answering, "/" and "@" where there are actions', () => {
  assert.deepEqual(
    hintsOf({ answering: true, commands: true }).map((h) => h.keys),
    ['c', '/', '@', 'Enter'],
  )
  assert.deepEqual(
    hintsOf({}).map((h) => h.keys),
    ['Enter'],
  )
})

test('at most two stand beside the box, the rest wait in the tip', () => {
  const f = fitHints(hintsOf({ answering: true, commands: true }), 100)
  assert.deepEqual(
    f.shown.map((h) => h.keys),
    ['c', '/'],
  )
  assert.deepEqual(
    f.more.map((h) => h.keys),
    ['@', 'Enter'],
  )
})

test('a hint that does not fit goes to the tip whole, never cut', () => {
  const all = hintsOf({ commands: true })
  assert.deepEqual(
    fitHints(all, 14).shown.map((h) => h.keys),
    ['/'],
  )
  assert.equal(fitHints(all, 3).shown.length, 0)
  assert.equal(fitHints(all, 3).more.length, all.length)
})
