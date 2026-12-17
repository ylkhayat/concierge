// The conductor, stage A: a goal's plan as data, run by the server. No model here: a Planner (conductorPlan.ts, stage A has
// only the deterministic one) writes the steps, and this executor starts what is ready through the functions the app
// already has, never a new way to touch a run. Wiring to those functions is conductorWire.ts (`realDeps`); this file takes
// them as `Deps`, so the tests drive it with fakes and no agent.
//
// Jobs (jobs.ts, one active job per kind and key):
//   conductor.tick    key <cid>                     evaluate the plan: refresh what runs, start what is ready, re-run in a minute
//                                                    (and at once on a change: kick()). A pure function of the rows and the runs.
//   conductor.step    key <cid>:<step>:<attempt>    one effect: start a run, tell one, drive or restack a stack, land (pressed)
//   conductor.decide  key <cid>:<step>:<event hash> one bounded model call at a decision point (a run failed, CI red, a conflict
//                                                    after a restack): the model picks one of the options THIS file offers
//                                                    (retry, retry on the large model, skip, ask you, stop); anything else is
//                                                    'blocked: needs you'. At most two per step. Key <cid>:report:final writes
//                                                    the closing report. Both are absent without `Deps.model` (stage A behaviour).
//
// Consent (design s3, the owner's answers): `land` ALWAYS waits for a press, then runs under the publish gate's grant
// (withGrant, publish.ts); a step on another machine, a run on someone else's PR, a step that posts, and spend over the
// cap each wait for a press too ('blocked-needs-you'). Defaults: $2 and 6 runs per conductor (config conductorCapUsd,
// conductorMaxRuns), and the daily budget bounds it besides. Only the lease holder ticks (fleet.mayWrite()).
//
// Never twice: a step's job key carries its attempt; before any start the executor looks for a run tagged with
// (conductor, step, attempt) and adopts it, and writes the effects ledger (effects.ts onceIn) before the call. A job whose
// owner died is reclaimed by jobs.ts (at-least-once) and finds its run by the tag. Never on a PR Drive works on: a PR with
// a run going, or its stack's own agent, is waited for, checked before every step and again just before the call.
//
// The route contract the dock builds on is in routes/conductor.ts (the header).
import type { Jobs, Job } from './jobs.ts'
import type { Conductors, Conductor } from './conductors.ts'
import { LIVE } from './conductors.ts'
import { onceIn } from './effects.ts'
import { MAX_AUTO_DECISIONS, hashOf, type Model, type Option } from './conductorAsk.ts'
import type { Choice } from './modelChoice.ts'
import {
  EFFECTFUL,
  fakePlanner,
  invalid,
  isTerminal,
  label,
  nextSteps,
  statusOf,
  stepOf,
  type Ai,
  type Needs,
  type Planner,
  type Plan,
  type Step,
  type StepSpec,
  type Targets,
} from './conductorPlan.ts'

export const TICK = 'conductor.tick',
  STEP = 'conductor.step',
  DECIDE = 'conductor.decide'
export const DEFAULT_CAP_USD = 2,
  DEFAULT_MAX_RUNS = 6,
  MAX_ATTEMPTS = 3, // starts of one step (the first and two restarts)
  TICK_MS = 60_000

/** A run a conductor started: `exec:<run id>` (a ticket's or a stack's) or `pr:<pr id>` (a review or revise of a PR). */
export type RunRef = string
export type RunInfo = {
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'gone'
  costUsd: number
  machine?: string
  summary?: string // the run's own short last message, when it left one (a decision may read it, scrubbed)
}
export type PrInfo = {
  id: string
  mine: boolean
  repo: string
  busy: boolean // its own agent runs or waits, or a tool run holds it (drive.ts busyPr)
  driven: boolean // marked for Drive
  stackRun?: RunRef // the stack's own agent, while it works or waits (stackMoves.ts stackRunOf)
  chain: string[] // the stack's PR ids, bottom to top (just itself when it is no stack)
  ci?: 'green' | 'red' | 'pending'
  reviewed: boolean
}
export type Tag = { conductor: string; step: string; attempt: number }

/** What the executor calls. conductorWire.ts binds each to the function the app has; tests pass fakes. */
export type Deps = {
  jobs: Jobs
  table: Conductors
  ledger: Record<string, string> // state.effects
  saved(): void // the ledger was written: save it
  mayWrite(): boolean // fleet.mayWrite(): only the lease holder ticks
  machine(): string
  now(): number
  level(): 'basic' | 'advanced'
  defaults(): { capUsd: number; maxRuns: number }
  overBudget(): boolean // the daily budget is spent
  run(ref: RunRef): RunInfo
  tagged(t: Tag): RunRef | undefined // a run carrying this conductor, step and attempt (adopt-by-tag)
  ticketBusy(id: string): boolean
  pr(id: string): PrInfo | undefined
  repoOf(ticket: string, targets: Targets): string | undefined
  startExec(ids: string[], repo: string, tag: Tag, said: string, o?: { large?: boolean }): RunRef | undefined // enqueueExec; large: the big model
  startPr(pr: string, kind: 'review' | 'revise', tag: Tag): RunRef | undefined // enqueue
  place(ref: RunRef, machine: string): void // where it should run (best effort: machines.ts decides)
  tell(ref: RunRef, text: string): 'now' | 'after' | 'queued' | 'idle'
  driveStack(pr: string, tag: Tag): Promise<RunRef | undefined> // the stack's agent; an existing one is the answer
  restack(prs: string[], repo: string): Promise<string> // local rebase, no push; throws when it fails
  land(prs: string[], repo: string): Promise<{ ok: boolean; why?: string }> // landStack; called inside the grant
  grant<T>(what: string, fn: () => T, repo?: string): T // withGrant
  stop(ref: RunRef): 'stopped' | 'remote' | 'gone' // cancelExec/cancel, SIGTERM through the children registry
  note(ref: RunRef, text: string): void // the run's feed: "Started by the conductor: step 3"
  planner?: Planner
  /** stage B: the model's plan, decisions and report (conductorAsk.ts makeModel); absent, only fakePlanner and no decisions */
  model?: Model
  /** the report goes to the dock's feed (alerts.ts); never to GitHub or Linear */
  feed?(c: Conductor, text: string): void
}
const DECIDABLE: Step['kind'][] = ['start_run', 'drive_stack', 'restack', 'wait_for']
export type PlannedBy = { steps: StepSpec[]; ai: Ai }

