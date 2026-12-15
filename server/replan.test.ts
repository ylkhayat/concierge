import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Facts, PrFact } from './contract.ts'
import type { Change } from './facts.ts'
import { decide, due, replanPrompt, spend, started, type ReplanState } from './replan.ts'

const fact = (over: Partial<PrFact> = {}): PrFact => ({
  key: 'pr:o/r#12',
  repo: 'o/r',
  number: 12,
  title: 'feat: a thing',
  mine: true,
  state: 'open',
  draft: false,
  head: 'aaaaaaa1',
  base: 'main',
  baseIsDefault: true,
  behind: false,
  mergeable: 'MERGEABLE',
  ci: 'none',
  review: 'none',
  waiting: 0,
  fixes: 0,
  drafts: 0,
  stacked: false,
  unlinked: false,
  tree: false,
  checkedOut: true,
  adr: false,
  busy: false,
  ...over,
})
const facts = (...prs: PrFact[]): Facts => ({ prs: prs.length ? prs : [fact()], tickets: [] })
const ch = (kind: Change['kind'], text = `${kind} on #12`, key = 'pr:o/r#12'): Change => ({ key, kind, text })
const NOW = new Date(2026, 0, 5, 10, 0, 0) // local, as the cap's day is
const at = (ms: number) => new Date(NOW.getTime() + ms)
type In = Parameters<typeof decide>[0]
const ask = (over: Partial<In> = {}) =>
  decide({
    changes: [ch('feedback')],
    facts: facts(),
    pr: 'pr:o/r#12',
    answered: true,
    directions: 1,
    gone: 0,
    running: false,
    mine: true,
    st: undefined,
    cap: 3,
    cost: 0.5,
    now: NOW,
    ...over,
  })

test('every kind of change is one of two: a rule covers it, or the agent must think', () => {
  const rows: [Change['kind'], Partial<PrFact>, 'none' | 'schedule'][] = [
    ['conflict', {}, 'none'],
    ['conflict-gone', {}, 'none'],
    ['behind', {}, 'none'],
    ['ci-green', {}, 'none'],
    ['merged', {}, 'none'],
    ['closed', {}, 'none'],
    ['fixes', {}, 'none'],
    ['drafts', {}, 'none'],
    ['ticket-done', {}, 'none'],
    ['ticket-cancelled', {}, 'none'],
    ['ci-red', { fixes: 0 }, 'none'], // Fix CI is offered by rule
    ['ci-red', { fixes: 2 }, 'schedule'], // the red may be about the held fixes
    ['approved', { adr: true }, 'none'], // the build is offered by rule
    ['approved', { adr: false }, 'none'],
    ['feedback', {}, 'schedule'],
    ['changes-requested', {}, 'schedule'],
    ['push', {}, 'schedule'],
  ]
  for (const [kind, over, want] of rows)
    assert.equal(ask({ changes: [ch(kind)], facts: facts(fact(over)) }).action, want, `${kind} ${JSON.stringify(over)}`)
})

test('a covered change that left the answer with nothing to offer needs a new plan; one that left something does not', () => {
  assert.equal(ask({ changes: [ch('merged')], directions: 0, gone: 2 }).action, 'schedule')
  assert.equal(ask({ changes: [ch('merged')], directions: 1, gone: 2 }).action, 'none')
  assert.equal(ask({ changes: [ch('merged')], directions: 0, gone: 0 }).action, 'none') // it offered nothing to begin with
  assert.equal(ask({ changes: [], directions: 0, gone: 2 }).action, 'none') // nothing happened: nothing to tell a run
})

test('nothing to re-plan: no answer on record, not yours, no change', () => {
  const rows: [Partial<In>, string][] = [
    [{ answered: false }, 'the agent has not answered yet'],
    [{ mine: false }, 'not your work'],
    [{ changes: [] }, 'nothing changed'],
    [{ changes: [ch('behind')] }, 'a rule covers it'],
  ]
  for (const [over, why] of rows) {
    const r = ask({ ...over, running: true }) // not even told: none comes before everything
    assert.deepEqual([r.action, r.why, r.dueAt], ['none', why, undefined])
  }
})

