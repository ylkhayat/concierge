import assert from 'node:assert/strict'
import test from 'node:test'
import { planStack, type Member } from './pipeline.ts'

const m = (number: number, o: Partial<Member> = {}): Member => ({ id: `r#${number}`, number, mine: true, driven: true, step: 'done', fixes: false, ...o })
const nums = (ids: string[] = []) => ids.map((id) => Number(id.split('#')[1]))

test('the land goes from the bottom through every settled PR, when one of them carries something', () => {
  const p = planStack([m(1, { fixes: true }), m(2), m(3, { step: 'ready' }), m(4), m(5, { step: 'busy', lock: 'agent' }), m(6, { step: 'ready' })])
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
  const p = planStack([m(1, { lock: 'smart-rebase', fixes: true }), m(2, { lock: 'smart-rebase', step: 'revise' }), m(3, { step: 'revise' })])
  assert.deepEqual(nums(p.landing), [1, 2])
  assert.equal(p.land, undefined)
  assert.deepEqual(nums(p.start.map((s) => s.id)), [3]) // above the land: its own step goes on
  assert.equal(p.lanes['r#1'], 'landing')
})

test('PR steps start side by side for driven, idle PRs only; none waits for the one below', () => {
  const p = planStack([m(1, { step: 'revise', lock: 'agent' }), m(2, { step: 'fix' }), m(3, { step: 'push' }), m(4, { step: 'revise', driven: false })])
  assert.deepEqual(p.start, [{ id: 'r#2', step: 'fix' }, { id: 'r#3', step: 'push' }])
})

test('publish by itself: ticked, every driven PR settled, and no failed land waiting for you', () => {
  const ok = [m(1, { step: 'ready' }), m(2, { fixes: true })]
  assert.equal(planStack(ok, { auto: true }).auto, true)
  assert.equal(planStack(ok).auto, false)
  assert.equal(planStack([...ok, m(3, { step: 'yours' })], { auto: true }).auto, false)
  assert.equal(planStack([m(1, { step: 'ready', landFailed: true }), m(2)], { auto: true }).auto, false)
})

test('the count covers the driven PRs with a way to go; finished ones drop out', () => {
  const p = planStack([m(1, { step: 'ready' }), m(2), m(3, { step: 'yours' }), m(4, { step: 'revise' }), m(5, { driven: false, step: 'yours' })])
  assert.deepEqual(p.counts, { busy: 0, todo: 1, yours: 1, ready: 1, done: 1 })
  assert.equal(p.goal, 3)
})

test('the old align may move a stack only when nobody drives it, no side branch waits and nothing runs', () => {
  assert.equal(planStack([m(1, { driven: false }), m(2, { driven: false })]).alignable, true)
  assert.equal(planStack([m(1, { driven: false, fixes: true }), m(2, { driven: false })]).alignable, false)
  assert.equal(planStack([m(1), m(2, { driven: false })]).alignable, false)
  assert.equal(planStack([m(1, { driven: false, lock: 'agent', step: 'busy' }), m(2, { driven: false })]).alignable, false)
})

test('a PR behind the one below it (pushed to directly) is restacked by the land, and still leaves the align free', () => {
  assert.deepEqual(nums(planStack([m(1), m(2, { behind: true }), m(3)]).land?.ids), [1, 2, 3])
  assert.equal(planStack([m(1, { driven: false }), m(2, { driven: false, behind: true })]).alignable, true)
})
