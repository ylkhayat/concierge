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
  SIDE = 220,
  GOAL_H = 56,
  /** a stream's head: its name (one line) and its count */
  HEAD = 52,
  LINE = 18,
  ROW = 26,
  TIED_H = 64,
  TIED_GAP = 6,
  TIED_MOST = 3,
  CHIP_H = 30,
  GOAL_MIN = 320,
  GOAL_MAX = 560,
  /** a stream card is 280 to 360 wide, and shows 3 to 6 tickets before "+n more" */
  CARD_MIN = 280,
  CARD_MAX = 360,
  ROWS_MIN = 3,
  ROWS_MAX = 6
export type Laid = {
  /** how tall the drawing is: more than the room when the ground scrolls */
  height: number
  /** where the last box ends (and the ground's padding) */
  content: number
  goal: Rect
  streams: (BoardStream & Rect & { rows: number; more: number; nameLines: number; lines: number[] })[]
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

/** How many lines a title takes in `px` of text, at `ch` px a character (a little over what it is, so the box is never short), at most `max`. */
export const linesOf = (text: string, px: number, ch = 6.8, max = 3) =>
  Math.min(max, Math.max(1, Math.ceil((text.length * ch) / Math.max(40, px))))

/** The columns of stream cards in a room `full` wide (the one rule: the real board and its skeleton both read it). */
export function columnsOf(full: number, count = Infinity) {
  const most = Math.max(1, Math.floor((full + GAP) / (CARD_MIN + GAP)))
  const cols = Math.max(1, Math.min(count, most))
  const w = Math.min(CARD_MAX, Math.floor((full - (cols - 1) * GAP) / cols))
  const x0 = PAD + Math.round((full - (cols * w + (cols - 1) * GAP)) / 2)
  return { cols, w, x0, full }
}
/** What a room gives the goal's row: whether the tied plans stand beside the goal (else a line of chips under it), the goal's width. */
export const goalWidth = (title: string, room: number) =>
  Math.max(GOAL_MIN, Math.min(GOAL_MAX, Math.round(title.length * 7.6 + 96), room))

/**
 * The goal's row on top: the plans it waits for to its left, the goal, the plans that wait for it to its right (up to
 * three a side, two lines each) when the room holds all three; else the tied plans are a line of chips under the goal.
 * Under it the streams in as many columns as stay readable (280 to 360 wide), each row as tall as its tallest box.
 */
export function layoutBoard(m: BoardModel, area: { w: number; h: number }): Laid {
  const full = Math.max(200, area.w - 2 * PAD)
  const goalW = goalWidth(m.goal.title, full)
  const hasTied = m.before.length + m.after.length > 0
  const sides = hasTied && full >= goalW + 2 * (SIDE + GAP)
  const bs = sides ? m.before.slice(0, TIED_MOST) : [],
    as = sides ? m.after.slice(0, TIED_MOST) : []
  const left = bs.length ? SIDE + GAP : 0,
    right = as.length ? SIDE + GAP : 0
  const stackH = (n: number) => n * TIED_H + Math.max(0, n - 1) * TIED_GAP
  const band = Math.max(GOAL_H, stackH(bs.length), stackH(as.length))
  const gw = Math.min(goalW, full - left - right)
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
  let before = stack(bs, goal.x - GAP - SIDE),
    after = stack(as, goal.x + goal.w + GAP)
  // no room beside the goal: the tied plans are chips in rows under it, each as wide as its words, the rows centred
  let chipsH = 0
  if (hasTied && !sides) {
    const all = [...m.before, ...m.after].slice(0, 2 * TIED_MOST)
    const rows: { t: Tied; w: number }[][] = [[]]
    let used = 0
    for (const t of all) {
      const w = Math.min(full, Math.round((t.says.length + t.title.length) * 6.6 + 36))
      if (used && used + GAP / 2 + w > full) (rows.push([]), (used = 0))
      rows.at(-1)!.push({ t, w })
      used += w + (used ? GAP / 2 : 0)
    }
    const placed: (Tied & Rect)[] = []
    rows.forEach((r, ri) => {
      const total = r.reduce((a, c) => a + c.w, 0) + (r.length - 1) * (GAP / 2)
      let x = PAD + Math.round((full - total) / 2)
      for (const c of r) {
        placed.push({ ...c.t, x, y: PAD + GOAL_H + GAP + ri * (CHIP_H + TIED_GAP), w: c.w, h: CHIP_H })
        x += c.w + GAP / 2
      }
    })
    before = placed.filter((t) => comesBefore(t))
    after = placed.filter((t) => !comesBefore(t))
    chipsH = rows.length * CHIP_H + (rows.length - 1) * TIED_GAP + GAP
  }
  const n = m.streams.length
  const top = PAD + band + chipsH + 2 * GAP,
    room = Math.max(HEAD, area.h - top - PAD)
  const { cols, w, x0 } = columnsOf(full, n)
  const rowsN = Math.max(1, Math.ceil(n / cols))
  const cell = Math.floor((room - (rowsN - 1) * GAP) / rowsN)
  const sized = m.streams.map((s) => {
    // the whole names: a stream's on up to two lines, a ticket's on up to three (the room for them is counted here, not guessed by the browser)
    const nameLines = linesOf(s.name, w - 52, 7.4, 3)
    const head = HEAD + (nameLines - 1) * LINE
    // what the room allows, kept between 3 and 6: a short room scrolls instead of leaving every card a title and a count
    const limit = Math.min(ROWS_MAX, Math.max(ROWS_MIN, Math.floor((cell - head - 8) / ROW)))
    const rows = Math.min(s.tickets.length, limit)
    const more = s.tickets.length - rows
    const lines = s.tickets.slice(0, rows).map((t) => linesOf(t.title, w - 46, 6.3))
    const body = lines.reduce((a, l) => a + l * LINE + 8, 0)
    return { ...s, rows, more, nameLines, lines, h: head + 8 + body + (more || !s.tickets.length ? ROW : 0) }
  })
  // each row as tall as its tallest box, and every box in it that tall, so a row has one bottom edge
  const rowH = Array.from({ length: rowsN }, (_, r) =>
    Math.max(...sized.slice(r * cols, r * cols + cols).map((s) => s.h)),
  )
  const rowY = rowH.map((_, r) => top + rowH.slice(0, r).reduce((a, h) => a + h + GAP, 0))
  // the group of columns is centred; a last row with fewer boxes starts at the group's left edge
  const streams = sized.map((s, i) => {
    const r = Math.floor(i / cols)
    return { ...s, x: x0 + (i % cols) * (w + GAP), y: rowY[r], w, h: rowH[r] }
  })
  const bottom = rowY.length ? rowY[rowY.length - 1] + rowH[rowH.length - 1] + PAD : top + PAD
  const gy = goal.y + Math.round(goal.h / 2)
  // the wires leave the goal's foot, or the foot of the chips under it (a wire behind a chip read as the chip's own)
  const fromY = chipsH ? top - 2 * GAP : goal.y + goal.h
  return {
    height: Math.max(area.h, bottom),
    content: bottom,
    goal,
    streams,
    before,
    after,
    wires: [
      ...streams
        .filter((s) => s.y === top)
        .map((s) => ({
          id: `s:${s.id}`,
          d: elbowV(goal.x + Math.round(goal.w / 2), fromY, s.x + Math.round(s.w / 2), s.y),
        })),
      ...(sides
        ? [
            ...before.map((t) => ({ id: `b:${t.id}`, d: elbowH(t.x + t.w, t.y + Math.round(t.h / 2), goal.x, gy) })),
            ...after.map((t) => ({ id: `a:${t.id}`, d: elbowH(goal.x + goal.w, gy, t.x, t.y + Math.round(t.h / 2)) })),
          ]
        : []),
    ],
  }
}

/** The skeleton of a plan being drawn: the goal and the first stream cards at the places the real board puts them. */
export function skeletonBoard(area: { w: number }, count = 3) {
  const full = Math.max(200, area.w - 2 * PAD)
  const { cols, w, x0 } = columnsOf(full, count)
  const gw = Math.min(GOAL_MIN + 40, full)
  const h = HEAD + 8 + 4 * ROW
  return {
    goal: { x: PAD + Math.round((full - gw) / 2), y: PAD, w: gw, h: GOAL_H },
    cards: Array.from({ length: count }, (_, i) => ({
      x: x0 + (i % cols) * (w + GAP),
      y: PAD + GOAL_H + 2 * GAP + Math.floor(i / cols) * (h + GAP),
      w,
      h,
    })),
  }
}
