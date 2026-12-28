// What must hold of any screen of the app, as pure functions over the DOM: no test runner's types, nothing but the
// page itself, so the same code runs in the screen check (dev/preview/invariants.mjs, sizes.mjs), in the kit's stress
// gallery (src/dev/stressCheck.ts) and in the owner's own browser (src/next/audit/live.ts). Each rule answers with faults: the rule, a line
// that names the boxes by tag and class (never the page's words), the boxes' selectors and one rectangle.
//   over     the page is wider than its window
//   overlap  one pane or card lies on a part of another (REGIONS says which boxes are panes and cards)
//   clip     words are cut at a side with no ellipsis to say so (the kit's own check, src/dev/stressCheck.ts)
//   gap      two panes stand side by side and a band of nothing lies between what is in them, wider than GAP_TOKEN,
//            because what is in one of them stops at a fixed width and is pushed to its far side. What is centred in
//            its pane is not a gap (the room is shared on both sides), and neither is the room past the last pane.
//            Not measured: a pane nobody can see (it is inert, or an opaque one lies over all of it)
//   cover    a control that can be pressed, or a block of words, is not the top thing at its own centre: something
//            else takes the press, or lies on the words.
//            Not counted: what is inert, what the top layer covers (a menu, a dialog), a pane that is covered whole
//            (put away), and what scrolls under a bar that does not span its scroller (it can be scrolled clear)
//   measure  running text wider than the widest reading column of the kit (the larger of --measure and --dock-w), or
//            a block of three lines or more under MEASURE_MIN_CH characters wide while the room beside it is empty
//   dock     the last content of a region cannot be brought into sight: a scroll region under the chat box that does
//            not end clear of it, or a pane that cuts what is under its foot and does not scroll (MOVED is exempt:
//            a field that is panned, as the Board's map is)
//   pad      a worded button of the kit has less than BTN_PAD_MIN between its words and its own edge
//   centre   a control that is one glyph and no words, whose glyph is not in its middle
//   field    a field to write in is narrower than FIELD_MIN: what stands beside it took its room
//   markdown words are shown as the Markdown they were written in (`## `, `**bold**`), not as what it says
//   signal   one signal (`data-signal`, shared/signals.ts) shows two numbers in one scope on one screen
//   push     opening a control (a select, a menu, a popover) moved what is around it: a list opens over the page. The
//            one rule that acts: it presses each control that says it opens something, looks, and closes it again
// Lengths are the window's pixels (getBoundingClientRect); a token's length is multiplied by the page's zoom.
// Every export here is additive: a new rule is a new function and a new name in `Rule`, nothing else changes.

import { SUMS, type SignalName } from '../../../shared/signals.ts'
import { GROUPS } from '../../../shared/workState.ts'
import { cutBoxes } from '../../dev/stressCheck.ts'

export type Rule =
  | 'over'
  | 'overlap'
  | 'clip'
  | 'gap'
  | 'cover'
  | 'measure'
  | 'dock'
  | 'pad'
  | 'centre'
  | 'field'
  | 'markdown'
  | 'signal'
  | 'push'

/** The rules a screen is asked, by the name of their function here (dev/preview/invariants.mjs, sizes.mjs; `over` and
 *  `clip` they ask in their own way). `push` is last: it presses things. */
export const SCREEN_RULES = [
  'overlap',
  'gap',
  'cover',
  'measure',
  'dock',
  'pad',
  'centre',
  'field',
  'markdown',
  'signal',
  'push',
] as const satisfies readonly Rule[]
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
  '.fd-list', // the findings under the Board's map and the one that is open
  '.fd > .fd-words',
  '.xb-dock[data-lane]', // the Board's lane: the next-moves panel
  '.work-box', // the chat box
].join(', ')

/** The band that is a gap: wider than four of a page's gutters. */
export const GAP_TOKEN = '--page-pad'
export const GAP_TIMES = 4
/** A pane, for `gap`: a box at least this wide and tall (px at zoom 1). */
const PANE_MIN = 200
/** What is centred: the room on its other side is at least this share of the room on the one looked at. */
const CENTRED = 0.6
/** The widths the kit names: a box that stands at one of them has stopped growing. */
const FIXED_WIDTHS = [
  '--col',
  '--dock-w',
  '--list-w',
  '--list-w-mid',
  '--list-w-ultra',
  '--side-pane-w',
  '--context-w',
  '--nav-w',
]
/** Running text of three lines or more is not narrower than this many characters while room is spare. */
export const MEASURE_MIN_CH = 24
const CONTROLS =
  'a[href], button, input, select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=link], [role=switch], [role=checkbox], [tabindex]:not([tabindex="-1"])'
/** What is read: a block of words is covered as a control is. */
const WORDS = 'p, li, h1, h2, h3, h4, dd, blockquote'
const TOP_LAYER = ':popover-open, dialog[open]'
/** A field that is moved to see the rest of it (panned, as a scroller is scrolled): what it cuts is not lost. */
export const MOVED = '.xb-stage, .react-flow'

type Box = { left: number; top: number; right: number; bottom: number }
const doc = (root: ParentNode): Document => (root instanceof Document ? root : (root.ownerDocument ?? document))
const win = (root: ParentNode): Window => doc(root).defaultView ?? window

