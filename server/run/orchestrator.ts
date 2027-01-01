// --- the orchestrator: when a better account can take work again (the one set for it, or one higher in the fallback
import { cliProblem, copilotProblem, geminiSignedIn } from '../providers.ts'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { freemem, tmpdir } from 'node:os'
import { join } from 'node:path'
import { explain, loadOverlay, mapBase } from '../explain.ts'
import { defaultBranch } from '../github.ts'
import { type ChatView } from '../visuals.ts'
import {
  config,
  type BaseTask,
  type ExecRun,
  type ExplainTask,
  type JobState,
  jobs,
  overBudget,
  pickUp,
  heldOnCopy,
  onTookBack,
  recoverRuns,
  save,
  saveFirst,
  spentToday,
  state,
  type JobKind,
  type Pr,
  addSpend,
} from '../store.ts'
import { CLAUDE_HOME, agentHomesReady } from '../agentHome.ts'
import { cloneState } from '../setup.ts'
import {
  accountOf,
  accounts,
  available,
  chosenFor,
  codexWindowsOf,
  kindOf,
  limitedUntil,
  llamaPulling,
  markLimited,
  openaiAuth,
  providerFor,
  identityOf,
  spawnAgent,
  watchClaudePlan,
  type ProviderId,
  type Work,
} from '../providers.ts'
import { runEventKey, transition } from '../lifecycle.ts'
import { byYou, launchesNow, watchers, type Watcher } from '../launches.ts'
import { fleet } from '../fleet.ts'
import { ask as askMachine, heldWhy, machines, place, route, slotsHere, token } from '../machines.ts'
import { repairOnce, PACKAGE, type Repaired } from '../cliRepair.ts'
import { call } from '../worker.ts'
import { drain, harvest, pendingFor, record, repair, taken, type Harvest } from '../worktree/fixes.ts'
import { STOP_AT, limitHit, refusedForLimit, spentText, spentWindow } from '../usage.ts'
import { sharedNow } from '../sharedEnv.ts'
import { every } from '../every.ts'
import { gateOn, noGrant, publishOn } from '../publish.ts'
import { bus, children, loadActivity, note, orphaned, resultIn } from './base.ts'
import { runKey, startExec } from './execRuns.ts'
import { type Ended } from './oneRun.ts'
import { cancelled, paused } from './sessions.ts'
import { canRun, fresh, placedFor, start, startChat, startSetup, startVisuals, waitingOn } from './prRuns.ts'
import { reach } from '../launch.ts'
import { windowsOf } from '../usage.ts'
import { onText } from '../chunks.ts'

// order), what runs on another moves there. Claude Code accounts (Claude, and Llama through Ollama) keep a conversation
// as a file in their folder: copied across, a run continues the same conversation on the new one. Codex's can't move,
// so work on OpenAI moves only before it has started.
export const moving = new Map<string, ProviderId>() // stopped to move: where to
// a reply started at once as a small edit that the small model, sorting it beside the agent, read as real work: stopped
// to go on with the large model (replyRoute.ts likelyRoute)
export const redirected = new Set<string>()
// Claude Code itself (a Claude account, or Llama through Ollama): takes its prompt on stdin and keeps a conversation as
// a file that can be carried to another such account. Codex and Copilot take the prompt once, as an argument
export const isClaudeCode = (p: ProviderId) => kindOf(p) === 'claude' || kindOf(p) === 'llama'
export const rank = (p: ProviderId, work: Work, repo?: string) => {
  const order = [chosenFor(work, repo), ...(config.providers?.fallback ?? [])]
  const i = order.indexOf(p)
  return i < 0 ? order.length : i
}
export const folderOf = (p: ProviderId) => accountOf(p).home ?? CLAUDE_HOME
/** Copy a Claude Code conversation into another account's folder (its projects/<dir>/<id>.jsonl), so it resumes there. */
export async function carry(session: string, from: ProviderId, to: ProviderId): Promise<boolean> {
  if (folderOf(from) === folderOf(to)) return true
  const { readdir, copyFile, mkdir } = await import('node:fs/promises')
  const src = join(folderOf(from), 'projects')
  for (const dir of await readdir(src).catch(() => [] as string[])) {
    const file = join(src, dir, `${session}.jsonl`)
    if (!existsSync(file)) continue
    await mkdir(join(folderOf(to), 'projects', dir), { recursive: true })
    await copyFile(file, join(folderOf(to), 'projects', dir, `${session}.jsonl`))
    return true
  }
  return false
}
export async function rebalance() {
  const items: {
    key: string
    repo?: string
    t: {
      provider?: ProviderId
      pick?: unknown
      sessionId: string
      state: string
      resumed?: boolean
      resume?: string
      replyTo?: string
      continuing?: boolean
      kind?: string
    }
    work: Work
    label: string
  }[] = [
    ...Object.values(state.prs)
      .filter((p) => p.job && (p.job.state === 'queued' || p.job.state === 'running'))
      .map((p) => ({
        key: p.id,
        repo: p.repo,
        t: p.job!,
        work: (p.mine ? 'revise' : 'review') as Work,
        label: `#${p.number}`,
      })),
    ...Object.values(state.execs)
      .filter((r) => r.state === 'queued' || r.state === 'running')
      .map((r) => ({ key: runKey(r), repo: r.repo, t: r, work: 'exec' as Work, label: r.ids.join(' → ') })),
  ]
  for (const { key, repo, t, work, label } of items) {
    if (t.pick) continue // picked by hand for this run: it stays where it was told to go
    const now = t.provider ?? 'claude',
      lead = providerFor(work, repo)
    if (lead === now || !available(lead) || rank(lead, work, repo) >= rank(now, work, repo) || moving.has(key)) continue
    const claudeCode = isClaudeCode(now) && isClaudeCode(lead)
    const started = !fresh(t) || t.state === 'running'
    if (started && !claudeCode) continue // a Codex or Copilot conversation can't move, and Claude's can't move to them: it finishes where it is
    if (started && !(await carry(t.sessionId, now, lead))) continue // its conversation isn't on disk yet: next time
    if (t.state === 'running') {
      moving.set(key, lead)
      note(key, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `${accountOf(lead).label} can take work again: moving this run there, in the same conversation.`,
      })
      console.log(`orchestrator: ${label} moves from ${now} to ${lead}`)
      children.get(key)?.kill('SIGTERM')
    } else {
      if (lead === 'claude') delete t.provider
      else t.provider = lead
      note(key, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `Moved to ${accountOf(lead).label}, which can take work again.`,
      })
      save()
      bus.emit('change')
      bus.emit('exec')
    }
  }
}
/**
 * A Claude account's plan windows as its agents last reported them: the first account's is `usage`, others' by id.
 * The first account runs on the shared Claude token: windows reported before that token was last set are another
 * plan's (the token was replaced), and count for nothing until its own runs report.
 */
