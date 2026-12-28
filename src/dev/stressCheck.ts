// What the kit's gallery asks of a part standing in a box (src/dev/NextKit.tsx, KitStress.tsx): the page measures
// itself once it has drawn and says what fails on the console, which `pnpm verify:ui` reads as an error of the screen.
//   sticksOut   something is wider than the box, or starts outside it
//   cutText     words are cut with no ellipsis to say so (a clip with no `text-overflow`, or one that cannot draw it)
//   overlaps    two things lie on each other (words on words, words on an icon or a field)
//   cover, gap  the screens' rules, from the module they share (src/design/audit/predicates.ts)
// What a scroller cuts is its own; what is unseen (`invisible`, a closed popover) is not there.

import { cover, gap } from '../design/audit/predicates.ts'

/** The widths a part is shown at: under the narrowest band, in it, and at each band's first pixel (700 / 1100 / 1700). */
export const FIT = [320, 480, 700, 1100, 1700]

const nameOf = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').split(' ')[0]}`

/** What sticks out of its box, if anything: the first element found past an edge (what a scroller clips is its own). */
export function sticksOut(box: HTMLElement): string | undefined {
  const b = box.getBoundingClientRect()
  const walk = (el: Element): string | undefined => {
    for (const c of el.children) {
      const r = c.getBoundingClientRect()
      if (r.width && r.height && (r.right > b.right + 0.5 || r.left < b.left - 0.5))
        return `${nameOf(c)} by ${Math.round(Math.max(r.right - b.right, b.left - r.left))}px`
      const o = getComputedStyle(c)
      // the innermost one that is out is the one to name
      if (o.overflowX === 'visible' && o.visibility !== 'hidden') {
        const deeper = walk(c)
        if (deeper) return deeper
      }
      // (its own words, running past its edge: no element is out, the text is)
      if (
        o.overflowX === 'visible' &&
        c.clientWidth &&
        c.scrollWidth > c.clientWidth + 1 &&
        r.left + c.scrollWidth > b.right
      )
        return `the text of ${nameOf(c)} by ${Math.round(r.left + c.scrollWidth - b.right)}px`
    }
  }
  return walk(box)
}

type Rect = { left: number; top: number; right: number; bottom: number }
type Leaf = Rect & { el: Element; node: Node; what: string }
/** Words that are cut with nothing to say so: `side`: at the clip's right or left edge (the rest: under or over it). */
type Cut = { say: string; side: boolean; by: Element }
const cut = (a: Rect, b: Rect): Rect => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})
const SLACK = 2 // px: a glyph's own box is a little taller than its line, and a rect is rounded to a part of a pixel

/** The words and pictures of a box as they are seen (each cut to what clips it), and the first text that is cut with
 *  nothing to say so. */
