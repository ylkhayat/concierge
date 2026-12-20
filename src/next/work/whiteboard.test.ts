import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BoardOp } from '../../../shared/board.ts'
import {
  autoOps,
  outcomeOf,
  threadNodes,
  changeNodes,
  drawingMs,
  foldBoard,
  layoutBoard,
  nearest,
  pointerOf,
  tagPlace,
  treeOf,
  type Placed,
  type WNode,
  orth,
  routeLink,
  makerAt,
  VIS_H,
  VIS_W,
  type Op,
} from './whiteboard.ts'

const changes = [
  { path: 'server/billing/invoice.ts', status: 'modified' },
  { path: 'server/billing/invoice.test.ts', status: 'added' },
  { path: 'server/seats.ts', status: 'modified' },
  { path: 'web/members/Row.tsx', status: 'modified' },
  { path: 'package.json', status: 'modified' },
]
const base: WNode[] = [
  { key: 'change', kind: 'component', title: '#107 Pause seats' },
  ...changeNodes(changes),
  { key: 'checks', kind: 'component', title: 'Checks' },
  { key: 'test (unit)', parent: 'checks', kind: 'check', title: 'test (unit)', tone: 'fail' },
  { key: 'lint', parent: 'checks', kind: 'check', title: 'lint', tone: 'fail' },
  { key: 'review', kind: 'component', title: 'Review' },
  { key: 'thread:41', parent: 'review', kind: 'thread', title: 'Thread 41' },
  { key: 'questions', kind: 'component', title: 'Questions' },
  { key: 'q:intent:0', parent: 'questions', kind: 'question', title: 'Keep the flag?' },
]
const t = treeOf(base)

test('the change as nested boxes: folders (one-child chains as one), then their files, keyed by path', () => {
  const n = changeNodes(changes)
  assert.deepEqual(
    n.map((x) => [x.key, x.parent, x.title]),
    [
      ['server', 'change', 'server'],
      ['server/billing', 'server', 'billing'],
      ['server/billing/invoice.ts', 'server/billing', 'invoice.ts'],
      ['server/billing/invoice.test.ts', 'server/billing', 'invoice.test.ts'],
      ['server/seats.ts', 'server', 'seats.ts'],
      ['web/members', 'change', 'web/members'],
      ['web/members/Row.tsx', 'web/members', 'Row.tsx'],
      ['package.json', 'change', 'package.json'],
    ],
  )
  assert.equal(n[0].sub, '3 files')
})

test('an exchange goes where its words are about: the first named box focused, the rest opened; an action is a note', () => {
  assert.deepEqual(
    autoOps(
      { kind: 'you', ask: 'why?', reply: 'See `server/billing/invoice.ts` and `seats.ts`; lint still fails.' },
      t,
    ),
    [
      { op: 'focus', at: 'server/billing/invoice.ts' },
      { op: 'expand', at: 'server/seats.ts' },
      { op: 'expand', at: 'lint' },
    ],
  )
  const rebase = autoOps({ kind: 'run', ask: 'Smart rebase', reply: 'Smart rebase: rebased and pushed 6001.' }, t)
  assert.deepEqual(rebase, [
    { op: 'note', at: 'change', text: 'Rebased and pushed' },
    { op: 'focus', at: 'change' },
  ])
  assert.deepEqual(autoOps({ kind: 'run', ask: 'Check', reply: 'CI is still red on the current PR head.' }, t)[0], {
    op: 'note',
    at: 'checks',
    text: 'CI red',
  })
  // tool output and timings are no note
  assert.deepEqual(
    autoOps({ kind: 'run', ask: 'Smart publish', reply: 'Pushed 1 branch(es) in 2.1s; 3.3s in all' }, t).filter(
      (o) => o.op === 'note',
    ),
    [],
  )
  // a file that is not a box lands on the folder box holding it
  assert.deepEqual(autoOps({ kind: 'you', ask: 'x', reply: 'It is in server/billing/proration.ts.' }, t)[0], {
    op: 'focus',
    at: 'server/billing',
  })
})

