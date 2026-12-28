// The Board tour's player core: pure and tested (tourPlayer.test.ts). A tour is data: `[{ node, text }]`, addresses of nodes
// (shared/boardAddress.ts) in the order to visit, any order. For each step the player (Board.tsx) does, in this order:
//  RESOLVE  the node's key from its address when its turn comes (never a remembered rectangle): stepKey, liveStep.
//  REVEAL   what must change for it to be seen, as a list of actions (revealPlan): switch the lens when the node is only in
//           the other one, step out of a zoom elsewhere, close the sections that are in the way (deepest first), open the
//           ones on the way in (outermost first), zoom to its part. Each action is played at the choreography's pace
//           (travelMs, FLIP_MS), at once under reduced motion.
//  ANCHOR   one function (anchorOf) takes the node's ONE rectangle, in the board's own coordinate space, and returns both the
//           pointer's tip and the bubble's place: they cannot be anywhere but beside each other, whatever moved.
//  RE-ANCHOR  Board.tsx calls anchorOf again on every layout change (the board relaid out, a resize, a section opening, text
//           arriving): the tip and the bubble are always derived from the same rectangle in the same render. The chat box and
//           the lane are obstacles (freeRoom): neither the tip nor the bubble is ever under them, PAD px clear.
//  TRAVEL   one trip per step: tripMs by distance (280 to 700ms, a hop under SNAP_PX set at once), one ease over the whole
//           trip on a gentle arc (glideAt), played by ONE requestAnimationFrame loop that moves the pointer and its bubble
//           as one layer. Reduced motion: no trip, the step is there at once.
//  PLAY     one state machine (playOn): the step, and playing / paused / done. A step read for its time (dwellMs) moves on by
//           itself while playing; a key or click elsewhere pauses; the arrows skip; the end offers the replay.
import type { Tree } from './whiteboard.ts'
import { pathTo } from './whiteboard.ts'
import { beatsOf, seenBeats, travelMs } from './tour.ts'
import { lensOf, resolveKey, type Lens } from './mindmap.ts'
import { addressOf } from '../../../shared/boardAddress.ts'

export type Rect = { x: number; y: number; w: number; h: number }
export type Side = 'br' | 'bl' | 'tr' | 'tl'
const GAP = 12

const cut = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

/** The part of a node's rectangle the bubble must keep clear: a card whole, an open section (it holds half the board) its
 *  title row only. */
export const headOf = (r: Rect): Rect => ({ ...r, h: Math.min(r.h, r.h <= 320 ? r.h : 34) })

/** Where the pointer's tip rests on a node: on its head row, just after its name (so the bubble hanging from the tip leaves the
 *  name clear), inside the board. */
export function tipOf(r: Rect, titleLen: number, board: { w: number; h: number }): { x: number; y: number } {
  const x = r.x + Math.min(r.w - 24, 30 + titleLen * 6.5),
    y = r.y + (r.h > 56 ? 9 : 15) // (the title row, whatever the node's height; an opened node's a little higher, so the cursor, which hangs below its tip, stays off the sentences under it)
  return { x: Math.max(4, Math.min(board.w - 24, x)), y: Math.max(4, Math.min(board.h - 30, y)) }
}

/** The bubble's corner nearest the tip, GAP px off it on each axis, on the side that fits: below the tip first (the head row is
 *  above it), then above; never over the node's head nor off the board; of the sides that fit, the one covering least of what
 *  `soft` holds (weighted rectangles: the next step's node, other boxes). Always beside the tip: it slides along the board's
 *  edge rather than leaving it. Top-left of the bubble relative to the tip. For a card (the head is the whole node) the bubble
 *  starts at the card's edge, so it is always beside the node and the tip is within one card's height of it. */
