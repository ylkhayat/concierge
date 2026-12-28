import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import type { Rules } from '../inbox/waiting.ts'
import { prRows, prWhy, rowCount, sectionsOf, ticketRows, ticketWhy, unitCount } from './workRows.ts'

const rules: Rules = {
  ticketGroup: (t) => (t.busy ? 'running' : t.bucket),
}
const pr = (number: number, more: Partial<PrView> = {}): PrView =>
  ({
    id: `acme/app#${number}`,
    repo: 'acme/app',
    number,
    title: `PR ${number}`,
    mine: false,
    status: 'reviewed',
    updatedAt: '2026-01-10T12:00:00Z',
    flow: { state: 'reviewed', step: 4, why: '', also: [] },
    ...more,
  }) as PrView
const ticket = (id: string, bucket: string, more: Partial<TicketView> = {}): TicketView =>
  ({
    id,
    title: `Ticket ${id}`,
    bucket,
    busy: false,
    prs: [],
    state: 'In Progress',
    updatedAt: '2026-01-10T12:00:00Z',
    ...more,
  }) as unknown as TicketView

test('what waits on you says what the inbox says; the rest says where it stands, in words', () => {
  assert.equal(prWhy(pr(1, { status: 'ready' })).why, 'Ready for you')
  assert.equal(prWhy(pr(2, { status: 'preparing' })).why, 'Working')
  assert.equal(prWhy(pr(3, { status: 'reviewed' })).why, 'You reviewed it')
  assert.equal(prWhy(pr(4, { mine: true, status: 'approved' })).why, 'Approved')
  assert.equal(prWhy(pr(5, { closed: true, merged: true })).why, 'Merged')
})

test('a shipped ticket is with its reviewers only while the CI of its PR is', () => {
  const shipped = (ci: string) => ticketWhy(ticket('AC-1', 'shipped', { pr: { ci } as TicketView['pr'] }), rules)
  assert.deepEqual(shipped('failure'), { state: { state: 'ci' }, why: 'CI failing' })
  assert.deepEqual(shipped('success'), { state: { state: 'reviewers' }, why: 'With reviewers' })
})

test('red CI is said with its threads, unless the agent asks', () => {
  const red = pr(1, { mine: true, status: 'ci-failed', awaiting: 2 })
  assert.equal(prWhy(red).why, 'CI failing · 2 threads to answer')
  assert.equal(prWhy({ ...red, flow: { state: 'asks', step: 3, why: '', also: [] } }).why, 'Asks you')
})

test('a ticket says its state: a question, a failed run, the phase, ready, handed over', () => {
  assert.equal(ticketWhy(ticket('AC-1', 'needs-you'), { ...rules, ticketGroup: () => 'needs-you' }).why, 'Asks you')
  assert.equal(ticketWhy(ticket('AC-2', 'in-progress', { busy: true }), rules, () => 'Implementing').why, 'Working')
  assert.equal(
    ticketWhy(
      ticket('AC-3', 'todo', { run: { state: 'done' } as TicketView['run'], prs: [{}] as TicketView['prs'] }),
      rules,
    ).why,
    'Not started',
  )
  assert.equal(
    ticketWhy(
      ticket('AC-5', 'todo', { busy: true, run: { phase: 'implementing' } as TicketView['run'] }),
      rules,
      () => 'Implementing',
    ).why,
    'Working · implementing',
  )
  assert.equal(ticketWhy(ticket('AC-4', 'handed'), rules).why, 'Handed over')
})

test("sections keep the list's order, empty ones are left out, and rows carry their heading", () => {
  const groups = [
    { group: { title: 'Needs you' }, units: [[pr(1, { status: 'ready' })]] },
    { group: { title: 'Running' }, units: [] },
    { group: { title: 'Not started' }, units: [[pr(2, { status: 'new' }), pr(3, { status: 'no-checkout' })]] },
  ]
  const rows = prRows(groups)
  assert.deepEqual(
    rows.map((s) => [s.title, s.rows.length]),
    [
      ['Needs you', 1],
      ['Not started', 2],
    ],
  )
  assert.deepEqual(
    rows.flatMap((s) => s.rows.map((r) => r.section)),
    ['Needs you', 'Not started', 'Not started'],
  )
  assert.deepEqual(
    ticketRows([{ tier: { title: 'Ready' }, units: [[ticket('AC-9', 'todo')]] }], rules)[0].rows[0].key,
    'ticket:AC-9',
  )
})

