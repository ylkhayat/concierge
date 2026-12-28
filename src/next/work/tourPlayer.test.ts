import assert from 'node:assert/strict'
import { test } from 'node:test'
import { treeOf, type WNode } from './whiteboard.ts'
import {
  anchorOf,
  bubbleBeside,
  dwells,
  dwellMs,
  ease,
  freeRoom,
  glideAt,
  headOf,
  PAD,
  panFor,
  playOn,
  replayOf,
  replayParam,
  SNAP_PX,
  tripMs,
  type Play,
  liveSteps,
  nextLive,
  revealPlan,
  stepKey,
  stepTarget,
  tipOf,
  wantFor,
  wantInView,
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
    assert.ok(Math.hypot(tx, ty) <= 12 + 120, `bubble near the tip, got ${Math.hypot(tx, ty)}`)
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

// --- obstacles: the chat box and the lane ----------------------------------------------------------------------------------

const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const grow = (r: Rect, p: number): Rect => ({ x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p })

test('freeRoom: an obstacle at the foot (the chat box) takes the strip above it, PAD clear; none reaching in changes nothing', () => {
  const room: Rect = { x: 16, y: 56, w: 1000, h: 700 }
  const chat: Rect = { x: 200, y: 640, w: 600, h: 200 }
  const r = freeRoom(room, [chat])
  assert.deepEqual(r, { x: 16, y: 56, w: 1000, h: 640 - PAD - 56 })
  assert.ok(!meets(r, grow(chat, PAD - 0.5)))
  assert.deepEqual(freeRoom(room, [{ x: 2000, y: 0, w: 100, h: 100 }]), room)
  assert.deepEqual(freeRoom(room, [{ x: 0, y: 0, w: 0, h: 0 }]), room, 'an empty rectangle is no obstacle')
})
test('freeRoom: a tall side panel (the lane on a wide board) takes the room left of it; two obstacles both kept clear', () => {
  const room: Rect = { x: 16, y: 16, w: 1400, h: 800 }
  const lane: Rect = { x: 1100, y: 0, w: 340, h: 900 },
    chat: Rect = { x: 300, y: 760, w: 600, h: 120 }
  const r = freeRoom(room, [lane, chat])
  assert.ok(!meets(r, grow(lane, PAD - 0.5)) && !meets(r, grow(chat, PAD - 0.5)))
  assert.equal(r.x, 16)
  assert.equal(r.x + r.w, 1100 - PAD)
  assert.equal(r.y + r.h, 760 - PAD)
})
test('freeRoom: an obstacle over all of the room leaves it as it was (nowhere better)', () => {
  const room: Rect = { x: 16, y: 16, w: 400, h: 300 }
  assert.deepEqual(freeRoom(room, [{ x: 0, y: 0, w: 1000, h: 1000 }]), room)
})
test('panFor: a head under the chat box is moved up into the free room, one inside is not moved', () => {
  const room: Rect = { x: 16, y: 56, w: 1000, h: 500 }
  assert.deepEqual(panFor({ x: 100, y: 100, w: 300, h: 34 }, room), { dx: 0, dy: 0 })
  assert.deepEqual(panFor({ x: 100, y: 600, w: 300, h: 34 }, room), { dx: 0, dy: 556 - 634 })
  assert.deepEqual(panFor({ x: 100, y: 20, w: 300, h: 34 }, room), { dx: 0, dy: 36 })
  assert.deepEqual(panFor({ x: 900, y: 100, w: 300, h: 34 }, room), { dx: -184, dy: 0 })
})
test('anchorOf with the chat box as an obstacle: neither the tip nor the bubble is under it, both PAD clear', () => {
  const pane: Rect = { x: 16, y: 56, w: 1100, h: 760 }
  const chat: Rect = { x: 250, y: 700, w: 700, h: 160 }
  for (const y of [120, 400, 560, 640]) {
    for (const x of [40, 400, 800]) {
      const node: Rect = { x, y, w: 260, h: 48 }
      const a = anchorOf({ node, titleLen: 10, board: pane, size, obstacles: [chat] })
      const b = { x: a.bubble.x, y: a.bubble.y, ...size }
      assert.ok(!meets(b, grow(chat, PAD - 0.5)), `bubble clear of the chat box for a node at ${x},${y}`)
      assert.ok(!meets({ x: a.tip.x, y: a.tip.y, w: 1, h: 1 }, grow(chat, PAD - 0.5)), `tip clear at ${x},${y}`)
      assert.ok(b.x >= pane.x && b.x + b.w <= pane.x + pane.w && b.y >= pane.y, 'inside the pane')
    }
  }
})
test('anchorOf: the bubble is anchored from the same rectangle as the tip, 12px off it, and moves with it', () => {
  const pane: Rect = { x: 16, y: 56, w: 1100, h: 760 }
  const node: Rect = { x: 200, y: 200, w: 260, h: 48 }
  const a = anchorOf({ node, titleLen: 8, board: pane, size })
  const moved = anchorOf({ node: { ...node, x: node.x + 37, y: node.y + 11 }, titleLen: 8, board: pane, size })
  assert.deepEqual({ x: moved.tip.x - a.tip.x, y: moved.tip.y - a.tip.y }, { x: 37, y: 11 })
  assert.deepEqual(
    { x: moved.bubble.x - moved.tip.x, y: moved.bubble.y - moved.tip.y },
    { x: a.bubble.x - a.tip.x, y: a.bubble.y - a.tip.y },
    'the bubble keeps its place off the tip',
  )
  assert.equal(a.bubble.side, 'br')
  assert.equal(a.bubble.x - a.tip.x, 12)
})

// --- travel ----------------------------------------------------------------------------------------------------------------

test('tripMs: 280 to 700ms by distance, a hop under SNAP_PX set at once, reduced motion always at once', () => {
  assert.equal(tripMs(0), 0)
  assert.equal(tripMs(SNAP_PX - 0.1), 0)
  assert.equal(tripMs(SNAP_PX), 280)
  assert.equal(tripMs(5000), 700)
  assert.ok(tripMs(400) > tripMs(200) && tripMs(800) > tripMs(400))
  assert.equal(tripMs(600, true), 0)
})
test('glideAt: the trip starts and ends exactly at its ends, eased once, on a gentle arc to one hand', () => {
  const a = { x: 100, y: 100 },
    b = { x: 700, y: 100 }
  assert.deepEqual(glideAt(a, b, 0), a)
  assert.deepEqual(glideAt(a, b, 1), b)
  assert.deepEqual(glideAt(a, b, 1.3), b)
  const mid = glideAt(a, b, 0.5)
  assert.ok(Math.abs(mid.x - 400) < 1, 'halfway in time is halfway along')
  assert.ok(mid.y > 100 && mid.y - 100 <= 48, 'the arc bends, at most 48px')
  // (one ease over the whole trip: slow at both ends, fastest in the middle, never backwards)
  let prev = 0
  const steps: number[] = []
  for (let i = 1; i <= 20; i++) {
    const x = glideAt(a, b, i / 20).x
    assert.ok(x >= prev - 1e-9)
    steps.push(x - (prev || a.x))
    prev = x
  }
  assert.ok(steps[0] < steps[9] && steps[19] < steps[9])
  assert.equal(ease(0), 0)
  assert.equal(ease(1), 1)
  assert.ok(Math.abs(ease(0.5) - 0.5) < 1e-9)
  // (a tiny hop does not bend)
  assert.deepEqual(glideAt({ x: 0, y: 0 }, { x: 2, y: 0 }, 0.5).y, 0)
})

// --- the player's state machine --------------------------------------------------------------------------------------------

test('playOn: playing moves on by itself step after step, and the last step read ends it', () => {
  let s: Play = { i: 0, n: 3, mode: 'playing' }
  s = playOn(s, { do: 'dwell' })
  assert.deepEqual(s, { i: 1, n: 3, mode: 'playing' })
  s = playOn(s, { do: 'dwell' })
  s = playOn(s, { do: 'dwell' })
  assert.deepEqual(s, { i: 2, n: 3, mode: 'done' })
  assert.deepEqual(playOn(s, { do: 'dwell' }), s, 'done stays done')
})
test('playOn: a key or click elsewhere pauses; paused, the dwell never moves it; resume plays on from there', () => {
  let s: Play = { i: 1, n: 4, mode: 'playing' }
  s = playOn(s, { do: 'input' })
  assert.equal(s.mode, 'paused')
  assert.deepEqual(playOn(s, { do: 'dwell' }), s)
  s = playOn(s, { do: 'toggle' })
  assert.deepEqual(s, { i: 1, n: 4, mode: 'playing' })
  assert.deepEqual(playOn({ ...s, mode: 'done' }, { do: 'input' }), { ...s, mode: 'done' })
})
test('playOn: the arrows skip and keep the mode; Home and End; past the end is done; back from the end pauses', () => {
  const s: Play = { i: 0, n: 4, mode: 'playing' }
  assert.deepEqual(playOn(s, { do: 'next' }), { i: 1, n: 4, mode: 'playing' })
  assert.deepEqual(playOn(s, { do: 'prev' }), s)
  assert.deepEqual(playOn(s, { do: 'last' }), { i: 3, n: 4, mode: 'playing' })
  assert.deepEqual(playOn({ ...s, mode: 'paused' }, { do: 'go', i: 2 }), { i: 2, n: 4, mode: 'paused' })
  assert.deepEqual(playOn({ ...s, i: 3 }, { do: 'next' }), { i: 3, n: 4, mode: 'done' })
  assert.deepEqual(playOn({ i: 3, n: 4, mode: 'done' }, { do: 'prev' }), { i: 2, n: 4, mode: 'paused' })
  assert.deepEqual(playOn({ i: 3, n: 4, mode: 'done' }, { do: 'last' }), { i: 3, n: 4, mode: 'done' })
  assert.deepEqual(playOn(s, { do: 'go', i: 99 }).i, 3)
})
test('playOn: replay (and play at the end) starts again from the first step, playing', () => {
  assert.deepEqual(playOn({ i: 3, n: 4, mode: 'done' }, { do: 'replay' }), { i: 0, n: 4, mode: 'playing' })
  assert.deepEqual(playOn({ i: 3, n: 4, mode: 'done' }, { do: 'toggle' }), { i: 0, n: 4, mode: 'playing' })
  assert.deepEqual(playOn({ i: 3, n: 4, mode: 'done' }, { do: 'resume' }), { i: 0, n: 4, mode: 'playing' })
  assert.deepEqual(playOn({ i: 2, n: 4, mode: 'paused' }, { do: 'pause' }), { i: 2, n: 4, mode: 'paused' })
})
test('dwells: only a playing step that has arrived and is written waits to move on', () => {
  assert.equal(dwells({ i: 0, n: 2, mode: 'playing' }, true), true)
  assert.equal(dwells({ i: 0, n: 2, mode: 'playing' }, false), false)
  assert.equal(dwells({ i: 0, n: 2, mode: 'paused' }, true), false)
  assert.equal(dwells({ i: 1, n: 2, mode: 'done' }, true), false)
})

test('anchorOf: an open section whose rows stand at its left: the tip slides along its head row and the bubble hangs over free ground, covering none of the rows', () => {
  const pane: Rect = { x: 16, y: 56, w: 1100, h: 760 }
  const node: Rect = { x: 40, y: 300, w: 1000, h: 400 } // (an open section: its head is its title row)
  const rows: (Rect & { weight: number })[] = [
    { x: 60, y: 340, w: 360, h: 30, weight: 1 },
    { x: 60, y: 380, w: 360, h: 30, weight: 1 },
    { x: 40, y: 100, w: 1000, h: 190, weight: 1 }, // (the section above it: no room over the head)
  ]
  const a = anchorOf({ node, titleLen: 7, board: pane, size, others: rows })
  const b = { x: a.bubble.x, y: a.bubble.y, ...size }
  for (const r of rows) assert.equal(cut(b, r), 0, 'over none of the rows')
  assert.ok(
    a.tip.x >= node.x && a.tip.x <= node.x + node.w && a.tip.y >= node.y && a.tip.y <= node.y + 34,
    'the tip on the head row',
  )
  const gap = Math.hypot(
    Math.max(b.x - a.tip.x, a.tip.x - (b.x + b.w), 0),
    Math.max(b.y - a.tip.y, a.tip.y - (b.y + b.h), 0),
  )
  assert.ok(gap <= 40, `the bubble beside the tip (${gap}px)`)
  assert.ok(a.tip.x > 420, 'slid past the rows')
})

test('reveal, by the window: a box the board already reads whole is not opened; one it does not, or a step that looks in, is', () => {
  const at = 'solution/process',
    plain = wantFor(tree, { at }, false)
  assert.ok(plain.open.includes(at) && plain.focus) // (the case this is about: the step would open its box in a zoomed part)
  const seen: [string[], string | undefined][] = []
  const whole = (yes: boolean) => (open: string[], focus?: string) => (seen.push([open, focus]), () => yes)
  const roomy = wantInView(tree, { at }, false, whole(true))
  assert.deepEqual(roomy, { ...plain, open: plain.open.filter((k) => k !== at) })
  assert.deepEqual(seen[0], [roomy.open, plain.focus]) // (asked of the board without the box opened, in the same part)
  assert.deepEqual(wantInView(tree, { at }, false, whole(false)), plain)
  assert.deepEqual(wantInView(tree, { at, look: 'in' }, false, whole(true)), wantFor(tree, { at, look: 'in' }, false))
})

test('a past run’s tour is named in the address, whatever its run is called', () => {
  assert.deepEqual(replayOf(replayParam('job:acme/app#104:2026-12-20T10:00:00Z', 2)), {
    run: 'job:acme/app#104:2026-12-20T10:00:00Z',
    n: 2,
  })
  assert.deepEqual([replayOf(undefined), replayOf('x'), replayOf('x~')], [undefined, undefined, undefined])
})