test('a run is going: it is told, nothing is scheduled or spent, whatever the cap', () => {
  const st: ReplanState = {
    day: '2026-01-05',
    spent: 9,
    runs: 4,
    dueAt: at(60_000).toISOString(),
    why: 'CI turned red on #12',
  }
  const r = ask({ running: true, cap: 0, st, changes: [ch('feedback', '#12 got 3 new comments')] })
  assert.equal(r.action, 'tell')
  assert.equal(r.why, 'CI turned red on #12; #12 got 3 new comments') // what waited is told with it
  assert.equal(r.dueAt, undefined)
  assert.deepEqual([r.st.dueAt, r.st.why, r.st.spent, r.st.runs], [undefined, undefined, 9, 4])
})

test('the cap: off at 0, allowed exactly at it, refused over it', () => {
  const day = '2026-01-05'
  const rows: [number, number, number, 'schedule' | 'capped', string?][] = [
    // cap, spent, cost
    [0, 0, 0.5, 'capped', 'automatic re-planning is off'],
    [-1, 0, 0, 'capped', 'automatic re-planning is off'],
    [3, 0, 0.5, 'schedule'],
    [3, 2.5, 0.5, 'schedule'], // exactly at the cap
    [0.3, 0.1, 0.2, 'schedule'], // 0.1 + 0.2 is 0.30000000000000004: still exactly at it
    [3, 2.51, 0.5, 'capped', "today's $3 of re-planning for this work is used ($2.51)"],
    [3, 3, 0.5, 'capped', "today's $3 of re-planning for this work is used ($3)"],
    [1.5, 1.2, 0.5, 'capped', "today's $1.5 of re-planning for this work is used ($1.2)"],
  ]
  for (const [cap, spent, cost, want, why] of rows) {
    const r = ask({ cap, cost, st: { day, spent, runs: 1 } })
    assert.equal(r.action, want, `cap ${cap} spent ${spent} cost ${cost}`)
    if (why) assert.equal(r.why, why)
  }
})

test('capped schedules nothing and keeps the reasons for the Re-plan button', () => {
  const r = ask({
    cap: 0,
    st: { day: '2026-01-05', spent: 0, runs: 0, dueAt: at(1000).toISOString(), why: 'CI turned red on #12' },
    changes: [ch('feedback', '#12 got new feedback')],
  })
  assert.deepEqual(
    [r.action, r.dueAt, r.st.dueAt, r.st.why],
    ['capped', undefined, undefined, 'CI turned red on #12; #12 got new feedback'],
  )
})

test("scheduled after a quiet spell, with one sentence of what changed, the answer's own member first", () => {
  const r = ask({
    changes: [
      ch('behind', '#11 is behind its base (main moved)', 'pr:o/r#11'),
      ch('feedback', '#12 got 3 new comments'),
      ch('ci-red', 'CI turned red on #12'),
    ],
  })
  assert.equal(r.action, 'schedule')
  assert.equal(r.why, '#12 got 3 new comments; CI turned red on #12; #11 is behind its base (main moved)')
  assert.equal(r.dueAt, at(90_000).toISOString())
  assert.deepEqual([r.st.dueAt, r.st.why, r.st.day, r.st.spent, r.st.runs], [r.dueAt, r.why, '2026-01-05', 0, 0])
  assert.equal(ask({ quietMs: 5000 }).dueAt, at(5000).toISOString())
})