function leavesOf(box: HTMLElement): { leaves: Leaf[]; cuts: Cut[] } {
  const leaves: Leaf[] = []
  const cuts: Cut[] = []
  const styles = new Map<Element, CSSStyleDeclaration>()
  const style = (el: Element) => styles.get(el) ?? (styles.set(el, getComputedStyle(el)), styles.get(el)!)
  const rects = new Map<Element, DOMRect>()
  const rectOf = (el: Element) => rects.get(el) ?? (rects.set(el, el.getBoundingClientRect()), rects.get(el)!)
  /** The rect as seen, or undefined when nothing of it is; `words`: it is text, so a cut with no ellipsis is said. */
  const seen = (from: Element, r: Rect, words?: string): Rect | undefined => {
    let out: Rect = r
    let said: Cut | undefined // (kept only when something of the words is seen: what is wholly hidden is not there)
    let inline = true // so far every box between the words and this one is part of the line (an ellipsis can stand for them)
    for (let el: Element | null = from; el && box.contains(el); el = el.parentElement) {
      const s = style(el)
      if (s.visibility !== 'visible' || el.classList.contains('sr-only')) return undefined
      const scrolls = /auto|scroll/.test(s.overflowX + s.overflowY)
      const clipsX = s.overflowX !== 'visible',
        clipsY = s.overflowY !== 'visible'
      if (clipsX || clipsY) {
        const c = rectOf(el)
        if (words !== undefined && !scrolls) {
          const lineBox = el === from ? !/flex|grid/.test(s.display) : inline && !/flex|grid/.test(s.display)
          // (what is left of the words after the clips inside this one: a title its own box already cut is not cut twice)
          const overX = clipsX && (out.right > c.right + SLACK || out.left < c.left - SLACK)
          const overY = clipsY && (out.bottom > c.bottom + SLACK + 1 || out.top < c.top - SLACK - 1)
          if (overX && !(s.textOverflow === 'ellipsis' && lineBox))
            said ??= {
              say: `"${words.trim().slice(0, 24)}" is cut by ${nameOf(el)} with no ellipsis`,
              side: true,
              by: el,
            }
          else if (overY && s.webkitLineClamp === 'none' && !overX)
            said ??= { say: `"${words.trim().slice(0, 24)}" is cut off under ${nameOf(el)}`, side: false, by: el }
        }
        out = cut(out, {
          left: clipsX ? c.left : -Infinity,
          right: clipsX ? c.right : Infinity,
          top: clipsY ? c.top : -Infinity,
          bottom: clipsY ? c.bottom : Infinity,
        })
        if (out.right - out.left <= 0 || out.bottom - out.top <= 0) return undefined
      }
      // (a dialog or an open popover is in the browser's top layer: what it stands in cuts nothing of it)
      if (el === box || el.matches(':popover-open, dialog[open]')) break
      if (!/^inline|contents/.test(s.display)) inline = false
    }
    if (said) cuts.push(said)
    return out
  }
  const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let n = texts.nextNode(); n; n = texts.nextNode()) {
    const el = n.parentElement
    if (!el || !n.nodeValue?.trim()) continue
    range.selectNodeContents(n)
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue
      const v = seen(el, r, n.nodeValue)
      if (v) leaves.push({ ...v, el, node: n, what: `"${n.nodeValue.trim().slice(0, 16)}"` })
    }
  }
  for (const el of box.querySelectorAll('svg, img, input, textarea, canvas')) {
    const r = el.getBoundingClientRect()
    if (r.width < 0.5 || r.height < 0.5) continue
    let rect: Rect = r
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      // a field's own room for words: what stands on its padding (an icon, a way to clear) is where it was put
      const s = style(el)
      rect = {
        left: r.left + parseFloat(s.paddingLeft),
        right: r.right - parseFloat(s.paddingRight),
        top: r.top,
        bottom: r.bottom,
      }
    }
    const v = seen(el, rect)
    if (v) leaves.push({ ...v, el, node: el, what: nameOf(el) })
  }
  return { leaves, cuts }
}

/** The words of a box that are cut at a side with no ellipsis to say so, one line per box that cuts them (the screens'
 *  `clip` invariant: dev/preview/invariants.mjs asks it of the page's own area). Two clips say it another way and are
 *  not counted: one whose edge fades (a `mask-image`: the fade is the sign), and a field that is moved to see the
 *  rest (`moved`, a selector: the Board's map is panned as a scroller is scrolled). */
export function cutWords(box: HTMLElement, moved?: string): string[] {
  const by = new Map<Element, string>()
  for (const c of leavesOf(box).cuts) {
    if (!c.side || by.has(c.by) || (moved && c.by.matches(moved))) continue
    if (getComputedStyle(c.by).maskImage !== 'none') continue
    by.set(c.by, c.say)
  }
  return [...by.values()]
}

/** The same as `cutWords`, as the boxes that cut the words and none of the words: what a report that leaves the
 *  page may carry (src/design/audit/predicates.ts `clip`). */
export function cutBoxes(box: HTMLElement, moved?: string): Element[] {
  const by = new Set<Element>()
  for (const c of leavesOf(box).cuts) {
    if (!c.side || by.has(c.by) || (moved && c.by.matches(moved))) continue
    if (getComputedStyle(c.by).maskImage !== 'none') continue
    by.add(c.by)
  }
  return [...by]
}

/** The first two things of a box that lie on each other. */
function overlapIn(leaves: Leaf[]): string | undefined {
  const by = [...leaves].sort((a, b) => a.top - b.top)
  for (let i = 0; i < by.length; i++) {
    const a = by[i]
    for (let j = i + 1; j < by.length && by[j].top < a.bottom - SLACK; j++) {
      const b = by[j]
      if (a.node === b.node || a.el.contains(b.el) || b.el.contains(a.el)) continue
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) <= SLACK) continue
      if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) <= SLACK) continue
      return `${a.what} lies on ${b.what}`
    }
  }
}

/** Everything wrong with what stands in a box: wider than it, words cut with no ellipsis, two things overlapping. */
export function faultsOf(box: HTMLElement): string[] {
  const out: string[] = []
  const wide = sticksOut(box)
  if (wide) out.push(`wider than its box: ${wide}`)
  const { leaves, cuts } = leavesOf(box)
  if (cuts[0]) out.push(cuts[0].say)
  const over = overlapIn(leaves)
  if (over) out.push(`overlap: ${over}`)
  // the screens' own rules, asked of the box (src/design/audit/predicates.ts: the same code `pnpm verify:ui` and the
  // sweep run on a page): a control under something else, a band of nothing between two panes
  for (const f of [...cover(box), ...gap(box)]) out.push(`${f.rule}: ${f.say}`)
  return out
}
