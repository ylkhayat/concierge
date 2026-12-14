import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BoardOp } from '../../../shared/board.ts'
import { autoOps, changeNodes, drawingMs, foldBoard, layoutBoard, nearest, pointerOf, treeOf, type Placed, type WNode } from './whiteboard.ts'

const changes = [
  { path: 'server/billing/invoice.ts', status: 'modified' }, { path: 'server/billing/invoice.test.ts', status: 'added' },
  { path: 'server/seats.ts', status: 'modified' }, { path: 'web/members/Row.tsx', status: 'modified' }, { path: 'package.json', status: 'modified' },
]
const base: WNode[] = [
  { key: 'change', kind: 'component', title: '#107 Pause seats' }, ...changeNodes(changes),
  { key: 'checks', kind: 'component', title: 'Checks' }, { key: 'test (unit)', parent: 'checks', kind: 'check', title: 'test (unit)', tone: 'fail' }, { key: 'lint', parent: 'checks', kind: 'check', title: 'lint', tone: 'fail' },
  { key: 'review', kind: 'component', title: 'Review' }, { key: 'thread:41', parent: 'review', kind: 'thread', title: 'Thread 41' },
  { key: 'questions', kind: 'component', title: 'Questions' }, { key: 'q:intent:0', parent: 'questions', kind: 'question', title: 'Keep the flag?' },
]
const t = treeOf(base)

test('the change as nested boxes: folders (one-child chains as one), then their files, keyed by path', () => {
  const n = changeNodes(changes)
  assert.deepEqual(n.map((x) => [x.key, x.parent, x.title]), [
    ['server', 'change', 'server'], ['server/billing', 'server', 'billing'], ['server/billing/invoice.ts', 'server/billing', 'invoice.ts'], ['server/billing/invoice.test.ts', 'server/billing', 'invoice.test.ts'],
    ['server/seats.ts', 'server', 'seats.ts'], ['web/members', 'change', 'web/members'], ['web/members/Row.tsx', 'web/members', 'Row.tsx'], ['package.json', 'change', 'package.json']])
  assert.equal(n[0].sub, '3 files')
})

test('an exchange goes where its words are about: the first named box focused, the rest opened; an action is a note', () => {
  assert.deepEqual(autoOps({ kind: 'you', ask: 'why?', reply: 'See `server/billing/invoice.ts` and `seats.ts`; lint still fails.' }, t),
    [{ op: 'focus', at: 'server/billing/invoice.ts' }, { op: 'expand', at: 'server/seats.ts' }, { op: 'expand', at: 'lint' }])
  const rebase = autoOps({ kind: 'run', ask: 'Smart rebase', reply: 'Smart rebase: rebased and pushed 6001.' }, t)
  assert.deepEqual(rebase, [{ op: 'note', at: 'change', text: 'Smart rebase: rebased and pushed 6001.' }, { op: 'focus', at: 'change' }])
  assert.deepEqual(autoOps({ kind: 'run', ask: 'Check', reply: 'CI is still red on the current PR head.' }, t)[0], { op: 'note', at: 'checks', text: 'CI is still red on the current PR head.' })
  // a file that is not a box lands on the folder box holding it
  assert.deepEqual(autoOps({ kind: 'you', ask: 'x', reply: 'It is in server/billing/proration.ts.' }, t)[0], { op: 'focus', at: 'server/billing' })
})

const ev = (key: string, ...ops: BoardOp[]) => ({ key, ops })
test('the board is a fold of the exchanges: drawn things land inside what they name, unknown names are dropped', () => {
  const f = foldBoard(t, [
    ev('e1', { op: 'focus', at: 'server/billing' }, { op: 'box', id: 'rule', in: 'server/billing', title: 'Proration rule', keep: true }, { op: 'box', id: 'tmp', in: 'checks', title: 'Why red' },
      { op: 'note', at: 'tmp', text: 'lint only' }, { op: 'link', from: 'rule', to: 'tmp', label: 'breaks' },
      { op: 'box', id: 'lost', in: 'nowhere', title: 'x' }, { op: 'focus', at: 'nope' }, { op: 'link', from: 'rule', to: 'nope' }, { op: 'note', at: 'ghost', text: 'x' }),
  ])
  assert.deepEqual(f.drawn.map((d) => [d.key, d.parent, d.keep]), [['rule', 'server/billing', true], ['tmp', 'checks', false]])
  assert.deepEqual(f.notes.map((n) => n.at), ['tmp'])
  assert.deepEqual(f.links.map((l) => [l.from, l.to, l.label]), [['rule', 'tmp', 'breaks']])
  assert.equal(f.steps[0].focus, 'server/billing')
  assert.deepEqual(f.pins.get('server/billing'), ['e1'])
})

test('temporary things go when removed, or once two later exchanges did not touch them; kept ones stay', () => {
  const first = ev('e1', { op: 'box', id: 'tmp', in: 'checks', title: 'Why red' }, { op: 'note', at: 'checks', text: 'red' }, { op: 'box', id: 'k', in: 'change', title: 'Kept', keep: true })
  const quiet = (k: string) => ev(k, { op: 'focus', at: 'review' })
  assert.equal(foldBoard(t, [first, quiet('e2')]).drawn.length, 2) // one exchange later: still there
  const two = foldBoard(t, [first, quiet('e2'), quiet('e3')])
  assert.deepEqual(two.drawn.map((d) => d.key), ['k'])
  assert.equal(two.notes.length, 0)
  // touched again: it lives on
  assert.deepEqual(foldBoard(t, [first, ev('e2', { op: 'focus', at: 'tmp' }), quiet('e3')]).drawn.map((d) => d.key), ['tmp', 'k'])
  // removed by the agent (with what is inside it, its notes and links)
  const rm = foldBoard(t, [ev('e1', { op: 'box', id: 'a', in: 'change', title: 'A', keep: true }, { op: 'box', id: 'b', in: 'a', title: 'B', keep: true }, { op: 'note', at: 'b', text: 'n', keep: true }, { op: 'link', from: 'b', to: 'checks', keep: true }), ev('e2', { op: 'remove', id: 'a' })])
  assert.deepEqual([rm.drawn.length, rm.notes.length, rm.links.length], [0, 0, 0])
  // yours: a temporary one you kept stays, a permanent one you took off goes
  const mine = foldBoard(t, [first, quiet('e2'), quiet('e3')], { kept: ['tmp'], removed: ['k'] })
  assert.deepEqual(mine.drawn.map((d) => [d.key, d.keep]), [['tmp', true]])
})