export function bubbleBeside(
  tip: { x: number; y: number },
  size: { w: number; h: number },
  head: Rect | undefined,
  board: Rect,
  soft: (Rect & { weight?: number })[] = [],
): { x: number; y: number; side: Side; tip?: { x: number; y: number } } {
  // (below the tip, and clear of the node's head: when the tip sits inside a card the bubble starts under the card, beside it)
  const below = Math.max(GAP, head ? head.y + head.h + GAP - tip.y : GAP),
    above = Math.min(-GAP - size.h, head ? head.y - GAP - size.h - tip.y : -GAP - size.h)
  const at: Record<Side, { x: number; y: number }> = {
    br: { x: GAP, y: below },
    bl: { x: -GAP - size.w, y: below },
    tr: { x: GAP, y: above },
    tl: { x: -GAP - size.w, y: above },
  }
  const sides: Side[] = ['br', 'bl', 'tr', 'tl']
  for (const k of sides) at[k].x = Math.max(board.x - tip.x, Math.min(board.x + board.w - tip.x - size.w, at[k].x))
  // (and level with the head, on the ground left or right of it, the tip then at that end of the head (its leading icon, or
  // its trailing room): where a node stands beside free ground, the bubble reads beside its title, over nothing)
  type Cand = { x: number; y: number; side: Side; tip: { x: number; y: number } }
  const cands: Cand[] = sides.map((s) => ({ ...at[s], side: s, tip }))
  if (head)
    for (const [tx, bx, side] of [
      [head.x + 12, head.x - GAP - size.w, 'bl'],
      [head.x + head.w - 12, head.x + head.w + GAP, 'br'],
    ] as const) {
      const t = { x: Math.max(head.x, Math.min(head.x + head.w, tx)), y: tip.y }
      cands.push({ x: bx - t.x, y: head.y - t.y, side, tip: t })
    }
  const score = (c: Cand) => {
    const b = { x: c.tip.x + c.x, y: c.tip.y + c.y, ...size }
    const out = size.w * size.h - cut(b, board)
    const hard = out + (head ? cut(b, head) : 0)
    return hard * 1e7 + soft.reduce((n, a) => n + cut(b, a) * (a.weight ?? 1), 0)
  }
  const best = cands.reduce((b, c) => (score(c) < score(b) ? c : b), cands[0])
  // (no side fits whole, a board smaller than the bubble: its edge holds it)
  const y = Math.max(board.y - best.tip.y, Math.min(board.y + board.h - best.tip.y - size.h, best.y))
  return { x: best.x, y, side: best.side, ...(best.tip !== tip && { tip: best.tip }) }
}

export type Anchor = {
  tip: { x: number; y: number }
  /** the bubble's top-left corner, in the same space as the tip */
  bubble: { x: number; y: number; side: Side }
}

// --- obstacles -------------------------------------------------------------------------------------------------------------

/** The collision padding, px: the bubble and the pointer keep this far from the pane's edges, the lane and the chat box. */
export const PAD = 16
const area = (r: Rect) => Math.max(0, r.w) * Math.max(0, r.h)
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** The room left for the pointer and its bubble once the obstacles (the chat box, the lane: what lies over the board) are
 *  taken out, each `pad` px wider on every side: for each one that reaches into the room, of the four strips beside it (above,
 *  below, left, right) the largest is kept. Deterministic, ties in that order. An obstacle that covers all of it leaves the
 *  room as it was (nowhere better to be). */
export function freeRoom(room: Rect, obstacles: readonly Rect[], pad = PAD): Rect {
  let r = room
  for (const o0 of obstacles) {
    if (!o0.w || !o0.h) continue
    const o = { x: o0.x - pad, y: o0.y - pad, w: o0.w + 2 * pad, h: o0.h + 2 * pad }
    if (!meets(r, o)) continue
    const cands: Rect[] = [
      { x: r.x, y: r.y, w: r.w, h: o.y - r.y },
      { x: r.x, y: o.y + o.h, w: r.w, h: r.y + r.h - (o.y + o.h) },
      { x: r.x, y: r.y, w: o.x - r.x, h: r.h },
      { x: o.x + o.w, y: r.y, w: r.x + r.w - (o.x + o.w), h: r.h },
    ]
    const best = cands.reduce((b, c) => (area(c) > area(b) ? c : b), cands[0])
    if (area(best) > 0) r = best
  }
  return r
}
/** How far the map must move (dx, dy) for a node's head to stand inside the free room: 0, 0 when it already does. The map is
 *  moved first, then the pointer travels: never both at once (research §7.10). A head larger than the room aligns its start. */