export const usageOf = (p: ProviderId) => {
  const u = p === 'claude' ? state.usage : state.usageBy?.[p]
  if (!u) return undefined
  // reported under another sign-in (or before sign-ins were noted): another plan's windows
  const who = identityOf(p)
  if (who) return u.who === who ? u : undefined
  // not read yet (just started): the first account's still can't be from before its token was set
  const set = p === 'claude' ? sharedNow().CLAUDE_CODE_OAUTH_TOKEN?.at : undefined
  return !set || u.at >= set ? u : undefined
}
/** How full a plan window may get before its agents pause (0–1): Settings → Accounts, else 95%. */
export const stopAt = () => (config.providers?.stopAt ?? STOP_AT * 100) / 100
export const planSpent = (p: ProviderId = 'claude') => spentWindow(usageOf(p), Date.now(), stopAt())
/**
 * A plan held for a full window is never asked again, so a limit you lifted meanwhile (extra usage, a raised cap) would
 * go unseen until the window's own reset. Every few minutes each held Claude account gets one tiny question: its
 * answer carries the plan's windows as they are now. Refused costs nothing; answered costs a fraction of a cent.
 */
export function probePlan(p: ProviderId): Promise<void> {
  return new Promise((done) => {
    const ac = new AbortController(),
      timer = setTimeout(() => ac.abort(), 90_000)
    let out = ''
    try {
      const child = spawnAgent(
        p,
        [
          '-p',
          'Reply with the single word: ok',
          '--output-format',
          'stream-json',
          '--verbose',
          ...reach({ purpose: 'small', provider: p, tools: [] }),
          '--model',
          'haiku',
          '--max-budget-usd',
          '0.1',
        ],
        { cwd: tmpdir(), signal: ac.signal },
      )
      onText(child.stdout, (d) => {
        out += d
      })
      child.on('error', () => {
        clearTimeout(timer)
        done()
      })
      child.on('close', () => {
        clearTimeout(timer)
        for (const l of out.split('\n')) {
          try {
            const m = JSON.parse(l)
            if (m.type === 'rate_limit_event') sawLimit(m.rate_limit_info, p)
            if (m.type === 'result') answered(p, m)
          } catch (e) {
            if (!(e instanceof SyntaxError)) console.warn('accounts: plan check:', (e as Error).message)
          }
        }
        done()
      })
    } catch {
      clearTimeout(timer)
      done()
    }
  })
}
/** The probe's own answer: a real one lifts a limit the account was held for; a refusal keeps (or starts) it. */
export function answered(p: ProviderId, m: { is_error?: boolean; result?: unknown }) {
  const text = String(m.result ?? ''),
    refused = limitHit(text) && (m.is_error || refusedForLimit(text))
  if (refused) {
    if (!planSpent(p) && !limitedUntil(p)) {
      markLimited(p, Date.now() + 60 * 60_000)
      bus.emit('health')
    }
    return
  }
  if (!m.is_error && text.trim() && limitedUntil(p)) {
    markLimited(p, 0)
    console.log(`accounts: ${accountOf(p).label} answers again: its limit is lifted`)
    reroute()
  }
}
/** Whatever a run is for (a pull request, a plan, a challenge), what it reports of its account's plan is heard here. */
export const limitWatch: Watcher = {
  said: (l, m) => m.type === 'rate_limit_event' && sawLimit(m.rate_limit_info, l.provider),
}
/** An agent reported the plan's windows: keep them, and stop the agents once one is nearly used up. */
export function sawLimit(info: any, p: ProviderId = 'claude') {
  if (kindOf(p) !== 'claude') return
  const was = !!planSpent(p)
  const now = { ...windowsOf(info, usageOf(p)), who: identityOf(p) }
  if (p === 'claude') state.usage = now
  else state.usageBy = { ...state.usageBy, [p]: now }
  save()
  const s = planSpent(p)
  // it had no room and now has (a reset, a raised limit, extra usage switched on): decided again at once
  if (!s) {
    if (was) {
      console.log(`accounts: ${accountOf(p).label}'s plan can take work again`)
      reroute()
    }
    return
  }
  if (!was) {
    console.log(`pausing agents: ${spentText(s)}`)
    bus.emit('health')
  }
  // a run whose result is in is only winding down; explanations and the map finish their step and wait in the queue
  // only runs on this account: the others have their own limits
  pauseOn(p)
}
export const pauseOn = (p: ProviderId) => {
  for (const [key, child] of children)
    if (
      !key.endsWith(':explain') &&
      !key.startsWith('base:') &&
      !resultIn.has(key) &&
      !paused.has(key) &&
      (runningOn.get(key) ?? 'claude') === p
    ) {
      paused.add(key)
      child.kill('SIGTERM')
    }
}
/**
 * The accounts' settings changed (the pause point, the order, who takes what): decide again now, not at the next
 * report or tick. Runs on a plan that is now past the pause point stop and wait (or move), what waited on a plan that
 * now has room starts, and work on a stand-in goes back to the account ahead of it.
 */
export function reroute() {
  for (const a of accounts()) if (a.kind === 'claude' && planSpent(a.id)) pauseOn(a.id)
  void rebalance()
    .catch((e) => console.warn('orchestrator:', (e as Error).message))
    .finally(() => {
      pump()
      bus.emit('health')
      bus.emit('change')
      bus.emit('exec')
    })
}
/** Was this run ended by the plan (paused here, or refused by Claude)? Then it goes back in the queue. */
export function pausedBy(wasPaused: boolean, e: Ended, error?: string, provider: ProviderId = 'claude') {
  if (wasPaused && !e.resulted) return true
  if (!limitHit(error)) return false
  // refused, and no plan window says why (a monthly spend limit, extra usage run out, a window not reported yet): the
  // account is at its limit for the next hour, so nothing is started on it again at once. It is asked every few
  // minutes meanwhile (probePlan), so a limit you lift is noticed without waiting the hour out
  if (kindOf(provider) === 'claude' && !planSpent(provider) && !limitedUntil(provider)) {
    markLimited(provider, Date.now() + 60 * 60_000)
    console.log(
      `accounts: ${accountOf(provider).label} refused for its limit (${(error ?? '').slice(0, 80)}): held for an hour, asked again every few minutes`,
    )
    bus.emit('health')
  }
  return true
}
export const pausedNote = (provider: ProviderId = 'claude') =>
  provider !== 'claude'
    ? `Paused: ${accountOf(provider).label} reached its limit. It continues where it left off once it can.`
    : `Paused: ${planSpent() ? spentText(planSpent()!) : "the Claude plan's limit is reached"}. It continues where it left off after that.`
