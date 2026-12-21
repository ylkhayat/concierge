// The plan as a board: the goal, each stream as a box with its tickets, and the plans around it (the ones it waits for
// on the left, the ones that wait for it on the right). Pure: the model from a plan, and where each box goes in the
// room there is. A stream shows 3 to 6 tickets and counts the rest; a short room does not shrink the cards below that,
// the ground scrolls instead (`height`).
import type { PlanNode } from '../../server/planOps.ts'
import type { Tied } from '../../server/planTies.ts'

export type Rect = { x: number; y: number; w: number; h: number }
export type BoardTicket = { id: string; title: string; state: 'done' | 'going' | 'todo'; refine: boolean }
export type BoardStream = { id: string; name: string; tickets: BoardTicket[]; done: number; points: number }
export type BoardModel = {
  goal: { id?: string; title: string }
  streams: BoardStream[]
  /** plans that come first: it depends on them, or they feed it */ before: Tied[]
  /** plans that come after or beside: it feeds them, they need it, run in parallel, or one replaces the other */ after: Tied[]
}

const HEADS = new Set(['epic', 'milestone'])
const stateOf = (n: PlanNode): BoardTicket['state'] =>
  n.state?.type === 'completed' ? 'done' : n.state?.type === 'started' ? 'going' : 'todo'

/** Which side a tied plan sits on: before this one when this one waits for it. */
export const comesBefore = (t: Pick<Tied, 'kind' | 'mine'>) =>
  (t.kind === 'needs' && t.mine) || (t.kind === 'feeds' && !t.mine)

export function boardOf(p: { title: string; nodes: PlanNode[]; tied?: Tied[] }, later?: string): BoardModel {
  const byId = new Map(p.nodes.map((n) => [n.id, n]))
  const headOf = (n: PlanNode) => {
    for (let x = n.parent ? byId.get(n.parent) : undefined; x; x = x.parent ? byId.get(x.parent) : undefined)
      if (HEADS.has(x.kind)) return x.id
    return undefined
  }
  const goal = p.nodes.find((n) => n.kind === 'goal')
  const heads = p.nodes.filter((n) => HEADS.has(n.kind) && n.id !== later && !headOf(n))
  const tickets = p.nodes.filter((n) => n.kind === 'ticket' && n.parent !== later)
  const streamOf = (id: string | undefined, name: string): BoardStream => {
    const own = tickets.filter((t) => headOf(t) === id)
    return {
      id: id ?? '',
      name,
      tickets: own.map((t) => ({ id: t.id, title: t.short || t.title, state: stateOf(t), refine: !!t.refine })),
      done: own.filter((t) => stateOf(t) === 'done').length,
      points: own.reduce((n, t) => n + (t.estimate ?? 0), 0),
    }
  }
  const loose = streamOf(undefined, 'Not in a stream')
  const tied = p.tied ?? []
  return {
    goal: { id: goal?.id, title: goal?.short || goal?.title || p.title },
    streams: [...heads.map((h) => streamOf(h.id, h.short || h.title)), ...(loose.tickets.length ? [loose] : [])],
    before: tied.filter(comesBefore),
    after: tied.filter((t) => !comesBefore(t)),
  }
}

export const PAD = 24,
  GAP = 16,
  SIDE = 176,
  GOAL_H = 56,
  HEAD = 52,
  ROW = 26,
  TIED_H = 30,
  TIED_GAP = 6,
  TIED_MOST = 3,
  /** a stream card is 220 to 360 wide, and shows 3 to 6 tickets before "+n more" */
  CARD_MIN = 220,
  CARD_MAX = 360,
  ROWS_MIN = 3,
  ROWS_MAX = 6
export type Laid = {
  /** how tall the drawing is: more than the room when the ground scrolls */
  height: number
  goal: Rect
  streams: (BoardStream & Rect & { rows: number; more: number })[]
  before: (Tied & Rect)[]
  after: (Tied & Rect)[]
  /** from the goal to each stream of the first row, and between each tied plan and the goal */ wires: {
    id: string
    d: string
  }[]
}

const elbowV = (x1: number, y1: number, x2: number, y2: number) => {
  const my = Math.round((y1 + y2) / 2)
  return `M${x1},${y1} V${my} H${x2} V${y2}`
}
const elbowH = (x1: number, y1: number, x2: number, y2: number) => {
  const mx = Math.round((x1 + x2) / 2)
  return `M${x1},${y1} H${mx} V${y2} H${x2}`
}

