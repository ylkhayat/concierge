import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PlanNode } from '../../server/planOps.ts'
import { boardOf, comesBefore, layoutBoard, PAD, skeletonBoard } from './planBoard.ts'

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
      assert.ok(b.y >= PAD - 1 && b.y + b.h <= l.height - PAD + 1, `inside down at ${area.h}`)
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
  // a room too narrow for the tied plans beside the goal gives them as a line of chips under it (30 tall), else two lines each beside it
  const chips = layoutBoard(m, { w: 640, h: 700 })
  assert.equal(chips.before.length, 2)
  assert.ok(chips.before.every((b) => b.h === 30 && b.y > chips.goal.y + chips.goal.h))
  assert.ok(
    layoutBoard(m, { w: 1400, h: 800 }).before.every(
      (b) => b.h === 56 && b.x + b.w < layoutBoard(m, { w: 1400, h: 800 }).goal.x,
    ),
  )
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

test("cards are capped at 360 and centred, a last row starts at the group's left edge, a row has one height, a short room scrolls", () => {
  const many: PlanNode[] = [
    { id: 'g', kind: 'goal', title: 'G' },
    ...Array.from({ length: 5 }, (_, i) => ({ id: `e${i}`, kind: 'epic' as const, title: `E${i}`, parent: 'g' })),
    ...Array.from({ length: 10 }, (_, i) => t(`t${i}`, 'e0')),
    t('x', 'e1'),
  ]
  const wide = layoutBoard(boardOf({ title: 'G', nodes: many }), { w: 2400, h: 900 })
  assert.ok(wide.streams.every((s) => s.w === 360))
  const xs = wide.streams.map((s) => s.x)
  assert.equal(xs[0] - PAD, 2400 - PAD - (xs[4] + 360)) // the group of five columns is centred
  const narrow = layoutBoard(boardOf({ title: 'G', nodes: many }), { w: 760, h: 600 })
  const [a, b, c] = narrow.streams // two columns of at least 280, then the third alone under the first
  assert.ok(a.w >= 280 && b.x > a.x)
  assert.equal(c.x, a.x)
  assert.ok(c.y > a.y && a.h === b.h)
  // a short room keeps 3 to 6 tickets in a card and grows past the room instead
  const short = layoutBoard(boardOf({ title: 'G', nodes: many }), { w: 900, h: 300 })
  assert.equal(short.streams[0].rows, 3)
  assert.ok(short.height > 300)
  const tall = layoutBoard(boardOf({ title: 'G', nodes: many }), { w: 900, h: 1600 })
  assert.equal(tall.streams[0].rows, 6)
})

test('names are given the lines they need: a long ticket takes two, a short one stays on one, the card grows with them', () => {
  const nodes2: PlanNode[] = [
    { id: 'g', kind: 'goal', title: 'G' },
    {
      id: 'e',
      kind: 'epic',
      title: 'An epic whose name is a good deal longer than one line of a card holds',
      parent: 'g',
    },
    { ...t('a', 'e'), title: 'Admin pauses a member from the seats page without leaving it' },
    { ...t('b', 'e'), title: 'Short' },
  ]
  const s = layoutBoard(boardOf({ title: 'G', nodes: nodes2 }), { w: 900, h: 700 }).streams[0]
  assert.deepEqual(s.lines, [2, 1])
  assert.equal(s.nameLines, 2)
})

test('the skeleton uses the real board’s columns', () => {
  const sk = skeletonBoard({ w: 760 })
  const real = layoutBoard(
    boardOf({
      title: 'G',
      nodes: [
        { id: 'g', kind: 'goal', title: 'G' },
        ...[1, 2, 3].map((i) => ({ id: `e${i}`, kind: 'epic' as const, title: `E${i}`, parent: 'g' })),
      ],
    }),
    { w: 760, h: 700 },
  )
  assert.deepEqual(
    sk.cards.map((c) => [c.x, c.w]),
    real.streams.map((c) => [c.x, c.w]),
  )
})
