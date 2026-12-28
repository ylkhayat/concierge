// The signals from the records: what each counts, in which scope; that the Inbox's rows and its headings' numbers are
// one set; and the push, which says a change once.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentRun } from '../shared/agents.ts'
import { entriesOf, inList, unitsOf, type InboxPr, type InboxTicket } from '../shared/inbox.ts'
import {
  HEADING_SIGNAL,
  saySignal,
  scopeKey,
  SIGNAL_NAMES,
  SIGNALS,
  SUMS,
  type Scope,
  type SignalName,
} from '../shared/signals.ts'
import { GROUPS, type GroupName } from '../shared/workState.ts'
import { signalsOf, signalsPush, type Records } from './signals.ts'

const NOW = Date.parse('2026-01-10T12:00:00')
const at = (min: number) => new Date(NOW - min * 60e3).toISOString()
const pr = (id: string, status: string, more: Partial<InboxPr> = {}): InboxPr => {
  const [repo, n] = id.split('#')
  return { id, repo, number: Number(n), title: id, status, updatedAt: at(10), flow: { state: 'x' }, ...more }
}
const ticket = (id: string, bucket: string, more: Partial<InboxTicket> = {}): InboxTicket => ({
  id,
  title: id,
  bucket,
  prs: [],
  updatedAt: at(10),
  ...more,
})
const of = (r: Partial<Records>) => signalsOf({ prs: [], tickets: [], runs: [], routed: [], now: NOW, ...r })

const STATUSES =
  'ready in-review new conflict to-publish ci-failed failed interrupted approved answered clear reviewed preparing queued posting no-checkout closed'
const prs = STATUSES.split(' ').flatMap((s, i) => [
  pr(`acme/app#${i + 1}`, s, { mine: i % 2 === 0 }),
  pr(`acme/api#${i + 1}`, s, { mine: i % 3 === 0 }),
])
const tickets = 'needs-you tend todo in-progress stalled shipped handed closed'
  .split(' ')
  .map((b, i) => ticket(`AC-${i}`, b, i % 2 ? { repo: 'acme/app' } : {}))

test('what happened while you were away is counted for everything and for each repository', () => {
  const away = { finished: [{ repo: 'acme/app' }, { repo: 'acme/web' }], failed: [{}], merged: [], approved: [] }
  const s = signalsOf({ prs: [], tickets: [], runs: [], routed: [], repos: ['acme/app'], away, now: NOW })
  assert.deepEqual(s.counts.all, { 'away-finished': 2, 'away-failed': 1 })
  assert.deepEqual(s.counts['acme/app'], { 'away-finished': 1 })
})

test('Setup is counted in every list-less scope, a repository with no work too, and in what waits on you', () => {
  const none = signalsOf({ prs: [], tickets: [], runs: [], routed: [], setup: [{}, {}], repos: ['acme/app'], now: NOW })
  assert.deepEqual(none.counts.all, { setup: 2, 'waiting-on-you': 2 })
  assert.deepEqual(none.counts['acme/app'], { setup: 2, 'waiting-on-you': 2 })
  assert.equal(none.counts['all pr'], undefined) // (the lists of the work hold none of it)
})

test("the Inbox's rows under a heading and that heading's signal are one set", () => {
  // a stack, one bookmarked, one set aside, one snoozed: each a way the numbers used to part
  const stack = [1, 3, 5].map((number) => ({ number }))
  const all = [
    ...prs.map((p) => (p.repo === 'acme/app' && [1, 3, 5].includes(p.number) ? { ...p, stack } : p)),
    pr('acme/app#50', 'new', { mine: true, pinned: true }),
    pr('acme/app#51', 'new', { mine: true, aside: true }),
    pr('acme/api#52', 'new', { mine: true, snoozed: {} }),
    pr('acme/api#53', 'failed', { mine: true, pinned: true }),
  ]
  const listed = [...tickets, ticket('AC-90', 'needs-you', { dimmed: true })]
  const s = of({ prs: all, tickets: listed })
  let seen = 0
  for (const repo of [undefined, 'acme/app', 'acme/api']) {
    const here = <T extends { repo?: string }>(xs: T[]) => (repo ? xs.filter((x) => x.repo === repo) : xs)
    const same = (scope: Scope, heading: GroupName, n: number) => {
      assert.equal(s.counts[scopeKey(scope)]?.[HEADING_SIGNAL[heading]] ?? 0, n, `${heading} ${JSON.stringify(scope)}`)
      seen += n
    }
    const rows = inList(unitsOf(entriesOf(here(all), here(listed))))
    for (const g of GROUPS) same({ repo }, g, rows.filter((r) => r.group === g).length)
  }
  assert.ok(seen > 60)
})