const ev = (key: string, ...ops: BoardOp[]) => ({ key, ops })
test('the board is a fold of the exchanges: drawn things land inside what they name, unknown names are dropped', () => {
  const f = foldBoard(t, [
    ev(
      'e1',
      { op: 'focus', at: 'server/billing' },
      { op: 'box', id: 'rule', in: 'server/billing', title: 'Proration rule', keep: true },
      { op: 'box', id: 'tmp', in: 'checks', title: 'Why red' },
      { op: 'note', at: 'tmp', text: 'lint only' },
      { op: 'link', from: 'rule', to: 'tmp', label: 'breaks' },
      { op: 'box', id: 'lost', in: 'nowhere', title: 'x' },
      { op: 'focus', at: 'nope' },
      { op: 'link', from: 'rule', to: 'nope' },
      { op: 'note', at: 'ghost', text: 'x' },
    ),
  ])
  assert.deepEqual(
    f.drawn.map((d) => [d.key, d.parent, d.keep]),
    [
      ['rule', 'server/billing', true],
      ['tmp', 'checks', false],
    ],
  )
  assert.deepEqual(
    f.notes.map((n) => n.at),
    ['tmp'],
  )
  assert.deepEqual(
    f.links.map((l) => [l.from, l.to, l.label]),
    [['rule', 'tmp', 'breaks']],
  )
  assert.equal(f.steps[0].focus, 'server/billing')
  assert.deepEqual(f.pins.get('server/billing'), ['e1'])
})

test('temporary things go when removed, or once two later exchanges did not touch them; kept ones stay', () => {
  const first = ev(
    'e1',
    { op: 'box', id: 'tmp', in: 'checks', title: 'Why red' },
    { op: 'note', at: 'checks', text: 'red' },
    { op: 'box', id: 'k', in: 'change', title: 'Kept', keep: true },
  )
  const quiet = (k: string) => ev(k, { op: 'focus', at: 'review' })
  assert.equal(foldBoard(t, [first, quiet('e2')]).drawn.length, 2) // one exchange later: still there
  const two = foldBoard(t, [first, quiet('e2'), quiet('e3')])
  assert.deepEqual(
    two.drawn.map((d) => d.key),
    ['k'],
  )
  assert.equal(two.notes.length, 0)
  // touched again: it lives on
  assert.deepEqual(
    foldBoard(t, [first, ev('e2', { op: 'focus', at: 'tmp' }), quiet('e3')]).drawn.map((d) => d.key),
    ['tmp', 'k'],
  )
  // removed by the agent (with what is inside it, its notes and links)
  const rm = foldBoard(t, [
    ev(
      'e1',
      { op: 'box', id: 'a', in: 'change', title: 'A', keep: true },
      { op: 'box', id: 'b', in: 'a', title: 'B', keep: true },
      { op: 'note', at: 'b', text: 'n', keep: true },
      { op: 'link', from: 'b', to: 'checks', keep: true },
    ),
    ev('e2', { op: 'remove', id: 'a' }),
  ])
  assert.deepEqual([rm.drawn.length, rm.notes.length, rm.links.length], [0, 0, 0])
  // yours: a temporary one you kept stays, a permanent one you took off goes
  const mine = foldBoard(t, [first, quiet('e2'), quiet('e3')], { kept: ['tmp'], removed: ['k'] })
  assert.deepEqual(
    mine.drawn.map((d) => [d.key, d.keep]),
    [['tmp', true]],
  )
})

test('pins: each exchange on the box it was about, many on one box together', () => {
  const f = foldBoard(
    t,
    Array.from({ length: 12 }, (_, i) => ev(`e${i}`, { op: 'focus', at: i % 3 ? 'checks' : 'lint' })),
  )
  assert.equal(f.pins.get('checks')?.length, 8)
  assert.equal(f.pins.get('lint')?.length, 4)
})

const overlaps = (a: Placed, b: Placed) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5
const inside = (a: Placed, b: Placed) =>
  a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5
