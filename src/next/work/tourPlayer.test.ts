import assert from 'node:assert/strict'
import { test } from 'node:test'
import { treeOf, type WNode } from './whiteboard.ts'
import {
  anchorOf,
  bubbleBeside,
  dwellMs,
  headOf,
  liveSteps,
  nextLive,
  revealPlan,
  stepKey,
  stepTarget,
  tipOf,
  wantFor,
  type Rect,
} from './tourPlayer.ts'

const n = (key: string, parent?: string, kind: WNode['kind'] = 'item'): WNode => ({
  key,
  parent,
  kind,
  title: key.split('/').pop()!,
})
const tree = treeOf([
  n('work', undefined, 'component'),
  n('problem', 'work'),
  n('solution', 'work'),
  n('solution/given', 'solution'),
  n('solution/process', 'solution'),
  ...[0, 1, 2, 3, 4].map((i) => n(`solution/process/${i}`, 'solution/process')),
  n('solution/gives', 'solution'),
  n('outcome', 'work'),
])
const board: Rect = { x: 4, y: 4, w: 1000, h: 600 }
const size = { w: 320, h: 150 }
const inside = (b: { x: number; y: number }) =>
  b.x >= board.x && b.y >= board.y && b.x + size.w <= board.x + board.w && b.y + size.h <= board.y + board.h
const cut = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

test('anchor: the tip is on the node and the bubble is beside the tip, for any node anywhere on the board', () => {
  for (const node of [
    { x: 20, y: 20, w: 300, h: 80 },
    { x: 700, y: 30, w: 280, h: 100 },
    { x: 40, y: 480, w: 300, h: 90 },
    { x: 690, y: 500, w: 300, h: 90 },
    { x: 200, y: 100, w: 700, h: 480 }, // an open section holding half the board
  ]) {
    const a = anchorOf({ node, titleLen: 8, board, size })
    assert.ok(
      a.tip.x >= node.x && a.tip.x <= node.x + node.w && a.tip.y >= node.y && a.tip.y <= node.y + node.h,
      'tip on node',
    )
    assert.ok(inside(a.bubble), `bubble on the board ${JSON.stringify(a)}`)
    assert.equal(cut({ ...a.bubble, ...size }, headOf(node)), 0, 'never over the node head')
    // beside the node: the bubble's nearest edge is within a gap of the node's head, and the tip within a card of the bubble
    const bb = { ...a.bubble, ...size },
      h = headOf(node),
      dx = Math.max(bb.x - (h.x + h.w), h.x - (bb.x + size.w), 0),
      dy = Math.max(bb.y - (h.y + h.h), h.y - (bb.y + size.h), 0)
    assert.ok(Math.hypot(dx, dy) <= 14, `bubble beside the node head, got ${Math.hypot(dx, dy)}`)
    const tx = Math.max(bb.x - a.tip.x, a.tip.x - (bb.x + size.w), 0),
      ty = Math.max(bb.y - a.tip.y, a.tip.y - (bb.y + size.h), 0)
    assert.ok(Math.hypot(tx, ty) <= 12 + 80, `bubble near the tip, got ${Math.hypot(tx, ty)}`)
  }
})

test('anchor: tip and bubble are one function of the one rectangle, so a relayout moves both together', () => {
  const a = anchorOf({ node: { x: 100, y: 100, w: 300, h: 80 }, titleLen: 6, board, size }),
    b = anchorOf({ node: { x: 400, y: 260, w: 300, h: 80 }, titleLen: 6, board, size })
  assert.equal(b.tip.x - a.tip.x, 300)
  assert.equal(b.tip.y - a.tip.y, 160)
  assert.equal(b.bubble.x - a.bubble.x, 300)
  assert.equal(b.bubble.y - a.bubble.y, 160)
  assert.deepEqual(anchorOf({ node: { x: 100, y: 100, w: 300, h: 80 }, titleLen: 6, board, size }), a) // (deterministic)
})

