// The conductor, as the page reads it: the pure parts (no React, no fetch), tested on their own (model.test.ts). What the
// server sends is `ConductorView` (server/routes/conductor.ts has the contract); this file says how a step is drawn, what its
// one button is and what that button sends, which run a step opens, how a goal's words become targets, how a plan is edited
// (only what the server would accept), which conductor the card shows, and the lines the dock's agent-watch strip can use.
//
// What stage B adds later (`planner`, `report`, a note per step) is read if it is there and never required.
import type { ConductorView, StepView } from '../../../server/conductor.ts'

export type Needs = StepView['needs'] & { options?: string[] } // (stage B: a failed step the model may not judge offers its ways on)
export type Step = Omit<StepView, 'needs'> & { needs?: Needs; note?: unknown; decision?: unknown }
export type View = Omit<ConductorView, 'steps'> & {
  steps: Step[]
  planner?: 'model' | 'fallback'
  report?: string
  plannerNote?: string
  modelUsd?: number
}
export type Caps = View['caps']
export type Spec = { id: string; kind: Step['kind']; args?: Record<string, unknown>; after?: string[] }

// ── how a step is drawn ─────────────────────────────────────────────────────────────────────────────────────────────────
export type Tone = 'pending' | 'running' | 'waiting' | 'needs' | 'done' | 'failed' | 'skipped'
export const toneOf = (s: Pick<Step, 'state'>): Tone => (s.state === 'blocked-needs-you' ? 'needs' : s.state)

/** The words at the right of a step's row: what it waits on, why it needs you, what came of it. Empty for one not started. */
export function sideOf(s: Step): string {
  switch (toneOf(s)) {
    case 'running':
      return s.waitingOn ?? 'now'
    case 'waiting':
      return s.waitingOn ?? 'waiting'
    case 'needs':
      return s.needs?.text ?? 'needs you'
    case 'done':
      return s.result ?? ''
    case 'failed':
      return s.result ?? 'failed'
    case 'skipped':
      return s.result ?? 'skipped'
    default:
      return ''
  }
}

/** A line the server (stage B) or the planner left about a step, if it left one. */
export const noteOf = (s: Step): string | undefined => {
  const n = [s.note, s.decision].find((x) => typeof x === 'string' && x.trim())
  return typeof n === 'string' ? n.trim() : undefined
}

export const progress = (c: Pick<View, 'steps'>) => ({
  done: c.steps.filter((s) => s.state === 'done' || s.state === 'skipped').length,
  total: c.steps.length,
})

const STATUS: Record<View['status'], string> = {
  draft: 'Draft',
  approved: 'Starting',
  running: 'Running',
  waiting: 'Waiting',
  blocked: 'Needs you',
  paused: 'Paused',
  stopping: 'Stopping',
  stopped: 'Stopped',
  done: 'Done',
  failed: 'Failed',
}
export const statusWord = (c: Pick<View, 'status'>) => STATUS[c.status] ?? c.status
export const LIVE_STATUS: readonly View['status'][] = ['approved', 'running', 'waiting', 'blocked', 'stopping']
export const isLive = (c: Pick<View, 'status'>) => LIVE_STATUS.includes(c.status)
/** Whether Stop everything still means something. */
export const stoppable = (c: Pick<View, 'status'>) => isLive(c) || c.status === 'paused'
export const finished = (c: Pick<View, 'status'>) =>
  c.status === 'done' || c.status === 'failed' || c.status === 'stopped'

const usd = (n: number) => `$${n.toFixed(2)}`
/** "$0.40 of $2.00 · 3 of 8 runs" (Advanced shows it; Basic says nothing of it until a cap blocks). */
export const capsLine = (k: Caps) => `${usd(k.spentUsd)} of ${usd(k.usd)} · ${k.runsStarted} of ${k.runs} runs`