function fits(items: Placed[], area: { w: number; h: number }, what: string) {
  for (const i of items)
    assert.ok(
      i.x >= 0 && i.y >= 0 && i.x + i.w <= area.w + 0.5 && i.y + i.h <= area.h + 0.5,
      `${what}: ${i.id} off the board ${JSON.stringify(i)}`,
    )
  // boxes of the same level never cover each other; a row is inside its region or card
  const shells = items.filter((i) => i.type === 'region' || i.type === 'line' || i.type === 'card')
  const lvl = (i: Placed) => (i.type === 'card' ? 1 : 0)
  shells.forEach((a, k) =>
    shells.slice(k + 1).forEach((b) => {
      if (lvl(a) === lvl(b)) assert.ok(!overlaps(a, b), `${what}: ${a.id} over ${b.id}`)
    }),
  )
  const rows = items.filter((i) => i.type === 'row' || i.type === 'note' || i.type === 'more')
  rows.forEach((a, k) =>
    rows.slice(k + 1).forEach((b) => assert.ok(!overlaps(a, b), `${what}: row ${a.id} over ${b.id}`)),
  )
  for (const r of rows)
    assert.ok(
      shells.some((s) => inside(r, s)),
      `${what}: row ${r.id} outside every box`,
    )
}
const many = (n: number): WNode[] => [
  { key: 'change', kind: 'component', title: 'Change' },
  ...changeNodes(Array.from({ length: n }, (_, i) => ({ path: `d${i % 7}/sub${i % 3}/f${i}.ts`, status: 'modified' }))),
  { key: 'checks', kind: 'component', title: 'Checks' },
  ...Array.from({ length: Math.ceil(n / 4) }, (_, i) => ({
    key: `c${i}`,
    parent: 'checks',
    kind: 'check' as const,
    title: `check ${i}`,
  })),
  { key: 'review', kind: 'component', title: 'Review' },
  { key: 'questions', kind: 'component', title: 'Questions' },
]

test('the layout fits the board for 1, 6 and 40 boxes, open, focused and collapsed, at every size, nothing over anything', () => {
  for (const nodes of [[{ key: 'change', kind: 'component' as const, title: 'Change' }], base.slice(0, 6), many(40)]) {
    const tr = treeOf(nodes)
    const views = [
      { open: new Set<string>(), closed: new Set<string>() },
      { open: new Set([...tr.nodes.keys()]), closed: new Set<string>() },
      { open: new Set<string>(), closed: new Set(tr.roots) },
      { focus: 'change', at: [...tr.nodes.keys()].at(-1), open: new Set<string>(), closed: new Set<string>() },
      { focus: [...tr.nodes.keys()][2] ?? 'change', open: new Set([...tr.nodes.keys()]), closed: new Set<string>() },
    ]
    for (const area of [
      { w: 1000, h: 700 },
      { w: 520, h: 560 },
      { w: 380, h: 420 },
      { w: 820, h: 300 },
    ]) {
      for (const view of views) {
        const l = layoutBoard(tr, [], view, area)
        fits(l.items, area, `${tr.nodes.size} boxes ${area.w}x${area.h} ${view.focus ?? 'overview'}`)
        for (const k of tr.roots) assert.ok(l.rectOf(k), 'every component is on the board')
      }
    }
  }
})

test('focused: the box takes the board, its boxes are cards, the other components are a line each along the top', () => {
  const l = layoutBoard(
    t,
    [],
    { focus: 'change', at: 'server/billing/invoice.ts', open: new Set(), closed: new Set() },
    { w: 900, h: 600 },
  )
  const main = l.items.find((i) => i.id === 'change')!
  assert.equal(main.type, 'region')
  assert.equal(main.w, 900 - 28, 'the width of the board')
  // only as tall as its boxes need, and the whole of it in the middle, top to bottom
  const top = Math.min(...l.items.map((i) => i.y)),
    bottom = Math.max(...l.items.map((i) => i.y + i.h))
  assert.ok(Math.abs(top - (600 - bottom)) < 2, `centred: ${top} above, ${600 - bottom} below`)
  // a line from the head to each other component, and from the focused head to each of its boxes
  assert.deepEqual(l.wires.map((w) => w.id).sort(), [
    'wire:checks',
    'wire:package.json',
    'wire:questions',
    'wire:review',
    'wire:server',
    'wire:web/members',
  ])
  assert.deepEqual(
    l.items.filter((i) => i.type === 'line').map((i) => i.id),
    ['checks', 'review', 'questions'],
  )
  assert.deepEqual(
    l.items.filter((i) => i.type === 'card').map((i) => i.id),
    ['server', 'web/members', 'package.json'],
  )
  // what the exchange is about is drawn, down its path
  assert.equal(
    l.rectOf('server/billing/invoice.ts')?.w && l.items.find((i) => i.id === 'server/billing/invoice.ts')?.type,
    'row',
  )
  // collapsed in the overview: its one line
  const c = layoutBoard(t, [], { open: new Set(), closed: new Set(['checks']) }, { w: 900, h: 600 })
  assert.equal(c.items.find((i) => i.id === 'checks')!.type, 'line')
  assert.equal(
    c.items.find((i) => i.id === 'lint'),
    undefined,
  )
  assert.equal(c.rectOf('lint'), c.rectOf('checks')) // a hidden box is where its nearest drawn parent is
})