/**
 * The goal's row on top: the plans it waits for to its left, the goal, the plans that wait for it to its right (up to
 * three a side, one line each; a room too narrow for them leaves them to the brief's card). Under it the streams in as
 * many columns as stay readable, each row as tall as its tallest box.
 */
export function layoutBoard(m: BoardModel, area: { w: number; h: number }): Laid {
  const sides = area.w >= 560
  const bs = sides ? m.before.slice(0, TIED_MOST) : [],
    as = sides ? m.after.slice(0, TIED_MOST) : []
  const left = bs.length ? SIDE + GAP : 0,
    right = as.length ? SIDE + GAP : 0
  const stackH = (n: number) => n * TIED_H + Math.max(0, n - 1) * TIED_GAP
  const band = Math.max(GOAL_H, stackH(bs.length), stackH(as.length))
  const full = Math.max(200, area.w - 2 * PAD)
  const gw = Math.min(440, full - left - right)
  // the goal is centred in the room the tied plans leave (centred on the whole board, a side with plans on it ran
  // past the edge when the other side had none); the tied plans sit against it
  const goal = {
    x: PAD + left + Math.round((full - left - right - gw) / 2),
    y: PAD + Math.round((band - GOAL_H) / 2),
    w: gw,
    h: GOAL_H,
  }
  const stack = (list: Tied[], x: number) =>
    list.map((t, i) => ({
      ...t,
      x,
      y: PAD + Math.round((band - stackH(list.length)) / 2) + i * (TIED_H + TIED_GAP),
      w: SIDE,
      h: TIED_H,
    }))
  const before = stack(bs, goal.x - GAP - SIDE),
    after = stack(as, goal.x + goal.w + GAP)
  const n = m.streams.length
  const top = PAD + band + 2 * GAP,
    room = Math.max(HEAD, area.h - top - PAD)
  const most = Math.max(1, Math.floor((full + GAP) / (CARD_MIN + GAP)))
  const cols = Math.max(1, Math.min(n, most))
  const rowsN = Math.max(1, Math.ceil(n / cols))
  const w = Math.min(CARD_MAX, Math.floor((full - (cols - 1) * GAP) / cols)),
    cell = Math.floor((room - (rowsN - 1) * GAP) / rowsN)
  const sized = m.streams.map((s) => {
    // what the room allows, kept between 3 and 6: a short room scrolls instead of leaving every card a title and a count
    const limit = Math.min(ROWS_MAX, Math.max(ROWS_MIN, Math.floor((cell - HEAD - 8) / ROW)))
    const rows = Math.min(s.tickets.length, limit)
    const more = s.tickets.length - rows
    return { ...s, rows, more, h: HEAD + 8 + (rows + (more ? 1 : 0)) * ROW }
  })
  // each row as tall as its tallest box, and every box in it that tall, so a row has one bottom edge
  const rowH = Array.from({ length: rowsN }, (_, r) =>
    Math.max(...sized.slice(r * cols, r * cols + cols).map((s) => s.h)),
  )
  const rowY = rowH.map((_, r) => top + rowH.slice(0, r).reduce((a, h) => a + h + GAP, 0))
  // the group of columns is centred; a last row with fewer boxes starts at the group's left edge
  const x0 = PAD + Math.round((full - (cols * w + (cols - 1) * GAP)) / 2)
  const streams = sized.map((s, i) => {
    const r = Math.floor(i / cols)
    return { ...s, x: x0 + (i % cols) * (w + GAP), y: rowY[r], w, h: rowH[r] }
  })
  const bottom = rowY.length ? rowY[rowY.length - 1] + rowH[rowH.length - 1] + PAD : top + PAD
  const gy = goal.y + Math.round(goal.h / 2)
  return {
    height: Math.max(area.h, bottom),
    goal,
    streams,
    before,
    after,
    wires: [
      ...streams
        .filter((s) => s.y === top)
        .map((s) => ({
          id: `s:${s.id}`,
          d: elbowV(goal.x + Math.round(goal.w / 2), goal.y + goal.h, s.x + Math.round(s.w / 2), s.y),
        })),
      ...before.map((t) => ({ id: `b:${t.id}`, d: elbowH(t.x + t.w, t.y + Math.round(t.h / 2), goal.x, gy) })),
      ...after.map((t) => ({ id: `a:${t.id}`, d: elbowH(goal.x + goal.w, gy, t.x, t.y + Math.round(t.h / 2)) })),
    ],
  }
}