export const SHUT_OUT_MS = 15 * 60_000
/** A ticket run's id: 64 random bits, and never one in use (eight hex characters collided once a few thousand runs were kept, and the newer run silently took the older one's place). */
export const runId = () => {
  let id: string
  do id = randomUUID().replace(/-/g, '').slice(0, 16)
  while (state.execs[id])
  return id
}
// a run that lost its connection goes on after a wait that grows with each time in a row (outcome.ts retryDelay), and
// the queue is looked at again the moment that wait is over
export const netNote = (ms: number) =>
  `It lost its connection to the AI (the network dropped, or a reply never came): it continues where it left off in ${ms < 50_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : 'a minute or two'}.`
export const later = (ms: number) => {
  setTimeout(() => pump(), ms + 250).unref()
  return new Date(Date.now() + ms).toISOString()
}
export const waited = (t: { notBefore?: string }) => !t.notBefore || t.notBefore <= new Date().toISOString()
export function startOver(
  t: {
    sessionId: string
    provider?: ProviderId
    pick?: unknown
    resumed?: boolean
    resume?: string
    costBefore?: number
    sessionCostBefore?: number
  },
  key: string,
) {
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `${t.provider ?? 'claude'} couldn't sign in or be paid: it starts over${(config.providers?.fallback ?? []).length ? ' on the next provider that can take it' : ' once it can run again'}.`,
  })
  t.sessionId = randomUUID()
  delete t.provider
  delete t.pick // a model picked for the account that failed means nothing on the next
  t.resumed = false
  delete t.resume
  t.costBefore = 0
  t.sessionCostBefore = 0
}
// which provider each running agent is on (none: Claude)
export const runningOn = new Map<string, ProviderId>()

// the runs whose CLI is being repaired now: each stays `running` meanwhile, on purpose, with no process (bareRuns)
const repairing = new Set<string>()
/** Repair the `claude` CLI where the run `key` ran (cliRepair.ts): here, or on the machine that took it (its worker does it there). */
export async function repairCli(machine: string | undefined, key: string): Promise<Repaired> {
  repairing.add(key)
  try {
    if (!machine || machine === fleet.machine || !machines.has(machine)) return await repairOnce()
    const [answer] = await askMachine<Repaired>('repair-cli', {}, machine)
    return answer?.[1] ?? { ok: false, error: `${machine} didn't answer (it may run an older Concierge)` }
  } finally {
    repairing.delete(key)
  }
}
export const cliWhere = (machine?: string) => (machine && machine !== fleet.machine ? machine : 'this machine')
export const cliBroken = (where: string, why?: string) =>
  `The claude CLI on ${where} can't start and Concierge couldn't repair it${why ? ` (${why})` : ''}. On that machine: npm install -g ${PACKAGE}`

// --- a run with nothing behind it (audit.ts run-no-process) ---------------------------------------------------------
const runsNow = () => [
  ...Object.values(state.prs).flatMap((p) =>
    p.job?.state === 'running'
      ? [{ key: p.id, entity: 'job' as const, id: p.id, runId: p.job.queuedAt, run: p.job }]
      : [],
  ),
  ...Object.values(state.execs)
    .filter((r) => r.state === 'running')
    .map((r) => ({ key: runKey(r), entity: 'exec' as const, id: r.ids.join(' → '), runId: r.id, run: r })),
]
/** Something is behind a running run: its process (here, or the one another machine runs for this server), a run the
 *  launcher has in its register for it (launches.ts), a lease another machine holds and renews, or its CLI's repair. */
const behind = (r: ReturnType<typeof runsNow>[number], now: number) => {
  if (children.has(r.key) || repairing.has(r.key) || launchesNow().some((l) => l.work?.key === r.key)) return true
  // (this machine's own lease says nothing: its beat renews every row it holds, whatever became of the run)
  const held = jobs.byKey('run', runEventKey(r.entity, r.id, r.runId))
  return held?.state === 'running' && held.owner !== jobs.machine() && (held.leaseUntil ?? 0) > now
}
const bareSince = new Map<string, number>() // run (and its start) → when it was first seen with nothing behind it
/**
 * Every run in state `running`, and for how long nothing has been behind it, counted from the first look that found it
 * so (0: something is). Only running ones: a queued run waits for its start, whatever it waits for.
 */
export function bareRuns(now = Date.now()): { key: string; bareMs: number }[] {
  const seen = new Set<string>()
  const out = runsNow().map((r) => {
    const k = `${r.key}|${r.run.startedAt}`
    if (behind(r, now)) return { key: r.key, bareMs: 0 }
    seen.add(k)
    if (!bareSince.has(k)) bareSince.set(k, now)
    return { key: r.key, bareMs: now - bareSince.get(k)! }
  })
  for (const k of bareSince.keys()) if (!seen.has(k)) bareSince.delete(k)
  return out
}
/**
 * Put right a run found running with nothing behind it: it goes the way a restart's cut does (store.ts pickUp), back in
 * the queue to continue its conversation, or waiting for you when it is too old or was cut too often. False: it isn't
 * so any more (it ended, or something is behind it again).
 */
export async function pickUpBare(key: string): Promise<boolean> {
  // a continued run is told what it already sent, read from its feed: in memory before it starts (execRuns.ts startExecRuns)
  await loadActivity(key).catch(() => {})
  const r = runsNow().find((x) => x.key === key)
  if (!r || behind(r, Date.now())) return false
  pickUp(r.entity, r.id, r.runId, r.run, 'no process', 'it was found with no process behind it')
  if (r.run.state === 'interrupted') r.run.endedAt = new Date().toISOString()
  save()
  bus.emit(r.entity === 'exec' ? 'exec' : 'change')
  pump()
  return true
}

export function cancel(pr: Pr) {
  // queued, or marked running with no process behind it here (it died without its end being written, so Stop killed
  // nothing and the page said "working" for hours, with "Run stopped" each time): the stop itself ends it
  if (pr.job?.state === 'queued' || (pr.job?.state === 'running' && !children.has(pr.id)))
    transition(
      'job',
      pr.id,
      pr.job.queuedAt,
      pr.job,
      'cancelled',
      'cancelled by you',
      pr.job.state === 'running' ? { endedAt: new Date().toISOString() } : {},
      { kind: pr.job.kind },
    )
  if (children.has(pr.id)) cancelled.add(pr.id)
  children.get(pr.id)?.kill('SIGTERM') // the close handler marks it cancelled
  save()
  bus.emit('change')
}

