// The front desk's rules (desk.ts): the seats, the Tab order, what Esc and a message do, a receipt's words, the speedometer.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  costOf,
  DESK,
  escOf,
  focusOf,
  heldOf,
  isQuestion,
  leftOf,
  mayMove,
  orderOf,
  pageOf,
  pendingOf,
  placesFor,
  rateOf,
  receiptOf,
  sayTo,
  seat,
  sendOf,
  shortOf,
  step,
  stepAsks,
  stopPath,
  wordsOf,
  type Journey,
  type Routed,
} from './desk.ts'

const T0 = Date.parse('2026-12-01T10:00:00Z')
const j = (key: string, o: Partial<Journey> = {}): Journey => {
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] as [Journey['kind'], string]
  const n = Number(/(\d+)$/.exec(id)?.[1] ?? 0)
  return {
    key,
    kind,
    id,
    label: kind === 'pr' ? `PR #${n}` : kind === 'stack' ? `Stack app#${n}` : id,
    run: kind === 'pr' ? id : `exec:run-${n}`,
    state: 'running',
    since: new Date(T0 + n * 1000).toISOString(),
    ...o,
  }
}
const routed = (id: string, verdict: Routed['verdict'], o: Partial<Routed> = {}): Routed => ({
  id,
  text: 'fix the flaky checkout test and say why it failed',
  at: new Date(T0 + Number(id) * 1000).toISOString(),
  verdict,
  by: 'rule',
  why: 'PR #102 is named',
  target: { key: 'pr:a/b#102', kind: 'pr', id: 'a/b#102', label: 'PR #102' },
  ...o,
})