// ── the one button of a step that needs you ──────────────────────────────────────────────────────────────────────────────
export type Press = { kind: 'press' | 'raise' | 'answer' | 'choose'; label: string; tip: string }
const OPTION: Record<string, string> = { retry: 'Retry', retry_large: 'Retry bigger', skip: 'Skip', stop: 'Stop' }
/** The ways a failed step offers (retry, retry_large, skip, stop), each as a small button's words; unknown ones are not drawn. */
export const optionsOf = (s: Step): { value: string; label: string }[] =>
  (s.needs?.options ?? []).filter((o) => o in OPTION).map((o) => ({ value: o, label: OPTION[o] }))
/** Which cap blocked it: the server's words name it ("blocked: cap (3 of 3 runs started)"). */
const runsBlocked = (s: Step) => /runs? started/i.test(s.needs?.text ?? '')
/** How much a raise adds: the cap again for money (at least $1), half again for runs (at least 2). */
export function raiseOf(s: Step, k: Caps): { raiseUsd: number } | { raiseRuns: number } {
  return runsBlocked(s)
    ? { raiseRuns: Math.max(2, Math.ceil(k.runs / 2)) }
    : { raiseUsd: Math.max(1, Math.round(k.usd)) }
}
/** The step's button, or none when it does not wait for you. */
export function pressOf(s: Step, k: Caps): Press | undefined {
  const n = s.needs
  if (toneOf(s) !== 'needs' || !n) return undefined
  if (optionsOf(s).length) return { kind: 'choose', label: 'Choose', tip: 'Say what to do with this step' }
  if (n.kind === 'ask') return { kind: 'answer', label: 'Answer', tip: 'Tell it, and it goes on' }
  if (n.kind === 'cap') {
    const r = raiseOf(s, k)
    const what = 'raiseRuns' in r ? `${r.raiseRuns} more runs` : `$${r.raiseUsd} more`
    return { kind: 'raise', label: 'Raise cap', tip: `Allow ${what}, and it goes on` }
  }
  if (n.kind === 'machine')
    return {
      kind: 'press',
      label: `Run on ${String(s.args.machine ?? 'that machine')}`,
      tip: 'The run starts on another machine',
    }
  if (s.kind === 'land')
    return { kind: 'press', label: 'Press to land', tip: 'Lands the stack: this is the one that leaves your machine' }
  return { kind: 'press', label: 'Run it', tip: 'It is not yours: this one run is your say' }
}
/** What the press route is sent: nothing for a press, the raise for a cap, the words for an answer. */
export function pressBody(s: Step, k: Caps, answer?: string, choose?: string): Record<string, unknown> {
  const p = pressOf(s, k)
  if (p?.kind === 'choose') return { choose }
  if (p?.kind === 'raise') return raiseOf(s, k)
  if (p?.kind === 'answer') return { answer: (answer ?? '').trim() }
  return {}
}

// ── which run a step opens ───────────────────────────────────────────────────────────────────────────────────────────────
export type Known = { prs: { id: string; title?: string }[]; tickets: { id: string; title?: string }[] }
export type Link = { kind: 'pr' | 'ticket'; id: string }
/** The place a step's run (or its ticket or PR) is on, through the dock's moves: only one that exists here. */
export function linkOf(s: Step, known: Known): Link | undefined {
  const pr = [
    s.run?.startsWith('pr:') ? s.run.slice(3) : undefined,
    typeof s.args.pr === 'string' ? s.args.pr : undefined,
  ]
  for (const id of pr) if (id && known.prs.some((p) => p.id === id)) return { kind: 'pr', id }
  const t = typeof s.args.ticket === 'string' ? s.args.ticket : undefined
  const hit = t && known.tickets.find((x) => x.id.toLowerCase() === t.toLowerCase())
  return hit ? { kind: 'ticket', id: hit.id } : undefined
}

