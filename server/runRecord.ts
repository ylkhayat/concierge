// One record per model run, of any kind: what it was asked and by whom, the work and the task, who ran it and where,
// how it ended, its last words, the directions it offered and the one taken, what it showed, its jobs, what it cost,
// its conversation and how full that is. It is what is left of a run once it ended: the state keeps a pull request's
// latest run only, and a feed is a log. Written from the launcher's register (launches.ts) and the lifecycle
// (run/records.ts wires both); kept with the state, so every machine has it. Pure: the store and the clock come in.
import type { TourStep } from '../shared/board.ts'
import type { BgTask } from './background.ts'
import type { Line } from './launches.ts'
import type { Direction } from './moves.ts'

export type RunEnd = 'done' | 'failed' | 'cancelled' | 'interrupted'
/** A thing it put on the Board: a tour, whole, so it can be walked again; or a picture, by the ref it is served at. */
export type Shown =
  | { kind: 'tour'; title: string; at: string; steps: TourStep[]; visuals?: { id: string; ref: string }[] }
  | { kind: 'picture'; title: string; at: string; ref: string }
export type RunJob = { cmd: string; id?: string; ms?: number; code?: number; ended: 'running' | 'ended' | 'stopped' }
export type RunRecord = {
  id: string
  /** what it worked for while it ran, as the list of runs names it: a PR's id, exec:<run>, plan:<id> */
  key?: string
  /** its task in a word or two: Revise, Ship, Plan */
  task: string
  /** the piece of work: a member's key (`pr:<id>`, `ticket:<id>`) or `plan:<id>`; none: it was for no work in particular */
  work?: string
  title: string
  repo?: string
  asked?: { text?: string; by?: 'you' | 'concierge' }
  provider: string
  model?: string
  machine?: string
  at: string // when it started
  endedAt?: string // none: it is at work, or waits to go on
  ended?: RunEnd
  error?: string
  said?: string
  offered?: { title: string; pick?: boolean; took?: string }[]
  showed?: Shown[]
  jobs?: RunJob[]
  costUsd?: number
  turns?: number
  skills?: string[]
  steers?: number
  session?: string
  context?: { used: number; of?: number } // tokens: what its conversation held at its last word, and what fits
  /** what it left for you, as it was just after it ended (it is taken into the ledgers then): fixes and replies held
   *  for Publish, and whether its directions wait on your choice */
  left?: { fixes?: number; replies?: number; asks?: true }
}
export type Runs = Record<string, RunRecord>

// How many are kept: the last 30 days, since a conversation is not kept longer (retention.ts) and an older run could
// only be read, and of those the newest 300. A record is a few KB (what it said, showed and offered is cut to size
// here), so all of them stay about a megabyte of state.
export const KEEP_DAYS = 30
export const KEEP_MAX = 300
export const KEEP_LOOSE = 60 // of those, the ones for no work in particular (a codebase being mapped is a run a batch)
export const SAID_MAX = 1500
const SHOWN_MAX = 4,
  OFFERED_MAX = 6,
  JOBS_MAX = 12

/** Drop what is past the bound; a run still open is never dropped. Returns what went. */
export function trimRuns(runs: Runs, now = Date.now()): string[] {
  let loose = 0
  const over = Object.values(runs)
    .filter((r) => r.endedAt)
    .sort((a, b) => b.endedAt!.localeCompare(a.endedAt!))
    .filter(
      (r, i) =>
        i >= KEEP_MAX || now - Date.parse(r.endedAt!) > KEEP_DAYS * 86_400_000 || (!r.work && ++loose > KEEP_LOOSE),
    )
  for (const r of over) delete runs[r.id]
  return over.map((r) => r.id)
}

/** The newest run of this key: the one at work, or the last to end. */
export const latestOf = (runs: Runs, key: string): RunRecord | undefined =>
  Object.values(runs)
    .filter((r) => r.key === key)
    .reduce<RunRecord | undefined>((a, r) => (!a || r.at > a.at ? r : a), undefined)

