import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import { inboxOf, needsYou, summaryOf, shippedToday, thenOf, toReview, type Rank, type Rules } from './waiting.ts'

// the lists' own rules, as they stand in PrList.tsx (waiting) and ExecList.tsx (groupOf)
const rules: Rules = {
  waiting: (p) =>
    !p.aside &&
    (p.mine ? p.status === 'new' || p.status === 'approved' : p.status === 'ready' || p.status === 'in-review'),
  ticketGroup: (t) =>
    t.busy
      ? 'running'
      : t.bucket === 'needs-you' || t.bucket === 'tend'
        ? t.bucket
        : !t.queued && t.run?.state === 'failed' && ['in-progress', 'stalled', 'todo'].includes(t.bucket)
          ? 'failed'
          : t.bucket,
}
const at = (minutesAgo: number) => new Date(Date.UTC(2026, 0, 10, 12, 0) - minutesAgo * 60e3).toISOString()
const pr = (number: number, more: Partial<PrView> = {}): PrView =>
  ({
    id: `acme/app#${number}`,
    repo: 'acme/app',
    number,
    title: `PR ${number}`,
    mine: false,
    status: 'reviewed',
    updatedAt: at(number),
    flow: { state: 'reviewed', step: 4, why: '', also: [] },
    ...more,
  }) as PrView
const ticket = (id: string, bucket: string, more: Partial<TicketView> = {}): TicketView =>
  ({ id, title: `Ticket ${id}`, bucket, busy: false, prs: [], updatedAt: at(30), ...more }) as unknown as TicketView
const keys = (prs: PrView[], tickets: TicketView[]) => inboxOf(prs, tickets, rules).map((i) => i.key)

test('the order is who is asked first: a question, a failed run, your PR, a review, a ticket to start', () => {
  const prs = [
    pr(1, { status: 'ready' }), // waits for your review
    pr(2, { mine: true, status: 'new', awaiting: 2 }), // your PR has feedback
    pr(3, { status: 'failed', flow: { state: 'failed', step: 1, why: '', also: [] } }), // its run failed
    pr(4, { status: 'ready', flow: { state: 'asks', step: 3, why: '', also: [] } }), // the agent asks
  ]
  const tickets = [ticket('AC-1', 'todo'), ticket('AC-2', 'needs-you')]
  assert.deepEqual(
    inboxOf(prs, tickets, rules).map((i) => [i.rank, i.key]),
    [
      ['asks', 'pr:acme/app#4'],
      ['asks', 'ticket:AC-2'],
      ['failed', 'pr:acme/app#3'],
      ['yours', 'pr:acme/app#2'],
      ['review', 'pr:acme/app#1'],
      ['start', 'ticket:AC-1'],
    ],
  )
})

test('newest first within a rank, PRs and tickets together', () => {
  const prs = [
    pr(1, { status: 'ready', updatedAt: at(50) }),
    pr(2, { status: 'ready', updatedAt: at(5) }),
    pr(3, { status: 'in-review', updatedAt: at(20) }),
  ]
  assert.deepEqual(
    keys(prs, []),
    ['pr:acme/app#2', 'pr:acme/app#1', 'pr:acme/app#3'],
    'a review you are partway through is up next, after the ones that wait',
  )
  const asks = [
    ticket('AC-1', 'needs-you', { updatedAt: at(90), lastComment: { at: at(1) } as TicketView['lastComment'] }),
    ticket('AC-2', 'needs-you', { updatedAt: at(10) }),
  ]
  assert.deepEqual(
    keys([pr(4, { updatedAt: at(5), flow: { state: 'asks', step: 3, why: '', also: [] } })], asks),
    ['ticket:AC-1', 'pr:acme/app#4', 'ticket:AC-2'],
    'a question is as new as the comment that asked it',
  )
})

