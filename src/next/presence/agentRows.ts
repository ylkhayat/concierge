// The list of agents, as rows: each agent's domain and its task and how it stands, the ones that need you first
// (dev/overhaul/presence.md). Read from the front desk's ledger (shared/frontDesk.ts). Pure (agentRows.test.ts);
// shell/AgentList.tsx draws it.
import type { Journey } from '../../../shared/frontDesk.ts'
import { LOOK, type Phase } from './presence.ts'

/** How a journey stands, as a phase. The ledger knows four states; done and failed have no source yet. */
export const phaseOf = (j: Pick<Journey, 'state' | 'doing'>): Phase =>
  j.state === 'asks' ? 'asks' : j.state === 'queued' ? 'queued' : j.state === 'running' ? 'working' : 'gone'

/**
 * The part of the product an agent is in. The server's word when it gives one (`domain`); until it has a source, the
 * nearest thing the ledger knows: a pull request's repository, a ticket's team.
 */
export function domainOf(j: Pick<Journey, 'kind' | 'id' | 'domain'>): string {
  if (j.domain?.trim()) return j.domain.trim()
  if (j.kind === 'ticket') return /^([A-Za-z]+)-\d+/.exec(j.id)?.[1] ?? j.id
  return /([^/#]+)#\d+$/.exec(j.id)?.[1] ?? j.id
}

/** What it does there: the work's title, without the number the title may end with ("Pause a seat (PR #110)"). */
export function taskOf(j: Pick<Journey, 'title' | 'label'>): string {
  const t = (j.title ?? '').replace(/\s*\((?:PR\s*)?[#\w-]*\d+\)\s*$/, '').trim()
  return t || j.label
}

export type AgentRow = { key: string; domain: string; task: string; phase: Phase; words: string; journey: Journey }

// the ones that need you first (a question, then a failure, then an ending to read); the rest in the order they came
const RANK: Partial<Record<Phase, number>> = { asks: 0, failed: 1, done: 2 }

/** The rows, in order. A known target with no agent on it has no row. */
export function rowsOf(ledger: readonly Journey[]): AgentRow[] {
  return ledger
    .filter((j) => !!j.run && j.state !== 'idle')
    .map((j) => ({ j, phase: phaseOf(j) }))
    .sort(
      (a, b) =>
        (RANK[a.phase] ?? 9) - (RANK[b.phase] ?? 9) ||
        (a.j.since ?? '9').localeCompare(b.j.since ?? '9') ||
        a.j.key.localeCompare(b.j.key),
    )
    .map(({ j, phase }) => ({
      key: j.key,
      domain: domainOf(j),
      task: taskOf(j),
      phase,
      words: LOOK[phase].words,
      journey: j,
    }))
}

/** How many rows a place that is always on screen may hold: it shows who needs you, never every agent. */
export const NEED_ROWS = 3

/**
 * What a place that is always on screen says of the agents, at the same height for four agents or four hundred: the
 * few that need you (a question, a failure, an ending to read), how many more need you, and the rest as two counts.
 */
export function summaryOf(rows: readonly AgentRow[], cap = NEED_ROWS) {
  const need = rows.filter((r) => RANK[r.phase] !== undefined)
  const queued = rows.filter((r) => r.phase === 'queued').length
  return {
    need: need.slice(0, cap),
    more: Math.max(0, need.length - cap),
    needs: need.length,
    working: rows.length - need.length - queued,
    queued,
  }
}

/** The rest in a few words: "97 running · 2 queued" (nothing at work and nothing queued: none). */
export function restOf(s: Pick<ReturnType<typeof summaryOf>, 'working' | 'queued'>): string | undefined {
  const parts = [s.working ? `${s.working} running` : '', s.queued ? `${s.queued} queued` : ''].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

/** "1 held · 1 agent asks · 91 running · 4 queued": everything a place that is always on screen says of the agents, in
 *  one line. It counts agents, and names them once; "needs you" and "working" are the lists' words, of work, with
 *  numbers of their own. `held`: your words waiting at the front desk for you to say where they go. */
export function pulseOf(s: ReturnType<typeof summaryOf>, held = 0): string | undefined {
  const agents = [
    s.needs ? `${s.needs} ${s.needs === 1 ? 'asks' : 'ask'}` : '',
    s.working ? `${s.working} running` : '',
    s.queued ? `${s.queued} queued` : '',
  ].filter(Boolean)
  if (agents.length) agents[0] = agents[0].replace(/^(\d+)/, (n) => `${n} ${n === '1' ? 'agent' : 'agents'}`)
  const parts = [held ? `${held} held` : '', ...agents].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

/** The rows a few typed letters keep: every word typed is in the task, the domain or what it is doing (case ignored). */
export function findRows(rows: readonly AgentRow[], typed: string): AgentRow[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...rows]
  return rows.filter((r) => {
    const hay = `${r.task} ${r.domain} ${r.words} ${r.journey.doing ?? ''} ${r.journey.label}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** The live feed a journey's agent writes to (live.ts useFeed): a pull request's by its id, anything else by its run. */
export const feedOf = (j: Pick<Journey, 'kind' | 'id' | 'run'>): string | undefined =>
  j.kind === 'pr' ? j.id : (j.run ?? (j.kind === 'ticket' ? `ticket:${j.id}` : undefined))

/** What an agent is doing, as facts and counts (no prose): read from its feed, the newest part the page holds. */
export type Gauge = {
  /** the job of the round it is in, as the feed heads it: "Revise", "Review" */
  job?: string
  /** how many rounds it has gone, this one included (of the feed's part the page holds: `more` says there are older) */
  rounds: number
  more: boolean
  /** the skill it follows now (the last one it loaded this round); none: it works on its own */
  skill?: string
  /** every skill it loaded, with how many times, the most used first */
  skills: { name: string; times: number }[]
  /** this round: the steps it took (tool calls), and how many of them were refused */
  steps: number
  refused: number
  /** this round: how many times you spoke to it */
  steers: number
  /** its own plan as it stands: steps done of all, and the one it is on */
  plan?: { done: number; of: number; on?: string }
}
type FeedLine = {
  kind: string
  text: string
  tool?: string
  skill?: string
  earlier?: number
  todos?: { text: string; state: string }[]
}
const skillIn = (a: FeedLine): string | undefined =>
  a.skill ||
  (a.kind === 'tool' && a.tool === 'Skill' ? a.text.trim().replace(/^\//, '').split(/\s/)[0] : undefined) ||
  undefined

export function gaugeOf(feed: readonly FeedLine[]): Gauge {
  const g: Gauge = { rounds: 0, more: false, skills: [], steps: 0, refused: 0, steers: 0 }
  const times = new Map<string, number>()
  for (const a of feed) {
    if (a.earlier) g.more = true
    if (a.kind === 'section') {
      // a new round: what is counted by round starts again
      g.rounds++
      g.job = a.text
      g.skill = undefined
      g.plan = undefined
      g.steps = g.refused = g.steers = 0
      continue
    }
    const sk = skillIn(a)
    if (sk) {
      g.skill = sk
      times.set(sk, (times.get(sk) ?? 0) + 1)
    }
    if (a.todos?.length) {
      const on = a.todos.find((t) => t.state === 'in_progress')?.text
      g.plan = { done: a.todos.filter((t) => t.state === 'completed').length, of: a.todos.length, on }
    } else if (a.kind === 'tool' && !sk) g.steps++
    else if (a.kind === 'denied') g.refused++
    else if (a.kind === 'you') g.steers++
  }
  // (a feed that starts mid-round has no heading for it: that round counts)
  if (!g.rounds && feed.length) g.rounds = 1
  g.skills = [...times].map(([name, n]) => ({ name, times: n })).sort((a, b) => b.times - a.times)
  return g
}

/**
 * How long an agent has been as it is, in words that say which: a waiting agent has not "run" for hours, it has waited
 * for you that long (its time is counted from when its run ended). Coarse on purpose: a count of seconds beside a
 * waiting agent reads as a clock that runs.
 */
export function spanOf(phase: Phase, ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000)),
    h = Math.floor(m / 60),
    d = Math.floor(h / 24)
  const t = d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : m ? `${m}m` : 'just now'
  const lead =
    phase === 'asks' ? 'waiting for you' : phase === 'queued' ? 'queued' : phase === 'working' ? 'working' : ''
  if (!lead) return ''
  return t === 'just now' ? (phase === 'working' ? 'just started' : `${lead}, just now`) : `${lead} ${t}`
}
