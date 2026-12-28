// The signals from the records: what each counts, in which scope; that the Inbox's rows and its headings' numbers are
// one set; and the push, which says a change once.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inboxOf, type InboxPr, type InboxTicket } from '../shared/inbox.ts'
import { HEADING_SIGNAL, saySignal, scopeKey, SIGNAL_NAMES, SIGNALS } from '../shared/signals.ts'
import { GROUPS } from '../shared/workState.ts'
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
const of = (r: Partial<Records>) => signalsOf({ prs: [], tickets: [], ledger: [], routed: [], now: NOW, ...r })

const STATUSES =
  'ready in-review new conflict to-publish ci-failed failed interrupted approved answered clear reviewed preparing queued posting no-checkout closed'
const prs = STATUSES.split(' ').flatMap((s, i) => [
  pr(`acme/app#${i + 1}`, s, { mine: i % 2 === 0 }),
  pr(`acme/api#${i + 1}`, s, { mine: i % 3 === 0 }),
])
const tickets = 'needs-you tend todo in-progress stalled shipped handed closed'
  .split(' ')
  .map((b, i) => ticket(`AC-${i}`, b, i % 2 ? { repo: 'acme/app' } : {}))

test("the Inbox's rows under a heading and that heading's signal are one set, in every scope", () => {
  const s = of({ prs, tickets })
  const rows = inboxOf(prs, tickets)
  let seen = 0
  for (const heading of ['Ready to publish', 'Needs you', 'Failing'] as const)
    for (const repo of [undefined, 'acme/app', 'acme/api'])
      for (const list of [undefined, 'pr', 'mine', 'review', 'ticket'] as const) {
        const listed = (r: (typeof rows)[number]) =>
          !list ||
          (list === 'pr' || list === 'ticket' ? r.kind === list : r.kind === 'pr' && r.mine === (list === 'mine'))
        const n = rows.filter((r) => r.heading === heading && (!repo || r.repo === repo) && listed(r)).length
        assert.equal(
          s.counts[scopeKey({ repo, list })]?.[HEADING_SIGNAL[heading]] ?? 0,
          n,
          `${heading} ${repo} ${list}`,
        )
        seen += n
      }
  assert.ok(seen > 30)
})

test('an agent that asks is counted once: as work that needs you, never among the agents', () => {
  const s = of({
    prs: [pr('acme/app#1', 'ready', { flow: { state: 'asks' } })],
    ledger: [
      { kind: 'pr', id: 'acme/app#1', state: 'asks' },
      { kind: 'pr', id: 'acme/app#2', state: 'running' },
      { kind: 'pr', id: 'acme/api#3', state: 'queued' },
      { kind: 'pr', id: 'acme/api#4', state: 'idle', waits: true },
      { kind: 'pr', id: 'acme/api#5', state: 'idle' },
      { kind: 'plan', id: 'p1', state: 'running' },
    ],
    routed: [{ verdict: 'held' }, { verdict: 'sent' }],
  })
  assert.deepEqual(s.counts.all, {
    'needs-you': 1,
    'agents-working': 2,
    'agents-queued': 1,
    'agents-waiting': 1,
    held: 1,
  })
  assert.deepEqual(s.counts['acme/app'], { 'needs-you': 1, 'agents-working': 1 })
})

test('nothing at all: no number and nothing next', () => {
  assert.deepEqual(of({}), { counts: {}, next: {} })
})

test("a ticket's agent counts in the ticket's repository", () => {
  const s = of({
    tickets: [ticket('AC-1', 'in-progress', { repo: 'acme/app', busy: true })],
    ledger: [{ kind: 'ticket', id: 'AC-1', state: 'running' }],
  })
  assert.deepEqual(s.counts['acme/app'], { working: 1, 'agents-working': 1 })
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

test('what is likely next is the nearest to needing you, with why; never what needs you already', () => {
  const s = of({
    prs: [
      pr('acme/app#1', 'ready'),
      pr('acme/app#2', 'answered', { mine: true }),
      pr('acme/app#3', 'preparing', { mine: true, updatedAt: at(5) }),
      pr('acme/app#4', 'preparing', { mine: true, updatedAt: at(50) }),
      pr('acme/api#5', 'clear', { mine: true, flow: { state: 'waiting', waits: 'a job' } }),
    ],
  })
  assert.deepEqual(s.next.all, {
    key: 'pr:acme/app#4',
    kind: 'pr',
    id: 'acme/app#4',
    ref: 'app#4',
    title: 'acme/app#4',
    why: 'Working',
  })
  assert.equal(s.next['acme/api'].why, 'Waiting for a job')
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
