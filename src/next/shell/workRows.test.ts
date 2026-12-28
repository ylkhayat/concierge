import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import type { Rules } from '../inbox/waiting.ts'
import { prRows, prWhy, rowCount, sectionsOf, ticketRows, ticketWhy } from './workRows.ts'

const rules: Rules = {
  waiting: (p) =>
    !p.aside &&
    (p.mine ? p.status === 'new' || p.status === 'approved' : p.status === 'ready' || p.status === 'in-review'),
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
  assert.equal(prWhy(pr(1, { status: 'ready' }), rules).why, 'Waits for your review')
  assert.equal(prWhy(pr(2, { status: 'preparing' }), rules).why, 'An agent is reading it')
  assert.equal(prWhy(pr(3, { status: 'reviewed' }), rules).why, 'You reviewed it')
  assert.equal(prWhy(pr(4, { mine: true, status: 'approved' }), rules).why, 'Approved: yours to merge')
  assert.equal(prWhy(pr(5, { closed: true, merged: true }), rules).why, 'Merged')
})

test('a shipped ticket is green only while the CI of its PR is', () => {
  const shipped = (ci: string) => ticketWhy(ticket('AC-1', 'shipped', { pr: { ci } as TicketView['pr'] }), rules)
  assert.deepEqual(shipped('failure'), { why: 'CI is red on its PR', tone: 'fail' })
  assert.deepEqual(shipped('success'), { why: 'Its PR is open and green', tone: 'ok', quiet: true })
})

test('red CI is said in the section it sits in, with its threads, unless the agent asks', () => {
  const red = pr(1, { mine: true, status: 'ci-failed', awaiting: 2 })
  assert.equal(prWhy(red, rules).why, 'CI is red · 2 review threads to answer')
  assert.equal(
    prWhy({ ...red, flow: { state: 'asks', step: 3, why: '', also: [] } }, rules).why,
    'Asked you a question',
  )
})

test('a ticket says its state: a question, a failed run, the phase, ready, handed over', () => {
  assert.equal(
    ticketWhy(ticket('AC-1', 'needs-you'), { ...rules, ticketGroup: () => 'needs-you' }).why,
    'Asked you a question',
  )
  assert.equal(
    ticketWhy(ticket('AC-2', 'in-progress', { busy: true }), rules, () => 'Implementing').why,
    'An agent is on it',
  )
  assert.equal(
    ticketWhy(
      ticket('AC-3', 'todo', { run: { state: 'done' } as TicketView['run'], prs: [{}] as TicketView['prs'] }),
      rules,
    ).why,
    'Ready to start',
  )
  assert.equal(ticketWhy(ticket('AC-4', 'handed'), rules).why, 'Handed over')
})

test("sections keep the list's order, empty ones are left out, and rows carry their heading", () => {
  const groups = [
    { group: { title: 'Needs you' }, units: [[pr(1, { status: 'ready' })]] },
    { group: { title: 'Running' }, units: [] },
    { group: { title: 'Not started' }, units: [[pr(2, { status: 'new' }), pr(3, { status: 'no-checkout' })]] },
  ]
  const rows = prRows(groups, rules)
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

test('a row says the reason it is in its section first; its other reasons come after a dot', () => {
  const red = pr(1, { mine: true, status: 'ci-failed', awaiting: 2 }),
    rebase = pr(2, { mine: true, status: 'conflict' }),
    rider = pr(3, { mine: true, status: 'clear' })
  const rows = prRows(
    [
      { group: { title: 'CI failing' }, units: [[red, rider]] },
      { group: { title: 'Needs a rebase' }, units: [[rebase]] },
    ],
    rules,
  )
  const why = (n: number) => rows.flatMap((s) => s.rows).find((r) => r.id === `acme/app#${n}`)!.why
  assert.equal(why(1), 'CI is red · 2 review threads to answer')
  assert.equal(why(2), 'Needs a rebase')
  assert.equal(why(3), 'All clear') // it rides along: it does not claim the heading's reason
})

test('a row the inbox files under "Needs you" is under that heading here too, first', () => {
  const asks = { state: 'asks', step: 3, why: '', also: [] } as PrView['flow']
  const q = pr(102, { status: 'new', flow: asks }),
    idle = pr(103, { status: 'new' }),
    listed = pr(104, { status: 'ready' })
  // no such section yet: made, first
  let rows = prRows([{ group: { title: 'Not started' }, units: [[q], [idle]] }], rules)
  assert.deepEqual(
    rows.map((s) => [s.title, s.rows.map((r) => r.id)]),
    [
      ['Needs you', ['acme/app#102']],
      ['Not started', ['acme/app#103']],
    ],
  )
  assert.equal(rows[0].rows[0].section, 'Needs you')
  // one already: the row joins it, and leaves where it sat
  rows = prRows(
    [
      { group: { title: 'Needs you' }, units: [[listed]] },
      { group: { title: 'Not started' }, units: [[q]] },
    ],
    rules,
  )
  assert.deepEqual(
    rows.map((s) => [s.title, s.rows.length]),
    [['Needs you', 2]],
  )
  // a failed run too, and the question stays in the line, after a heading's own reason on Mine
  const failed = pr(105, { status: 'failed' })
  assert.equal(prRows([{ group: { title: 'Feedback waiting' }, units: [[failed]] }], rules)[0].title, 'Needs you')
  const mineAsk = pr(4, { mine: true, status: 'ci-failed', flow: asks })
  assert.equal(
    prRows([{ group: { title: 'CI failing' }, units: [[mineAsk]] }], rules)[0].rows[0].why,
    'Asked you a question',
  )
  // tickets: the same, under their own heading
  const t = ticketRows(
    [
      { tier: { title: 'Bookmarked' }, units: [[ticket('AC-1', 'needs-you')]] },
      { tier: { title: 'Ready' }, units: [[ticket('AC-2', 'todo', { prs: [{}] as TicketView['prs'] })]] },
    ],
    { ...rules, ticketGroup: (x) => (x.id === 'AC-1' ? 'needs-you' : 'todo') },
  )
  assert.deepEqual(
    t.map((s) => [s.title, s.rows.map((r) => r.id)]),
    [
      ['Waiting on you', ['AC-1']],
      ['Ready', ['AC-2']],
    ],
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
  const rows = prRows(groups, rules)
  assert.deepEqual(
    sectionsOf(rows.flatMap((s) => s.rows)).map((s) => s.rows.length),
    rows.map((s) => s.rows.length),
  )
  assert.equal(rowCount(rows), 3)
})
