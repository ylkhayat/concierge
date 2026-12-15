import assert from 'node:assert/strict'
import test from 'node:test'
import { planStack, type Member } from './pipeline.ts'

const m = (number: number, o: Partial<Member> = {}): Member => ({
  id: `r#${number}`,
  number,
  mine: true,
  driven: true,
  step: 'done',
  fixes: false,
  ...o,
})
const nums = (ids: string[] = []) => ids.map((id) => Number(id.split('#')[1]))

test('the land goes from the bottom through every settled PR, when one of them carries something', () => {
  const p = planStack([
    m(1, { fixes: true }),
    m(2),
    m(3, { step: 'ready' }),
    m(4),
    m(5, { step: 'busy', lock: 'agent' }),
    m(6, { step: 'ready' }),
  ])
  assert.deepEqual(nums(p.land?.ids), [1, 2, 3, 4]) // #4 carries nothing but sits on #3: restacked too. #5 works: #6 lands later
  assert.deepEqual(nums(p.land?.post), [3])
  assert.equal(p.land?.fixes, 2)
  assert.deepEqual(p.stop, { id: 'r#5', lane: 'busy' }) // where its reach ends, and why
  assert.deepEqual(nums(p.sides), [1])
})

test('a PR out of automatic runs with nothing left is finished, so the land goes past it', () => {
  // driveStepOf gives done for it (side.ts): the plan only has to keep going
  const p = planStack([m(1, { fixes: true }), m(2, { step: 'done' }), m(3, { fixes: true })])
  assert.deepEqual(nums(p.land?.ids), [1, 2, 3])
  // finished PRs above the last fix come along (the 27-PR stack's top two were left on the old head)
  assert.deepEqual(nums(planStack([m(1, { fixes: true }), m(2), m(3)]).land?.ids), [1, 2, 3])
})

test('nothing below the tip may run: one working at the bottom holds the land, one above it does not', () => {
  assert.equal(planStack([m(1, { lock: 'agent', step: 'busy' }), m(2, { fixes: true })]).land, undefined)
  assert.deepEqual(nums(planStack([m(1, { fixes: true }), m(2, { lock: 'agent', step: 'busy' })]).land?.ids), [1])
})

test('a land running holds every PR it covers; nothing else lands or starts there meanwhile', () => {
  const p = planStack([
    m(1, { lock: 'smart-rebase', fixes: true }),
    m(2, { lock: 'smart-rebase', step: 'revise' }),
    m(3, { step: 'revise' }),
  ])
  assert.deepEqual(nums(p.landing), [1, 2])
  assert.equal(p.land, undefined)
  assert.deepEqual(nums(p.start.map((s) => s.id)), [3]) // above the land: its own step goes on
  assert.equal(p.lanes['r#1'], 'landing')
})

test('PR steps start side by side for driven, idle PRs only; none waits for the one below', () => {
  const p = planStack([
    m(1, { step: 'revise', lock: 'agent' }),
    m(2, { step: 'fix' }),
    m(3, { step: 'push' }),
    m(4, { step: 'revise', driven: false }),
  ])
  assert.deepEqual(p.start, [
    { id: 'r#2', step: 'fix' },
    { id: 'r#3', step: 'push' },
  ])
})

test('the count covers the driven PRs with a way to go; finished ones drop out', () => {
  const p = planStack([
    m(1, { step: 'ready' }),
    m(2),
    m(3, { step: 'yours' }),
    m(4, { step: 'revise' }),
    m(5, { driven: false, step: 'yours' }),
  ])
  assert.deepEqual(p.counts, { busy: 0, todo: 1, yours: 1, ready: 1, done: 1 })
  assert.equal(p.goal, 3)
})

test('the old align may move a stack only when nobody drives it, no side branch waits and nothing runs', () => {
  assert.equal(planStack([m(1, { driven: false }), m(2, { driven: false })]).alignable, true)
  assert.equal(planStack([m(1, { driven: false, fixes: true }), m(2, { driven: false })]).alignable, false)
  assert.equal(planStack([m(1), m(2, { driven: false })]).alignable, false)
  assert.equal(
    planStack([m(1, { driven: false, lock: 'agent', step: 'busy' }), m(2, { driven: false })]).alignable,
    false,
  )
})

