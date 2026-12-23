// The Board's view: where the map is drawn in its field, and how large. One transform, `screen = map × k + (x, y)`,
// in the field's own pixels. The gestures (drag, wheel, pinch) are d3-zoom's (useBoardView.ts); what is decided here
// is the arithmetic a map needs and a test can hold (view.test.ts): where it opens, how far it may go, how a scale
// keeps the point under the pointer, and the least move that brings a box into view. Pure: no DOM.
import type { Rect } from './board.ts'

export type View = { x: number; y: number; k: number }
export type Point = { x: number; y: number }

/** The map as it is laid out: nothing moved, nothing scaled. */
export const HOME: View = { x: 0, y: 0, k: 1 }
/** The largest scale, the smallest one a person can ask for (a map that only fits smaller opens smaller: minScale),
 *  one step of the + and - controls, one press of an arrow, and how much of the map always stays in the field. */
export const K_MAX = 2,
  K_MIN = 0.5,
  K_STEP = 1.25,
  PAN_STEP = 80,
  KEEP = 96
/** A pan or a zoom of yours younger than this is not taken away by the agent's next move. */
export const GIVE_WAY_MS = 4000

const near = (a: number, b: number) => Math.abs(a - b) < 0.5
export const sameView = (a: View, b: View) => near(a.x, b.x) && near(a.y, b.y) && Math.abs(a.k - b.k) < 0.001
export const isHome = (v: View) => sameView(v, HOME)

/** The box round everything drawn, in the map's own coordinates (none: nothing is drawn). */
export function boundsOf(rects: Rect[]): Rect | undefined {
  if (!rects.length) return undefined
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const r of rects) {
    x0 = Math.min(x0, r.x)
    y0 = Math.min(y0, r.y)
    x1 = Math.max(x1, r.x + r.w)
    y1 = Math.max(y1, r.y + r.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** A point of the field in the map's coordinates, and back. */
export const toMap = (v: View, p: Point): Point => ({ x: (p.x - v.x) / v.k, y: (p.y - v.y) / v.k })
export const toField = (v: View, p: Point): Point => ({ x: p.x * v.k + v.x, y: p.y * v.k + v.y })
/** A rectangle of the field (the lens switch, the chat box) in the map's coordinates. */
export const rectToMap = (v: View, r: Rect): Rect => ({
  x: (r.x - v.x) / v.k,
  y: (r.y - v.y) / v.k,
  w: r.w / v.k,
  h: r.h / v.k,
})

/**
 * WHERE THE MAP OPENS. `field` is the part of the stage the map may use (under the map's head, above the lane), in
 * the stage's pixels. A map that lies inside it is shown as it is laid out: 100%, nothing moved. A larger one is
 * scaled down until it fits, `pad` off each edge, and centred. It is never enlarged past 100% by itself.
 */
export function fitOf(bounds: Rect | undefined, field: Rect, pad = 0): View {
  if (!bounds || bounds.w <= 0 || bounds.h <= 0 || field.w <= 0 || field.h <= 0) return HOME
  const inside =
    bounds.x >= field.x - 0.5 &&
    bounds.y >= field.y - 0.5 &&
    bounds.x + bounds.w <= field.x + field.w + 0.5 &&
    bounds.y + bounds.h <= field.y + field.h + 0.5
  if (inside) return HOME
  const k = Math.min(1, Math.max(0, field.w - 2 * pad) / bounds.w || 1, Math.max(0, field.h - 2 * pad) / bounds.h || 1)
  return {
    k,
    x: Math.round(field.x + (field.w - bounds.w * k) / 2 - bounds.x * k),
    y: Math.round(field.y + (field.h - bounds.h * k) / 2 - bounds.y * k),
  }
}

/** The smallest scale: K_MIN, or smaller where the whole map only fits smaller. */
export const minScale = (fit: View) => Math.min(K_MIN, fit.k)

/**
 * THE MAP CANNOT BE LOST. Whatever the pan, `keep` pixels of the map (all of it where it is smaller than that) stay
 * inside the field on each axis. The scale is held between `min` and K_MAX.
 */
export function clampView(v: View, bounds: Rect | undefined, field: Rect, min = K_MIN, keep = KEEP): View {
  const k = Math.min(K_MAX, Math.max(min, v.k))
  if (!bounds) return { x: v.x, y: v.y, k }
  const axis = (t: number, b0: number, bw: number, f0: number, fw: number) => {
    const size = bw * k,
      stay = Math.min(keep, size, fw)
    // the map's far edge is at least `stay` inside the field's near edge, and its near edge `stay` short of the far one
    const lo = f0 + stay - (b0 * k + size),
      hi = f0 + fw - stay - b0 * k
    return Math.min(Math.max(t, lo), hi)
  }
  return {
    k,
    x: axis(v.x, bounds.x, bounds.w, field.x, field.w),
    y: axis(v.y, bounds.y, bounds.h, field.y, field.h),
  }
}

/** A new scale about a point of the field: what is under `p` stays under it. */
export function zoomAt(v: View, k: number, p: Point, min = K_MIN): View {
  const to = Math.min(K_MAX, Math.max(min, k)),
    m = toMap(v, p)
  return { k: to, x: p.x - m.x * to, y: p.y - m.y * to }
}

/** Whether a box of the map lies inside the field as the view shows it now. */
export function inView(v: View, r: Rect, field: Rect, margin = 0): boolean {
  const a = toField(v, r),
    w = r.w * v.k,
    h = r.h * v.k
  return (
    a.x >= field.x + margin - 0.5 &&
    a.y >= field.y + margin - 0.5 &&
    a.x + w <= field.x + field.w - margin + 0.5 &&
    a.y + h <= field.y + field.h - margin + 0.5
  )
}

/**
 * THE LEAST MOVE THAT SHOWS A BOX: the same scale, the pan changed only on the axis where the box is out, and only as
 * far as its nearer edge needs (`margin` inside the field). A box larger than the field shows its start: its top left.
 */
export function revealOf(v: View, r: Rect, field: Rect, margin = 16): View {
  const axis = (t: number, r0: number, rw: number, f0: number, fw: number) => {
    const a = r0 * v.k + t,
      size = rw * v.k,
      lo = f0 + margin,
      hi = f0 + fw - margin
    if (size > hi - lo) return t + (lo - a) // (larger than the room: its start)
    if (a < lo) return t + (lo - a)
    if (a + size > hi) return t - (a + size - hi)
    return t
  }
  return {
    k: v.k,
    x: Math.round(axis(v.x, r.x, r.w, field.x, field.w)),
    y: Math.round(axis(v.y, r.y, r.h, field.y, field.h)),
  }
}

/** A view written in a link, `k,x,y` (`?view=1.5,-240,-120`: a capture of the Board zoomed and panned), or none. */
export function viewOfParam(s: string | undefined | null): View | undefined {
  if (!s) return undefined
  const [k, x, y] = s.split(',').map(Number)
  return [k, x, y].every(Number.isFinite) && k > 0 ? { k, x, y } : undefined
}

/** The view between two, `t` of the way (0 → a, 1 → b): the travel's frames. */
export const between = (a: View, b: View, t: number): View => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  k: a.k + (b.k - a.k) * t,
})
