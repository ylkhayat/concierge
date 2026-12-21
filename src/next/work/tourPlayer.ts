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
//           arriving): the tip and the bubble are always derived from the same rectangle in the same render.
import type { Tree } from './whiteboard.ts'
import { pathTo } from './whiteboard.ts'
import { beatsOf, seenBeats } from './tour.ts'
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
    y = r.y + (r.h > 34 ? 29 : 15) // (a one-row head, an open section's too: on its title row, the cursor never on the sentences under it)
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
/** The one place both are decided: from the node's rectangle (the board's coordinate space) and what is around it. */
export function anchorOf(i: {
  node: Rect
  titleLen: number
  board: Rect
  size: { w: number; h: number }
  next?: Rect
  others?: (Rect & { weight?: number })[]
  whole?: boolean // the node is a picture: the bubble keeps clear of all of it, not only of its head
}): Anchor {
  const t0 = tipOf(i.node, i.titleLen, { w: i.board.x + i.board.w, h: i.board.y + i.board.h })
  const b = bubbleBeside(t0, i.size, i.whole ? i.node : headOf(i.node), i.board, [
    ...(i.next ? [{ ...i.next, weight: 100 }] : []),
    ...(i.others ?? []).map((o) => ({ ...o, weight: o.weight ?? 1 })),
  ])
  const tip = b.tip ?? t0 // (a bubble level with the head moves the tip to that end of it: the two stay together)
  return { tip, bubble: { x: tip.x + b.x, y: tip.y + b.y, side: b.side } }
}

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
