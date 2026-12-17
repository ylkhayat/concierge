// A conductor's plan as data: typed steps, the pure rules that say which may start, and the Planner that writes one.
// Stage A ships only a deterministic planner (fakePlanner); a model-written planner is stage B and plugs in through
// `Planner` without the executor (conductor.ts) changing. Nothing here touches state, runs or the network.
//
// A step: { id, kind, args, after[], state, attempt, ... }. The kinds are the executor's tools, one existing server
// function each (see conductor.ts): the model never executes, it can only fill this list in.
//   start_run{ticket|pr, kind, repo?, machine?}  an exec run on a ticket, or a review/revise run on a PR
//   reply_to_run{step|run, text}                 words to a run's agent (never stops it)
//   drive_stack{pr}                              the stack's one agent drives it; the step WAITS on that run
//   restack{pr, trunk?}                          local rebase of a stack (the push is never part of it)
//   land{pr}                                     publish a stack: ALWAYS needs a button press
//   wait_for{what: run|ci|review, step?|pr?}     a condition re-checked on every tick, no call
//   ask_user{text}                               a question; the step waits for the answer
//   report{}                                     a closing note (stage A: the facts, no model)

export type StepKind =
  'start_run' | 'reply_to_run' | 'drive_stack' | 'restack' | 'land' | 'wait_for' | 'ask_user' | 'report'
export const KINDS: StepKind[] = [
  'start_run',
  'reply_to_run',
  'drive_stack',
  'restack',
  'land',
  'wait_for',
  'ask_user',
  'report',
]
export type StepState = 'pending' | 'running' | 'waiting' | 'blocked-needs-you' | 'done' | 'failed' | 'skipped'

/** Why a step waits for you: a press (land, another machine, someone else's PR, a post), a cap, or an answer. */
export type Needs = {
  kind: 'press' | 'machine' | 'cap' | 'ask'
  text: string
  /** set when the step waits on a decision (conductor.ts): the choices the server offers, one of which the press names */
  options?: string[]
}

export type Step = {
  id: string
  kind: StepKind
  args: Record<string, unknown>
  after: string[]
  state: StepState
  attempt: number // starts so far; the job key and the run's tag carry it
  runRef?: string // `exec:<id>` or `pr:<id>`: the run this step started (or adopted)
  waitingOn?: string // one line: "waiting on run 3f2a"
  needs?: Needs // set while the state is blocked-needs-you
  pressed?: boolean // the button was pressed for this step: it may run once (land: under a grant)
  result?: string // one line when it ended
  decisions?: number // model decisions applied to this step (at most MAX_AUTO_DECISIONS, then it needs you)
  deciding?: string // the event hash of a decision in flight: the step waits on it (job conductor.decide)
  decided?: string // the last event hash a decision was made for: never judged twice
}
/** What the model side did for a conductor, kept in the plan JSON (no migration): its cost counts against the conductor's cap. */
export type Ai = {
  planner?: 'model' | 'fallback' // who wrote the plan
  why?: string // one line, when the model's plan was not used
  usd: number // model calls' cost so far (plan, decisions, report)
  calls: number
  model?: import('./modelChoice.ts').Choice // the Advanced pick, kept for later calls
  report?: string
  reportBy?: 'model' | 'facts'
}
export type Plan = { steps: Step[]; ai?: Ai }
export type Targets = { tickets?: string[]; prs?: string[]; repo?: string }

export const TERMINAL: StepState[] = ['done', 'failed', 'skipped']
export const isTerminal = (s: Step) => TERMINAL.includes(s.state)
/** A step that calls something outside the tick (a job runs it); wait_for, ask_user and report are read inline. */
export const EFFECTFUL: StepKind[] = ['start_run', 'reply_to_run', 'drive_stack', 'restack', 'land']

/** One line for a step, for the checklist. */
export function label(s: Step): string {
  const a = s.args
  const who = String(a.ticket ?? a.pr ?? a.step ?? a.run ?? '')
  switch (s.kind) {
    case 'start_run':
      return `${a.kind === 'review' ? 'Review' : a.kind === 'revise' ? 'Revise' : 'Work on'} ${who}${a.machine ? ` on ${a.machine}` : ''}`
    case 'reply_to_run':
      return `Tell ${who}`
    case 'drive_stack':
      return `Drive the stack of ${who}`
    case 'restack':
      return `Restack ${who}`
    case 'land':
      return `Land ${who}`
    case 'wait_for':
      return `Wait for ${a.what ?? 'run'}${who ? ` of ${who}` : ''}`
    case 'ask_user':
      return String(a.text ?? 'Ask you')
    case 'report':
      return 'Report'
  }
}

