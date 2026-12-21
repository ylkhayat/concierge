// Where the chat box stands: on the pane it serves. The dock is mounted once, in a row under the whole stage (so nothing
// of a page is ever under it), but the box is not centred on that row: it is centred on the page's main pane, the one
// its words are about, with the pane's own gutter, so the box, the board lane above it and the page's reading column
// share their edges (`.dock-col`, design/frame.css). A list beside the pane and a side pane after it keep their
// hairlines down to the window's foot. `placeOf` is the arithmetic (place.test.ts); `paneOf` and `bind` are the
// browser's half: ONE observer for the whole app, no timers.
export type Span = { left: number; width: number }
export type Place = {
  /** the served pane's left edge inside the row, and its width */
  x: number
  w: number
  /** something stands left of the pane (a list): its hairline runs on through the row */
  list: boolean
  /** something stands right of the pane (a side or context pane) */
  side: boolean
  /** what stands left of the pane is a list wide enough to hold the agents row at its foot (not a 44px icon rail) */
  shelf: boolean
  /** the room left of the box inside the row: what may sit there (the agents chip) needs AGENTS_ROOM */
  free: number
}
export const DOCK_W = 800
export const AGENTS_ROOM = 200

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** `row` and `pane` in one coordinate space (the row's own pixels). No pane, or one with no width: the row is the pane. */
export function placeOf(row: Span, pane: Span | undefined, pad = 24, dockW = DOCK_W): Place {
  const p = pane && pane.width > 0 ? pane : row
  const x = clamp(Math.round(p.left - row.left), 0, Math.max(0, row.width))
  const w = clamp(Math.round(p.width), 0, Math.max(0, row.width - x))
  const col = Math.max(0, Math.min(w - 2 * pad, dockW))
  return {
    x,
    w,
    list: x >= 1,
    side: x + w <= row.width - 1,
    shelf: x >= AGENTS_ROOM,
    free: Math.round(x + (w - col) / 2),
  }
}

/**
 * Where the box stands once the pane's reading column is known: the column's content box (its text, with its own padding
 * taken off), so the box, the text over it and the lane share edges to the pixel. The box is as wide as the column, up
 * to `dockW`, centred on it. No column (a map, a canvas): the pane with its gutters. `pad` is what the box's own column
 * rule (`.dock-col`) takes off each side: none inside a column, the gutter inside a pane.
 */
export function boxOf(
  place: Pick<Place, 'x' | 'w'>,
  col: Span | undefined,
  row: Span,
  gutter = 24,
  dockW = DOCK_W,
): { x: number; w: number; pad: number } {
  if (!col || col.width <= 0) return { x: place.x, w: place.w, pad: gutter }
  // (a column wider than the pane, or reaching out of it, is clipped to the pane)
  const left = clamp(Math.round(col.left - row.left), place.x, place.x + place.w)
  const right = clamp(Math.round(col.left - row.left + col.width), left, place.x + place.w)
  const w = Math.min(right - left, dockW)
  return { x: left + Math.round((right - left - w) / 2), w, pad: 0 }
}

/** The pane a page serves the box on, most explicit first: one it names (`data-dock-pane`), the kit's main pane, the
 *  work page's region on screen (its reading column on Activity, the map on the Board, never the context pane or the
 *  Board's conversation lane beside them), the shell's detail pane. Only one that is on screen counts (pages kept alive
 *  behind are hidden). */
const PANES = [
  '[data-dock-pane]',
  '.pane-main',
  ".work[data-slide='activity'] .work-read",
  ".work[data-slide='board'] .work-canvas",
  '.work-panel-body .work-pane', // (Check, Stack, Description...: a page's panel, its own padded column)
  '.work-slide[data-on] > .work-full',
  'main[data-detail]',
]
export function paneOf(scope: ParentNode): HTMLElement | undefined {
  for (const sel of PANES)
    for (const el of scope.querySelectorAll<HTMLElement>(sel))
      if (el.getClientRects().length && el.offsetWidth) return el
  return undefined
}

/**
 * Where a pane comes to rest, in screen pixels. A pane on the work page's sliding track is read at its rest, not where
 * the slide is mid-way (the track moves by translate, which no observer hears): the slide on screen is flush with its
 * stage, the first at the stage's left, the others at its right. Any other pane is where it is.
 */
export function restOf(pane: HTMLElement): { left: number; width: number } {
  const slide = pane.closest<HTMLElement>('.work-slide')
  const stage = slide?.parentElement?.parentElement
  if (!slide || !stage || !stage.offsetWidth) {
    const r = pane.getBoundingClientRect()
    return { left: r.left, width: r.width }
  }
  const s = stage.getBoundingClientRect()
  const k = s.width / stage.offsetWidth // (a zoomed page: the rects are the screen's pixels)
  const width = pane.offsetWidth * k
  return { left: slide.offsetLeft === 0 ? s.left : s.right - width, width }
}

/** The reading column inside a pane (the page's own `data-dock-col`, the kit's `.col`, or a centred capped column right
 *  under the pane), as its content box at rest in screen pixels. None when the pane is a map or a canvas. */
const COLS = ':scope > .col, :scope > * > .col, :scope > * > * > .col, :scope > * > .mx-auto, :scope > * > * > .mx-auto'
export function colOf(pane: HTMLElement): { left: number; width: number } | undefined {
  const col = pane.querySelector<HTMLElement>(`[data-dock-col], ${COLS}`)
  if (!col || !col.offsetWidth) return undefined
  const rest = restOf(pane),
    now = pane.getBoundingClientRect(),
    k = col.getBoundingClientRect().width / col.offsetWidth
  // the content box: the column less its padding, and less the padding of a full-width child that holds the text (a
  // transcript's own inset): the text is what the box lines up with
  let el = col,
    left = col.getBoundingClientRect().left,
    width = col.getBoundingClientRect().width
  for (let depth = 0; depth < 3; depth++) {
    const cs = getComputedStyle(el),
      pl = (parseFloat(cs.paddingLeft) || 0) * k,
      pr = (parseFloat(cs.paddingRight) || 0) * k
    left += pl
    width -= pl + pr
    const inner = [...el.children].find(
      (c): c is HTMLElement =>
        c instanceof HTMLElement &&
        Math.abs(c.getBoundingClientRect().width - width) < 1 &&
        (parseFloat(getComputedStyle(c).paddingLeft) || 0) > 0,
    )
    if (!inner || el.hasAttribute('data-dock-col')) break
    el = inner
  }
  return { left: rest.left + (left - now.left), width }
}

/**
 * Keeps the row's `--dock-x`, `--dock-pane` and `--page-pad` (and `data-list`, `data-side`, `data-shelf`, `data-strip`, `data-free`) true to the
 * pane on screen, and the pane's `--dock-over` to the card open over the box. Written straight to the elements: a
 * placement is never a render. Returns `place` (call it after a commit that may have changed the page) and `stop`.
 */
export function bind(row: HTMLElement) {
  const scope = row.parentElement
  let pane: HTMLElement | undefined
  let frame = 0
  const sizes = new ResizeObserver(() => place())
  const set = (el: HTMLElement, name: string, v: string | undefined) => {
    if (v === undefined) {
      if (el.style.getPropertyValue(name)) el.style.removeProperty(name)
    } else if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v)
  }
  const flag = (name: string, on: boolean) => {
    if (on !== row.hasAttribute(name)) row.toggleAttribute(name, on)
  }
  function place() {
    const next = scope ? paneOf(scope) : undefined
    if (next !== pane) {
      if (pane) {
        sizes.unobserve(pane)
        set(pane, '--dock-over', undefined)
      }
      pane = next
      if (pane) sizes.observe(pane)
    }
    const r = row.getBoundingClientRect()
    // (the page may be zoomed on a wide window: the rects are the screen's pixels, the styles the page's)
    const k = r.width ? row.offsetWidth / r.width : 1
    const pr = pane && restOf(pane)
    const pad = parseFloat((pane && getComputedStyle(pane).getPropertyValue('--page-pad')) || '') || 24
    const rowSpan = { left: r.left * k, width: row.offsetWidth }
    const scaled = (s?: { left: number; width: number }) => s && { left: s.left * k, width: s.width * k }
    // (what stands left of the page's main pane (a list) is read from the main pane itself: a column inside it, a
    // padded panel, a slide, is where the box stands, not where the list ends)
    const outer = pane?.closest<HTMLElement>('.pane-main, main[data-detail]')
    const p = placeOf(rowSpan, scaled(outer ? restOf(outer) : pr), pad)
    const served = placeOf(rowSpan, scaled(pr), pad)
    const cr = pane && colOf(pane)
    const bx = boxOf(served, scaled(cr), rowSpan, pad)
    set(row, '--dock-x', `${p.x}px`)
    set(row, '--dock-pane', `${p.w}px`)
    set(row, '--dock-bx', `${bx.x}px`)
    set(row, '--dock-bw', `${bx.w}px`)
    set(row, '--page-pad', `${bx.pad}px`)
    // the work page's second slide stands at the right as a peek (the Board's aside) down to the stage's floor: its
    // colour and hairline go on through the row, so the row reads as the main pane's floor and not as a bar
    const peek = scope?.querySelector<HTMLElement>('.work-slide:not([data-on]) .work-peek-pic')
    const stage = pane?.closest<HTMLElement>('.work-stage')
    const peeking = !!peek && !!stage && peek.offsetWidth > 0 && peek.getClientRects().length > 0
    if (peeking)
      set(
        row,
        '--dock-peek-x',
        `${Math.round(stage.getBoundingClientRect().right * k - peek.offsetWidth * (k * (peek.getBoundingClientRect().width / peek.offsetWidth)) - rowSpan.left)}px`,
      )
    flag('data-peek', peeking)
    flag('data-list', p.list)
    flag('data-side', p.side)
    flag('data-shelf', p.shelf)
    // the Board's lane stands on the served pane (it alone tells its height, kept alive behind other panes too): only
    // while it is on screen does a card over the box stand above it
    const lane = pane?.querySelector<HTMLElement>('.xb-dock[data-lane]')
    flag('data-strip', !!lane && lane.getClientRects().length > 0 && lane.offsetWidth > 8)
    flag('data-free', bx.x + (bx.w - Math.min(bx.w - 2 * bx.pad, DOCK_W)) / 2 >= AGENTS_ROOM)
    // a card open over the box: the page's scroll ends clear of it (.dock-clear reads --dock-over)
    const card = row.querySelector<HTMLElement>('.dock-card-in')
    if (pane) set(pane, '--dock-over', card ? `${card.offsetHeight + 8}px` : undefined)
  }
  const soon = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      place()
    })
  }
  sizes.observe(row)
  // a page arriving, or one kept alive behind coming forward, changes which pane is on screen
  const pages = new MutationObserver(soon)
  if (scope)
    pages.observe(scope, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'data-on'],
    })
  place()
  // from now on a box that moves between panes eases there; its first placing is not a move (place.css reads data-placed)
  let settled = 0
  const arm = () => {
    settled = requestAnimationFrame(() => {
      settled = requestAnimationFrame(() => row.setAttribute('data-placed', ''))
    })
  }
  arm()
  return {
    place,
    stop() {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(settled)
      sizes.disconnect()
      pages.disconnect()
      if (pane) set(pane, '--dock-over', undefined)
    },
  }
}