export function panFor(head: Rect, room: Rect): { dx: number; dy: number } {
  const axis = (a: number, len: number, lo: number, size: number) =>
    len > size || a < lo ? lo - a : a + len > lo + size ? lo + size - (a + len) : 0
  return { dx: axis(head.x, head.w, room.x, room.w), dy: axis(head.y, head.h, room.y, room.h) }
}

/** The one place both are decided: from the node's rectangle (the board's coordinate space) and what is around it. The board
 *  is the pane inset by PAD; `obstacles` (the chat box, the lane, in the same space) are kept PAD clear by both the tip and the
 *  bubble: neither is ever under them. */
export function anchorOf(i: {
  node: Rect
  titleLen: number
  board: Rect
  size: { w: number; h: number }
  next?: Rect
  others?: (Rect & { weight?: number })[]
  whole?: boolean // the node is a picture: the bubble keeps clear of all of it, not only of its head
  obstacles?: readonly Rect[]
  /** every other box of the map (closed boxes whole, an open section's title row): the bubble never lies on one when the board
   *  has a free band for it; it then goes to the nearest such band (beside the pointer's row when there is one, else above or
   *  below the boxes), the tip staying on the node's title row. */
  blocks?: readonly Rect[]
}): Anchor {
  const room = freeRoom(i.board, i.obstacles ?? [])
  const t1 = tipOf(i.node, i.titleLen, { w: room.x + room.w, h: room.y + room.h })
  // (the tip itself inside the free room: under the chat box it would be hidden)
  const t0 = {
    x: Math.max(room.x, Math.min(room.x + room.w - 4, t1.x)),
    y: Math.max(room.y, Math.min(room.y + room.h - 4, t1.y)),
  }
  const head = i.whole ? i.node : headOf(i.node)
  const soft = [
    ...(i.next ? [{ ...i.next, weight: 100 }] : []),
    ...(i.others ?? []).map((o) => ({ ...o, weight: o.weight ?? 1 })),
  ]
  // (what a placing costs: off the room or over the head, never; then what it covers, by weight; then how far the tip has
  // slid from the end of the title, 2 a px)
  const costOf = (t: { x: number; y: number }, b: { x: number; y: number }) => {
    const r = { x: t.x + b.x, y: t.y + b.y, ...i.size }
    const hard = i.size.w * i.size.h - cut(r, room) + cut(r, head)
    return hard * 1e7 + soft.reduce((n, a) => n + cut(r, a) * a.weight, 0) + Math.abs(t.x - t0.x) * 2
  }
  const at = (t: { x: number; y: number }) => {
    const b = bubbleBeside(t, i.size, head, room, soft),
      tip = b.tip ?? t // (a bubble level with the head moves the tip to that end of it: the two stay together)
    return { tip, b, c: costOf(tip, b) }
  }
  let best = at(t0)
  // the bubble lies on something beside the title's end: the tip slides along the head row (a section's head spans the
  // board) to where the bubble hangs over free ground, if there is such a place; the first cheapest from the left wins
  if (best.c > 0 && !i.whole)
    for (let x = i.node.x + 24; x <= i.node.x + i.node.w - 24; x += 24) {
      if (x < room.x || x > room.x + room.w - 4) continue
      const c = at({ x, y: t0.y })
      if (c.c < best.c - 1) best = c
    }
  const { tip, b } = best
  const bubble = { x: tip.x + b.x, y: tip.y + b.y, side: b.side }
  const blocks = i.blocks ?? []
  const hits = (r: Rect) => blocks.reduce((n, a) => n + cut(r, { x: a.x - 4, y: a.y - 4, w: a.w + 8, h: a.h + 8 }), 0)
  if (!i.whole && blocks.length && hits({ ...bubble, ...i.size }) > 0) {
    // the best place beside the tip lies on another box: the nearest free place on the board, never on a box, never on the
    // step's head, the least soft cover, nearest the tip
    const xs = [
      tip.x + GAP,
      tip.x - GAP - i.size.w,
      i.node.x,
      i.node.x + i.node.w - i.size.w,
      room.x,
      room.x + room.w - i.size.w,
    ]
    let pick: { x: number; y: number; c: number } | undefined
    for (let y = room.y; y + i.size.h <= room.y + room.h; y += 4)
      for (const x0 of xs) {
        const x = Math.max(room.x, Math.min(room.x + room.w - i.size.w, x0))
        const r = { x, y, ...i.size }
        if (hits(r) > 0 || cut(r, head) > 0) continue
        const c =
          soft.reduce((n, a) => n + cut(r, a) * a.weight, 0) * 4 +
          Math.abs(y + i.size.h / 2 - tip.y) * 2 +
          Math.abs(x - tip.x) * 0.5
        if (!pick || c < pick.c) pick = { x, y, c }
      }
    if (pick) return { tip: t0, bubble: { x: pick.x, y: pick.y, side: pick.y + i.size.h / 2 < tip.y ? 'tr' : 'br' } }
  }
  return { tip, bubble }
}