/** A box by its tag and first class, and what a layout part says of itself: never its words. */
export function nameOf(el: Element): string {
  const cls = String(el.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter(Boolean)[0]
  const area = el.getAttribute('data-area') ?? el.getAttribute('data-pattern')
  return el.tagName.toLowerCase() + (cls ? `.${cls}` : '') + (area ? `[${area}]` : '')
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
const zoomOf = (root: ParentNode) => {
  const z = parseFloat(String(win(root).getComputedStyle(doc(root).documentElement).zoom))
  return z > 0 ? z : 1
}
/** A length a token names, in px at zoom 1: asked of the browser on a box of that width (0: the token is not there). */
export function tokenPx(root: ParentNode, token: string, on?: Element): number {
  const d = doc(root)
  const host = on ?? d.body
  if (!host) return 0
  const probe = d.createElement('div')
  probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;height:0;width:var(${token}, 0px)`
  host.append(probe)
  const w = parseFloat(win(root).getComputedStyle(probe).width)
  probe.remove()
  return w > 0 ? w : 0
}
const cut = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})
const some = (b: Box) => b.right - b.left > 0.5 && b.bottom - b.top > 0.5
const view = (root: ParentNode): Box => ({
  left: 0,
  top: 0,
  right: win(root).innerWidth,
  bottom: win(root).innerHeight,
})

/** What is drawn in a box: its words and pictures (a field, a button's own box), each cut to what clips it. */
function inkOf(el: Element, within: Box, skipped?: string): Box[] {
  const d = doc(el)
  const w = win(el)
  const out: Box[] = []
  const clips = new Map<Element, Box | null>()
  /** what clips a box between it and `el`: the nearest ancestor that hides its overflow */
  const clipOf = (from: Element | null): Box | null => {
    if (!from || from === el || !el.contains(from)) return null
    const had = clips.get(from)
    if (had !== undefined) return had
    const s = w.getComputedStyle(from)
    const up = clipOf(from.parentElement)
    let mine: Box | null = up
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
      const r = from.getBoundingClientRect()
      const c = {
        left: s.overflowX !== 'visible' ? r.left : -Infinity,
        right: s.overflowX !== 'visible' ? r.right : Infinity,
        top: s.overflowY !== 'visible' ? r.top : -Infinity,
        bottom: s.overflowY !== 'visible' ? r.bottom : Infinity,
      }
      mine = up ? cut(c, up) : c
    }
    clips.set(from, mine)
    return mine
  }
  const push = (r: Box, parent: Element | null) => {
    const c = clipOf(parent)
    const b = cut(c ? cut(r, c) : r, within)
    if (some(b)) out.push(b)
  }
  const range = d.createRange()
  const walk = d.createTreeWalker(el, 5 /* SHOW_ELEMENT | SHOW_TEXT */)
  let skip: Element | null = null
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (skip && skip.contains(n)) continue
    skip = null
    if (n.nodeType === 3) {
      if (!n.nodeValue?.trim()) continue
      range.selectNodeContents(n)
      const r = range.getBoundingClientRect()
      if (r.width > 0.5 && r.height > 0.5) push(r, n.parentElement)
      continue
    }
    const e = n as Element
    if (!seen(e) || e.hasAttribute('inert') || (skipped && e.matches(skipped))) {
      skip = e
      continue
    }
    if (/^(svg|img|input|textarea|select|canvas|video|button)$/i.test(e.tagName)) {
      const r = e.getBoundingClientRect()
      if (r.width > 0.5 && r.height > 0.5) push(r, e.parentElement)
      if (/^svg$/i.test(e.tagName)) skip = e
    }
  }
  return out
}
const union = (bs: Box[]): Box | undefined =>
  bs.length
    ? bs.reduce((a, b) => ({
        left: Math.min(a.left, b.left),
        top: Math.min(a.top, b.top),
        right: Math.max(a.right, b.right),
        bottom: Math.max(a.bottom, b.bottom),
      }))
    : undefined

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
 *  measurement `inert` and `pointer-events: none` are lifted, and put back before it returns. A point is a region's
 *  when the first element under it that is in any region is in that one. Two regions count when neither is inside the
 *  other, the upper one is drawn on the lower one over more than 4px each way, and the lower one is still seen beside
 *  it: a region wholly under another is put away, not overlapped. */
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
  d.head.append(lift)
  for (const e of inert) e.removeAttribute('inert')
  type R = (typeof rs)[number]
  const pairs: { up: R; low: R; on: Box }[] = []
  try {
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

/** Nothing is seen through it: a ground with no part of it clear, on a box drawn at its full strength. */
function opaque(el: Element): boolean {
  const s = win(el).getComputedStyle(el)
  const alpha = /^rgba\(.*,\s*([\d.]+)\)$/.exec(s.backgroundColor) ?? /\/\s*([\d.]+)\s*\)$/.exec(s.backgroundColor)
  return s.opacity === '1' && s.backgroundColor !== 'transparent' && (!alpha || +alpha[1] === 1)
}
/** Nobody can see a pane: it is inert, or one opaque box that is not around it is drawn over all of it (`b`: the part of
 *  it that is in the window). */
function unseen(el: Element, b: Box): boolean {
  if (el.hasAttribute('inert')) return true
  if (!some(b)) return false
  let over: Element[] | undefined // what is drawn over it at every point looked at
  for (const kx of [0.02, 0.5, 0.98])
    for (const ky of [0.02, 0.5, 0.98]) {
      const at = doc(el).elementsFromPoint(b.left + (b.right - b.left) * kx, b.top + (b.bottom - b.top) * ky)
      const mine = at.findIndex((e) => el.contains(e))
      if (mine < 0) return false // (it takes no pointer: what lies over it cannot be told)
      const above = at.slice(0, mine)
      over = over ? over.filter((e) => above.includes(e)) : above
      if (!over.length) return false
    }
  return !!over?.some((e) => {
    const r = e.getBoundingClientRect()
    const whole = r.left <= b.left + 1 && r.right >= b.right - 1 && r.top <= b.top + 1 && r.bottom >= b.bottom - 1
    return whole && opaque(e)
  })
}

/** The panes of a box that stand side by side: its children that are each at least a pane's size, left to right. */
function panesOf(el: Element, least: number, v: Box): { el: Element; b: Box }[] {
  const out: { el: Element; b: Box }[] = []
  for (const c of el.children) {
    if (!seen(c)) continue
    const b = cut(c.getBoundingClientRect(), v)
    if (b.right - b.left >= least && b.bottom - b.top >= least && !unseen(c, b)) out.push({ el: c, b })
  }
  return out.sort((a, b) => a.b.left - b.b.left)
}

/** Two panes side by side with a band of nothing between what is in them, while what is in one stops at a fixed
 *  width. Any box that lays two or more pane-sized children in a row is read, whoever wrote it (a Pattern, a Split, a
 *  Grid, or a page's own flex row: the fault this rule was written for was one of those). */
export function gap(root: ParentNode = document): Fault[] {
  const d = doc(root)
  const w = win(root)
  const z = zoomOf(root)
  const v = view(root)
  const least = PANE_MIN * z
  const band = tokenPx(root, GAP_TOKEN) * GAP_TIMES * z || 96 * z
  const slack = (tokenPx(root, '--s-3') || 12) * z // (a row's fill reaches past its pane's edge by less than this)
  const fixed = FIXED_WIDTHS.map((t) => tokenPx(root, t)).filter(Boolean)
  const out: Fault[] = []
  /** it has stopped growing: at its max-width, or at one of the kit's named widths */
  const capped = (el: Element) => {
    const width = el.getBoundingClientRect().width / z
    const max = parseFloat(w.getComputedStyle(el).maxWidth)
    return (max > 0 && width >= max - 1) || fixed.some((f) => Math.abs(width - f) <= 1)
  }
  /** the box inside `pane` that holds all that is drawn in it and has stopped growing short of the pane's far edge */
  const culprit = (pane: Element, ink: Box, far: 'right' | 'left', edge: number): Element | undefined => {
    let at: Element = pane
    for (let depth = 0; depth < 12; depth++) {
      const next = [...at.children].find((c) => {
        if (!seen(c)) return false
        const r = c.getBoundingClientRect()
        return r.left <= ink.left + slack && r.right >= ink.right - slack && r.bottom - r.top > 0.5
      })
      if (!next) return undefined
      const r = next.getBoundingClientRect()
      const room = far === 'right' ? edge - r.right : r.left - edge
      if (room > band && capped(next)) return next
      at = next
    }
    return undefined
  }
  const visit = (el: Element) => {
    const panes = panesOf(el, least, v)
    for (let i = 0; i + 1 < panes.length; i++) {
      const a = panes[i],
        b = panes[i + 1]
      const high = Math.min(a.b.bottom, b.b.bottom) - Math.max(a.b.top, b.b.top)
      if (high < least / 2 || b.b.left < a.b.right - 2) continue // not side by side
      // (the two panes themselves stand apart, and one has stopped growing)
      const apart = b.b.left - a.b.right
      if (apart > band && (capped(a.el) || capped(b.el))) {
        out.push({
          rule: 'gap',
          say: `${nameOf(a.el)} and ${nameOf(b.el)} stand ${Math.round(apart)}px apart in ${nameOf(el)}`,
          at: [pathOf(a.el), pathOf(b.el)],
          box: boxOf({
            left: a.b.right,
            right: b.b.left,
            top: Math.max(a.b.top, b.b.top),
            bottom: Math.min(a.b.bottom, b.b.bottom),
          }),
        })
        continue
      }
      // (what is in the left pane stops short of the right pane, or what is in the right one starts late)
      for (const [pane, other, far] of [
        [a, b, 'right'],
        [b, a, 'left'],
      ] as const) {
        const ink = union(inkOf(pane.el, pane.b))
        if (!ink) continue
        const empty = far === 'right' ? pane.b.right - ink.right : ink.left - pane.b.left
        const behind = far === 'right' ? ink.left - pane.b.left : pane.b.right - ink.right
        if (empty <= band || behind >= empty * CENTRED) continue // (centred: the room is on both sides)
        const who = culprit(pane.el, ink, far, far === 'right' ? pane.b.right : pane.b.left)
        if (!who) continue
        // (its lines may be short at this moment, or start at its edge: whether it is centred is its own box's to say)
        const r = who.getBoundingClientRect()
        const before = r.left - pane.b.left,
          after = pane.b.right - r.right
        if (far === 'right' ? before >= after * CENTRED : after >= before * CENTRED) continue
        out.push({
          rule: 'gap',
          say: `${Math.round(empty)}px of nothing between ${nameOf(who)} in ${nameOf(pane.el)} and ${nameOf(other.el)}: ${nameOf(who)} stops at ${Math.round(who.getBoundingClientRect().width / z)}px`,
          at: [pathOf(who), pathOf(pane.el), pathOf(other.el)],
          box: boxOf(
            far === 'right'
              ? { left: ink.right, right: pane.b.right, top: pane.b.top, bottom: pane.b.bottom }
              : { left: pane.b.left, right: ink.left, top: pane.b.top, bottom: pane.b.bottom },
          ),
        })
      }
    }
    for (const c of el.children) {
      if (!seen(c)) continue
      const r = c.getBoundingClientRect()
      if (r.width >= 2 * least && r.height >= least && !unseen(c, cut(r, v))) visit(c)
    }
  }
  if (d.body && (root === d || root === d.body)) visit(d.body)
  else if (root instanceof Element) visit(root)
  return out
}

/** The nearest box an element scrolls in, up or down, that has something to scroll. */
function scrollerOf(el: Element, w: Window): Element | undefined {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1) continue
    if (/auto|scroll/.test(w.getComputedStyle(p).overflowY)) return p
  }
  return undefined
}
/** Whether a point of a box is inside everything that clips it, and inside the window. */
function shown(el: Element, x: number, y: number, w: Window, v: Box): boolean {
  if (x < v.left || x >= v.right || y < v.top || y >= v.bottom) return false
  for (let p = el.parentElement; p; p = p.parentElement) {
    const s = w.getComputedStyle(p)
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
    const r = p.getBoundingClientRect()
    if (s.overflowX !== 'visible' && (x < r.left || x > r.right)) return false
    if (s.overflowY !== 'visible' && (y < r.top || y > r.bottom)) return false
  }
  return true
}

/** Words beside words in one flow (a list item's marker, a neighbour in a row) are not a cover: both are in the box
 *  that holds them, with nothing of another branch between. */
const sameColumn = (a: Element, b: Element) => a.parentElement === b.parentElement || a.parentElement?.contains(b)

/** What of a covering branch is really there: a layer as large as the window that takes no press (the guide's, `.cur`)
 *  covers only where the thing in it does. */
function drawnBy(branch: Element, top: Element, w: Window): Element {
  let e = branch
  while (e !== top && w.getComputedStyle(e).pointerEvents === 'none') {
    const next = [...e.children].find((c) => c.contains(top))
    if (!next) break
    e = next
  }
  return e
}

/** A control that can be pressed, or a block of words, is not the top thing at its own centre. */
function coverIn(root: ParentNode, inert: Set<Element>): Fault[] {
  const d = doc(root)
  const w = win(root)
  const v = view(root)
  const out: Fault[] = []
  const said = new Set<string>()
  for (const el of root.querySelectorAll(`${CONTROLS}, ${WORDS}`)) {
    if (!seen(el) || [...inert].some((i) => i.contains(el)) || (el as HTMLButtonElement).disabled) continue
    // (words: a block that holds words of its own, not one that only holds other blocks)
    if (!el.matches(CONTROLS) && ![...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue?.trim())) continue
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect()
    if (r.width < 4 || r.height < 4) continue
    const s = w.getComputedStyle(el)
    if (s.pointerEvents === 'none') continue
    // a control at its centre; a block of words near each end of its first line too (a column lying on the end of
    // a paragraph covers no centre)
    const y = r.top + r.height / 2
    let x = 0,
      top: Element | null = null
    for (const k of el.matches(CONTROLS) ? [0.5] : [0.5, 0.1, 0.9]) {
      x = r.left + r.width * k
      if (!shown(el, x, y, w, v)) continue // (scrolled out of what clips it)
      const t = d.elementFromPoint(x, y)
      if (!t || el.contains(t) || t.contains(el) || (!el.matches(CONTROLS) && t.closest(WORDS) && sameColumn(el, t)))
        continue
      top = t
      break
    }
    if (!top) continue
    const label = top.closest('label')
    if (label && (label.contains(el) || (label as HTMLLabelElement).control === el)) continue
    if (top.closest(TOP_LAYER) && !el.closest(TOP_LAYER)) continue // (the top layer is over the page on purpose)
    // the two branches under the box that holds both: the control's side, and what covers it
    let mine: Element = el,
      theirs: Element = top
    while (mine.parentElement && !mine.parentElement.contains(top)) mine = mine.parentElement
    while (theirs.parentElement && !theirs.parentElement.contains(el)) theirs = theirs.parentElement
    // (it scrolls under a bar that does not span its scroller: it can be scrolled clear; `dock` asks that of the end)
    const sc = scrollerOf(el, w)
    if (sc) {
      const a = sc.getBoundingClientRect(),
        b = drawnBy(theirs, top, w).getBoundingClientRect()
      const spans = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= (a.bottom - a.top) * 0.9
      if (!spans) continue
    }
    // (its whole side is covered: put away, as a page under a sheet is)
    const m = cut(mine.getBoundingClientRect(), v)
    let any = false
    for (let i = 0; i < 4 && !any; i++)
      for (let j = 0; j < 4 && !any; j++) {
        const px = m.left + ((m.right - m.left) * (i + 0.5)) / 4,
          py = m.top + ((m.bottom - m.top) * (j + 0.5)) / 4
        const e = d.elementFromPoint(px, py)
        if (e && mine.contains(e)) any = true
      }
    if (!any) continue
    const key = `${nameOf(theirs)}>${nameOf(top)}|${nameOf(mine)}`
    if (said.has(key)) continue // (one line per thing that covers, per side it covers)
    said.add(key)
    out.push({
      rule: 'cover',
      say: `${nameOf(el)} in ${nameOf(mine)} is under ${nameOf(top)} of ${nameOf(theirs)} at its centre`,
      at: [pathOf(el), pathOf(top)],
      box: boxOf(r),
    })
  }
  return out
}

export function cover(root: ParentNode = document): Fault[] {
  // (what is inert is not asked about, but it is still drawn: a layer that takes no press can lie on the words all
  // the same, and the browser's hit test would look through it. So `inert` is lifted for the one measurement, and put
  // back before this returns; what only decorates, with `pointer-events: none`, stays looked through)
  const inert = [...doc(root).querySelectorAll('[inert]')]
  for (const e of inert) e.removeAttribute('inert')
  try {
    return coverIn(root, new Set(inert))
  } finally {
    for (const e of inert) e.setAttribute('inert', '')
  }
}

/** Running text too wide to read, or squeezed while the room beside it is empty. */
export function measure(root: ParentNode = document): Fault[] {
  const d = doc(root)
  const w = win(root)
  const z = zoomOf(root)
  const v = view(root)
  const out: Fault[] = []
  const canvas = d.createElement('canvas').getContext('2d')
  const range = d.createRange()
  const widest = (el: Element) => Math.max(tokenPx(root, '--measure', el), tokenPx(root, '--dock-w', el)) * z
  const said = new Set<Element>()
  for (const el of root.querySelectorAll('p, li, dd, blockquote')) {
    if (!seen(el) || el.closest('[inert]') || el.querySelector('p, li, dd, blockquote, pre, table')) continue
    const r = el.getBoundingClientRect()
    if (!some(cut(r, v))) continue
    const s = w.getComputedStyle(el)
    if (!/^(block|list-item|flow-root)$/.test(s.display)) continue // (a row of parts is not running text)
    if (s.whiteSpace.startsWith('pre') || s.whiteSpace === 'nowrap' || s.overflowX !== 'visible') continue
    // its running text: the words of the block itself and of what is in its lines (a link, a code word)
    const lines = new Map<number, [number, number]>() // a line by its top: where it starts and ends
    let chars = 0
    const texts = d.createTreeWalker(el, 4 /* SHOW_TEXT */)
    for (let n = texts.nextNode(); n; n = texts.nextNode()) {
      const p = n.parentElement
      if (!p || !n.nodeValue?.trim()) continue
      if (p !== el && !w.getComputedStyle(p).display.startsWith('inline')) continue
      chars += n.nodeValue.trim().length
      range.selectNodeContents(n)
      for (const q of range.getClientRects()) {
        const left = Math.max(q.left, r.left),
          right = Math.min(q.right, r.right)
        if (right - left < 0.5) continue
        const k = Math.round(q.top / 4)
        const at = lines.get(k)
        lines.set(k, at ? [Math.min(at[0], left), Math.max(at[1], right)] : [left, right])
      }
    }
    if (chars < 120) continue
    if (lines.size < 2) continue
    const long = Math.max(...[...lines.values()].map(([a, b]) => b - a))
    const most = widest(el)
    if (most && long > most + 1) {
      // (one line per column that is too wide, not one per paragraph in it)
      const col = el.parentElement ?? el
      if (!said.has(col)) {
        said.add(col)
        out.push({
          rule: 'measure',
          say: `a line of ${nameOf(el)} in ${nameOf(col)} is ${Math.round(long / z)}px long: the widest reading column is ${Math.round(most / z)}px`,
          at: [pathOf(el)],
          box: boxOf(r),
        })
      }
      continue
    }
    if (lines.size < 3 || !canvas) continue
    canvas.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    const ch = canvas.measureText('0').width * z
    if (!ch || r.width >= MEASURE_MIN_CH * ch) continue
    // (room is spare: beside it, as far again as it should have been wide, there is nothing but the boxes it is in)
    const y = r.top + Math.min(r.height, v.bottom - r.top) / 2
    const free = (x: number) => {
      if (x < v.left || x >= v.right) return false
      const e = d.elementFromPoint(x, y)
      return !!e && e !== el && e.contains(el)
    }
    const need = MEASURE_MIN_CH * ch
    const right = [0.25, 0.6, 1].every((k) => free(r.right + need * k))
    const left = [0.25, 0.6, 1].every((k) => free(r.left - need * k))
    if (!right && !left) continue
    const col = el.parentElement ?? el
    if (said.has(col)) continue
    said.add(col)
    out.push({
      rule: 'measure',
      say: `${nameOf(el)} in ${nameOf(col)} is ${Math.round(r.width / z)}px wide over ${lines.size} lines (under ${MEASURE_MIN_CH} characters) with empty room beside it`,
      at: [pathOf(el)],
      box: boxOf(r),
    })
  }
  return out
}

/** A pane that cuts what is under its foot and does not scroll: its last content cannot be reached. */
function unreachable(root: ParentNode, moved: string): Fault[] {
  const w = win(root)
  const z = zoomOf(root)
  const out: Fault[] = []
  const all: Box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  for (const el of root.querySelectorAll('*')) {
    if (el.clientHeight < PANE_MIN * z || el.clientWidth < PANE_MIN * z || el.scrollHeight <= el.clientHeight + 8)
      continue
    if (!seen(el) || el.closest('[inert]') || el.matches(moved) || el.closest(moved)) continue
    const s = w.getComputedStyle(el)
    if (!/hidden|clip/.test(s.overflowY) || s.maskImage !== 'none') continue
    const r = el.getBoundingClientRect()
    const ink = union(inkOf(el, all, moved))
    const by = ink ? ink.bottom - r.bottom : 0
    if (by <= 8) continue
    // (its foot is on screen: a page under another, or a pane put away, cuts nothing anyone sees)
    const d = doc(root)
    const y = Math.min(r.bottom, w.innerHeight) - 4
    if (![0.25, 0.5, 0.75].some((k) => el.contains(d.elementFromPoint(r.left + r.width * k, y)))) continue
    out.push({
      rule: 'dock',
      say: `${Math.round(by)}px of what is in ${nameOf(el)} is cut under its foot and it does not scroll`,
      at: [pathOf(el)],
      box: boxOf({ left: r.left, right: r.right, top: r.bottom, bottom: r.bottom + by }),
    })
  }
  return out
}

/** The last content of a region cannot be brought into sight. A scroll region under the chat box must end clear of
 *  it (`box`: the chat box's selector; a card open over it, --dock-over, is part of what must be cleared); a pane that
 *  cuts what is under its foot must scroll. */
export function dock(root: ParentNode = document, box = '.work-box', moved: string = MOVED): Fault[] {
  const d = doc(root)
  const w = win(root)
  const z = zoomOf(root)
  const cutOff = unreachable(root, moved)
  const chat = [...d.querySelectorAll(box)].find(seen)
  if (!chat) return cutOff
  const c = chat.getBoundingClientRect()
  if (c.width < 8 || c.height < 8) return cutOff
  const overIt = parseFloat(w.getComputedStyle(chat).getPropertyValue('--dock-over')) || 0
  const top = c.top - overIt * z
  const out: Fault[] = cutOff
  const range = d.createRange()
  for (const sc of root.querySelectorAll('*')) {
    if (sc.clientHeight < 40 || sc.contains(chat) || !seen(sc) || sc.closest('[inert]')) continue
    if (sc.closest(TOP_LAYER)) continue // (a menu or a panel is drawn over the chat box, not under it)
    const whole = sc.getBoundingClientRect()
    if (whole.bottom <= top + 1 || Math.min(whole.right, c.right) - Math.max(whole.left, c.left) < 8) continue
    if (!/auto|scroll/.test(w.getComputedStyle(sc).overflowY)) continue
    // (what of it is seen: a region cut by the pane it is in ends where the pane does)
    let r: Box = whole
    for (let p = sc.parentElement; p; p = p.parentElement) {
      const s = w.getComputedStyle(p)
      if (s.overflowY !== 'visible')
        r = cut(r, { ...p.getBoundingClientRect().toJSON(), left: -Infinity, right: Infinity })
    }
    if (r.bottom <= top + 1) continue
    if (scrollerOf(sc, w)) continue // (inside a region that scrolls: that one brings it clear)
    // (it is under the chat box only if the chat box is what is drawn at its foot: a sheet over the page is not)
    const fx = (Math.max(r.left, c.left) + Math.min(r.right, c.right)) / 2
    const hit = d.elementFromPoint(fx, c.top + c.height / 2)
    if (!hit || !(chat.contains(hit) || chat.parentElement?.contains(hit))) continue
    // the last things drawn in it, where they would stand with the region scrolled to its end
    const walk = d.createTreeWalker(sc, 5)
    let n: Node | null = sc
    while (n.lastChild) n = n.lastChild
    walk.currentNode = n
    let last = -Infinity,
      who: Element | undefined,
      read = 0
    for (; n && n !== sc && read < 60; n = walk.previousNode()) {
      const e = n.nodeType === 3 ? n.parentElement : (n as Element)
      if (!e || !seen(e)) continue
      let q: DOMRect | undefined
      if (n.nodeType === 3) {
        if (!n.nodeValue?.trim()) continue
        range.selectNodeContents(n)
        q = range.getBoundingClientRect()
      } else if (/^(svg|img|input|textarea|select|canvas|video|button)$/i.test(e.tagName)) q = e.getBoundingClientRect()
      if (!q || q.width < 0.5 || q.height < 0.5) continue
      // (what is held in place does not scroll with it; what is in a scroller of its own inside this one stands
      // where that scroller does)
      let mine = true
      for (let p: Element | null = e; p && p !== sc && mine; p = p.parentElement) {
        const s = w.getComputedStyle(p)
        if (s.position === 'fixed' || s.position === 'sticky') mine = false
        else if (p !== e && /auto|scroll/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1)
          q = p.getBoundingClientRect()
      }
      if (!mine) continue
      read++
      if (Math.min(q.right, c.right) - Math.max(q.left, c.left) < 1) continue // (beside the chat box, not under it)
      if (q.bottom > last) {
        last = q.bottom
        who = e
      }
    }
    if (!who) continue
    const left = Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop) * z
    const by = last - left - top
    if (by > 1)
      out.push({
        rule: 'dock',
        say: `the last of ${nameOf(sc)} (${nameOf(who)}) ends ${Math.round(by)}px under the chat box when scrolled to its end`,
        at: [pathOf(sc), pathOf(who)],
        box: boxOf({ left: Math.max(r.left, c.left), right: Math.min(r.right, c.right), top, bottom: top + by }),
      })
  }
  return out
}

/** Whether `el` shows words: a text of its own drawn inside its box (words kept for a screen reader alone are not). */
function wordsSeen(el: Element, r: DOMRect): boolean {
  const d = el.ownerDocument
  const walk = d.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent?.trim()) continue
    // (words in a box cut to a pixel are a screen reader's: the box is the size, whatever its text would take)
    let cut = false
    for (let p = n.parentElement; p && p !== el && !cut; p = p.parentElement) {
      const b = p.getBoundingClientRect()
      cut = b.width <= 2 || b.height <= 2
    }
    if (cut) continue
    const range = d.createRange()
    range.selectNodeContents(n)
    const t = range.getBoundingClientRect()
    if (t.width > 2 && t.height > 2 && t.right > r.left && t.left < r.right && t.bottom > r.top && t.top < r.bottom)
      return true
  }
  return false
}
/** The least room a worded kit button keeps between its words and its own edge, on each side. */
export const BTN_PAD_MIN = 4
/**
 * A worded button of the kit (btn-primary, btn-quiet, btn-outline, btn-ghost) whose words touch its edge: its size
 * gives it padding on both sides, so less than BTN_PAD_MIN on either means a rule of some page took it away. A button
 * that is only an icon (btn-icon) is a square and has none to keep.
 */
export function pad(root: ParentNode = document): Fault[] {
  const out: Fault[] = []
  const w = doc(root).defaultView
  if (!w) return out
  for (const el of root.querySelectorAll('.btn-primary, .btn-quiet, .btn-outline, .btn-ghost')) {
    // (an icon alone is a square; the rail's item is its own recipe, an icon when the rail is folded)
    if (el.classList.contains('btn-icon') || el.classList.contains('nav-item') || !el.textContent?.trim()) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1 || !wordsSeen(el, r)) continue
    const cs = w.getComputedStyle(el)
    const left = parseFloat(cs.paddingLeft) || 0,
      right = parseFloat(cs.paddingRight) || 0
    if (left >= BTN_PAD_MIN && right >= BTN_PAD_MIN) continue
    out.push({
      rule: 'pad',
      say: `${nameOf(el)}${el.parentElement ? ` in ${nameOf(el.parentElement)}` : ''} has ${Math.round(left)}px and ${Math.round(right)}px beside its words (a kit button keeps at least ${BTN_PAD_MIN}px)`,
      at: [pathOf(el)],
      box: boxOf(r),
    })
  }
  return out
}

/** Whether an element shows words of its own: a drawn text node (not one only read aloud), or words its style draws. */
function worded(n: Element, w: Window): boolean {
  // (a glyph's own letters are the glyph: an avatar's initial, a count on an icon)
  if (n.closest('.sr-only, .avatar, svg, .nav-badge, .nav-dot')) return false
  // (words that are not drawn are not words here: the folded rail keeps each place's name in the page, hidden)
  if (seen(n)) for (const c of n.childNodes) if (c.nodeType === 3 && c.nodeValue?.trim()) return true
  for (const pseudo of ['::before', '::after']) {
    const c = w.getComputedStyle(n, pseudo).content
    if (c && c !== 'none' && c !== 'normal' && /[\p{L}\p{N}]/u.test(c)) return true
  }
  return false
}
/** How far the one glyph of a wordless control may sit from the control's middle, in CSS px. */
export const CENTRE_OFF = 1.5
/**
 * A control made of one glyph and no words (an icon button, a tile of the folded rail, an avatar) whose glyph is
 * not in its middle. Such a control has nothing to line its glyph up with but its own box, so off the middle means a
 * size or a rule of some page broke the part: a glyph larger than the place made for it, a padding on one side. What
 * marks a glyph (a count, a dot) is not the glyph.
 */
export function centre(root: ParentNode = document): Fault[] {
  const out: Fault[] = []
  const z = zoomOf(root)
  const v = view(root)
  const w = win(root)
  const MARK = '.nav-badge, .nav-dot, .dot, [data-mark]'
  for (const el of root.querySelectorAll('button, [role="button"], a.nav-item')) {
    // (a select with nothing chosen shows only the mark at its end: that is where the mark belongs)
    if (!seen(el) || el.closest('[inert]') || el.getAttribute('aria-haspopup') === 'listbox') continue
    const r = el.getBoundingClientRect()
    if (r.width < 8 || r.height < 8 || !some(cut(r, v))) continue
    // (it is wordless by design: no words of its own at all, read aloud ones aside, and none drawn by its style. A
    // worded control squeezed until its words are cut is another rule's)
    if ([...el.querySelectorAll('*'), el].some((n) => worded(n, w))) continue
    const glyphs = [...el.querySelectorAll('svg, img, .avatar')].filter(
      (g) => seen(g) && !g.closest(MARK) && !g.parentElement?.closest('svg, .avatar'),
    )
    if (glyphs.length !== 1) continue
    const g = glyphs[0].getBoundingClientRect()
    if (g.width < 4 || g.height < 4) continue
    const dx = (g.left + g.right) / 2 - (r.left + r.right) / 2,
      dy = (g.top + g.bottom) / 2 - (r.top + r.bottom) / 2
    if (Math.abs(dx) <= CENTRE_OFF * z && Math.abs(dy) <= CENTRE_OFF * z) continue
    out.push({
      rule: 'centre',
      say: `${nameOf(el)}${el.parentElement ? ` in ${nameOf(el.parentElement)}` : ''} shows only a glyph, ${Math.abs(Math.round(dx / z))}px ${dx > 0 ? 'right' : 'left'} and ${Math.abs(Math.round(dy / z))}px ${dy > 0 ? 'below' : 'above'} its middle. Give the glyph's place the glyph's size, or take off what pads one side.`,
      at: [pathOf(el)],
      box: boxOf(r),
    })
  }
  return out
}

/** The least width of a field words are written in, in CSS px: some twelve characters of the kit's own text. */
export const FIELD_MIN = 96
/** Kinds of <input> nobody writes words in. */
const NOT_WRITTEN = /^(checkbox|radio|hidden|range|color|file|button|submit|reset|image|number)$/
/** Whether a field is meant to be short: a number, a code of a few characters. */
const short = (f: { type: string; inputMode?: string; maxLength?: number }) =>
  NOT_WRITTEN.test(f.type) ||
  /^(numeric|decimal)$/.test(f.inputMode ?? '') ||
  (f.maxLength !== undefined && f.maxLength > 0 && f.maxLength <= 8)
/** Whether a field of this kind at this width (CSS px) is too narrow to write in. Pure, so it is tested as it is. */
export const tooNarrow = (f: { type: string; inputMode?: string; maxLength?: number }, width: number) =>
  !short(f) && width < FIELD_MIN - 0.5

/** A field to write in with no room to write: its neighbours in the row took it. */
export function field(root: ParentNode = document): Fault[] {
  const w = win(root)
  const z = zoomOf(root)
  const v = view(root)
  const out: Fault[] = []
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
    if (!seen(el) || el.closest('[inert], .sr-only')) continue
    const r = el.getBoundingClientRect()
    if (r.height < 1 || !shown(el, (r.left + r.right) / 2, (r.top + r.bottom) / 2, w, v)) continue
    if (!tooNarrow(el, r.width / z)) continue
    out.push({
      rule: 'field',
      say: `${nameOf(el)}${el.parentElement ? ` in ${nameOf(el.parentElement)}` : ''} is ${Math.round(r.width / z)}px wide: a field to write in keeps at least ${FIELD_MIN}px. Give it a least width and let its row wrap, or cut what stands beside it`,
      at: [pathOf(el)],
      box: boxOf(r),
    })
  }
  return out
}

/** Whether words are Markdown nobody has drawn: a line that starts with a heading's marks, bold's stars around
 *  words. A path (`src/**`), a power (`2 ** 3`) and a file (`__init__.py`) are none of these. Pure, so it is tested as it is. */
export const isMarkdown = (text: string) =>
  /^[ \t]*#{2,6} \S/m.test(text) ||
  /(^|[\s([{"'“‘:;,.!?—–-])(\*\*|__)[^\s*_/](?:[^*\n]*[^\s*/])?\2(?![\w*/]|\.\w)/m.test(text)
/** Where a text is shown as it was written, on purpose: code, a field, a part that says so itself (`data-source`: a diff of a
 *  Markdown file). */
const SOURCE = 'code, pre, kbd, samp, input, textarea, select, script, style, [contenteditable], [data-source]'

/** Words shown as Markdown source: one fault per box that holds such words. */
export function markdown(root: ParentNode = document): Fault[] {
  const d = doc(root)
  const w = win(root)
  const v = view(root)
  const out: Fault[] = []
  const said = new Set<string>()
  const range = d.createRange()
  const walk = d.createTreeWalker(root, 4 /* SHOW_TEXT */)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement
    if (!el || !n.nodeValue || !isMarkdown(n.nodeValue) || el.closest(SOURCE) || !seen(el)) continue
    range.selectNodeContents(n)
    const r = range.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || !shown(el, r.left + 1, r.top + 1, w, v)) continue
    const at = pathOf(el)
    if (said.has(at)) continue
    said.add(at)
    out.push({
      rule: 'markdown',
      say: `${nameOf(el)}${el.parentElement ? ` in ${nameOf(el.parentElement)}` : ''} shows Markdown as it was written (## or **). Draw it with the app's Markdown part, its code alone with Coded where one line is shown, or take the marks off`,
      at: [at],
      box: boxOf(r),
    })
  }
  return out
}

/** Where everything of a page is that can be seen to move: its words, fields, buttons and pictures. */
export type Places = Map<Element, { left: number; top: number }>
export function places(root: ParentNode = document): Places {
  const out: Places = new Map()
  for (const el of root.querySelectorAll('body *')) {
    const holds =
      /^(button|a|input|textarea|select|img|svg)$/i.test(el.tagName) ||
      [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue?.trim())
    if (!holds || el.closest(TOP_LAYER) || el.parentElement?.closest('svg') || !seen(el)) continue
    const r = el.getBoundingClientRect()
    if (r.width > 0.5 && r.height > 0.5) out.set(el, { left: r.left, top: r.top })
  }
  return out
}
/** What stands somewhere else than it did, in the order of the page (`by`: more than this many px). What came or went
 *  has not moved. Pure, so it is tested as it is. */
export const movedOf = <E>(
  before: ReadonlyMap<E, { left: number; top: number }>,
  after: ReadonlyMap<E, { left: number; top: number }>,
  by = 1.5,
): E[] =>
  [...before].flatMap(([el, a]) => {
    const b = after.get(el)
    return b && (Math.abs(a.left - b.left) > by || Math.abs(a.top - b.top) > by) ? [el] : []
  })
/** The fault of an opening that moved the page: `opener`, and where things were before it was pressed. */
export function pushed(opener: Element, before: Places, root: ParentNode = document, still?: Set<Element>): Fault[] {
  const moved = movedOf(before, places(root)).filter((el) => !opener.contains(el) && !still?.has(el))
  if (!moved.length) return []
  return [
    {
      rule: 'push',
      say: `opening ${nameOf(opener)}${opener.parentElement ? ` in ${nameOf(opener.parentElement)}` : ''} moved ${moved.length} thing${moved.length === 1 ? '' : 's'} around it, first ${pathOf(moved[0])}. What a control opens lies over the page: use the kit's Select, Menu or Pop`,
      at: [pathOf(opener), pathOf(moved[0])],
      box: boxOf(moved[0].getBoundingClientRect()),
    },
  ]
}
/** How a control is laid out, in a word: the shell's arrangement and the band its own stage is in (the two things a rule
 *  of the app asks for a width). A control pressed once in an arrangement opens the same way at any width of it. */
const arrangedAs = (el: Element, z: number) => {
  const stage = el.closest('.stage')?.clientWidth
  const band = stage === undefined ? '' : [700, 1100, 1700].filter((w) => stage / z >= w).length
  return `${el.closest('[data-arr]')?.getAttribute('data-arr') ?? ''}/${band}`
}
/** What was pressed on a page, and how it was laid out then. */
const pressed = new WeakMap<Document, Set<string>>()
/** Presses each control that says it opens something over the page (`aria-haspopup`: one of each kind the page has, once
 *  per arrangement, however many widths the page is asked at), looks whether anything moved, and closes it. A page with
 *  something open already is left as it is. */
export async function push(root: ParentNode = document): Promise<Fault[]> {
  if (root.querySelector(TOP_LAYER)) return []
  const w = win(root)
  const v = view(root)
  const z = zoomOf(root)
  const drawn = (ms: number) => new Promise((r) => w.setTimeout(() => w.requestAnimationFrame(r), ms))
  const said = pressed.get(doc(root)) ?? new Set<string>()
  pressed.set(doc(root), said)
  const out: Fault[] = []
  /** The page at rest: where everything is, and what moves by itself (an agent's line that is being written). */
  const atRest = async () => {
    const first = places(root)
    await drawn(30)
    const before = places(root)
    return { before, still: new Set(movedOf(first, before, 0.1)) }
  }
  type Rest = Awaited<ReturnType<typeof atRest>>
  const press = async (el: HTMLElement, { before, still }: Rest) => {
    el.click()
    await drawn(60)
    const found = pushed(el, before, root, still)
    for (const p of root.querySelectorAll<HTMLElement>(':popover-open')) p.hidePopover()
    for (const p of root.querySelectorAll<HTMLDialogElement>('dialog[open]')) p.close()
    await drawn(30) // (what holds itself open says so once it has heard)
    if (el.isConnected && el.getAttribute('aria-expanded') === 'true') {
      el.click()
      await drawn(30)
    }
    return found
  }
  let rest: Rest | undefined
  for (const el of root.querySelectorAll<HTMLButtonElement>('[aria-haspopup]:not([aria-haspopup="false"])')) {
    if (!el.isConnected || !seen(el) || el.disabled || el.closest('[inert]') || el.ariaExpanded === 'true') continue
    const r = el.getBoundingClientRect()
    if (!shown(el, (r.left + r.right) / 2, (r.top + r.bottom) / 2, w, v)) continue
    const at = `${pathOf(el)} ${arrangedAs(el, z)}`
    if (said.has(at)) continue
    said.add(at)
    // (one look at the page at rest serves every press, for as long as nothing has moved. Something moved: the page is
    // looked at again and the control pressed again, so a line that was being written is not taken for the press's doing)
    rest ??= await atRest()
    if (!(await press(el, rest)).length) continue
    out.push(...(await press(el, await atRest())))
    rest = undefined
  }
  return out
}

/** Whether two drawn counts say the same: their first number, a cap ("99+") agreeing with anything from it up. */
export function sameCount(a: string, b: string): boolean {
  const read = (s: string) => ({ n: Number(s.match(/\d+/)?.[0] ?? NaN), cap: /\d\+/.test(s) })
  const x = read(a),
    y = read(b)
  return x.n === y.n || (x.cap && y.n >= x.n) || (y.cap && x.n >= y.n)
}
/** The one number in a drawn count; none for a cap ("99+"), which could be any from it up. */
const numberIn = (s: string) => (/\d\+/.test(s) ? undefined : Number(s.match(/\d+/)?.[0] ?? NaN))
/**
 * One name and one scope, one number: every other place that draws it is held against the first. A sum is held against
 * its parts (shared/signals.ts SUMS): the parts on the screen are never more than the whole. And a list's heading that
 * a signal counts (Needs you, Failing) draws that signal, not a number of its own; one you filtered counts what it shows.
 */
export function signal(root: ParentNode = document): Fault[] {
  const out: Fault[] = []
  const fault = (say: string, a: Element, b: Element) =>
    out.push({ rule: 'signal', say, at: [pathOf(a), pathOf(b)], box: boxOf(b.getBoundingClientRect()) })
  const first = new Map<string, Element>()
  for (const el of root.querySelectorAll('[data-signal]')) {
    if (!seen(el)) continue
    const name = `${el.getAttribute('data-signal')} (${el.getAttribute('data-scope') ?? 'all'})`
    const was = first.get(name)
    if (!was) first.set(name, el)
    else if (!sameCount(was.textContent ?? '', el.textContent ?? ''))
      fault(`${name} is "${was.textContent}" at ${pathOf(was)} and "${el.textContent}" at ${pathOf(el)}`, was, el)
  }
  for (const [name, whole] of first) {
    const [, signalName, scope] = /^(\S+) \((.*)\)$/.exec(name)!
    const parts = (SUMS[signalName as SignalName] ?? []).flatMap((p) => first.get(`${p} (${scope})`) ?? [])
    const sum = parts.reduce((n, el) => n + (numberIn(el.textContent ?? '') ?? NaN), 0)
    if (sum > (numberIn(whole.textContent ?? '') ?? NaN))
      fault(
        `${name} is "${whole.textContent}" at ${pathOf(whole)}, and its parts are ${sum}: ${parts.map((el) => `"${el.textContent}" at ${pathOf(el)}`).join(', ')}`,
        whole,
        parts.at(-1)!,
      )
  }
  if ([...root.querySelectorAll<HTMLInputElement>('input[data-filter]')].some((f) => f.value)) return out
  for (const h of root.querySelectorAll('.wgroup, .section-label')) {
    const n = h.querySelector('.count')
    const name = (h.textContent ?? '').replace(/\d.*$/, '').trim()
    if (n && seen(n) && !n.getAttribute('data-signal') && (GROUPS as readonly string[]).includes(name))
      fault(`the heading ${name} counts for itself ("${n.textContent}"): it is a signal`, h, n)
  }
  return out
}

/** The rules that need nothing but the page, in one call. (`overlap` lifts `inert` for its one measurement, `clip` is
 *  the kit's own, stressCheck.ts cutWords, and `push` presses things: a caller that wants those asks for them.) */
export function audit(root: ParentNode = document): Fault[] {
  return [
    ...over(root),
    ...gap(root),
    ...cover(root),
    ...measure(root),
    ...dock(root),
    ...pad(root),
    ...centre(root),
    ...field(root),
    ...markdown(root),
    ...signal(root),
  ]
}
