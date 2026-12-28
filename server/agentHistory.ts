// The agents that are no longer at work, for the Agents page's "Earlier": one line per run that ended and per answer
// the guide gave, the newest first. A run's line is its record's (runRecord.ts); one from before records were kept is
// read from the event log (lifecycle.ts `runs`), which says less of it; the guide's answers are the ones it keeps to
// walk again (assistant.ts `Kept`). A line is what a list needs: the whole record is read when one is opened
// (GET /runs/:id).
import type { Kept } from './assistant.ts'
import type { AnyState } from '../shared/workState.ts'
import { execTask, jobTask, type RunRecord } from './runRecord.ts'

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
export type PastKind = 'pr' | 'ticket' | 'plan' | 'guide' | 'other'
export type Past = {
  key: string // a record's id, `guide:<id>`, or what the event log names the run by
  kind: PastKind
  /** the piece of work: the PR's id, the ticket's id, the plan's; the kept answer's id */
  id: string
  ref: string // "#102", "AC-200", "guide"; '' when it was for no work in particular
  title: string
  /** what it was for, in a word or two: Revise, Ship, Tour */
  task: string
  ended: 'done' | 'failed' | 'cancelled' | 'interrupted'
  at: string // ISO: when it ended
  ms?: number // how long it ran
  costUsd?: number
  turns?: number
  skills?: string[]
  steers?: number
  error?: string
  left?: RunRecord['left']
  /** how its pull request stands now, in the words of every list; none: no longer listed, or a ticket's */
  now?: AnyState
  /** its record is kept: it can be opened whole */
  record?: true
  repo?: string
  /** how many steps a guide's tour has */
  tour?: number
}
export type Titles = {
  pr: (id: string) => string | undefined
  ticket: (id: string) => string | undefined
  now?: (pr: string) => AnyState | undefined
}

const ENDED = new Set(['done', 'failed', 'cancelled', 'interrupted'])
export const PAST_MAX = 400

/** What a piece of work is called on a line: its kind, id and short name. */
export function workRef(work: string | undefined): Pick<Past, 'kind' | 'id' | 'ref'> {
  const [, kind, id] = /^(pr|ticket|plan):(.+)$/.exec(work ?? '') ?? []
  if (kind === 'pr') return { kind, id, ref: `#${id.split('#').pop()}` }
  if (kind === 'ticket') return { kind, id, ref: id }
  if (kind === 'plan') return { kind, id, ref: 'Plan' }
  return { kind: 'other', id: '', ref: '' }
}
function ofRecord(r: RunRecord, titles: Titles): Past {
  const w = workRef(r.work),
    ms = Date.parse(r.endedAt!) - Date.parse(r.at)
  return {
    key: r.id,
    ...w,
    id: w.id || r.id,
    title: (w.kind === 'pr' ? titles.pr(w.id) : w.kind === 'ticket' ? titles.ticket(w.id) : undefined) ?? r.title,
    task: r.task,
    ended: r.ended ?? 'interrupted',
    at: r.endedAt!,
    ...(ms > 0 && { ms }),
    ...(r.costUsd != null && { costUsd: r.costUsd }),
    ...(r.turns != null && { turns: r.turns }),
    ...(r.skills?.length && { skills: r.skills }),
    ...(r.steers && { steers: r.steers }),
    ...(r.error && { error: r.error }),
    ...(r.left && { left: r.left }),
    ...(r.repo && { repo: r.repo }),
    record: true,
  }
}

export function pastOf(records: RunRecord[], log: PastRun[], kept: Kept[], titles: Titles): Past[] {
  const out = records.filter((r) => r.endedAt).map((r) => ofRecord(r, titles)),
    have = new Set(records.map((r) => r.id))
  for (const r of log) {
    if (!ENDED.has(r.to) || (r.entity !== 'job' && r.entity !== 'exec')) continue
    const pr = r.entity === 'job',
      key = `${r.entity}:${r.id}:${r.run}`
    const first = pr ? r.id : r.id.split(' → ')[0]
    if (!first || have.has(key)) continue
    const ms = r.startedAt ? Date.parse(r.at) - Date.parse(r.startedAt) : NaN
    out.push({
      key,
      kind: pr ? 'pr' : 'ticket',
      id: first,
      ref: pr ? `#${first.split('#').pop()}` : r.id.replaceAll(' → ', ', '),
      title: (pr ? titles.pr(first) : titles.ticket(first)) ?? '',
      task: pr ? jobTask({ kind: r.kind ?? 'Work' }) : execTask({}),
      ended: r.to as Past['ended'],
      at: r.at,
      ...(ms > 0 && { ms }),
      ...(r.costUsd != null && { costUsd: r.costUsd }),
      ...(r.turns != null && { turns: r.turns }),
      ...(r.skills?.length && { skills: r.skills }),
      ...(r.steers && { steers: r.steers }),
      ...(r.error && { error: r.error.slice(0, 300) }),
    })
  }
  for (const k of kept)
    out.push({
      key: `guide:${k.id}`,
      kind: 'guide',
      id: k.id,
      ref: 'guide',
      title: k.q,
      task: k.tour?.length ? 'Tour' : 'Answer',
      ended: 'done',
      at: new Date(k.at).toISOString(),
      ...(k.usd > 0 && { costUsd: k.usd }),
      repo: k.repo,
      ...(k.tour?.length && { tour: k.tour.length }),
    })
  for (const p of out) {
    const now = p.kind === 'pr' ? titles.now?.(p.id) : undefined
    if (now) p.now = now
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, PAST_MAX)
}
