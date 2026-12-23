// The way a guide came, as a line on the page: from the box it left to the box it shows. Pure (way.test.ts).
import type { Rect } from '../work/tourPlayer.ts'

/** The way from one box to another, as the Board draws a link: out of the side that faces the other, level, then in. */
export function wayOf(a: Rect, b: Rect): string {
  const ax = a.x + a.w / 2,
    ay = a.y + Math.min(a.h, 40) / 2,
    bx = b.x + b.w / 2,
    by = b.y + Math.min(b.h, 40) / 2
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w)),
    gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  const f = (n: number) => Math.round(n * 10) / 10
  if (gapX >= gapY) {
    const x0 = bx > ax ? a.x + a.w : a.x,
      x1 = bx > ax ? b.x : b.x + b.w,
      m = (x0 + x1) / 2
    return `M${f(x0)} ${f(ay)} C${f(m)} ${f(ay)} ${f(m)} ${f(by)} ${f(x1)} ${f(by)}`
  }
  const y0 = b.y > a.y ? a.y + a.h : a.y,
    y1 = b.y > a.y ? b.y : b.y + b.h,
    m = (y0 + y1) / 2
  return `M${f(ax)} ${f(y0)} C${f(ax)} ${f(m)} ${f(bx)} ${f(m)} ${f(bx)} ${f(y1)}`
}