test('pins: each exchange on the box it was about, many on one box together', () => {
  const f = foldBoard(t, Array.from({ length: 12 }, (_, i) => ev(`e${i}`, { op: 'focus', at: i % 3 ? 'checks' : 'lint' })))
  assert.equal(f.pins.get('checks')?.length, 8)
  assert.equal(f.pins.get('lint')?.length, 4)
})

const overlaps = (a: Placed, b: Placed) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5
const inside = (a: Placed, b: Placed) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5
function fits(items: Placed[], area: { w: number; h: number }, what: string) {
  for (const i of items) assert.ok(i.x >= 0 && i.y >= 0 && i.x + i.w <= area.w + 0.5 && i.y + i.h <= area.h + 0.5, `${what}: ${i.id} off the board ${JSON.stringify(i)}`)
  // boxes of the same level never cover each other; a row is inside its region or card
  const shells = items.filter((i) => i.type === 'region' || i.type === 'line' || i.type === 'card')
  const lvl = (i: Placed) => (i.type === 'card' ? 1 : 0)
  shells.forEach((a, k) => shells.slice(k + 1).forEach((b) => { if (lvl(a) === lvl(b)) assert.ok(!overlaps(a, b), `${what}: ${a.id} over ${b.id}`) }))
  const rows = items.filter((i) => i.type === 'row' || i.type === 'note' || i.type === 'more')
  rows.forEach((a, k) => rows.slice(k + 1).forEach((b) => assert.ok(!overlaps(a, b), `${what}: row ${a.id} over ${b.id}`)))
  for (const r of rows) assert.ok(shells.some((s) => inside(r, s)), `${what}: row ${r.id} outside every box`)
}
const many = (n: number): WNode[] => [
  { key: 'change', kind: 'component', title: 'Change' }, ...changeNodes(Array.from({ length: n }, (_, i) => ({ path: `d${i % 7}/sub${i % 3}/f${i}.ts`, status: 'modified' }))),
  { key: 'checks', kind: 'component', title: 'Checks' }, ...Array.from({ length: Math.ceil(n / 4) }, (_, i) => ({ key: `c${i}`, parent: 'checks', kind: 'check' as const, title: `check ${i}` })),
  { key: 'review', kind: 'component', title: 'Review' }, { key: 'questions', kind: 'component', title: 'Questions' },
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
    for (const area of [{ w: 1000, h: 700 }, { w: 520, h: 560 }, { w: 380, h: 420 }, { w: 820, h: 300 }]) {
      for (const view of views) {
        const l = layoutBoard(tr, [], view, area)
        fits(l.items, area, `${tr.nodes.size} boxes ${area.w}x${area.h} ${view.focus ?? 'overview'}`)
        for (const k of tr.roots) assert.ok(l.rectOf(k), 'every component is on the board')
      }
    }
  }
})

test('focused: the box takes the board, its boxes are cards, the other components are a line each along the top', () => {
  const l = layoutBoard(t, [], { focus: 'change', at: 'server/billing/invoice.ts', open: new Set(), closed: new Set() }, { w: 900, h: 600 })
  const main = l.items.find((i) => i.id === 'change')!
  assert.equal(main.type, 'region')
  assert.ok(main.w * main.h > 0.6 * 900 * 600, 'most of the board')
  assert.deepEqual(l.items.filter((i) => i.type === 'line').map((i) => i.id), ['checks', 'review', 'questions'])
  assert.deepEqual(l.items.filter((i) => i.type === 'card').map((i) => i.id), ['server', 'web/members', 'package.json'])
  // what the exchange is about is drawn, down its path
  assert.equal(l.rectOf('server/billing/invoice.ts')?.w && l.items.find((i) => i.id === 'server/billing/invoice.ts')?.type, 'row')
  // collapsed in the overview: its one line
  const c = layoutBoard(t, [], { open: new Set(), closed: new Set(['checks']) }, { w: 900, h: 600 })
  assert.equal(c.items.find((i) => i.id === 'checks')!.type, 'line')
  assert.equal(c.items.find((i) => i.id === 'lint'), undefined)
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
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'tool', tool: 'Read', text: 'server/seats.ts' } }, {}), { mode: 'working', tag: 'Reading' })
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'tool', tool: 'Bash', text: 'pnpm vitest run' } }, {}), { mode: 'working', tag: 'Running tests' })
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'tool', tool: 'Bash', text: 'git push origin HEAD' } }, {}), { mode: 'working', tag: 'Pushing' })
  assert.deepEqual(pointerOf({ working: true, last: { kind: 'text', text: 'Looking' } }, {}), { mode: 'working', tag: 'Working' })
  assert.deepEqual(pointerOf({ working: false }, { thinking: true }), { mode: 'working', tag: 'Thinking' })
  assert.deepEqual(pointerOf({ working: true }, { drawing: true }), { mode: 'drawing', tag: 'Drawing' })
  assert.equal(drawingMs(5), 260 + 4 * 140 + 320)
})
