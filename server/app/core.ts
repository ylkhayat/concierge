import { helpers, ownBranches, openTasks, type Branch, type Helper } from '../background.ts'
import { stackEndedEarly, stackWordHolds } from '../side.ts'
import { type Lane, type Plan } from '../pipeline.ts'
import { alignStacks, followRemote, linkStacks, markBehind, ops, type Op } from '../actions.ts'
import { critFor, statusOf, type Crit, type Status } from '../crit.ts'
import { ghBudget, githubTraffic, outside, poll, slowedUntil } from '../github.ts'
import { hookLive } from '../hooks.ts'
import { trackTurns } from '../turns.ts'
import { decisionsOnly, noPublish, type NextSteps } from '../next.ts'
import { alertAs, condition } from '../alerts.ts'
import { outsideAction } from '../../shared/alerts.ts'
import { pins } from '../pins.ts'
import { fleet } from '../fleet.ts'
import { machines } from '../machines.ts'
import {
  routing,
  waitingOn,
  queuedWhy,
  windowsFor,
  bus,
  note,
  enqueue,
  enqueueExplain,
  pump,
  running,
  waitReason,
} from '../runner.ts'
import { loadBase } from '../explain.ts'
import { aheadCandidates } from '../explainAhead.ts'
import { belongsTo } from '../worktrees.ts'
import { ciRed, flowInOf, flowOf, saidOf, workLeft, type Flow } from '../flow.ts'
import { fill } from '../config.ts'
import { accounts } from '../providers.ts'
import { pendingFor } from '../fixes.ts'
import { groupBy, onePass, perPass } from '../onePass.ts'
import { slot } from '../roles.ts'
import { reviewIn, missingFor } from '../setup.ts'
import { config, overBudget, save, spentToday, state, type BaseTask, type Pr, today } from '../store.ts'
import { every } from '../every.ts'
import { unawaited } from '../unawaited.ts'
import { gateOn, publishOn, waitingForPublish } from '../publish.ts'
import { agentWork, ciChanges, prTarget } from './alertsFeed.ts'
import { planOf } from './drive.ts'
import { replanningWhy } from './drivers.ts'
import { answeredAt, driveKey, driveOf } from './handoff.ts'
import { type Linked, linksOfPr } from './linked.ts'
import { autoReviews } from './logins.ts'
import { treeChain } from './selfCheck.ts'
import { stackRunOf } from './stackMoves.ts'
import { dropClosed } from './stream.ts'
import { autoClean, cap, silent, ticketViews } from './ticketBoard.ts'
import { flushHooks, heartbeat, hookBusy, refreshBaseMaps } from './webhookIntake.ts'
import { draftsFor } from '../replies.ts'
import { countsOf } from '../held.ts'
import { prSig, snoozedView, type Snoozed } from '../snooze.ts'
import { viewOf } from '../threads.ts'
import { viewOf as notesOf } from '../notes.ts'
import { viewFlow } from '../flow.ts'
import type { Held } from '../../shared/publish.ts'
import type { Silent } from '../../shared/workState.ts'

