import assert from 'node:assert/strict'
import test from 'node:test'
import { addWatches, runCheck, tickWatches, wakeText, watchesIn, withoutWatch, type Watch } from './watch.ts'
import { proseOf } from './next.ts'

// the live case: #5869's agent couldn't rerun lint while run 48054975435 was in progress, and asked you to do it later
const msg = 'Lint is still running.\n\n```deck-watch\n[{"check": "gh run view 48054975435 --json status -q .status | grep -qx completed", "then": "gh run rerun 48054975435 --failed", "every": 60, "for": 120}]\n```'

test('a deck-watch block is read; a broken or empty one is nothing', () => {
  assert.deepEqual(watchesIn(msg), [{ check: 'gh run view 48054975435 --json status -q .status | grep -qx completed', then: 'gh run rerun 48054975435 --failed', every: 60, for: 120 }])
  assert.deepEqual(watchesIn('no block'), [])
  assert.deepEqual(watchesIn('```deck-watch\nnot json\n```'), [])
  assert.deepEqual(watchesIn('```deck-watch\n[{"check": "", "then": "x"}, {"check": "true"}]\n```'), []) // both fields, not empty
  assert.equal(watchesIn('```deck-watch\n{"check": "true", "then": "go"}\n```').length, 1) // one object, not an array: fine
  assert.equal(watchesIn('```deck-watch\n' + JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ check: `c${i}`, then: 't' }))) + '\n```').length, 5) // at most 5
})

test('the block never shows in the chat', () => {
  assert.equal(withoutWatch(msg), 'Lint is still running.\n')
  assert.equal(proseOf(msg), 'Lint is still running.')
})

test('recording: bounds on interval and time, the same check from the same run replaces the old one', () => {
  const all: Record<string, Watch> = {}, now = Date.parse('2026-12-08T12:00:00Z')
  const [w] = addWatches(all, 'o/r#5869', 'o/r', [{ check: 'c', then: 't', every: 1, for: 99999 }], now)
  assert.equal(w.every, 30) // never more often than every 30s
  assert.equal(w.until, '2026-12-09T00:00:00.000Z') // at most 12 hours
  assert.equal(addWatches(all, 'o/r#5869', 'o/r', [{ check: 'c', then: 't2' }], now)[0].every, 60) // default 60s
  assert.equal(Object.keys(all).length, 1) // replaced, not added
  assert.equal(Object.values(all)[0].then, 't2')
  addWatches(all, 'exec:abc', 'o/r', [{ check: 'c', then: 't' }], now) // another run, the same check: its own
  assert.equal(Object.keys(all).length, 2)
})

test('the tick: not yet → kept; held → woken once and gone; out of time → woken as failed; each at its own interval', async () => {
  let t = Date.parse('2026-12-08T12:00:00Z')
  const all: Record<string, Watch> = {}
  addWatches(all, 'pr-a', 'o/r', [{ check: 'a', then: 'rerun a', every: 60, for: 10 }], t)
  addWatches(all, 'pr-b', 'o/r', [{ check: 'b', then: 'rerun b', every: 300, for: 10 }], t)
  const ok: Record<string, boolean> = { a: false, b: false }, checked: string[] = [], woke: string[] = []
  const tick = () => tickWatches(all, async (w) => { checked.push(w.check); return { ok: ok[w.check], out: '' } }, (w, met) => { woke.push(`${w.key}:${met}`); return true }, () => t)
  assert.equal(await tick(), true); assert.deepEqual(checked, ['a', 'b']); assert.deepEqual(woke, []) // both checked once, neither holds
  t += 30_000; assert.equal(await tick(), false); assert.equal(checked.length, 2) // too soon for either
  t += 31_000; await tick(); assert.deepEqual(checked, ['a', 'b', 'a']) // a's minute is up, b waits its 5
  ok.a = true; t += 61_000; await tick(); assert.deepEqual(woke, ['pr-a:true']); assert.equal(Object.keys(all).length, 1) // a held: woken, gone
  t += 600_000; await tick(); assert.deepEqual(woke, ['pr-a:true', 'pr-b:false']); assert.equal(Object.keys(all).length, 0) // b ran out of time
  t += 600_000; await tick(); assert.equal(woke.length, 2) // nothing woken twice
})

test('a run that can\'t take the wake now keeps the watch for the next pass', async () => {
  const all: Record<string, Watch> = {}
  addWatches(all, 'k', 'o/r', [{ check: 'c', then: 't' }])
  await tickWatches(all, async () => ({ ok: true, out: '' }), () => false)
  assert.equal(Object.keys(all).length, 1)
})

test('the check runs as a real command: exit 0 holds, anything else does not, its output is kept short', async () => {
  assert.deepEqual(await runCheck('echo done; exit 0', undefined), { ok: true, out: 'done' })
  assert.equal((await runCheck('exit 3', undefined)).ok, false)
  assert.equal((await runCheck('printf "running\\n" | grep -qx completed', undefined)).ok, false)
  assert.equal((await runCheck('printf "completed\\n" | grep -qx completed', undefined)).ok, true)
  assert.equal((await runCheck('seq 1 100', undefined)).out, '96\n97\n98\n99\n100')
})

test('what the agent is told says what it meant to do, held or not', () => {
  const w = { check: 'c', then: 'rerun the failed jobs', out: 'completed', at: '2026-12-08T12:00:00Z', until: '2026-12-08T14:00:00Z' } as Watch
  assert.match(wakeText(w, true), /holds now.*completed.*rerun the failed jobs/)
  assert.match(wakeText(w, false), /never held.*120 minutes.*rerun the failed jobs/)
})