const JOB_TASK: Record<string, string> = {
  review: 'Review',
  revise: 'Revise',
  post: 'Post review',
  approve: 'Approve',
  publish: 'Publish',
  reply: 'Follow-up',
}
export const jobTask = (j: { kind: string; said?: string }) =>
  j.kind === 'reply' && j.said === 'Fix CI' ? 'Fix CI' : (JOB_TASK[j.kind] ?? j.kind)
const ROLE_TASK: Record<string, string> = {
  prep: 'Prepare',
  submit: 'Submit',
  stack: 'Drive stack',
  side: 'Side quest',
}
/** A ticket run's: its part in a batch or a stack, words of yours to go on with, a named action, or shipping it. */
export const execTask = (r: { role?: string; label?: string; prompt?: string; resume?: string }) =>
  (r.role && ROLE_TASK[r.role]) ??
  (r.label === 'Your steer' || r.label === 'Your direction' ? 'Follow-up' : (r.label?.slice(0, 40) ?? 'Ship'))
export const PURPOSE_TASK: Record<string, string> = {
  agent: 'Work',
  small: 'Write',
  assistant: 'Answer',
  conductor: 'Conduct',
  discussion: 'Discuss',
  explain: 'Explain',
  planner: 'Plan',
  challenge: 'Challenge',
  chore: 'Upkeep',
}

/** What a line of its stream says of the run: its conversation, how full it is, what a turn cost. */
export function heardOf(m: Line): Partial<Pick<RunRecord, 'session' | 'model' | 'context'>> & {
  costUsd?: number
  turns?: number
  text?: string
} {
  if (m.type === 'system' && m.subtype === 'init')
    return typeof m.session_id === 'string' ? { session: m.session_id } : {}
  if (m.type === 'assistant' && !m.parent_tool_use_id) {
    const u = m.message?.usage
    const used =
      (u?.input_tokens ?? 0) +
      (u?.cache_read_input_tokens ?? 0) +
      (u?.cache_creation_input_tokens ?? 0) +
      (u?.output_tokens ?? 0)
    return { ...(m.message?.model && { model: m.message.model }), ...(used && { context: { used } }) }
  }
  if (m.type !== 'result') return {}
  return {
    ...(typeof m.session_id === 'string' && { session: m.session_id }),
    ...(typeof m.total_cost_usd === 'number' && { costUsd: m.total_cost_usd }),
    ...(typeof m.num_turns === 'number' && { turns: m.num_turns }),
    ...(typeof m.result === 'string' && m.result.trim() && { text: m.result }),
  }
}
/** How many tokens fit in its conversation, from a result's own account of each model it used (`model`: the run's own). */
export function windowOf(m: Line, model?: string): number | undefined {
  const all = Object.entries((m.modelUsage ?? {}) as Record<string, { contextWindow?: number }>)
  const own = all.find(([k]) => !!model && k.startsWith(model)) ?? (all.length === 1 ? all[0] : undefined)
  return own?.[1].contextWindow || undefined
}

export const cutWords = (text: string, max: number) => {
  const t = text.trim()
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t
}
/** The directions it ended with, in its order: its own pick marked; one already taken stays so. */
export const offeredOf = (ds: Direction[] | undefined, was: RunRecord['offered'] = []): RunRecord['offered'] =>
  (ds ?? []).slice(0, OFFERED_MAX).map((d) => {
    const took = was.find((o) => o.title === d.title)?.took
    return { title: d.title, ...(d.recommended && { pick: true }), ...(took && { took }) }
  })
/** You went one way: marked on the run that offered it. One Concierge offered beside them is added, so it is said too. */
export function tookWay(r: RunRecord, title: string, at: string) {
  const all = (r.offered ??= []),
    o = all.find((x) => x.title === title)
  if (o) o.took = at
  else all.push({ title, took: at })
}