test('the arrow keys go to the nearest box that way', () => {
  const r = (node: string, x: number, y: number) => ({ node, x, y, w: 10, h: 10 })
  const all = [r('a', 0, 0), r('b', 100, 0), r('c', 0, 100), r('d', 100, 100)]
  assert.equal(nearest(all[0], all, 'right'), 'b')
  assert.equal(nearest(all[0], all, 'down'), 'c')
  assert.equal(nearest(all[0], all, 'up'), undefined)
})

test('the pointer: idle says Agent; a working run says what it does; drawing wins while what was drawn appears', () => {
  assert.deepEqual(pointerOf({ working: false }, {}), { mode: 'idle', tag: 'Agent' })
  assert.deepEqual(pointerOf({ working: true }, {}), { mode: 'working', tag: 'Working' })
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'tool', tool: 'Read', text: 'server/seats.ts' } }, {}), {
    mode: 'working',
    tag: 'Reading',
  })
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'tool', tool: 'Bash', text: 'pnpm vitest run' } }, {}), {
    mode: 'working',
    tag: 'Running tests',
  })
  assert.deepEqual(
    pointerOf({ working: true, last: { kind: 'tool', tool: 'Bash', text: 'git push origin HEAD' } }, {}),
    { mode: 'working', tag: 'Pushing' },
  )
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'text', text: 'Looking' } }, {}), {
    mode: 'working',
    tag: 'Working',
  })
  assert.deepEqual(pointerOf({ working: false }, { thinking: true }), { mode: 'working', tag: 'Thinking' })
  assert.deepEqual(pointerOf({ working: true }, { drawing: true }), { mode: 'drawing', tag: 'Drawing' })
  assert.equal(drawingMs(5), 260 + 4 * 140 + 320)
})

test('few boxes in a focused part: comfortable cards in the middle, not chips at the top of an empty frame', () => {
  const two: WNode[] = [
    { key: 'change', kind: 'component', title: 'C' },
    { key: 'checks', kind: 'component', title: 'Checks' },
    { key: 'lint', parent: 'checks', kind: 'check', title: 'lint' },
    { key: 'unit', parent: 'checks', kind: 'check', title: 'unit' },
  ]
  const l = layoutBoard(treeOf(two), [], { focus: 'checks', open: new Set(), closed: new Set() }, { w: 1200, h: 700 })
  const cards = l.items.filter((i) => i.type === 'card')
  assert.ok(
    cards.every((c) => c.big && c.h >= 90 && c.w <= 380),
    'big cards',
  )
  const region = l.items.find((i) => i.id === 'checks')!
  assert.ok(region.h < 300, `the frame is as tall as its content (${region.h})`)
  assert.ok(region.y > 150, 'in the middle of the board')
  fits(l.items, { w: 1200, h: 700 }, 'two')
  assert.deepEqual(l.wires.map((w) => w.id).sort(), ['wire:checks', 'wire:lint', 'wire:unit'])
})

test('the tag goes where it covers no text, outside the box when it can, never off the board', () => {
  const board = { x: 0, y: 0, w: 600, h: 400 },
    box = { x: 100, y: 100, w: 300, h: 40 }
  // right-below would cover a row under the box: it goes out past the box's right edge
  const row = { x: 100, y: 140, w: 300, h: 28 }
  const p = tagPlace({ x: 380, y: 120 }, { w: 90, h: 18 }, box, [box, row], board)
  const r = { x: 380 + p.x, y: 120 + p.y, w: 90, h: 18 }
  const hit = (a: typeof r, b: typeof r) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  assert.ok(!hit(r, box) && !hit(r, row), JSON.stringify(r))
  // at the board's right edge: never past it
  const q = tagPlace({ x: 590, y: 50 }, { w: 90, h: 18 }, undefined, [], board)
  assert.ok(590 + q.x + 90 <= 600 && 590 + q.x >= 0)
})

