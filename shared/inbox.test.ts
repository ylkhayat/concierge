import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../server/index.ts'
import {
  BOOKMARKED,
  entriesOf,
  inList,
  isYours,
  likelyNext,
  listHeading,
  shippedToday,
  ticketGroupOf,
  ticketUnits,
  unitsOf,
} from './inbox.ts'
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
const flow = (state: string, more = {}) => ({ state, step: 3, why: '', also: [], ...more }) as unknown as PrView['flow']
const held = (n: number, more: Partial<PrView> = {}) =>
  pr(n, { mine: true, status: 'to-publish', held: { fixes: 2, replies: 1 }, ...more })
const working = (n: number, more: Partial<PrView> = {}) =>
  pr(n, { mine: true, status: 'preparing', flow: flow('working'), ...more })
const items = (prs: PrView[], tickets: TicketView[] = []) => unitsOf(entriesOf(prs, tickets))
const yours = (all: ReturnType<typeof items>) => inList(all).filter(isYours).length
const stackOf = (...ns: number[]) => ns.map((number) => ({ repo: 'acme/app', number })) as PrView['stack']

test('what is ready to publish is first, then what needs you, then what failed; newest first within a state', () => {
  const all = items(
    [
      pr(1, { mine: true, status: 'failed', flow: flow('failed') }),
      pr(2, { mine: true, status: 'new', awaiting: 2 }),
      pr(3, { mine: true, status: 'ready', flow: flow('asks') }),
      held(9),
      held(4),
      working(5),
    ],
    [ticket('AC-1', 'needs-you')],
  )
  assert.deepEqual(
    all.map((i) => [i.group, i.key]),
    [
      ['Ready to publish', 'pr:acme/app#4'],
      ['Ready to publish', 'pr:acme/app#9'],
      ['Needs you', 'pr:acme/app#3'],
      ['Needs you', 'ticket:AC-1'],
      ['Needs you', 'pr:acme/app#2'],
      ['Failing', 'pr:acme/app#1'],
      ['Working', 'pr:acme/app#5'],
    ],
  )
  assert.equal(yours(all), 6)
})

test('a row says where it is from and what is worth knowing first', () => {
  const from = (p: PrView) => items([p])[0].from
  assert.equal(from(held(1)), 'app · 2 fixes · 1 reply')
  assert.equal(from(pr(2, { mine: true, status: 'new', awaiting: 4 })), 'app · 4 threads')
  assert.equal(
    from(
      pr(3, {
        mine: true,
        status: 'ci-failed',
        ci: { sha: 'x', state: 'failure', failing: ['unit', 'e2e', 'lint'] } as PrView['ci'],
      }),
    ),
    'app · unit, e2e and 1 more',
  )
})

test('a stack is one row, under the pull request whose move it is, and counts as one', () => {
  const stack = stackOf(11, 12, 13)
  const all = items([
    working(11, { stack }),
    pr(13, { mine: true, status: 'ci-failed', stack }),
    held(12, { stack }),
    held(20),
  ])
  assert.equal(all.length, 2)
  const s = all.find((i) => i.kind === 'stack')!
  assert.equal(s.key, 'stack:acme/app#11')
  assert.equal(s.lead.id, 'acme/app#12')
  assert.equal(s.group, 'Ready to publish')
  assert.deepEqual(s.members, ['pr:acme/app#11', 'pr:acme/app#12', 'pr:acme/app#13'])
  assert.match(s.from, /^app · stack of 3 · /)
  assert.equal(yours(all), 2)
})

test("a ticket that only says what its pull request says is that pull request's row", () => {
  const own = {
    prs: [{ repo: 'acme/app', number: 1 }] as TicketView['prs'],
    pr: { openThreads: 2 } as TicketView['pr'],
  }
  assert.deepEqual(
    items([pr(1, { mine: true, status: 'new', awaiting: 2 })], [ticket('AC-1', 'tend', own)]).map((i) => i.key),
    ['pr:acme/app#1'],
  )
  // its pull request is not listed here: the ticket is the row
  assert.deepEqual(
    items([], [ticket('AC-1', 'tend', own)]).map((i) => i.key),
    ['ticket:AC-1'],
  )
  // it asks for itself: both are
  assert.equal(items([pr(1, { mine: true, status: 'new', awaiting: 2 })], [ticket('AC-1', 'needs-you', own)]).length, 2)
})

test('what is closed, dismissed or not begun is not here', () => {
  assert.deepEqual(
    items([held(1, { closed: true }), held(2, { dismissed: true } as never)], [ticket('AC-1', 'todo')]),
    [],
  )
})