test('a seat is for an agent at work, queued or asking; a known target with no run has none', () => {
  const ledger = [j('pr:a/b#3'), j('pr:a/b#1'), j('ticket:AC-2', { state: 'asks' }), j('pr:a/b#9', { state: 'idle' })]
  assert.deepEqual(seat([], ledger), ['pr:a/b#1', 'ticket:AC-2', 'pr:a/b#3'])
  assert.deepEqual(seat([], [j('pr:a/b#9', { run: undefined })]), [])
})
test('seats hold still: one that ends moves no other, a newcomer takes the empty seat, the last empty ones go', () => {
  const a = j('pr:a/b#1'),
    b = j('pr:a/b#2'),
    c = j('pr:a/b#3'),
    d = j('pr:a/b#4')
  let s = seat([], [a, b, c])
  assert.deepEqual(s, [a.key, b.key, c.key])
  s = seat(s, [a, c])
  assert.deepEqual(s, [a.key, undefined, c.key])
  // (asked again with nothing changed: the same)
  assert.deepEqual(seat(s, [a, c]), s)
  s = seat(s, [a, c, d])
  assert.deepEqual(s, [a.key, d.key, c.key])
  assert.deepEqual(seat(s, [a, d]), [a.key, d.key])
  assert.deepEqual(seat(s, []), [])
})
test('past the strip the journeys are a count: the first of them takes a seat that empties, and nothing on screen moves', () => {
  const all = Array.from({ length: 12 }, (_, i) => j(`pr:a/b#${i + 1}`))
  let s = seat([], all)
  assert.deepEqual(s.slice(0, 3), ['pr:a/b#1', 'pr:a/b#2', 'pr:a/b#3'])
  assert.equal(s.length, 12)
  s = seat(
    s,
    all.filter((x) => x.key !== 'pr:a/b#2'),
  )
  assert.deepEqual(s.slice(0, 3), ['pr:a/b#1', 'pr:a/b#4', 'pr:a/b#3'])
  assert.equal(s.length, 11)
})
test('the page of a journey: a PR, a ticket, a stack at its first PR', () => {
  assert.deepEqual(pageOf(j('pr:a/b#1')), { go: 'pr', id: 'a/b#1' })
  assert.deepEqual(pageOf(j('ticket:AC-2')), { go: 'ticket', id: 'AC-2' })
  assert.deepEqual(pageOf(j('stack:a/b#3', { members: ['a/b#3', 'a/b#4'] })), { go: 'pr', id: 'a/b#3' })
  assert.equal(pageOf(j('stack:a/b#3')), undefined)
  // (one with no page is not in the Tab order)
  assert.deepEqual(orderOf(['stack:a/b#3', undefined, 'pr:a/b#1'], [j('stack:a/b#3'), j('pr:a/b#1')]), ['pr:a/b#1'])
})
test('the focus is the item the box is bound to: nothing open is the front desk', () => {
  const ledger = [
    j('pr:a/b#1'),
    j('ticket:AC-2', { members: ['a/b#7'] }),
    j('stack:a/b#3', { members: ['a/b#3', 'a/b#4'] }),
    j('pr:a/b#9', { state: 'idle' }),
  ]
  assert.deepEqual(focusOf(ledger, undefined), DESK)
  assert.deepEqual(focusOf(ledger, 'a/b#1'), { at: 'agent', key: 'pr:a/b#1' })
  assert.deepEqual(focusOf(ledger, 'AC-2'), { at: 'agent', key: 'ticket:AC-2' })
  // a PR of a ticket's journey, a stack's page and a stack's PR are that journey
  assert.deepEqual(focusOf(ledger, 'a/b#7'), { at: 'agent', key: 'ticket:AC-2' })
  assert.deepEqual(focusOf(ledger, 'stack:a/b#3'), { at: 'agent', key: 'stack:a/b#3' })
  assert.deepEqual(focusOf(ledger, 'a/b#4'), { at: 'agent', key: 'stack:a/b#3' })
  // an item nobody works on is neither
  assert.deepEqual(focusOf(ledger, 'a/b#9'), { at: 'item' })
  assert.deepEqual(focusOf(ledger, 'plan:p1'), { at: 'item' })
})
test('Tab walks the agents and ends at the front desk; Shift+Tab goes back; no agents: the key is the browser’s', () => {
  const order = ['x', 'y', 'z']
  const walk = (back: boolean) => {
    const seen: string[] = []
    let f = DESK
    for (let i = 0; i < 4; i++) {
      f = step(order, f, back)!
      seen.push(f.at === 'agent' ? f.key : f.at)
    }
    return seen
  }
  assert.deepEqual(walk(false), ['x', 'y', 'z', 'desk'])
  assert.deepEqual(walk(true), ['z', 'y', 'x', 'desk'])
  assert.deepEqual(step(order, { at: 'item' }), { at: 'agent', key: 'x' })
  assert.deepEqual(step(order, { at: 'item' }, true), { at: 'agent', key: 'z' })
  // (the focused agent ended meanwhile: as from the front desk)
  assert.deepEqual(step(order, { at: 'agent', key: 'gone' }), { at: 'agent', key: 'x' })
  assert.equal(step([], DESK), undefined)
  assert.equal(step([], { at: 'item' }, true), undefined)
})
test('Esc goes to the front desk from an agent, and is not the desk’s anywhere else', () => {
  assert.equal(escOf({ at: 'agent', key: 'x' }), 'desk')
  assert.equal(escOf(DESK), undefined)
  assert.equal(escOf({ at: 'item' }), undefined)
})
test('a message: routed at the front desk, as today with an agent focused, an item open, or an older server', () => {
  const text = 'fix the flaky test on 102'
  assert.equal(sendOf({ on: true, focus: DESK, text }), 'route')
  assert.equal(sendOf({ on: true, focus: { at: 'agent', key: 'x' }, text }), 'today')
  assert.equal(sendOf({ on: true, focus: { at: 'item' }, text }), 'today')
  assert.equal(sendOf({ on: false, focus: DESK, text }), 'today')
  // a question is the assistant's, as it was
  assert.equal(sendOf({ on: true, focus: DESK, text: 'what needs me' }), 'today')
  assert.equal(sendOf({ on: true, focus: DESK, text: 'ship AC-200?' }), 'today')
  assert.equal(sendOf({ on: true, focus: DESK, text: '  ' }), 'today')
  assert.ok(isQuestion('Why did 104 fail'))
  assert.ok(!isQuestion('whatever it takes, rebase 104'))
})
test('only the agent of the open item may move the page', () => {
  assert.ok(mayMove('a/b#1', 'a/b#1'))
  assert.ok(!mayMove('a/b#2', 'a/b#1'))
  assert.ok(!mayMove(undefined, 'a/b#1'))
})
test('a receipt is one line', () => {
  assert.equal(receiptOf(routed('1', 'steer')), '→ PR #102 · continues its run')
  // its agent is in the middle of a run: the words wait for its end
  assert.equal(receiptOf({ ...routed('1', 'steer'), effect: 'held' }), '→ PR #102 · held until it stops')
  assert.equal(receiptOf(routed('1', 'start')), '→ PR #102 · starts a new agent')
  // it worked on this before: the same agent goes on
  assert.equal(receiptOf({ ...routed('1', 'start'), continues: true }), '→ PR #102 · continues its run')
  assert.equal(receiptOf(routed('1', 'sent')), 'Sent → PR #102')
  assert.equal(receiptOf(routed('1', 'cancelled')), 'Not sent')
  assert.equal(receiptOf(routed('1', 'failed', { error: 'no machine is free' })), 'Not sent: no machine is free')
  assert.equal(receiptOf(routed('1', 'held', { target: undefined })), 'Who gets “fix the flaky checkout test…”?')
  assert.equal(
    receiptOf(
      routed('1', 'steer', {
        target: { key: 'stack:a/b#3', kind: 'stack', id: 'a/b#3', label: 'Stack app#3', part: 'a/b#4' },
      }),
    ),
    '→ PR #4 of Stack app#3 · continues its run',
  )
})
test('the seconds before it is sent', () => {
  const r = routed('1', 'steer', { sendAt: new Date(T0 + 3000).toISOString() })
  assert.equal(leftOf(r, T0), 3)
  assert.equal(leftOf(r, T0 + 2100), 1)
  assert.equal(leftOf(r, T0 + 9000), 0)
  assert.equal(leftOf(routed('1', 'steer'), T0), 0)
})
test('the receipt shown is the newest message not yet sent; the held ones wait oldest first', () => {
  const all = [
    routed('1', 'steer'),
    routed('3', 'start'),
    routed('2', 'held'),
    routed('5', 'sent'),
    routed('4', 'held'),
  ]
  assert.equal(pendingOf(all)?.id, '3')
  assert.deepEqual(
    heldOf(all).map((r) => r.id),
    ['2', '4'],
  )
  assert.equal(pendingOf([routed('5', 'sent')]), undefined)
})
test('where else it could go: its options, then the agents at work, then the known targets; never where it goes already', () => {
  const ledger = [j('pr:a/b#102'), j('pr:a/b#9', { state: 'idle' }), j('ticket:AC-2')]
  assert.deepEqual(
    placesFor(routed('1', 'steer'), ledger).map((t) => t.key),
    ['ticket:AC-2', 'pr:a/b#9'],
  )
  const held = routed('2', 'held', {
    target: undefined,
    options: [{ key: 'pr:a/b#9', kind: 'pr', id: 'a/b#9', label: 'PR #9' }],
  })
  assert.deepEqual(
    placesFor(held, ledger, 2).map((t) => t.key),
    ['pr:a/b#9', 'pr:a/b#102'],
  )
  assert.deepEqual(sayTo({ key: 'stack:a/b#3', kind: 'stack', id: 'a/b#3', label: 'Stack', part: 'a/b#4' }), {
    to: 'stack:a/b#3',
    part: 'a/b#4',
  })
  assert.deepEqual(sayTo({ key: 'pr:a/b#9', kind: 'pr', id: 'a/b#9', label: 'PR #9' }), { to: 'pr:a/b#9' })
})
test('the speedometer never needs more than four characters', () => {
  assert.deepEqual([0, 840, 999, 1000, 8540, 9949, 9950, 12_440, 124_300, 999_499, 1_240_000, 31_000_000].map(rateOf), [
    '0',
    '840',
    '999',
    '1.0k',
    '8.5k',
    '9.9k',
    '10k',
    '12k',
    '124k',
    '999k',
    '1.2M',
    '31M',
  ])
  assert.equal(rateOf(undefined), '–')
  for (const n of [0, 7, 999, 1000, 99_999, 999_999, 9_990_000, 5e9]) assert.ok(rateOf(n).length <= 4, String(n))
  assert.equal(costOf(3.1), '$3.10/h')
  assert.equal(costOf(undefined), undefined)
})
test('a seat’s few characters, an agent’s plain words, and where it is stopped', () => {
  assert.equal(shortOf(j('pr:acme/app#102')), '#102')
  assert.equal(shortOf(j('ticket:AC-200')), 'AC-200')
  assert.equal(shortOf(j('stack:acme/app#103')), '#103')
  assert.equal(wordsOf(j('pr:a/b#1', { state: 'asks', doing: 'Reviewing' })), 'waiting for you')
  assert.equal(wordsOf(j('pr:a/b#1', { state: 'queued' })), 'waiting for a machine')
  assert.equal(wordsOf(j('pr:a/b#1', { doing: 'Reading the diff' })), 'reading the diff')
  assert.equal(wordsOf(j('pr:a/b#1', { intent: 'review' })), 'review')
  assert.equal(wordsOf(j('pr:a/b#1')), 'working')
  assert.equal(stopPath('acme/app#102'), '/prs/acme%2Fapp%23102/cancel')
  assert.equal(stopPath('exec:run-7'), '/exec/run-7/cancel')
})

