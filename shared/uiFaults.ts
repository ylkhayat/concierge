// What the page says when it finds a fault in its own layout (src/next/audit/live.ts → POST /api/ui/faults,
// server/routes/uiFaults.ts): the rule, where the app was, the window, and the boxes at fault. One place, read by the
// page (to build it) and the server (to check it).
//
// A report must be safe to paste in public, so the shape itself cannot carry a name: every string is matched against
// a pattern that only code-made words pass (lower-case words for the state, `tag.class` for a part), every other
// value is a number or a flag, and an unknown field is refused. No page text, title, address, repository or PR name
// has a field to travel in.
import * as v from 'valibot'

/** A lower-case word, or none: a route, a pane, a band ("work", "check", "ultra"). */
export const WORD = /^[a-z]{0,16}$/
/** A part of the page as code names it: `tag.class`, under up to three such ancestors ("div.work > div.work-lane"). */
const ONE = '[a-z][a-z0-9-]{0,30}(?:\\.[a-z][a-z0-9-]{0,40})?'
export const SELECTOR = new RegExp(`^${ONE}(?: > ${ONE}){0,3}$`)

const word = v.pipe(v.string(), v.regex(WORD))
const px = v.pipe(v.number(), v.finite(), v.minValue(-100_000), v.maxValue(100_000))

/** Where the app was: every value is one of the app's own words. */
export const UiState = v.strictObject({
  route: word, // the place: inbox, work, agents, standup, skills, plans, design, codebase
  view: word, // Design's view, where the place has views
  open: word, // what kind of item is open: pr, ticket, stack, repo, or none
  slide: word, // a work page's slide: activity or board
  pane: word, // the pane open over it: check, domain, …
  layer: word, // what is open over the page: dialog, popover, or none
  arr: word, // the arrangement: narrow, mid, wide, ultra
  level: word, // basic or advanced
  theme: word, // dark or light
  focus: v.boolean(), // the pane has the room
  chat: v.boolean(), // the Board's conversation is open
  aside: v.boolean(), // the Details stand beside the page
})
export type UiStateBody = v.InferOutput<typeof UiState>

export const UiPart = v.strictObject({
  sel: v.pipe(v.string(), v.regex(SELECTOR)),
  box: v.tuple([px, px, px, px]), // x, y, width, height in the page's own pixels
})
export const UiFault = v.strictObject({
  rule: v.pipe(v.string(), v.regex(/^[a-z]{1,16}$/)),
  px: v.optional(px),
  parts: v.pipe(v.array(UiPart), v.maxLength(4)),
})
/** POST /ui/faults: what one look at one state at one window size found. */
export const UiFaultReport = v.strictObject({
  v: v.literal(1),
  build: v.pipe(v.string(), v.regex(/^[a-z0-9-]{0,24}$/)), // the build the tab runs (src/version.ts): "812-1a2b3c4"
  state: UiState,
  win: v.tuple([px, px]), // the window, in CSS pixels
  zoom: v.pipe(v.number(), v.minValue(0.25), v.maxValue(5)), // Settings → Interface size
  dpr: v.pipe(v.number(), v.minValue(0.25), v.maxValue(8)), // device pixels per CSS pixel (the browser's own zoom is in it)
  ms: v.pipe(v.number(), v.minValue(0), v.maxValue(60_000)), // what the look cost the page's thread
  faults: v.pipe(v.array(UiFault), v.minLength(1), v.maxLength(12)),
})
export type UiFaultReportBody = v.InferOutput<typeof UiFaultReport>

const ORDER = ['route', 'view', 'open', 'slide', 'pane', 'layer', 'arr', 'level', 'theme'] as const
/** A state as one line, the same on the page and the server: "work/-/pr/board/check/-/ultra/advanced/dark+focus+chat". */
export const stateLine = (s: UiStateBody) =>
  ORDER.map((k) => s[k] || '-').join('/') +
  (s.focus ? '+focus' : '') +
  (s.chat ? '+chat' : '') +
  (s.aside ? '+aside' : '')