test('set aside and snoozed are out of the list and its counts', () => {
  const all = items([
    held(1, { aside: true }),
    held(2, { snoozed: { until: at(-60) } as PrView['snoozed'] }),
    held(3, { snoozed: {} as PrView['snoozed'] }),
    held(4),
  ])
  assert.deepEqual(
    inList(all).map((i) => i.key),
    ['pr:acme/app#4'],
  )
  assert.equal(yours(all), 1)
})

test('part of a stack put away leaves the rest a row of its own', () => {
  const stack = stackOf(1, 2, 3)
  const all = items([held(1, { stack, aside: true }), held(2, { stack }), held(3, { stack })])
  assert.deepEqual(
    inList(all).map((i) => i.members),
    [['pr:acme/app#2', 'pr:acme/app#3']],
  )
  assert.equal(yours(all), 1)
})

test('what is likely next: a check that ends by itself, before an agent, the one at it the longest first', () => {
  const ci = working(6, { flow: flow('working', { waits: 'CI' }), updatedAt: at(5) })
  const next = (...prs: PrView[]) => {
    const n = likelyNext(items(prs))
    return n && `${n.item.ref}: ${n.why}`
  }
  assert.equal(next(working(5, { updatedAt: at(50) }), ci), '#6: CI is running')
  assert.equal(next(working(5, { updatedAt: at(5) }), working(7, { updatedAt: at(50) })), '#7: an agent is on it')
  assert.equal(next(pr(7, { mine: true, status: 'approved' }), held(8)), undefined)
})

test('a list puts what you bookmarked under its own heading, unless it asks or failed', () => {
  const heading = (p: Partial<PrView>) => listHeading(items([pr(1, { mine: true, pinned: true, ...p })])[0])
  assert.equal(heading({ status: 'to-publish' }), BOOKMARKED)
  assert.equal(heading({ status: 'ready', flow: flow('asks') }), 'Needs you')
  assert.equal(heading({ status: 'failed' }), 'Failing')
  assert.equal(heading({ status: 'failed', aside: true }), undefined)
})

test('tickets that ship as one stack are one thing in the list of tickets', () => {
  const stack = { key: 'run-1', ids: ['AC-1', 'AC-2'] } as TicketView['stack']
  const units = ticketUnits(
    entriesOf(
      [],
      [ticket('AC-1', 'shipped', { stack }), ticket('AC-2', 'needs-you', { stack }), ticket('AC-3', 'needs-you')],
    ),
  )
  assert.deepEqual(
    units.map((u) => u.group),
    ['Needs you', 'Needs you'],
  )
})

test("a ticket's group is its bucket, unless an agent has it or its last run failed", () => {
  const run = { state: 'failed' }
  assert.equal(ticketGroupOf({ bucket: 'needs-you', busy: true, run }), 'running')
  assert.equal(ticketGroupOf({ bucket: 'todo', run }), 'failed')
  assert.equal(ticketGroupOf({ bucket: 'todo', run, queued: { why: 'full' } }), 'todo')
  assert.equal(ticketGroupOf({ bucket: 'needs-you', run }), 'needs-you')
  assert.equal(ticketGroupOf({ bucket: 'shipped' }), 'shipped')
  for (const bucket of ['tend', 'shipped']) assert.equal(ticketGroupOf({ bucket, run }), 'failed')
  assert.equal(ticketGroupOf({ bucket: 'shipped', run, pr: { merged: true } }), 'shipped')
})

test('what waits on you is amber, never the blue of an agent at work', () => {
  const tone = (p: PrView) => lookOf(items([p])[0].state.state).tone
  assert.equal(tone(pr(1, { status: 'ready' })), 'wait')
  assert.equal(tone(pr(1, { mine: true, status: 'new', awaiting: 1 })), 'wait')
})

test('why it waits is said in plain words', () => {
  const why = (prs: PrView[], tickets: TicketView[] = []) => items(prs, tickets)[0]?.why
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
  for (const i of items(
    [pr(1, { status: 'ready' }), pr(2, { mine: true, status: 'new' })],
    [ticket('AC-1', 'tend'), ticket('AC-2', 'todo')],
  ))
    assert.ok(i.why && !/undefined|null|NaN/.test(i.why), i.why)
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

test('a run that failed on a ticket still in triage or in the backlog is under Failing as well', () => {
  for (const bucket of ['triage', 'backlog', 'todo'])
    assert.equal(ticketGroupOf({ bucket, run: { state: 'failed' } }), 'failed', bucket)
  assert.equal(ticketGroupOf({ bucket: 'closed', run: { state: 'failed' } }), 'closed')
})
