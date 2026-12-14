import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import type { Rules } from '../inbox/waiting.ts'
import { prRows, prWhy, rowCount, sectionsOf, ticketRows, ticketWhy } from './workRows.ts'

const rules: Rules = {
  waiting: (p) => !p.aside && (p.mine ? p.status === 'new' || p.status === 'approved' : p.status === 'ready' || p.status === 'in-review'),
  ticketGroup: (t) => (t.busy ? 'running' : t.bucket),
}
const pr = (number: number, more: Partial<PrView> = {}): PrView => ({ id: `acme/app#${number}`, repo: 'acme/app', number, title: `PR ${number}`, mine: false, status: 'reviewed', updatedAt: '2026-01-10T12:00:00Z', flow: { state: 'reviewed', step: 4, why: '', also: [] }, ...more } as PrView)
const ticket = (id: string, bucket: string, more: Partial<TicketView> = {}): TicketView => ({ id, title: `Ticket ${id}`, bucket, busy: false, prs: [], state: 'In Progress', updatedAt: '2026-01-10T12:00:00Z', ...more } as unknown as TicketView)

test('what waits on you says what the inbox says; the rest says where it stands, in words', () => {
  assert.equal(prWhy(pr(1, { status: 'ready' }), rules).why, 'Waits for your review')
  assert.equal(prWhy(pr(2, { status: 'preparing' }), rules).why, 'An agent is reading it')
  assert.equal(prWhy(pr(3, { status: 'reviewed' }), rules).why, 'You reviewed it')
  assert.equal(prWhy(pr(4, { mine: true, status: 'approved' }), rules).why, 'Approved: yours to merge')
  assert.equal(prWhy(pr(5, { closed: true, merged: true }), rules).why, 'Merged')
})

test('red CI is said in the section it sits in, with its threads, unless the agent asks', () => {
  const red = pr(1, { mine: true, status: 'ci-failed', awaiting: 2 })
  assert.equal(prWhy(red, rules).why, 'CI is red · 2 review threads to answer')
  assert.equal(prWhy({ ...red, flow: { state: 'asks', step: 3, why: '', also: [] } }, rules).why, 'Asked you a question')
})

test('a ticket says its state: a question, a failed run, the phase, ready, handed over', () => {
  assert.equal(ticketWhy(ticket('AC-1', 'needs-you'), { ...rules, ticketGroup: () => 'needs-you' }).why, 'Asked you a question')
  assert.equal(ticketWhy(ticket('AC-2', 'in-progress', { busy: true }), rules, () => 'Implementing').why, 'An agent is on it')
  assert.equal(ticketWhy(ticket('AC-3', 'todo', { run: { state: 'done' } as TicketView['run'], prs: [{}] as TicketView['prs'] }), rules).why, 'Ready to start')
  assert.equal(ticketWhy(ticket('AC-4', 'handed'), rules).why, 'Handed over')
})

test('sections keep the list\'s order, empty ones are left out, and rows carry their heading', () => {
  const groups = [{ group: { title: 'Needs you' }, units: [[pr(1, { status: 'ready' })]] }, { group: { title: 'Running' }, units: [] }, { group: { title: 'Not started' }, units: [[pr(2, { status: 'new' }), pr(3, { status: 'no-checkout' })]] }]
  const rows = prRows(groups, rules)
  assert.deepEqual(rows.map((s) => [s.title, s.rows.length]), [['Needs you', 1], ['Not started', 2]])
  assert.deepEqual(rows.flatMap((s) => s.rows.map((r) => r.section)), ['Needs you', 'Not started', 'Not started'])
  assert.deepEqual(ticketRows([{ tier: { title: 'Ready' }, units: [[ticket('AC-9', 'todo')]] }], rules)[0].rows[0].key, 'ticket:AC-9')
})

test('a held list is drawn under the headings it was shown with: rows of one heading sit together', () => {
  assert.deepEqual(sectionsOf([{ section: 'A', n: 1 }, { section: 'A', n: 2 }, { section: 'B', n: 3 }]).map((s) => [s.title, s.rows.length]), [['A', 2], ['B', 1]])
})

test('a row says the reason it is in its section first; its other reasons come after a dot', () => {
  const red = pr(1, { mine: true, status: 'ci-failed', awaiting: 2 }), rebase = pr(2, { mine: true, status: 'conflict' }), rider = pr(3, { mine: true, status: 'clear' })
  const rows = prRows([{ group: { title: 'CI failing' }, units: [[red, rider]] }, { group: { title: 'Needs a rebase' }, units: [[rebase]] }], rules)
  const why = (n: number) => rows.flatMap((s) => s.rows).find((r) => r.id === `acme/app#${n}`)!.why
  assert.equal(why(1), 'CI is red · 2 review threads to answer')
  assert.equal(why(2), 'Needs a rebase')
  assert.equal(why(3), 'In this stack · All clear') // it rides along: it does not claim the heading's reason
  // a question the agent asks stays in the line, after the heading's reason
  const asked = pr(4, { mine: true, status: 'ci-failed', flow: { state: 'asks', step: 3, why: '', also: [] } as PrView['flow'] })
  assert.equal(prRows([{ group: { title: 'CI failing' }, units: [[asked]] }], rules)[0].rows[0].why, 'CI is red · Asked you a question')
})

test('every count equals the rows under it: a heading, and the list as a whole', () => {
  const groups = [{ group: { title: 'CI failing' }, units: [[pr(1, { mine: true, status: 'ci-failed' })], [pr(2, { mine: true, status: 'ci-failed' })]] }, { group: { title: 'Done' }, units: [[pr(3, { mine: true, closed: true, merged: true })]] }]
  const rows = prRows(groups, rules)
  assert.deepEqual(sectionsOf(rows.flatMap((s) => s.rows)).map((s) => s.rows.length), rows.map((s) => s.rows.length))
  assert.equal(rowCount(rows), 3)
})
