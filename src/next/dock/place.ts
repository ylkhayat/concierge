// Where the chat box stands: on the stage it serves. The dock is mounted once, in a row under the whole stage (so nothing
// of a page is ever under it), but the box is centred on the region the page says it belongs to. THE CONTRACT:
//   data-dock-stage        on the element the box belongs to (a page's reading region, its board, its list). The box is
//                          centred on that element's client box (inside its borders and scrollbar) less the page's gutter
//                          (--page-pad) each side, and at most --dock-w wide: the rule of `.dock-col`, so a `.dock-col`
//                          inside the stage shares the box's edges to the pixel.
//   data-dock-stage="col"  the element is itself the column: no gutter, the box takes its edges (up to --dock-w).
//   data-dock-with         a side pane after the stage (an inspector) that belongs to its region: opening it moves nothing.
// When several stages are on screen the innermost wins (a page marks its root, then the part that is the stage now). A
// stage that changes size is followed in the same frame (the page's own motion carries the box, never a second easing);
// a move to another stage (a tab, a page) eases. No stage: the kit's main pane, the shell's detail pane, else the row.
// `placeOf` and `boxOf` are the arithmetic (place.test.ts); `stageOf` and `bind` are the browser's half: ONE observer for
// the whole app, no timers.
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
 * Where the box stands on its stage's region (the stage's client box, in the row's pixels): `gutter` off each side, at
 * most `dockW` wide, centred. The region is clipped to the row. No region: the served pane with its gutters.
 */
export function boxOf(
  place: Pick<Place, 'x' | 'w'>,
  region: Span | undefined,
  row: Span,
  gutter = 24,
  dockW = DOCK_W,
): { x: number; w: number } {
  const r = region && region.width > 0 ? region : { left: row.left + place.x, width: place.w }
  const left = clamp(r.left - row.left, 0, row.width)
  const right = clamp(r.left - row.left + r.width, left, row.width)
  const w = Math.round(Math.max(0, Math.min(right - left - 2 * gutter, dockW)))
  return { x: Math.round(left + (right - left - w) / 2), w }
}

/**
 * THE BOX'S ONE PLACE. The box stands at the same place on every page of a window: centred in the room right of the list
 * column, whether or not the page on screen has a list (`lead` is that column's width where the page has none beside the
 * row, 0 where the list already stands left of the row or the window is too narrow for one). Pages put what is read with
 * the box (the conversation, a reading pane) on the same centre. Moving between pages moves nothing down here.
 */
export function standOf(rowW: number, lead = 0, gutter = 24, dockW = DOCK_W): { x: number; w: number } {
  const room = Math.max(0, rowW - lead)
  const w = Math.round(Math.max(0, Math.min(room - 2 * gutter, dockW)))
  return { x: Math.round(lead + (room - w) / 2), w }
}

// (on screen: laid out, and not in a part of the page that is put aside (`inert`: a tab not shown, a pane closed). A page
// drawn but not yet shown while it is read (`invisible`) is on screen for this: its stage is where it will be)
const visible = (el: HTMLElement) => !!el.offsetWidth && el.getClientRects().length > 0 && !el.closest('[inert]')

/** The stage on screen: the innermost visible `[data-dock-stage]`; else the kit's main pane or the shell's detail pane.
 *  (Pages kept alive behind are hidden, and a pane under a tab that is not shown is inert: neither counts.) */
