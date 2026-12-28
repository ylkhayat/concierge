import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countFindings, readFinding } from '../../../shared/findings.ts'
import { findingAt, mapNodes, type Term } from './mindmap.ts'
import { findingKey, findingOf, footLeftOf, listRoom, pickFinding, toCheck, WORD } from './check.ts'

test('a finding is read as its severity, its headline and the rest', () => {
  const f = readFinding('**MEDIUM — The lists sort on a field with no index**\n\n### 1. System\nmore')
  assert.deepEqual([f.sev, f.title], ['medium', 'The lists sort on a field with no index'])
  assert.match(f.rest, /^### 1\. System/)
  assert.equal(readFinding('Rename this helper').sev, 'note')
  assert.equal(readFinding('Rename this helper').title, 'Rename this helper')
})

test('a finding with a badge before its words has the grade of the badge', () => {
  const f = readFinding('![blocking](https://x.test/b.svg) ![norm](y) Null when the seat is gone\nmore')
  assert.deepEqual([f.sev, f.title, f.rest], ['blocker', 'Null when the seat is gone', 'more'])
})

test('the gravest comes first, a dropped one keeps its place, and the place is the file and line', () => {
  const list = toCheck([
    { id: 'a', body: '**LOW — a**', dropped: false, path: 'server/x.ts', line: 4 },
    { id: 'b', body: '**HIGH — b**', dropped: true },
    { id: 'c', body: '**MEDIUM — c**', dropped: false },
    { id: 'd', body: '**BLOCKER: d**', dropped: false },
  ])
  assert.deepEqual(
    list.map((f) => f.id),
    ['d', 'b', 'c', 'a'],
  )
  assert.equal(list[3].where, 'x.ts:4')
  assert.equal(list[1].where, 'The whole PR')
})

test('the detail shows the chosen finding while it is listed, else the first kept one', () => {
  const list = toCheck([
    { id: 'a', body: '**LOW — a**', dropped: true },
    { id: 'b', body: '**HIGH — b**', dropped: false },
  ])
  assert.equal(pickFinding(list, 'a')?.id, 'a')
  assert.equal(pickFinding(list, 'gone')?.id, 'b')
  assert.equal(pickFinding(list)?.id, 'b')
  assert.equal(pickFinding(toCheck([{ id: 'c', body: 'x', dropped: true }]))?.id, 'c')
  assert.equal(pickFinding([]), undefined)
})

test('what posting sends is counted by the grades the list shows', () => {
  const bodies = ['**BLOCKER — a**', '**HIGH — b**', '**MEDIUM — c**', 'Rename this']
  const list = bodies.map((body, i) => ({ id: `${i}`, body, dropped: i === 3 }))
  assert.deepEqual(countFindings(list), { toPost: 3, blocking: 2, dropped: 1 })
  // (the rows the list draws under its heading, by their own marks)
  const rows = toCheck(list)
  assert.equal(rows.filter((f) => !f.dropped).length, 3)
  assert.equal(rows.filter((f) => !f.dropped && WORD[f.sev] === 'Blocking').length, 2)
})

test('a finding hangs on the step its file and line are in, else on the Solution', () => {
  const T = (key: string, more: Partial<Term> = {}): Term => ({
    key,
    term: key,
    kind: 'step',
    parts: [],
    links: [],
    ...more,
  })
  const root = T('work', {
    kind: 'work',
    parts: [
      T('solution', {
        kind: 'outcome',
        parts: [
          T('solution/process/1', { proof: [{ file: 'server/seats.ts', lines: '1-20' }] }),
          T('solution/process/2', { proof: [{ file: 'server/seats.ts', lines: '30-60' }] }),
        ],
      }),
      T('problem', { kind: 'problem' }),
    ],
  })
  assert.equal(findingAt({ path: 'server/seats.ts', line: 42 }, root), 'solution/process/2')
  assert.equal(findingAt({ path: 'server/seats.ts' }, root), 'solution/process/1')
  assert.equal(findingAt({ path: 'server/other.ts', line: 3 }, root), 'solution') // (not on the map: never a neighbour's)
  assert.equal(findingAt({}, root), 'solution')
  const { nodes } = mapNodes(
    root,
    [],
    toCheck([{ id: 'a', body: '**HIGH — x**', dropped: false, path: 'server/seats.ts' }]),
  )
  const card = nodes.find((n) => n.key === findingKey('a'))
  assert.equal(card?.parent, 'solution/process/1')
  assert.deepEqual(card?.finding, { sev: 'high', dropped: false })
})

test('a card names its finding, and no other card does', () => {
  assert.equal(findingOf(findingKey('f1')), 'f1')
  assert.equal(findingOf('thread:1'), undefined)
})

test('the list takes the height of its rows, the map gives way down to its least, then the list scrolls', () => {
  assert.equal(listRoom(1, 900), 200) // (one row: the words beside it still have their room)
  assert.equal(listRoom(6, 900), 36 + 6 * 32 + 12)
  assert.equal(listRoom(20, 1300), 688) // all twenty, the map has the rest
  const at660 = listRoom(20, 660)
  assert.ok(660 - at660 >= 300 && at660 >= 330, String(at660))
  assert.equal(listRoom(20, 360), 180) // a low window: half each
  assert.equal(listRoom(20, 0), 0)
})

test('the lane opened over the list leaves it the rest, or takes its place when fewer than three rows would be left', () => {
  assert.equal(footLeftOf(240, 0), 240)
  assert.equal(footLeftOf(240, -36), 240) // (no lane line at all)
  assert.equal(footLeftOf(400, 160), 240)
  assert.equal(footLeftOf(240, 160), 0)
})