// what an agent should know about the agent on the other side of its work (a PR's ticket, a ticket's PRs): set by
// the server, which knows both boards; appended to the agent's system prompt when it starts
export let linkNote: (of: { pr?: Pr; ticketIds?: string[] }) => string = () => ''
export const setLinkNote = (f: typeof linkNote) => {
  linkNote = f
}

// Memory runs out before the slots do: a few reviews, each with its typecheck and connectors, fill a small VM, and a
// machine that swaps freezes this server along with them. So the queue holds while too little is free (one run may
// always start), and looks again every 30s, since memory frees up without any event to say so.
export const LOW_MB = 1536
export let held = false
/** Why queued work isn't starting, in a few words, or nothing when it isn't waiting on anything. */
/** Why an account can't take work now, in a few words ("7-day plan window full until Fri 02:00"); none when it can. */
export function whyNot(p: ProviderId): { why: string; until?: number } | undefined {
  if (available(p)) return undefined
  const a = accountOf(p),
    plan = a.kind === 'claude' ? planSpent(p) : undefined
  if (plan) return { why: `${plan.which} plan window full`, until: plan.w.resetsAt * 1000 }
  if (a.kind === 'openai' && openaiAuth(p) === 'none') return { why: 'not signed in' }
  if (a.kind === 'copilot' && copilotProblem()) return { why: copilotProblem()! }
  if (a.kind === 'gemini' && !geminiSignedIn(p)) return { why: 'not signed in with Google' }
  if (a.kind === 'opencode') return { why: cliProblem('opencode') ?? 'checking its CLI' }
  if (a.kind === 'llama') {
    const pulling = llamaPulling(p)
    return {
      why: pulling.length ? `downloading ${pulling.join(' and ')}` : 'its Ollama is not running, or lacks its models',
    }
  }
  const until = limitedUntil(p)
  if (until) return { why: 'at its limit', until }
  const budget = config.providers?.budgets?.[p]
  return { why: budget ? `over its $${budget} budget for today` : 'unavailable' }
}
/** An account's plan windows as last reported: a Claude account's from its runs, an OpenAI one's from Codex's files. */
export const windowsFor = (p: ProviderId) =>
  kindOf(p) === 'claude' ? usageOf(p) : kindOf(p) === 'openai' ? codexWindowsOf(p) : undefined

/** Each account as it stands: how much of its session and week is used and when they start over, and whether it can take
 *  work now (why not, and until when). The meter on the rail and the chat box's picker both say it from here. */
export const seats = () =>
  accounts().map((a) => {
    const no = whyNot(a.id),
      w = windowsFor(a.id)
    return {
      id: a.id,
      label: a.label,
      kind: a.kind,
      usable: !no,
      ...(no && { why: no.why, until: no.until }),
      ...(w && { windows: { five: w.five, seven: w.seven } }),
    }
  })
export type Seat = ReturnType<typeof seats>[number]

/** Who takes each kind of fresh work now: the chosen account, or the fallback standing in for it, and why. */
export function routing() {
  return (['review', 'revise', 'exec', 'small'] as Work[]).map((work) => {
    const chosen = chosenFor(work),
      using = providerFor(work)
    const w = whyNot(chosen)
    return {
      work,
      chosen,
      using,
      label: accountOf(using).label,
      chosenLabel: accountOf(chosen).label,
      why: w?.why,
      until: w?.until,
      stuck: !available(using),
    }
  })
}

// the machine you work on keeps to its few slots (Settings → Machines), and no other machine has room: what holds the
// queue then, said plainly (it read "starts in a moment" while 20 runs waited on a cap of 3)
export function workCapped(): string | undefined {
  const me = fleet.machine,
    cap = state.settings.workSlots ?? 1
  if (!me || state.settings.workMachine !== me) return
  const here = [...children.values()].filter((c) => !(c as { machine?: string }).machine).length
  if (here < cap) return
  const other = [...machines.values()].some((m) => m.status && m.status.slots > Math.max(m.status.running, 0))
  return other
    ? undefined
    : `${me} is the machine you work on, so it runs ${cap} at a time (Settings → Machines), and no other machine is up`
}
// one driver per stack: while a stack's own run works it, its PRs' runs wait (index.ts sets who decides); they took
// turns with it otherwise, each leaving the other's PRs alone
export let stackHolds: (p: Pr) => string | undefined = () => undefined
export const setStackHolds = (f: (p: Pr) => string | undefined) => {
  stackHolds = f
}
export function waitReason(): string | undefined {
  const queued =
    Object.values(state.prs).filter((p) => p.job?.state === 'queued' || p.explain?.state === 'queued').length +
    Object.values(state.execs).filter((r) => r.state === 'queued').length +
    Object.values(state.base).filter((t) => t.state === 'queued').length
  if (!queued) return undefined
  if (fleet.elsewhere()) return `${fleet.elsewhere()} runs it now: nothing starts here`
  if (heldOnCopy())
    return `this machine runs on an older copy of its state and asks the others for the newest: ${queued} queued until then`
  if (!homeReady) return `getting the agents ready after a restart: ${queued} queued, they start in a moment`
  if (overBudget()) return `today's budget is spent ($${spentToday().toFixed(2)} of $${state.settings.dailyBudgetUsd})`
  const plan = planSpent()
  if (plan && !(['review', 'revise', 'exec'] as Work[]).some((w) => available(providerFor(w))))
    return `${spentText(plan)}: ${queued} queued until then`
  if (held) return `under ${(LOW_MB / 1024).toFixed(1)} GB of memory free: ${queued} queued until more is`
  if (children.size >= state.settings.maxJobs) return `all ${state.settings.maxJobs} slots busy: ${queued} queued`
  const capped = workCapped()
  if (capped) return `${capped}: ${queued} queued`
  return undefined
}

/** How many queued runs were asked for before this one (oldest first is the order they start in). */
export function runsAhead(queuedAt: string, self: string): number {
  const earlier = (at?: string) => !!at && at < queuedAt
  return (
    Object.values(state.prs).filter((p) => p.id !== self && p.job?.state === 'queued' && earlier(p.job.queuedAt))
      .length +
    Object.values(state.execs).filter((r) => `exec:${r.id}` !== self && r.state === 'queued' && earlier(r.queuedAt))
      .length
  )
}
/** The line a queued run says of itself at once: why it waits, and how many are ahead ("Waiting for a free slot: 3 runs ahead"). */
export function queuedLine(
  t: Parameters<typeof queuedWhy>[0] & { queuedAt: string },
  work: Work,
  self: string,
  repo?: string,
): string {
  const { why } = queuedWhy(t, work, undefined, repo),
    n = runsAhead(t.queuedAt, self),
    text = why.charAt(0).toUpperCase() + why.slice(1)
  return n ? `${text} · ${n} ${n === 1 ? 'run' : 'runs'} ahead` : text
}

