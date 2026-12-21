import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blocks, lineOps } from './diff.ts'
import { blockLabels, costOf, firstPick, pickOn } from './timeline.ts'

const vs = [1, 2, 3, 4].map((n) => ({ n, hash: `h${n}` }))

test('firstPick: the newest against the one before it; nothing to compare with one version', () => {
  assert.deepEqual(firstPick(vs), { from: 'h3', to: 'h4' })
  assert.equal(firstPick(vs.slice(0, 1)), undefined)
})

test('pickOn: a click compares a version with the one before it; shift-click pairs it with the one shown', () => {
  assert.deepEqual(pickOn(vs, firstPick(vs), 'h2', false), { from: 'h1', to: 'h2' })
  assert.deepEqual(pickOn(vs, firstPick(vs), 'h1', false), { from: 'h1', to: 'h4' }) // the first: against the newest
  // shift: the older on the left, whichever was clicked first
  assert.deepEqual(pickOn(vs, { from: 'h1', to: 'h2' }, 'h4', true), { from: 'h2', to: 'h4' })
  assert.deepEqual(pickOn(vs, { from: 'h3', to: 'h4' }, 'h1', true), { from: 'h1', to: 'h4' })
  const now = { from: 'h3', to: 'h4' }
  assert.equal(pickOn(vs, now, 'h4', true), now) // the same one again changes nothing
  assert.equal(pickOn(vs, now, 'nope', false), now)
})

test("costOf: a run under a version, from its own effect, else the next version's before", () => {
  const effects = [
    { version: 2, before: { usd: 6.4, runs: 22 }, after: { usd: 6.2, runs: 31 } },
    { version: 3, before: { usd: 6.2, runs: 31 }, after: { usd: 4.2, runs: 40 } },
  ]
  assert.equal(costOf(effects, 1), 6.4)
  assert.equal(costOf(effects, 2), 6.2)
  assert.equal(costOf(effects, 3), 4.2)
  assert.equal(costOf(effects, 4), undefined)
})

test("blockLabels: fixed findings on a block's old lines, open ones on its new lines, once each", () => {
  const ops = lineOps(['a', 'merge it', 'c', 'd'], ['a', 'rebase it', 'c', 'd', 'git worktree add'])
  const bs = blocks(ops)
  const fixed = [{ rule: 'concierge-conflict', file: 'SKILL.md', lines: [2, 2] as [number, number] }]
  const open = [
    { rule: 'concierge-conflict', file: 'SKILL.md', lines: [5, 5] as [number, number] },
    { rule: 'concierge-conflict', file: 'SKILL.md', lines: [5, 5] as [number, number] },
    { rule: 'elsewhere', file: 'OTHER.md', lines: [5, 5] as [number, number] },
  ]
  const l = blockLabels(bs, 'SKILL.md', fixed, open)
  assert.deepEqual(l.get(bs[0].from), [{ rule: 'concierge-conflict', line: 2, fixed: true }])
  assert.deepEqual(l.get(bs[1].from), [{ rule: 'concierge-conflict', line: 5, fixed: false }])
  assert.equal(blockLabels(bs, 'OTHER.md', fixed, []).size, 0)
})
