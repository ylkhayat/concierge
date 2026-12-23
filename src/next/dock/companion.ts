// The companion pane's layout rule, shared by every page that pairs a conversation with a live picture of what it is about:
// Plans (the plan), and later the Work Board and Activity (their board rail). The conversation is a lane of a capped measure,
// the picture is a pane that takes the rest, and the one chat box (the dock) stays where it is, under both. Bands are read
// from the width of the page's own box (useBoxWidth), not the window, so the Settings page and a resized window behave.
// Pure (companion.test.ts); Companion.tsx draws it.
//
//   wide    the lane at its cap, the pane beside it takes everything left (1920 and up: the free space is the pane)
//   mid     a narrower lane, the pane beside it keeps at least PANE_MIN (1440)
//   tabbed  no room for both: the pane is a tab of the lane (1100); the list still sits beside
//   single  one column: the list is a pane of its own too (820)

import { SHELL_WIDE } from '../../design/bands.ts'

export type Band = 'wide' | 'mid' | 'tabbed' | 'single'

/** The smallest width of the page's box at which each band starts (the page's box is the window less the app's rail).
 *  `tabbed` is where the shell is at wide and a view's list sits beside its item (design/bands.ts SHELL_WIDE). */
export const FROM: Record<Band, number> = { wide: 1700, mid: 1320, tabbed: SHELL_WIDE, single: 0 }
/** The width at which a view's list sits beside its item (PageHead.tsx BESIDE says the same: held by a test). */
export const LIST_BESIDE = FROM.tabbed

export type Tracks = {
  band: Band
  /** the list column beside the plan, in px; none: the list is a pane of its own */
  list?: number
  /** the conversation lane, in px; none: it fills the page's box (the pane is then a tab) */
  lane?: number
  /** the pane's smallest width, in px, when it is beside the lane */
  paneMin?: number
  /** is the pane beside the lane (else a tab of it) */
  beside: boolean
}

export const PANE_MIN = 520
const TRACKS: Record<Band, Omit<Tracks, 'band'>> = {
  wide: { list: 360, lane: 560, paneMin: PANE_MIN, beside: true },
  mid: { list: 320, lane: 480, paneMin: PANE_MIN, beside: true },
  tabbed: { list: 280, beside: false },
  single: { beside: false },
}

export function bandOf(width: number): Band {
  return width >= FROM.wide ? 'wide' : width >= FROM.mid ? 'mid' : width >= FROM.tabbed ? 'tabbed' : 'single'
}

export function tracksOf(width: number): Tracks {
  const band = bandOf(width)
  return { band, ...TRACKS[band] }
}

/** What the pane gets: the page's box less the list and the lane (never under PANE_MIN in a band that has it beside). */
export function paneWidth(width: number): number | undefined {
  const t = tracksOf(width)
  return t.beside ? width - (t.list ?? 0) - (t.lane ?? 0) : undefined
}