/** The plan is well formed: known kinds, unique ids, `after` pointing at earlier-or-other steps with no cycle. A sentence when not. */
export function invalid(plan: unknown): string | undefined {
  const steps = (plan as Plan | undefined)?.steps
  if (!Array.isArray(steps) || !steps.length) return 'The plan has no steps'
  if (steps.length > 40) return 'The plan has more than 40 steps'
  const ids = new Set<string>()
  for (const s of steps) {
    if (!s || typeof s.id !== 'string' || !/^[\w-]{1,24}$/.test(s.id)) return 'A step has no valid id'
    if (ids.has(s.id)) return `Two steps are called ${s.id}`
    ids.add(s.id)
    if (!KINDS.includes(s.kind)) return `${s.id}: unknown step kind ${String(s.kind)}`
    if (!Array.isArray(s.after) || s.after.some((x) => typeof x !== 'string'))
      return `${s.id}: after must be a list of step ids`
    if (typeof s.args !== 'object' || s.args === null || Array.isArray(s.args)) return `${s.id}: args must be an object`
    if (s.kind === 'start_run' && !(typeof s.args.ticket === 'string' || typeof s.args.pr === 'string'))
      return `${s.id}: start_run needs a ticket or a pr`
    if (['drive_stack', 'restack', 'land'].includes(s.kind) && typeof s.args.pr !== 'string')
      return `${s.id}: ${s.kind} needs a pr`
    if (s.kind === 'reply_to_run' && (typeof s.args.text !== 'string' || !(s.args.step || s.args.run)))
      return `${s.id}: reply_to_run needs text and the step or run it tells`
  }
  for (const s of steps) {
    for (const d of s.after) if (!ids.has(d)) return `${s.id}: after names ${d}, which is not a step`
    for (const k of ['step'] as const) {
      const t = s.args[k]
      if (typeof t === 'string' && s.kind !== 'ask_user' && !ids.has(t))
        return `${s.id}: ${k} names ${t}, which is not a step`
    }
  }
  // no cycle: a step is reached only after its `after` are
  const seen = new Set<string>(),
    by = new Map(steps.map((s) => [s.id, s]))
  let grew = true
  while (grew && seen.size < steps.length) {
    grew = false
    for (const s of steps) if (!seen.has(s.id) && s.after.every((d) => seen.has(d))) (seen.add(s.id), (grew = true))
  }
  if (seen.size < steps.length)
    return `The steps wait on each other in a circle (${[...by.keys()].filter((k) => !seen.has(k)).join(', ')})`
  return undefined
}

/** A step as the planner or an editor writes it: only what it decides; the rest starts fresh. */
export type StepSpec = { id: string; kind: StepKind; args?: Record<string, unknown>; after?: string[] }
export const stepOf = (s: StepSpec): Step => ({
  id: s.id,
  kind: s.kind,
  args: s.args ?? {},
  after: s.after ?? [],
  state: 'pending',
  attempt: 0,
})

/**
 * What the plan says now: the steps that may start (pending, every `after` done or skipped; a `report` needs them only
 * to be over), and the steps to skip because something they follow failed or was skipped. Pure: the executor applies it.
 */
export function nextSteps(plan: Plan): { ready: Step[]; skip: { id: string; why: string }[] } {
  const by = new Map(plan.steps.map((s) => [s.id, s]))
  const ready: Step[] = [],
    skip: { id: string; why: string }[] = []
  for (const s of plan.steps) {
    if (s.state !== 'pending') continue
    const deps = s.after.map((d) => by.get(d)!).filter(Boolean)
    if (s.kind === 'report') {
      if (deps.every(isTerminal)) ready.push(s)
      continue
    }
    const bad = deps.find((d) => d.state === 'failed' || d.state === 'skipped')
    if (bad) skip.push({ id: s.id, why: `${bad.id} ${bad.state === 'failed' ? 'failed' : 'was skipped'}` })
    else if (deps.every((d) => d.state === 'done')) ready.push(s)
  }
  return { ready, skip }
}

/** The conductor's status from its steps (a stopped or paused one keeps its own). */
export function statusOf(plan: Plan): 'running' | 'waiting' | 'blocked' | 'done' | 'failed' {
  const st = plan.steps.map((s) => s.state)
  if (st.some((s) => s === 'blocked-needs-you')) return 'blocked'
  if (st.every((s) => s === 'done' || s === 'skipped' || s === 'failed'))
    return st.some((s) => s === 'failed') ? 'failed' : 'done'
  if (st.some((s) => s === 'running')) return 'running'
  if (st.some((s) => s === 'waiting')) return 'waiting'
  return 'running' // only steps that have not started: the next tick starts them
}

// --- the planner ---------------------------------------------------------------------------------------------------
/** Writes a plan for a goal. Stage A: fakePlanner (deterministic). Stage B: a model behind the same interface; the server validates what it returns (`invalid`). */
export interface Planner {
  plan(goal: string, targets: Targets): Promise<StepSpec[]> | StepSpec[]
}

/**
 * Deterministic, no model. "ship X" (tickets): start_run, wait_for it, report. A stack of PRs: drive_stack, wait for the
 * stack's run, land (a press), report. Other PRs: a review run each (the review queue), report. A goal with nothing
 * to work on is one ask_user.
 */
export const fakePlanner: Planner = {
  plan(goal, t) {
    const out: StepSpec[] = []
    const tickets = t.tickets ?? [],
      prs = t.prs ?? []
    let n = 0
    const id = () => `s${++n}`
    const stack = /\bstack\b/i.test(goal)
    for (const ticket of tickets) {
      const a = id(),
        b = id()
      out.push(
        { id: a, kind: 'start_run', args: { ticket, kind: 'work', ...(t.repo && { repo: t.repo }) } },
        { id: b, kind: 'wait_for', args: { what: 'run', step: a }, after: [a] },
      )
    }
    if (stack && prs.length) {
      const d = id(),
        w = id(),
        l = id()
      out.push(
        { id: d, kind: 'drive_stack', args: { pr: prs[0] } },
        { id: w, kind: 'wait_for', args: { what: 'run', step: d }, after: [d] },
        { id: l, kind: 'land', args: { pr: prs[0] }, after: [w] },
      )
    } else
      for (const pr of prs) {
        const a = id(),
          b = id()
        out.push(
          { id: a, kind: 'start_run', args: { pr, kind: 'review' } },
          { id: b, kind: 'wait_for', args: { what: 'run', step: a }, after: [a] },
        )
      }
    if (!out.length) out.push({ id: id(), kind: 'ask_user', args: { text: `What should this work on? ${goal}` } })
    out.push({ id: id(), kind: 'report', args: {}, after: out.map((s) => s.id).filter((x) => x !== undefined) })
    return out
  },
}
