// The agents that are no longer at work, for the Agents page's "Earlier": one line per run that ended (a pull
// request's, a ticket's) and per answer the guide gave, the newest first. Nothing new is stored for it: the runs are
// the event log's (lifecycle.ts `runs`), the guide's answers are the ones it keeps to walk again (assistant.ts
// `Kept`). A run's line opens its pull request or ticket, where its conversation is and where your next words go on
// in its own session; a guide's line walks its tour again, with no model.
import type { Kept } from './assistant.ts'

/** A run of the event log, as `runs()` gives it (only what is read here). */
export type PastRun = {
  entity: string
  id: string // a job's PR id; an exec run's ticket ids, joined with ' → '
  run: string
  kind?: string
  to: string
  at: string
  startedAt?: string
  costUsd?: number
  turns?: number
  skills?: string[]
  steers?: number
  error?: string
}
export type Past = {
  key: string
  kind: 'pr' | 'ticket' | 'guide'
  /** what a press opens: the PR's id, the ticket's id, or the kept answer's id */
  id: string
  ref: string // "#102", "AC-200", "guide"
  title: string
  /** the kind of work, in a word: revise, review, implement, guide */
  what: string
  ended: 'done' | 'failed' | 'cancelled' | 'interrupted'
  at: string // ISO: when it ended
  ms?: number // how long it ran
  costUsd?: number
  turns?: number
  skills?: string[]
  steers?: number
  error?: string
  /** its last words, the next moves it offered and the commands it left running, when the run is still the work's
   *  latest (an older run's are gone with the run that replaced it) */
  said?: string
  offered?: { title: string; pick?: boolean }[]
  commands?: { cmd: string; ended: 'running' | 'ended' | 'stopped' }[]
  /** a guide's: the repository it was asked on, and how many steps its tour has */
  repo?: string
  tour?: number
}
export type More = Pick<Past, 'said' | 'offered' | 'commands'>
export type Titles = {
  pr: (id: string) => string | undefined
  ticket: (id: string) => string | undefined
  /** what the state still holds of that run (the route reads it: app/ticketBoard.ts) */
  more?: (r: PastRun) => More | undefined
}
export const SAID_MAX = 600
/** A run's record as the page needs it: its last words cut at a sentence, its directions by title, its commands by how they ended. */
export function moreOf(rec: {
  summary?: string
  directions?: { title: string; recommended?: boolean }[]
  tasks?: { cmd: string; kind: string; endedAt?: string; stoppedAt?: string; parent?: string }[]
}): More | undefined {
  const text = rec.summary?.trim() ?? ''
  const said = text.length > SAID_MAX ? `${text.slice(0, SAID_MAX).replace(/\s+\S*$/, '')}…` : text
  const offered = (rec.directions ?? [])
    .slice(0, 6)
    .map((d) => ({ title: d.title, ...(d.recommended && { pick: true }) }))
  const commands = (rec.tasks ?? [])
    .filter((t) => t.kind !== 'agent' && !t.parent)
    .slice(-8)
    .map((t) => ({
      cmd: t.cmd.split('\n')[0].slice(0, 160),
      ended: t.stoppedAt ? ('stopped' as const) : t.endedAt ? ('ended' as const) : ('running' as const),
    }))
  const m = { ...(said && { said }), ...(offered.length && { offered }), ...(commands.length && { commands }) }
  return Object.keys(m).length ? m : undefined
}

const ENDED = new Set(['done', 'failed', 'cancelled', 'interrupted'])
export const PAST_MAX = 100

export function pastOf(runs: PastRun[], kept: Kept[], titles: Titles): Past[] {
  const out: Past[] = []
  for (const r of runs) {
    if (!ENDED.has(r.to) || (r.entity !== 'job' && r.entity !== 'exec')) continue
    const pr = r.entity === 'job'
    const first = pr ? r.id : r.id.split(' → ')[0]
    if (!first) continue
    const ms = r.startedAt ? Date.parse(r.at) - Date.parse(r.startedAt) : NaN
    out.push({
      key: `${r.entity}:${r.id}:${r.run}`,
      kind: pr ? 'pr' : 'ticket',
      id: first,
      ref: pr ? `#${first.split('#').pop()}` : r.id.replaceAll(' → ', ', '),
      title: (pr ? titles.pr(first) : titles.ticket(first)) ?? '',
      what: r.kind ?? (pr ? 'run' : 'implement'),
      ended: r.to as Past['ended'],
      at: r.at,
      ...(ms > 0 && { ms }),
      ...(r.costUsd != null && { costUsd: r.costUsd }),
      ...(r.turns != null && { turns: r.turns }),
      ...(r.skills?.length && { skills: r.skills }),
      ...(r.steers && { steers: r.steers }),
      ...(r.error && { error: r.error.slice(0, 300) }),
      ...titles.more?.(r),
    })
  }
  for (const k of kept)
    out.push({
      key: `guide:${k.id}`,
      kind: 'guide',
      id: k.id,
      ref: 'guide',
      title: k.q,
      what: 'guide',
      ended: 'done',
      at: new Date(k.at).toISOString(),
      ...(k.usd > 0 && { costUsd: k.usd }),
      repo: k.repo,
      ...(k.tour?.length && { tour: k.tour.length }),
    })
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, PAST_MAX)
}
