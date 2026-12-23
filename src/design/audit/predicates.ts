// What must hold of a page that has drawn, asked of the DOM as it stands: the predicates of the screen check
// (dev/preview/invariants.mjs) as functions, so the same code answers in the preview, in the kit's gallery and in the
// owner's own browser (src/next/audit/live.ts). Each returns its faults as the elements at fault: the words of a
// page never leave this module in anything but `say`, which is for a console and is never sent anywhere.
//   over     the page is wider than its window
//   overlap  one pane or card lies on a part of another
//   clip     words are cut at a side with no ellipsis to say so
// Every export here is additive: a new predicate is a new function and a new rule name, nothing else changes.
import { cutBoxes } from '../../dev/stressCheck.ts'

/** One thing wrong: the rule, the elements at fault (the first is the one to repair), how bad in px where a rule has a
 *  measure, and a line for a person (it may hold class names, never the page's words). */
export type Fault = { rule: string; parts: Element[]; px?: number; say: string }

const nameOf = (e: Element) => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').split(' ')[0]}`

/** The page is wider than its window, by how much. */
export function over(): Fault[] {
  const root = document.documentElement
  // (a page scaled by Settings → Interface size lays out in its own pixels: the root's box is the window in those)
  const px = Math.round(root.scrollWidth - root.clientWidth)
  return px > 0 ? [{ rule: 'over', parts: [root], px, say: `the page is ${px}px wider than its window` }] : []
}

/** The panes and cards of a page: what `overlap` compares. */
export const REGIONS = [
  '.shell-list', // the shell's list column
  '.pattern-area', // a page pattern's list, main and side (kit/Pattern.tsx)
  '.pane', // the older Panes of the same idea
  '.work-read', // a work page: the Activity,
  '.work-canvas', // the Board,
  '.work-lane', // the Board's conversation,
  '.work-panel', // a pane open over them,
  '.work-aside', // and the Details beside them
  '.work-check-list', // Check: the findings and the one that is open
  '.work-check-side',
  '.xb-dock[data-lane]', // the Board's lane: the next-moves panel
  '.work-box', // the chat box
].join(', ')

/**
 * One region lies on a part of another. Two regions count when neither is inside the other, the upper one is drawn on
 * the lower one over more than 4px each way, and the lower one is still seen beside it (a region wholly under another
 * is put away, not overlapped). The order things are drawn in is read by hit-testing, so for the one measurement
 * `inert` and `pointer-events: none` are lifted, and put back before it returns: nothing is painted in between.
 */
export function overlap(regions: string = REGIONS): Fault[] {
  const seen = (e: Element) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  // (hit-testing asks in the window's pixels; a scaled page's boxes are in its own)
  const w = document.documentElement.getBoundingClientRect().width
  const k =
    w > 0 && Math.abs(innerWidth / w - 1) > 0.01 && document.documentElement.scrollWidth <= w + 1 ? innerWidth / w : 1
  type R = { el: Element; l: number; t: number; r: number; b: number }
  const rs: R[] = [...document.querySelectorAll(regions)]
    .filter(seen)
    .map((el) => {
      const b = el.getBoundingClientRect()
      return {
        el,
        l: Math.max(0, b.left * k),
        t: Math.max(0, b.top * k),
        r: Math.min(innerWidth, b.right * k),
        b: Math.min(innerHeight, b.bottom * k),
      }
    })
    .filter((x) => x.r - x.l > 8 && x.b - x.t > 8)
  if (rs.length < 2) return []
  const inert = [...document.querySelectorAll('[inert]')]
  const lift = document.createElement('style')
  lift.textContent = '*, *::before, *::after { pointer-events: auto !important }'
  const pairs: { up: R; low: R; w: number; h: number }[] = []
  try {
    document.head.append(lift)
    for (const e of inert) e.removeAttribute('inert')
    // the uppermost element at a point that is in a region
    const upper = (x: number, y: number) => document.elementsFromPoint(x, y).find((e) => e.closest(regions))
    const is = (r: R, e?: Element) => !!e && r.el.contains(e)
    const grid = (l: number, t: number, r: number, b: number, n: number) => {
      const ps: [number, number][] = []
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) ps.push([l + ((r - l) * (i + 0.5)) / n, t + ((b - t) * (j + 0.5)) / n])
      return ps
    }
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i],
          b = rs[j]
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue
        const l = Math.max(a.l, b.l),
          t = Math.max(a.t, b.t),
          r = Math.min(a.r, b.r),
          bt = Math.min(a.b, b.b)
        if (r - l <= 4 || bt - t <= 4) continue
        const at = grid(l, t, r, bt, 5).map(([x, y]) => upper(x, y))
        for (const [up, low] of [
          [a, b],
          [b, a],
        ]) {
          if (!at.some((e) => is(up, e))) continue
          // the lower one is still seen beside the part that is covered: it is overlapped, not put away
          const beside = grid(low.l, low.t, low.r, low.b, 8).filter(([x, y]) => x < l || x > r || y < t || y > bt)
          if (beside.some(([x, y]) => is(low, upper(x, y))))
            pairs.push({ up, low, w: Math.round((r - l) / k), h: Math.round((bt - t) / k) })
        }
      }
  } finally {
    lift.remove()
    for (const e of inert) e.setAttribute('inert', '')
  }
  // one line per defect: the innermost region that lies on another, and the outermost it lies on
  const inner = pairs.filter((p) => !pairs.some((q) => q.up.el !== p.up.el && p.up.el.contains(q.up.el)))
  return inner
    .filter((p) => !inner.some((q) => q.up.el === p.up.el && q.low.el !== p.low.el && q.low.el.contains(p.low.el)))
    .map((p) => ({
      rule: 'overlap',
      parts: [p.up.el, p.low.el],
      px: Math.min(p.w, p.h),
      say: `${nameOf(p.up.el)} lies on ${nameOf(p.low.el)} (${p.w}×${p.h})`,
    }))
}

/** Words of the page's own area are cut at a side with no ellipsis: one fault per box that cuts them. Not counted:
 *  what a scroller cuts, a box whose edge fades, and a field that is moved to see the rest (`moved`: the Board's map). */
export function clip(root: Element | null = document.querySelector('.shell-main'), moved = '.xb-stage'): Fault[] {
  if (!(root instanceof HTMLElement)) return []
  return cutBoxes(root, moved).map((by) => ({ rule: 'clip', parts: [by], say: `words are cut by ${nameOf(by)}` }))
}

/** An element's box as a report carries it: x, y, width, height in the page's own pixels. */
export const boxOf = (el: Element): readonly [number, number, number, number] => {
  const b = el.getBoundingClientRect()
  return [b.x, b.y, b.width, b.height]
}

/** The predicates by name, in the order they are asked (the cheapest first). */
export const PREDICATES: Record<string, () => Fault[]> = { over, overlap, clip }