test('one row for one thing: the first rule that fits wins', () => {
  // your PR, approved, with red CI, whose agent asks: it is a question, once
  const both = pr(1, { mine: true, status: 'approved', flow: { state: 'asks', step: 3, why: '', also: [] } })
  assert.deepEqual(
    inboxOf([both], [], rules).map((i) => i.rank),
    ['asks'],
  )
  // a PR and a ticket with the same name stay two rows
  assert.equal(new Set(keys([pr(1, { status: 'ready' })], [ticket('acme/app#1', 'needs-you')])).size, 2)
})

test('what an agent has, what is done and what you put aside is not in it', () => {
  const prs = [
    pr(1, { status: 'preparing' }),
    pr(2, { status: 'queued', mine: true }),
    pr(3, { status: 'ready', closed: true }),
    pr(4, { status: 'ready', aside: true }),
    pr(5, { status: 'reviewed' }),
    pr(6, { mine: true, status: 'clear' }),
  ]
  const tickets = [
    ticket('AC-1', 'needs-you', { busy: true }),
    ticket('AC-2', 'tend', { dimmed: true }),
    ticket('AC-3', 'needs-you', { aside: true }),
    ticket('AC-4', 'in-progress'),
    ticket('AC-5', 'shipped'),
    ticket('AC-6', 'backlog'),
  ]
  assert.deepEqual(keys(prs, tickets), [])
})

test('a ticket is yours to start only while nothing has touched it', () => {
  const tickets = [
    ticket('AC-1', 'todo'),
    ticket('AC-2', 'todo', { queued: { at: at(1) } as unknown as TicketView['queued'] }),
    ticket('AC-3', 'todo', { prs: [{ repo: 'acme/app', number: 9 }] as TicketView['prs'] }),
    ticket('AC-4', 'todo', { run: { state: 'done' } as TicketView['run'] }),
  ]
  assert.deepEqual(keys([], tickets), ['ticket:AC-1'])
})

test('what waits on you is amber, never the blue of an agent at work', () => {
  const tone = (p: PrView) => inboxOf([p], [], rules)[0]?.tone
  assert.equal(tone(pr(1, { status: 'ready' })), 'wait')
  assert.equal(tone(pr(1, { mine: true, status: 'new', awaiting: 1 })), 'wait')
})

test('why it waits is said in plain words', () => {
  const why = (prs: PrView[], tickets: TicketView[] = []) => inboxOf(prs, tickets, rules)[0]?.why
  assert.equal(why([pr(1, { status: 'ready' })]), 'Waits for your review')
  assert.equal(why([pr(1, { status: 'in-review' })]), 'You are partway through this review')
  assert.equal(why([pr(1, { mine: true, status: 'new', awaiting: 2, unresolved: 3 })]), '2 review threads to answer')
  assert.equal(why([pr(1, { mine: true, status: 'new', awaiting: 1 })]), '1 review thread to answer')
  assert.equal(why([pr(1, { mine: true, status: 'approved' })]), 'Approved: yours to merge')
  assert.equal(
    why([pr(1, { mine: true, status: 'reviewed', flow: { state: 'ci-failed', step: 3, why: '', also: [] } })]),
    'CI is red',
  )
  assert.equal(why([pr(1, { status: 'interrupted' })]), 'Its run was interrupted')
  assert.equal(why([], [ticket('AC-1', 'needs-you')]), 'Asked you a question')
  assert.equal(
    why([], [ticket('AC-1', 'in-progress', { run: { state: 'failed', phase: 'checking' } as TicketView['run'] })]),
    'Its run failed while running checks',
  )
  assert.equal(why([], [ticket('AC-1', 'todo', { run: { state: 'failed' } as TicketView['run'] })]), 'Its run failed')
  assert.equal(
    why([], [ticket('AC-1', 'tend', { pr: { ci: 'success', openThreads: 2 } as TicketView['pr'] })]),
    '2 review threads to answer',
  )
  assert.equal(
    why([], [ticket('AC-1', 'tend', { pr: { ci: 'failure', openThreads: 1 } as TicketView['pr'] })]),
    'CI is red on its PR, 1 thread to answer',
  )
  for (const i of inboxOf(
    [pr(1, { status: 'ready' }), pr(2, { mine: true, status: 'new' })],
    [ticket('AC-1', 'tend'), ticket('AC-2', 'todo')],
    rules,
  ))
    assert.ok(i.why && !/undefined|null|NaN/.test(i.why), i.why)
})

