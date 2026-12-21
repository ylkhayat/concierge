import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rankEntries, score } from './paletteRank.ts'

const e = (key: string, label: string, group: string, ref?: string) => ({ key, label, group, ref })
const all = [
  e('c:inbox', 'Go to Inbox', 'Go to'),
  e('c:work', 'Go to Work', 'Go to'),
  e('c:sync', 'Refresh', 'Commands'),
  e('p1', 'Fix billing proration', 'Pull requests', '#102'),
  e('t1', 'Billing seat paused', 'Tickets', 'AC-200'),
]

test('nothing typed: recent first, then Go to, then Commands; no PRs or tickets', () => {
  const r = rankEntries(all, '', ['t1', 'c:sync'])
  assert.deepEqual(
    r.map((x) => `${x.group}:${x.key}`),
    ['Recent:t1', 'Recent:c:sync', 'Go to:c:inbox', 'Go to:c:work', 'Commands:c:sync'],
  )
})

test('a recent key that no longer exists, or twice, is skipped', () => {
  assert.deepEqual(
    rankEntries(all, '', ['gone', 't1', 't1'])
      .filter((x) => x.group === 'Recent')
      .map((x) => x.key),
    ['t1'],
  )
})

test('typed: every word must match, groups are not interleaved, the best group first', () => {
  const r = rankEntries(all, 'billing', [])
  assert.deepEqual(
    r.map((x) => x.group),
    ['Tickets', 'Pull requests'], // the ticket's title starts with the word: its group leads
  )
  assert.deepEqual(
    rankEntries(all, 'go', []).map((x) => x.key),
    ['c:inbox', 'c:work'],
  )
  assert.deepEqual(
    rankEntries(all, 'ac-200', []).map((x) => x.key),
    ['t1'],
  )
  assert.deepEqual(rankEntries(all, 'billing nope', []), [])
})

test('an exact id beats a prefix, a prefix beats a title', () => {
  assert.equal(score(e('a', 'x', 'Tickets', 'AC-20'), ['ac-20']), 4)
  assert.equal(score(e('a', 'x', 'Tickets', 'AC-200'), ['ac-20']), 3)
  assert.equal(score(e('a', 'ac-20 thing', 'Tickets'), ['ac-20']), 2)
})
