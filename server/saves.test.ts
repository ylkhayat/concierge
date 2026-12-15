import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entriesOf } from './merge.ts'
import { quiet, SAFETY_EVERY, Saver } from './saves.ts'

const T0 = Date.parse('2026-06-01T12:00:00.000Z'),
  old = '2026-05-01T00:00:00.000Z'
/** A state with busy and quiet entries, and a saver that has it all as written. */
function loaded(n = 30) {
  const state: Record<string, any> = { prs: {}, execs: {}, fixes: {}, replies: {}, autoStart: false }
  state.prs['o/r#1'] = { id: 'o/r#1', closed: false, updatedAt: old, title: 'open' }
  state.prs['o/r#2'] = { id: 'o/r#2', closed: true, updatedAt: old, title: 'closed long ago' }
  state.execs.live = { id: 'live', state: 'running', queuedAt: old }
  for (let i = 0; i < n; i++)
    state.execs[`e${i}`] = { id: `e${i}`, state: 'done', queuedAt: old, endedAt: old, summary: 'x'.repeat(100) }
  state.fixes.f1 = { id: 'f1', state: 'pending', at: old, patch: 'p' }
  state.fixes.f2 = { id: 'f2', state: 'landed', at: old, endedAt: old, patch: 'q'.repeat(500) }
  state.replies.r1 = { id: 'r1', text: 'hello' }
  const last = new Map<string, string>()
  for (const [k, v] of entriesOf(state)) last.set(k, JSON.stringify(v))
  const s = new Saver(state, last)
  assert.deepEqual(s.changes(T0), []) // the first pass reads everything, and nothing changed
  assert.equal(s.read.entries, last.size)
  return { state, s, last }
}
const keys = (c: { key: string }[]) => c.map((x) => x.key).sort()

test('quiet: a run that ended, a closed PR, a fix that landed a while ago; never one still open', () => {
  const now = T0
  assert.ok(quiet('fixes/a', { state: 'landed', endedAt: old }, now))
  assert.ok(quiet('fixes/a', { state: 'spent', endedAt: old }, now))
  assert.ok(quiet('fixes/a', { state: 'superseded', endedAt: old }, now))
  assert.ok(!quiet('fixes/a', { state: 'pending', at: old }, now))
  assert.ok(!quiet('fixes/a', { state: 'failed', endedAt: old }, now)) // a failed one can be repaired and go back to pending
  assert.ok(!quiet('fixes/a', { state: 'landed', endedAt: new Date(now - 60_000).toISOString() }, now)) // just ended
  assert.ok(!quiet('fixes/a', { state: 'landed' }, now))
  assert.ok(quiet('execs/a', { state: 'done', endedAt: old }, now))
  assert.ok(!quiet('replies/a', { state: 'landed', endedAt: old }, now))
})

test('a save that names what it changed reads only that', () => {
  const { state, s } = loaded()
  state.prs['o/r#1'].title = 'renamed'
  state.execs.e3.summary = 'changed late' // a quiet one, named: written at once
  s.touch('prs/o/r#1')
  s.touch('execs/e3')
  const c = s.changes(T0 + 1000)
  assert.deepEqual(keys(c), ['execs/e3', 'prs/o/r#1'])
  assert.equal(s.read.entries, 2)
  assert.equal(JSON.parse(c.find((x) => x.key === 'prs/o/r#1')!.value!).title, 'renamed')
  assert.ok(!s.owes())
  assert.deepEqual(s.changes(T0 + 2000), [])
  assert.equal(s.read.entries, 0)
})

test('a named entry that is gone is written as deleted; a new one as new; a top-level value by its name', () => {
  const { state, s, last } = loaded()
  delete state.replies.r1
  state.replies.r2 = { id: 'r2' }
  state.autoStart = true
  s.touch('replies/r1')
  s.touch('replies/r2')
  s.touch('autoStart')
  s.touch('replies/never-there')
  assert.deepEqual(
    s.changes(T0 + 1000).sort((a, b) => a.key.localeCompare(b.key)),
    [
      { key: 'autoStart', value: 'true' },
      { key: 'replies/r1', value: null },
      { key: 'replies/r2', value: '{"id":"r2"}' },
    ],
  )
  assert.ok(!last.has('replies/r1'))
  assert.ok(last.has('replies/r2'))
})

test('a map named whole ("settings") is written entry by entry, as a save that reads everything writes it', () => {
  const { state, s, last } = loaded()
  state.settings = { maxJobs: 3, timezone: 'Europe/Berlin' }
  s.touch('settings')
  assert.deepEqual(
    s.changes(T0 + 1000).sort((a, b) => a.key.localeCompare(b.key)),
    [
      { key: 'settings/maxJobs', value: '3' },
      { key: 'settings/timezone', value: '"Europe/Berlin"' },
    ],
  )
  state.settings.maxJobs = 4
  delete state.settings.timezone
  s.touch('settings')
  assert.deepEqual(
    s.changes(T0 + 2000).sort((a, b) => a.key.localeCompare(b.key)),
    [
      { key: 'settings/maxJobs', value: '4' },
      { key: 'settings/timezone', value: null },
    ],
  )
  delete state.settings
  s.touch('settings')
  assert.deepEqual(s.changes(T0 + 3000), [{ key: 'settings/maxJobs', value: null }])
  assert.ok(![...last.keys()].some((k) => k.startsWith('settings')))
  // and the same as the whole pass would have it: nothing left to write
  assert.deepEqual(s.changes(T0 + 4000, true), [])
})