/**
 * Why this queued work hasn't started, for its own page: its account first (out, at its limit, its plan window full),
 * then the PR below it in its stack, a retry it waits out, and then whatever holds every run (waitReason). `until`:
 * when it should start, when that is known.
 */
export function queuedWhy(
  t: Parameters<typeof waitingOn>[0] & { notBefore?: string },
  work: Work,
  below?: string,
  repo?: string,
): { why: string; until?: number; signIn?: { machine: string; account: string } } {
  const acct = waitingOn(t, work, repo)
  // signIn: a sign-in on one machine is all it waits for, made from the line itself (the page's Sign in button)
  if (acct)
    return {
      why: `${acct.label} can't take it now: ${acct.why}`,
      until: acct.until,
      ...('signIn' in acct && acct.signIn && { signIn: acct.signIn }),
    }
  if (below) return { why: `it starts after ${below}, below it in its stack` }
  if (t.notBefore && t.notBefore > new Date().toISOString())
    return {
      why: (t as { gathering?: boolean }).gathering
        ? 'it waits a moment for more of your messages'
        : 'it tries again shortly',
      until: Date.parse(t.notBefore),
    }
  return { why: waitReason() ?? 'it starts in a moment' }
}

// the agents' Claude folder is still being set up (the first start after it became Concierge's own): runs wait for it
export let homeReady = false
/** Explanations and codebase maps read the checkout on this machine (the main server) themselves: only once it has it. */
export const hereHas = (repo: string) => !fleet.machine || !(repo in cloneState())
/** What a queued explanation of `repo` waits for, on a control plane without its checkout. */
export const explainWaits = (repo: string) => {
  const held = heldWhy(repo)
  if (held) return `Waiting: ${held}`
  const on = route(repo).allowed.filter((m) => m !== fleet.machine)
  return `Waiting: explanations are written on the machine that runs Concierge, and ${repo} isn't checked out on ${fleet.machine}${on.length ? ` (it is allowed on ${on.join(' and ')})` : ''}`
}
/** A planned review waits while the PR below it is at work, or queued ahead of it (two waiting on each other: neither waits). */
export const waitsBelow = (p: Pr) => {
  const b = state.prs[p.job?.after ?? '']?.job
  return !!b && (b.state === 'running' || (b.state === 'queued' && b.after !== p.id))
}
/**
 * These entries were replaced by another machine's (store.ts tookBack). A run still at work for one writes to what is
 * no longer the state: its result would be lost, and the work done again beside it. It is stopped, and the entry says
 * how the run stands.
 */
