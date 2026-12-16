import assert from 'node:assert/strict'
import test from 'node:test'
import { interruptedRuns } from './actions.ts'
import { onceIn } from './effects.ts'

test('after a rebase, your own branch follows only when nothing of yours is lost', async () => {
  const { localMove } = await import('./actions.ts')
  assert.equal(localMove({ exists: false, atOld: false, behindOld: false, checkedOut: false }), 'none')
  assert.equal(localMove({ exists: true, atOld: true, behindOld: true, checkedOut: false }), 'ref')
  assert.equal(localMove({ exists: true, atOld: false, behindOld: true, checkedOut: true }), 'checkout')
  assert.equal(localMove({ exists: true, atOld: false, behindOld: false, checkedOut: false }), 'keep') // unpushed commits
})

// the live case: after Publish, #5856's fixes landed and the push moved its head, but state kept the old head until the next sync,
// so the old head's red CI showed again (no fix pending, nothing purple left)
test('a push of ours moves the PR head at once: the old head red is gone, a new head red still shows', async () => {
  const { movedTo } = await import('./actions.ts')
  const { ciRed } = await import('./flow.ts')
  const red = (sha: string) => ({ sha, state: 'failure' as const, sig: `${sha}|CI passed@17:08:50Z` })
  const prs = {
    a: { repo: 'o/r', number: 5856, headSha: 'h1', ci: red('h1') },
    b: { repo: 'o/r', number: 5860, headSha: 'k1', ci: red('k1') }, // not moved: keeps its red
    c: { repo: 'o/other', number: 5856, headSha: 'z1', ci: red('z1') }, // same number, other repo: untouched
  } as any
  assert.equal(ciRed(prs.a), true)
  movedTo('o/r', [{ p: { number: 5856 }, to: 'h2' }], prs)
  assert.equal(prs.a.headSha, 'h2')
  assert.equal(ciRed(prs.a), false, 'the old head red is not the new head verdict')
  assert.equal(ciRed(prs.b), true)
  assert.equal(prs.c.headSha, 'z1')
  // the sync reads the new head: green stays green, a new failure is red again
  prs.a.ci = { sha: 'h2', state: 'success' }
  assert.equal(ciRed(prs.a), false)
  prs.a.ci = red('h2')
  assert.equal(ciRed(prs.a), true)
  // a finished run's steps are dropped as the sync would on a moved head; a move to the same head changes nothing
  prs.b.job = {
    state: 'done',
    endedAt: new Date(Date.now() - 600_000).toISOString(),
    next: { steps: ['Publish'], decisions: [], actions: [] },
  }
  movedTo('o/r', [{ p: { number: 5860 }, to: 'k1' }], prs)
  assert.deepEqual(prs.b.job.next.steps, ['Publish'])
  movedTo('o/r', [{ p: { number: 5860 }, to: 'k2' }], prs)
  assert.deepEqual(prs.b.job.next.steps, [])
})

test("what a restart cut runs again once: a stack's run as one, each of its PRs told; an older interruption and other tools are left", () => {
  const led: Record<string, string> = {},
    took = (k: string) => onceIn(led, k, 600_000, Date.parse('2026-01-01T00:00:00Z'))
  const op = (action: string, label: string, o: object = {}) => ({
    action,
    label,
    state: 'failed' as const,
    interrupted: true,
    ...o,
  })
  const cutOps: Parameters<typeof interruptedRuns>[0] = [
    ['o/r#11', op('smart-rebase', 'Smart rebase (stack of 3)', { scope: 'stack' })],
    ['o/r#12', op('smart-rebase', 'Smart rebase (stack of 3)', { scope: 'stack' })],
    ['o/r#13', op('smart-rebase', 'Smart rebase (stack of 3)', { scope: 'stack' })],
    ['o/r#20', op('smart-rebase', 'Smart rebase', { scope: 'this' })],
    ['o/r#31', op('publish', 'Smart publish (stack of 2)')],
    ['o/r#32', op('publish', 'Smart publish (stack of 2)')],
    ['o/r#40', op('rerun-ci', 'Re-run failed checks', { scope: 'this' })], // not one that resumes by itself
    ['o/r#41', op('smart-rebase', 'Smart rebase', { interrupted: false })], // failed on its own: yours to retry
    ['o/r#42', op('smart-rebase', 'Smart rebase', { state: 'done' })],
  ]
  const runs = interruptedRuns(cutOps, took)
  assert.deepEqual(
    runs.map((r) => [r.id, r.action, r.scope, r.notes]),
    [
      ['o/r#11', 'smart-rebase', 'stack', ['o/r#11', 'o/r#12', 'o/r#13']],
      ['o/r#20', 'smart-rebase', 'this', ['o/r#20']],
      ['o/r#32', 'publish', 'stack', ['o/r#31', 'o/r#32']], // no scope kept: from its topmost PR, as the stack
    ],
  )
  assert.equal(runs[0].text, 'Concierge restarted while it was rebasing: nothing was pushed. It runs again now.')
  assert.equal(
    runs[2].text,
    'Concierge restarted while it was publishing. It runs again now, and lands only what is still left.',
  ) // its fast part may have landed
  // the same interruption again (a second start within minutes): nothing runs twice
  assert.deepEqual(interruptedRuns(cutOps, took), [])
})
