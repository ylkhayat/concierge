import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldOf, settlesOf, summaryOf } from './reviews.ts'

test('the concern in one whole sentence of at most 14 words, never the cut title', () => {
  const said =
    '**Medium.** The proration reads the seat state once per loop. So a pause that ends in the middle of the cycle is counted twice and nobody notices it until the invoice.'
  assert.equal(summaryOf(said), 'The proration reads the seat state once per loop.')
  // the first sentence too long: the next whole one that fits
  assert.equal(
    summaryOf(
      'This one sentence is far too long to be a summary because it keeps going on and on and on. Round per line.',
    ),
    'Round per line.',
  )
  // none fits: the first clause, at most 14 words
  const s = summaryOf(
    'this whole thing goes on without any stop at all because the reviewer wrote one very very long line without a full stop',
  )
  assert.ok(s.split(/\s+/).length <= 14, s)
})

test('the rows that fit, the least urgent folded', () => {
  const rows = [
    { key: 'a', sev: 'nit' as const },
    { key: 'b', sev: 'blocker' as const },
    { key: 'c', sev: 'medium' as const, state: 'marked' },
    { key: 'd', sev: 'medium' as const, state: 'reopened' },
  ]
  assert.deepEqual(foldOf(rows, 6), { shown: rows, folded: 0 })
  const f = foldOf(rows, 2)
  assert.deepEqual(
    f.shown.map((r) => r.key),
    ['b', 'd'],
  ) // in their own order
  assert.equal(f.folded, 2)
})

test('which threads a way settles, when its steps say', () => {
  const th = [{ key: 't1', path: 'server/billing/invoice.ts' }, { key: 't2', path: 'server/seats.ts' }, { key: 't3' }]
  assert.deepEqual(settlesOf([{ text: 'Answer all review threads' }], th), ['t1', 't2', 't3'])
  assert.deepEqual(settlesOf([{ text: 'Fix the rounding in invoice.ts' }, { text: 'Publish' }], th), ['t1'])
  assert.equal(settlesOf([{ text: 'Rebase on main' }], th), undefined)
  assert.equal(settlesOf([{ text: 'Answer all threads' }], []), undefined)
})
