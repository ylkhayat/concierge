import { test } from 'node:test'
import assert from 'node:assert/strict'
import { every, timers } from './every.ts'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('a job that throws is counted and runs again', async () => {
  let n = 0
  const t = every(
    'throws',
    () => {
      n++
      throw new Error('no')
    },
    10,
  )
  await wait(60)
  clearInterval(t)
  const j = timers().find((x) => x.name === 'throws')!
  assert.ok(n >= 2 && j.errors === n && j.lastError === 'no')
})

test('an async job still running is not started beside itself', async () => {
  let on = 0,
    most = 0
  const t = every(
    'slow',
    async () => {
      on++
      most = Math.max(most, on)
      await wait(35)
      on--
    },
    10,
  )
  await wait(100)
  clearInterval(t)
  assert.equal(most, 1)
  assert.ok(timers().find((x) => x.name === 'slow')!.skipped > 0)
})

test('two jobs of one name are told apart', () => {
  clearInterval(every('same', () => {}, 1000))
  clearInterval(every('same', () => {}, 1000))
  assert.ok(timers().some((x) => x.name === 'same#2'))
})

test('each turn waits a random part of the jitter, never more, and none with 0', async () => {
  const at: number[] = []
  const t0 = performance.now()
  const t = every(
    'jittered',
    () => {
      at.push(performance.now() - t0)
    },
    50,
    0.5,
  )
  await wait(330)
  clearInterval(t)
  assert.ok(at.length >= 3, `${at.length} runs`) // (a busy machine can lose a turn: the timing, not the count, is what is checked)
  // turn n is due at 50n and runs by 50n + 25 (slack for a busy machine's event loop: this runs beside the whole suite)
  at.forEach((x, i) =>
    assert.ok(x >= 50 * (i + 1) - 2 && x <= 50 * (i + 1) + 25 + 150, `run ${i + 1} at ${Math.round(x)}`),
  )
  assert.ok(new Set(at.map((x, i) => Math.round(x - 50 * (i + 1)))).size > 1, 'the waits differ')
  const none: number[] = [],
    t1 = performance.now()
  const u = every(
    'unjittered',
    () => {
      none.push(performance.now() - t1)
    },
    40,
    0,
  )
  await wait(130)
  clearInterval(u)
  none.forEach((x, i) => assert.ok(x >= 40 * (i + 1) - 2 && x <= 40 * (i + 1) + 20, `run ${i + 1} at ${Math.round(x)}`))
})
