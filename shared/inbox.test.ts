import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../server/index.ts'
import { inboxOf, isNext, OWED, piecesOf, shippedToday, ticketGroupOf } from './inbox.ts'
import { lookOf } from './workState.ts'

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
const keys = (prs: PrView[], tickets: TicketView[]) => inboxOf(prs, tickets).map((i) => i.key)

test('the order is the headings of the lists, then what is up next', () => {
  const flow = (state: string) => ({ state, step: 3, why: '', also: [] }) as unknown as PrView['flow']
  const prs = [
    pr(1, { status: 'new' }), // waits for your review
    pr(2, { mine: true, status: 'new', awaiting: 2 }), // your PR has feedback
    pr(3, { status: 'failed', flow: flow('failed') }), // its run failed
    pr(4, { status: 'ready', flow: flow('asks') }), // the agent asks
    pr(5, { mine: true, status: 'to-publish', flow: flow('fixed') }), // fixes held for Publish
    pr(6, { mine: true, status: 'approved' }), // yours to merge when you like
  ]
  const tickets = [ticket('AC-1', 'todo'), ticket('AC-2', 'needs-you')]
  assert.deepEqual(
    inboxOf(prs, tickets).map((i) => [i.heading, i.rank, i.key]),
    [
      ['Ready to publish', 'publish', 'pr:acme/app#5'],
      ['Needs you', 'asks', 'pr:acme/app#4'],
      ['Needs you', 'asks', 'ticket:AC-2'],
      ['Needs you', 'yours', 'pr:acme/app#2'],
      ['Needs you', 'review', 'pr:acme/app#1'],
      ['Failing', 'failed', 'pr:acme/app#3'],
      ['All clear', 'merge', 'pr:acme/app#6'],
      [undefined, 'start', 'ticket:AC-1'],
    ],
  )
})

test('everything under a heading that waits on you is in the Inbox, and nothing else but what is up next', () => {
  const statuses =
    'ready in-review new conflict to-publish ci-failed failed interrupted approved answered clear reviewed preparing queued posting no-checkout'
  const buckets = 'needs-you tend todo in-progress stalled triage backlog shipped handed closed'
  const prs = statuses
    .split(' ')
    .flatMap((status, i) => [
      pr(i * 2 + 1, { status: status as PrView['status'] }),
      pr(i * 2 + 2, { status: status as PrView['status'], mine: true }),
    ])
  const tickets = buckets
    .split(' ')
    .flatMap((b) => [
      ticket(`A-${b}`, b),
      ticket(`B-${b}`, b, { run: { state: 'failed' } as TicketView['run'] }),
      ticket(`C-${b}`, b, { busy: true }),
    ])
  const owed = piecesOf(prs, tickets).filter((x) => x.heading && OWED.includes(x.heading))
  const listed = inboxOf(prs, tickets).filter((x) => !isNext(x))
  assert.ok(owed.length > 20)
  assert.deepEqual(new Set(listed.map((x) => x.key)), new Set(owed.map((x) => x.key)))
})

test("a ticket's group is its bucket, unless an agent has it or its last run failed", () => {
  const run = { state: 'failed' }
  assert.equal(ticketGroupOf({ bucket: 'needs-you', busy: true, run }), 'running')
  assert.equal(ticketGroupOf({ bucket: 'todo', run }), 'failed')
  assert.equal(ticketGroupOf({ bucket: 'todo', run, queued: { why: 'full' } }), 'todo')
  assert.equal(ticketGroupOf({ bucket: 'needs-you', run }), 'needs-you')
  assert.equal(ticketGroupOf({ bucket: 'shipped' }), 'shipped')
})

test('newest first within a rank, PRs and tickets together', () => {
  const prs = [
    pr(1, { status: 'ready', updatedAt: at(50) }),
    pr(2, { status: 'ready', updatedAt: at(5) }),
    pr(3, { status: 'in-review', updatedAt: at(20) }),
  ]
  assert.deepEqual(
    keys(prs, []),
    ['pr:acme/app#2', 'pr:acme/app#3', 'pr:acme/app#1'],
    'a review you are partway through waits on you as any other',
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
    inboxOf([both], []).map((i) => i.rank),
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
  const tone = (p: PrView) => lookOf(inboxOf([p], [])[0].state.state).tone
  assert.equal(tone(pr(1, { status: 'ready' })), 'wait')
  assert.equal(tone(pr(1, { mine: true, status: 'new', awaiting: 1 })), 'wait')
})

test('why it waits is said in plain words', () => {
  const why = (prs: PrView[], tickets: TicketView[] = []) => inboxOf(prs, tickets)[0]?.why
  assert.equal(why([pr(1, { status: 'ready' })]), 'Ready for you')
  assert.equal(why([pr(1, { status: 'in-review' })]), 'Ready for you · partway through')
  assert.equal(why([pr(1, { mine: true, status: 'new', awaiting: 2, unresolved: 3 })]), 'Threads to answer · 2')
  assert.equal(why([pr(1, { mine: true, status: 'new' })]), 'Threads to answer · in the review itself')
  assert.equal(why([pr(1, { mine: true, status: 'approved' })]), 'Approved')
  assert.equal(
    why([pr(1, { mine: true, status: 'reviewed', flow: { state: 'ci-failed', step: 3, why: '', also: [] } })]),
    'CI failing',
  )
  assert.equal(why([pr(1, { status: 'interrupted' })]), 'Interrupted')
  assert.equal(why([], [ticket('AC-1', 'needs-you')]), 'Asks you')
  assert.equal(
    why([], [ticket('AC-1', 'in-progress', { run: { state: 'failed', phase: 'checking' } as TicketView['run'] })]),
    'Failed · while running checks',
  )
  assert.equal(why([], [ticket('AC-1', 'todo', { run: { state: 'failed' } as TicketView['run'] })]), 'Failed')
  assert.equal(
    why([], [ticket('AC-1', 'tend', { pr: { ci: 'success', openThreads: 2 } as TicketView['pr'] })]),
    'Threads to answer · 2',
  )
  assert.equal(
    why([], [ticket('AC-1', 'tend', { pr: { ci: 'failure', openThreads: 1 } as TicketView['pr'] })]),
    'CI failing · 1 thread to answer',
  )
  for (const i of inboxOf(
    [pr(1, { status: 'ready' }), pr(2, { mine: true, status: 'new' })],
    [ticket('AC-1', 'tend'), ticket('AC-2', 'todo')],
  ))
    assert.ok(i.why && !/undefined|null|NaN/.test(i.why), i.why)
})

test('a row says where it lives, short', () => {
  assert.deepEqual(
    inboxOf([pr(12, { status: 'ready' })], [ticket('AC-7', 'needs-you')])
      .map((i) => i.ref)
      .sort(),
    ['AC-7', 'app#12'],
  )
})

test('what shipped today is counted from the lists', () => {
  const now = Date.UTC(2026, 0, 10, 12, 0)
  const shipped = shippedToday(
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
  )
  assert.deepEqual([shipped.prs.map((p) => p.number), shipped.tickets.map((t) => t.id)], [[1], ['AC-1']])
})
