// Earlier, by piece of work: the runs a pull request, a ticket or a plan had are under its one line, the newest work
// first. An answer of the guide and a run for no work in particular stand alone: each is its own. And the words for a
// run that ended: how it stands, and how it ended, in a few words.
import { format, isToday, isYesterday } from 'date-fns'
import type { Past } from '../../../server/agentHistory.ts'
import type { AnyState } from '../../../shared/workState.ts'

export type PastWork = { latest: Past; runs: Past[]; alone: boolean }

/** The runs (newest first, as the server lists them) as one entry per piece of work, in the order of each one's latest. */
export function byWork(list: readonly Past[]): PastWork[] {
  const at = new Map<string, PastWork>()
  for (const p of list) {
    const alone = p.kind === 'guide' || p.kind === 'other',
      k = alone ? p.key : `${p.kind}:${p.id}`
    const w = at.get(k)
    if (!w) at.set(k, { latest: p, runs: [p], alone })
    else w.runs.push(p)
  }
  return [...at.values()]
}

const WEEK = 7 * 86_400_000
export const thisWeek = (list: readonly Past[], now: number) => list.filter((p) => now - Date.parse(p.at) < WEEK).length

/** How a run that ended stands. What it left for you counts only while it still waits: on its work's latest run, and
 *  as the pull request stands now. */
export function endState(p: Past, latest = true): AnyState {
  if (p.ended === 'failed') return 'failed'
  if (p.ended === 'cancelled') return 'stopped'
  if (p.ended === 'interrupted') return 'cut'
  if (latest && p.now === 'publish' && (p.left?.fixes || p.left?.replies)) return 'publish'
  if (latest && p.now === 'asks' && p.left?.asks) return 'asks'
  return 'done'
}
/** How a piece of work stands: the pull request as it is now, else as its latest run ended. */
export const workState = (w: PastWork): AnyState => w.latest.now ?? endState(w.latest)

/** How it ended, in a few words, to follow its task: "ended with fixes and replies held". */
export function endWords(p: Past): string {
  if (p.kind === 'guide')
    return p.tour ? `answered with a tour of ${p.tour} step${p.tour === 1 ? '' : 's'}` : 'answered'
  if (p.ended === 'failed') return p.error ? p.error.split('\n')[0] : 'it failed'
  if (p.ended === 'cancelled') return 'you stopped it'
  if (p.ended === 'interrupted') return 'cut off before it ended'
  const held = [p.left?.fixes && 'fixes', p.left?.replies && 'replies'].filter(Boolean).join(' and ')
  return held ? `ended with ${held} held` : p.left?.asks ? 'ended with a question for you' : 'it finished'
}

const DAY = 86_400_000
/** The day, as a list says it: "today", "yesterday", "Tue", "Oct 15". */
export const dayOf = (iso: string, now: number): string => {
  const d = new Date(iso)
  return isToday(d) ? 'today' : isYesterday(d) ? 'yesterday' : format(d, now - +d < 6 * DAY ? 'EEE' : 'MMM d')
}
/** The day and the time: "today 09:26". */
export const dayTime = (iso: string, now: number) => `${dayOf(iso, now)} ${format(new Date(iso), 'HH:mm')}`

/** How long, in words: "48 s", "3 min 12 s", "1 h 04 min". */
export function span(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  if (s < 600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`
}

export const pastMatches = (p: Past, words: string) =>
  !words ||
  `${p.ref} ${p.title} ${p.task} ${endWords(p)} ${p.repo ?? ''}`.toLowerCase().replace(/#/g, '').includes(words)
