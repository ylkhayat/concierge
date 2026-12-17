import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BoardOp } from '../../../shared/board.ts'
import type { Exchange } from './board.ts'
import { chipsOf, chipsOfExchange, keysOf, laneOf, touchedBy, turnsOf } from './chat.ts'

const x = (o: Partial<Exchange> & { key: string }): Exchange => ({
  n: 1,
  kind: 'you',
  ask: 'why?',
  at: '2026-12-16T10:00:00Z',
  index: 0,
  ...o,
})
const titles: Record<string, string> = { solution: 'Solution', 'solution/steps': 'Steps', problem: 'Problem' }
const title = (k: string) => titles[k]

test('your words and the answer are one turn; a run is its own words with what it was; no words yet, no turn', () => {
  const t = turnsOf([
    x({ key: 'a', ask: 'Why is it **red**?', reply: 'Because of the seat.' }),
    x({ key: 'b', kind: 'run', ask: 'Smart rebase', reply: 'Rebased.', at: '2026-12-16T11:00:00Z' }),
    x({ key: 'c', kind: 'run', ask: 'Review', at: '2026-12-16T12:00:00Z' }),
    x({ key: 'd', ask: 'And now?', at: '2026-12-16T12:30:00Z' }),
  ])
  assert.deepEqual(
    t.map((u) => u.msgs.map((m) => `${m.who}:${m.text}`)),
    [['you:Why is it red?', 'agent:Because of the seat.'], ['agent:Rebased.'], ['you:And now?']],
  )
  assert.equal(t[1].msgs[0].lead, 'Smart rebase')
})

test('a turn is marked when it opens a new day, and only then', () => {
  const t = turnsOf([
    x({ key: 'a', reply: 'ok', at: '2026-12-15T10:00:00' }),
    x({ key: 'b', reply: 'ok', at: '2026-12-15T11:00:00' }),
    x({ key: 'c', reply: 'ok', at: '2026-12-16T09:00:00' }),
  ])
  assert.deepEqual(
    t.map((u) => u.newDay),
    [true, false, true],
  )
})

test('chips: one per kind of change, the first name and a count', () => {
  const ops: BoardOp[] = [
    { op: 'expand', at: 'solution' },
    { op: 'expand', at: 'problem' },
    { op: 'box', id: 'drawn:1', in: 'solution', title: 'Steps' },
    { op: 'focus', at: 'solution/steps' },
  ]
  const c = chipsOf(ops, true, title)
  assert.deepEqual(
    c.map((k) => k.label),
    ['Opened: Solution +1', 'Added: Steps', 'Moved to: Steps'],
  )
  assert.deepEqual(c[0].keys, ['solution', 'problem'])
  assert.ok(c.every((k) => k.real))
})

test('chips: a link names both ends; an unknown box is named by its last path part', () => {
  const [c] = chipsOf([{ op: 'link', from: 'a/b/seat.ts', to: 'solution' }], true, title)
  assert.equal(c.label, 'Linked: seat.ts to Solution')
  assert.deepEqual(c.keys, ['a/b/seat.ts', 'solution'])
})

test('chips: more kinds than fit fold into one that lights what they touched', () => {
  const ops: BoardOp[] = [
    { op: 'focus', at: 'a' },
    { op: 'expand', at: 'b' },
    { op: 'collapse', at: 'c' },
    { op: 'note', at: 'd', text: 'x' },
    { op: 'remove', id: 'e' },
  ]
  const c = chipsOf(ops, true, title, 3)
  assert.equal(c.length, 3)
  assert.equal(c[2].label, '+3 more')
  assert.deepEqual(c[2].keys, ['c', 'd', 'e'])
  assert.deepEqual(touchedBy(c), ['a', 'b', 'c', 'd', 'e'])
})

test('chips: the agent’s own drawing wins; without one the words’ derived changes stand, marked as derived', () => {
  const derived: BoardOp[] = [{ op: 'focus', at: 'solution' }]
  const own = chipsOfExchange(x({ key: 'a', ops: [{ op: 'expand', at: 'problem' }] }), derived, title)
  assert.deepEqual(
    own.map((k) => [k.label, k.real]),
    [['Opened: Problem', true]],
  )
  const said = chipsOfExchange(x({ key: 'b' }), derived, title)
  assert.deepEqual(
    said.map((k) => [k.label, k.real]),
    [['Moved to: Solution', false]],
  )
  assert.deepEqual(chipsOfExchange(x({ key: 'c' }), [], title), [])
})

test('keysOf: where an operation acts', () => {
  assert.deepEqual(keysOf({ op: 'box', id: 'n', in: 'p', title: 't' }), ['n'])
  assert.deepEqual(keysOf({ op: 'link', from: 'a', to: 'b' }), ['a', 'b'])
})

test('lane: status lines stand between the turns by time, after a turn of the same moment', () => {
  const turns = turnsOf([
    x({ key: 'a', reply: 'ok', at: '2026-12-16T10:00:00Z' }),
    x({ key: 'b', reply: 'ok', at: '2026-12-16T12:00:00Z' }),
  ])
  const rows = laneOf(turns, [
    { key: 'e1', at: '2026-12-16T11:00:00Z', icon: 'push', label: 'Pushed' },
    { key: 'e2', at: '2026-12-16T10:00:00Z', icon: 'ci-red', label: 'CI red' },
  ])
  assert.deepEqual(
    rows.map((r) => (r.kind === 'turn' ? r.turn.key : r.key)),
    ['a', 'e2', 'e1', 'b'],
  )
})