test('debounce: a further change before it is due pushes it later and merges the reasons, each once', () => {
  const a = ask({ changes: [ch('feedback', '#12 got 1 new comment')] })
  const b = ask({
    st: a.st,
    now: at(60_000),
    facts: facts(fact({ waiting: 2 })),
    changes: [ch('feedback', '#12 got 1 new comment'), ch('changes-requested', 'Changes were requested on #12')],
  })
  assert.equal(b.dueAt, at(150_000).toISOString())
  assert.equal(b.why, '#12 got 1 new comment; Changes were requested on #12')
  assert.equal(due(b.st, at(100_000)), false) // the first due time passed: not due, it was pushed
  assert.equal(due(b.st, at(150_000)), true)
})

test('the same reading decided twice is not a further change: the due time holds', () => {
  const a = ask()
  const b = ask({ st: a.st, now: at(60_000) })
  assert.deepEqual([b.action, b.dueAt, b.why], ['schedule', a.dueAt, a.why])
})

test("a new day: yesterday's spend is yesterday's", () => {
  const st: ReplanState = { day: '2026-01-04', spent: 3, runs: 6 }
  const r = ask({ st })
  assert.deepEqual([r.action, r.st.day, r.st.spent, r.st.runs], ['schedule', '2026-01-05', 0, 0])
  assert.equal(ask({ st: { ...st, day: '2026-01-05' } }).action, 'capped')
  // the day is local: one minute to midnight and one past it are two days
  const late = new Date(2026, 0, 5, 23, 59),
    early = new Date(2026, 0, 6, 0, 1)
  const s = spend(undefined, 3, late)
  assert.equal(ask({ st: s, now: late }).action, 'capped')
  assert.equal(ask({ st: s, now: early }).action, 'schedule')
  // a 'none' on a new day resets too, and keeps what is scheduled
  const n = ask({ changes: [], st: { ...st, dueAt: 'x', why: 'y' } })
  assert.deepEqual(n.st, { day: '2026-01-05', spent: 0, runs: 0, dueAt: 'x', why: 'y' })
})

test("spend records a run's real cost on the day it ended, and clears what was scheduled", () => {
  const a = spend(undefined, 0.4, NOW)
  assert.deepEqual(a, { day: '2026-01-05', spent: 0.4, runs: 1 })
  const b = spend({ ...a, dueAt: 'x', why: 'y', lastSig: 's' }, 0.25, NOW)
  assert.deepEqual(b, { day: '2026-01-05', spent: 0.65, runs: 2, lastSig: 's' })
  assert.deepEqual(spend(b, 1, new Date(2026, 0, 6, 9)), { day: '2026-01-06', spent: 1, runs: 1, lastSig: 's' })
  assert.equal(spend(a, -5, NOW).spent, 0.4) // a cost read wrong never gives budget back
})

test('due: only once the quiet spell is over; started: no longer scheduled', () => {
  const r = ask()
  assert.deepEqual(
    [due(undefined, NOW), due({ day: '', spent: 0, runs: 0 }, NOW), due(r.st, at(89_999)), due(r.st, at(90_000))],
    [false, false, false, true],
  )
  const s = started(r.st)
  assert.deepEqual([due(s, at(200_000)), s.why], [false, r.why])
})

test('the re-run is told what changed, what no longer applies, and to plan without acting, in under 12 lines', () => {
  const p = replanPrompt(
    [ch('feedback', '#12 got 3 new comments'), ch('ci-red', 'CI turned red on #12: unit')],
    ['Watch CI on #12: CI already ended', 'Publish 2 fixes: #12 was rebased'],
  )
  assert.match(p, /changed since your last answer:\n- #12 got 3 new comments\n- CI turned red on #12: unit/)
  assert.match(p, /no longer apply:\n- Watch CI on #12: CI already ended\n- Publish 2 fixes: #12 was rebased/)
  assert.match(p, /fresh closing block/)
  assert.match(p, /Do no work the developer has not asked for/)
  assert.ok(p.split('\n').length < 12, `${p.split('\n').length} lines`)
  const bare = replanPrompt([ch('push', '#12 has a new head (bbbbbbb)')], [])
  assert.doesNotMatch(bare, /no longer apply/)
  assert.ok(bare.split('\n').length < 12)
})