test('outcomes in a few words: pushed, rebased, CI red on a check, replies posted; nothing else', () => {
  assert.deepEqual(outcomeOf('Smart publish: pushed 5 fixes and posted 5 replies.'), {
    at: 'change',
    text: 'Pushed 5 fixes',
  })
  assert.deepEqual(outcomeOf('Pushed 2 commits.'), { at: 'change', text: 'Pushed 2 commits' })
  assert.deepEqual(outcomeOf('CI failed: lint is red on the head.', ['lint', 'test (unit)']), {
    at: 'checks',
    text: 'CI red on lint',
  })
  assert.deepEqual(outcomeOf('Posted 3 replies.'), { at: 'review', text: 'Posted 3 replies' })
  assert.equal(outcomeOf('Pushed 1 branch(es) in 2.1s; 3.3s in all'), undefined)
  assert.equal(outcomeOf('Nothing has changed since my last answer.'), undefined)
})

test('threads: by file when the server says where, by their first words, never an id; flat from an older server', () => {
  const refs = [
    { id: 'a', thread: 4914805501, path: 'docs/dayprep.md', line: 3, said: 'why not reuse the helper?' },
    { id: 'b', thread: 2, path: 'docs/dayprep.md', said: 'typo' },
    { id: 'c', db: 7, said: 'And the PR body?' },
  ]
  const g = threadNodes(refs)
  assert.deepEqual(
    g.map((n) => [n.key, n.parent, n.title]),
    [
      ['review:docs/dayprep.md', 'review', 'dayprep.md'],
      ['thread:4914805501', 'review:docs/dayprep.md', 'why not reuse the helper?'],
      ['thread:2', 'review:docs/dayprep.md', 'typo'],
      ['review:on-the-pr', 'review', 'On the PR'],
      ['thread:7', 'review:on-the-pr', 'And the PR body?'],
    ],
  )
  assert.ok(g.every((n) => !/\d{5,}/.test(n.title)))
  const flat = threadNodes([
    { id: 'a', thread: 4914805501 },
    { id: 'b', db: 9 },
  ])
  assert.deepEqual(
    flat.map((n) => [n.parent, n.title]),
    [
      ['review', 'A review thread'],
      ['review', 'A comment on the PR'],
    ],
  )
})

test('tidy lines: right angles with rounded corners; a link goes round boxes, its words on free ground or (none) on hover', () => {
  assert.equal(
    orth([
      [0, 0],
      [0, 20],
      [30, 20],
    ]),
    'M 0 0 L 0 15 Q 0 20 5 20 L 30 20',
  )
  const a = { x: 0, y: 0, w: 100, h: 40 },
    b = { x: 0, y: 120, w: 100, h: 40 },
    mid = { x: 0, y: 60, w: 100, h: 40 }
  const r = routeLink(a, b, 'tested by', [mid], { x: 0, y: 0, w: 400, h: 300 })
  assert.ok(r.label && r.label.x > 100, 'the words beside the boxes, not over the one between')
  const none = routeLink(a, b, 'tested by', [mid, { x: 100, y: 0, w: 300, h: 300 }], { x: 0, y: 0, w: 400, h: 300 })
  assert.equal(none.label, undefined) // nowhere free: the line alone, its words in the hover tip
})

test('a focused box with nothing inside is not focused: the whole board shows', () => {
  const ns: WNode[] = [
    { key: 'change', kind: 'component', title: 'C' },
    { key: 'checks', kind: 'component', title: 'Checks' },
    { key: 'lint', parent: 'checks', kind: 'check', title: 'lint' },
  ]
  const l = layoutBoard(treeOf(ns), [], { focus: 'change', open: new Set(), closed: new Set() }, { w: 1200, h: 700 })
  assert.equal(l.zoom, undefined)
  assert.ok(l.items.some((i) => i.id === 'lint'))
})

test('what the agent draws inside a box has room: a title and two lines, 8px from its neighbours; a note is a full line under it', () => {
  const ns: WNode[] = [
    { key: 'change', kind: 'component', title: 'C' },
    { key: 'a', parent: 'change', kind: 'file', title: 'a.ts' },
    { key: 'd', parent: 'change', kind: 'drawn', title: 'Rule', text: 'Reads the pause date before it charges' },
    { key: 'b', parent: 'change', kind: 'file', title: 'b.ts' },
  ]
  const l = layoutBoard(
    treeOf(ns),
    [{ id: 'n1', at: 'd', text: 'why', keep: true, touched: 0 }],
    { open: new Set(), closed: new Set() },
    { w: 1200, h: 700 },
  )
  const at = (k: string) => l.items.find((i) => i.id === k)!
  assert.ok(at('d').h >= 52)
  assert.ok(at('d').y - (at('a').y + at('a').h) >= 8)
  const note = at('n1')
  assert.ok(note.y >= at('d').y + at('d').h && note.x === at('d').x && note.w === at('d').w)
  assert.ok(at('b').y - (note.y + note.h) >= 8)
})

