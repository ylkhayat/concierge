import assert from 'node:assert/strict'
import test from 'node:test'
import { nowOf, pathOf, type Stop } from './path.ts'

const states = (s: Stop[]) => Object.fromEntries(s.map((x) => [x.key, x.state]))

test('a PR knowing nothing: every stop later, none done, nowhere to be', () => {
  const s = pathOf({ pr: {} })
  assert.deepEqual(
    s.map((x) => x.key),
    ['asked', 'threads', 'ci', 'base', 'published', 'approved', 'merged'],
  )
  assert.ok(s.every((x) => x.state === 'later'))
  assert.equal(nowOf(s), undefined)
})

test('a PR with a question, open threads, red CI: the question is now, CI blocked, the rest later', () => {
  const s = pathOf({
    pr: {
      questions: 1,
      threads: { open: 6, total: 12 },
      ci: 'failure',
      conflicts: false,
      unpublished: true,
      approved: false,
      merged: false,
    },
  })
  assert.deepEqual(states(s), {
    asked: 'now',
    threads: 'later',
    ci: 'blocked',
    base: 'done',
    published: 'later',
    approved: 'later',
    merged: 'later',
  })
  assert.equal(nowOf(s)?.todo, 'Answer its question')
  assert.equal(s.find((x) => x.key === 'threads')?.count, '6 of 12')
  assert.equal(s.find((x) => x.key === 'ci')?.todo, 'Fix CI') // a block says what clears it, wherever it is
})

test('each stop as the one you are at', () => {
  const all = {
    questions: 0,
    threads: { open: 0, total: 3 },
    ci: 'success' as const,
    conflicts: false,
    unpublished: false,
    approved: true,
    merged: true,
  }
  assert.ok(pathOf({ pr: all }).every((x) => x.state === 'done'))
  assert.equal(nowOf(pathOf({ pr: { ...all, threads: { open: 2, total: 3 } } }))?.todo, 'Settle 2 threads')
  assert.equal(nowOf(pathOf({ pr: { ...all, ci: 'pending' } }))?.todo, 'Wait for CI')
  assert.deepEqual(nowOf(pathOf({ pr: { ...all, ci: 'failure' } })), {
    key: 'ci',
    label: 'CI green',
    state: 'blocked',
    todo: 'Fix CI',
  })
  assert.equal(nowOf(pathOf({ pr: { ...all, conflicts: true } }))?.state, 'blocked')
  assert.equal(nowOf(pathOf({ pr: { ...all, unpublished: true } }))?.todo, 'Publish the fixes')
  assert.equal(nowOf(pathOf({ pr: { ...all, approved: false } }))?.todo, 'Ask for a re-review')
  assert.equal(nowOf(pathOf({ pr: { ...all, merged: false } }))?.todo, 'Merge it')
})

test('an unknown stop before a known one is later, and the known one is where you are', () => {
  const s = pathOf({ pr: { threads: { open: 1, total: 1 } } })
  assert.equal(states(s).asked, 'later')
  assert.equal(nowOf(s)?.key, 'threads')
})

test("a ticket: started, plan, built, PR; then its PR's stops", () => {
  const t = pathOf({ ticket: { started: true, planned: false } })
  assert.deepEqual(states(t), { started: 'done', plan: 'now', built: 'later', pr: 'later' })
  assert.equal(nowOf(t)?.todo, 'Agree the plan')
  const w = pathOf({ ticket: { started: true, planned: true, built: true, pr: { questions: 0, ci: 'pending' } } })
  assert.deepEqual(w.map((x) => x.key).slice(0, 5), ['started', 'plan', 'built', 'pr', 'asked'])
  assert.equal(states(w).pr, 'done')
  assert.equal(nowOf(w)?.key, 'ci')
  assert.ok(pathOf({ ticket: {} }).every((x) => x.state === 'later'))
})

test('"Merge it" is where you are only when every stop before it is known to be done', () => {
  const s = pathOf({ pr: { merged: false } }) // (a PR an agent is still reading: nothing else known)
  assert.equal(states(s).merged, 'later')
  assert.equal(nowOf(s), undefined)
  const t = pathOf({ pr: { questions: 0, threads: { open: 0, total: 1 }, ci: 'success', merged: false } })
  assert.equal(nowOf(t), undefined) // (its base, its fixes and its approval are not known yet)
})
