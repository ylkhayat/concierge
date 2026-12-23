import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coast, follow, follower, jump, paceOf, PACE_MAX, PACE_MIN, PUSH } from './follow.ts'

const FRAME = 1000 / 60
/** Runs it a frame at a time; the places, and the sharpest change of speed between two frames (px a frame). */
function run(f: ReturnType<typeof follower>, goal: number[], pace: number, frames = 600) {
  const at: number[][] = [[...f.x]]
  let kick = 0,
    was = f.v.map((v) => v / 60),
    n = 0
  for (; n < frames; n++) {
    const before = [...f.x]
    const on = follow(f, goal, pace, FRAME)
    const sp = f.x.map((x, i) => x - before[i])
    if (on) kick = Math.max(kick, Math.hypot(...sp.map((s, i) => s - was[i])))
    was = sp
    at.push([...f.x])
    if (!on) break
  }
  return { at, kick, frames: n }
}

test('it gets there, exactly, without going past', () => {
  const f = follower([0, 0])
  const { at, frames } = run(f, [1200, -300], paceOf(1237))
  assert.deepEqual(f.x, [1200, -300])
  assert.deepEqual(f.v, [0, 0])
  assert.ok(frames < 70, `there in ${frames} frames`)
  for (const [x, y] of at) assert.ok(x <= 1200.01 && y >= -300.01, 'never past the goal')
  for (let i = 1; i < at.length; i++) assert.ok(at[i][0] >= at[i - 1][0] - 1e-9, 'never back')
})

test('a move starts and ends without a kick, at every length', () => {
  for (const d of [40, 300, 1200, 3000, 6000]) {
    const { kick } = run(follower([0]), [d], paceOf(d))
    assert.ok(kick < 30, `${d}px: the sharpest change of speed is ${kick.toFixed(1)}px a frame`)
  }
})

test('a new goal under way bends the move: place and speed carry on', () => {
  const f = follower([0, 0])
  for (let i = 0; i < 10; i++) follow(f, [1000, 0], paceOf(1000), FRAME) // under way, at speed
  const speed = Math.hypot(...f.v) / 60
  assert.ok(speed > 8, `it is moving (${speed.toFixed(1)}px a frame)`)
  const { kick, at } = run(f, [200, 600], paceOf(900))
  assert.ok(kick < 30, `the turn's sharpest change of speed is ${kick.toFixed(1)}px a frame, never a restart from rest`)
  // the first frame after the new goal still goes on the old way: it is bent, not cut
  assert.ok(at[1][0] > at[0][0])
  assert.deepEqual(f.x, [200, 600])
})

test('let go under way, it comes to rest ahead of where it is, without turning back', () => {
  const f = follower([0])
  for (let i = 0; i < 10; i++) follow(f, [2000], paceOf(2000), FRAME)
  const from = f.x[0],
    pace = paceOf(2000)
  const rest = coast(f, pace)
  assert.ok(rest[0] > from && rest[0] < 2000)
  const { at, kick } = run(f, rest, pace)
  for (let i = 1; i < at.length; i++) assert.ok(at[i][0] >= at[i - 1][0] - 1e-9)
  assert.ok(kick < 30)
})

test('a late frame moves as far as the time that passed; a slept tab does not leap', () => {
  const a = follower([0]),
    b = follower([0])
  follow(a, [500], 12, 16)
  follow(a, [500], 12, 16)
  follow(b, [500], 12, 32)
  assert.ok(Math.abs(a.x[0] - b.x[0]) < 0.01)
  const c = follower([0])
  follow(c, [500], 12, 60_000)
  assert.ok(c.x[0] < 500)
})

test('jump: there at once, at rest', () => {
  const f = follower([0, 0])
  follow(f, [100, 100], 12, 50)
  jump(f, [7, 9])
  assert.deepEqual(
    [f.x, f.v, f.g],
    [
      [7, 9],
      [0, 0],
      [7, 9],
    ],
  )
})

test('the pace: brisk for a hop, slower for a long way, inside its bounds', () => {
  assert.equal(paceOf(10), PACE_MAX)
  assert.equal(paceOf(1e6), PACE_MIN)
  assert.ok(paceOf(3000) < paceOf(1500))
  // (the sharpest push of this follower is 0.23·d·ω²)
  for (const d of [1500, 3000]) assert.ok(0.23 * d * paceOf(d) ** 2 <= PUSH + 1)
})
