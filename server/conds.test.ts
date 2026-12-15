import test from 'node:test'
import assert from 'node:assert/strict'
import { condEnding, condFromCheck, factsOf, NO_CHECKS_MS, type Cond, type PrFacts } from './conds.ts'

const at = Date.parse('2026-12-09T12:00:00Z')
const open = (x: Partial<PrFacts> = {}): PrFacts => ({ state: 'OPEN', mergeable: 'MERGEABLE', head: 'aaa', ...x })
const ci = (c: Partial<Cond> = {}): Cond => ({
  kind: 'ci-green',
  pr: 6065,
  head: 'aaa',
  since: new Date(at).toISOString(),
  ...c,
})

test('CI on a PR ends every way it can: green, red, and blocked with the reason', () => {
  assert.equal(condEnding(ci(), open({ ci: { sha: 'aaa', state: 'success' } }), at).end, 'held')
  const red = condEnding(ci(), open({ ci: { sha: 'aaa', state: 'failure', failing: ['lint'] } }), at)
  assert.equal(red.end, 'failed')
  assert.match(red.why, /red.*lint/)
  // #6065: a conflict, so GitHub never starts its checks. It waited six hours on "no checks reported"
  const conflict = condEnding(ci(), open({ mergeable: 'CONFLICTING' }), at)
  assert.equal(conflict.end, 'blocked')
  assert.equal(conflict.action, 'smart-rebase')
  assert.match(conflict.why, /conflicts with its base/)
  assert.equal(
    condEnding(ci(), open({ mergeable: 'CONFLICTING', ci: { sha: 'aaa', state: 'success' } }), at).end,
    'held',
  ) // checks that did run still say
  assert.equal(condEnding(ci(), open({ state: 'CLOSED' }), at).end, 'blocked')
  assert.equal(condEnding(ci(), open({ state: 'MERGED' }), at).end, 'held')
})

test('no checks: waits a while after a push, then says no workflow runs; a new push starts the wait again', () => {
  assert.equal(condEnding(ci(), open(), at + 60_000).end, undefined) // just pushed
  assert.equal(condEnding(ci(), open({ mergeable: 'UNKNOWN' }), at + NO_CHECKS_MS * 2).end, undefined) // GitHub still working it out
  assert.match(condEnding(ci(), open(), at + NO_CHECKS_MS + 60_000).why, /no workflow runs/)
  const c = ci()
  assert.equal(condEnding(c, open({ head: 'bbb' }), at + NO_CHECKS_MS * 3).end, undefined) // a new head: its own wait
  assert.equal(c.head, 'bbb')
  assert.equal(condEnding(ci(), open({ ci: { sha: 'aaa', state: 'pending' } }), at + NO_CHECKS_MS * 3).end, undefined) // running
})

test('merged: held once merged, blocked once closed without it', () => {
  assert.equal(condEnding(ci({ kind: 'merged' }), open({ state: 'MERGED' }), at).end, 'held')
  assert.equal(condEnding(ci({ kind: 'merged' }), open({ state: 'CLOSED' }), at).end, 'blocked')
  assert.equal(condEnding(ci({ kind: 'merged' }), open(), at).end, undefined)
})

test('the facts as gh prints them; and the watches written before conditions were data', () => {
  const f = factsOf(
    JSON.stringify({ state: 'OPEN', mergeable: 'CONFLICTING', headRefOid: 'aaa', statusCheckRollup: [] }),
  )!
  assert.deepEqual([f.mergeable, f.ci], ['CONFLICTING', undefined])
  assert.equal(factsOf('not json'), undefined)
  assert.deepEqual(condFromCheck('o=$(gh pr checks 6065 -R o/r 2>&1); s=$?; …'), { kind: 'ci-green', pr: 6065 })
  assert.deepEqual(condFromCheck('gh pr view 12 -R o/r --json state -q .state | grep -qx MERGED'), {
    kind: 'merged',
    pr: 12,
  })
  assert.equal(condFromCheck('make test'), undefined)
})

test('an offer to watch CI on a PR that conflicts offers the rebase in its place; anything else stays', async () => {
  const { pastBlocked } = await import('./conds.ts')
  const d: { title: string; steps: import('./moves.ts').Move[] }[] = [
    {
      title: 'Publish',
      steps: [
        { act: 'publish', need: 'must', text: 'Push' },
        { act: 'watch', need: 'must', text: 'CI on #6065 goes green', cond: 'ci-green', pr: 6065 },
      ],
    },
  ]
  const conflicting = pastBlocked(d, () => ({ mergeable: 'CONFLICTING' }))
  assert.deepEqual(
    conflicting[0].steps.map((m) => [m.act, m.action]),
    [
      ['publish', undefined],
      ['action', 'smart-rebase'],
    ],
  )
  assert.match(conflicting[0].steps[1].text, /Rebase #6065/)
  assert.equal(pastBlocked(d, () => ({ mergeable: 'MERGEABLE' }))[0].steps[1].act, 'watch')
  assert.equal(
    pastBlocked(d, () => ({ mergeable: 'CONFLICTING', ci: { sha: 'a', state: 'failure' } }))[0].steps[1].act,
    'watch',
  ) // CI did run: it says
  assert.equal(pastBlocked(d, () => undefined)[0].steps[1].act, 'watch') // a PR not known: as offered
})