// ── a goal's words, to what it is about ──────────────────────────────────────────────────────────────────────────────────
export type Targets = { tickets?: string[]; prs?: string[] }
const uniq = <T>(a: T[]) => [...new Set(a)]
/** The tickets and PRs a goal names that exist here ("ship AI-1659", "land #104", "review acme/app#104"). The rest is words. */
export function targetsOf(text: string, known: Known): Targets {
  const tickets: string[] = [],
    prs: string[] = []
  for (const m of text.matchAll(/\b[A-Za-z][A-Za-z0-9]{1,7}-\d{1,6}\b/g)) {
    const hit = known.tickets.find((t) => t.id.toLowerCase() === m[0].toLowerCase())
    if (hit) tickets.push(hit.id)
  }
  for (const m of text.matchAll(/\b[\w.-]+\/[\w.-]+#\d+\b/g)) {
    const hit = known.prs.find((p) => p.id.toLowerCase() === m[0].toLowerCase())
    if (hit) prs.push(hit.id)
  }
  for (const m of text.matchAll(/(?:^|[^\w/])(?:#|(?:pr|pull)\s+#?)(\d+)\b/gi)) {
    const hit = known.prs.filter((p) => p.id.endsWith(`#${m[1]}`))
    if (hit.length === 1) prs.push(hit[0].id)
  }
  return { ...(tickets.length && { tickets: uniq(tickets) }), ...(prs.length && { prs: uniq(prs) }) }
}
/** `/ship <ticket|pr>`: the goal and what it is about, or why it cannot be made. */
export function shipOf(arg: string, known: Known): { goal: string; targets: Targets } | { error: string } {
  const a = arg.trim()
  if (!a) return { error: 'Say what to ship, for example “/ship AI-1659” or “/ship #104”' }
  const targets = targetsOf(/^\d+$/.test(a) ? `#${a}` : a, known)
  return targets.tickets || targets.prs ? { goal: `Ship ${a}`, targets } : { error: `No ticket or PR “${a}” here` }
}
/** `/conductor <goal>`: the goal, or why not. */
export function goalOf(arg: string, known: Known): { goal: string; targets: Targets } | { error: string } {
  const goal = arg.trim()
  return goal
    ? { goal, targets: targetsOf(goal, known) }
    : { error: 'Say the goal after it, for example “/conductor review my queue”' }
}

// ── editing a plan (Advanced) ────────────────────────────────────────────────────────────────────────────────────────────
/** A step that has not started may change or go; one that has is frozen (the server says 409 'frozen'). */
export const editable = (s: Step) => s.state === 'pending'
export const specsOf = (steps: Step[]): Spec[] =>
  steps.map((s) => ({ id: s.id, kind: s.kind, args: s.args, after: s.after }))

/** Moves a step one place up or down among the ones that may move; none when it cannot. The order is how the list reads:
 *  what a step waits on is its `after`, never its place. */
export function move(steps: Step[], id: string, dir: -1 | 1): Step[] | undefined {
  const i = steps.findIndex((s) => s.id === id),
    j = i + dir
  if (i < 0 || j < 0 || j >= steps.length || !editable(steps[i]) || !editable(steps[j])) return undefined
  const out = steps.slice()
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}
/** Why a step may not be taken out, or nothing when it may. */
export function whyKept(steps: Step[], id: string): string | undefined {
  const s = steps.find((x) => x.id === id)
  if (!s) return 'No such step'
  if (!editable(s)) return 'It has started'
  if (steps.length < 2) return 'A plan keeps one step'
  const uses = steps.find((x) => x.id !== id && x.args.step === id)
  return uses ? `“${uses.label}” uses it` : undefined
}
/** The plan without a step: what waited on it waits on what it waited on. */
export function without(steps: Step[], id: string): Step[] | undefined {
  if (whyKept(steps, id)) return undefined
  const gone = steps.find((s) => s.id === id)!
  return steps
    .filter((s) => s.id !== id)
    .map((s) => (s.after.includes(id) ? { ...s, after: uniq([...s.after.filter((a) => a !== id), ...gone.after]) } : s))
}

/** The caps a person typed, as the route takes them, or what is wrong. */
export function capsBody(usdText: string, runsText: string): { usd: number; runs: number } | { error: string } {
  const u = Number(usdText.replace(',', '.')),
    r = Number(runsText)
  if (!Number.isFinite(u) || u < 0.1 || u > 500) return { error: 'Money: $0.10 to $500' }
  if (!Number.isInteger(r) || r < 1 || r > 100) return { error: 'Runs: 1 to 100' }
  return { usd: Math.round(u * 100) / 100, runs: r }
}

// ── the notes ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** What Stop everything did, in a line; what it could not undo is listed apart (`notUndone`). */
export function stoppedLine(c: Pick<View, 'stopped'>): string | undefined {
  const s = c.stopped
  if (!s) return undefined
  const n = s.cancelled.length
  const ended = n ? `${n} run${n === 1 ? '' : 's'} ended` : 'Nothing was running'
  return s.notUndone.length ? `${ended} · ${s.notUndone.length} can’t be undone` : ended
}

/** What an error from a write means for the page: a follower is read-only, Advanced hides the control, a stale step is read
 *  again, anything else is said where it happened. */
export type Refusal = 'follower' | 'advanced' | 'stale' | 'daily' | 'other'
export function refusalOf(e: unknown): Refusal {
  const code = (e as { code?: string } | undefined)?.code
  if (code === 'follower') return 'follower'
  if (code === 'advanced') return 'advanced'
  if (code === 'frozen' || code === 'state' || code === 'nothing-to-press' || code === 'unknown') return 'stale'
  if (code === 'daily') return 'daily'
  return 'other'
}
export const SAY: Record<Refusal, string | undefined> = {
  follower: 'Read-only here: another machine runs this',
  advanced: 'Plans and caps are edited in Advanced',
  stale: 'It moved on: showing it as it is now',
  daily: 'The daily budget is spent: raise it in Settings',
  other: undefined,
}

// ── which conductor the card shows ───────────────────────────────────────────────────────────────────────────────────────
/** The one on the card: the picked one, else the one that needs you, else one that runs, else a draft, else the newest.
 *  (The list is newest change first.) */
export function current(list: View[], picked?: string): View | undefined {
  return (
    list.find((c) => c.id === picked) ??
    list.find((c) => c.status === 'blocked') ??
    list.find(isLive) ??
    list.find((c) => c.status === 'draft') ??
    list[0]
  )
}

// ── for the agent-watch strip ────────────────────────────────────────────────────────────────────────────────────────────
export type WatchLine = {
  key: string
  text: string
  tone: 'run' | 'wait' | 'need'
  /** the conductor it belongs to, and the run it is about (a step's), to open through the dock's moves */
  conductor: string
  link?: Link
  at: number
}
const short = (s: string, n = 28) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** One line per live conductor (what it does now, or what it needs from you), and one per step that runs a run of its own.
 *  Pure: the strip decides where they go and how many. */
export function conductorWatchLines(list: View[], known: Known = { prs: [], tickets: [] }): WatchLine[] {
  const out: WatchLine[] = []
  for (const c of list) {
    if (!isLive(c)) continue
    const need = c.steps.find((s) => toneOf(s) === 'needs')
    out.push({
      key: `conductor:${c.id}`,
      text: `${short(c.goal)} · ${need?.needs?.text ?? c.line}`,
      tone: need ? 'need' : c.status === 'waiting' ? 'wait' : 'run',
      conductor: c.id,
      at: c.updated,
    })
    for (const s of c.steps)
      if (s.state === 'running' && s.run)
        out.push({
          key: `conductor:${c.id}:${s.id}`,
          text: s.label,
          tone: 'run',
          conductor: c.id,
          link: linkOf(s, known),
          at: c.updated,
        })
  }
  return out
}
