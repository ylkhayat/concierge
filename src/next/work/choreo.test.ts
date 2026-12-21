import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BoardOp } from '../../../shared/board.ts'
import { CAP, DWELL, endOf, follows, frameAt, GLIDE_MAX, movesOf, nextAt, planOf, FOLLOW_MS } from './choreo.ts'

const ops: BoardOp[] = [
  { op: 'focus', at: 'a' },
  { op: 'expand', at: 'a' },
  { op: 'box', id: 'n1', in: 'a', title: 'Rule', keep: true },
  { op: 'box', id: 'n2', in: 'b', title: 'Why' },
  { op: 'note', at: 'n2', text: 'hi' },
  { op: 'link', from: 'n1', to: 'n2' },
  { op: 'remove', id: 'n2' },
  { op: 'collapse', at: 'a' },
]
const ten = (n: number): BoardOp[] => Array.from({ length: n }, (_, i) => ({ op: 'focus', at: `k${i}` }))

test('moves: one per op, pins from kept drawings, words that say what', () => {
  const m = movesOf(ops, (k) => (k === 'a' ? 'Auth' : undefined))
  assert.equal(m.length, ops.length)
  assert.deepEqual(
    m.map((x) => x.kind),
    ['focus', 'expand', 'pin', 'add', 'edit', 'link', 'remove', 'collapse'],
  )
  assert.equal(m[0].label, 'Looks at “Auth”')
  assert.equal(m[2].label, 'Pins “Rule”')
  assert.equal(m[2].at, 'a')
  assert.deepEqual(
    m.map((x) => x.op),
    [0, 1, 2, 3, 4, 5, 6, 7],
  )
})
test('pace: each move glides (never a teleport), then dwells a fixed short while; beats follow one another', () => {
  const p = planOf(movesOf(ops.slice(0, 4)))
  for (const b of p.beats) {
    assert.ok(b.dwellMs >= 450 && b.dwellMs <= 700, `${b.kind} ${b.dwellMs}`)
    assert.equal(b.dwellMs, DWELL[b.kind])
    assert.equal(b.showMs, b.startMs + b.glideMs)
    assert.equal(b.endMs, b.showMs + b.dwellMs)
  }
  assert.ok(p.beats[0].glideMs >= 280, 'the first move glides in')
  assert.equal(p.beats[1].glideMs, 0, 'the same place: no glide')
  assert.ok(p.beats[3].glideMs >= 280 && p.beats[3].glideMs <= GLIDE_MAX, 'another place: a glide the eye follows')
  p.beats.slice(1).forEach((b, i) => assert.equal(b.startMs, p.beats[i].endMs))
  assert.equal(p.total, p.beats.at(-1)!.endMs)
})
test('a longer way is a longer glide, up to a cap', () => {
  const m = movesOf([
    { op: 'focus', at: 'a' },
    { op: 'focus', at: 'b' },
  ])
  const near = planOf(m, { dist: () => 50 }).beats[1].glideMs
  const far = planOf(m, { dist: () => 5000 }).beats[1].glideMs
  assert.ok(far > near && far === GLIDE_MAX)
})
test(`cap: past ${CAP} beats the rest is ONE beat, "and N more changes", that applies all of them`, () => {
  const p = planOf(movesOf(ten(10)))
  assert.equal(p.beats.length, CAP)
  assert.equal(p.grouped, 10 - (CAP - 1))
  const last = p.beats.at(-1)!
  assert.equal(last.kind, 'more')
  assert.equal(last.label, `and ${10 - (CAP - 1)} more changes`)
  assert.equal(last.to, 10)
  assert.equal(p.beats[CAP - 2].to, CAP - 1)
  assert.equal(planOf(movesOf(ten(CAP))).grouped, 0)
  assert.equal(planOf(movesOf(ten(CAP + 1))).beats.at(-1)!.label, 'and 2 more changes')
  assert.equal(planOf(movesOf(ten(CAP + 1)), { cap: 3 }).beats.length, 3)
  assert.equal(planOf([]).total, 0)
})
test('frames: ops appear when the pointer arrives, the trail is the step now and the last three', () => {
  const p = planOf(movesOf(ops.slice(0, 5)))
  assert.deepEqual(frameAt(p, -1), { applied: 0, cur: -1, at: undefined, trail: [], done: false })
  const f0 = frameAt(p, 0)
  assert.equal(f0.cur, 0)
  assert.equal(f0.applied, 0, 'travelling: not yet drawn')
  assert.equal(frameAt(p, p.beats[0].showMs).applied, 1)
  const f4 = frameAt(p, p.beats[4].startMs + 1)
  assert.equal(f4.cur, 4)
  assert.deepEqual(
    f4.trail.map((x) => [x.i, x.state, x.age]),
    [
      [1, 'past', 3],
      [2, 'past', 2],
      [3, 'past', 1],
      [4, 'now', 0],
    ],
  )
  assert.equal(f4.at, 'n2')
  const end = frameAt(p, p.total)
  assert.ok(end.done)
  assert.equal(end.applied, 5)
  assert.equal(frameAt(p, p.total + 5000).applied, 5)
})
test('skip: the end frame has everything applied and the same trail', () => {
  const p = planOf(movesOf(ten(9)))
  const e = endOf(p)
  assert.ok(e.done)
  assert.equal(e.applied, 9)
  assert.equal(e.trail.at(-1)!.label, 'and 4 more changes')
  assert.equal(e.trail.length, 4)
})
test('reduced motion: no glide, no wait, every change at once, the same trail', () => {
  const p = planOf(movesOf(ops), { reduced: true })
  assert.equal(p.total, 0)
  assert.ok(p.beats.every((b) => b.glideMs === 0 && b.dwellMs === 0))
  const f = frameAt(p, 0)
  assert.ok(f.done)
  assert.equal(f.applied, ops.length)
  assert.equal(f.trail.length, 4)
  assert.deepEqual(f.trail, endOf(planOf(movesOf(ops))).trail)
})
test('nextAt: the next time something changes', () => {
  const p = planOf(movesOf(ops.slice(0, 2)))
  assert.equal(nextAt(p, -1), 0)
  assert.equal(nextAt(p, 0), p.beats[0].showMs)
  assert.equal(nextAt(p, p.total), undefined)
})
test('follow: only when you look at this board and sent the words a moment ago, or stayed since, or already follow', () => {
  const now = 1_000_000
  const base = { now, looking: true }
  assert.equal(follows({ ...base, askedAt: now - 3000 }), true)
  assert.equal(follows({ ...base, askedAt: now - FOLLOW_MS - 1 }), false, 'sent long ago and you came back')
  assert.equal(
    follows({ ...base, askedAt: now - 90_000, lookingSince: now - 100_000 }),
    true,
    'you stayed since you sent it',
  )
  assert.equal(follows({ ...base, askedAt: now - 90_000, lookingSince: now - 10_000 }), false)
  assert.equal(follows({ ...base }), false, 'no words of yours caused it')
  assert.equal(follows({ ...base, following: true }), true, 'already following here')
  assert.equal(
    follows({ now, looking: false, askedAt: now, following: true }),
    false,
    'not looking: never moves your view',
  )
})