export type Queued = { why: string; until?: number; signIn?: { machine: string; account: string } } // why queued work hasn't started, when it should, and the sign-in it waits for (queuedWhy)
export type PrView = Omit<Pr, 'body' | 'bodyHtml'> & {
  replied?: Record<string, { state: 'draft' | 'posted' | 'failed'; at: string; body?: string }>
  fixWaiting?: boolean
  held?: Held // what Publish would send of it: fixes to push, replies to post (shared/publish.ts says it)
  fixLandedAt?: string
  notes?: import('../notes.ts').NoteView[] // the notes on its Board's boxes, yours and the agent's (notes.ts)
  turns?: Record<string, import('../threads.ts').ThreadView> // by thread id: your turns on it and what the agent concluded (threads.ts)
  replanning?: string
  aside?: boolean
  snoozed?: Snoozed // out of the Inbox until it changes or a time comes (snooze.ts)
  queued?: Queued
  hasBody: boolean
  background: number
  status: Status
  flow: Flow
  missing: string[]
  crit?: Crit
  op?: Op
  repoPath?: string
  codebaseMap?: { task?: BaseTask; mappedAt?: string }
  linked: Linked[]
  waiting?: { label: string; why: string; until?: number }
  pinned?: boolean
  stackRun?: 'queued' | 'running'
  silent?: Silent // its agent, or its stack's, stopped saying anything (shared/workState.ts)
  stackUnfinished?: string
  stackWorking?: boolean
  stackHelper?: Helper
  stackRoot?: { since: string; branches: Branch[] }
  stackAnswered?: string
  critOff?: boolean
  driven?: string
  rerequestOn?: boolean
  lane?: Lane
  plan?: Omit<Plan, 'lanes'>
}
/** An error in a few words, with what is under Node's bare "fetch failed" (ENOTFOUND: no DNS, a timeout, a reset). */
export const whyFailed = (e: unknown) => {
  const c = (e as { cause?: { code?: string; message?: string } }).cause
  return (e as Error).message + (c ? ` (${c.code ?? c.message})` : '')
}
export const health: { lastPollAt?: string; pollError?: string; polling: boolean } = { polling: false }
export const healthView = () => ({
  ...health,
  autoStart: state.autoStart,
  running: running(),
  waiting: waitReason(),
  settings: state.settings,
  // the publishing switch (publish.ts): what it is, whether it is enforced, and what an automatic path holds for it
  publish: publishOn(),
  publishGate: gateOn(),
  publishWaiting: waitingForPublish(),
  spentToday: spentToday(),
  overBudget: overBudget(),
  base: state.base,
  github: ghBudget,
  traffic: githubTraffic(),
  routing: routing(),
  now: accountNow(),
  // the last 7 days of agent spend, oldest first, for the sidebar meter
  spendDays: Array.from({ length: 7 }, (_, i) => {
    const day = new Date(Date.now() - (6 - i) * 86400_000).toLocaleDateString('en-CA')
    return { day, usd: Math.round((state.spend[day] ?? 0) * 100) / 100 }
  }),
})
export type Health = ReturnType<typeof healthView>

/** The account the agents use now (the one most kinds of work go to), its plan windows and today's use: the sidebar's chip. */
export function accountNow() {
  const r = routing()
  // the account your agents' own work runs on (Ship's, else Review's), as chosen in Settings → Accounts, or the one
  // standing in for it: not a count over every kind of work, where the small model's quick calls (often another
  // account) could outvote it and the bar named an account the agents weren't on
  const main = r.find((x) => x.work === 'exec') ?? r.find((x) => x.work === 'review')
  const id = main?.using ?? 'claude',
    a = accounts().find((x) => x.id === id)
  const standIn = main && main.chosen !== main.using ? main : undefined
  return {
    id,
    label: a?.label ?? id,
    kind: a?.kind ?? 'claude',
    windows: windowsFor(id),
    today: state.spendBy?.[today()]?.[id],
    standingInFor: standIn?.chosenLabel,
    why: standIn?.why,
  }
}
export const days = (n: number) =>
  Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400_000).toLocaleDateString('en-CA'))