export function stageOf(scope: ParentNode): HTMLElement | undefined {
  const marked = [...scope.querySelectorAll<HTMLElement>('[data-dock-stage]')].filter(visible)
  const inner = marked.filter((el) => !marked.some((o) => o !== el && el.contains(o)))
  if (inner.length) return inner[inner.length - 1]
  for (const sel of ['.pane-main', 'main[data-detail]'])
    for (const el of scope.querySelectorAll<HTMLElement>(sel)) if (visible(el)) return el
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

/** The stage's region in screen pixels: its client box at rest (inside borders and a scrollbar), widened over the side
 *  panes after it that belong to it (`data-dock-with`). */
export function regionOf(stage: HTMLElement): Span {
  const rest = restOf(stage)
  const k = stage.offsetWidth ? rest.width / stage.offsetWidth : 1
  const left = rest.left + stage.clientLeft * k
  let right = left + stage.clientWidth * k
  for (let n = stage.nextElementSibling; n; n = n.nextElementSibling)
    if (n instanceof HTMLElement && n.hasAttribute('data-dock-with') && visible(n))
      right = Math.max(right, n.getBoundingClientRect().right)
  return { left, width: right - left }
}

/**
 * Keeps the row's `--dock-x`, `--dock-pane` and `--page-pad` (and `data-list`, `data-side`, `data-shelf`, `data-strip`, `data-free`, `data-aside`) true to the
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
  let was = ''
  function place() {
    let next = scope ? stageOf(scope) : undefined
    // (a stage hidden for a moment while its page is drawn, none in its place: the box stays where it is)
    if (!next && pane?.isConnected && pane.offsetWidth && pane.hasAttribute('data-dock-stage')) next = pane
    // a page arriving inside the region that stood for it (the shell's pane, then the page's own column) settles there
    // at once: only a move between two stages side by side (a tab, a slide) eases
    const arrived = !!next && !!pane && next !== pane && pane.contains(next)
    const moved = next !== pane && !arrived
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
    const pad = parseFloat((pane && getComputedStyle(pane).getPropertyValue('--page-pad')) || '') || 24
    const rowSpan = { left: r.left * k, width: row.offsetWidth }
    const scaled = (s?: { left: number; width: number }) => s && { left: s.left * k, width: s.width * k }
    // (what stands left of the page's main pane (a list) is read from the main pane itself: a column inside it, a
    // padded panel, a slide, is where the box stands, not where the list ends)
    let outer = pane?.closest<HTMLElement>('.pane-main, main[data-detail]') ?? undefined
    for (let el = pane; !outer && el; el = el.parentElement?.closest<HTMLElement>('[data-dock-stage]') ?? undefined)
      if (!el.parentElement?.closest('[data-dock-stage]')) outer = el
    const region = pane && regionOf(pane)
    const p = placeOf(rowSpan, scaled(outer ? restOf(outer) : region), pad)
    // a list column left of the row (the shell's: it runs to the window's foot beside the box)
    const shell = row.closest<HTMLElement>('.shell')
    const aside = row.closest('.shell-main')?.previousElementSibling
    const aw = aside instanceof HTMLElement && aside.matches('.shell-list') ? aside.offsetWidth : 0
    // where the page has no list beside the row, the box keeps the place it has on the pages that do (standOf)
    const arr = shell?.getAttribute('data-arr')
    const token = arr === 'ultra' ? '--list-w-ultra' : arr === 'wide' ? '--list-w' : ''
    const lead = aw || !token || !shell ? 0 : parseFloat(getComputedStyle(shell).getPropertyValue(token)) || 0
    const bx = shell ? standOf(rowSpan.width, lead, pad) : boxOf(p, scaled(region), rowSpan, pad)
    // the same stage resized (a side pane, the window): the box is where the stage is in this very frame, no easing of
    // its own; another stage: it eases there (dock.css reads data-snap)
    const key = `${bx.x}:${bx.w}`
    flag('data-snap', !moved && key !== was)
    was = key
    set(row, '--dock-x', `${p.x}px`)
    set(row, '--dock-pane', `${p.w}px`)
    set(row, '--dock-bx', `${bx.x}px`)
    set(row, '--dock-bw', `${bx.w}px`)
    set(row, '--page-pad', '0px')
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
    flag('data-free', bx.x >= AGENTS_ROOM)
    // the agents strip of a server with a front desk stands at the list column's foot, on the box's line, and in the
    // same place on a page with no list (dock.css reads --dock-aside and --dock-lead)
    set(row, '--dock-aside', `${aw}px`)
    flag('data-aside', aw >= AGENTS_ROOM)
    set(row, '--dock-lead', `${lead}px`)
    flag('data-lead', lead >= AGENTS_ROOM)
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
