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

/** The pane a page serves the box on, most explicit first: one it names (`data-dock-pane`), the kit's main pane, the
 *  work page's region on screen (its reading column on Activity, the map on the Board, never the context pane or the
 *  Board's conversation lane beside them), the shell's detail pane. Only one that is on screen counts (pages kept alive
 *  behind are hidden). */
const PANES = [
  '[data-dock-pane]',
  '.pane-main',
  ".work[data-slide='activity'] .work-read",
  ".work[data-slide='board'] .work-canvas",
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
    const p = placeOf(
      { left: r.left * k, width: row.offsetWidth },
      pr && { left: pr.left * k, width: pr.width * k },
      pad,
    )
    set(row, '--dock-x', `${p.x}px`)
    set(row, '--dock-pane', `${p.w}px`)
    set(row, '--page-pad', `${pad}px`)
    flag('data-list', p.list)
    flag('data-side', p.side)
    flag('data-shelf', p.shelf)
    // the Board's lane stands on the served pane (it alone tells its height, kept alive behind other panes too): only
    // while it is on screen does a card over the box stand above it
    const lane = pane?.querySelector<HTMLElement>('.xb-dock[data-lane]')
    flag('data-strip', !!lane && lane.getClientRects().length > 0 && lane.offsetWidth > 0)
    flag('data-free', p.free >= AGENTS_ROOM)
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
  return {
    place,
    stop() {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      pages.disconnect()
      if (pane) set(pane, '--dock-over', undefined)
    },
  }
}