export const critOfView = (p: Pr) => {
  const repoPath = config.repos[p.repo]
  const crit = repoPath
    ? critFor(
        { port: p.job?.critPort, key: p.job?.critKey },
        config.agent.worktree && fill(config.agent.worktree, { repoPath, number: p.number, repo: p.repo }),
      )
    : undefined
  // a review another machine ran: its crit is there, reached at that machine's tailnet address
  const base = crit?.machine ? machines.get(crit.machine)?.base : undefined
  return base ? { ...crit!, host: new URL(base).hostname } : crit
}
/** Every PR as the page sees it, each stack's with its lane and the stack's plan (pipeline.ts) on it. */
export const views = (): PrView[] => onePass(viewsNow)
function viewsNow(): PrView[] {
  const vs = baseViews(),
    byId = new Map(vs.map((v) => [v.id, v])),
    done = new Set<string>()
  for (const v of vs) {
    const p = state.prs[v.id]
    if (!p || p.closed || !((p.stack?.length ?? 0) > 1 || state.driven?.[p.id])) continue
    const key = driveKey(p)
    if (done.has(key)) continue
    done.add(key)
    const {
      chain,
      plan: { lanes, ...plan },
    } = planOf(p, byId)
    for (const m of chain) {
      const mv = byId.get(m.id)
      if (mv) {
        mv.lane = lanes[m.id]
        mv.plan = plan
      }
    }
  }
  return vs
}
/** What the board's feedback reads beside the threads (PrView): each drafted or posted reply by the comment it answers,
 *  whether a fix waits for Publish, and when one last landed. */