export class ConductorError extends Error {
  readonly status: 400 | 403 | 404 | 409
  readonly code: string
  constructor(status: 400 | 403 | 404 | 409, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const usd = (x: number) => `$${(Math.round(x * 100) / 100).toFixed(2)}`
const prOf = (s: Step) => String(s.args.pr ?? '')

export class Engine {
  private d: Deps
  private going = false
  constructor(deps: Deps) {
    this.d = deps
  }
  private need(c: Conductor | undefined): Conductor {
    if (!c) throw new ConductorError(404, 'unknown', 'No such conductor')
    return c
  }
  private holder() {
    if (!this.d.mayWrite()) throw new ConductorError(409, 'follower', 'Another machine holds the lease: do this there')
  }

  // --- making and approving -------------------------------------------------------------------------------------------
  /** A conductor for a goal: the planner writes the steps, the server checks them. It waits for approval ('draft'), unless `approve`. */
  /** The plan for a goal: the model's when it can write one, else the deterministic planner's, and which ran. Writes nothing. */
  async plan(goal: string, targets: Targets, o: { pick?: Choice; capUsd?: number } = {}): Promise<PlannedBy> {
    const m = this.d.model
    if (m) {
      const r = await m.plan(goal, targets, {
        pick: this.d.level() === 'advanced' ? o.pick : undefined,
        capUsd: o.capUsd ?? this.d.defaults().capUsd,
      })
      if (r.ok)
        return {
          steps: r.steps,
          ai: {
            planner: 'model',
            usd: r.usd,
            calls: r.cached || !r.usd ? 0 : 1,
            ...(o.pick && this.d.level() === 'advanced' && { model: o.pick }),
          },
        }
      return {
        steps: await (this.d.planner ?? fakePlanner).plan(goal, targets),
        ai: { planner: 'fallback', why: r.message, usd: r.usd, calls: r.usd ? 1 : 0 },
      }
    }
    return {
      steps: await (this.d.planner ?? fakePlanner).plan(goal, targets),
      ai: { planner: 'fallback', why: 'No model is wired here', usd: 0, calls: 0 },
    }
  }
  /** A conductor for a goal: the planner writes the steps, the server checks them. It waits for approval ('draft'), unless `approve`. */
  async create(o: {
    goal: string
    targets: Targets
    caps?: { usd?: number; runs?: number }
    approve?: boolean
    model?: Choice // Advanced: the pick for the model's calls (Basic ignores it)
    steps?: StepSpec[] // a plan given (a test, a dev tool): checked like any other
  }): Promise<Conductor> {
    this.holder()
    const goal = o.goal.trim()
    if (!goal) throw new ConductorError(400, 'invalid', 'A goal is needed')
    let specs = o.steps,
      ai: Ai | undefined
    if (!specs) ({ steps: specs, ai } = await this.plan(goal, o.targets, { pick: o.model, capUsd: o.caps?.usd }))
    const plan: Plan = { steps: specs.map(stepOf), ...(ai && { ai }) }
    const bad = invalid(plan)
    if (bad) throw new ConductorError(400, 'invalid-plan', bad)
    const def = this.d.defaults()
    const c = this.d.table.create({
      goal,
      targets: o.targets,
      status: 'draft',
      plan,
      budgetUsd: o.caps?.usd ?? def.capUsd,
      maxRuns: o.caps?.runs ?? def.maxRuns,
      ownerMachine: this.d.machine(),
      level: this.d.level(),
    })
    return o.approve ? this.approve(c.id) : c
  }
  approve(id: string): Conductor {
    this.holder()
    const c = this.need(this.d.table.get(id))
    if (c.status !== 'draft') throw new ConductorError(409, 'state', `It is ${c.status}, not a draft`)
    const r = this.d.table.update(id, (x) => {
      x.status = 'approved'
      x.ownerMachine = this.d.machine()
    })!
    this.d.jobs.enqueue(TICK, id, { cid: id })
    return r
  }

  // --- the loop ---------------------------------------------------------------------------------------------------------
  /** At a start: what this machine held when the process before it stopped is run again (a step is at-least-once), and every live conductor has its tick. */
  start() {
    this.d.jobs.recover([TICK, STEP, DECIDE])
    for (const c of this.d.table.list({ live: true })) this.d.jobs.enqueue(TICK, c.id, { cid: c.id })
    // a conductor that ended while the process went down still gets its report (the key makes it once)
    for (const c of this.d.table.list({ limit: 20 })) this.reportDue(c)
  }
  private reportDue(c: Conductor) {
    if (!this.d.model || (c.status !== 'done' && c.status !== 'failed') || c.plan.ai?.report) return
    this.d.jobs.enqueue(DECIDE, `${c.id}:report:final`, { cid: c.id, step: 'report', hash: 'final' })
  }
  /** Something changed (a run ended, a PR moved): the ticks that wait for their time are due now. */
  kick(id?: string) {
    for (const c of id ? [this.d.table.get(id)] : this.d.table.list({ live: true }))
      if (c && LIVE.includes(c.status)) this.d.jobs.expedite(TICK, c.id)
  }
  /** Claim what is due and do it, a few rounds (a tick starts steps, whose jobs are due at once). Only on the lease holder. */
  async processDue(): Promise<number> {
    if (!this.d.mayWrite() || this.going) return 0
    this.going = true
    let n = 0
    try {
      for (let round = 0; round < 6; round++) {
        const got = this.d.jobs.claim({ kinds: [TICK, STEP, DECIDE], limit: 10 })
        if (!got.length) break
        for (const j of got) {
          n++
          try {
            await this.handle(j)
          } catch (e) {
            this.d.jobs.fail(j.id, (e as Error).message)
          }
        }
      }
    } finally {
      this.going = false
    }
    return n
  }
  private async handle(j: Job) {
    if (j.kind === TICK) {
      const live = this.tick(j.key)
      if (live) this.d.jobs.defer(j.id, TICK_MS)
      else this.d.jobs.complete(j.id)
    } else if (j.kind === STEP) {
      await this.runStep(j)
      this.d.jobs.complete(j.id)
      this.d.jobs.expedite(TICK, j.key.split(':')[0])
    } else {
      await this.decideJob(j)
      this.d.jobs.complete(j.id)
    }
  }

  // --- the tick ---------------------------------------------------------------------------------------------------------
  /** Re-evaluate one conductor. Synchronous and safe to run again. Returns whether it goes on ticking. */
  tick(id: string): boolean {
    const c0 = this.d.table.get(id)
    if (!c0 || !LIVE.includes(c0.status)) return false
    const spent = (c: Conductor) => c.runs.reduce((n, r) => n + this.d.run(r).costUsd, 0) + (c.plan.ai?.usd ?? 0) // the model's calls count too
    const c = this.d.table.update(id, (c) => {
      c.spentUsd = spent(c)
      for (let pass = 0; pass < 6; pass++) if (!this.pass(c)) break
      c.spentUsd = spent(c)
      const st = statusOf(c.plan)
      c.status = st
      c.note = this.noteOf(c)
    })!
    this.reportDue(c)
    return LIVE.includes(c.status)
  }
  private noteOf(c: Conductor): string | undefined {
    const b = c.plan.steps.find((s) => s.state === 'blocked-needs-you')
    if (b?.needs) return b.needs.kind === 'cap' ? b.needs.text : `needs you: ${b.needs.text}`
    const w = c.plan.steps.find((s) => s.state === 'waiting')
    return w?.waitingOn
  }
  /** One pass over the steps; true when something changed (another pass may then find more ready). */
  private pass(c: Conductor): boolean {
    let moved = false
    const set = (s: Step, state: Step['state'], f: Partial<Step> = {}) => {
      if (s.state !== state) moved = true
      Object.assign(s, f, { state })
    }
    // 1. what already runs or waits
    for (const s of c.plan.steps) {
      if (s.deciding) {
        // a decision is in flight for it: nothing else touches the step; its job again, same key, if it is gone
        const key = `${c.id}:${s.id}:${s.deciding}`,
          j = this.d.jobs.byKey(DECIDE, key)
        if (!j || j.state === 'failed') this.d.jobs.enqueue(DECIDE, key, { cid: c.id, step: s.id, hash: s.deciding })
        continue
      }
      if (s.state === 'waiting' && EFFECTFUL.includes(s.kind) && !s.runRef) set(s, 'pending') // gated again below
      if (s.state === 'waiting' && s.runRef && s.kind === 'drive_stack') {
        const r = this.d.run(s.runRef)
        if (r.state === 'done') set(s, 'done', { waitingOn: undefined, result: 'the stack run ended' })
        else if (r.state === 'failed' || r.state === 'cancelled' || r.state === 'gone')
          set(s, 'failed', {
            waitingOn: undefined,
            result: `the stack run ${r.state === 'gone' ? 'is gone' : r.state}`,
          })
      }
      if (s.state === 'running' && EFFECTFUL.includes(s.kind)) {
        // a step the tick made ready whose job is gone (a crash between the row and the job): its job again, same key
        const key = `${c.id}:${s.id}:${s.attempt}`
        const j = this.d.jobs.byKey(STEP, key)
        if (!j || j.state === 'done' || j.state === 'failed') {
          if (j?.state === 'failed') set(s, 'failed', { result: j.error ?? 'its job failed' })
          else if (!s.runRef) this.d.jobs.enqueue(STEP, key, { cid: c.id, step: s.id, attempt: s.attempt })
        }
      }
    }
    // 1b. a step that failed where judgment helps goes to a decision (the model picks among options this file offers)
    if (this.d.model)
      for (const s of c.plan.steps) {
        if (s.state !== 'failed' || !DECIDABLE.includes(s.kind)) continue
        const hash = this.eventOf(c, s)
        if (s.decided === hash) continue
        const options = this.optionsOf(c, s)
        const room = c.budgetUsd - c.spentUsd
        if ((s.decisions ?? 0) >= MAX_AUTO_DECISIONS || room <= 0.0001 || this.d.overBudget()) {
          const why =
            (s.decisions ?? 0) >= MAX_AUTO_DECISIONS
              ? 'it needs you after two automatic decisions'
              : 'the model may not be asked now (cap or budget)'
          set(s, 'blocked-needs-you', {
            decided: hash,
            needs: { kind: 'ask', text: `${label(s)}: ${s.result ?? 'did not work'}; ${why}`, options },
          })
          continue
        }
        set(s, 'waiting', { deciding: hash, waitingOn: 'deciding what to do next' })
        this.d.jobs.enqueue(DECIDE, `${c.id}:${s.id}:${hash}`, { cid: c.id, step: s.id, hash })
      }
    // 2. the plan: what is skipped, what may start
    const { ready, skip } = nextSteps(c.plan)
    for (const k of skip)
      set(
        c.plan.steps.find((s) => s.id === k.id)!,
        'skipped',
        { result: `after ${k.why}` },
      )
    let reserved = c.plan.steps.filter(
      (s) => s.state === 'running' && !s.runRef && (s.kind === 'start_run' || s.kind === 'drive_stack'),
    ).length
    for (const s of [
      ...ready,
      ...c.plan.steps.filter((x) => x.state === 'waiting' && x.kind === 'wait_for' && !x.deciding),
    ]) {
      if (s.kind === 'wait_for') this.waitFor(c, s, set)
      else if (s.kind === 'ask_user') {
        set(s, 'blocked-needs-you', { needs: { kind: 'ask', text: String(s.args.text ?? 'A question for you') } })
      } else if (s.kind === 'report') set(s, 'done', { result: this.report(c) })
      else {
        const g = this.gate(c, s, reserved)
        if (g.ok) {
          if (s.attempt >= MAX_ATTEMPTS) {
            set(s, 'failed', { result: `it was started ${s.attempt} times and did not hold` })
            continue
          }
          if (s.kind === 'start_run' || s.kind === 'drive_stack') reserved++
          s.attempt++
          set(s, 'running', { waitingOn: undefined, needs: undefined })
          this.d.jobs.enqueue(STEP, `${c.id}:${s.id}:${s.attempt}`, { cid: c.id, step: s.id, attempt: s.attempt })
        } else set(s, g.to, { waitingOn: g.to === 'waiting' ? g.text : undefined, needs: g.needs })
      }
    }
    return moved
  }
  private report(c: Conductor): string {
    const n = (st: Step['state']) => c.plan.steps.filter((s) => s.state === st && s.kind !== 'report').length
    const bits = [
      `${n('done')} done`,
      n('failed') && `${n('failed')} failed`,
      n('skipped') && `${n('skipped')} skipped`,
    ]
    return `${bits.filter(Boolean).join(', ')}; ${c.runs.length} run${c.runs.length === 1 ? '' : 's'}, ${usd(c.spentUsd)} spent`
  }
  private waitFor(c: Conductor, s: Step, set: (s: Step, st: Step['state'], f?: Partial<Step>) => void) {
    const what = String(s.args.what ?? 'run')
    if (what === 'run') {
      const t = c.plan.steps.find((x) => x.id === s.args.step)
      if (!t) return set(s, 'failed', { result: 'no step to wait for' })
      if (t.state === 'failed' || t.state === 'skipped') return set(s, 'failed', { result: `${t.id} ${t.state}` })
      if (!t.runRef) return set(s, 'waiting', { waitingOn: `waiting for ${t.id} to start` })
      const r = this.d.run(t.runRef)
      if (r.state === 'done') return set(s, 'done', { waitingOn: undefined, result: 'the run ended' })
      if (r.state === 'failed' || r.state === 'cancelled' || r.state === 'gone')
        return set(s, 'failed', { waitingOn: undefined, result: `the run ${r.state === 'gone' ? 'is gone' : r.state}` })
      return set(s, 'waiting', { waitingOn: `waiting on run ${t.runRef.split(':')[1]}` })
    }
    const p = this.d.pr(prOf(s))
    if (!p) return set(s, 'failed', { result: `no PR ${prOf(s)}` })
    if (what === 'ci') {
      if (p.ci === 'green') return set(s, 'done', { waitingOn: undefined, result: 'CI passed' })
      if (p.ci === 'red') return set(s, 'failed', { waitingOn: undefined, result: 'CI failed' })
      return set(s, 'waiting', { waitingOn: `waiting on CI of ${p.id}` })
    }
    if (p.reviewed) return set(s, 'done', { waitingOn: undefined, result: 'reviewed' })
    return set(s, 'waiting', { waitingOn: `waiting on the review of ${p.id}` })
  }

  // --- decision points ---------------------------------------------------------------------------------------------------
  /** The step whose start a failure is about: the one itself, or the run step a wait_for waits on. CI and review waits have none. */
  private targetOf(c: Conductor, s: Step): Step | undefined {
    if (s.kind === 'wait_for' && (s.args.what ?? 'run') === 'run') {
      const t = c.plan.steps.find((x) => x.id === s.args.step)
      return t && EFFECTFUL.includes(t.kind) ? t : undefined
    }
    return EFFECTFUL.includes(s.kind) ? s : undefined
  }
  /** One event, one hash: the step, the start it is about, and what it said. A new attempt is a new event. */
  private eventOf(c: Conductor, s: Step): string {
    return hashOf(`${s.id}|${this.targetOf(c, s)?.attempt ?? 0}|${s.result ?? ''}`, 10)
  }
  /** The choices the SERVER offers for a failed step; the model picks one, and nothing else is a choice. */
  private optionsOf(c: Conductor, s: Step): Option[] {
    const t = this.targetOf(c, s),
      out: Option[] = []
    if (t && t.attempt < MAX_ATTEMPTS && (t.kind === 'restack' || c.runs.length < c.maxRuns)) {
      out.push('retry')
      if (t.kind === 'start_run' && typeof t.args.ticket === 'string' && t.args.large !== true) out.push('retry_large')
    }
    return [...out, 'skip', 'ask_user', 'stop']
  }
  /** Do a choice on the fresh row (the model's or yours): the one place a decision changes a step. */
  private applyChoice(c: Conductor, s: Step, choice: string, reason: string, options: string[]) {
    const t = this.targetOf(c, s)
    const clear = { deciding: undefined, needs: undefined, waitingOn: undefined }
    if ((choice === 'retry' || choice === 'retry_large') && t) {
      Object.assign(t, { state: 'pending', runRef: undefined, result: undefined, ...clear })
      if (choice === 'retry_large') t.args = { ...t.args, large: true }
      if (t !== s) Object.assign(s, { state: 'pending', result: undefined, ...clear })
    } else if (choice === 'skip')
      Object.assign(s, { state: 'skipped', result: `skipped${reason ? `: ${reason}` : ''}`, ...clear })
    else if (choice === 'stop') {
      Object.assign(s, {
        state: 'failed',
        result: `${s.result ?? 'failed'}; stopped${reason ? `: ${reason}` : ''}`.slice(0, 300),
        ...clear,
      })
      s.decided = this.eventOf(c, s) // the failure is final: it is not judged again under its new words
    } else
      Object.assign(s, {
        state: 'blocked-needs-you',
        deciding: undefined,
        waitingOn: undefined,
        needs: {
          kind: 'ask',
          text: `${label(s)}: ${reason || s.result || 'needs you'}`,
          options: options.filter((o) => o !== 'ask_user'),
        },
      })
  }
  /** The decide job: one model call at a decision point (or the closing report); the answer is checked here, never trusted. */
  private async decideJob(j: Job) {
    const { cid, step: sid, hash } = j.payload as { cid: string; step: string; hash: string }
    if (sid === 'report') return this.writeReport(cid)
    const c = this.d.table.get(cid)
    const s = c?.plan.steps.find((x) => x.id === sid)
    // stale: stopped, replanned, or already decided (a restart ran this job again): nothing to do, nothing to pay
    if (!c || !s || !LIVE.includes(c.status) || s.deciding !== hash) return
    const options = this.optionsOf(c, s)
    const t = this.targetOf(c, s)
    const r = this.d.model
      ? await this.d.model.decide({
          goal: c.goal,
          step: { id: s.id, label: label(s), kind: s.kind, ...(s.result && { result: s.result }) },
          event: s.kind === 'wait_for' && s.args.what === 'ci' ? 'CI failed' : (s.result ?? 'it failed'),
          ...(t?.runRef && this.d.run(t.runRef).summary && { summary: this.d.run(t.runRef).summary }),
          options,
          leftUsd: c.budgetUsd - c.spentUsd,
          pick: c.plan.ai?.model,
        })
      : ({ ok: false, message: 'No model is wired here', usd: 0 } as const)
    this.d.table.update(cid, (x) => {
      x.plan.ai = {
        ...x.plan.ai,
        usd: (x.plan.ai?.usd ?? 0) + r.usd,
        calls: (x.plan.ai?.calls ?? 0) + (r.usd > 0 ? 1 : 0),
      }
      x.spentUsd += r.usd
      const y = x.plan.steps.find((q) => q.id === sid)
      if (!y || y.deciding !== hash) return // replanned meanwhile: the money is counted, the answer is not used
      const now = this.optionsOf(x, y)
      y.decided = hash
      y.decisions = (y.decisions ?? 0) + 1
      if (r.ok && now.includes(r.choice)) this.applyChoice(x, y, r.choice, r.reason, now)
      else
        Object.assign(y, {
          state: 'blocked-needs-you',
          deciding: undefined,
          waitingOn: undefined,
          needs: {
            kind: 'ask',
            text: `${label(y)}: ${r.ok ? 'the model chose something not on offer' : r.message}`,
            options: now,
          },
        })
    })
    this.kick(cid)
  }
  /** The closing report: the model's words when it can, else the facts line; posted to the feed once, never to GitHub or Linear. */
  private async writeReport(cid: string) {
    const c = this.d.table.get(cid)
    if (!c || (c.status !== 'done' && c.status !== 'failed') || c.plan.ai?.report) return
    const facts = this.report(c)
    const r = this.d.model
      ? await this.d.model.report({
          goal: c.goal,
          status: c.status,
          steps: c.plan.steps
            .filter((x) => x.kind !== 'report')
            .map((x) => ({ label: label(x), state: x.state, ...(x.result && { result: x.result }) })),
          runs: c.runs.length,
          spentUsd: c.spentUsd,
          leftUsd: c.budgetUsd - c.spentUsd,
          pick: c.plan.ai?.model,
        })
      : undefined
    const text = r?.ok ? r.text : facts
    let wrote = false
    const w = this.d.table.update(cid, (x) => {
      if (x.plan.ai?.report) return false
      wrote = true
      x.plan.ai = {
        ...x.plan.ai,
        usd: (x.plan.ai?.usd ?? 0) + (r?.usd ?? 0),
        calls: (x.plan.ai?.calls ?? 0) + (r && r.usd > 0 ? 1 : 0),
        report: text,
        reportBy: r?.ok ? 'model' : 'facts',
      }
      x.spentUsd += r?.usd ?? 0
    })
    if (wrote && w) this.d.feed?.(w, text)
  }

  /** May this step start now? Caps, who is busy, and what needs a press, in that order of cheapness. Called by the tick and again by the job. */
  private gate(
    c: Conductor,
    s: Step,
    reserved: number,
  ): { ok: true } | { ok: false; to: 'waiting' | 'blocked-needs-you'; text: string; needs?: Needs } {
    const wait = (text: string) => ({ ok: false as const, to: 'waiting' as const, text })
    const block = (needs: Needs) => ({ ok: false as const, to: 'blocked-needs-you' as const, text: needs.text, needs })
    const prs = (): PrInfo[] => {
      const p = this.d.pr(prOf(s))
      return p ? p.chain.map((id) => this.d.pr(id)).filter((x): x is PrInfo => !!x) : []
    }
    const startsRun = s.kind === 'start_run' || s.kind === 'drive_stack'
    if (startsRun) {
      if (c.spentUsd >= c.budgetUsd)
        return block({ kind: 'cap', text: `blocked: cap (${usd(c.spentUsd)} of ${usd(c.budgetUsd)} spent)` })
      if (c.runs.length + reserved >= c.maxRuns)
        return block({ kind: 'cap', text: `blocked: cap (${c.runs.length} of ${c.maxRuns} runs started)` })
      if (this.d.overBudget()) return block({ kind: 'cap', text: 'blocked: cap (the daily budget is spent)' })
    }
    switch (s.kind) {
      case 'start_run': {
        if (typeof s.args.ticket === 'string') {
          if (this.d.ticketBusy(s.args.ticket)) return wait(`${s.args.ticket} has a run going`)
        } else {
          const p = this.d.pr(prOf(s))
          if (!p) return { ok: false, to: 'waiting', text: `no PR ${prOf(s)} yet` }
          if (p.busy || p.driven || p.stackRun) return wait(`${p.id} is being worked on`)
          if (!p.mine && !s.pressed) return block({ kind: 'press', text: `run on ${p.id}, which is not yours` })
        }
        const m = typeof s.args.machine === 'string' ? s.args.machine : undefined
        if (m && m !== this.d.machine() && !s.pressed) return block({ kind: 'machine', text: `run on ${m}` })
        if (s.args.post === true && !s.pressed) return block({ kind: 'press', text: `post from ${label(s)}` })
        return { ok: true }
      }
      case 'drive_stack': {
        const ps = prs()
        if (!ps.length) return wait(`no PR ${prOf(s)} yet`)
        // the stack's agent is already on it: adopted by tag in the job, or someone else's (then waited for, never doubled)
        if (ps.some((p) => p.busy || p.driven) && !ps.some((p) => p.stackRun))
          return wait(`${prOf(s)} has an agent at work`)
        return { ok: true }
      }
      case 'restack':
      case 'land': {
        const ps = prs()
        if (!ps.length) return wait(`no PR ${prOf(s)} yet`)
        if (ps.some((p) => p.busy || p.driven || p.stackRun)) return wait(`${prOf(s)} is being worked on`)
        if (s.kind === 'land' && !s.pressed) return block({ kind: 'press', text: `land ${prOf(s)}` })
        return { ok: true }
      }
      default: // reply_to_run: words to our own run; nothing else works on it
        return { ok: true }
    }
  }

  // --- one effect -------------------------------------------------------------------------------------------------------
  private async runStep(j: Job) {
    const { cid, step: sid, attempt } = j.payload as { cid: string; step: string; attempt: number }
    const c = this.d.table.get(cid)
    const s = c?.plan.steps.find((x) => x.id === sid)
    // stale (the plan moved on, it was stopped, a newer attempt owns it): nothing to do
    if (!c || !s || s.state !== 'running' || s.attempt !== attempt || !LIVE.includes(c.status)) return
    const tag: Tag = { conductor: cid, step: sid, attempt }
    const finish = (f: Partial<Step> & { state: Step['state'] }, run?: RunRef) => this.finish(cid, sid, attempt, f, run)
    const back = (state: 'waiting' | 'blocked-needs-you', text: string, needs?: Needs) =>
      finish({
        state,
        attempt: attempt - 1,
        waitingOn: state === 'waiting' ? text : undefined,
        ...(needs && { needs }),
      })
    try {
      // adopt: a run already tagged (a restart, a reclaimed job) is this step's run, never a second one
      const adopted = this.d.tagged(tag)
      if (adopted && (s.kind === 'start_run' || s.kind === 'drive_stack'))
        return finish(
          s.kind === 'drive_stack'
            ? { state: 'waiting', waitingOn: `waiting on run ${adopted.split(':')[1]}` }
            : { state: 'done', result: `adopted ${adopted}` },
          adopted,
        )
      // re-checked at the last moment: Drive or anyone may have taken the PR, a cap may have been reached
      if (s.kind !== 'reply_to_run') {
        const g = this.gate(c, s, 0)
        if (!g.ok) return back(g.to, g.text, g.needs)
      }
      const key = `conductor:${cid}:${sid}:${attempt}`
      const first = onceIn(this.d.ledger, key)
      if (!first) return finish({ state: 'failed', result: 'the start could not be confirmed after a restart' })
      this.d.saved()
      const undo = () => {
        delete this.d.ledger[key]
        this.d.saved()
      }
      switch (s.kind) {
        case 'start_run': {
          let ref: RunRef | undefined
          if (typeof s.args.ticket === 'string') {
            const repo = String(s.args.repo ?? this.d.repoOf(s.args.ticket, c.targets) ?? '')
            if (!repo) {
              undo()
              return finish({ state: 'failed', result: `no repository for ${s.args.ticket}` })
            }
            ref = this.d.startExec([s.args.ticket], repo, tag, `Started by the conductor: ${c.goal}`, {
              large: s.args.large === true,
            })
          } else ref = this.d.startPr(prOf(s), s.args.kind === 'revise' ? 'revise' : 'review', tag)
          if (!ref) {
            undo()
            return back('waiting', 'it could not start yet (busy or off)')
          }
          const m = typeof s.args.machine === 'string' ? s.args.machine : undefined
          if (m && m !== this.d.machine()) this.d.place(ref, m)
          this.d.note(ref, `Started by the conductor: step ${sid}`)
          return finish({ state: 'done', result: `started ${ref}` }, ref)
        }
        case 'drive_stack': {
          const ref = await this.d.driveStack(prOf(s), tag)
          if (!ref) {
            undo()
            return back('waiting', 'the stack run could not start yet')
          }
          this.d.note(ref, `Started by the conductor: step ${sid}`)
          return finish({ state: 'waiting', waitingOn: `waiting on run ${ref.split(':')[1]}` }, ref)
        }
        case 'reply_to_run': {
          const t = c.plan.steps.find((x) => x.id === s.args.step)
          const ref = (t?.runRef ?? (typeof s.args.run === 'string' ? s.args.run : undefined)) as RunRef | undefined
          if (!ref) return finish({ state: 'failed', result: 'no run to tell' })
          const sent = this.d.tell(ref, String(s.args.text))
          if (sent === 'idle') return finish({ state: 'failed', result: 'the run is not live' })
          return finish({ state: 'done', result: `told it (${sent})` })
        }
        case 'restack': {
          const p = this.d.pr(prOf(s))!
          const out = await this.d.restack(p.chain, p.repo)
          return finish({ state: 'done', result: out.slice(0, 200) })
        }
        case 'land': {
          const p = this.d.pr(prOf(s))!
          // the press is the grant: it covers this one call chain, and the pressed flag is spent
          const r = await this.d.grant(`land ${prOf(s)} (conductor ${cid})`, () => this.d.land(p.chain, p.repo), p.repo)
          return finish({
            state: r.ok ? 'done' : 'failed',
            pressed: false,
            result: r.ok ? 'landed' : (r.why ?? 'the land did not finish'),
          })
        }
      }
    } catch (e) {
      finish({ state: 'failed', result: (e as Error).message.slice(0, 200) })
    }
  }
  /** Write a step's outcome on a fresh copy of the row. A conductor stopped meanwhile ends the run it just started. */
  private finish(cid: string, sid: string, attempt: number, f: Partial<Step> & { state: Step['state'] }, run?: RunRef) {
    let stoppedRun = false
    this.d.table.update(cid, (c) => {
      const s = c.plan.steps.find((x) => x.id === sid)
      if (!s || s.attempt !== attempt) return false // a newer attempt owns the step
      if (c.status === 'stopped' || c.status === 'stopping') {
        if (run) {
          stoppedRun = true
          c.stopped = { at: this.d.now(), cancelled: c.stopped?.cancelled ?? [], notUndone: c.stopped?.notUndone ?? [] }
        }
        if (run && !c.runs.includes(run)) c.runs.push(run)
        return
      }
      Object.assign(s, f)
      if (run) {
        s.runRef = run
        if (!c.runs.includes(run)) c.runs.push(run)
      }
    })
    if (stoppedRun && run) {
      const r = this.d.stop(run)
      this.d.table.update(cid, (c) => {
        const list = r === 'stopped' ? c.stopped!.cancelled : c.stopped!.notUndone
        list.push(r === 'stopped' ? run : `${run} could not be stopped here (${r})`)
      })
    }
  }

  // --- you -----------------------------------------------------------------------------------------------------------------
  /** The button on a step that needs you: press (land, another machine, someone else's PR, a post), raise the cap, or answer. */
  press(
    id: string,
    sid: string,
    b: { raiseUsd?: number; raiseRuns?: number; answer?: string; choose?: string } = {},
  ): Conductor {
    this.holder()
    const c0 = this.need(this.d.table.get(id))
    const s0 = c0.plan.steps.find((s) => s.id === sid)
    if (!s0) throw new ConductorError(404, 'unknown-step', 'No such step')
    if (s0.state !== 'blocked-needs-you' || !s0.needs)
      throw new ConductorError(409, 'nothing-to-press', 'That step is not waiting for you')
    if (!LIVE.includes(c0.status)) throw new ConductorError(409, 'state', `It is ${c0.status}`)
    const k = s0.needs.kind
    if (k === 'cap') {
      if (!(b.raiseUsd && b.raiseUsd > 0) && !(b.raiseRuns && b.raiseRuns > 0))
        throw new ConductorError(400, 'raise', 'Say how much to raise: raiseUsd or raiseRuns')
      if (this.d.overBudget())
        throw new ConductorError(409, 'daily', 'The daily budget is spent: raise it in Settings, not here')
    }
    const opts = s0.needs.options
    if (opts) {
      if (!b.choose || !opts.includes(b.choose))
        throw new ConductorError(400, 'choose', `Choose one of: ${opts.join(', ')}`)
    } else if (k === 'ask' && !b.answer?.trim()) throw new ConductorError(400, 'answer', 'An answer is needed')
    const r = this.d.table.update(id, (c) => {
      const s = c.plan.steps.find((x) => x.id === sid)!
      if (opts) this.applyChoice(c, s, b.choose!, '', opts)
      else if (k === 'cap') {
        c.budgetUsd += Math.max(0, b.raiseUsd ?? 0)
        c.maxRuns += Math.max(0, Math.floor(b.raiseRuns ?? 0))
        s.state = 'pending'
      } else if (k === 'ask') Object.assign(s, { state: 'done', result: b.answer!.trim().slice(0, 500) })
      else Object.assign(s, { state: 'pending', pressed: true })
      if (!opts) s.needs = undefined
      c.status = 'running'
      c.note = undefined
    })!
    this.d.jobs.enqueue(TICK, id, { cid: id })
    this.kick(id)
    return r
  }

  /** Stop everything: its jobs cancelled, every linked run cancelled and killed, and a list of what could not be undone. */
  async stop(id: string): Promise<Conductor> {
    this.holder()
    const c0 = this.need(this.d.table.get(id))
    if (c0.status === 'stopped') return c0
    this.d.table.update(id, (c) => {
      c.status = 'stopping'
    })
    for (const k of [TICK, STEP, DECIDE]) this.d.jobs.cancel(k, id, 'stopped by you')
    const cancelled: string[] = [],
      notUndone: string[] = []
    const c1 = this.d.table.get(id)!
    for (const ref of c1.runs) {
      const info = this.d.run(ref)
      if (info.state !== 'queued' && info.state !== 'running') continue
      const r = this.d.stop(ref)
      if (r === 'stopped') cancelled.push(ref)
      else if (r === 'remote') notUndone.push(`${ref} runs on ${info.machine ?? 'another machine'}: stop it there`)
    }
    for (const s of c1.plan.steps) {
      if (s.kind === 'land' && s.state === 'done') notUndone.push(`${prOf(s)} was landed: it stays published`)
      if (s.kind === 'land' && s.state === 'running') notUndone.push(`${prOf(s)} may be landing: check it`)
    }
    for (const ref of c1.runs) {
      const left = this.d.run(ref)
      if (
        (left.state === 'queued' || left.state === 'running') &&
        !cancelled.includes(ref) &&
        !notUndone.some((n) => n.startsWith(ref))
      )
        notUndone.push(`${ref} is still running`)
    }
    return this.d.table.update(id, (c) => {
      for (const s of c.plan.steps)
        if (!isTerminal(s))
          Object.assign(s, { state: 'skipped', result: 'stopped by you', waitingOn: undefined, needs: undefined })
      c.status = 'stopped'
      c.note = notUndone.length
        ? `stopped; ${notUndone.length} thing${notUndone.length === 1 ? '' : 's'} could not be undone`
        : 'stopped'
      c.stopped = {
        at: this.d.now(),
        cancelled: [...new Set([...(c.stopped?.cancelled ?? []), ...cancelled])],
        notUndone: [...(c.stopped?.notUndone ?? []), ...notUndone],
      }
    })!
  }

  /** Edit the plan (Advanced; the route checks the level). A step that started or ended stays as it is; the rest may change, go, or be added. */
  editPlan(id: string, specs: StepSpec[]): Conductor {
    this.holder()
    const c0 = this.need(this.d.table.get(id))
    if (!['draft', ...LIVE].includes(c0.status)) throw new ConductorError(409, 'state', `It is ${c0.status}`)
    const was = new Map(c0.plan.steps.map((s) => [s.id, s]))
    const frozen = (s: Step) => s.state === 'running' || s.state === 'done' || s.state === 'failed' || !!s.runRef
    const steps: Step[] = []
    for (const sp of specs) {
      const old = was.get(sp.id)
      if (old && frozen(old)) {
        if (sp.kind !== old.kind || JSON.stringify(sp.args ?? {}) !== JSON.stringify(old.args))
          throw new ConductorError(409, 'frozen', `${sp.id} has started: it can't change`)
        steps.push({ ...old, after: sp.after ?? old.after })
      } else steps.push(old ? { ...stepOf(sp), attempt: old.attempt } : stepOf(sp))
    }
    for (const [sid, old] of was)
      if (frozen(old) && !steps.some((s) => s.id === sid))
        throw new ConductorError(409, 'frozen', `${sid} has started: it can't go`)
    const bad = invalid({ steps })
    if (bad) throw new ConductorError(400, 'invalid-plan', bad)
    // a replan that adds a step KIND the approved plan lacks, or a target it never named, needs a press (a draft is not approved yet)
    if (c0.status !== 'draft') {
      const kinds = new Set(c0.plan.steps.map((x) => x.kind))
      const known = new Set<string>([...(c0.targets.tickets ?? []), ...(c0.targets.prs ?? [])])
      const targetsOf = (x: { args: Record<string, unknown> }) =>
        [x.args.ticket, x.args.pr].filter((t): t is string => typeof t === 'string')
      for (const x of c0.plan.steps) targetsOf(x).forEach((t) => known.add(t))
      for (const x of steps) {
        const old = was.get(x.id)
        if (old && old.kind === x.kind && JSON.stringify(old.args) === JSON.stringify(x.args)) continue
        if (frozen(x) || x.kind === 'land') continue // started: unchanged; land: its own press stays
        const fresh = targetsOf(x).find((t) => !known.has(t))
        const why = !kinds.has(x.kind)
          ? `a new kind of step: ${label(x)}`
          : fresh
            ? `a new target ${fresh}: ${label(x)}`
            : undefined
        if (why) Object.assign(x, { state: 'blocked-needs-you', needs: { kind: 'press', text: why } })
      }
    }
    const r = this.d.table.update(id, (c) => {
      c.plan = { ...c.plan, steps }
    })!
    this.kick(id)
    return r
  }
  /** Raise or lower the caps (Advanced; the route checks the level). */
  setCaps(id: string, caps: { usd?: number; runs?: number }): Conductor {
    this.holder()
    this.need(this.d.table.get(id))
    const r = this.d.table.update(id, (c) => {
      if (caps.usd !== undefined) c.budgetUsd = caps.usd
      if (caps.runs !== undefined) c.maxRuns = caps.runs
    })!
    this.kick(id)
    return r
  }
}

// --- what the page reads -------------------------------------------------------------------------------------------------
export type StepView = {
  id: string
  kind: Step['kind']
  label: string // one line, for the checklist
  state: Step['state']
  after: string[]
  args: Record<string, unknown>
  attempt: number
  run?: string // the run it started: `exec:<id>` or `pr:<id>`
  waitingOn?: string
  needs?: Needs // what the button on it is for
  result?: string
}
export type ConductorView = {
  id: string
  goal: string
  targets: Targets
  status: Conductor['status']
  line: string // one line: what it is doing or why it waits ("blocked: cap (...)", "needs you: land #12")
  steps: StepView[]
  caps: { usd: number; runs: number; spentUsd: number; runsStarted: number }
  runs: string[]
  stopped?: Conductor['stopped']
  planner?: 'model' | 'fallback' // who wrote the plan; why the model's was not used is `plannerNote`
  plannerNote?: string
  report?: string // the closing report (at most 600 characters), once it is written
  modelUsd: number // what the model's calls cost (plan, decisions, report): already part of caps.spentUsd
  canEdit: boolean // Advanced: the plan and the caps may be edited
  holder: boolean // this machine may act on it (a follower shows it read-only)
  created: number
  updated: number
}
export function viewOf(c: Conductor, o: { advanced: boolean; holder: boolean }): ConductorView {
  const now = c.plan.steps.find((s) => s.state === 'running' || s.state === 'waiting')
  return {
    id: c.id,
    goal: c.goal,
    targets: c.targets,
    status: c.status,
    line:
      c.note ??
      (c.status === 'draft' ? 'a plan, waiting for you to approve it' : now ? (now.waitingOn ?? label(now)) : c.status),
    steps: c.plan.steps.map((s) => ({
      id: s.id,
      kind: s.kind,
      label: label(s),
      state: s.state,
      after: s.after,
      args: s.args,
      attempt: s.attempt,
      ...(s.runRef && { run: s.runRef }),
      ...(s.waitingOn && { waitingOn: s.waitingOn }),
      ...(s.needs && { needs: s.needs }),
      ...(s.result && { result: s.result }),
    })),
    caps: { usd: c.budgetUsd, runs: c.maxRuns, spentUsd: c.spentUsd, runsStarted: c.runs.length },
    runs: c.runs,
    ...(c.stopped && { stopped: c.stopped }),
    ...(c.plan.ai?.planner && { planner: c.plan.ai.planner }),
    ...(c.plan.ai?.why && { plannerNote: c.plan.ai.why }),
    ...(c.plan.ai?.report && { report: c.plan.ai.report }),
    modelUsd: c.plan.ai?.usd ?? 0,
    canEdit: o.advanced && !['stopped', 'done', 'failed'].includes(c.status),
    holder: o.holder,
    created: c.created,
    updated: c.updated,
  }
}
