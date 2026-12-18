import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AHEAD, aheadCandidates, type AheadWorld } from './explainAhead.ts'
import type { Pr } from './store.ts'

const pr = (n: number, over: Partial<Pr> = {}) =>
  ({
    id: `a/b#${n}`,
    repo: 'a/b',
    number: n,
    headSha: `sha${n}`,
    closed: false,
    dismissed: false,
    mine: true,
    requested: false,
    ...over,
  }) as unknown as Pr
const world = (over: Partial<AheadWorld> = {}): AheadWorld => ({
  on: true,
  overBudget: false,
  spentToday: 1,
  dailyBudget: 20,
  hasRepo: () => true,
  queued: 0,
  ...over,
})
const ids = (xs: Pr[]) => xs.map((p) => p.number)

test('a new PR of yours or one you review is explained ahead; never someone else', () => {
  const prs = [pr(1), pr(2, { mine: false, requested: true }), pr(3, { mine: false, requested: false })]
  assert.deepEqual(ids(aheadCandidates(prs, world({ queued: 0 }))), [1, 2])
  assert.ok(!ids(aheadCandidates(prs, world())).includes(3))
})

test('a new head is explained again; the same head, queued, running or given up on is not', () => {
  const st = (state: string, headSha: string) =>
    ({ explain: { state, headSha, queuedAt: '' } }) as unknown as Partial<Pr>
  const prs = [
    pr(1, st('done', 'old1')), // moved on: yes
    pr(2, st('done', 'sha2')), // whole already
    pr(3, st('queued', 'sha3')),
    pr(4, st('running', 'sha4')),
    pr(5, st('failed', 'sha5')), // failed for this head: not again unasked
    pr(6, st('cancelled', 'sha6')),
  ]
  assert.deepEqual(ids(aheadCandidates(prs, world({ queued: 0 }))), [1])
})

test('closed, dismissed, no checkout, waiting on the codebase map: left alone', () => {
  const prs = [pr(1, { closed: true }), pr(2, { dismissed: true }), pr(3), pr(4, { explainAfterBase: true })]
  assert.deepEqual(ids(aheadCandidates(prs, world({ hasRepo: () => false }))), [])
  assert.deepEqual(ids(aheadCandidates(prs, world())), [3])
})

test('the budget and the knob stop it; only a couple at a time; yours first', () => {
  const prs = [pr(1, { mine: false, requested: true }), pr(2), pr(3), pr(4)]
  assert.deepEqual(aheadCandidates(prs, world({ on: false })), [])
  assert.deepEqual(aheadCandidates(prs, world({ overBudget: true })), [])
  assert.deepEqual(aheadCandidates(prs, world({ spentToday: 10, dailyBudget: 20 })), []) // half the day is gone
  assert.equal(aheadCandidates(prs, world({ spentToday: 9.9, dailyBudget: 20 })).length, AHEAD.perPoll)
  assert.equal(aheadCandidates(prs, world({ dailyBudget: null, spentToday: 500 })).length, AHEAD.perPoll) // no daily cap set
  assert.deepEqual(ids(aheadCandidates(prs, world())), [2, 3]) // yours before the one you review
  assert.deepEqual(ids(aheadCandidates(prs, world({ queued: 1 }))), [2]) // one already going
  assert.deepEqual(aheadCandidates(prs, world({ queued: 2 })), [])
})