test('a sum is its parts, in every scope; in a list, what you bookmarked is in the sum and under its own heading', () => {
  const s = of({ prs: [...prs, pr('acme/app#50', 'new', { mine: true, pinned: true })], tickets })
  for (const [scope, c] of Object.entries(s.counts))
    for (const [whole, parts] of Object.entries(SUMS) as [SignalName, SignalName[]][]) {
      const sum = parts.reduce((n, p) => n + (c[p] ?? 0), 0),
        apart = whole === 'waiting-on-you' && ['all pr', 'mine', 'pr', 'acme/app mine', 'acme/app pr'].includes(scope)
      assert.equal(c[whole] ?? 0, whole === 'agents-now' ? sum : sum + Number(apart), `${whole} in ${scope}`)
    }
})

test('a stack is one thing, and in its own scope its pull requests are counted', () => {
  const stack = [{ number: 1 }, { number: 2 }, { number: 3 }]
  const s = of({
    prs: [
      pr('acme/app#1', 'new', { mine: true, stack }),
      pr('acme/app#2', 'ci-failed', { mine: true, stack }),
      pr('acme/app#3', 'preparing', { mine: true, stack }),
    ],
  })
  assert.deepEqual(s.counts.all, { 'needs-you': 1, 'waiting-on-you': 1 })
  assert.deepEqual(s.counts['stack acme/app#1'], { 'needs-you': 1, failing: 1, working: 1, 'waiting-on-you': 2 })
})

test('the findings of a review are counted for its own pull request, as posting it would send them', () => {
  const findings = { toPost: 4, blocking: 1, dropped: 2 }
  const s = of({
    prs: [
      pr('acme/app#1', 'ready', { crit: { findings } }),
      pr('acme/app#2', 'ready', { crit: {} }), // (read in crit: none here)
      pr('acme/app#3', 'ready', { mine: true, crit: { findings } }), // (yours: nothing to post on it)
    ],
  })
  assert.deepEqual(s.counts[scopeKey({ pr: 'acme/app#1' })], {
    'findings-to-post': 4,
    'findings-blocking': 1,
    'findings-dropped': 2,
  })
  assert.equal(s.counts[scopeKey({ pr: 'acme/app#2' })], undefined)
  assert.equal(s.counts[scopeKey({ pr: 'acme/app#3' })], undefined)
})

const agent = (id: string, more: Partial<AgentRun> = {}): AgentRun => ({
  key: id,
  kind: 'pr',
  id,
  label: id,
  state: 'running',
  tasks: 0,
  ...more,
})
test('an agent is counted once, where the Agents page lists it; a helper under its run is not one more', () => {
  const s = of({
    prs: [pr('acme/app#1', 'ready', { flow: { state: 'asks' } })],
    runs: [
      agent('acme/app#1', { state: 'done', tasks: 1 }), // it asked: stuck, and its work needs you
      agent('acme/app#2'),
      agent('exec:side', { kind: 'exec', parent: 'acme/app#2' }),
      agent('acme/api#3', { state: 'queued' }),
      agent('acme/api#4', { state: 'done', watches: [{}] }),
      agent('acme/api#5', { state: 'done' }),
      agent('acme/api#6', { quiet: true }),
      agent('plan:p1', { kind: 'plan', id: 'p1' }),
    ],
    routed: [{ verdict: 'held' }, { verdict: 'sent' }],
  })
  assert.deepEqual(s.counts.all, {
    'needs-you': 1,
    'waiting-on-you': 1,
    'agents-stuck': 2,
    'agents-working': 2,
    'agents-queued': 1,
    'agents-waiting': 1,
    'agents-now': 6,
    held: 1,
  })
  assert.equal(s.counts['acme/app']['agents-working'], 1)
})

test('alerts are counted by the thing they are about: what asks something of you, and the rest unseen', () => {
  const u = (min: number, tone: 'you' | 'info') => ({ at: at(min), tone })
  const s = of({
    alerts: [
      { updates: [u(5, 'you'), u(3, 'info')] },
      { updates: [u(5, 'info')] },
      { seen: at(1), updates: [u(5, 'you')] },
    ],
  })
  assert.deepEqual(s.counts.all, { alerts: 1, 'alerts-unseen': 1 })
})

test('nothing at all: no number and nothing next', () => {
  assert.deepEqual(of({}), { counts: {}, next: {} })
})