test('what the agent drew is never folded into "+N more": the older rows fold first', () => {
  const ns: WNode[] = [{ key: 'change', kind: 'component', title: 'C' }]
  for (let i = 0; i < 12; i++) ns.push({ key: `f${i}`, parent: 'change', kind: 'file', title: `f${i}.ts` })
  ns.push({ key: 'd', parent: 'change', kind: 'drawn', title: 'Rule', text: 'Reads the pause date' })
  const l = layoutBoard(
    treeOf(ns),
    [{ id: 'n1', at: 'd', text: 'why', keep: false, touched: 0 }],
    { open: new Set(), closed: new Set() },
    { w: 400, h: 260 },
  )
  assert.ok(
    l.items.some((i) => i.type === 'more'),
    'something is folded',
  )
  assert.ok(l.items.some((i) => i.id === 'd') && l.items.some((i) => i.id === 'n1'), 'not what was drawn')
})

test('focused: the box holding what the agent drew stays open with it, the other boxes give way', () => {
  const ns: WNode[] = [
    { key: 'change', kind: 'component', title: 'C' },
    { key: 'checks', kind: 'component', title: 'Checks' },
  ]
  for (const c of ['a', 'b', 'c']) {
    ns.push({ key: c, parent: 'change', kind: 'folder', title: c })
    for (let i = 0; i < 6; i++) ns.push({ key: `${c}${i}`, parent: c, kind: 'file', title: `${c}${i}.ts` })
  }
  ns.push(
    { key: 'd', parent: 'a', kind: 'drawn', title: 'Rule', text: 'Reads the pause date' },
    { key: 'e', parent: 'a', kind: 'drawn', title: 'Why', text: 'Old rounding' },
  )
  const l = layoutBoard(
    treeOf(ns),
    [{ id: 'n1', at: 'e', text: 'fixed', keep: false, touched: 0 }],
    { focus: 'change', at: 'd', open: new Set(), closed: new Set() },
    { w: 700, h: 420 },
  )
  for (const k of ['d', 'e', 'n1'])
    assert.ok(
      l.items.some((i) => i.id === k),
      k,
    )
  fits(l.items, { w: 700, h: 420 }, 'drawn')
})

test('a tall box holding a drawing is never folded into "+N more", even when the others must give way', () => {
  const ns: WNode[] = [
    { key: 'change', kind: 'component', title: 'C' },
    { key: 'checks', kind: 'component', title: 'Checks' },
    { key: 'lint', parent: 'checks', kind: 'check', title: 'lint' },
    { key: 'server', parent: 'change', kind: 'folder', title: 'server' },
    { key: 'billing', parent: 'server', kind: 'folder', title: 'billing' },
    { key: 'inv', parent: 'billing', kind: 'file', title: 'invoice.ts' },
    { key: 'seats', parent: 'server', kind: 'file', title: 'seats.ts' },
    { key: 'web', parent: 'change', kind: 'folder', title: 'web' },
    { key: 'm', parent: 'web', kind: 'file', title: 'M.tsx' },
    { key: 'pkg', parent: 'change', kind: 'file', title: 'package.json' },
    { key: 'rule', parent: 'billing', kind: 'drawn', title: 'Rule', text: 'x' },
    { key: 'red', parent: 'billing', kind: 'drawn', title: 'Why', text: 'y' },
  ]
  const l = layoutBoard(
    treeOf(ns),
    [{ id: 'n', at: 'red', text: 'f', keep: false, touched: 0 }],
    { focus: 'change', at: 'inv', open: new Set(), closed: new Set() },
    { w: 483, h: 400 },
  )
  for (const k of ['server', 'rule', 'red', 'n'])
    assert.ok(
      l.items.some((i) => i.id === k),
      k,
    )
})

