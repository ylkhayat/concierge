import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import {
  awaySays,
  calmOf,
  closedGroups,
  entriesOf,
  hintOf,
  inList,
  isYours,
  likelyNext,
  needsOf,
  sumOf,
  unitsOf,
  type Rules,
} from './waiting.ts'

// the lists' own rule, as it stands in ExecList.tsx (groupOf)
const rules: Rules = {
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
const flow = (state: string, more = {}) => ({ state, step: 3, why: '', also: [], ...more }) as unknown as PrView['flow']
const held = (n: number, more: Partial<PrView> = {}) =>
  pr(n, { mine: true, status: 'to-publish', held: { fixes: 2, replies: 1 }, ...more })
const working = (n: number, more: Partial<PrView> = {}) =>
  pr(n, { mine: true, status: 'preparing', flow: flow('working'), ...more })
const items = (prs: PrView[], tickets: TicketView[] = []) => unitsOf(entriesOf(prs, tickets, rules))
const NOW = Date.UTC(2026, 0, 10, 12, 0)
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
  assert.equal(needsOf(all), 6)
  assert.equal(sumOf(all), '6 need you · 1 is moving without you')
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
  assert.equal(needsOf(all), 2)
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

test('set aside and snoozed are out of the list and its counts, and said at the foot', () => {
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
  assert.equal(needsOf(all), 1)
  assert.equal(awaySays(all), 'Set aside 1 · Snoozed 2')
  assert.equal(awaySays(items([held(4)])), '')
})

test('part of a stack put away leaves the rest a row of its own', () => {
  const stack = stackOf(1, 2, 3)
  const all = items([held(1, { stack, aside: true }), held(2, { stack }), held(3, { stack })])
  assert.deepEqual(
    inList(all).map((i) => i.members),
    [['pr:acme/app#2', 'pr:acme/app#3']],
  )
  assert.equal(needsOf(all), 1)
})

test('the closed headings say what comes of them next', () => {
  const all = items([
    working(5, { updatedAt: at(50) }),
    working(6, { flow: flow('working', { waits: 'CI' }), updatedAt: at(5) }),
    pr(7, { mine: true, status: 'approved', reviewDecision: 'APPROVED' }),
  ])
  const by = Object.fromEntries(closedGroups(all).map((g) => [g.group, hintOf(g.group, g.items, NOW)]))
  assert.equal(by.Working, 'next is likely #6: CI is running') // (a check ends by itself, before an agent does)
  assert.equal(by['All clear'], '1 approved, to merge on GitHub')
  assert.equal(all.filter(isYours).length, 0)
  assert.equal(sumOf(all), '3 are moving without you')
  assert.equal(calmOf(all, NOW, 1), '1 agent is working. The next is likely #6: CI is running.')
  assert.equal(calmOf(all, NOW), 'The next is likely #6: CI is running.') // (the agents are not read yet, or none)
  assert.equal(calmOf([], NOW, 2), '2 agents are working. No review is out.')
  assert.equal(calmOf([], NOW), 'No agent is working and no review is out.')
  assert.equal(likelyNext([]), undefined)
})