// --- travel ----------------------------------------------------------------------------------------------------------------

/** Moves shorter than this (px) are not animated: the pointer is set there (no jitter on a re-anchor). */
export const SNAP_PX = 4
/** One trip's duration: longer for a longer way, 280 to 700ms (research §7.4); 0 for a hop under SNAP_PX or reduced motion. */
export const tripMs = (d: number, reduced = false) => (reduced || d < SNAP_PX ? 0 : travelMs(d))
/** One ease over the whole trip (in and out), never per hop. */
export const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/** Where the pointer is at fraction `t` (0..1, of time) of a trip: on a gentle arc (its bend 12% of the way, at most 48px,
 *  always to the same hand of the direction of travel), eased once. At 0 and 1 exactly the ends. */
export function glideAt(
  from: { x: number; y: number },
  to: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const k = ease(t)
  if (k <= 0) return { x: from.x, y: from.y }
  if (k >= 1) return { x: to.x, y: to.y }
  const dx = to.x - from.x,
    dy = to.y - from.y,
    d = Math.hypot(dx, dy)
  const bend = d < SNAP_PX ? 0 : Math.min(48, d * 0.12)
  const cx = (from.x + to.x) / 2 + (d ? (-dy / d) * bend : 0),
    cy = (from.y + to.y) / 2 + (d ? (dx / d) * bend : 0)
  const u = 1 - k
  return { x: u * u * from.x + 2 * u * k * cx + k * k * to.x, y: u * u * from.y + 2 * u * k * cy + k * k * to.y }
}

// --- the player's state ----------------------------------------------------------------------------------------------------

export type Mode = 'playing' | 'paused' | 'done'
export type Play = { i: number; n: number; mode: Mode }
export type PlayEvent =
  | { do: 'go'; i: number }
  | { do: 'next' | 'prev' | 'first' | 'last' }
  /** the step has been read for its time (dwellMs): the next one, or the end */
  | { do: 'dwell' }
  | { do: 'pause' | 'resume' | 'toggle' | 'replay' }
  /** any other key or click while it plays: it pauses (never a step lost under your hand) */
  | { do: 'input' }
/** The tour's one state machine: which step, and whether it plays on by itself. Going to a step keeps the mode (a skip while
 *  playing plays on from there); going back from the end pauses there; the last step read ends it ('done', the replay shows). */