export function stopReplaced(keys: string[]) {
  const stop = (key: string, agent = true) => {
    const child = children.get(key)
    if (!child) return
    if (agent) {
      orphaned.add(key)
      note(key, {
        at: new Date().toISOString(),
        kind: 'event',
        text: 'Stopped: this machine ran on an older copy of its state and took the newest back, which this run was not part of.',
      })
    }
    child.kill('SIGTERM')
  }
  for (const k of keys) {
    const i = k.indexOf('/'),
      id = k.slice(i + 1)
    switch (k.slice(0, i)) {
      case 'prs':
        stop(id)
        stop(`visuals:${id}`)
        stop(`${id}:explain`, false) // (work of this process, not an agent's: it ends by itself once told)
        break
      case 'execs':
        stop(`exec:${id}`)
        break
      case 'base':
        stop(`base:${id}`, false)
        break
      case 'visualsSetup':
        stop(`setup:${id}`)
        break
      case 'designChats':
        stop(`design-${id}`)
    }
  }
}
export function pump() {
  noGrant(pumpNow)
}
export function pumpNow() {
  if (!homeReady) return
  // another machine runs it now (fleet.ts), and this one stops shortly
  if (fleet.elsewhere()) return bus.emit('health')
  // on a copy of its state, with the newest asked for (store.ts OnCopy): what is queued here may be done already
  if (heldOnCopy()) return bus.emit('health')
  // a finished run whose process is still closing (a background task held it open) blocks the next run of its PR:
  // after two minutes of that, it is ended, so your words never wait on it for long
  for (const p of Object.values(state.prs))
    if (p.job?.state === 'queued' && children.has(p.id) && Date.now() - Date.parse(p.job.queuedAt) > 120_000)
      children.get(p.id)?.kill('SIGTERM')
  if (overBudget()) return bus.emit('health') // queued jobs wait for tomorrow or a higher cap
  // an update waiting for a quiet moment never holds runs: it swaps when idle or after 30 minutes, and what that stops resumes
  // each waits on its own provider: fresh work can go to another one (fallback); a session waits for the one it is on
  // what runs here, and what this control plane sent to each other machine (fleet: machines.ts)
  const out = new Map<string, number>()
  let here = 0
  for (const c of children.values()) {
    const m = (c as { machine?: string }).machine
    if (m) out.set(m, (out.get(m) ?? 0) + 1)
    else here++
  }
  const short = here > 0 && freemem() / 1048576 < LOW_MB // ponytail: a fixed floor; per-run estimates if it ever matters
  if (short !== held) {
    held = short
    console.log(short ? `queue held: under ${LOW_MB} MB free` : 'queue resumed: memory is free again')
    bus.emit('held', short)
  }
  if (short && !machines.size) return
  // reviews and explanations share the parallel cap, oldest first; the codebase map only takes what is left
  // place: work that may run on any machine with its checkout (the matrix: machines.ts route); the rest runs here
  const waiting: {
    prio: number
    at: string
    go: (on?: string) => void
    exec?: ExecRun
    place?: { repo: string; provider: ProviderId; prefer?: string; review?: boolean }
  }[] = [
    ...Object.values(state.prs).flatMap((p) => [
      // a planned review waits while the one below it in its stack is still queued or running
      ...(p.job?.state === 'queued' &&
      !children.has(p.id) &&
      !waitsBelow(p) &&
      !landing(p) &&
      !stackHolds(p) &&
      canRun(p.job, p.mine ? 'revise' : 'review', p.repo) &&
      waited(p.job)
        ? [
            {
              prio: 0,
              at: p.job.queuedAt,
              go: (on?: string) => start(p, on),
              place: {
                repo: p.repo,
                provider: placedFor(p.job, p.mine ? 'revise' : 'review', p.repo),
                prefer: p.job.machine,
                review: true,
              },
            },
          ]
        : []),
      // a capture of its screens (visuals.ts): after the reviews, on a machine that has the checkout (its session is
      // where it ran before); someone else's PR runs fenced, as a review of it does
      ...(p.visuals?.state === 'queued' &&
      !children.has(`visuals:${p.id}`) &&
      available(p.visuals.provider ?? providerFor('review', p.repo))
        ? [
            {
              prio: 1,
              at: p.visuals.queuedAt,
              go: (on?: string) => void startVisuals(p, on),
              place: {
                repo: p.repo,
                provider: p.visuals.provider ?? providerFor('review', p.repo),
                prefer: p.visuals.machine,
                review: !p.mine,
              },
            },
          ]
        : []),
      // an explanation waits while one below it in the stack is still being written: it reads theirs
      ...(p.explain?.state === 'queued' &&
      !below(p).some((b) => b.explain?.state === 'queued' || b.explain?.state === 'running') &&
      available(providerFor('review', p.repo)) &&
      hereHas(p.repo)
        ? [{ prio: p.explain.ahead ? 2 : 0, at: p.explain.queuedAt, go: () => startExplain(p) }] // one written ahead of time waits behind all else
        : []),
    ]),
    // a repository's Storybook set up (Design): on a machine with its checkout, like a run of its tickets
    ...Object.entries(state.visualsSetup ?? {})
      .filter(
        ([repo, t]) =>
          t.state === 'queued' && !children.has(`setup:${repo}`) && available(t.provider ?? providerFor('exec', repo)),
      )
      .map(([repo, t]) => ({
        prio: 1,
        at: t.queuedAt,
        go: (on?: string) => void startSetup(repo, on),
        place: { repo, provider: t.provider ?? providerFor('exec', repo), prefer: t.machine },
      })),
    // Design's Components and Tokens conversations: like the setup's, on a machine with the checkout
    ...Object.entries(state.designChats ?? {})
      .filter(
        ([k, t]) =>
          t.state === 'queued' &&
          !children.has(`design-${k}`) &&
          available(t.provider ?? providerFor('exec', k.slice(k.indexOf(':') + 1))),
      )
      .map(([k, t]) => {
        const repo = k.slice(k.indexOf(':') + 1)
        return {
          prio: 1,
          at: t.queuedAt,
          go: (on?: string) => void startChat(k.slice(0, k.indexOf(':')) as ChatView, repo, on),
          place: { repo, provider: t.provider ?? providerFor('exec', repo), prefer: t.machine },
        }
      }),
    ...Object.values(state.execs)
      .filter(
        (r) =>
          r.state === 'queued' && !r.planning && !orphaned.has(runKey(r)) && canRun(r, 'exec', r.repo) && waited(r),
      )
      .map((r) => ({ prio: 0, at: r.queuedAt, go: (on?: string) => startExec(r, on), exec: r })),
    ...Object.entries(state.base)
      .filter(([repo, t]) => t.state === 'queued' && available(providerFor('review', repo)) && hereHas(repo))
      .map(([repo, t]) => ({ prio: 1, at: t.queuedAt, go: () => startBase(repo) })),
  ].sort((a, b) => a.prio - b.prio || a.at.localeCompare(b.at))
  // explanations and the codebase map are written here, in the checkout: queued without it, they say what they wait for
  for (const p of Object.values(state.prs))
    if (p.explain?.state === 'queued' && !hereHas(p.repo)) {
      const why = explainWaits(p.repo)
      if (p.explain.step !== why) {
        p.explain.step = why
        bus.emit('change')
      }
    }
  const slots = Math.min(state.settings.maxJobs, slotsHere(state.settings.maxJobs))
  for (const w of waiting) {
    const p: { repo: string; provider: ProviderId; prefer?: string; review?: boolean } | undefined = w.exec
      ? { repo: w.exec.repo, provider: placedFor(w.exec, 'exec', w.exec.repo), prefer: w.exec.machine }
      : w.place
    if (!p) {
      if (short || here >= state.settings.maxJobs) continue
      here++
      w.go()
      continue
    }
    // the machine its repository's route picks (the main server when it has the checkout), with room and the account
    // signed in as itself; the machine it ran on before first, where its worktree and session are
    // publishing off and enforced: only a machine whose build enforces it takes a run (an older one would let it publish)
    const to = place(
      p.prefer,
      { running: here, slots, freeMb: short ? 0 : freemem() / 1048576, lacks: p.repo in cloneState() },
      out,
      p.provider,
      p.repo,
      p.review,
      gateOn() && !publishOn(),
    )
    if (to === undefined) continue
    if (!to || to === fleet.machine) {
      here++
      w.go()
    } else {
      out.set(to, (out.get(to) ?? 0) + 1)
      w.go(to)
    }
  }
}

/** A run ended: the fixes it marked go into the ledger. Read on the machine it ran on (a worker answers `fixes-out`
 *  with patch text), recorded and written here, and only then are their marks deleted there (`fixes-taken`): what
 *  comes between the two (an answer that never arrives, a restart) leaves the mark, to be read again. Each fix is said
 *  on the PR it is for. Never throws. */
export async function collectFixes(
  repo: string,
  since: string,
  key: string,
  on?: { name: string; base: string },
  heads: string[] = [],
) {
  try {
    const got = on
      ? await call<{ head: string; sha: string; got: Harvest }[]>(
          on.base,
          token(),
          'POST',
          '/x/fixes-out',
          { repo, since, heads },
          180_000,
        )
      : await drain(config.repos[repo], since, heads)
    if (!got.length) return
    state.fixes ??= {}
    const kept: typeof got = [],
      changed: string[] = []
    for (const g of got) {
      const prs = Object.values(state.prs).filter((x) => x.repo === repo && x.head === g.head)
      const p = prs.find((x) => !x.closed)
      if (!p) {
        // closed: nothing can land it, so its mark goes. A branch no PR is known for yet: its mark waits for one
        if (prs.length) kept.push(g)
        continue
      }
      const pending = pendingFor(state.fixes, p.id)
      const r = record(state.fixes, p.id, g.head, g.got, { run: key, ...(on && { machine: on.name }) })
      if (r !== 'missing') kept.push(g)
      // the new fix, and the older ones it took the place of
      if (typeof r === 'object') changed.push(...[r, ...pending.filter((f) => f.state !== 'pending')].map((f) => f.id))
      const text =
        r === 'spent'
          ? `The fix marked at ${g.sha.slice(0, 9)} is already in the PR: nothing to land`
          : r === 'missing'
            ? `A fix was marked at ${g.sha.slice(0, 9)}, but Concierge couldn't take it: ${'missing' in g.got ? g.got.missing : ''}`
            : r === 'same'
              ? ''
              : `Fix taken for Publish: ${r.subjects.join('; ').slice(0, 300)} (${r.commits.length} commit${r.commits.length === 1 ? '' : 's'})`
      if (text) note(`pr:${p.id}`, { at: new Date().toISOString(), kind: r === 'missing' ? 'error' : 'event', text })
    }
    bus.emit('change')
    // where this machine may not write, the marks stay for the one that may
    if (!saveFirst(...changed.map((id) => `fixes/${id}`)) || !kept.length) return
    const marks = kept.map(({ head, sha }) => ({ head, sha }))
    await (
      on ? call(on.base, token(), 'POST', '/x/fixes-taken', { repo, marks }) : taken(config.repos[repo], marks)
    ).catch((e: Error) => console.warn(`fixes: marks left in the clone after ${key}, to be read again: ${e.message}`))
  } catch (e) {
    console.warn(`fixes: couldn't collect after ${key}: ${(e as Error).message}`)
  }
}
/** Once at start: pending fixes taken before harvest knew where the agent started (fixes.ts) are taken again from their
 *  last commit, so a fix holds only the agent's commits, not the PR's own old copies. Never throws. */
