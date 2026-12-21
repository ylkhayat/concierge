// A skill's history: one version per text, named for where it came from, with what was proposed against it and what
// became of that; a proposal made against an older text is stale.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Proposal } from './skillHealthStore.ts'
import type { SkillScore } from './skillScore.ts'
import { blobsIn, isStale, MAX_VERSIONS, noteProposal, recordVersion, type Version } from './skillVersions.ts'

const score = (overall: number): SkillScore => ({
  overall,
  axes: [{ id: 'lean', label: 'Lean', score: overall, why: '', rules: [] }],
})
const read = (hash: string, overall = 50, at = '2026-12-01T00:00:00Z') => ({
  hash,
  commit: `c-${hash}`,
  tokens: 100,
  score: score(overall),
  at,
})
const prop = (over: Partial<Proposal> = {}): Proposal => ({
  key: 's/x',
  name: 'x',
  place: 's',
  owned: true,
  base: { 'SKILL.md': 'b1' },
  hunks: [{ id: 'h1', file: 'SKILL.md', start: 3, old: ['a'], new: [], tag: 'cut', rule: 'dup-within', why: '' }],
  origin: 'rules',
  status: 'pending',
  tokensBefore: 100,
  tokensAfter: 80,
  at: '2026-12-02T00:00:00Z',
  skillHash: 'A',
  ...over,
})

test('the same text refreshes its version; new text is a new one, numbered on', () => {
  let l = recordVersion(undefined, read('A', 40)).list
  assert.equal(l.length, 1)
  assert.equal(l[0].from, 'first')
  const r = recordVersion(l, read('A', 45, '2026-12-03T00:00:00Z'))
  assert.equal(r.changed, false)
  assert.equal(r.list.length, 1)
  assert.equal(r.list[0].overall, 45)
  assert.equal(r.list[0].seen, '2026-12-03T00:00:00Z')
  l = recordVersion(r.list, read('B', 60)).list
  assert.deepEqual(
    l.map((v) => [v.n, v.hash, v.from, v.commit]),
    [
      [1, 'A', 'first', 'c-A'],
      [2, 'B', 'upstream', 'c-B'],
    ],
  )
})

test('a version an approved change made names its commit; a revert back to an earlier text says so', () => {
  let l = recordVersion(undefined, read('A')).list
  const c = {
    sha: 'abc1234',
    branch: 'concierge/skill-x',
    base: 'main',
    pr: 'https://github.com/o/r/pull/7',
    repo: 'o/r',
  }
  const committed = prop({ status: 'committed', commit: c, resultHash: 'B' })
  l = noteProposal(l, committed)
  l = recordVersion(l, read('B', 80), [committed]).list
  assert.equal(l[1].from, 'approved')
  assert.equal(l[1].by?.sha, 'abc1234')
  assert.equal(l[1].by?.pr, c.pr)
  // the proposal record is gone from the store (replaced): the event on version 1 still names what it makes
  const again = recordVersion(l.slice(0, 1), read('B', 80)).list
  assert.equal(again[1].from, 'approved')
  // reverted: the text comes back to A
  const undone = { ...committed, status: 'reverted' as const }
  l = noteProposal(l, undone)
  l = recordVersion(l, read('A', 50), [undone]).list
  assert.equal(l[2].from, 'reverted')
  assert.equal(l[2].same, 1)
  assert.equal(l[2].by?.sha, 'abc1234')
})

test('the history is bounded; numbers count on', () => {
  let l: Version[] = []
  for (let i = 0; i < MAX_VERSIONS + 5; i++) l = recordVersion(l, read(`h${i}`)).list
  assert.equal(l.length, MAX_VERSIONS)
  assert.equal(l[0].n, 6)
  assert.equal(l[l.length - 1].n, MAX_VERSIONS + 5)
  assert.equal(blobsIn({ a: l }).size, MAX_VERSIONS)
})

test('a proposal sits on the version it was made against, with its outcome kept current', () => {
  let l = recordVersion(undefined, read('A')).list
  l = recordVersion(l, read('B')).list
  const p = prop({ skillHash: 'A', after: score(70) })
  l = noteProposal(l, p)
  assert.equal(l[0].proposals.length, 1)
  assert.equal(l[1].proposals.length, 0)
  assert.equal(l[0].proposals[0].outcome, 'pending')
  assert.equal(l[0].proposals[0].overallAfter, 70)
  assert.equal(l[0].proposals[0].edits, 1)
  // a skipped hunk counts out
  l = noteProposal(l, { ...p, hunks: p.hunks.map((h) => ({ ...h, decision: 'reject' as const })) })
  assert.equal(l[0].proposals.length, 1)
  assert.equal(l[0].proposals[0].edits, 0)
  // stale once the skill moved on
  l = noteProposal(l, { ...p, stale: { at: '2026-12-04T00:00:00Z', was: 'A' } })
  assert.equal(l[0].proposals[0].outcome, 'stale')
  assert.ok(l[0].proposals[0].done)
  // without a hash: the newest version
  l = noteProposal(l, prop({ at: '2026-12-05T00:00:00Z', skillHash: undefined }))
  assert.equal(l[1].proposals.length, 1)
})

test('isStale: a pending proposal made against another text', () => {
  assert.equal(isStale(prop({ skillHash: 'A' }), 'A', {}), false)
  assert.equal(isStale(prop({ skillHash: 'A' }), 'B', {}), true)
  assert.equal(isStale(prop({ skillHash: 'A', status: 'committed' }), 'B', {}), false)
  // an older proposal without the hash: by its files
  assert.equal(isStale(prop({ skillHash: undefined }), 'B', { 'SKILL.md': 'b1' }), false)
  assert.equal(isStale(prop({ skillHash: undefined }), 'B', { 'SKILL.md': 'b2' }), true)
})