test('a row says where it lives, short', () => {
  assert.deepEqual(
    inboxOf([pr(12, { status: 'ready' })], [ticket('AC-7', 'needs-you')], rules)
      .map((i) => i.ref)
      .sort(),
    ['AC-7', 'app#12'],
  )
})

test('what shipped today is counted from the lists', () => {
  const now = Date.UTC(2026, 0, 10, 12, 0)
  assert.equal(
    shippedToday(
      [
        pr(1, { mine: true, merged: true, closedAt: new Date(now - 3600e3).toISOString() }),
        pr(2, { mine: true, merged: true, closedAt: new Date(now - 3 * 86400e3).toISOString() }),
        pr(3, { merged: true, closedAt: new Date(now).toISOString() }),
        pr(4, { mine: true, closed: true, closedAt: new Date(now).toISOString() }),
      ],
      [
        ticket('AC-1', 'closed', { closed: true, doneAt: new Date(now - 60e3).toISOString(), stateType: 'completed' }),
        ticket('AC-2', 'closed', { closed: true, doneAt: new Date(now - 60e3).toISOString(), stateType: 'canceled' }),
      ],
      now,
    ),
    2,
  )
})

test('what is owed now is counted; what is up next is not', () => {
  const items = inboxOf(
    [pr(1, { status: 'ready' }), pr(2, { status: 'in-review' }), pr(3, { mine: true, status: 'approved' })],
    [ticket('AC-1', 'todo'), ticket('AC-2', 'needs-you')],
    rules,
  )
  assert.deepEqual(
    needsYou(items).map((i) => i.key),
    ['ticket:AC-2', 'pr:acme/app#3'],
  )
  assert.deepEqual(
    toReview(items).map((i) => i.key),
    ['pr:acme/app#1'],
    'a review asked of you is its own section, counted apart',
  )
  assert.deepEqual(
    items.slice(3).map((i) => i.key),
    ['pr:acme/app#2', 'ticket:AC-1'],
    'up next comes under, in rank order',
  )
})

test("the home pane gets one line per kind under each counted section, and its sums are the list's own counts", () => {
  const items = inboxOf(
    [
      pr(1, { status: 'ready' }),
      pr(3, { mine: true, status: 'approved' }),
      pr(4, { mine: true, status: 'new', awaiting: 2 }),
      pr(5, { mine: true, status: 'new', awaiting: 1 }),
    ],
    [ticket('AC-1', 'todo'), ticket('AC-2', 'needs-you'), ticket('AC-3', 'needs-you')],
    rules,
  )
  const s = summaryOf(items)
  assert.deepEqual(
    s.map((g) => [g.title, g.n]),
    [
      ['Needs you', needsYou(items).length],
      ['To review', 1],
    ],
  )
  assert.deepEqual(
    s[0].kinds.map((k) => [k.label, k.n, k.first.id]),
    [
      ['Asked you a question', 2, 'AC-2'],
      ['Approved: yours to merge', 1, 'acme/app#3'],
      ['Review threads to answer', 2, 'acme/app#4'],
    ],
  )
  assert.equal(
    s[0].kinds.reduce((n, k) => n + k.n, 0),
    s[0].n,
  )
  assert.deepEqual(
    summaryOf(inboxOf([], [ticket('AC-1', 'todo')], rules)),
    [],
    'what could be started is not something that waits',
  )
})

test('the home pane says what comes after the first item in one plain sentence', () => {
  const at = (...ranks: Rank[]) => ranks.map((rank) => ({ rank }))
  assert.equal(thenOf([]), '')
  assert.equal(
    thenOf(at('asks', 'asks', 'asks', 'asks', 'failed', 'yours', 'yours', 'yours', 'yours', 'yours')),
    'then 4 more questions, 1 failed run, 5 PRs with feedback',
  )
  assert.equal(thenOf(at('start')), 'then 1 more ticket to start')
})