export function playOn(s: Play, e: PlayEvent): Play {
  const last = Math.max(0, s.n - 1),
    at = (i: number) => Math.max(0, Math.min(last, i))
  const move = (i: number): Play => {
    const to = at(i)
    return { ...s, i: to, mode: s.mode === 'done' ? (to === s.i ? 'done' : 'paused') : s.mode }
  }
  switch (e.do) {
    case 'go':
      return move(e.i)
    case 'next':
      return s.i >= last ? { ...s, mode: 'done' } : move(s.i + 1)
    case 'prev':
      return move(s.i - 1)
    case 'first':
      return move(0)
    case 'last':
      return move(last)
    case 'dwell':
      return s.mode !== 'playing' ? s : s.i >= last ? { ...s, mode: 'done' } : { ...s, i: s.i + 1 }
    case 'pause':
    case 'input':
      return s.mode === 'playing' ? { ...s, mode: 'paused' } : s
    case 'resume':
      return s.mode === 'paused' ? { ...s, mode: 'playing' } : s.mode === 'done' ? { ...s, i: 0, mode: 'playing' } : s
    case 'toggle':
      return s.mode === 'playing' ? { ...s, mode: 'paused' } : playOn(s, { do: 'resume' })
    case 'replay':
      return { ...s, i: 0, mode: 'playing' }
  }
}
/** Whether the step now waits to move on by itself (its dwell running): only while playing, once it has arrived and is written. */
export const dwells = (s: Play, settled: boolean) => s.mode === 'playing' && settled && s.n > 0

// --- resolve ---------------------------------------------------------------------------------------------------------------

/** The key a step names: its node's address among the board's, else a box the agent drew in this answer named by its id
 *  (drawn by the ops of this step or an earlier one: on the board before the tour starts, its key is that id, or writes the
 *  same address), else the key it was given (an older tour). */
export function stepTarget(
  s: { node?: string; at?: string },
  addrs: readonly { id: string; key: string }[],
  tree: Tree,
): string | undefined {
  if (s.node) {
    const a = addrs.find((x) => x.id === s.node)
    if (a) return a.key
    if (tree.nodes.has(s.node)) return s.node
    for (const k of tree.nodes.keys()) if (addressOf(k) === s.node) return k
  }
  return s.at
}

/** The key a step's node is drawn by now: the key itself, else (it is not drawn) the nearest drawn box above it, else none. A key
 *  only the other lens draws is kept (the reveal switches the lens first). */
export function stepKey(tree: Tree, key: string, lens: Lens): string | undefined {
  if (tree.nodes.has(key)) return key
  const l = lensOf(key)
  if (l && l !== lens) return key
  return resolveKey(key, new Set(tree.nodes.keys()))
}
/** The steps that can still be shown, with the one-line note for each that cannot (its node is gone: skipped, never a stray
 *  pointer). */
export function liveSteps<S extends { at: string }>(
  steps: readonly S[],
  tree: Tree,
  lens: Lens,
): { steps: S[]; skipped: number } {
  const out = steps.flatMap((s) => {
    const at = stepKey(tree, s.at, lens)
    return at ? [{ ...s, at }] : []
  })
  return { steps: out, skipped: steps.length - out.length }
}
/** The index to go to from `from` in `dir` over steps that are gone, or undefined when none is left that way. */
export function nextLive(
  steps: readonly { at: string }[],
  from: number,
  dir: 1 | -1,
  tree: Tree,
  lens: Lens,
): number | undefined {
  for (let i = from + dir; i >= 0 && i < steps.length; i += dir) if (stepKey(tree, steps[i].at, lens)) return i
}

// --- reveal ----------------------------------------------------------------------------------------------------------------

export type Want = { open: string[]; at: string; focus?: string }
/** What the map must show for a step: the sections on the way open, the box itself open when it has parts and the step looks
 *  in, a zoom to its part when it is deeper than the map shows (the box among its neighbours fills the board). */