test('a PR behind the one below it (pushed to directly) is restacked by the land, and still leaves the align free', () => {
  assert.deepEqual(nums(planStack([m(1), m(2, { behind: true }), m(3)]).land?.ids), [1, 2, 3])
  assert.equal(planStack([m(1, { driven: false }), m(2, { driven: false, behind: true })]).alignable, true)
})

test('a PR waiting on you below holds nothing: the land starts at the lowest one with something to land', () => {
  const p = planStack([m(1, { step: 'yours' }), m(2), m(3, { step: 'ready' }), m(4)])
  assert.deepEqual(nums(p.land?.ids), [3, 4]) // #1 and #2 keep their heads
  assert.deepEqual(nums(p.land?.post), [3])
})

test('a PR that waits on you in the middle is restacked, not a wall: the land goes on to the ready ones above', () => {
  const p = planStack([m(1, { step: 'ready' }), m(2, { step: 'yours' }), m(3, { step: 'ready' }), m(4)])
  assert.deepEqual(nums(p.land?.ids), [1, 2, 3, 4])
  assert.deepEqual(nums(p.land?.post), [1, 3]) // nothing is posted for the one that waits on you
  assert.equal(p.land?.fixes, 2)
  assert.equal(p.stop, undefined)
})

test('the 22-PR stack: red CI low (yours) with ready PRs above lands them all in one Publish', () => {
  const ms = [
    m(5844, { step: 'yours' }),
    m(5845, { step: 'yours' }),
    m(5846),
    m(5847),
    m(5848, { fixes: true }),
    m(5849),
    m(5850, { step: 'yours' }),
    m(5851, { step: 'yours' }),
    m(5852, { step: 'yours' }),
    m(5853),
    m(5856, { fixes: true }),
    m(5857, { step: 'ready' }),
    m(5858, { fixes: true }),
    m(5859, { fixes: true }),
    m(5860, { fixes: true }),
    m(5861, { step: 'ready' }),
  ]
  const p = planStack(ms)
  assert.deepEqual(nums(p.land?.ids), [5848, 5849, 5850, 5851, 5852, 5853, 5856, 5857, 5858, 5859, 5860, 5861]) // from the lowest with fixes; those below keep their heads
  assert.equal(p.land?.fixes, 7)
})

test('one working, or about to (Drive starts it), still stops the land where it is; a lock too', () => {
  assert.deepEqual(
    nums(
      planStack([m(1, { fixes: true }), m(2, { step: 'yours' }), m(3, { step: 'revise' }), m(4, { fixes: true })]).land
        ?.ids,
    ),
    [1, 2],
  )
  assert.deepEqual(
    nums(
      planStack([
        m(1, { fixes: true }),
        m(2, { step: 'yours' }),
        m(3, { step: 'busy', lock: 'agent' }),
        m(4, { fixes: true }),
      ]).land?.ids,
    ),
    [1, 2],
  )
  assert.deepEqual(planStack([m(1, { fixes: true }), m(2, { step: 'yours' }), m(3, { step: 'fix' })]).stop, {
    id: 'r#3',
    lane: 'todo',
  })
})

test('only PRs that wait on you, nothing to carry: no land at all', () => {
  assert.equal(planStack([m(1, { step: 'yours' }), m(2, { step: 'yours' }), m(3)]).land, undefined)
})

// the live case: #5869 was the last open PR of a merged stack (its stack read []), 4 fixes waiting, Publish said nothing was ready
test('a stack of one (the rest merged) lands its fixes', () => {
  assert.deepEqual(planStack([]).land, undefined) // no members: nothing to land (why index.ts planOf never passes [] for an open PR)
  for (const step of ['ready', 'done', 'yours'] as const) {
    const p = planStack([m(5869, { step, fixes: true, driven: false })])
    assert.deepEqual(nums(p.land?.ids), [5869], step)
    assert.equal(p.land?.fixes, 1)
  }
  assert.deepEqual(nums(planStack([m(5869, { step: 'ready', driven: false })]).land?.post), [5869]) // drafts only: posted
  assert.equal(planStack([m(5869, { step: 'busy', lock: 'agent', fixes: true })]).land, undefined) // its agent works: wait
})
