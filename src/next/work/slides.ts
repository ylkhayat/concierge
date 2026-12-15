// The work page's two slides (Activity, the Board) and its sheets, as pure functions (slides.test.ts): which slide or sheet a URL opens, an
// activity line as one short line for the peek, and the peek's clock.
import type { Activity } from '../../lib.ts'

export type Slide = 'activity' | 'board' | 'explain'
/** The slides in order, left to right: `3` and `e` go to the last, ← and → to the one beside. A page without an Explain slide (a ticket) has the first two. */
export const SLIDES: readonly Slide[] = ['activity', 'board', 'explain']
export const nextSlide = (at: Slide, by: 1 | -1, has: { explain: boolean }): Slide => {
  const list = SLIDES.filter((s) => s !== 'explain' || has.explain),
    i = list.indexOf(at)
  return list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + by))]
}
/** What the page's `pane` (a PR) or `tpane` (a ticket) parameter, or an old `tab` link, opens: a slide, and a sheet over it. `explain`: the page has that slide. */
export function placeOf<S extends string>(
  v: string | undefined,
  sheets: readonly S[],
  explain = false,
): { slide: Slide; sheet?: S } {
  if (v && (sheets as readonly string[]).includes(v)) return { slide: 'activity', sheet: v as S }
  if (explain && v === 'explain') return { slide: 'explain' }
  // the old tabs and slide: Overview, Intent and Understanding, the picture, are the Board now (its vitals hold them)
  if (v === 'board' || v === 'picture' || v === 'overview' || v === 'intent' || v === 'understanding')
    return { slide: 'board' }
  return { slide: 'activity' }
}

const md = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/(^|\n)\s*([-*+]|\d+\.)\s+/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>|#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
/** One line of the activity, for the peek: what kind it is (a word) and what it says (short). Undefined: not worth a line. */
export function lineOf(
  a: Activity,
): { kind: 'tool' | 'said' | 'you' | 'done' | 'error' | 'event' | 'run'; text: string } | undefined {
  const t = md(a.text ?? '')
  switch (a.kind) {
    case 'tool':
      return { kind: 'tool', text: [a.tool, t].filter(Boolean).join(' ') }
    case 'text':
      return t ? { kind: 'said', text: t } : undefined
    case 'you':
      return t ? { kind: 'you', text: t } : undefined
    case 'result':
      return { kind: 'done', text: t.replace(/^Done\s*/i, '') || 'Done' }
    case 'error':
    case 'denied':
      return { kind: 'error', text: t || 'Failed' }
    case 'section':
      return { kind: 'run', text: t ? `${t} started` : 'A run started' }
    case 'event':
      return t ? { kind: 'event', text: t } : undefined
  }
  return undefined
}
/** A stable key for a line (the peek animates only the ones that are new to it). */
export const keyOf = (a: Activity, i: number) => `${a.at}|${a.kind}|${(a.text ?? '').slice(0, 40)}|${a.at ? '' : i}`

/** The last `n` lines worth showing, newest last. */
export function lastLines(
  feed: Activity[],
  n = 4,
): { key: string; kind: NonNullable<ReturnType<typeof lineOf>>['kind']; text: string }[] {
  const out: { key: string; kind: NonNullable<ReturnType<typeof lineOf>>['kind']; text: string }[] = []
  for (let i = feed.length - 1; i >= 0 && out.length < n; i--) {
    const l = lineOf(feed[i])
    if (l) out.unshift({ key: keyOf(feed[i], i), ...l })
  }
  return out
}

/** "1m 20s", "45s", "2h 05m": how long, for the peek's clock. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

/** How many lines arrived since `seen` lines were there (the peek's "N new"). */
export const newSince = (feed: Activity[], seen: number | undefined) =>
  seen === undefined ? 0 : Math.max(0, feed.filter((a) => a.kind !== 'section').length - seen)