test('a held list is drawn under the headings it was shown with: rows of one heading sit together', () => {
  assert.deepEqual(
    sectionsOf([
      { section: 'A', n: 1 },
      { section: 'A', n: 2 },
      { section: 'B', n: 3 },
    ]).map((s) => [s.title, s.rows.length]),
    [
      ['A', 2],
      ['B', 1],
    ],
  )
})

test('what the agent asks and what failed stand under their own heading, though you bookmarked them', () => {
  const asks = { state: 'asks', step: 3, why: '', also: [] } as PrView['flow']
  const q = pr(102, { status: 'new', flow: asks }),
    idle = pr(103, { status: 'new' }),
    listed = pr(104, { status: 'ready' }),
    failed = pr(105, { status: 'failed' }),
    cut = pr(106, { status: 'interrupted' })
  const shape = (rows: ReturnType<typeof prRows>) => rows.map((s) => [s.title, s.rows.map((r) => r.id.split('#')[1])])
  // no such heading yet: made, before the ones that come after it, after what waits for Publish
  let rows = prRows([
    { group: { title: 'Bookmarked' }, units: [[q]] },
    { group: { title: 'Ready to publish' }, units: [[pr(1, { mine: true, status: 'to-publish' })]] },
    { group: { title: 'Working' }, units: [[failed]] },
  ])
  assert.deepEqual(shape(rows), [
    ['Ready to publish', ['1']],
    ['Needs you', ['102']],
    ['Failing', ['105']],
  ])
  assert.equal(rows[1].rows[0].section, 'Needs you')
  // one already: the row joins it, and leaves where it sat
  rows = prRows([
    { group: { title: 'Bookmarked' }, units: [[q], [idle]] },
    { group: { title: 'Needs you' }, units: [[listed], [cut]] },
  ])
  assert.deepEqual(shape(rows), [
    ['Bookmarked', ['103']],
    ['Needs you', ['104', '106', '102']],
  ])
  // tickets: the same headings
  const t = ticketRows(
    [
      { tier: { title: 'Bookmarked' }, units: [[ticket('AC-1', 'needs-you')]] },
      { tier: { title: 'Not started' }, units: [[ticket('AC-2', 'todo', { prs: [{}] as TicketView['prs'] })]] },
    ],
    { ...rules, ticketGroup: (x) => (x.id === 'AC-1' ? 'needs-you' : 'todo') },
  )
  assert.deepEqual(
    t.map((s) => [s.title, s.rows.map((r) => r.id)]),
    [
      ['Needs you', ['AC-1']],
      ['Not started', ['AC-2']],
    ],
  )
})

test('a stack stays whole under its most pressing one: one thing under one heading, as in the Inbox', () => {
  const asks = { state: 'asks', step: 3, why: '', also: [] } as PrView['flow']
  const units = [[pr(1, { mine: true, status: 'to-publish' }), pr(2, { mine: true, status: 'ready', flow: asks })]]
  assert.deepEqual(
    prRows([{ group: { title: 'Ready to publish' }, units }]).map((s) => [s.title, s.rows.length]),
    [['Ready to publish', 2]],
  )
})

test('every count equals the rows under it: a heading, and the list as a whole', () => {
  const groups = [
    {
      group: { title: 'CI failing' },
      units: [[pr(1, { mine: true, status: 'ci-failed' })], [pr(2, { mine: true, status: 'ci-failed' })]],
    },
    { group: { title: 'Done' }, units: [[pr(3, { mine: true, closed: true, merged: true })]] },
  ]
  const rows = prRows(groups)
  assert.deepEqual(
    sectionsOf(rows.flatMap((s) => s.rows)).map((s) => s.rows.length),
    rows.map((s) => s.rows.length),
  )
  assert.equal(rowCount(rows), 3)
})

test('the number beside a heading counts a stack as one thing, whatever its pull requests say', () => {
  const stack = (n: number, of: number) => ({ stack: { n, of } })
  assert.equal(unitCount([{}, stack(1, 5), stack(2, 5), stack(3, 5), stack(4, 5), stack(5, 5)]), 2)
  assert.equal(unitCount([stack(1, 2), stack(2, 2), stack(1, 3), stack(2, 3), stack(3, 3), {}]), 3) // two stacks in a row
  assert.equal(unitCount([stack(3, 5), {}]), 2) // a stack whose first rows stand under another heading
  assert.equal(unitCount([]), 0)
})
