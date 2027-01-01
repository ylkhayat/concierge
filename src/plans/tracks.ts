// How the Plans page is laid out at the width of its own box (never the window): the foundation's four bands
// (src/design/bands.ts: narrow under 700, mid, wide from 1100, ultra from 1700) and what each gives to the list, the
// conversation's lane, the board and the context pane. Fixed tracks per band: nothing here depends on what is inside,
// so a reply streaming in or a plan changing moves nothing. Pure (tracks.test.ts); PlansWorkspace and PlanView draw it.
import { bandOf, type Band } from '../design/bands.ts'

export type Tracks = {
  band: Band
  /** the list's column beside the plan, px; none: the list is a pane of its own (it has the whole box until a plan is open) */
  list?: number
  /** the conversation's lane beside the board, px; none: chat, questions and brief are segments of the board's own switch */
  lane?: number
  /** the context pane (the selected node's properties), px; none: it is the lane's track (wide), a sheet (mid) or the pane (narrow) */
  context?: number
  /** the board's smallest width when it stands beside the lane */
  boardMin?: number
  /** the plan's head (the box less the list) has no room for all it holds in words: the views are one menu */
  tight: boolean
  /** the head's button is one word and its number */
  short: boolean
}

/** What a plan's head takes in words at its fullest (Advanced, questions waiting): its name, the verdict's chip, the two
 *  view switches, the plan's menu, the help, the one button and the menu of the rest, with their gaps. Measured, and
 *  rounded up: under it the head says less (bar.tsx, view.tsx), so the name is never the part that pays. */
export const HEAD_FULL = 1120
/** Under this the head's button is one word and its number: whole, its words cut the verdict's chip at 1440. */
const HEAD_WORDS = 1220

const TRACKS: Record<Band, Omit<Tracks, 'band' | 'tight' | 'short'>> = {
  narrow: {},
  mid: {},
  wide: { list: 240, lane: 360, boardMin: 500 },
  // (the board is what the page is for: the list, the lane and the context pane keep the width they read at, no more)
  ultra: { list: 240, lane: 384, context: 300, boardMin: 500 },
}

export function tracksOf(width: number): Tracks {
  const band = bandOf(width)
  const head = width - (TRACKS[band].list ?? 0)
  return { band, ...TRACKS[band], tight: head < HEAD_FULL, short: head < HEAD_WORDS }
}

/** Is the list beside the plan (else a pane of its own)? */
export const listBeside = (t: Tracks) => t.list !== undefined
/** Is the board beside the lane (else a segment of the same switch as the chat)? */
export const boardBeside = (t: Tracks) => t.lane !== undefined

/** What the board gets: the box less the list, the lane and the context pane. Undefined where it is a segment. */
export function boardWidth(width: number): number | undefined {
  const t = tracksOf(width)
  return t.lane === undefined ? undefined : width - (t.list ?? 0) - t.lane - (t.context ?? 0)
}