export async function reharvestPending() {
  // patches the old trim cut short (fixes.ts patchOf): rebuilt from their commits, and a failed one is pending again
  for (const f of Object.values(state.fixes ?? {}).filter((x) => x.state === 'pending' || x.state === 'failed')) {
    const dir = config.repos[f.pr.split('#')[0]]
    if (dir && (await repair(dir, f).catch(() => false)))
      note(`pr:${f.pr}`, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `Fix repaired (${f.subjects.join('; ').slice(0, 200)}): its patch had been saved cut short, so Publish couldn't apply it. It waits for Publish again`,
      })
  }
  // a pending copy of a fix that already ended (taken again by an earlier restart, fixes.ts record): the copy goes
  const all = Object.values(state.fixes ?? {})
  for (const f of all.filter((x) => x.state === 'pending')) {
    const was = all.find(
      (o) =>
        o !== f &&
        o.pr === f.pr &&
        ['landed', 'spent', 'failed'].includes(o.state) &&
        f.commits.every((c) => o.commits.includes(c)),
    )
    if (was)
      Object.assign(f, {
        state: 'superseded',
        endedAt: new Date().toISOString(),
        why: `a copy of ${was.id}, ${was.state} already`,
      })
  }
  for (const f of Object.values(state.fixes ?? {}).filter((x) => x.state === 'pending')) {
    const dir = config.repos[f.pr.split('#')[0]],
      last = f.commits.at(-1)
    if (!dir || !last) continue
    const h = await harvest(dir, f.head, last).catch(() => undefined)
    if (!h || 'missing' in h) continue // not this clone's to tell: left as it is
    if ('spent' in h) {
      Object.assign(f, { state: 'spent', endedAt: new Date().toISOString(), why: 'already in the PR' })
      continue
    }
    if (h.commits.length === f.commits.length) continue
    note(`pr:${f.pr}`, {
      at: new Date().toISOString(),
      kind: 'event',
      text: `Fix taken again: ${h.commits.length} of its ${f.commits.length} commits are the agent's (${h.subjects.join('; ').slice(0, 200)}); the rest were the PR's own`,
    })
    Object.assign(f, h)
  }
  save()
  bus.emit('change')
}
// held by a tool run on this PR (pipeline.ts locks): a land holds every PR it covers, so one above its tip still starts
export const landing = (p: Pr) => state.ops?.[p.id]?.state === 'running'

/** The tracked PRs below this one in its stack, bottom first: its explanation builds on theirs. */
export const below = (pr: Pr): Pr[] => {
  const i = pr.stack?.findIndex((s) => s.number === pr.number) ?? -1
  return i > 0
    ? pr
        .stack!.slice(0, i)
        .map((s) => state.prs[`${s.repo}#${s.number}`])
        .filter((p): p is Pr => !!p && !p.closed)
    : []
}
export const explainedNow = (p: Pr) => p.explain?.state === 'done' && p.explain.headSha === p.headSha

export function enqueueExplain(pr: Pr, fresh = false, ahead = false) {
  if (!config.repos[pr.repo] || children.has(`${pr.id}:explain`)) return
  if (pr.explain?.state === 'queued') {
    // asked for while it waited as a background one: it is now yours, and takes its place with your own work
    if (!ahead && pr.explain.ahead) {
      pr.explain.ahead = undefined
      save()
      bus.emit('change')
      pump()
    }
    return
  }
  // a stacked PR is explained on top of the ones below: those missing or out of date go first (pump keeps the order)
  for (const b of below(pr)) if (!explainedNow(b) && b.explain?.state !== 'running') enqueueExplain(b)
  const queuedAt = new Date().toISOString()
  pr.explain = transition(
    'explain',
    pr.id,
    queuedAt,
    {
      ...pr.explain,
      headSha: pr.headSha,
      fresh,
      queuedAt,
      error: undefined,
      step: 'Queued',
      ahead: ahead || undefined,
    } as ExplainTask,
    'queued',
    'queued',
  )
  save()
  bus.emit('change')
  pump()
}

export function startExplain(pr: Pr) {
  const key = `${pr.id}:explain`
  const task = pr.explain!
  const ctrl = new AbortController()
  children.set(key, { kill: () => (ctrl.abort(), true) })
  const ev = (to: JobState, cause: string, extra: Partial<ExplainTask> = {}) =>
    transition('explain', pr.id, task.queuedAt, task, to, cause, extra, { costUsd: task.costUsd })
  ev('running', 'started', {
    startedAt: new Date().toISOString(),
    endedAt: undefined,
    costUsd: undefined,
    landed: undefined,
  })
  save()
  bus.emit('change')
  let last = 0
  const progress = (step: string) => {
    task.step = step
    if (Date.now() - last > 400) {
      last = Date.now()
      bus.emit('change')
    } // throttle list pushes
  }
  explain(pr, {
    fresh: task.fresh,
    signal: ctrl.signal,
    progress,
    below: below(pr),
    landed: () => {
      task.landed = (task.landed ?? 0) + 1 // its address changes: the page asks for the explanation again
      save()
      bus.emit('change')
    },
  })
    .then((o) => {
      // a cached overlay for this head costs nothing and keeps its iteration
      const ran = o.createdAt >= task.startedAt!
      task.costUsd = ran ? o.costUsd : 0
      ev('done', ran ? 'explained' : 'cached', { iteration: o.iteration, step: undefined })
      if (ran && o.costUsd) addSpend(o.costUsd, providerFor('review', pr.repo))
    })
    .catch((e: Error) =>
      ctrl.signal.aborted
        ? ev('cancelled', 'cancelled', { step: undefined })
        : ev('failed', 'error', { error: e.message.slice(0, 400), step: undefined }),
    )
    .finally(() => {
      children.delete(key)
      task.endedAt = new Date().toISOString()
      save()
      bus.emit('change')
      bus.emit('explained', pr.id, task)
      pump()
    })
}

