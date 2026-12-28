// The room a guide's bubble has: the pane its step is in, less what lies over the page's foot (the chat box, its card, the
// Board's lane). It never leaves that pane for the one beside it (the list, the chat): near an edge it takes another side.
// A pane that cannot hold it (a rail, a strip of tabs) lends it the next one out. Pure (room.test.ts); Cursor.tsx reads the DOM.
import { anchorOf, freeRoom, headOf, type Anchor, type Rect } from '../work/tourPlayer.ts'

/** The panes of a page, any of which may hold a step. */
export const PANES =
  '.shell-list, .pattern-area, .pane, .work-read, .work-canvas, .work-lane, .work-panel, .work-aside, .work-check-list, .work-check-side, .shell-main'
/** What lies over a pane and is no place for a bubble. */
export const OVER = '.dock-row .work-box, .dock-row .dock-card > *, .xb-dock[data-lane]'

const EDGE = 12
/** The part of `r` inside `by`, off its edges. */
export function insetIn(r: Rect, by: Rect): Rect {
  const x = Math.max(r.x, by.x) + EDGE,
    y = Math.max(r.y, by.y) + EDGE
  return {
    x,
    y,
    w: Math.min(r.x + r.w, by.x + by.w) - EDGE - x,
    h: Math.min(r.y + r.h, by.y + by.h) - EDGE - y,
  }
}
const within = (a: Rect, b: Rect) =>
  a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1
const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Where the pointer and its bubble go, in the innermost of `rooms` (innermost first) that holds the bubble whole and off
 *  the step's own head; none does: in the last. */
export function anchorIn(rooms: readonly Rect[], i: Omit<Parameters<typeof anchorOf>[0], 'board'>): Anchor {
  let a: Anchor | undefined
  for (const board of rooms) {
    if (a && (board.w <= 0 || board.h <= 0)) continue
    a = anchorOf({ ...i, board })
    const b = { x: a.bubble.x, y: a.bubble.y, ...i.size }
    if (within(b, freeRoom(board, i.obstacles ?? [])) && !meet(b, headOf(i.node))) return a
  }
  return a ?? anchorOf({ ...i, board: { x: 0, y: 0, w: 0, h: 0 } })
}