test('at rest, little to show (a ticket): the first part at the centre with its boxes as cards, the others under it, lines only between boxes', () => {
  const ns: WNode[] = [
    { key: 'ticket', kind: 'component', title: 'WA-1524 Ship it' },
    { key: 'pr:4980', parent: 'ticket', kind: 'item', title: '#4980 Ship it', sub: 'Open · CI green' },
    { key: 'agent', kind: 'component', title: 'The agent', sub: 'Posted reply' },
    { key: 'questions', kind: 'component', title: 'Questions' },
    { key: 'q1', parent: 'questions', kind: 'question', title: 'Keep the old endpoint?' },
  ]
  const l = layoutBoard(treeOf(ns), [], { open: new Set(), closed: new Set() }, { w: 480, h: 430 })
  const at = (k: string) => l.items.find((i) => i.id === k)!
  assert.equal(l.zoom, undefined)
  assert.equal(at('pr:4980').type, 'card')
  assert.ok(at('agent').y > at('ticket').y + at('ticket').h && at('questions').y > at('ticket').y)
  const used = Math.max(...l.items.map((i) => i.y + i.h)) - Math.min(...l.items.map((i) => i.y))
  assert.ok(used > 430 * 0.45, `it fills the board (${used})`)
  fits(l.items, { w: 480, h: 430 }, 'rest')
  // every line starts and ends on a box
  const boxes = l.items.filter((i) => i.type !== 'note' && i.type !== 'more')
  const on = (x: number, y: number) =>
    boxes.some((b) => x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 1 && y <= b.y + b.h + 1)
  for (const w of l.wires) {
    const n = w.d.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
    assert.ok(on(n[0], n[1]) && on(n.at(-2)!, n.at(-1)!), `no stub: ${w.id}`)
  }
})

test('the agent tag stays inside the padded board, beside the tip and off the connectors', () => {
  const board = { x: 14, y: 14, w: 600, h: 400 }
  const ticket = { x: 200, y: 20, w: 300, h: 80 },
    wire = { x: 340, y: 100, w: 20, h: 60 } // a connector down from the ticket
  // the agent points at the ticket's top edge: above it is outside the padding
  const tip = { x: 350, y: 22 },
    tag = { w: 90, h: 22 }
  const o = tagPlace(tip, tag, ticket, [ticket, wire], board)
  const r = { x: tip.x + o.x, y: tip.y + o.y, w: tag.w, h: tag.h }
  assert.ok(
    r.y >= board.y && r.x >= board.x && r.x + r.w <= board.x + board.w && r.y + r.h <= board.y + board.h,
    JSON.stringify(r),
  )
  const meets = (a: typeof r, b: typeof r) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  // it is the pointer's own tag: beside the tip even when that is over the box it points at, never far off on free ground
  assert.ok(!meets(r, wire), JSON.stringify(r))
  const gap = Math.hypot(Math.max(r.x - tip.x, 0, tip.x - (r.x + r.w)), Math.max(r.y - tip.y, 0, tip.y - (r.y + r.h)))
  assert.ok(gap <= 30, `the tag is ${gap}px from the tip`)
  // with nowhere free, it is still kept inside the board
  const all = { x: 0, y: 0, w: 700, h: 500 }
  const o2 = tagPlace({ x: 16, y: 16 }, tag, undefined, [all], board)
  assert.ok(16 + o2.x >= board.x && 16 + o2.y >= board.y)
})

const vev = (key: string, visuals: { id: string; ref: string }[], ...ops: Op[]) => ({ key, ops, visuals })
test('a visual is drawn like a box: under what it names, its ref by its id, kept or gone with the talk, removable', () => {
  const f = foldBoard(t, [
    vev(
      'e1',
      [{ id: 'flow', ref: 'abc12345' }],
      {
        op: 'visual',
        id: 'flow',
        in: 'server/billing',
        title: 'How proration flows',
        brief: 'Three steps',
        keep: true,
      },
      { op: 'visual', id: 'tmp', in: 'checks', title: 'Why red' },
      { op: 'visual', id: 'lost', in: 'nowhere', title: 'x' },
    ),
  ])
  assert.deepEqual(
    f.drawn.map((d) => [d.key, d.parent, d.kind, d.keep, d.visual]),
    [
      ['flow', 'server/billing', 'visual', true, { brief: 'Three steps', ref: 'abc12345' }],
      ['tmp', 'checks', 'visual', false, { brief: undefined, ref: undefined }], // (no ref: a server too old to make it)
    ],
  )
  assert.equal(f.steps[0].at, 'flow')
  const quiet = (k: string) => vev(k, [], { op: 'focus', at: 'review' })
  const later = foldBoard(t, [
    vev(
      'e1',
      [{ id: 'flow', ref: 'abc12345' }],
      { op: 'visual', id: 'flow', in: 'change', title: 'F' },
      { op: 'visual', id: 'tmp', in: 'checks', title: 'T', keep: true },
    ),
    quiet('e2'),
    quiet('e3'),
  ])
  assert.deepEqual(
    later.drawn.map((d) => d.key),
    ['tmp'],
    'a temporary visual goes once two exchanges did not touch it; a kept one stays',
  )
  // drawn again later without a ref on that line: it keeps the one it had
  const again = foldBoard(t, [
    vev('e1', [{ id: 'flow', ref: 'abc12345' }], { op: 'visual', id: 'flow', in: 'change', title: 'F' }),
    vev('e2', [], { op: 'visual', id: 'flow', in: 'change', title: 'F, again' }),
  ])
  assert.deepEqual(again.drawn[0].visual, { brief: undefined, ref: 'abc12345' })
  assert.equal(again.drawn[0].title, 'F, again')
  const rm = foldBoard(t, [
    vev('e1', [], { op: 'visual', id: 'flow', in: 'change', title: 'F', keep: true }),
    vev('e2', [], { op: 'remove', id: 'flow' }),
  ])
  assert.equal(rm.drawn.length, 0)
})