test("anchor: the bubble keeps off the next step's node when a side is free, and slides at the board edge", () => {
  const node = { x: 400, y: 300, w: 300, h: 80 },
    next = { x: 410, y: 400, w: 300, h: 100 } // (just below: the bubble goes above the node, away from it)
  const a = anchorOf({ node, titleLen: 4, board, size, next })
  assert.equal(cut({ ...a.bubble, ...size }, next), 0)
  assert.equal(a.bubble.side[0], 't')
  const edge = bubbleBeside({ x: 990, y: 590 }, size, undefined, board)
  assert.ok(inside({ x: 990 + edge.x, y: 590 + edge.y }))
  assert.equal(edge.side[0], 't')
  // a board smaller than the bubble: still beside, clamped
  const tiny = bubbleBeside({ x: 50, y: 50 }, size, undefined, { x: 0, y: 0, w: 200, h: 100 })
  assert.ok(Number.isFinite(tiny.x + tiny.y))
  const t = tipOf({ x: 0, y: 0, w: 100, h: 50 }, 40, { w: 120, h: 80 })
  assert.ok(t.x <= 96 && t.y <= 50)
})

test('resolve: a drawn key stays, a gone one goes to the nearest box above, none is skipped; the other lens keeps its key', () => {
  assert.equal(stepKey(tree, 'solution/process/2', 'technical'), 'solution/process/2')
  assert.equal(stepKey(tree, 'solution/process/9', 'technical'), 'solution/process')
  assert.equal(stepKey(tree, 'solution/journey', 'technical'), 'solution/journey') // business: the reveal switches the lens
  assert.equal(stepKey(tree, 'nowhere', 'technical'), undefined)
  const steps = [{ at: 'problem' }, { at: 'nowhere' }, { at: 'outcome' }]
  const r = liveSteps(steps, tree, 'technical')
  assert.deepEqual(
    r.steps.map((s) => s.at),
    ['problem', 'outcome'],
  )
  assert.equal(r.skipped, 1)
  assert.equal(nextLive(steps, 0, 1, tree, 'technical'), 2) // forward over the gone one
  assert.equal(nextLive(steps, 2, -1, tree, 'technical'), 0)
  assert.equal(nextLive(steps, 2, 1, tree, 'technical'), undefined)
})

test('reveal: any order of nodes, each plan ends exactly at what the step needs', () => {
  const w = (at: string) => wantFor(tree, { at }, false)
  // problem (shown at the top) -> a step deep in Process: its sections open on the way in, outermost first, the part zoomed
  const deep = w('solution/process/2')
  assert.deepEqual(deep.open, ['solution', 'solution/process'])
  assert.equal(deep.focus, 'solution/process')
  const there = revealPlan({ lens: 'technical', open: [] }, deep, { at: 'solution/process/2' }, tree)
  assert.deepEqual(
    there.map((a) => [a.do, 'key' in a ? a.key : '']),
    [
      ['open', 'solution'],
      ['open', 'solution/process'],
    ],
  )
  // ...then far across to the outcome: step out of the zoom first, close what is in the way (deepest first)
  const out = wantFor(tree, { at: 'outcome' }, false)
  const back = revealPlan({ lens: 'technical', open: deep.open, focus: deep.focus }, out, { at: 'outcome' }, tree)
  assert.equal(back[0].do, 'unzoom')
  const kinds = back.map((a) => a.do)
  assert.ok(kinds.every((k) => ['unzoom', 'close', 'open'].includes(k)))
  const last = back.at(-1) as { open: string[] }
  assert.deepEqual([...last.open].sort(), [...out.open].sort())
  // already there: nothing to do (no click without an effect)
  assert.deepEqual(revealPlan({ lens: 'technical', open: out.open }, out, { at: 'outcome' }, tree), [])
})