test("a save that doesn't say what changed reads every entry that may still change, and none of the quiet ones at once", () => {
  const { state, s, last } = loaded()
  state.prs['o/r#1'].title = 'renamed'
  state.execs.live.phase = 'build'
  state.replies.r3 = { id: 'r3' }
  delete state.fixes.f1
  s.unnamed()
  const c = s.changes(T0 + 1000)
  assert.deepEqual(keys(c), ['execs/live', 'fixes/f1', 'prs/o/r#1', 'replies/r3'])
  assert.equal(c.find((x) => x.key === 'fixes/f1')!.value, null)
  // the busy ones (the open PR, the live run, replies, autoStart) and one slice of the 32 quiet ones
  const busy = 5
  assert.ok(s.read.entries > busy && s.read.entries < busy + 8, `read ${s.read.entries}`)
  assert.ok(s.owes()) // the rest of the round
  assert.ok(last.has('replies/r3'))
})

test('a change made late to a quiet entry is written within one round, a slice a pass, with no further save', () => {
  const { state, s } = loaded(60)
  state.execs.e7.summary = 'a late word'
  state.fixes.f2.why = 'said afterwards'
  state.prs['o/r#2'].title = 'retitled after it closed'
  s.unnamed()
  const got: string[] = []
  let passes = 0,
    most = 0
  for (let t = T0 + 1000; s.owes() || passes === 0; t += 1000) {
    got.push(...keys(s.changes(t)))
    passes++
    most = Math.max(most, s.read.entries)
    assert.ok(passes <= 20, 'the round ends')
  }
  assert.deepEqual(got.sort(), ['execs/e7', 'fixes/f2', 'prs/o/r#2'])
  assert.ok(passes >= 10 && passes <= 16, `${passes} passes`)
  assert.ok(most < 20, `no pass read them all (the most: ${most} of 67)`)
  assert.ok(!s.owes())
  assert.deepEqual(s.changes(T0 + 60_000), [])
  assert.equal(s.read.entries, 0) // and then nothing is read until the next save
})

test('a quiet entry changed after the round passed it is caught by the round that follows', () => {
  const { state, s } = loaded(60)
  s.unnamed()
  let t = T0 + 1000
  for (let i = 0; i < 5; i++, t += 1000) s.changes(t) // a round is under way
  for (let i = 0; i < 60; i++) state.execs[`e${i}`].note = 'all of them, mid-round'
  s.unnamed()
  const got = new Set<string>()
  for (let i = 0; i < 40 && (s.owes() || i === 0); i++, t += 1000) for (const c of s.changes(t)) got.add(c.key)
  assert.equal(got.size, 60)
  assert.ok(!s.owes())
})

test('the whole pass (the last save before a stop) writes everything that changed, quiet or not, and deletions', () => {
  const { state, s } = loaded()
  state.execs.e1.summary = 'late'
  state.fixes.f2.why = 'late'
  state.prs['o/r#1'].title = 'x'
  delete state.execs.e2
  const c = s.changes(T0 + 1000, true)
  assert.deepEqual(keys(c), ['execs/e1', 'execs/e2', 'fixes/f2', 'prs/o/r#1'])
  assert.ok(!s.owes())
})

test('the safety net: with every save named, the busy pass still runs by the clock and says what a writer forgot to name', () => {
  const { state, s } = loaded()
  const warn = console.warn,
    said: string[] = []
  console.warn = (m: string) => {
    said.push(m)
  }
  try {
    state.prs['o/r#1'].title = 'named'
    s.touch('prs/o/r#1')
    state.replies.r1.text = 'changed, and not named'
    assert.deepEqual(keys(s.changes(T0 + 1000)), ['prs/o/r#1'])
    state.prs['o/r#1'].title = 'named again'
    s.touch('prs/o/r#1')
    assert.deepEqual(keys(s.changes(T0 + SAFETY_EVERY - 1000)), ['prs/o/r#1']) // not yet
    state.prs['o/r#1'].title = 'and again'
    s.touch('prs/o/r#1')
    assert.deepEqual(keys(s.changes(T0 + SAFETY_EVERY + 1000)), ['prs/o/r#1', 'replies/r1'])
    assert.deepEqual(s.missed, ['replies/r1'])
    assert.match(said.join('\n'), /1 entry changed without being named in a save \(replies\/r1\)/)
    // nothing saved since: the clock alone starts nothing
    while (s.owes()) s.changes(T0 + SAFETY_EVERY + 2000)
    assert.deepEqual(s.changes(T0 + 3 * SAFETY_EVERY), [])
    assert.equal(s.read.entries, 0)
  } finally {
    console.warn = warn
  }
})

test('what another machine changed (written into `last` by whoever applied it) is not written again', () => {
  const { state, s, last } = loaded()
  state.replies.r1 = { id: 'r1', text: 'from the other machine' }
  last.set('replies/r1', JSON.stringify(state.replies.r1))
  s.unnamed()
  assert.deepEqual(s.changes(T0 + 1000), [])
})
