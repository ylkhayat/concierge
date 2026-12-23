// What must hold of a page that has drawn, as functions over the DOM as it stands: the predicates of the screen check
// (dev/preview/invariants.mjs), so the same code answers in the preview, in the kit's gallery and in the owner's own
// browser (src/next/audit/live.ts). Each rule answers with faults: the rule, a line that names the boxes by tag and
// class (never the page's words), the boxes' selectors and one rectangle.
//   over     the page is wider than its window
//   overlap  one pane or card lies on a part of another (REGIONS says which boxes are panes and cards)
//   clip     words are cut at a side with no ellipsis to say so (the kit's own check, src/dev/stressCheck.ts)
// Lengths are the window's pixels (getBoundingClientRect).
// Every export here is additive: a new rule is a new function and a new name in `Rule`, nothing else changes.
import { cutBoxes } from '../../dev/stressCheck.ts'

export type Rule = 'over' | 'overlap' | 'clip'
export type Fault = {
  rule: Rule
  /** One line, with no word of the page in it: tags, classes and pixels. */
  say: string
  /** The boxes it is about, outermost reason first. */
  at: string[]
  /** x, y, width, height of the fault, in the window's pixels. */
  box: [number, number, number, number]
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
/** A field that is moved to see the rest of it, as a scroller is scrolled: what it cuts is not cut (the Board's map). */
export const MOVED = '.xb-stage'

type Box = { left: number; top: number; right: number; bottom: number }
const doc = (root: ParentNode): Document => (root instanceof Document ? root : (root.ownerDocument ?? document))
const win = (root: ParentNode): Window => doc(root).defaultView ?? window

/** A box by its tag and first class: never its words. */
export function nameOf(el: Element): string {
  const cls = String(el.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter(Boolean)[0]
  return el.tagName.toLowerCase() + (cls ? `.${cls}` : '')
}
/** Where a box is: itself and the two named boxes it is in. */
export function pathOf(el: Element): string {
  const out = [nameOf(el)]
  for (let p = el.parentElement; p && out.length < 3; p = p.parentElement)
    if (p.getAttribute('class')) out.unshift(nameOf(p))
  return out.join(' > ')
}
const boxOf = (b: Box): Fault['box'] => [
  Math.round(b.left),
  Math.round(b.top),
  Math.round(b.right - b.left),
  Math.round(b.bottom - b.top),
]
const seen = (el: Element) =>
  typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
const cut = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})
const view = (root: ParentNode): Box => ({
  left: 0,
  top: 0,
  right: win(root).innerWidth,
  bottom: win(root).innerHeight,
})

/** The page is wider than its window. */
export function over(root: ParentNode = document): Fault[] {
  const d = doc(root)
  const by = d.documentElement.scrollWidth - win(root).innerWidth
  return by > 0
    ? [
        {
          rule: 'over',
          say: `the page is ${by}px wider than its window`,
          at: ['html'],
          box: [0, 0, win(root).innerWidth + by, 0],
        },
      ]
    : []
}

/** One pane or card lies on a part of another. The order things are drawn in is read by hit-testing, so for the one
 *  measurement `inert` and `pointer-events: none` are lifted, and put back before it returns (nothing is painted in
 *  between). A point is a region's when the first element under it that is in any region is in that one. Two regions
 *  count when neither is inside the other, the upper one is drawn on the lower one over more than 4px each way, and
 *  the lower one is still seen beside it: a region wholly under another is put away, not overlapped. */
export function overlap(root: ParentNode = document, regions: string = REGIONS): Fault[] {
  const d = doc(root)
  const v = view(root)
  const rs = [...root.querySelectorAll(regions)]
    .filter(seen)
    .map((el) => ({ el, ...cut(el.getBoundingClientRect(), v) }))
    .filter((x) => x.right - x.left > 8 && x.bottom - x.top > 8)
  if (rs.length < 2) return []
  const inert = [...d.querySelectorAll('[inert]')]
  const lift = d.createElement('style')
  lift.textContent = '*, *::before, *::after { pointer-events: auto !important }'
  type R = (typeof rs)[number]
  const pairs: { up: R; low: R; on: Box }[] = []
  try {
    d.head.append(lift)
    for (const e of inert) e.removeAttribute('inert')
    const upper = (x: number, y: number) => d.elementsFromPoint(x, y).find((e) => e.closest(regions))
    const is = (r: R, e: Element | undefined) => !!e && r.el.contains(e)
    const grid = (b: Box, n: number) => {
      const ps: [number, number][] = []
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          ps.push([b.left + ((b.right - b.left) * (i + 0.5)) / n, b.top + ((b.bottom - b.top) * (j + 0.5)) / n])
      return ps
    }
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i],
          b = rs[j]
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue
        const on = cut(a, b)
        if (on.right - on.left <= 4 || on.bottom - on.top <= 4) continue
        const at = grid(on, 5).map(([x, y]) => upper(x, y))
        for (const [up, low] of [
          [a, b],
          [b, a],
        ]) {
          if (!at.some((e) => is(up, e))) continue
          // the lower one is still seen beside the part that is covered: it is overlapped, not put away
          const beside = grid(low, 8).filter(([x, y]) => x < on.left || x > on.right || y < on.top || y > on.bottom)
          if (beside.some(([x, y]) => is(low, upper(x, y)))) pairs.push({ up, low, on })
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
      rule: 'overlap' as const,
      say: `${nameOf(p.up.el)} lies on ${nameOf(p.low.el)} (${Math.round(p.on.right - p.on.left)}×${Math.round(p.on.bottom - p.on.top)})`,
      at: [pathOf(p.up.el), pathOf(p.low.el)],
      box: boxOf(p.on),
    }))
}

/** Words of the page's own area are cut at a side with no ellipsis: one fault per box that cuts them (the kit's own
 *  check, stressCheck.ts, as the boxes and none of the words). Not counted: what a scroller cuts, a box whose edge
 *  fades, and a field that is moved to see the rest (`moved`). */
export function clip(root: ParentNode = document, moved: string = MOVED): Fault[] {
  const main = root.querySelector('.shell-main')
  if (!(main instanceof HTMLElement)) return []
  return cutBoxes(main, moved).map((by) => ({
    rule: 'clip' as const,
    say: `words are cut by ${nameOf(by)} with no ellipsis`,
    at: [pathOf(by)],
    box: boxOf(by.getBoundingClientRect()),
  }))
}