test('reveal: a node only the other lens draws starts with the lens switch; a node of the same lens never does', () => {
  const plan = revealPlan(
    { lens: 'technical', open: [] },
    wantFor(tree, { at: 'solution/journey' }, false),
    { at: 'solution/journey' },
    tree,
  )
  assert.deepEqual(plan[0], { do: 'lens', to: 'business' })
  const same = revealPlan(
    { lens: 'technical', open: [] },
    wantFor(tree, { at: 'solution/process' }, false),
    { at: 'solution/process' },
    tree,
  )
  assert.ok(same.every((a) => a.do !== 'lens'))
})

test('reveal: a thread in the lane is the box it is about; a look out keeps sections closed', () => {
  const t = treeOf([n('work', undefined, 'component'), n('solution', 'work'), n('thread:1', 'solution', 'thread')])
  assert.equal(wantFor(t, { at: 'thread:1' }, true).at, 'solution')
  assert.equal(wantFor(t, { at: 'thread:1' }, false).at, 'thread:1')
  assert.deepEqual(wantFor(tree, { at: 'solution', look: 'out' }, false).open, [])
})

test('dwell: from the text length, between 2 and 9 seconds', () => {
  assert.equal(dwellMs('Short.'), 2000)
  assert.ok(dwellMs('word '.repeat(20)) > 2000 && dwellMs('word '.repeat(20)) < 9000)
  assert.equal(dwellMs('word '.repeat(200)), 9000)
})

test('a step on a visual the answer drew: found by its id, revealed like a drawn box, shown on its own page', () => {
  const drawn = treeOf([
    ...[...tree.nodes.values()],
    { key: 'pause-flow', parent: 'solution/process/2', kind: 'visual', title: 'Pause flow' },
    { key: 'Odd Id', parent: 'solution/process', kind: 'visual', title: 'Odd' },
  ])
  const addrs = [{ id: 'solution.process.step-3', key: 'solution/process/2' }] // (what the page had when it asked)
  assert.equal(stepTarget({ node: 'pause-flow' }, addrs, drawn), 'pause-flow', 'by its id: its key')
  assert.equal(stepTarget({ node: 'odd-id' }, addrs, drawn), 'Odd Id', 'by the address its key writes')
  assert.equal(stepTarget({ node: 'solution.process.step-3' }, addrs, drawn), 'solution/process/2')
  assert.equal(stepTarget({ node: 'nowhere', at: 'outcome' }, addrs, drawn), 'outcome', 'none: the key it was given')
  assert.equal(stepKey(drawn, 'pause-flow', 'technical'), 'pause-flow')
  const inn = wantFor(drawn, { at: 'pause-flow', look: 'in' }, false)
  assert.equal(inn.focus, 'pause-flow')
  assert.ok(inn.open.includes('solution/process/2'), 'the way to it opened')
  const plain = wantFor(drawn, { at: 'pause-flow' }, false)
  assert.equal(plain.focus, 'pause-flow', 'a picture is a page: a step on it turns to it, whatever way it looks')
  assert.ok(plain.open.includes('solution/process/2'))
  assert.deepEqual(
    revealPlan({ lens: 'technical', open: [] }, inn, { at: 'pause-flow' }, drawn).filter((r) => r.do === 'lens'),
    [],
    'never a lens switch for it',
  )
})

test('anchor: a row opened in a column with free ground beside it: the bubble is level with its title, over none of its sentences, the tip at its icon', () => {
  const node = { x: 500, y: 200, w: 400, h: 34 }, // (the opened row's title row; its sentences and parts lie under it)
    sentences = { x: 500, y: 234, w: 400, h: 40, weight: 20 },
    sibling = { x: 500, y: 140, w: 400, h: 50, weight: 1 }
  const a = anchorOf({ node, titleLen: 20, board, size, others: [sentences, sibling] })
  const bb = { ...a.bubble, ...size }
  assert.equal(cut(bb, node), 0)
  assert.equal(cut(bb, sentences), 0)
  assert.equal(cut(bb, sibling), 0)
  assert.equal(bb.y, node.y)
  assert.equal(bb.x + size.w, node.x - 12)
  assert.ok(a.tip.x >= node.x && a.tip.x <= node.x + 24 && a.tip.y > node.y && a.tip.y < node.y + node.h)
})