test("a ticket's agent counts in the ticket's repository", () => {
  const s = of({
    tickets: [ticket('AC-1', 'in-progress', { repo: 'acme/app', busy: true })],
    runs: [agent('exec:run-1', { kind: 'exec', id: 'AC-1', label: 'AC-1: Export' })],
  })
  assert.deepEqual(s.counts['acme/app'], { working: 1, moving: 1, 'agents-working': 1, 'agents-now': 1 })
})

test('a run that stopped responding is under Needs you, with what it did last, and counted there', () => {
  const quiet = (key: string) => ({ key, since: at(16), did: 'pnpm test' })
  const p = pr('acme/app#1', 'preparing', { silent: quiet('acme/app#1'), flow: { state: 'working' } }),
    t = ticket('AC-1', 'in-progress', { busy: true, repo: 'acme/app', silent: quiet('exec:e1') })
  const rows = unitsOf(entriesOf([p], [t]))
  assert.deepEqual(
    rows.map((r) => [r.key, r.group, r.at, r.detail]),
    [
      ['pr:acme/app#1', 'Needs you', at(16), 'last: pnpm test'],
      ['ticket:AC-1', 'Needs you', at(16), 'last: pnpm test'],
    ],
  )
  const n = of({ prs: [p], tickets: [t] }).counts[scopeKey({})]
  assert.equal(n['needs-you'], 2)
  assert.equal(n['waiting-on-you'], 2)
  assert.equal(n.working, undefined)
})

test('what shipped today, and what there is to read', () => {
  const s = of({
    prs: [
      pr('acme/app#1', 'closed', { mine: true, merged: true, closed: true, closedAt: at(60) }),
      pr('acme/app#2', 'ready', { explain: { state: 'done' } }),
      pr('acme/app#3', 'clear', { mine: true, explain: { state: 'done' } }),
    ],
    tickets: [ticket('AC-1', 'closed', { closed: true, doneAt: at(5) })],
  })
  assert.equal(s.counts.all['shipped-today'], 2)
  assert.equal(s.counts['acme/app']['shipped-today'], 1)
  assert.equal(s.counts.all['to-read'], 1)
})

test('what is likely next, in each scope', () => {
  const s = of({
    prs: [
      pr('acme/app#3', 'preparing', { mine: true, updatedAt: at(5) }),
      pr('acme/app#4', 'preparing', { mine: true, updatedAt: at(50) }),
      pr('acme/api#5', 'clear', { mine: true, flow: { state: 'waiting', waits: 'CI' } }),
    ],
  })
  assert.deepEqual(s.next['acme/app'], {
    key: 'pr:acme/app#4',
    kind: 'pr',
    id: 'acme/app#4',
    ref: '#4',
    title: 'acme/app#4',
    why: 'an agent is on it',
  })
  assert.equal(s.next.all.why, 'CI is running')
  assert.equal(of({ prs: [pr('acme/app#1', 'ready')] }).next.all, undefined)
})

test('the push says a change once, nothing when nothing changed, and gives a page that joins what is current', () => {
  let n = 1
  const push = signalsPush((self) => ({ counts: { all: { working: self ? n * 10 : n } }, next: {} }))
  const got: string[] = [],
    own: string[] = []
  const page = (d: string) => got.push(d),
    here = (d: string) => own.push(d)
  const all = (x: number) => JSON.stringify({ counts: { all: { working: x } }, next: {} })
  push.refresh() // nobody listens
  push.join(page, false)
  push.refresh()
  assert.deepEqual(got, [all(1)])
  push.join(here, true) // this machine's view has its own numbers
  assert.deepEqual([got, own], [[all(1)], [all(10)]])
  n = 2
  push.refresh()
  push.refresh()
  assert.deepEqual(
    [got, own],
    [
      [all(1), all(2)],
      [all(10), all(20)],
    ],
  )
  // away while it changed, then back: whole, as it is now
  push.leave(page)
  n = 3
  push.join(page, false)
  assert.equal(got.at(-1), all(3))
})

test('every signal has a sentence and its words, and every heading has a signal of its own', () => {
  for (const name of SIGNAL_NAMES) {
    assert.match(SIGNALS[name].counts, /^[A-Z].*\.$/, name)
    assert.ok(SIGNALS[name].one && SIGNALS[name].many, name)
  }
  assert.deepEqual(Object.keys(HEADING_SIGNAL), [...GROUPS])
  assert.equal(new Set(Object.values(HEADING_SIGNAL)).size, GROUPS.length)
  assert.equal(saySignal('needs-you', 1), '1 needs you')
  assert.equal(saySignal('needs-you', 2), '2 need you')
})