export function wantFor(tree: Tree, st: { at: string; look?: 'in' | 'out' | 'stay' }, rest: boolean): Want {
  const top = tree.roots[0],
    t = tree.nodes.get(st.at)
  if (!t) return { open: [], at: top }
  const up = pathTo(tree, st.at).filter((k) => k !== top && k !== st.at)
  const look = st.look ?? (t.kind === 'thread' ? 'stay' : up.length ? 'in' : 'out')
  const kids = (tree.kids.get(st.at) ?? []).length > 0
  let z = t.parent
  while (z && z !== top && (tree.kids.get(z) ?? []).length < 2 && tree.nodes.get(z)?.parent !== top)
    z = tree.nodes.get(z)?.parent
  // (a visual is a page of its own: a step on it turns to that page, whatever way it looks)
  const focus = t.kind === 'visual' ? st.at : look === 'in' && z && z !== top && t.kind !== 'thread' ? z : undefined
  return {
    focus,
    open: [
      ...up.filter((k) => tree.nodes.get(k)?.kind !== 'thread'),
      ...(look !== 'out' && kids && t.kind !== 'thread' ? [st.at] : []),
    ],
    at: t.kind === 'thread' && rest && t.parent ? t.parent : st.at,
  }
}

/** The same, as this board shows it. A step that would open its box to look in stops at the box when the board already
 *  says all of it there (a card read whole, every part named: `whole`, asked of the layout at this size): the tour is
 *  written once, the place it goes to is the one the window has. A step that says `look: 'in'` is taken at its word. */
export function wantInView(
  tree: Tree,
  st: { at: string; look?: 'in' | 'out' | 'stay' },
  rest: boolean,
  whole: (open: string[], focus?: string) => (key: string) => boolean,
): Want {
  const want = wantFor(tree, st, rest)
  if (st.look === 'in' || !want.focus || !want.open.includes(st.at)) return want
  const open = want.open.filter((k) => k !== st.at)
  return whole(open, want.focus)(st.at) ? { ...want, open } : want
}

export type Reveal =
  | { do: 'lens'; to: Lens }
  | { do: 'unzoom'; key: string; open: string[] }
  | { do: 'close' | 'open'; key: string; open: string[] }
/** The actions that take the map from what it shows to what the step needs: the lens first when the node is only in the other
 *  one, then the clicks (beatsOf: step out of a zoom, close deepest first, open outermost first), those that change nothing
 *  dropped (seenBeats: no click without an effect). The last zoom is the map's own state (`want.focus`), applied after. */
export function revealPlan(
  from: { lens: Lens; open: readonly string[]; focus?: string },
  want: Want,
  step: { at: string },
  tree: Tree,
  look: (open: readonly string[], focus?: string) => string = (o, f) => `${[...o].sort().join(',')}|${f ?? ''}`,
): Reveal[] {
  const out: Reveal[] = []
  const need = lensOf(step.at)
  let lens = from.lens,
    open = [...from.open]
  if (need && need !== lens && !tree.nodes.has(step.at)) {
    out.push({ do: 'lens', to: need })
    lens = need
    open = open.filter((k) => lensOf(k) !== need && lensOf(k) === undefined)
  }
  open = open.filter((k) => tree.nodes.has(k))
  const beats: { click: string; open: string[]; out?: boolean }[] = beatsOf(
    open,
    want.open,
    (k) => tree.nodes.get(k)?.parent,
  )
  if (from.focus && from.focus !== want.focus) beats.unshift({ click: from.focus, open, out: true })
  const kept = seenBeats(beats, { open, focus: from.focus }, look)
  const was = new Set(open)
  for (const b of kept) {
    const kind = b.out ? 'unzoom' : was.has(b.click) ? 'close' : 'open'
    out.push({ do: kind, key: b.click, open: b.open } as Reveal)
    was.clear()
    b.open.forEach((k) => was.add(k))
  }
  return out
}

/** How long a step is read before the next may come on its own (never used to cut a step short: the keys move at once): from
 *  the length of its text, 2 to 9 seconds. */
export const dwellMs = (text: string) =>
  Math.max(2000, Math.min(9000, 1200 + text.split(/\s+/).filter(Boolean).length * 260))

/** A past run's tour in the address (`replay`): the run, and which of what it showed. Its page (Agents) writes it and
 *  the Board of its work walks it. */
export const replayParam = (run: string, n: number) => `${run}~${n}`
export function replayOf(v: string | undefined): { run: string; n: number } | undefined {
  const m = /^(.+)~(\d+)$/.exec(v ?? '')
  return m ? { run: m[1], n: +m[2] } : undefined
}
