import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entriesOf } from './merge.ts'
import { quiet, SAFETY_EVERY, Saver } from './saves.ts'

const T0 = Date.parse('2026-06-01T12:00:00.000Z'),
  old = '2026-05-01T00:00:00.000Z'
/** A save that worked: what the pass lists is written, and said so. */
const saved = (s: Saver, now?: number, whole?: boolean) => {
  const c = s.changes(now, whole)
  s.commit(c)
  return c
}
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
  assert.deepEqual(saved(s, T0), []) // the first pass reads everything, and nothing changed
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
  const c = saved(s, T0 + 1000)
  assert.deepEqual(keys(c), ['execs/e3', 'prs/o/r#1'])
  assert.equal(s.read.entries, 2)
  assert.equal(JSON.parse(c.find((x) => x.key === 'prs/o/r#1')!.value!).title, 'renamed')
  assert.ok(!s.owes())
  assert.deepEqual(saved(s, T0 + 2000), [])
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
    saved(s, T0 + 1000).sort((a, b) => a.key.localeCompare(b.key)),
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
    saved(s, T0 + 1000).sort((a, b) => a.key.localeCompare(b.key)),
    [
      { key: 'settings/maxJobs', value: '3' },
      { key: 'settings/timezone', value: '"Europe/Berlin"' },
    ],
  )
  state.settings.maxJobs = 4
  delete state.settings.timezone
  s.touch('settings')
  assert.deepEqual(
    saved(s, T0 + 2000).sort((a, b) => a.key.localeCompare(b.key)),
    [
      { key: 'settings/maxJobs', value: '4' },
      { key: 'settings/timezone', value: null },
    ],
  )
  delete state.settings
  s.touch('settings')
  assert.deepEqual(saved(s, T0 + 3000), [{ key: 'settings/maxJobs', value: null }])
  assert.ok(![...last.keys()].some((k) => k.startsWith('settings')))
  // and the same as the whole pass would have it: nothing left to write
  assert.deepEqual(saved(s, T0 + 4000, true), [])
})

test("a save that doesn't say what changed reads every entry that may still change, and none of the quiet ones at once", () => {
  const { state, s, last } = loaded()
  state.prs['o/r#1'].title = 'renamed'
  state.execs.live.phase = 'build'
  state.replies.r3 = { id: 'r3' }
  delete state.fixes.f1
  s.unnamed()
  const c = saved(s, T0 + 1000)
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
    got.push(...keys(saved(s, t)))
    passes++
    most = Math.max(most, s.read.entries)
    assert.ok(passes <= 20, 'the round ends')
  }
  assert.deepEqual(got.sort(), ['execs/e7', 'fixes/f2', 'prs/o/r#2'])
  assert.ok(passes >= 10 && passes <= 16, `${passes} passes`)
  assert.ok(most < 20, `no pass read them all (the most: ${most} of 67)`)
  assert.ok(!s.owes())
  assert.deepEqual(saved(s, T0 + 60_000), [])
  assert.equal(s.read.entries, 0) // and then nothing is read until the next save
})

test('a quiet entry changed after the round passed it is caught by the round that follows', () => {
  const { state, s } = loaded(60)
  s.unnamed()
  let t = T0 + 1000
  for (let i = 0; i < 5; i++, t += 1000) saved(s, t) // a round is under way
  for (let i = 0; i < 60; i++) state.execs[`e${i}`].note = 'all of them, mid-round'
  s.unnamed()
  const got = new Set<string>()
  for (let i = 0; i < 40 && (s.owes() || i === 0); i++, t += 1000) for (const c of saved(s, t)) got.add(c.key)
  assert.equal(got.size, 60)
  assert.ok(!s.owes())
})

test('the whole pass (the last save before a stop) writes everything that changed, quiet or not, and deletions', () => {
  const { state, s } = loaded()
  state.execs.e1.summary = 'late'
  state.fixes.f2.why = 'late'
  state.prs['o/r#1'].title = 'x'
  delete state.execs.e2
  const c = saved(s, T0 + 1000, true)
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
    assert.deepEqual(keys(saved(s, T0 + 1000)), ['prs/o/r#1'])
    state.prs['o/r#1'].title = 'named again'
    s.touch('prs/o/r#1')
    assert.deepEqual(keys(saved(s, T0 + SAFETY_EVERY - 1000)), ['prs/o/r#1']) // not yet
    state.prs['o/r#1'].title = 'and again'
    s.touch('prs/o/r#1')
    assert.deepEqual(keys(saved(s, T0 + SAFETY_EVERY + 1000)), ['prs/o/r#1', 'replies/r1'])
    assert.deepEqual(s.missed, ['replies/r1'])
    assert.match(said.join('\n'), /1 entry changed without being named in a save \(replies\/r1\)/)
    // nothing saved since: the clock alone starts nothing
    while (s.owes()) saved(s, T0 + SAFETY_EVERY + 2000)
    assert.deepEqual(saved(s, T0 + 3 * SAFETY_EVERY), [])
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
  assert.deepEqual(saved(s, T0 + 1000), [])
})

