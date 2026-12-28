// The Board's view: where the map is drawn in its field, and how large. One transform, `screen = map × k + (x, y)`,
// in the field's own pixels, set by nothing but the map's size and the field's (useMapFit.ts). Pure: no DOM (view.test.ts).
import type { Rect } from './board.ts'

export type View = { x: number; y: number; k: number }
export type Point = { x: number; y: number }

/** The map as it is laid out: nothing moved, nothing scaled. */
export const HOME: View = { x: 0, y: 0, k: 1 }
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

/** A point of the map in the field's pixels. */
export const toField = (v: View, p: Point): Point => ({ x: p.x * v.k + v.x, y: p.y * v.k + v.y })
/** A rectangle of the field (the chat box, the lane) in the map's coordinates. */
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

/** The view between two, `t` of the way (0 → a, 1 → b): the travel's frames. */
export const between = (a: View, b: View, t: number): View => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  k: a.k + (b.k - a.k) * t,
})
