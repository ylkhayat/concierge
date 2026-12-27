// Where a floating thing goes: beside the control it belongs to, in the top layer, kept on screen. The platform does
// all of it (the Popover API for the layer, Escape and the click outside; CSS anchor positioning for the place and
// the flip when there is no room), so no positioning library ships. A browser without anchor positioning gets the
// same place worked out once, when the thing opens (`placeByHand`): it doesn't follow a scroll there, it only opens
// where it should. One function for every floating part of the kit: Tip, HoverCard, Menu, Select, Confirm.
export type Side = 'bottom' | 'top' | 'right' | 'left'
export type Align = 'start' | 'center' | 'end'
export type Place = { side?: Side; align?: Align }

// position-area: the cell of the anchor's grid the popover sits in ("bottom span-right": under it, growing rightwards)
const AREA: Record<Side, Record<Align, string>> = {
  bottom: { start: 'bottom span-right', center: 'bottom', end: 'bottom span-left' },
  top: { start: 'top span-right', center: 'top', end: 'top span-left' },
  right: { start: 'right span-bottom', center: 'right', end: 'right span-top' },
  left: { start: 'left span-bottom', center: 'left', end: 'left span-top' },
}
export const areaOf = ({ side = 'bottom', align = 'start' }: Place = {}) => AREA[side][align]

/** The popover's own margin (`pop` in recipes.css) is the gap to its control, and the one it keeps from the window. Along
 *  the control's edge it is taken off: what opens from a control's start or end begins where that edge is, to the pixel. */
export const flushOf = ({ side = 'bottom', align = 'start' }: Place = {}) =>
  align === 'center' ? undefined : side === 'bottom' || side === 'top' ? 'margin-inline' : 'margin-block'

const GAP = 6 // px between the control and what floats beside it (the popover's own margin, see `pop` in recipes.css)

/** Where it goes when the browser can't place it: beside the anchor on `side`, flipped when it doesn't fit there, and
 *  pulled back inside the window. Pure (rects in, a corner out), so it is tested without a browser. */
export function placeByHand(
  a: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
  win: { width: number; height: number },
  { side = 'bottom', align = 'start' }: Place = {},
) {
  const fits = (s: Side) =>
    s === 'bottom'
      ? a.top + a.height + GAP + size.height <= win.height
      : s === 'top'
        ? a.top - GAP - size.height >= 0
        : s === 'right'
          ? a.left + a.width + GAP + size.width <= win.width
          : a.left - GAP - size.width >= 0
  const other = { bottom: 'top', top: 'bottom', left: 'right', right: 'left' } as const
  const s = fits(side) || !fits(other[side]) ? side : other[side]
  const along = (from: number, len: number, mine: number) =>
    align === 'start' ? from : align === 'end' ? from + len - mine : from + (len - mine) / 2
  const vertical = s === 'bottom' || s === 'top'
  const left = vertical
    ? along(a.left, a.width, size.width)
    : s === 'right'
      ? a.left + a.width + GAP
      : a.left - GAP - size.width
  const top = vertical
    ? s === 'bottom'
      ? a.top + a.height + GAP
      : a.top - GAP - size.height
    : along(a.top, a.height, size.height)
  const keep = (v: number, max: number) => Math.max(GAP, Math.min(v, max - GAP))
  return {
    side: s,
    left: Math.round(keep(left, win.width - size.width)),
    top: Math.round(keep(top, win.height - size.height)),
  }
}

let n = 0
const anchored = () =>
  typeof CSS !== 'undefined' && CSS.supports('position-area: bottom') && CSS.supports('anchor-name: --a')

type Opts = { /** at least as wide as its control (a list of options under its field) */ fit?: boolean }

/** Ties `pop` to `anchor` for good (CSS anchor positioning): wherever the anchor goes, it follows. Nothing to do in a
 *  browser without it; `placeNow` is its stand-in there. */
export function anchorTo(pop: HTMLElement, anchor: HTMLElement, place: Place = {}, opts: Opts = {}) {
  if (!anchored()) return
  // the anchor keeps one name for its life; several things may float from it (a button's tooltip and its menu)
  const name = (anchor.dataset.anchor ??= `--pop${++n}`)
  if (!anchor.style.getPropertyValue('anchor-name').includes(name))
    anchor.style.setProperty(
      'anchor-name',
      [anchor.style.getPropertyValue('anchor-name'), name].filter(Boolean).join(', '),
    )
  pop.style.setProperty('position-anchor', name)
  pop.style.setProperty('position-area', areaOf(place))
  pop.style.setProperty('position-try-fallbacks', 'flip-block, flip-inline, flip-block flip-inline')
  pop.style.inset = 'auto'
  const flush = flushOf(place)
  if (flush) pop.style.setProperty(flush, '0')
  if (opts.fit) pop.style.minWidth = 'anchor-size(width)'
}
/** Puts an open `pop` beside `anchor` by measuring, where the browser can't anchor it itself. */
export function placeNow(pop: HTMLElement, anchor: HTMLElement, place: Place = {}, opts: Opts = {}) {
  if (anchored()) return
  const r = anchor.getBoundingClientRect()
  if (opts.fit) pop.style.minWidth = `${r.width}px`
  const at = placeByHand(
    r,
    { width: pop.offsetWidth, height: pop.offsetHeight },
    { width: innerWidth, height: innerHeight },
    place,
  )
  Object.assign(pop.style, { inset: 'auto', margin: '0', left: `${at.left}px`, top: `${at.top}px` })
}
/** Opens `pop` (an element with the popover attribute) beside `anchor`. */
export function showAt(pop: HTMLElement, anchor: HTMLElement, place: Place = {}, opts: Opts = {}) {
  anchorTo(pop, anchor, place, opts)
  try {
    if (!pop.matches(':popover-open')) pop.showPopover()
  } catch {
    return /* gone from the page meanwhile */
  }
  placeNow(pop, anchor, place, opts)
}
/** How tall an open popover may be so that it ends inside the window: `undefined` when it already does. Pure: its
 *  rect and the window's height in, a height out (never under `min`, so a list keeps a few rows to scroll in). */
export function clampHeight(r: { top: number; bottom: number }, winH: number, pad = 8, min = 120) {
  const over = Math.max(0, r.bottom - (winH - pad)),
    under = Math.max(0, pad - r.top)
  if (!over && !under) return undefined
  return Math.max(min, Math.round(r.bottom - r.top - over - under))
}
/** An open popover taller than the room it has (a long menu near the window's edge) is given the room's height and
 *  scrolls inside. Measured once, as it opens: the browser has already flipped it to the side with more room. */
export function fitInWindow(pop: HTMLElement) {
  pop.style.maxHeight = ''
  const h = clampHeight(pop.getBoundingClientRect(), innerHeight)
  if (h !== undefined) pop.style.maxHeight = `${h}px`
}
export function hide(pop: HTMLElement | null | undefined) {
  try {
    if (pop?.matches(':popover-open')) pop.hidePopover()
  } catch {
    /* already closed */
  }
}
