import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PlanNode } from '../../server/planOps.ts'
import { boardOf, comesBefore, layoutBoard, PAD } from './planBoard.ts'

const t = (id: string, parent: string, type?: string): PlanNode => ({
  id,
  kind: 'ticket',
  title: `Ticket ${id}`,
  parent,
  estimate: 2,
  ...(type && { state: { name: type, type } }),
})
const nodes: PlanNode[] = [
  { id: 'g', kind: 'goal', title: 'Seat pausing' },
  { id: 'e1', kind: 'epic', title: 'Admins can pause', parent: 'g' },
  { id: 'e2', kind: 'epic', title: 'Billing follows', parent: 'g' },
  { id: 'later', kind: 'epic', title: 'Later', parent: 'g' },
  t('a', 'e1', 'completed'),
  t('b', 'e1', 'started'),
  t('c', 'e2'),
  t('d', 'g'),
  t('cut', 'later'),
]
const tied = [
  { id: 'p2', title: 'Identity', says: 'depends on', kind: 'needs' as const, mine: true },
  { id: 'p3', title: 'Reports', says: 'feeds into', kind: 'feeds' as const, mine: true },
  { id: 'p4', title: 'Old', says: 'supersedes', kind: 'supersedes' as const, mine: true },
  { id: 'p5', title: 'Data', says: 'is fed by', kind: 'feeds' as const, mine: false },
]

test('the board’s model: streams with their tickets, loose tickets apart, cut work left out, tied plans by side', () => {
  const m = boardOf({ title: 'Seat pausing', nodes, tied }, 'later')
  assert.equal(m.goal.title, 'Seat pausing')
  assert.deepEqual(
    m.streams.map((s) => [s.name, s.tickets.map((x) => x.id).join(), s.done, s.points]),
    [
      ['Admins can pause', 'a,b', 1, 4],
      ['Billing follows', 'c', 0, 2],
      ['Not in a stream', 'd', 0, 2],
    ],
  )
  assert.deepEqual(
    m.streams[0].tickets.map((x) => x.state),
    ['done', 'going'],
  )
  assert.deepEqual(
    m.before.map((x) => x.id),
    ['p2', 'p5'],
  ) // what it waits for
  assert.deepEqual(
    m.after.map((x) => x.id),
    ['p3', 'p4'],
  )
  assert.equal(comesBefore({ kind: 'needs', mine: false }), false) // the other plan needs this one: it comes after
})

test('the layout keeps every box inside the room and apart, whatever the room', () => {
  const m = boardOf({ title: 'Seat pausing', nodes, tied }, 'later')
  for (const area of [
    { w: 1400, h: 800 },
    { w: 900, h: 600 },
    { w: 640, h: 700 },
    { w: 360, h: 640 },
  ]) {
    const l = layoutBoard(m, area)
    const boxes = [l.goal, ...l.streams, ...l.before, ...l.after]
    for (const b of boxes) {
      assert.ok(b.x >= PAD - 1 && b.x + b.w <= area.w - PAD + 1, `inside across at ${area.w}: ${JSON.stringify(b)}`)
      assert.ok(b.y >= PAD - 1 && b.y + b.h <= area.h - PAD + 1, `inside down at ${area.h}`)
    }
    for (const a of boxes)
      for (const b of boxes)
        if (a !== b)
          assert.ok(
            a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
            `apart at ${area.w}x${area.h}`,
          )
    for (const s of l.streams) assert.equal(s.rows + s.more, s.tickets.length)
  }
  // a narrow room has no side columns: the tied plans are in the brief's card instead
  assert.equal(layoutBoard(m, { w: 360, h: 640 }).before.length, 0)
  assert.equal(layoutBoard(m, { w: 640, h: 700 }).before.length, 2)
})

test('a stream shows the tickets that fit and counts the rest', () => {
  const many: PlanNode[] = [
    { id: 'g', kind: 'goal', title: 'G' },
    { id: 'e', kind: 'epic', title: 'E', parent: 'g' },
    ...Array.from({ length: 30 }, (_, i) => t(`t${i}`, 'e')),
  ]
  const s = layoutBoard(boardOf({ title: 'G', nodes: many }), { w: 900, h: 500 }).streams[0]
  assert.ok(s.rows > 0 && s.rows < 30)
  assert.equal(s.more, 30 - s.rows)
})