test("a visual's tile: 480 by 300 where there is room, smaller as the board gives way, never off it; focused it takes the board", () => {
  const drawn = (n: number): WNode[] =>
    Array.from({ length: n }, (_, i) => ({
      key: `v${i}`,
      parent: 'change',
      kind: 'visual' as const,
      title: `Picture ${i}`,
      visual: { ref: `ref${i}aaaaa` },
    }))
  const roomy = treeOf([...base, ...drawn(1)])
  const free: { focus?: string; open: Set<string>; closed: Set<string> } = { open: new Set(), closed: new Set() }
  const big = layoutBoard(roomy, [], { ...free, at: 'v0' }, { w: 1400, h: 1000 }).items.find((i) => i.id === 'v0')!
  assert.ok(big.w <= VIS_W && big.h >= VIS_H - 2, `roomy: ${big.w}x${big.h}`)
  for (const area of [
    { w: 1000, h: 700 },
    { w: 520, h: 560 },
    { w: 380, h: 420 },
    { w: 820, h: 300 },
  ])
    for (const n of [1, 3]) {
      const tr = treeOf([...base, ...drawn(n)])
      for (const view of [free, { ...free, focus: 'change' }]) {
        const l = layoutBoard(tr, [], view, area)
        fits(l.items, area, `${n} visuals ${area.w}x${area.h} ${view.focus ?? 'overview'}`)
        assert.ok(l.rectOf('v0'), 'what the agent drew is on the board, or the box holding it')
      }
    }
  const tight = layoutBoard(treeOf([...base, ...drawn(3)]), [], free, { w: 820, h: 300 }).items.find(
    (i) => i.id === 'v0',
  )!
  assert.ok(tight.h < VIS_H, `smaller on a short board: ${tight.h}`)
  // focused: the visual alone, larger, in the middle; Esc's way back is its parent
  const z = layoutBoard(roomy, [], { ...free, focus: 'v0' }, { w: 1200, h: 800 })
  assert.equal(z.zoom, 'v0')
  assert.deepEqual(
    z.items.map((i) => [i.id, i.type]),
    [['v0', 'card']],
  )
  assert.ok(z.items[0].w > VIS_W && z.items[0].h > VIS_H)
  fits(z.items, { w: 1200, h: 800 }, 'focused visual')
})

test("the maker's cursor rests on the first visual being made, in its picture; none when none is", () => {
  const items: Placed[] = [
    { id: 'a', node: 'a', type: 'row', x: 0, y: 0, w: 200, h: 28, depth: 0 },
    { id: 'v', node: 'v', type: 'row', x: 10, y: 40, w: 480, h: 300, depth: 0 },
    { id: 'w', node: 'w', type: 'card', x: 600, y: 40, w: 200, h: 34, depth: 0 },
  ]
  assert.equal(
    makerAt(items, () => false),
    undefined,
  )
  assert.deepEqual(
    makerAt(items, (k) => k === 'v' || k === 'w'),
    { x: 250, y: 40 + 34 + (300 - 34) / 2 },
  )
  assert.deepEqual(
    makerAt(items, (k) => k === 'w'),
    { x: 700, y: 57 },
    'a visual that is only its head: the middle of the head',
  )
})