test('an entry is marked as written when it is said written, never by the pass that lists it: one whose write failed goes out again', () => {
  const { state, s, last } = loaded()
  const was = last.get('prs/o/r#1')
  state.prs['o/r#1'].title = 'renamed'
  delete state.replies.r1
  state.execs.e3.summary = 'changed late'
  s.touch('prs/o/r#1')
  s.touch('replies/r1')
  s.touch('execs/e3')
  assert.deepEqual(keys(s.changes(T0 + 1000)), ['execs/e3', 'prs/o/r#1', 'replies/r1'])
  // its write failed: nothing is marked
  assert.equal(last.get('prs/o/r#1'), was)
  assert.ok(last.has('replies/r1'))
  // the next save names something else: what was not written goes out with it, the deleted one as deleted
  state.autoStart = true
  s.touch('autoStart')
  const next = s.changes(T0 + 2000)
  assert.deepEqual(keys(next), ['autoStart', 'execs/e3', 'prs/o/r#1', 'replies/r1'])
  assert.equal(next.find((x) => x.key === 'replies/r1')!.value, null)
  assert.equal(s.read.entries, 3) // and still nothing else is read
  // part of that one landed (the entries and the cache are two writes): only that part is marked
  s.commit(next.filter((x) => x.key === 'autoStart' || x.key === 'prs/o/r#1'))
  assert.equal(JSON.parse(last.get('prs/o/r#1')!).title, 'renamed')
  assert.deepEqual(keys(s.changes(T0 + 3000)), ['execs/e3', 'replies/r1'])
  // the save before a stop reads everything: what is still not written is in it
  const whole = s.changes(T0 + 4000, true)
  assert.deepEqual(keys(whole), ['execs/e3', 'replies/r1'])
  s.commit(whole)
  assert.ok(!last.has('replies/r1'))
  assert.equal(JSON.parse(last.get('execs/e3')!).summary, 'changed late')
  assert.deepEqual(s.changes(T0 + 5000), [])
  assert.equal(s.read.entries, 0)
})

test('a pass lists an entry once, however many ways lead to it', () => {
  const { state, s } = loaded()
  state.settings = { maxJobs: 3, timezone: 'Europe/Berlin' }
  s.touch('settings')
  s.commit(s.changes(T0 + 1000))
  state.settings.maxJobs = 4
  delete state.settings.timezone
  state.prs['o/r#1'].title = 'renamed'
  delete state.replies.r1
  // a map named whole and its entries by their keys, in a save that also doesn't say what it changed
  for (const k of ['settings', 'settings/maxJobs', 'settings/timezone', 'prs/o/r#1', 'replies/r1']) s.touch(k)
  s.unnamed()
  assert.deepEqual(
    s.changes(T0 + 2000).sort((a, b) => a.key.localeCompare(b.key)),
    [
      { key: 'prs/o/r#1', value: JSON.stringify(state.prs['o/r#1']) },
      { key: 'replies/r1', value: null },
      { key: 'settings/maxJobs', value: '4' },
      { key: 'settings/timezone', value: null },
    ],
  )
})

test('runs still to read in a round over the quiet entries that are taken up again are listed once', () => {
  const { state, s } = loaded(60)
  s.unnamed()
  saved(s, T0 + 1000) // a round begins: the runs that ended are in it, a slice of them read
  for (let i = 0; i < 60; i++) state.execs[`e${i}`].state = 'running'
  s.unnamed()
  // the pass that reads them as busy also comes to some of them as the round's next slice
  const got: string[] = []
  for (let t = T0 + 2000, i = 0; i < 40 && (s.owes() || i === 0); i++, t += 1000) got.push(...keys(saved(s, t)))
  assert.equal(got.length, 60)
  assert.equal(new Set(got).size, 60)
})