/** The commands it left running or ran in the background, by its own task list; helpers and what they ran left out. */
export function jobsOf(tasks: BgTask[] | undefined, since: string, was: RunJob[] = []): RunJob[] | undefined {
  const now = (tasks ?? [])
    .filter((t) => t.kind !== 'agent' && !t.parent && t.at >= since)
    .map((t): RunJob => {
      const end = t.endedAt ?? t.stoppedAt,
        old = was.find((j) => j.id === t.id)
      return {
        ...old,
        id: t.id,
        cmd: t.cmd.split('\n')[0].slice(0, 160),
        ended: t.stoppedAt ? 'stopped' : t.endedAt ? 'ended' : 'running',
        ...(end && old?.ms === undefined && { ms: Math.max(0, Date.parse(end) - Date.parse(t.at)) }),
      }
    })
  const ids = new Set(now.map((j) => j.id))
  const all = [...was.filter((j) => !j.id || !ids.has(j.id)), ...now].slice(-JOBS_MAX)
  return all.length ? all : undefined
}

/** What it put on the Board with this message, added once (a run's last message comes twice in its stream). `title`:
 *  the words a tour answers. */
export function showed(
  r: RunRecord,
  x: { tour?: TourStep[]; visuals?: { id: string; ref: string }[]; titles?: Map<string, string> },
  title: string,
  at: string,
): boolean {
  const all = (r.showed ??= []),
    n = all.length
  if (x.tour?.length) {
    const steps = JSON.stringify(x.tour)
    if (!all.some((s) => s.kind === 'tour' && JSON.stringify(s.steps) === steps))
      all.push({
        kind: 'tour',
        title: cutWords(title, 120),
        at,
        steps: x.tour,
        ...(x.visuals?.length && { visuals: x.visuals }),
      })
  }
  for (const v of x.visuals ?? [])
    if (!all.some((s) => s.kind === 'picture' && s.ref === v.ref))
      all.push({ kind: 'picture', title: cutWords(x.titles?.get(v.id) ?? title, 120), at, ref: v.ref })
  const added = all.length > n
  if (all.length > SHOWN_MAX) all.splice(0, all.length - SHOWN_MAX)
  if (!all.length) delete r.showed
  return added
}

/** From here on a conversation is too full to go on well: the next one starts from its summary. */
export const FULL = 0.9
export const fullness = (r: Pick<RunRecord, 'context'>): number | undefined =>
  r.context?.of ? Math.min(1, r.context.used / r.context.of) : undefined
/** The one way to go on with a run that ended: its own conversation while that has room and is still there, else a new
 *  one told what it left. None: nobody can be asked (it is no agent of a pull request or a ticket). */
export type Onward = { how: 'continue' | 'new'; full?: number; why?: 'full' | 'gone' }
export function onwardOf(r: RunRecord, there: boolean): Onward | undefined {
  if (!r.endedAt || !/^(pr|ticket):/.test(r.work ?? '') || !r.key || r.key.startsWith('plan:')) return undefined
  const full = fullness(r),
    at = full === undefined ? {} : { full }
  if (!r.session || !there) return { how: 'new', why: 'gone', ...at }
  return full !== undefined && full >= FULL ? { how: 'new', why: 'full', ...at } : { how: 'continue', ...at }
}
/** What a new agent is told of the one before it. */
export const summaryFor = (r: RunRecord): string =>
  [
    `An earlier agent worked on this (${r.task}, ${r.endedAt?.slice(0, 16).replace('T', ' ')}) and its conversation can't go on. You take its place, from what it left:`,
    r.asked?.text && `It was asked: ${cutWords(r.asked.text, 1200)}`,
    r.said && `It said last:\n${r.said}`,
    r.error && `It ended on: ${r.error}`,
    r.offered?.length &&
      `The ways on it offered:\n${r.offered.map((o) => `- ${o.title}${o.took ? ' (taken)' : ''}`).join('\n')}`,
    'Read the work as it is now before you act: it may have moved since. Then go on with what is left of it.',
  ]
    .filter(Boolean)
    .join('\n\n')