export const mapping = (repo: string) => ['running', 'queued'].includes(state.base[repo]?.state ?? '')

/** Explain once the codebase map is ready: now if it is, else after the map (starting it if needed). */
export function explainAfterBase(pr: Pr, startMap: boolean) {
  pr.explainAfterBase = true
  if (startMap && !mapping(pr.repo)) enqueueBase(pr.repo)
  save()
  bus.emit('change')
}

export function enqueueBase(repo: string, under?: string) {
  if (!config.repos[repo] || children.has(`base:${repo}`) || state.base[repo]?.state === 'queued') return
  const queuedAt = new Date().toISOString()
  state.base[repo] = transition(
    'base',
    repo,
    queuedAt,
    { ...state.base[repo], under, queuedAt, error: undefined, step: 'Queued' } as BaseTask,
    'queued',
    under ? `map ${under}` : 'queued',
  )
  save()
  bus.emit('health')
  pump()
}

export function cancelBase(repo: string) {
  byYou(() => children.get(`base:${repo}`)?.kill('SIGTERM'))
  const t = state.base[repo]
  if (t?.state === 'queued') transition('base', repo, t.queuedAt, t, 'cancelled', 'cancelled by you')
  save()
  bus.emit('health')
}

export function startBase(repo: string) {
  const key = `base:${repo}`,
    task = state.base[repo],
    ctrl = new AbortController()
  children.set(key, { kill: () => (ctrl.abort(), true) })
  const ev = (to: JobState, cause: string, extra: Partial<BaseTask> = {}) =>
    transition('base', repo, task.queuedAt, task, to, cause, extra, { costUsd: task.costUsd })
  ev('running', 'started', {
    startedAt: new Date().toISOString(),
    endedAt: undefined,
    done: 0,
    total: undefined,
    costUsd: 0,
  })
  save()
  bus.emit('health')
  let last = 0,
    charged = 0
  const charge = (usd: number) => {
    addSpend(usd - charged, providerFor('review', repo))
    charged = usd
  } // spend counts as batches finish
  defaultBranch(repo)
    .then((branch) => {
      task.branch = branch
      return mapBase(repo, config.repos[repo], branch, {
        signal: ctrl.signal,
        overBudget: () => overBudget() || !available(providerFor('review', repo)),
        under: task.under,
        progress: (step, done, total, cost) => {
          Object.assign(task, { step, done, total, costUsd: cost })
          charge(cost)
          if (Date.now() - last > 400) {
            last = Date.now()
            bus.emit('health')
            bus.emit('change')
          }
        },
      })
    })
    .then(() => ev('done', 'mapped', { step: undefined }))
    .catch((e: Error) =>
      ctrl.signal.aborted
        ? ev('cancelled', 'cancelled', { step: undefined })
        : ev('failed', 'error', { error: e.message.slice(0, 300), step: undefined }),
    )
    .finally(() => {
      children.delete(key)
      task.endedAt = new Date().toISOString()
      // explanations waiting on this map run now (fresh, so they use it); a failed map releases them too
      for (const p of Object.values(state.prs))
        if (p.repo === repo && p.explainAfterBase && task.state !== 'cancelled') {
          p.explainAfterBase = false
          enqueueExplain(p, !!loadOverlay(p))
        }
      save()
      bus.emit('health')
      bus.emit('change')
      pump()
    })
}

export const cancelExplain = (pr: Pr) => {
  byYou(() => children.get(`${pr.id}:explain`)?.kill('SIGTERM'))
  if (pr.explain?.state === 'queued')
    transition('explain', pr.id, pr.explain.queuedAt, pr.explain, 'cancelled', 'cancelled by you')
  save()
  bus.emit('change')
}

export const LABEL: Record<JobKind, string> = {
  review: 'Review',
  revise: 'Revise',
  post: 'Posting review to GitHub',
  approve: 'Approving on GitHub',
  publish: 'Pushing fixes and posting replies',
  reply: 'Your reply',
}
// Running a PR's tests runs its code, in a container that holds your tokens: only on your own PRs (revise), and only
// one targeted repro at a time; whole suites, typecheck and lint are the PR's CI. A review of someone else's PR reads
// the code and its CI results instead.
export const RUN_TESTS = [
  'Bash(uv run:*)',
  'Bash(uv sync:*)',
  'Bash(timeout:*)',
  'Bash(pnpm exec vitest:*)',
  'Bash(*/.venv/bin/pytest:*)',
]
export const CRIT_URL = /(?:crit daemon at|[Cc]rit is (?:open |up )?at) \*{0,2}https?:\/\/[\w.-]+:(\d{4,5})/

/** What this part does when the server starts (server/runner.ts calls each part's, in order). */
export function startOrchestrator() {
  every('rebalance', () => rebalance(), 30_000)
  watchClaudePlan((p) => !!planSpent(p))
  watchers.push(limitWatch)
  setInterval(() => {
    if (!fleet.elsewhere())
      for (const a of accounts())
        if (a.kind === 'claude' && (planSpent(a.id) || limitedUntil(a.id))) void probePlan(a.id)
  }, 5 * 60_000).unref()
  every('pump', () => pump(), 30_000)
  // the runs a restart cut wait for this machine to know whether it may write (store.ts recoverRuns): asked until it
  // does. Their feeds are read first: one that continues is told what it already sent, from its feed
  let asking: NodeJS.Timeout | undefined
  const askForCut = () => {
    if (asking || recoverRuns()) return
    asking = setInterval(() => {
      // (not yet, another machine holds the lease, or the newest state is still asked for: asked again, cheaply)
      if (!fleet.mayWrite() || heldOnCopy()) return
      clearInterval(asking)
      asking = undefined
      void Promise.all(runsNow().map((r) => loadActivity(r.key).catch(() => {}))).then(() => {
        recoverRuns()
        save()
        bus.emit('change')
        bus.emit('exec')
        pump()
      })
    }, 1000).unref()
  }
  askForCut()
  onTookBack.push((keys) => {
    stopReplaced(keys)
    askForCut() // (still held at this moment, so it asks: what the newest state calls running is picked up)
  })

  void agentHomesReady().then(() => {
    homeReady = true
    pump()
  })
}