test('Alt+Shift+↓ / ↑ walk only the agents that wait on you, round and round', () => {
  const order = ['x', 'y', 'z', 'w']
  const asks = (k: string) => k === 'y' || k === 'w'
  assert.deepEqual(stepAsks(order, asks, DESK), { at: 'agent', key: 'y' })
  assert.deepEqual(stepAsks(order, asks, DESK, true), { at: 'agent', key: 'w' })
  assert.deepEqual(stepAsks(order, asks, { at: 'item' }), { at: 'agent', key: 'y' })
  assert.deepEqual(stepAsks(order, asks, { at: 'agent', key: 'y' }), { at: 'agent', key: 'w' })
  assert.deepEqual(stepAsks(order, asks, { at: 'agent', key: 'w' }), { at: 'agent', key: 'y' })
  assert.deepEqual(stepAsks(order, asks, { at: 'agent', key: 'x' }, true), { at: 'agent', key: 'w' })
  assert.deepEqual(stepAsks(order, asks, { at: 'agent', key: 'z' }, true), { at: 'agent', key: 'y' })
  // nobody waits, or only the one you are on: nothing
  assert.equal(
    stepAsks(order, () => false, DESK),
    undefined,
  )
  assert.equal(
    stepAsks(order, (k) => k === 'y', { at: 'agent', key: 'y' }),
    undefined,
  )
  assert.equal(stepAsks([], asks, DESK), undefined)
})