/** How many fixes and replies wait for Publish on it. */
export const heldCounts = (id: string) => countsOf(pendingFor(state.fixes, id), draftsFor(state.replies, id))
/** The fingerprint of a pull request or of a whole stack ("pr:<id>", "stack:<repo>#<bottom>") as it is now. */
export function sigOfPrKey(key: string): string | undefined {
  const id = key.slice(key.indexOf(':') + 1),
    p = state.prs[id]
  if (!p) return undefined
  const all = key.startsWith('stack:') && p.stack ? p.stack.map((x) => state.prs[`${x.repo}#${x.number}`]) : [p]
  return prSig(
    all.filter((x) => !!x),
    heldCounts,
  )
}
function snoozedPr(p: Pr): Snoozed | undefined {
  if (!state.snoozed) return undefined
  const keys = [`pr:${p.id}`, ...(p.stack ? [`stack:${p.repo}#${p.stack[0].number}`] : [])]
  for (const k of keys) {
    const s = snoozedView(state.snoozed[k], () => sigOfPrKey(k))
    if (s) return s
  }
  return undefined
}
export function feedbackOf(
  id: string,
): Pick<PrView, 'replied' | 'fixWaiting' | 'held' | 'fixLandedAt' | 'turns' | 'notes'> {
  const held = heldCounts(id)
  const turns = viewOf(state.threads ?? {}, id),
    notes = notesOf(state.notes ?? {}, id)
  const replies = perPass('repliesByPr', '', () => groupBy(Object.values(state.replies ?? {}), (r) => r.pr)),
    fixes = perPass('fixesByPr', '', () => groupBy(Object.values(state.fixes ?? {}), (f) => f.pr))
  const rs = (replies.get(id) ?? []).filter((r) => r.comment)
  const landed = (fixes.get(id) ?? [])
    .filter((f) => f.state === 'landed')
    .map((f) => f.endedAt ?? f.at)
    .sort()
    .at(-1)
  return {
    ...(rs.length && {
      replied: Object.fromEntries(
        rs
          .sort((a, b) => a.at.localeCompare(b.at))
          .map((r) => [
            String(r.comment),
            {
              state: r.state,
              at: r.endedAt ?? r.at,
              body: r.body.replace(/^\[!\[Generated by[^\n]*\n+/, '').slice(0, 600),
            },
          ]),
      ),
    }),
    ...(held.fixes && { fixWaiting: true }),
    ...((held.fixes || held.replies) && { held }),
    ...(landed && { fixLandedAt: landed }),
    ...(turns && { turns }),
    ...(notes && { notes }),
  }
}
export const baseViews = (): PrView[] => onePass(baseViewsNow)
function baseViewsNow(): PrView[] {
  const critOff = reviewIn() === 'concierge' // reviews read in Concierge: no crit to show or open
  const maps = new Map<string, string | undefined>()
  const mappedAt = (repo: string) => {
    if (!maps.has(repo)) maps.set(repo, loadBase(repo)?.mappedAt)
    return maps.get(repo)
  }
  const tickets = ticketViews() // once per update: every PR's linked ticket reads from it
  // the stacks one agent is resolving now (Answer the stack): every PR of one shows it, in the list and on its page
  const driving = new Map(
    Object.values(state.execs)
      .filter((r) => r.ids[0]?.startsWith('STACK-') && (r.state === 'running' || r.state === 'queued'))
      .map((r) => [r.ids[0], r.state as 'queued' | 'running']),
  )
  // the stacks whose agent says nothing any more: each of their PRs is at work with it, and stands as it does
  const silentStacks = new Map(
    Object.values(state.execs).flatMap((r) => {
      const quiet = r.state === 'running' && r.ids[0]?.startsWith('STACK-') && silent.get(`exec:${r.id}`)
      return quiet ? [[r.ids[0], quiet] as const] : []
    }),
  )
  // which PRs of a running stack something is on right now: the stack agent's live subagents, one per PR they name
  // the stack agent itself (its own latest commands), on the stack's bottom PR: the circuit draws it as the root
  const roots = new Map(
    Object.values(state.execs)
      .filter((r) => r.ids[0]?.startsWith('STACK-') && r.state === 'running')
      .map((r) => [r.ids[0], { since: r.startedAt ?? r.queuedAt, branches: ownBranches(`exec:${r.id}`) }]),
  )
  const onIt = new Map(
    Object.values(state.execs)
      .filter((r) => r.ids[0]?.startsWith('STACK-') && r.state === 'running')
      .map((r) => [r.ids[0], helpers(`exec:${r.id}`)]),
  )
  return (
    Object.values(state.prs)
      // a merged or closed one leaves the list at once (it stayed three days under Done, among the work still to do): its
      // ticket keeps it in sight, under Done in Ship. One an agent is still working on (your words after the merge) stays until that ends
      .filter((p) => !p.dismissed && (!p.closed || p.job?.state === 'running' || p.job?.state === 'queued'))
      .map((p) => {
        const repoPath = config.repos[p.repo]
        const crit = critOfView(p)
        // a Publish that failed before the stack's agent last worked here is history, not something waiting on you
        const op0 = ops.get(p.id),
          op = op0?.state === 'failed' && p.byStack && p.byStack.at > (op0.endedAt ?? op0.at) ? undefined : op0
        // the description is fetched when you open it (/prs/:id/body): the live list stays small
        const { body, bodyHtml: _html, lastSaid: _said, ...pr } = p
        // and the job without what only the server reads (its prompt, the last run's words and steps): the list is sent
        // again on every change, so each byte here costs on both ends
        if (pr.job) {
          const { prompt: _p, lastWords: _w, lastSteps: _s, ...job } = pr.job
          pr.job = { ...job, ...(job.summary && { summary: cap(job.summary, 1500) }) } as typeof pr.job
        }
        const waiting = p.job?.state === 'queued' ? waitingOn(p.job, p.mine ? 'revise' : 'review', p.repo) : undefined
        // queued: why it hasn't started (and when it should), shown on the PR
        const below =
          p.job?.state === 'queued' &&
          p.job.after &&
          ['queued', 'running'].includes(state.prs[p.job.after]?.job?.state ?? '')
            ? `#${state.prs[p.job.after].number}`
            : undefined
        const stackHeld = p.job?.state === 'queued' && !!stackRunOf(p)
        const queued =
          p.job?.state === 'queued'
            ? stackHeld
              ? {
                  why: `the stack's agent is working this stack: this waits until it ends (what you say to #${p.number} goes to it)`,
                }
              : queuedWhy(p.job, p.mine ? 'revise' : 'review', below, p.repo)
            : undefined
        const stackRun =
          driving.size && p.stack && p.stack.length > 1 && !p.closed ? driving.get(driveKey(p)) : undefined
        const stackAnswered = answeredAt(p)
        // the stack's agent stopped before it finished (a restart, a provider that failed): offer to go on, not its half-done asks
        const lastDrive =
          !stackRun && p.mine && p.stack && p.stack.length > 1 && !p.closed ? driveOf(driveKey(p)) : undefined
        const early = stackEndedEarly(lastDrive)
          ? treeChain(p)
              .filter((x) => {
                const s = state.prs[`${x.repo}#${x.number}`]?.byStack
                return s?.run === lastDrive!.id && (s.state === 'working' || s.state === 'check-failed')
              })
              .map((x) => `#${x.number}`)
          : undefined
        const stackUnfinished =
          lastDrive && (lastDrive.state === 'failed' || lastDrive.state === 'interrupted')
            ? (lastDrive.error ?? 'it stopped').slice(0, 300)
            : early
              ? `It ended before it said it was done${early.length ? `: ${early.join(', ')} still open` : ''}`
              : undefined
        const stackHelper = stackRun === 'running' ? onIt.get(driveKey(p))?.get(p.number) : undefined,
          stackWorking = stackHelper?.state === 'working'
        const stackRoot =
          stackRun === 'running' && treeChain(p)[0]?.number === p.number ? roots.get(driveKey(p)) : undefined
        // what the stack's agent did on it (its "PR #N: …" lines): the PR's own state while newer than the PR's own last
        // run, live as the stack works. Not what that last run left ("30 comments wait on you"), so no per-PR step or
        // "next" to start again from the PR itself (CLAUDE.md "One state per PR")
        // a fix in the ledger waits for Publish, whatever ran on the PR since: a later run of its own (asked to post the
        // replies) found the push not landed and asked again, and Go ahead only woke it to ask once more, a loop
        // newer feedback than any of it (a review asking for changes after the fixes and drafts were made): the PR's own
        // state, threads waiting on you, wins; they land with the next Publish once those are answered too
        const { said } = saidOf({
          mine: !!p.mine,
          held: [...pendingFor(state.fixes, p.id), ...draftsFor(state.replies, p.id)],
          feedbackAt: p.feedbackAt,
          byStack: p.byStack,
          wordHolds: !!p.mine && stackWordHolds(p),
        })
        if ((stackAnswered || stackUnfinished) && pr.job) pr.job = { ...pr.job, next: undefined } // unfinished: its notes aren't asks yet
        // and its flow and status read it so too: the agent no longer "asks you" what the stack's answer covered
        const q0 = (stackAnswered || stackUnfinished) && p.job ? { ...p, job: { ...p.job, next: undefined } } : p // answered with the stack: nothing asked any more
        // yours: pushing and posting are Publish's alone, so an agent's publish steps are never asks
        // and on a PR of a stack, only decisions are asks: work left is the pass's (Drive), never orange
        const asksOf = (n: NextSteps) => (p.stack && p.stack.length > 1 ? decisionsOnly(n) : noPublish(n))
        if (p.mine && pr.job?.next) pr.job = { ...pr.job, next: asksOf(pr.job.next) }
        const q =
          p.mine && q0.job?.next
            ? {
                ...q0,
                job: {
                  ...q0.job,
                  next: asksOf(q0.job.next),
                  publishLeft:
                    !(p.stack && p.stack.length > 1) &&
                    q0.job.next.steps?.some((x) => x.kind === 'publish' && x.checked),
                },
              }
            : q0 // in a stack only the ledger is published: a run's word to push means nothing there
        // a PR of a stack whose agent left work to do (not a decision): the pass's to take (Drive), never ready on a guess
        const left =
          (!said || said.flow.state === 'waiting') && p.mine && p.stack && p.stack.length > 1 && p.job?.state === 'done'
            ? (q0.job?.next?.steps ?? []).filter((x) => x.kind === 'do' && agentWork(q0.job?.next, x.text))
            : []
        const snoozed = snoozedPr(p)
        const work = !(q.job?.next?.steps ?? []).length ? workLeft(left.map((x) => x.text)) : undefined
        return {
          ...pr,
          ...(p.mine && feedbackOf(p.id)),
          ...(state.driven?.[p.id] && { driven: state.driven[p.id].at }),
          ...(p.stack && p.stack.length > 1 && state.rerequest?.[driveKey(p)] && { rerequestOn: true }),
          ...(critOff && { critOff }),
          ...(replanningWhy({ p }) && { replanning: replanningWhy({ p }) }),
          ...(stackRun && { stackRun }),
          silent: (p.job?.state === 'running' && silent.get(p.id)) || (stackRun && silentStacks.get(driveKey(p))),
          ...(stackUnfinished && { stackUnfinished }),
          ...(stackWorking && { stackWorking }),
          ...(stackHelper && { stackHelper }),
          ...(stackRoot && { stackRoot }),
          ...(stackAnswered && { stackAnswered }),
          waiting,
          queued,
          pinned: `pr:${p.id}` in pins(),
          aside: !!state.aside?.some(
            (k) => k === `pr:${p.id}` || (!!pr.stack && k === `stack:${p.repo}#${pr.stack[0].number}`),
          ),
          ...(snoozed && { snoozed }),
          hasBody: !!body?.trim(),
          background: openTasks(p.id),
          repoPath,
          crit,
          linked: linksOfPr(p, tickets),
          op,
          ...viewFlow({
            closed: !!p.closed,
            conflict: !!p.mine && !p.closed && p.mergeable === 'CONFLICTING',
            said,
            red: !!p.mine && ciRed(p),
            approved: p.reviewDecision === 'APPROVED',
            awaiting: p.awaiting ?? 0,
            work,
            own: () => ({
              status: statusOf(q, crit, !!repoPath, op),
              flow: flowOf(flowInOf(q, crit, !!repoPath, op, critOff)),
            }),
          }),
          missing: missingFor(slot(p.mine ? 'revise' : 'review')),
          codebaseMap: repoPath ? { task: state.base[p.repo], mappedAt: mappedAt(p.repo) } : undefined,
        }
      })
  )
}

export let pollAgain = false
/** Another part took the asked-for poll, or asks for one (the name is read-only outside this module). */
export const setPollAgain = (v: boolean) => {
  pollAgain = v
}
let lapsedSeen = state.claudeLoginLapsed // a lapse already known at start was alerted before
let followed = false
export let lastPollAt = 0
export let lastFullAt = 0 // the last full sync (every repository read, hooked or not)
export const SAFETY_EVERY = 10 * 60_000 // while webhooks deliver, a full sync this often: the net for a delivery that never came
/** A repository its webhook carries now: Concierge made its hook, and it delivered (an event or the heartbeat ping) lately. */
export const hooked = (repo: string) => !!state.hooks?.repos[repo] && hookLive(repo)
export async function doPoll(forced?: unknown) {
  if (fleet.elsewhere()) return // a worker: the control plane polls, once for all machines (GitHub's budget is shared)
  // a poll asked for while one runs (or while a webhook's PRs are read) is not dropped: it runs right after
  if (health.polling || hookBusy) {
    pollAgain = true
    return
  }
  // GitHub's budget nearly spent (it is shared with your own gh): every 5 minutes instead of every minute, until it resets
  if (forced !== true && (ghBudget.remaining ?? 5000) < 500 && Date.now() - lastPollAt < 5 * 60_000) return
  // GitHub said slow down: nothing is asked until its wait is over (asking anyway only makes the wait longer)
  if (slowedUntil()) return
  // webhooks deliver: between full syncs, a light one, which leaves the hooked repositories to them (github.ts poll)
  const light =
    forced !== true && Object.keys(state.hooks?.repos ?? {}).some(hooked) && Date.now() - lastFullAt < SAFETY_EVERY
  lastPollAt = Date.now()
  if (!light) lastFullAt = lastPollAt
  health.polling = true
  try {
    bus.emit('health')
    await syncNow(light)
  } finally {
    // whatever failed on the way, the next sync and the webhooks go on: nothing else clears this
    health.lastPollAt = new Date().toISOString()
    health.polling = false
    bus.emit('change')
    bus.emit('health')
    if (pollAgain) {
      pollAgain = false
      unawaited('poll prs', doPoll())
    } else unawaited('hooks', flushHooks())
  }
}
/** One sync, and what follows it: a failure to read GitHub is said on the page, not thrown. */
async function syncNow(light: boolean) {
  try {
    const openBefore = new Set(
      Object.values(state.prs)
        .filter((p) => !p.closed)
        .map((p) => p.id),
    )
    const { fresh } = await poll(light ? { skip: hooked } : {})
    afterSync(fresh, openBefore)
    if (!light) void heartbeat()
    health.pollError = undefined
  } catch (e) {
    health.pollError = whyFailed(e)
  }
  condition('github', 'GitHub sync', health.pollError && `GitHub sync is failing: ${health.pollError.slice(0, 160)}`)
  if (state.claudeLoginLapsed && state.claudeLoginLapsed !== lapsedSeen) {
    lapsedSeen = state.claudeLoginLapsed
    alertAs(
      { kind: 'system', id: 'claude-login', label: 'Claude sign-in', title: 'Claude sign-in' },
      {
        action: 'signin-broken',
        tone: 'warn',
        needs: true,
        source: { kind: 'concierge', name: 'Claude' },
        detail: 'agents use the token instead: sign in again',
        text: 'The claude.ai sign-in stopped working: agents use the token instead. Sign in again under Settings → Accounts.',
      },
    )
  }
  dropClosed()
  pump()
}

/**
 * What follows reading PRs from GitHub, whether a poll read them or a webhook named them: others' doings into each
 * PR's Activity and the alerts, a new review request alerted (and started, with auto-review), worktrees of a PR that
 * just closed, a new head explained, stacks aligned. One path, so a webhook changes nothing in how it is told.
 */
export function afterSync(fresh: string[], openBefore: Set<string>) {
  {
    // a PR that just merged or closed: its worktrees go (the rules still keep anything with work in it)
    const justClosed = Object.values(state.prs).filter((p) => p.closed && openBefore.has(p.id))
    if (state.autoClean && justClosed.length)
      void autoClean(`${justClosed.map((p) => `#${p.number}`).join(', ')} closed`, (w) =>
        justClosed.some((p) => belongsTo(w, p)),
      )
    // said here, once, however it was seen: by the full sync, or by a webhook that named it
    for (const p of justClosed) {
      const text = p.merged ? `Merged into ${p.base}` : 'Closed without being merged'
      note(`pr:${p.id}`, { at: p.closedAt ?? new Date().toISOString(), kind: 'event', text })
      alertAs(prTarget(p), {
        action: p.merged ? 'merged' : 'closed',
        tone: p.merged ? 'ok' : 'info',
        source: { kind: 'github' },
        text,
      })
    }
    ciChanges()
    trackTurns() // a PR whose head moved: how it changed direction, in the background
    // what others did since the last sync goes into each PR's Activity, as outside events
    for (const e of outside.splice(0)) {
      note(e.id, { at: e.at ?? new Date().toISOString(), kind: 'event', who: e.who, text: e.text })
      const p = state.prs[e.id]
      if (p) {
        const o = outsideAction(e.text, e.who),
          mine = p.mine && !e.info
        alertAs(prTarget(p), {
          action: o.action,
          detail: o.detail,
          tone: mine ? 'you' : 'info',
          needs: mine && o.action !== 'pushed',
          source: {
            kind: e.who ? 'person' : 'github',
            ...(e.who && { name: e.who.split(', ')[0], ...(e.who === p.author.login && { avatar: p.author.avatar }) }),
          },
          text: e.who ? `${e.who}: ${e.text}` : e.text,
        })
      }
    }
    // First ever poll: show the backlog but only auto-run requests that arrive from now on.
    if (!state.seeded) {
      state.seeded = true
      save()
    } else
      for (const id of fresh) {
        const pr = state.prs[id]
        if (!pr) continue
        if (!pr.mine)
          alertAs(prTarget(pr), {
            action: 'review-requested',
            tone: 'you',
            needs: true,
            source: { kind: 'person', name: pr.author.login, avatar: pr.author.avatar },
          })
        if (state.autoStart && autoReviews(pr)) enqueue(pr)
      }
    // a PR an agent already reviewed, pushed to since and not yet decided on: the review read a head that's gone, so it
    // runs again on the new one (in the same session), whether or not Auto-review is on. You already had it reviewed;
    // a verdict you gave stops this (statusOf is 'reviewed' then, until they ask again)
    for (const p of Object.values(state.prs))
      if (p.job?.reviewDone && p.job.headSha && p.job.headSha !== p.headSha && autoReviews(p)) enqueue(p, 'review')
    // a new head on an explained PR (your push, a resolved conflict, a rebase, someone else's commit): explain it,
    // building on the previous iteration, only for a PR you switched following on for (otherwise explain runs when you ask)
    for (const p of Object.values(state.prs)) {
      const e = p.explain
      if (
        e &&
        !p.closed &&
        p.explainFollow === true &&
        e.headSha !== p.headSha &&
        (e.state === 'done' || e.state === 'failed')
      )
        enqueueExplain(p)
    }
    // the tour of a PR of yours, or one you were asked to review, written before you open it (explainAhead.ts)
    const open = Object.values(state.prs)
    for (const p of aheadCandidates(open, {
      on: config.explainAhead !== false,
      overBudget: overBudget(),
      spentToday: spentToday(),
      dailyBudget: state.settings.dailyBudgetUsd,
      hasRepo: (r) => !!config.repos[r],
      queued: open.filter((x) => x.explain?.ahead && (x.explain.state === 'queued' || x.explain.state === 'running'))
        .length,
    }))
      enqueueExplain(p, false, true)
    refreshBaseMaps().catch((e) => console.error('codebase map:', e.message))
    // a stack of yours with a branch left behind (a push into its middle) is aligned at once; on the first poll after a
    // start (a deploy, a hand-over from the other machine), your checkout catches up with GitHub too
    markBehind(Object.values(state.prs)).then(
      () => {
        bus.emit('change')
        alignStacks(Object.values(state.prs))
        for (const p of linkStacks(Object.values(state.prs)))
          alertAs(prTarget(p), {
            action: 'stack-unlinked',
            tone: 'warn',
            source: { kind: 'github' },
            detail: `built on #${p.stack![p.stack!.findIndex((s) => s.number === p.number) - 1]?.number ?? '?'}`,
            text: `Not in its stack on GitHub: it is built on #${p.stack![p.stack!.findIndex((s) => s.number === p.number) - 1]?.number ?? '?'}, but reviewers see it on its own. Link into stack puts it there.`,
          })
      },
      (e) => console.error('stack check:', e.message),
    )
    if (!followed) {
      followed = true
      followRemote(Object.values(state.prs)).catch((e) => console.error('follow remote:', e.message))
    }
  }
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startCore() {
  // remember each live crit session's key, so its counts survive the daemon stopping: done here, every 10s, never
  // while reading the views (a read path that writes is how a page refresh used to change what's saved)
  every(
    'crit keys',
    () => {
      let changed = false
      for (const p of Object.values(state.prs)) {
        if (!p.job || p.closed) continue
        const crit = critOfView(p)
        if (
          crit?.live &&
          crit.sessionKey &&
          (p.job.critKey !== crit.sessionKey || (crit.cwd && p.job.critCwd !== crit.cwd))
        ) {
          p.job.critKey = crit.sessionKey
          p.job.critCwd = crit.cwd ?? p.job.critCwd
          changed = true
        }
      }
      if (changed) save()
    },
    10_000,
  )
}
