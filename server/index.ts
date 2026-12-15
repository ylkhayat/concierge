// first: the keys every machine shares go into the environment before any module reads it
import { HOOKS_DIR, runTag, linkStoreTypes, writeGate, shrinkPool } from './gate.ts'
import { markNotWaiting, settled as needsNoReply } from './judge.ts'
import { reviewStack, type StackItem } from './stackSteps.ts'
import { FEATURES, skillFor, skillPath } from './method.ts'
import './sharedEnv.ts'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { watch as fsWatch } from 'node:fs'
import {
  helpers,
  ownBranches,
  openTasks,
  view as bgView,
  type Branch,
  type Helper,
  stopOf as bgStopOf,
  viewOf as bgViewOf,
  type BgTask,
} from './background.ts'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { driveStepOf, fixRef, gitAsk, gitStep, stackEndedEarly, stackWordHolds } from './side.ts'
import { planStack as pipelinePlan, type Lane, type Member, type Plan } from './pipeline.ts'
import { commandFor, scanSkills } from './skillScan.ts'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { live, stale } from './live.ts'
import { storybookFile } from './visuals.ts'
import {
  asRun,
  brief as workBrief,
  component,
  driverOf,
  liveOther,
  remember as rememberWork,
  shippedByMerge,
  workFor,
  type WorkRun,
  type WorkStore,
} from './work.ts'
import { compress } from 'hono/compress'
import { createGzip, constants as zconst } from 'node:zlib'
import { etag } from 'hono/etag'
import { bodyLimit } from 'hono/body-limit'
import { basicAuth } from 'hono/basic-auth'
import {
  actionsFor,
  alignStacks,
  followRemote,
  linkStacks,
  markBehind,
  ops,
  landStack,
  resumeInterrupted,
  runAction,
  setAlignGate,
  setTerminal,
  type Op,
  type Scope,
} from './actions.ts'
import {
  critFor,
  critOfPr,
  deliberateNote,
  ownReviewFile,
  normsOf,
  refreshCrit,
  statusOf,
  type Crit,
  type Status,
} from './crit.ts'
import { addException, exceptionsOf } from './norms.ts'
import {
  ghSend,
  runOwns,
  tokenChanged,
  getMe,
  gh,
  ghBudget,
  ghCall,
  githubTraffic,
  outside,
  poll,
  pollPrs,
  prHealth,
  prHealthMany,
  refreshOne,
  setOnStacks,
  slowedUntil,
} from './github.ts'
import {
  coalescer,
  hookLive,
  listen,
  listening as hooksListening,
  targetsOf,
  type Handler as HookHandler,
  type Target as HookTarget,
} from './hooks.ts'
import { pingHook } from './hookSetup.ts'
import { assignIssue, commentOnIssue, issueKeys, issueOf, keyFor, myIssues } from './issues.ts'
import {
  assignToMe,
  gql,
  bucketOf,
  ticketEnded,
  forgetTickets,
  handedBack,
  DONE_DAYS,
  hasKey,
  myTickets,
  postComment,
  ticketsById,
  type Bucket,
  type Ticket,
} from './linear.ts'
import {
  execCommand,
  handoverGroups,
  POST_REFUSED,
  gate,
  prepOf,
  prepPrompt,
  repoFor,
  settledIn,
  submitPrompt,
  togetherPrompt,
  workNote,
  type Batch,
  stackOrder,
  ticketStacks,
  type Handover,
  type TicketStack,
} from './exec.ts'
import { sentryEnv, sentryRef, textEnv, type Env } from './envOf.ts'
import { cachedStackTour, makeStackTour, writingStackTour } from './stackTour.ts'
import { trackTurns } from './turns.ts'
import {
  decisionsOnly,
  haiku,
  hashOf,
  nextSteps,
  noPublish,
  stepHash,
  toSteps,
  withoutCiWatch,
  type NextSteps,
} from './next.ts'
import {
  activeHandover,
  carryNote,
  carryOf,
  handoverDue,
  mainOf,
  ROUTE_SCHEMA,
  routeInstruction,
  routePrompt,
  stackedPrompt,
  type PrRef,
  type RouteTo,
  type Routed,
  type TicketHandover,
} from './handover.ts'
import { pendingOf, routeSteps, stackChoices } from './reply.ts'
import { alert, alertAs, alerts, condition, seeAlerts, whenAlerts } from './alerts.ts'
import { ciChange, gistOf, outsideAction, watchEndOf, type Source } from '../shared/alerts.ts'
import { pin, pins, prText, prYours, ticketText, ticketYours, watch, type Seen } from './pins.ts'
import { infraView } from './infra.ts'
import { runs, totals } from './lifecycle.ts'
import { createHash, randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { fleet } from './fleet.ts'
import { fleetMachines } from './perMachine.ts'
import { selfPatch } from './scope.ts'
import { behind, latestHeads, overdue, readLatest, runningHere, type Running } from './versions.ts'
import {
  machines,
  serve as serveMachine,
  slotsHere,
  token as machineToken,
  ask,
  matrix,
  heldWhy,
  onCameBack,
  hosted,
  statsHere,
  type Stats,
} from './machines.ts'
import { updateStatus } from './updateStatus.ts'
import {
  accountToken,
  accountTokenAt,
  applyShared,
  local as localKeys,
  SHARED_KEYS,
  sharedNow,
  type SharedKey,
} from './sharedEnv.ts'
import { call } from './worker.ts'
import { areaOf, suggestPr } from './links.ts'
import {
  collectFixes,
  runRight,
  reharvestPending,
  heldAfter,
  tailOf,
  SUBAGENTS_RESUME,
  STOPPED,
  setStackHolds,
} from './runner.ts'
import {
  children,
  stopAt,
  planRunsWith,
  routing,
  whyNot,
  tell,
  planSpent,
  waitingOn,
  queuedWhy,
  windowsFor,
  activity,
  loadActivity,
  setLinkNote,
  ticketActivity,
  bus,
  cancel,
  note,
  cancelExec,
  runAgain,
  followUnfollowed,
  enqueueExec,
  ticketBusy,
  cancelExplain,
  enqueue,
  enqueueBase,
  enqueueExplain,
  explainAfterBase,
  mapping,
  pump,
  running,
  shutdown,
  drained,
  waitReason,
  type Activity,
} from './runner.ts'
import { loadBase, loadNodes, loadOverlay, loadSkeleton } from './explain.ts'
import { git } from './atlas.ts'
import { onceIn } from './effects.ts'
import { audit, type Facts as AuditFacts } from './audit.ts'
import { busyNow, load, ownUsage, stop, stoppedRuns } from './load.ts'
import { azureNote } from './azure.ts'
import {
  claudeAuth,
  claudeLoginState,
  finishClaudeLogin,
  keepAccountLogins,
  keepClaudeAuth,
  lapsedLogins,
  onFallbackToken,
  startClaudeLogin,
  stopUsingLogin,
} from './claudeLogin.ts'
import { readSecrets, rereadSecrets, saveSecrets, SECRETS_FILE } from './scrub.ts'
import { applyConnectors, connections, accountConnections } from './connections.ts'
import { spentText } from './usage.ts'
import { belongsTo, cleanWorktrees, worktrees } from './worktrees.ts'
import { poolAll, poolHere } from './pool.ts'
import { ciRed, flowInOf, flowOf, saidOf, viewFlow, workLeft, type Flow } from './flow.ts'
import { ciAsk } from './ci.ts'
import { phaseDoing } from '../src/phases.ts'
import { planStacks, valid, validPrep, type Prep } from './plan.ts'
import {
  CONFIG_FILE,
  WORK_DIR,
  CODE_DIR_SET,
  configured,
  reloadConfig,
  fill,
  makeClones,
  CLONES,
  saveConfig,
  userConfig,
  workspaces,
} from './config.ts'
import {
  accountOf,
  accounts,
  kindOf,
  available,
  identityOf,
  loginText,
  markLimited,
  setIdentity,
  providerFor,
  envOf as accountEnv,
  limitedUntil,
  llamaPulling,
  modelOf,
  ollamaOf,
  readCodexWindows,
  watchOllamas,
  ollamaState,
  openaiAuth,
  openaiLoginState,
  prepareHome,
  readOpenaiAuth,
  startOpenaiLogin,
  geminiSignedIn,
} from './providers.ts'
import { orgSkills, setMode, syncOrgSkills } from './orgSkills.ts'
import { adopt as adoptCards, steersOf } from './discussions.ts'
import {
  build as stackBuild,
  movesOf as stackMoves,
  outdated as stackOutdated,
  plain as stackPlain,
  promptOf as stackPrompt,
  SCHEMA as STACK_SCHEMA,
  sigOf as stackSig,
  startable,
  SYSTEM as STACK_SYSTEM,
  type Combined,
  type Member as StackMember,
  type StackGo,
  type StackStep,
} from './stackOffer.ts'
import type { Offered } from './contract.ts'
import { domainOf, writeDomain, writingDomain } from './domain.ts'
import { peers as replicaPeers, replicaExtras, replicaStatus } from './replica.ts'
import { drain as drainFixes, fixTipIn, pendingFor, repair } from './fixes.ts'
import { add as owe, due as owed, taken as took } from './outbox.ts'
import { REPLIES_NOTE, draftsFor, postReplies, uncovered } from './replies.ts'
import { addWatches, jobText, runCheck, startJob, tickWatches, wakeText, type Asked, type Watch } from './watch.ts'
import { condEnding, condFromCheck, condLabel, factsOf, pastBlocked } from './conds.ts'
import { factsFor } from './factsNow.ts'
import { sigOf } from './facts.ts'
import { offerOf } from './offer.ts'
import { nowOf } from './now.ts'
import type { Facts, Gone, Now, Replan } from './contract.ts'
import { changed } from './facts.ts'
import { decide, due, replanPrompt, spend } from './replan.ts'
import {
  condOf,
  goWake,
  MOVES_REMINDER,
  planGo,
  prForStep,
  withDirections,
  type Direction,
  type Go,
  type GoState,
  type StepCtx,
} from './moves.ts'
import { laneByModel } from './laneModel.ts'
import { ask as joinAsk, hello as joinHello, status as joinStatus } from './join.ts'
import { baseSlots, ownerOf, roles, setOwner, setRoles, slot, withRole, type Owner } from './roles.ts'
import { CERTIFICATIONS, DATA, REGIONS, REVIEWS, ROLES, type Compliance } from './readiness.ts'
import { suggestCompliance } from './complianceScan.ts'
import { allowed as allowedLogins, refuse, whoFrom } from './access.ts'
import { decisionsFrom, linearTeams, prdNoteFor, writeHeldDecisions } from './plans.ts'
import {
  brokenSkillLinks,
  checkedOut,
  markClones,
  notHere,
  reviewIn,
  critInstalled,
  checks,
  cloneRepo,
  findRepos,
  cloneState,
  ensureClones,
  installSourceSkills,
  skillSources,
  missingError,
  missingFor,
  whenMissingChanges,
  skillExists,
  skillFile,
  skillsNeeded,
  sourceSkills,
  suggestions,
  validate,
} from './setup.ts'
import {
  afterMerge,
  config,
  isFollowUp,
  overBudget,
  prune,
  save,
  saveNow,
  slow,
  spentToday,
  state,
  type BaseTask,
  type ExecRun,
  type Job,
  type StackRef,
  type Pr,
  STATE_DIR,
  addSpend,
  today,
  snapshotNow,
  heldRebase,
} from './store.ts'
import { planFor } from './router.ts'
import { setting } from './paths.ts'
import { githubLoginState, startGithubLogin } from './githubLogin.ts'
import { orgs } from './orgs.ts'
import { tailnetOwner, tsStatus, watchTailnet } from './tailscale.ts'
import { gitIdentity } from './gitIdentity.ts'
import { refusedForLimit } from './usage.ts'
import { stateEpoch, transition } from './lifecycle.ts'
import { cachedStackCheck, checkingStack, checkStack, partOf } from './stackCheck.ts'
import { directionOf, setDirection } from './stackDirection.ts'
import { planStack, type PlanItem } from './stackPlan.ts'
import { shq } from './shell.ts'
import { hostOk, originOk } from './guard.ts'
import { sweep as expireOld } from './retention.ts'
import { plansRoutes } from './routes/plans.ts'
import { connectionsRoutes } from './routes/connections.ts'
import { designRoutes } from './routes/design.ts'
import { codebaseRoutes } from './routes/codebase.ts'
import { skillsAdviceRoutes } from './routes/skillsAdvice.ts'
import { standupRoutes } from './routes/standup.ts'
import { discussionsRoutes } from './routes/discussions.ts'
import { linearChanged, syncStatuses } from './linearSync.ts'
import {
  appOrigin,
  appStatus,
  callbackOf,
  endWords,
  finishInstall,
  installUrl,
  linearHookSecret,
  linkBack,
  readEvent,
  say as sayInLinear,
  verifyLinear,
} from './linearAgent.ts'
import { every } from './every.ts'
import { hooksRoutes } from './routes/hooks.ts'
import { bodyOf } from './routes/validate.ts'
import { boardHint } from '../shared/board.ts'
import { AutoStartBody, LaneBody, PinBody, StartRun, TicketAction, TicketWords, Usage, Words } from '../shared/api.ts'
import { appendFile as appendUsage } from 'node:fs'
import { mine as ownFile } from './perMachine.ts'
import { machinesRoutes } from './routes/machines.ts'
import { accountsRoutes } from './routes/accounts.ts'
import { settingsRoutes } from './routes/settings.ts'
import {
  assertCommand,
  forgetOwed,
  gateOn,
  mayAuto,
  publishOn,
  publishWhenDone,
  waitingForPublish,
  withGrant,
  clickGrants,
} from './publish.ts'
import { debugRoutes } from './routes/debug.ts'

export type Queued = { why: string; until?: number; signIn?: { machine: string; account: string } } // why queued work hasn't started, when it should, and the sign-in it waits for (queuedWhy)
export type PrView = Omit<Pr, 'body' | 'bodyHtml'> & {
  replied?: Record<string, { state: 'draft' | 'posted' | 'failed'; at: string; body?: string }>
  fixWaiting?: boolean
  fixLandedAt?: string
  replanning?: string
  aside?: boolean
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
const whyFailed = (e: unknown) => {
  const c = (e as { cause?: { code?: string; message?: string } }).cause
  return (e as Error).message + (c ? ` (${c.code ?? c.message})` : '')
}
const health: { lastPollAt?: string; pollError?: string; polling: boolean } = { polling: false }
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
function accountNow() {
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

const critOfView = (p: Pr) => {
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

/** Every PR as the page sees it, each stack's with its lane and the stack's plan (pipeline.ts) on it. */
function views(): PrView[] {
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
function feedbackOf(id: string): Pick<PrView, 'replied' | 'fixWaiting' | 'fixLandedAt'> {
  const rs = Object.values(state.replies ?? {}).filter((r) => r.pr === id && r.comment)
  const landed = Object.values(state.fixes ?? {})
    .filter((f) => f.pr === id && f.state === 'landed')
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
    ...(pendingFor(state.fixes, id).length && { fixWaiting: true }),
    ...(landed && { fixLandedAt: landed }),
  }
}
function baseViews(): PrView[] {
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
        // yours: pushing and posting are Smart publish's alone, so an agent's publish steps are never asks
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
        const work = !(q.job?.next?.steps ?? []).length ? workLeft(left.map((x) => x.text)) : undefined
        return {
          ...pr,
          ...(p.mine && feedbackOf(p.id)),
          ...(state.driven?.[p.id] && { driven: state.driven[p.id].at }),
          ...(p.stack && p.stack.length > 1 && state.rerequest?.[driveKey(p)] && { rerequestOn: true }),
          ...(critOff && { critOff }),
          ...(replanningWhy({ p }) && { replanning: replanningWhy({ p }) }),
          ...(stackRun && { stackRun }),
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

let pollAgain = false
let lastPollAt = 0
let lastFullAt = 0 // the last full sync (every repository read, hooked or not)
const SAFETY_EVERY = 10 * 60_000 // while webhooks deliver, a full sync this often: the net for a delivery that never came
/** A repository its webhook carries now: Concierge made its hook, and it delivered (an event or the heartbeat ping) lately. */
const hooked = (repo: string) => !!state.hooks?.repos[repo] && hookLive(repo)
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
  bus.emit('health')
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
        text: 'The claude.ai sign-in stopped working: agents use the token instead. Sign in again under Settings → Connections.',
      },
    )
  }
  dropClosed()
  pump()
  health.lastPollAt = new Date().toISOString()
  health.polling = false
  bus.emit('change')
  bus.emit('health')
  if (pollAgain) {
    pollAgain = false
    doPoll()
  } else void flushHooks()
}

/**
 * What follows reading PRs from GitHub, whether a poll read them or a webhook named them: others' doings into each
 * PR's Activity and the alerts, a new review request alerted (and started, with auto-review), worktrees of a PR that
 * just closed, a new head explained, stacks aligned. One path, so a webhook changes nothing in how it is told.
 */
function afterSync(fresh: string[], openBefore: Set<string>) {
  {
    // a PR that just merged or closed: its worktrees go (the rules still keep anything with work in it)
    const justClosed = Object.values(state.prs).filter((p) => p.closed && openBefore.has(p.id))
    if (state.autoClean && justClosed.length)
      void autoClean(`${justClosed.map((p) => `#${p.number}`).join(', ')} closed`, (w) =>
        justClosed.some((p) => belongsTo(w, p)),
      )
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
          tone: mine ? 'you' : o.action === 'closed' ? 'info' : 'info',
          needs: mine && o.action !== 'pushed' && o.action !== 'closed',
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

// --- webhooks (hooks.ts): the PRs a delivery names are read at once, through afterSync, one batch at a time ----------
let hookBusy = false
const hookQueue = new Map<string, HookTarget>()
const hookCoalesce = coalescer((due) => {
  for (const t of due) hookQueue.set(t.id, { ...hookQueue.get(t.id), ...t })
  return flushHooks()
})
async function flushHooks() {
  if (health.polling || hookBusy || !hookQueue.size || fleet.elsewhere()) return
  if (slowedUntil()) {
    setTimeout(() => void flushHooks(), slowedUntil() - Date.now() + 1000).unref()
    return
  } // GitHub said wait: after it
  hookBusy = true
  const targets = [...hookQueue.values()]
  hookQueue.clear()
  try {
    const openBefore = new Set(
      Object.values(state.prs)
        .filter((p) => !p.closed)
        .map((p) => p.id),
    )
    const { fresh } = await pollPrs(targets)
    afterSync(fresh, openBefore)
    dropClosed()
    pump()
  } catch (e) {
    console.error('hooks: reading', targets.map((t) => t.id).join(', '), (e as Error).message)
  } finally {
    hookBusy = false
    bus.emit('change')
    if (pollAgain) {
      pollAgain = false
      void doPoll()
    } else if (hookQueue.size) void flushHooks()
  }
}
const hookHandler: HookHandler = {
  secret: () => readSecrets().webhookSecret,
  linear: {
    verify: (body, sig) => verifyLinear(linearHookSecret(), body, sig),
    deliver: (p) => void onLinearSession(p),
  },
  active: () => !fleet.elsewhere(), // the funnel lives on the control plane; a worker does nothing with one
  deliver: (event, payload) => {
    const tracked = Object.values(state.prs).map((p) => ({
      id: p.id,
      repo: p.repo,
      head: p.head,
      headSha: p.headSha,
      closed: p.closed,
    }))
    for (const t of targetsOf(event, payload, { me: state.me?.login, tracked }).targets) hookCoalesce.add(t)
  },
}
const hookPort = () => Number(setting('HOOKS_PORT') ?? config.hooks?.port ?? 8790)
const startHooks = () => listen(hookPort(), hookHandler)
if (readSecrets().webhookSecret) void startHooks().catch(() => {})
/**
 * Every full sync, a ping to each hook Concierge made (one REST call a repository every 10 minutes): it proves the
 * whole way (GitHub, the funnel, the secret) works, and keeps a quiet repository counted as hooked. A hook gone from
 * GitHub is forgotten, and its repository is polled again.
 */
async function heartbeat() {
  const h = state.hooks
  if (!h?.url || fleet.elsewhere()) return
  if (!mayAuto('hooks:ping', 'the webhooks check (a ping to each repository)')) return // a write to GitHub: not while publishing is off
  for (const [repo, { id }] of Object.entries(h.repos)) {
    const r = await pingHook(ghCall, repo, id).catch((e: Error) => ({ ok: false, gone: false, text: e.message }))
    if (r.gone) {
      delete h.repos[repo]
      ;(h.problems ??= {})[repo] = {
        problem: 'error',
        text: 'Its webhook was removed on GitHub: connect it again',
        at: new Date().toISOString(),
      }
      save()
    }
  }
}

let lapsedSeen = state.claudeLoginLapsed // a lapse already known at start was alerted before

/** A line in a feed for something you did by hand (resume, cancel, dismiss): Activity tells the whole story. */
const logged = (feed: string, text: string) => note(feed, { at: new Date().toISOString(), kind: 'you', text })

// Keep each mapped repo's base map current: when its default branch moves, re-map only what drifted.
const baseChecked = new Map<string, number>()
async function refreshBaseMaps() {
  for (const [repo, path] of Object.entries(config.repos)) {
    const meta = loadBase(repo),
      task = state.base[repo]
    if (!meta || meta.complete === false || task?.state === 'running' || task?.state === 'queued') continue
    if (Date.now() - (baseChecked.get(repo) ?? 0) < 30 * 60_000) continue
    baseChecked.set(repo, Date.now())
    const head = (await git(path, 'ls-remote', 'origin', `refs/heads/${meta.branch}`).catch(() => ''))
      .split('\t')[0]
      .trim()
    if (head && head !== meta.sha) enqueueBase(repo)
  }
}

/** Open the configured terminal running `cmd`. Callers pass only config paths and our own UUIDs. */
setTerminal(openTerminal)
setOnStacks(() => bus.emit('change'))
bus.on('poll', () => void doPoll())
/** Resume: a Terminal window on this Mac when you sit at it; elsewhere (another device, a Linux/WSL server) the command to copy. */
function resume(c: { req: { header: (k: string) => string | undefined }; env: unknown }, cmd: string) {
  const ip = (c.env as { incoming?: { socket?: { remoteAddress?: string } } })?.incoming?.socket?.remoteAddress ?? ''
  const local = /^(::1|127\.|::ffff:127\.)/.test(ip) && !c.req.header('x-forwarded-for')
  if (process.platform === 'darwin' && local) {
    openTerminal(cmd)
    return { ok: true, opened: true, command: cmd }
  }
  return { ok: true, opened: false, command: cmd }
}
function openTerminal(cmd: string) {
  // JSON string escaping is also a valid AppleScript string literal
  const script =
    config.terminal === 'iTerm'
      ? [
          '-e',
          `tell application "iTerm" to tell current session of (create window with default profile) to write text ${JSON.stringify(cmd)}`,
          '-e',
          'tell application "iTerm" to activate',
        ]
      : [
          '-e',
          `tell application "Terminal" to do script ${JSON.stringify(cmd)}`,
          '-e',
          'tell application "Terminal" to activate',
        ]
  execFile('osascript', script)
}

// --- in-app alerts (toasts and their inbox): what happened to each PR and ticket, as it happens ---
const JOB = {
  review: 'Review',
  revise: 'Revise',
  post: 'Posting the review',
  approve: 'Approving',
  publish: 'Push & reply',
  reply: 'Your reply',
} as const
const prTarget = (p: Pr) => ({ kind: 'pr' as const, id: p.id, label: `#${p.number}`, title: p.title })
const ticketTarget = (id: string) => {
  const t = execBoard.tickets.find((x) => x.id === id)
  return { kind: 'ticket' as const, id, label: id, title: t?.title ?? id }
}
const asks = (n?: NextSteps) => pendingOf(n) > 0
// what the agent asks, in its own words, so the alert says what to decide instead of "it asks you something"
const asked = (n?: NextSteps) => {
  const d = n?.decisions ?? []
  if (d.length) return `asks: ${d[0].question}${d.length > 1 ? ` (+${d.length - 1} more)` : ''}`
  return n?.actions.length ? `next: ${n.actions.map((a) => a.label).join(' · ')}` : ''
}
// the question, or what is next, in a few words: what an alert says an agent asks
const askDetail = (n?: NextSteps) => {
  const d = n?.decisions ?? []
  if (d.length) return `${gistOf(d[0].question, 80) ?? ''}${d.length > 1 ? ` (+${d.length - 1})` : ''}`
  return n?.actions.length ? n.actions.map((a) => a.label).join(' · ') : ''
}
/** A run's kind (Review, Revise, Ship…) as the source of an alert. */
const agentOf = (name?: string): Source => ({ kind: 'agent', name: name ?? 'Agent' })
whenAlerts(() => bus.emit('alerts'))
// gone features leave no state: Linear releases by merge (Linear's own release integration does that, from CI) with its
// alert, auto-exec (tickets start when you run them), and a suggested verdict (the review skill proposes one)
{
  const s = state as unknown as Record<string, unknown>
  for (const k of ['autoRelease', 'releaseSeen', 'releaseLog', 'releaseError', 'execAuto', 'execSeen']) delete s[k]
  delete (state.settings as { verdict?: unknown }).verdict
  delete state.alerts?.['system:releases']
}
// what a run couldn't do: N commands refused reads as "finished" otherwise
const refusedNote = (r: { refused?: string[] }) =>
  r.refused?.length
    ? `${r.refused.length} command${r.refused.length > 1 ? 's' : ''} refused (${r.refused[0].slice(0, 90)}${r.refused.length > 1 ? ', …' : ''})`
    : ''
// the plan's window near its end: say so once, and that it clears itself when the window resets
const planAlert = () => {
  const s = planSpent()
  condition(
    'plan',
    'Claude plan',
    s && `Agents are paused: ${spentText(s)}. They pick up where they left off after that.`,
  )
}
bus.on('health', planAlert)
every('plan alert', planAlert, 60_000)
bus.on('held', (short: boolean) =>
  condition('memory', 'Memory', short ? 'Runs are waiting: under 1.5 GB of memory free on this machine' : undefined),
)
// a run starting answers whatever its item was waiting on: the alert stops asking for you
bus.on('started', (id: string, job: Job) => {
  const p = state.prs[id]
  if (p) {
    alertAs(prTarget(p), { action: 'run-started', tone: 'info', source: agentOf(JOB[job.kind]) })
    seeAlerts([`pr:${p.id}`])
  }
})
bus.on('exec-started', (run: ExecRun) => {
  for (const id of run.ids) {
    alertAs(ticketTarget(id), { action: 'run-started', tone: 'info', source: agentOf(run.label) })
    seeAlerts([`ticket:${id}`])
  }
})
bus.on('exec-finished', (run: ExecRun) => {
  if (run.state === 'done')
    void runOffer(run, false)
      .then((x) => (x === ASK ? undefined : settleGo(`exec:${run.id}`, x.steps?.directions, run.endedAt)))
      .catch(() => {})
  const read = stepsFor(run, `exec:${run.id}`).catch(() => null) // ready by the time you look
  // its steps read, the ticket may hand over to the PR it opened (handover.ts): then that is what the alert says
  void read.then(() => {
    settleHandovers(run.ids, true)
    bus.emit('exec')
  })
  for (const id of run.ids) {
    const out = run.outcomes[id]?.outcome
    if (run.refused?.length)
      alertAs(ticketTarget(id), {
        action: 'refused',
        tone: 'warn',
        source: agentOf(run.label ?? 'Ship'),
        detail: refusedNote(run),
      })
    if (run.state === 'failed')
      alertAs(ticketTarget(id), {
        action: 'run-failed',
        tone: 'warn',
        source: agentOf(run.label ?? 'Ship'),
        detail: gistOf(run.error, 120),
      })
    else if (run.state === 'done')
      void read.then((n) => {
        const h = state.handed?.[id]
        const src = agentOf(run.label ?? 'Ship')
        if (h?.run === run.id)
          return alertAs(ticketTarget(id), {
            action: 'handed-over',
            tone: 'ok',
            source: src,
            detail: `to ${refsOf(h)}`,
            text: `${run.label ?? 'Ship'} finished: handed over to ${refsOf(h)}, whose agent owns the next steps`,
          })
        if (asks(n ?? undefined) || out === 'refined')
          return alertAs(ticketTarget(id), {
            action: 'asks-you',
            tone: 'you',
            needs: true,
            source: src,
            detail: askDetail(n ?? undefined) || 'needs your decision on Linear',
          })
        alertAs(ticketTarget(id), { action: 'run-finished', tone: 'ok', source: src, detail: out })
      })
  }
  // a stack's run that left PRs undone goes on (below) before anything it handed over starts
  if (run.state === 'done' && run.handovers?.length && !stackEndedEarly(run)) void handOver(run, run.handovers)
  // the stack's agent ended its turn with PRs still open and no STACK line: go on once by itself (a second early end
  // shows the Continue card instead)
  if (stackEndedEarly(run) && run.said !== AUTO_GO_ON) {
    const bottom = Object.values(state.prs).find(
      (p) => p.mine && !p.closed && p.stack && p.stack.length > 1 && driveKey(p) === run.ids[0],
    )
    if (bottom) void driveStack(bottom, '', AUTO_GO_ON)
  }
  batchStep(run)
  setTimeout(() => pollTickets(), 3000) // Linear and the PRs are the truth: re-read them
})

/** Start picked tickets as a batch: every ticket now, side by side; the ones that share something after their short prep. */
function startBatch(stacks: string[][], said: string, prep?: Batch['prep']) {
  const at = new Date().toISOString(),
    old = Date.now() - 14 * 86_400_000
  for (const [k, x] of Object.entries(state.batches)) if (Date.parse(x.at) < old) delete state.batches[k]
  const b: Batch = {
    id: randomUUID().slice(0, 8),
    at,
    stacks,
    ...(said && { said }),
    ...(prep && { prep }),
    submitted: {},
  }
  state.batches[b.id] = b
  save()
  const p =
    prep &&
    enqueueExec(prep.ids, repoFor(prep.ids[0], config.exec.repoByPrefix)!, false, {
      label: 'Prep',
      role: 'prep',
      batch: b.id,
      prompt: prepPrompt(prep, said),
      said: said || `Prep: ${prep.task}`,
    })
  // the tickets the prep isn't for start now; its own once it hands over
  return [
    ...(p ? [p] : []),
    ...startWork(
      b,
      b.stacks.flat().filter((id) => !p || !prep.ids.includes(id)),
    ),
  ]
}
/**
 * Ship as one PR: the tickets become one piece of work (one Work: what you say on any of them reaches the run, and
 * they show as one group with one page), worked by one agent together, into one PR, merged on green where allowed.
 */
function shipTogether(ids: string[], said: string) {
  const repo = repoFor(ids[0], config.exec.repoByPrefix)!
  const first = `ticket:${ids[0]}`,
    { w } = workOfMember(first)
  for (const id of ids.slice(1))
    if (!w.links.some(([a, b]) => a === first && b === `ticket:${id}`)) w.links.push([first, `ticket:${id}`])
  workOfMember(first) // links them into one Work
  if (said) rememberWork(w, first, said)
  save()
  stale('/works')
  const merge = (config.mergeOnGreen ?? []).includes(repo)
  const run = enqueueExec(ids, repo, false, {
    label: merge ? 'Together, one PR, merged on green' : 'Together, one PR',
    prompt: togetherPrompt({ ids, command: execCommand(slot('exec'), ids), merge, said: said || undefined }),
    ...(said && { said }),
  })
  return { run, merge }
}
const startWork = (b: Batch, ids: string[]) =>
  ids
    .map((id) =>
      enqueueExec([id], repoFor(id, config.exec.repoByPrefix)!, false, {
        batch: b.id,
        ...(b.said && { said: b.said }),
        brief: workNote(b, id),
      }),
    )
    .filter(Boolean)

/** A batch run ended: a prep hands over to the tickets; a ticket ready in a stack submits it once the whole stack is. */
function batchStep(run: ExecRun) {
  const b = run.batch ? state.batches[run.batch] : undefined,
    key = `exec:${run.id}`,
    at = new Date().toISOString()
  if (!b || run.state !== 'done' || run.role === 'submit') return
  if (run.role === 'prep') {
    const p = prepOf(run.summary ?? '')
    if (!p) {
      note(key, {
        at,
        kind: 'event',
        text: `${b.prep?.ids.join(', ')} wait for the prep: it ended without its PREP line. Answer it, or run it again.`,
      })
      return
    }
    b.prep = {
      ...b.prep!,
      ...p,
      brief: (run.summary ?? '')
        .replace(/^\s*`?PREP\s+\S+`?\s*$/m, '')
        .trim()
        .slice(0, 6000),
    }
    save()
    const started = startWork(b, b.prep!.ids).flatMap((r) => r!.ids)
    note(key, {
      at,
      kind: 'event',
      text: `Prep done${p.branch ? ` on \`${p.branch}\`` : ''}: ${started.join(', ')} start now, side by side.`,
    })
    return
  }
  for (const s of b.stacks) {
    if (s.length < 2 || b.submitted[s[0]] || !run.ids.some((id) => s.includes(id))) continue
    const g = gate(s, Object.values(state.execs), b.id)
    if ('go' in g) {
      const r = enqueueExec(s, repoFor(s[0], config.exec.repoByPrefix)!, false, {
        label: 'Submit stack',
        role: 'submit',
        batch: b.id,
        prompt: submitPrompt(g.go, execCommand(slot('exec'), s)),
      })
      if (r) {
        b.submitted[s[0]] = r.id
        save()
      }
      note(key, {
        at,
        kind: 'event',
        text: r
          ? `All of ${s.join(' → ')} are ready: submitting them as one stack.`
          : `${s.join(' → ')} are ready, but the submit couldn't start (one is busy). Run it again once they're free.`,
      })
    } else if (run.ids.some((id) => g.ready.includes(id)))
      note(key, {
        at,
        kind: 'event',
        text: `Ready. The stack ${s.join(' → ')} is submitted once ${g.waiting.join(', ')} ${g.waiting.length === 1 ? 'is' : 'are'} too.`,
      })
  }
}

/**
 * A run handed work to another ticket: that ticket is assigned to you and gets its own run with the brief, so its
 * progress is tracked there; the handing run's activity says where it went.
 */
/**
 * An act that leaves the machine (a run started on a ticket, reviewers asked again), done once: true the first time its
 * key is seen within `ms`, and recorded before the act. The same answer read twice, a Go pressed again or a restart
 * mid-way finds the key and does nothing: before, each started the run or made the request again.
 */
function once(key: string, ms = 86_400_000): boolean {
  const first = onceIn((state.effects ??= {}), key, ms)
  if (first) save()
  return first
}
async function handOver(from: ExecRun | { src: string; key: string }, hs: Handover[]) {
  const src = 'src' in from ? from.src : from.ids.join(', '),
    key = 'src' in from ? from.key : `exec:${from.id}`,
    at = () => new Date().toISOString()
  // ponytail: one run per repo, its tickets in the order handed, so a later one can stack on an earlier one's branch
  for (const [repo, group] of handoverGroups(hs, (id) => repoFor(id, config.exec.repoByPrefix))) {
    const ids = group.map((h) => h.id),
      names = ids.join(', ')
    // a ticket that is over in Linear (deleted, cancelled, done) gets no work: said, nothing started. What is left is
    // a follow-up: a new ticket that names the old one
    const over = (
      await Promise.all(ids.map(async (id) => ({ id, why: issueOf(id) ? undefined : await ticketEnded(id) })))
    ).filter((x) => x.why)
    if (over.length) {
      note(key, {
        at: at(),
        kind: 'error',
        text: `Not handed over to ${names}: ${over.map((x) => `${x.id} is ${x.why}`).join(', ')} in Linear. Hand it to a new ticket instead, as a follow-up of ${over.map((x) => x.id).join(', ')} (to: "new", its brief starting "Follow-up of ${over[0].id}").`,
      })
      continue
    }
    if (!repo) {
      note(key, {
        at: at(),
        kind: 'error',
        text: `Not handed over to ${names}: no repository is mapped for ${ids[0].split('-')[0]} (Settings › Workflows).`,
      })
      continue
    }
    if (ids.some(ticketBusy)) {
      note(key, {
        at: at(),
        kind: 'event',
        text: `${names} already ${ids.length === 1 ? 'has' : 'have'} a run going; the handover waits for you there.`,
      })
      continue
    }
    // the same brief to the same ticket from the same place: handed once (an answer read again, a Go pressed again)
    if (!once(`handover:${key}:${names}:${stepHash(group.map((h) => h.brief).join(' '))}`)) {
      note(key, {
        at: at(),
        kind: 'event',
        text: `${names}: this was handed over already, so no second run was started.`,
      })
      continue
    }
    const assigned = (
      await Promise.all(
        ids.map((id) =>
          (issueOf(id) ? assignIssue(id) : assignToMe(id)).then(
            () => '',
            (e: Error) =>
              ` ${id} could not be assigned to you (${e.message}); do that in ${issueOf(id) ? 'GitHub' : 'Linear'}.`,
          ),
        ),
      )
    ).join('')
    const cmd = slot('exec') ? execCommand(slot('exec'), ids) : ''
    const brief = group.map((h) => (ids.length > 1 ? `${h.id}:\n${h.brief}` : h.brief)).join('\n\n')
    const next = enqueueExec(ids, repo, false, {
      label: `Handed over from ${src}`,
      prompt: `${cmd}\n\nHanded over from ${src}, whose run decided this:\n${brief}`.trim(),
    })
    note(key, {
      at: at(),
      kind: 'event',
      text: next
        ? `Handed over to ${names}: ${ids.length === 1 ? 'its own run' : 'one run for them, in this order,'} started, and its progress shows on ${ids[0]}.${assigned}\n${brief}`
        : `Could not start ${names}'s run.${assigned}`,
    })
    if (next)
      for (const id of ids)
        alertAs(ticketTarget(id), {
          action: 'handed-over',
          tone: 'info',
          source: { kind: 'agent', name: src },
          detail: 'its run started',
          text: `Handed over from ${src}: its run started`,
        })
  }
  void pollTickets()
}

// a PR's agent handing a task to a ticket's own agent (its HANDOVER lines, runner.ts): that ticket's run starts, and
// the PR's feed says so, as a Ship run's hand-overs do
bus.on('watches', (key: string, repo: string, asked: Asked[]) => {
  // only jobs: a check that waits (a review, CI) is never started, the sync brings what it waited for
  const ws = addWatches(
    (state.watches ??= {}),
    key,
    repo,
    asked.filter((a) => a.run),
  )
  const where = key.startsWith('exec:') ? key : `pr:${key}`
  for (const w of ws)
    if (!w.job)
      note(where, {
        at: w.at,
        kind: 'event',
        text: `Watching \`${w.check}\` every ${w.every}s until ${w.until.slice(11, 16)} UTC, then: ${w.then}`,
      })
  save()
  bus.emit('change')
  void checkWatches() // a job starts now, not on the next tick
})
/** Whom a watch, a job or a side mission wakes: a PR's run, or a ticket's or stack's. False when it can't be told now. */
function wakeKey(key: string, text: string): boolean {
  // owed until a session takes it (outbox.ts): written first, removed only once it reached a session or started a run.
  // What couldn't be delivered now (its ticket busy for a moment) is tried again, never dropped
  const id = owe((state.outbox ??= {}), key, text)
  if (deliverTo(key, text)) took(state.outbox, id)
  save()
  return true
}
/** Deliver a wake: true when a session has it (told, or held for one that is queued) or a run started with it. */
function deliverTo(key: string, text: string): boolean {
  if (key.startsWith('exec:')) {
    const r = state.execs[key.slice(5)]
    if (!r) return false
    if (r.state === 'queued') {
      holdWords(r, key, text)
      return true
    }
    // a run that ended has no agent to tell: it goes on in its session (tell is only for one still running)
    return tell(key, text, continueExec(r, false)) !== 'idle' || continueExec(r, false)(text)
  }
  return !!state.prs[key] && !!sendReply(state.prs[key], text)
}
/** What is still owed is tried again: the ticket that was busy is free now. One with nobody left to tell is dropped. */
function flushOutbox() {
  const box = state.outbox
  if (!box || !Object.keys(box).length || fleet.elsewhere()) return
  for (const o of owed(box)) {
    const r = o.key.startsWith('exec:') ? state.execs[o.key.slice(5)] : undefined
    if (o.key.startsWith('exec:') ? !r : !state.prs[o.key]) {
      took(box, o.id)
      continue
    }
    if (r && r.state !== 'queued' && !children.has(o.key) && r.ids.some(ticketBusy)) continue // no agent of its own to tell and its ticket is held by a run: after that one
    if (deliverTo(o.key, o.text)) took(box, o.id)
  }
  save()
}
every('outbox', flushOutbox, 60_000)
/** A go's job or watch, started (again, on a retry): leased to the go, so its end joins the go's results. */
function startWait(
  key: string,
  repo: string,
  p: Pr | undefined,
  g: Go,
  st: Go['steps'][number],
  m: Direction['steps'][number],
) {
  const cond = m.act === 'watch' ? condOf(m, p?.number) : undefined
  const check = m.act !== 'watch' ? '' : cond ? condLabel(cond) : m.check
  if (check === undefined) throw new Error('no pull request to watch: give it a PR number')
  const [w] = addWatches((state.watches ??= {}), key, repo, [
    {
      check,
      then: `part of "${g.dir}"`,
      ...(cond && { cond }),
      every: m.every,
      for: m.for,
      ...(m.act === 'job' && { run: m.run, ...(m.at && { at: m.at }) }),
    },
  ])
  w.group = g.id
  if (m.on) w.need = m.on
  Object.assign(st, {
    watch: w.id,
    move: m,
    state: m.act === 'job' ? 'started' : 'running',
    note: undefined,
    log: undefined,
  })
  if (
    m.act === 'job' &&
    m.on &&
    !jobHost(m.on) &&
    (m.on !== 'vpn'
      ? m.on !== fleet.machine
      : !!state.settings.jobMachine && state.settings.jobMachine !== fleet.machine)
  )
    st.note = `${m.on === 'vpn' ? state.settings.jobMachine : m.on} doesn't answer: it runs here`
}

/** A watch ended before it held: its job (here or on its machine) stopped, its worktree given back. */
async function endWatch(w: Watch) {
  if (w.job && w.on) {
    const m = machines.get(w.on)
    if (m) await call(m.base, machineToken(), 'POST', '/x/job-end', { w, met: false }, 60_000).catch(() => {})
  } else if (w.job) {
    if (w.job.pid) {
      try {
        process.kill(-w.job.pid, 'SIGTERM')
      } catch {
        /* gone */
      }
    }
    if (w.job.dir)
      await promisify(execFile)(join(HOOKS_DIR, 'bin', 'concierge-wt'), ['done', w.job.dir], { cwd: w.job.dir }).catch(
        () => {},
      )
  }
  delete state.watches![w.id]
}
/**
 * A run you stopped: what it had going stops with it (its watches and jobs, its side quests, the words held for their
 * end). Before, a watch of a cancelled run fired later and started a new run on the work you had stopped.
 */
async function dropLeases(key: string) {
  for (const w of Object.values(state.watches ?? {}).filter((x) => x.key === key)) await endWatch(w)
  for (const r of Object.values(state.execs))
    if (r.role === 'side' && r.parent === key && (r.state === 'running' || r.state === 'queued')) cancelExec(r.id)
  const g = state.goes?.[key]
  if (g) {
    for (const st of g.steps)
      if (st.state === 'started' || st.state === 'running' || st.state === 'held') {
        st.state = 'cancelled'
        st.note = 'you stopped the run'
      }
    g.woke = new Date().toISOString()
  }
  save()
  bus.emit('change')
}

/** What a go couldn't do, for its agent: never a stop, a turn to adapt. */
// (a step Concierge can't do from where it runs, and the same failure told twice, each get their own way out: the note
// used to say find why and never "run it yourself", so the agent offered the same step again, Concierge failed it again
// for the same reason, and the two went round at a run each time until you stepped in)
const NOT_HERE = /no checkout of|no clone of|publish from there/
const adaptTold = new Map<string, number>()
const adaptWords = (dir: string, failed: { text: string; note?: string }[], again: boolean) => {
  const list = failed.map((x) => `- ${x.text}: ${x.note ?? 'failed'}`).join('\n')
  const away = failed.some((x) => NOT_HERE.test(x.note ?? ''))
  const way = away
    ? `Concierge can't do this from the machine it runs on: the repository's checkout isn't there, it is where you work. This step was asked for, so do it yourself in your checkout (the rebase onto the base, the push with --force-with-lease on the head the PR is at), then say what you did. Don't offer the same action again: it fails the same way.`
    : again
      ? `This is the same failure as the last time, so the same step fails again: don't offer it again. Do what it was for yourself if you can; if you can't, end with one decide for the user that says exactly what blocks it.`
      : `Nothing stops here: find why (read the PRs and branches as they are now, they may have moved), fix what you can in this turn, and end with directions that get past it (another action, a side quest, a job, a decide). Never "run it yourself".`
  return `Concierge couldn't run all of "${dir}":\n${list}\n\n${way}`
}
const adaptNote = (g: Go) => {
  const failed = g.steps.filter((x) => x.state === 'failed'),
    sig = failed.map((x) => `${x.text}|${x.note}`).join('\n')
  const n = (adaptTold.get(sig) ?? 0) + 1
  adaptTold.set(sig, n)
  if (adaptTold.size > 200) adaptTold.delete(adaptTold.keys().next().value!)
  return adaptWords(g.dir, failed, n > 1)
}

/** The actions a go started, followed to their end: done, or failed and its agent told (once all of the go has ended). */
function goOps(): boolean {
  let changed = false
  for (const [key, g] of Object.entries(state.goes ?? {}))
    for (const st of g.steps) {
      if (!st.op || st.state !== 'running') continue
      const o = ops.get(st.op)
      if (!o || o.state === 'running') continue
      const bad = o.state === 'failed'
      Object.assign(st, {
        state: bad ? 'failed' : 'done',
        note: ((bad ? (o.error ?? o.result) : o.result) ?? o.last ?? '').slice(0, 300) || undefined,
      })
      delete st.op
      changed = true
      if (bad) g.results.push(`"${st.text}" failed: ${st.note ?? ''}`)
      if (!groupOpen(g)) {
        const failed = g.steps.some((x) => x.state === 'failed')
        if (failed || g.steps.some((x) => x.state === 'held')) {
          g.woke = new Date().toISOString()
          for (const x of g.steps) if (x.state === 'held') x.state = 'sent'
          wakeKey(key, failed ? `${goWake(g)}\n\n${adaptNote(g)}` : goWake(g))
        }
      }
    }
  return changed
}
bus.on('change', () => {
  if (goOps()) save()
})

/** A side quest's whole brief: it knows only this (and the repo). */
const sidePrompt = (
  m: Direction['steps'][number],
  p?: Pr,
) => `A side quest, started from ${p ? `PR #${p.number}` : 'another run'}'s next moves: fix one blocker so that work can go on. Not the main task: only this.

${m.brief ?? m.text}

Work in a worktree of your own from ${m.at ?? 'the default branch'} (never another run's). Find the cause before the fix: the smallest change that holds. When it needs to land, commit on a branch of its own, push it and open a PR, then name it. If the blocker isn't real or isn't fixable here, say why. End with one line \`SIDE done: <what changed: branch, commit, PR>\` or \`SIDE failed: <why>\`.`

/** A side quest ended: its line to its go (the agent is woken once the go's last job, watch or side quest ends), or straight to whom it wakes. */
function sideEnded(): boolean {
  let changed = false
  for (const r of Object.values(state.execs)) {
    if (r.role !== 'side' || !r.parent || !(r.state === 'done' || STOPPED.has(r.state))) continue
    const to = r.parent,
      g = r.group ? state.goes?.[to] : undefined,
      st = g?.id === r.group ? g!.steps.find((x) => x.run === r.id) : undefined
    if (g && !st) continue // told already (or its go was replaced)
    const said =
      /SIDE (done|failed):.*/.exec(r.summary ?? '')?.[0] ??
      (r.state === 'done'
        ? (r.summary ?? 'It ended without saying.').slice(-1500)
        : `It ${r.state}${r.error ? `: ${r.error}` : ''}.`)
    const text = `The side quest "${r.said}" ended (${r.prs.length ? r.prs.map((x) => `#${x.number}`).join(', ') : 'no PR'}): ${said}`
    const ok = r.state === 'done' && !/SIDE failed/.test(said)
    changed = true
    if (!g || !st) {
      wakeKey(to, text)
      delete r.parent
      continue
    }
    Object.assign(st, { state: ok ? 'done' : 'failed', note: said.slice(0, 300) })
    delete st.run
    delete r.parent
    g.results.push(text)
    if (!groupOpen(g)) {
      g.woke = new Date().toISOString()
      for (const x of g.steps) if (x.state === 'held') x.state = 'sent'
      wakeKey(to, goWake(g))
    }
  }
  return changed
}
/** A go still has a job, watch or side quest running. */
const groupOpen = (g: Go, but?: string) =>
  Object.values(state.watches ?? {}).some((o) => o.id !== but && o.group === g.id) || g.steps.some((x) => x.run || x.op)
bus.on('exec', () => {
  if (sideEnded()) {
    save()
    bus.emit('change')
  }
})

/** A watch's end to its agent: at once, or, one of a go's, kept until the last of them ends and then all together. */
function deliver(w: Watch, text: string, ok: boolean, why?: string): boolean {
  const g = w.group ? state.goes?.[w.key] : undefined
  if (!g || g.id !== w.group) return wakeKey(w.key, text)
  g.results.push(text)
  const st = g.steps.find((x) => x.watch === w.id)
  if (st)
    Object.assign(st, {
      state: ok ? 'done' : 'failed',
      ...(why && { note: `can't run: ${why}` }),
      ...(w.job?.log && { log: w.job.log }),
      ...(w.on && { on: w.on }),
    })
  if (!groupOpen(g, w.id)) {
    g.woke = new Date().toISOString()
    for (const x of g.steps) if (x.state === 'held') x.state = 'sent'
    wakeKey(w.key, g.steps.some((x) => x.state === 'failed') ? `${goWake(g)}\n\n${adaptNote(g)}` : goWake(g)) // what failed is a turn to adapt, as for an action
  }
  return true
}
/** The items a run key stands for: a PR, or the tickets of a ship run. */
const targetsOfKey = (key: string) =>
  key.startsWith('exec:')
    ? (state.execs[key.slice(5)]?.ids ?? []).map(ticketTarget)
    : state.prs[key]
      ? [prTarget(state.prs[key])]
      : []
/** A job ended or a watch fired (or ran out): you hear of it, on each item its run is about. */
function watchEnded(w: Watch, ok: boolean, how: string) {
  for (const t of targetsOfKey(w.key)) alertAs(t, watchEndOf(w, ok, how))
}
/** CI on your PRs: said when it turns red or green on the head (the first sight of a PR only records). */
const ciWas = new Map<string, string>()
function ciChanges() {
  for (const p of Object.values(state.prs)) {
    if (!p.mine || p.closed) {
      ciWas.delete(p.id)
      continue
    }
    const now =
        p.ci && p.ci.sha === p.headSha && (p.ci.state === 'failure' || p.ci.state === 'success') ? p.ci.state : 'other',
      was = ciWas.get(p.id)
    ciWas.set(p.id, now)
    const action = ciChange(was, now as 'failure' | 'success' | 'other')
    if (!action) continue
    alertAs(prTarget(p), {
      action,
      tone: now === 'failure' ? 'warn' : 'ok',
      needs: now === 'failure',
      source: { kind: 'ci' },
      detail:
        now === 'failure' ? gistOf(Array.isArray(p.ci?.failing) ? p.ci!.failing.join(', ') : undefined, 50) : undefined,
    })
  }
}
/** A watch held (or ran out of time): its agent is woken with what it said it would do. A job: with how it ended. */
async function wakeWatch(w: Watch, met: boolean, blocked?: boolean): Promise<boolean> {
  const at = new Date().toISOString(),
    where = w.key.startsWith('exec:') ? w.key : `pr:${w.key}`
  if (w.job && w.on) {
    // it ran on another machine: that one stops it (out of time), gives the worktree back and reads how it ended
    const m = machines.get(w.on)
    const text = m
      ? await call<string>(m.base, machineToken(), 'POST', '/x/job-end', { w, met }, 60_000).catch(() => undefined)
      : undefined
    if (!text) return false // it can't be reached now: tried again on the next pass
    note(where, { at, kind: 'event', text: `The job on ${w.on} ended: ${w.job.cmd.slice(0, 200)}` })
    watchEnded(
      w,
      met && /exit code 0\b/.test(text),
      /exit code \d+/.exec(text)?.[0] ?? (met ? 'ended' : 'ran out of time'),
    )
    return deliver(w, text, met && /exit code 0\b/.test(text))
  }
  if (w.job) {
    if (!met && w.job.pid) {
      try {
        process.kill(-w.job.pid, 'SIGTERM')
      } catch {
        /* gone */
      }
    }
    if (w.job.dir)
      await promisify(execFile)(join(HOOKS_DIR, 'bin', 'concierge-wt'), ['done', w.job.dir], { cwd: w.job.dir }).catch(
        () => {},
      )
    const t = state.background?.[w.key]?.find((x) => x.id === `side-${w.id}`)
    if (t && !t.endedAt && !t.stoppedAt) t.endedAt = at
    note(where, { at, kind: 'event', text: `The job on the side ended: ${w.job.cmd.slice(0, 200)}` })
    const text = await jobText(w, met)
    watchEnded(
      w,
      met && /exit code 0\b/.test(text),
      w.job.error ? "didn't start" : (/exit code \d+/.exec(text)?.[0] ?? (met ? 'ended' : 'ran out of time')),
    )
    return deliver(w, text, met && /exit code 0\b/.test(text))
  }
  if (blocked && w.blocked) {
    note(where, { at, kind: 'event', text: `The watch can't hold: ${w.blocked.why}` })
    const past = w.blocked.action
      ? ` Offer the ${w.blocked.action} action (one of Concierge's actions) as a step to get past it, then the watch again.`
      : ' Offer what gets past it as a step (an action, a side quest, a decide), then the watch again.'
    watchEnded(w, false, gistOf(w.blocked.why, 60) ?? "can't hold")
    return deliver(
      w,
      `The watch you left (${w.check}) can't hold as things are: ${w.blocked.why}. You meant to: ${w.then}.${past}`,
      false,
      w.blocked.why,
    )
  }
  if (!w.key.startsWith('exec:'))
    note(where, {
      at,
      kind: 'event',
      text: met ? `The watch held: ${w.then}` : `The watch ran out of time: ${w.check}`,
    })
  watchEnded(w, met, 'never held')
  return deliver(w, wakeText(w, met), met)
}
/** Start the jobs not started yet: a worktree each, at its ref (a PR's branch by default), shown as the run's background work. */
async function startJobs(): Promise<boolean> {
  let started = false
  for (const w of Object.values(state.watches ?? {})) {
    if (!w.job || w.job.pid || w.job.error) continue
    const p = state.prs[w.key],
      ref = w.job.at ?? (p ? `origin/${p.head}` : 'origin/HEAD')
    started = true
    // on the machine you chose for jobs (the one on your VPN), when that isn't this one
    const on = jobHost(w.need)
    if (on) {
      const r = await call<{ job: Watch['job']; check: string }>(
        on.base,
        machineToken(),
        'POST',
        '/x/job-start',
        { w, ref },
        1_900_000,
      ).catch((e: Error) => ({ job: { ...w.job!, error: `${on.name} didn't take it: ${e.message}` }, check: 'true' }))
      Object.assign(w, { job: r.job, check: r.check, on: on.name })
    } else if (!config.repos[w.repo]) {
      w.job.error = `no clone of ${w.repo} on this machine`
      continue
    } else await startJob(w, config.repos[w.repo], ref, join(HOOKS_DIR, 'bin', 'concierge-wt'), join(STATE_DIR, 'jobs'))
    const at = new Date().toISOString(),
      where = w.key.startsWith('exec:') ? w.key : `pr:${w.key}`
    // shown with the run's background work (stoppable there, its output read live); told is set: the job's end wakes it, once.
    // ponytail: one on another machine only in Running's watches (its processes and log are there, not here)
    if (w.job.pid && !w.on)
      ((state.background ??= {})[w.key] ??= []).push({
        id: `side-${w.id}`,
        kind: 'detached',
        cmd: w.job.cmd.slice(0, 400),
        at,
        output: w.job.log,
        told: at,
      })
    note(where, {
      at,
      kind: w.job.error ? 'error' : 'event',
      text: w.job.error
        ? `The job couldn't start: ${w.job.error}`
        : `Running on the side${w.on ? ` on ${w.on}` : ''}, in a worktree of its own: \`${w.job.cmd.slice(0, 300)}\`. Its agent is woken when it ends (at the latest ${w.until.slice(11, 16)} UTC), then: ${w.then}`,
    })
  }
  return started
}
/** The machine jobs go to: the one chosen, when it's another one and it answers; else none (they run here). */
function jobHost(need?: string) {
  const n = need && need !== 'vpn' ? need : state.settings.jobMachine,
    m = n && n !== fleet.machine ? machines.get(n) : undefined
  // publishing off and enforced: a machine whose build doesn't hold a job to it (publish.ts) runs none; it runs here
  if (m?.status && gateOn() && !publishOn() && !m.status.takes?.includes('publish-gate')) return undefined
  return m?.status ? m : undefined
}

/** A rebased branch's fix, landed by Concierge: its marked ref force-pushed with a lease on the head the PR is at, so
 *  anything pushed meanwhile makes it fail instead of being overwritten. You confirmed it (the Go's publish step). */
async function forcePush(p: Pr, said: boolean): Promise<string> {
  const on = p.job?.machine && p.job.machine !== fleet.machine ? p.job.machine : undefined
  if (on) {
    if (said) throw new Error(`the fix is on ${on}: publish from there`)
    return ''
  } // ponytail: this machine's clone only, /x/ route when needed
  const dir = config.repos[p.repo]
  if (!dir) {
    if (said) throw new Error(`no clone of ${p.repo} here`)
    return ''
  }
  const git = (args: string[]) => {
    assertCommand('git', args, p.repo)
    return promisify(execFile)('git', args, { cwd: dir, timeout: 120_000 }).then((r) => r.stdout.trim())
  }
  // the mark, or (you asked for the force-push) the ledger's newest pending fix: the mark is emptied into the ledger
  // when a run ends and isn't there after a restart, which read as "no fix is marked to push" for fixes Concierge held
  // (fixes.ts fixTip). Only when asked: a held fix made on an older head is Publish's to land, never to force over the PR
  const tip = await fixTipIn(dir, p.head, said ? pendingFor(state.fixes, p.id) : [])
  const sha = tip.sha ?? ''
  if (!sha) {
    if (said) throw new Error(tip.gone ?? 'no fix is marked to push')
    return ''
  }
  if (sha === p.headSha) return said ? 'already pushed' : ''
  // a plain fast-forward is Publish's own landing; only a rebased (diverged) fix is force-pushed
  if (
    await git(['merge-base', '--is-ancestor', p.headSha ?? '', sha]).then(
      () => true,
      () => false,
    )
  )
    return ''
  await git([
    '-c',
    'core.hooksPath=/dev/null',
    'push',
    `--force-with-lease=refs/heads/${p.head}:${p.headSha}`,
    'origin',
    `${sha}:refs/heads/${p.head}`,
  ]).catch((e: Error & { stderr?: string }) => {
    throw new Error(`the push was refused: ${(e.stderr || e.message).trim().split('\n').pop()}`)
  })
  note(`pr:${p.id}`, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `Force-pushed ${sha.slice(0, 9)} to ${p.head} (with lease on ${p.headSha?.slice(0, 9)}), as you chose`,
  })
  p.headSha = sha
  save()
  bus.emit('change')
  return `force-pushed ${sha.slice(0, 9)}`
}

/**
 * Go with a direction you chose (moves.ts): Concierge's own steps now (jobs and watches leased to the go, so the agent
 * is woken once with all their results), the agent's in one message, at once or when those end. Kept as the holder's
 * go, which the card follows.
 */
async function goWith(
  key: string,
  repo: string,
  p: Pr | undefined,
  d: Direction,
  ticked: Record<number, boolean>,
  picks: Record<number, number>,
  words: string,
): Promise<Go> {
  // a stack's agent: its publish is the stack's Smart publish, its actions the stack's
  // (its id names its bottom PR, STACK-<repo name>-<number>: read straight from it, not through the tree as it is now)
  const sk =
    key.startsWith('exec:') && state.execs[key.slice(5)]?.role === 'stack'
      ? /^STACK-(.+)-(\d+)$/.exec(state.execs[key.slice(5)].ids[0])
      : null
  const sr = sk
    ? Object.values(state.prs).find((x) => !x.closed && x.number === Number(sk[2]) && x.repo.split('/')[1] === sk[1])
    : undefined
  // a ticket's run whose work lives in a PR (handed over, or it opened one): its PR steps go to that PR, the newest
  const er = key.startsWith('exec:') && !sk ? state.execs[key.slice(5)] : undefined
  const tps = er
    ? [...er.ids.flatMap((id) => state.handed?.[id]?.to ?? []), ...er.prs]
        .map((r) => state.prs[`${r.repo}#${r.number}`])
        .filter((x): x is Pr => !!x && !x.closed && !!x.mine)
    : []
  // the stack's PRs, bottom to top: from its bottom PR, or (that one merged since) every open PR of yours built on it
  const sps = !sk
    ? []
    : sr
      ? treeChain(sr)
          .map((x) => state.prs[`${x.repo}#${x.number}`])
          .filter((x): x is Pr => !!x && !x.closed && !!x.mine)
      : Object.values(state.prs)
          .filter(
            (x) =>
              !x.closed &&
              !!x.mine &&
              x.repo.split('/')[1] === sk[1] &&
              x.stack?.some((r) => r.number === Number(sk[2])),
          )
          .sort(
            (a, b) =>
              a.stack!.findIndex((r) => r.number === a.number) - b.stack!.findIndex((r) => r.number === b.number) ||
              a.number - b.number,
          )
  // the PR each publish or action step is for, from any run (moves.ts prForStep): a PR's own go, a ticket's PRs, a stack's
  const held = p ? [p] : sk ? sps : tps
  const ctx: StepCtx = p
    ? { pr: p.number }
    : sk
      ? { stack: sps.map((x) => x.number) }
      : { prs: tps.map((x) => x.number) }
  const prOf = (m: Direction['steps'][number]) => {
    const find = (n: number) =>
      held.find((x) => x.number === n) ??
      Object.values(state.prs).find(
        (x) => x.repo === (held[0]?.repo ?? repo) && x.number === n && !!x.mine && !x.closed,
      )
    const t = prForStep(m, ctx),
      on = t && find(t.pr)
    if (on) return { on, scope: t!.scope }
    const u = prForStep({ ...m, pr: undefined }, ctx),
      other = u && find(u.pr) // it named a PR that isn't yours or isn't open: the run's own
    return other ? { on: other, scope: u!.scope } : undefined
  }
  // Publish is Concierge's from every run of yours: it lands a PR's fixes, or (a ticket with no PR yet) has the ticket's
  // run push its branch and open one. Only on someone else's PR is posting the agent's own step. Before, a ticket's or
  // a stack's run with no PR found gave its publish to an agent that may not push: "0 step(s) Concierge runs", four times
  if (p && !p.mine) d = { ...d, steps: d.steps.map((m) => (m.act === 'publish' ? { ...m, act: 'agent' as const } : m)) }
  const was = state.goes?.[key],
    again = was?.dir === d.title ? (was.again ?? 0) + 1 : 0 // the same direction, chosen again
  const plan = planGo(d, ticked, picks, words, again),
    at = new Date().toISOString()
  const g: Go = {
    id: randomUUID().slice(0, 8),
    dir: d.title,
    at,
    ...(again && { again }),
    steps: [],
    message: plan.message,
    results: [],
  }
  const where = key.startsWith('exec:') ? key : `pr:${key}`
  // a new go takes the place of the one before it: what that one still had running (its watches and jobs, its side
  // quests) ends here. Left alive, each woke the agent later with a result of a plan you had moved on from
  for (const w of Object.values(state.watches ?? {}).filter((x) => x.key === key && x.group)) await endWatch(w)
  for (const r of Object.values(state.execs))
    if (r.role === 'side' && r.parent === key && (r.state === 'running' || r.state === 'queued')) cancelExec(r.id)
  // shown from the start: every step it will run marked starting, so the card answers the click at once
  ;(state.goes ??= {})[key] = g
  g.steps.push(...plan.side.map((m) => ({ i: m.i, act: m.act, text: m.text, state: 'started' as const })))
  bus.emit('change')
  let published: 'done' | 'sent' | undefined
  const toAgent: string[] = [] // publish steps Concierge had nothing for: the agent's to do
  let pushOrder = '' // a ticket with no PR yet: its run is told to push its branch and open the PR (the ticket page's own button)
  const headBefore = p?.headSha
  let broke: string | undefined // a step failed: the ones after it don't run (a job after a push must test the pushed code)
  for (const m of plan.side) {
    const st = g.steps.find((x) => x.i === m.i && x.text === m.text)! // marked starting above
    if (broke) {
      st.state = 'failed'
      st.note = `not run: "${broke}" failed first`
      continue
    }
    // a job after a publish tests the pushed code: the PR's head must have moved
    if (m.act === 'job' && published && p && p.headSha === headBefore) {
      st.state = 'failed'
      st.note = "not run: the push hasn't landed, so it would test the old head"
      broke = m.text
      continue
    }
    try {
      if (m.act === 'job' || m.act === 'watch') startWait(key, repo, p, g, st, m)
      else if (m.act === 'side') {
        // a fresh agent, no ticket: its own id (its session is its own), woken back here when it ends (sideEnded)
        const run = enqueueExec([`SIDE-${g.id}${m.i}`], repo, false, {
          label: 'Side quest',
          role: 'side',
          said: m.text,
          prompt: sidePrompt(m, p),
          byYou: true,
        })
        if (!run) throw new Error(`no clone of ${repo} here to start it in`)
        Object.assign(run, { parent: key, group: g.id })
        st.run = run.id
        st.state = 'running'
      } else if (m.act === 'handover') {
        const to = m.to!,
          n = /^#(\d+)$/.exec(to)?.[1]
        if (n) {
          const peer = Object.values(state.prs).find(
            (x) => x.repo === repo && x.number === Number(n) && x.mine && !x.closed,
          )
          if (!peer) throw new Error(`#${n} isn't one of your open PRs`)
          sendReply(peer, m.brief ?? m.text)
          note(where, {
            at: new Date().toISOString(),
            kind: 'event',
            text: `Handed over to #${n}: its agent has the brief.\n${m.brief ?? m.text}`,
          })
        } else if (to === 'new') {
          // from a stack's or a ticket's run: named after the top PR it holds (new work sits on top of the stack)
          const from = p ?? held.at(-1)
          if (!from) throw new Error('a new ticket is handed from a PR, and this run has none')
          const r = await app.request('/api/handover/new', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prId: from.id, label: m.text, brief: m.brief ?? m.text }),
          })
          if (!r.ok)
            throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`)
        } else
          await handOver({ src: p ? `#${p.number}` : key, key: where }, [
            { id: to.toUpperCase(), brief: m.brief ?? m.text },
          ])
        st.state = 'done'
      } else if (m.act === 'publish' && published) {
        // one Publish pushes and posts everything: the steps after the first are part of it
        st.state = published
        st.note = 'with the Publish above'
      } else if (m.act === 'publish' || m.act === 'action') {
        const t = prOf(m),
          on = t?.on
        if (!on && m.act === 'publish' && er) {
          // nothing pushed yet, so there is no PR to land on: the ticket's own run pushes its branch and opens the PR,
          // told in so many words that this push is yours (it is otherwise told never to). In the go's one message
          const o = er.ids.map((id) => er.outcomes[id]).find((x) => x?.branch)
          pushOrder = `Push ${o?.branch ?? "this ticket's branch"} and open its PR now (stacked with gh stack if it sits on another PR's branch). I chose this in Concierge: for a ticket with no PR yet this push is yours to do, now. End with the shipped line.`
          st.state = 'sent'
          st.note = "no PR yet: the ticket's run pushes its branch and opens it"
          published = 'sent'
          continue
        }
        if (!on)
          throw new Error(
            sk
              ? "none of the stack's PRs is open any more: nothing to run it on"
              : `${m.act === 'publish' ? 'Publish' : 'an action'} is for a PR, and this run has none`,
          )
        if (m.act === 'publish' && t.scope === 'this' && (p || m.force))
          st.note = (await forcePush(on, !!m.force)) || undefined
        const post = (path: string, body: object) =>
          app.request(path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        const r =
          m.act === 'publish'
            ? await (t.scope === 'stack'
                ? post('/api/stacks/publish', { pr: on.id })
                : post(`/api/prs/${encodeURIComponent(on.id)}/publish`, {}))
            : await post(`/api/prs/${encodeURIComponent(on.id)}/actions`, {
                action: m.action,
                scope: t.scope,
                // a rebase that a Publish follows in this plan stays here, unpushed: Publish pushes it with the rest in one push
                hold:
                  m.action === 'smart-rebase' &&
                  (!!m.hold || plan.side.slice(plan.side.indexOf(m) + 1).some((x) => x.act === 'publish')),
              })
        const j = (await r.json().catch(() => ({}))) as { error?: string; landing?: number[]; posting?: number[] }
        // pushed already and nothing else to post is fine; anything else refused is a failure
        if (!r.ok && !(st.note && /nothing is ready|nothing to publish/i.test(j.error ?? '')))
          throw new Error(j.error ?? `HTTP ${r.status}`)
        // Concierge landed it (or force-pushed it) is done; handed to an agent run is only sent, not landed yet
        // an action runs on after it started (a rebase, a link): followed until it ends (goOps), failed or done
        if (m.act === 'action') {
          st.state = 'running'
          st.op = on.id
          continue
        }
        st.state = st.note || j.landing?.length || j.posting?.length ? 'done' : 'sent'
        // Publish landed and posted nothing (the replies are in the agent's message, not its drafts): the agent posts them
        // Publish posted nothing while the step is about replies (they are in the agent's message, not drafted for Publish), or it
        // landed nothing at all: never "done" (Go again did the same nothing, forever): the agent posts them
        const replies = /\brepl|\bpost|\bcomment|\bthread/i.test(m.text)
        // (no landing at all: an agent's publish run took it, and that run posts them)
        if (m.act === 'publish' && j.landing && !j.posting?.length && !st.note && (replies || !j.landing.length)) {
          st.state = 'sent'
          st.note = 'Publish had nothing queued for it: the agent drafts it, and the next Publish posts it'
          toAgent.push(m.text)
        } else if (st.state === 'sent') st.note = 'handed to an agent run: it lands later'
        if (m.act === 'publish') published = st.state
      }
    } catch (e) {
      st.state = 'failed'
      st.note = (e as Error).message.slice(0, 300)
      broke = m.text
    }
  }
  const waiting = g.steps.some((x) => x.watch || x.run || x.op)
  if (toAgent.length)
    plan.message = `${plan.message ? `${plan.message}\n\n` : ''}Go ahead with (post these yourself, Publish had nothing queued for them):\n${toAgent.map((t) => `- ${t}`).join('\n')}`
  if (toAgent.length) g.message = plan.message
  if (pushOrder) g.message = plan.message = `${plan.message ? `${plan.message}\n\n` : ''}${pushOrder}`
  if (broke && plan.message)
    plan.message += `\n\nConcierge couldn't run all of it:\n${g.steps
      .filter((x) => x.state === 'failed')
      .map((x) => `- ${x.text}: ${x.note}`)
      .join('\n')}`
  if (broke) g.message = plan.message
  // nothing goes to the agent, yet a step failed: it is woken with what, to offer a way past it
  if (broke && !plan.message && !g.steps.some((x) => x.watch || x.run || x.op)) plan.message = adaptNote(g)
  for (const [i, m] of d.steps.entries())
    if (m.act === 'agent' && plan.message?.split('Not now')[0].includes(`- ${m.text}`))
      g.steps.push({ i, act: 'agent', text: m.text, state: waiting ? 'held' : 'sent' })
  for (const m of plan.later)
    g.steps.push({
      i: m.i,
      act: m.act,
      text: m.text,
      state: waiting ? 'held' : 'sent',
      note: "after the agent's work: it offers it again then",
    })
  // now: a PR's through its reply (a step naming another of your PRs goes to that one's agent, as from the checklist)
  if (plan.message && !waiting) {
    if (p)
      await app.request(`/api/prs/${encodeURIComponent(p.id)}/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: plan.message }),
      })
    else {
      if (pushOrder) pushGrant.add(key)
      try {
        wakeKey(key, plan.message)
      } finally {
        pushGrant.delete(key)
      }
    }
    g.woke = at
  }
  note(where, {
    at,
    kind: 'event',
    text: `You chose: ${d.title}. ${g.steps.filter((x) => x.act !== 'agent').length} step(s) Concierge runs${waiting ? '; the agent is woken when they end' : ''}.`,
  })
  ;(state.goes ??= {})[key] = g
  save()
  bus.emit('change')
  if (waiting) void checkWatches()
  return g
}
/** A go as the card shows it: each job's or watch's state read now (running once its process started). */
/** Work for an agent, not a watch or a job Concierge runs (a direction's steps say which; an older checklist: all of it). */
// agent work after a watch or job in its direction waits for it ("if a check is red, fix it"): not work left now
const agentWork = (n: NextSteps | undefined, text: string) =>
  !n?.directions?.length ||
  n.directions.some((d) => {
    const i = d.steps.findIndex((m) => m.text === text && m.act === 'agent')
    return i >= 0 && !d.steps.slice(0, i).some((m) => m.act === 'watch' || m.act === 'job')
  })
/**
 * The agent answered since a go: what still runs of it that its new directions no longer have is cancelled (the job
 * stopped, its worktree given back, the watch dropped), and the agent work held for it goes with it. Read with the
 * answer (its /next), once: a step cancelled stays so.
 */
async function settleGo(key: string, ds: Direction[] | undefined, answeredAt?: string) {
  const g = state.goes?.[key]
  if (!g || !answeredAt || answeredAt <= g.at || !ds?.length) return // no directions at all: nothing said about it
  const kept = new Set((ds ?? []).flatMap((d) => d.steps.map((m) => m.text)))
  const at = new Date().toISOString(),
    where = key.startsWith('exec:') ? key : `pr:${key}`
  let changed = false
  for (const st of g.steps.filter(
    (x) => x.watch && (x.state === 'started' || x.state === 'running') && !kept.has(x.text),
  )) {
    const w = state.watches?.[st.watch!]
    if (w) await endWatch(w)
    st.state = 'cancelled'
    st.note = 'the agent no longer needs it'
    changed = true
    note(where, { at, kind: 'event', text: `Cancelled: ${st.text} (the agent's new answer no longer has it)` })
  }
  // nothing left to wait for: the agent work held for the end has no end to wait for, and the agent has moved on
  if (changed && !g.steps.some((x) => x.watch && (x.state === 'started' || x.state === 'running')))
    for (const x of g.steps)
      if (x.state === 'held') {
        x.state = 'cancelled'
        x.note = 'the agent moved on'
      }
  if (changed) {
    save()
    bus.emit('change')
  }
}
function liveGo(key: string): Go | undefined {
  const g = state.goes?.[key]
  if (!g) return
  return {
    ...g,
    steps: g.steps.map((x) => {
      const w = x.watch ? state.watches?.[x.watch] : undefined
      return w && (x.state === 'started' || x.state === 'running')
        ? {
            ...x,
            ...(w.job?.log && { log: w.job.log }),
            ...(w.on && { on: w.on }),
            state: (w.job ? (w.job.pid ? 'running' : w.job.error ? 'failed' : 'started') : 'running') as GoState,
            ...(w.job?.error && { note: w.job.error }),
            ...(w.on && { note: `on ${w.on}` }),
          }
        : x
    }),
  }
}
/** The end of a job's log: only a log Concierge wrote for a job (its jobs folder, its own name), never another file. */
async function jobTail(log: string): Promise<string> {
  const dir = join(STATE_DIR, 'jobs')
  if (!log.startsWith(dir + '/') || !/^w?[\w-]+\.log$/.test(log.slice(dir.length + 1))) return ''
  return (await readFile(log, 'utf8').catch(() => '')).split('\n').slice(-60).join('\n').slice(-6000)
}
/** A job's check on the machine it runs on; one that can't be reached counts as not yet. */
const remoteCheck = (w: Watch) => {
  const m = machines.get(w.on!)
  return m
    ? call<{ ok: boolean; out: string }>(
        m.base,
        machineToken(),
        'POST',
        '/x/job-check',
        { check: w.check },
        90_000,
      ).catch(() => ({ ok: false, out: `${w.on} can't be reached` }))
    : Promise.resolve({ ok: false, out: `${w.on} isn't known` })
}
// ponytail: one check at a time, on the machine that runs the work; a slow check delays the others by up to its 60s limit
/** A condition's check: the PR's facts, read once, and where they leave it (conds.ts). Unreadable: not yet. */
async function condCheck(w: Watch): Promise<{ ok: boolean; out: string; blocked?: boolean }> {
  const c = w.cond!
  const json = await promisify(execFile)(
    'gh',
    ['pr', 'view', String(c.pr), '-R', w.repo, '--json', 'state,mergeable,headRefOid,statusCheckRollup'],
    { timeout: 30_000, maxBuffer: 1 << 22 },
  ).then(
    (r) => r.stdout,
    () => '',
  )
  const f = factsOf(json, config.ciGate?.[w.repo])
  if (!f) return { ok: false, out: `#${c.pr} couldn't be read from GitHub: tried again on the next pass` }
  const e = condEnding(c, f)
  w.blocked = e.end === 'blocked' ? { why: e.why, ...(e.action && { action: e.action }) } : undefined
  return { ok: e.end === 'held' || e.end === 'failed', out: e.why, blocked: e.end === 'blocked' }
}
let checkingWatches = false
/**
 * Nobody waits (offer.ts NO_WAIT): a watch that only waits (for a review, CI, a merge; no job behind it) is ended, with
 * the steps held for it, so nothing reads "Concierge runs a watch" for hours. Jobs run on. Once at start and with every check.
 */
function dropWaits() {
  const ws = Object.values(state.watches ?? {}).filter((w) => !w.job)
  if (!ws.length) return
  for (const w of ws) {
    delete state.watches![w.id]
    const g = state.goes?.[w.key]
    const st = g?.steps.find((x) => x.watch === w.id)
    if (st)
      Object.assign(st, {
        state: 'cancelled',
        note: "Concierge doesn't wait for this: it shows here by itself when GitHub has it",
        watch: undefined,
      })
    // what was held for it alone goes with it (nothing else of that go still runs)
    if (g && !g.steps.some((x) => x.watch || x.run || x.op))
      for (const x of g.steps)
        if (x.state === 'held')
          Object.assign(x, { state: 'cancelled', note: 'it waited on a watch, and Concierge no longer waits' })
  }
  save()
  bus.emit('change')
}
setTimeout(dropWaits, 5000)
async function checkWatches() {
  dropWaits()
  if (fleet.elsewhere() || checkingWatches || !Object.keys(state.watches ?? {}).length) return
  checkingWatches = true
  try {
    const started = await startJobs()
    if (
      (await tickWatches(
        state.watches!,
        (w) =>
          w.job && !w.job.pid && !w.job.error
            ? Promise.resolve({ ok: false, out: '' })
            : (w.cond ??= condFromCheck(w.check))
              ? condCheck(w)
              : w.on
                ? remoteCheck(w)
                : runCheck(w.check, config.repos[w.repo]),
        wakeWatch,
      )) ||
      started
    ) {
      save()
      bus.emit('change')
    }
  } finally {
    checkingWatches = false
  }
}
every('watches', checkWatches, 30_000)
bus.on('pr-handovers', (p: Pr, hs: Handover[]) => {
  void handOver({ src: `#${p.number}`, key: p.id }, hs)
})

// --- a ticket hands over to its PRs (handover.ts): from then on their agents own its next steps ---------------
const prKey = (p: PrRef) => `${p.repo}#${p.number}`
const prStateOf = (p: PrRef): 'open' | 'merged' | 'closed' => {
  const s = state.prs[prKey(p)],
    h = execBoard.health[prKey(p)]
  return s?.merged || h?.merged || h?.state === 'MERGED'
    ? 'merged'
    : s?.closed || h?.state === 'CLOSED'
      ? 'closed'
      : 'open'
}
const isOpen = (p: PrRef) => prStateOf(p) === 'open'
const refsOf = (h: Pick<TicketHandover, 'to'>) =>
  `${h.to.map((p) => `#${p.number}`).join(' → ')}${h.to.length > 1 ? ' (its stack)' : ''}`
/** Hand the ticket over when its run produced its PRs (handoverDue says when); true when the record changed. */
function settleHandover(t: Ticket, quiet = false) {
  const run = latestRun(t.id)
  if (run?.ids.some((id) => id.startsWith('STACK-'))) return false
  const was = state.handed?.[t.id]
  // open only when known to be (tracked, or on the board): a PR Concierge knows nothing of is never handed to
  const known = (p: PrRef) => !!(state.prs[prKey(p)] || execBoard.health[prKey(p)])
  if (was && !was.to.some(known)) {
    delete state.handed![t.id]
    return true
  } // handed to PRs Concierge knows nothing of (a run's mere mention): taken back
  const prs = prsOf(t, run).map((p) => ({
    repo: p.repo,
    number: p.number,
    open: known(p) && isOpen(p),
    agentAt: state.prs[prKey(p)]?.job?.queuedAt,
  }))
  const steps = run ? withoutCiWatch(run.next)?.steps : undefined
  const due = handoverDue({ run: run && { ...run, outcome: run.outcomes[t.id]?.outcome }, prs, steps, was })
  if (!due) return false
  const fresh = was?.run !== due.run
  // what the ticket left open goes to the PR's agent once: what it already lists, or was handed already, aside
  const main = state.prs[prKey(mainOf(due, isOpen)!)]
  const theirs = [...(main?.job?.next?.steps ?? []).map((x) => x.text), ...(main?.handoffs ?? []).map((x) => x.text)]
  // (handed already, only its PRs changed: due is the record as it was, with them)
  const carry = fresh
    ? [...new Set([...(was && !was.carriedAt ? (was.carry ?? []) : []), ...carryOf(steps, theirs)])]
    : []
  const h: TicketHandover = fresh ? { ...due, ...(carry.length > 0 && { carry }) } : (due as TicketHandover)
  ;(state.handed ??= {})[t.id] = h
  // (no run of its own: no feed to note it in, and nothing new to tell)
  if (fresh && run) {
    // none of them open (merged, closed): no agent there owns anything, and new words here start a new PR
    const over = !h.to.some(isOpen)
    const text = over
      ? `Handed over to ${refsOf(h)}: ${h.to.every((p) => prStateOf(p) === 'merged') ? 'merged' : 'no longer open'}, so nothing waits there. New words on this ticket start a new pull request.`
      : `Handed over to ${refsOf(h)}${h.why === 'pr-agent' ? ': its agent has worked on it since' : ''}. Its agent owns the next steps from here; this ticket's are no longer offered.${carry.length ? ` ${carry.length} step${carry.length === 1 ? '' : 's'} left open here go${carry.length === 1 ? 'es' : ''} to it with the next word it gets.` : ''}`
    // said once in a run's feed: one ticket's page showed the same line six times in a row
    if (run.handedSaid?.includes(text)) return true
    run.handedSaid = [...(run.handedSaid ?? []), text].slice(-8)
    note(`exec:${run.id}`, { at: h.at, kind: 'event', text })
    // news only when it is: the first pass after an update hands over every older shipped ticket, quietly
    if (!quiet && Date.now() - Date.parse(run.endedAt ?? run.queuedAt) < 6 * 3600_000)
      alertAs(ticketTarget(t.id), {
        action: 'handed-over',
        tone: 'info',
        source: { kind: 'agent', name: run.label ?? 'Ship' },
        detail: `to ${refsOf(h)}`,
        text: `Handed over to ${refsOf(h)}: its agent owns the next steps`,
      })
  }
  return true
}
function settleHandovers(ids?: string[], quiet = false) {
  let changed = false
  for (const t of execBoard.tickets)
    if ((!ids || ids.includes(t.id)) && !ticketBusy(t.id)) changed = settleHandover(t, quiet) || changed
  if (changed) {
    save()
    ticketCache = undefined
    bus.emit('exec')
  }
}
let settleSoon: ReturnType<typeof setTimeout> | undefined
// once at start: the PRs earlier runs claimed only by mentioning them (an old revert they cited) checked with GitHub,
// and dropped when they aren't the run's (runOwns); their tickets' hand-overs follow on the next settle
setTimeout(
  () =>
    void (async () => {
      const week = Date.now() - 7 * 86400_000
      for (const run of Object.values(state.execs).filter((r) => Date.parse(r.queuedAt) > week && r.prs.length)) {
        const keep = []
        for (const p of run.prs)
          keep.push(state.prs[prKey(p)] || execBoard.health[prKey(p)] || (await runOwns(run, p)) ? p : undefined)
        const own = keep.filter((p): p is (typeof run.prs)[number] => !!p)
        if (own.length !== run.prs.length) {
          console.log(
            `exec ${run.id}: dropped PRs it only mentioned: ${run.prs
              .filter((p) => !own.includes(p))
              .map((p) => `#${p.number}`)
              .join(', ')}`,
          )
          run.prs = own
        }
      }
      save()
      settleHandovers(undefined, true)
      bus.emit('exec')
    })().catch((e) => console.warn(`run PR check: ${(e as Error).message}`)),
  30_000,
)
const settleLater = () => {
  settleSoon ??= setTimeout(() => {
    settleSoon = undefined
    settleHandovers()
  }, 2000)
}
// a PR's agent started (a review, a fix, your words there): its ticket's words are older than what it knows now
bus.on('started', (id: string) => {
  if (state.prs[id]) settleLater()
})
/**
 * The steps a handed ticket left open, for this PR's agent: added to the next word it gets, once. Only the PR the
 * ticket's words go to (the top of its open stack) carries them.
 */
function carriedTo(p: Pr, drop = false) {
  // several tickets that handed over the same steps (a stack of them, onto one PR) are said once, naming them all:
  // before, each ticket's copy went in its own paragraph, sixteen times over
  const same = new Map<string, { ids: string[]; lines: string[] }>()
  const now = new Date().toISOString()
  for (const [id, h] of Object.entries(state.handed ?? {})) {
    const m = h.carry?.length && !h.carriedAt ? mainOf(h, isOpen) : undefined
    if (!m || prKey(m) !== p.id) continue
    h.carriedAt = now
    if (drop) {
      note(`exec:${h.run}`, {
        at: now,
        kind: 'event',
        text: `#${p.number} is ${p.merged ? 'merged' : 'closed'}: the steps left open here were about it, and are done with it.`,
      })
      continue
    }
    const k = h.carry!.join('\n'),
      g = same.get(k) ?? { ids: [], lines: h.carry! }
    g.ids.push(id)
    same.set(k, g)
    note(`exec:${h.run}`, {
      at: now,
      kind: 'event',
      text: `The ${h.carry!.length} step${h.carry!.length === 1 ? '' : 's'} left open here went to #${p.number}'s agent.`,
    })
  }
  const out = [...same.values()]
    .map((g) => carryNote(g.ids.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', '), g.lines))
    .join('')
  if (out || drop) {
    save()
    bus.emit('exec')
  }
  return out
}

let followed = false
bus.on('finished', (id: string, job: Job) => {
  const pr = state.prs[id]
  if (!pr) return
  // its new answer settles the go before it, now (not when a page next reads it): what it no longer has is cancelled
  if (job.state === 'done')
    void prOffer(pr, false)
      .then((x) => (x === ASK ? undefined : settleGo(pr.id, x.steps?.directions, job.endedAt)))
      .catch(() => {})
  // its publish run pushed and listed the replies: Concierge posts them now (the one poster)
  // (your Push & reply started it: its replies go out under that click, whatever the switch says)
  if (
    pr.mine &&
    job.kind === 'publish' &&
    job.state === 'done' &&
    draftsFor(state.replies, pr.id).length &&
    !posting.has(pr.id)
  ) {
    posting.add(pr.id)
    void withGrant('Push & reply', () => postHeld([pr]), { repo: pr.repo })
  }
  // publishing is on and you started this run by talking to it: what it marked and drafted is published now, as Publish
  // would (publish.ts). A run that started by itself stays ready for your click
  autoPublish(pr, `pr:${pr.id}:${job.queuedAt}`, {
    done: job.state === 'done',
    byYou: !!job.said,
    clicked: job.kind === 'publish' || job.kind === 'post' || job.kind === 'approve',
  })
  // an agent may have pushed from its own worktree: your checkout of that branch follows when it is only behind
  if (pr.mine) setTimeout(() => followRemote([pr]).catch((e) => console.error('follow remote:', e.message)), 3000)
  const src = agentOf(JOB[job.kind])
  if (job.refused?.length)
    alertAs(prTarget(pr), { action: 'refused', tone: 'warn', source: src, detail: refusedNote(job) })
  if (job.state === 'done')
    stepsFor(job, id)
      .then((n) => {
        bus.emit('change')
        if (asks(n ?? undefined))
          alertAs(prTarget(pr), {
            action: 'asks-you',
            tone: 'you',
            needs: true,
            source: src,
            detail: askDetail(n ?? undefined),
          })
        else
          alertAs(prTarget(pr), {
            action: job.kind === 'publish' ? 'published' : 'run-finished',
            tone: 'ok',
            source: src,
          })
      })
      .catch(() => {})
  if (job.state === 'failed')
    alertAs(prTarget(pr), {
      action: job.kind === 'publish' ? 'publish-failed' : 'run-failed',
      tone: 'warn',
      source: src,
      detail: gistOf(job.error, 120),
    })
  if (isFollowUp(job.kind)) {
    // show the new review at once; GitHub can take a few seconds to list it, so look twice more
    const sync = () =>
      refreshOne(id)
        .then(() => bus.emit('change'))
        .catch((e) => console.error('refresh', id, e.message))
    sync()
    setTimeout(sync, 5000)
    setTimeout(sync, 15000)
  }
  // map the change while you open crit (only when following is on for this PR); if the repo is being mapped right now, wait for the richer map
  else if (job.state === 'done' && pr.explainFollow === true)
    mapping(pr.repo) ? explainAfterBase(pr, false) : enqueueExplain(pr)
})

// a background skills check found something new missing (or back): the pages re-render their run buttons
whenMissingChanges(() => {
  bus.emit('exec')
  bus.emit('change')
})

// --- linked work: a PR and the Linear ticket it ships (named in its title, branch or description) ------------
export type Linked = {
  kind: 'pr' | 'ticket'
  id: string
  label: string
  title: string
  url?: string
  agent: 'working' | 'asks' | 'idle' | 'none'
  said?: string
  area?: string
  suggest?: string
}
const firstLine = (t?: string) =>
  t
    ?.replace(/[#*_`>]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
    ?.slice(0, 180)
// its own: named in its title or branch, or one its body closes ("Fixes AI-12"). A body that only mentions tickets (a
// release's list, an ADR's references) would tie every one of them, and their PRs, into one Work
const ticketsOf = (p: Pr) => {
  const closes = [
    ...(p.body ?? '').matchAll(
      /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|implements?)[:\s]+([A-Za-z]{2,4}-\d{1,6})\b/gi,
    ),
  ].map((m) => m[1])
  const ids = new Set([
    ...(`${p.title} ${p.head}`.toUpperCase().match(/\b[A-Z]{2,4}-\d{1,6}\b/g) ?? []),
    ...closes.map((x) => x.toUpperCase()),
  ])
  return execBoard.tickets.filter((t) => ids.has(t.id))
}
const ticketLink = (id: string, views: TicketView[]): Linked | undefined => {
  const t = views.find((x) => x.id === id)
  if (!t) return undefined
  const asks = t.agentWaiting || pendingOf(t.run?.next) > 0
  return {
    kind: 'ticket',
    id: t.id,
    label: t.id,
    title: t.title,
    url: t.url,
    agent: t.busy ? 'working' : asks ? 'asks' : t.run ? 'idle' : 'none',
    said: firstLine(t.run?.summary),
  }
}
const prLink = (p: Pr): Linked => {
  const j = p.job,
    busy = j?.state === 'running' || j?.state === 'queued'
  return {
    kind: 'pr',
    id: p.id,
    label: `#${p.number}`,
    title: p.title,
    url: p.url,
    agent: busy ? 'working' : pendingOf(j?.next) ? 'asks' : j ? 'idle' : 'none',
    said: firstLine(j?.summary),
  }
}
export const linksOfPr = (p: Pr, views = ticketViews()): Linked[] =>
  ticketsOf(p).flatMap((t) => ticketLink(t.id, views) ?? [])
export const linksOfTicket = (t: Ticket, said = ''): Linked[] => {
  const links = prsOf(t).flatMap((x) => {
    const p = state.prs[`${x.repo}#${x.number}`]
    return p && !p.closed ? [{ ...prLink(p), area: areaOf(p.title, p.head), number: p.number }] : []
  })
  const pick = said
    ? suggestPr(
        said,
        links.map((l) => ({ number: l.number, area: l.area })),
      )
    : undefined
  return links
    .map(({ number, ...l }) => (number === pick?.number ? { ...l, suggest: pick.why } : l))
    .sort((a, b) => Number(!!b.suggest) - Number(!!a.suggest))
}
// an agent starting while its counterpart works (or has just left a word) is told, so they don't work over each other
// --- Works (work.ts): what is linked shares one memory ------------------------------------------------------
// a repo none of whose PRs ever named a ticket works without tickets: its open PRs are one Work, so one memory and one
// chat look after all of it (ponytail: read again at most once a minute; a first PR naming a ticket splits it up)
let noTickets: { at: number; repos: Set<string> } = { at: 0, repos: new Set() }
function ticketless(repo: string) {
  if (Date.now() - noTickets.at > 60_000) {
    // from the PRs alone (a ticket id in a title, or a branch that starts with one), never the board: before Linear is read (a restart, a
    // machine without its key) the board is empty, and every repo would look ticketless and fold into one Work
    const named = new Set(
      Object.values(state.prs)
        .filter((p) => /\b[A-Z]{2,5}-\d+\b/.test(p.title) || /^[a-z]{2,5}-\d+(?:[-_/]|$)/i.test(p.head))
        .map((p) => p.repo),
    )
    noTickets = {
      at: Date.now(),
      repos: new Set(
        Object.values(state.prs)
          .map((p) => p.repo)
          .filter((r) => !named.has(r)),
      ),
    }
  }
  return noTickets.repos.has(repo)
}
function workEdges(k: string): string[] {
  const manual = Object.values(state.works ?? {})
    .flatMap((w) => w.links)
    .flatMap(([a, b]) => (a === k ? [b] : b === k ? [a] : []))
  const open = (id: string) => !!state.prs[id] && !state.prs[id].closed
  if (k.startsWith('pr:')) {
    const p = state.prs[k.slice(3)]
    if (!p) return manual
    const repoMates =
      !p.closed && ticketless(p.repo)
        ? Object.values(state.prs)
            .filter((x) => x.repo === p.repo && x.id !== p.id && !x.closed)
            .map((x) => `pr:${x.id}`)
        : []
    return [
      ...ticketsOf(p).map((t) => `ticket:${t.id}`),
      ...(p.stack ?? [])
        .map((x) => `${x.repo}#${x.number}`)
        .filter((id) => id !== p.id && open(id))
        .map((id) => `pr:${id}`),
      ...repoMates,
      ...manual,
    ]
  }
  const id = k.slice(7)
  return [
    ...Object.values(state.prs)
      .filter((p) => !p.closed && ticketsOf(p).some((t) => t.id === id))
      .map((p) => `pr:${p.id}`),
    ...manual,
  ]
}
/** A member's Work (merged with any other it is now linked to) and its members, labelled. */
export function workOfMember(key: string) {
  const keys = component(key, workEdges)
  const w = workFor(state as unknown as WorkStore & typeof state, keys)
  const members = keys
    .map((k) => {
      if (k.startsWith('pr:')) {
        const p = state.prs[k.slice(3)]
        return { key: k, kind: 'pr' as const, label: `#${p?.number ?? k.split('#')[1]}`, title: p?.title ?? '' }
      }
      const t = execBoard.tickets.find((x) => x.id === k.slice(7))
      return { key: k, kind: 'ticket' as const, label: k.slice(7), title: t?.title ?? '' }
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, undefined, { numeric: true }))
  return { w, members }
}
/** Your words on a member: kept in its Work's memory, so every run on any part of it follows them. */
function rememberSaid(key: string, text: string) {
  const { w } = workOfMember(key)
  rememberWork(w, key, text)
  save()
}
;(state as { works?: unknown }).works ??= {}
;(state as { workOf?: unknown }).workOf ??= {}

// a part's work moved on: pages showing the shared chat of a Work it is in read the others again (at most every 3s)
let feedSoon: ReturnType<typeof setTimeout> | undefined
bus.on('activity', (id: string) => {
  const key = id.startsWith('exec:')
    ? state.execs[id.slice(5)]?.ids.map((t) => `ticket:${t}`).find((k) => state.workOf?.[k])
    : `pr:${id}`
  const w = key && state.workOf?.[key]
  if (!w || Object.values(state.workOf ?? {}).filter((x) => x === w).length < 2) return
  feedSoon ??= setTimeout(() => {
    feedSoon = undefined
    stale('/works/feed')
  }, 3000)
})

/**
 * Once: every Work filled from what its parts held before Works existed. What you said on each part (your words in
 * its history), the stack's direction, and each part's Intent and Understanding cards, all into the Work's.
 */
async function seedWorks() {
  if (state.worksSeeded || !fleet.mayWrite()) return
  if (!execBoard.tickets.length) {
    setTimeout(() => void seedWorks(), 60_000).unref()
    return
  } // the board isn't read yet
  const done = new Set<string>()
  const keys = [
    ...Object.values(state.prs)
      .filter((p) => !p.closed)
      .map((p) => `pr:${p.id}`),
    ...execBoard.tickets.map((t) => `ticket:${t.id}`),
  ]
  let n = 0
  for (const k of keys) {
    if (done.has(k)) continue
    const { w, members } = workOfMember(k)
    for (const m of members) done.add(m.key)
    if (members.length < 2) continue
    for (const m of members) {
      const feed = m.kind === 'pr' ? await loadActivity(m.key.slice(3)) : await ticketActivity(m.key.slice(7))
      for (const a of feed.filter((x) => x.kind === 'you' && !x.lane).slice(-30))
        w.said.push({ text: a.text.slice(0, 2000), at: a.at, on: m.key })
    }
    for (const d of Object.values(state.stackDirections ?? {})) {
      const on = d.numbers.map((x) => `pr:${d.repo}#${x}`).find((x) => members.some((m) => m.key === x))
      if (on) w.said.push({ text: `The direction the stack follows: ${d.text}`, at: d.at, on })
    }
    const seen = new Set<string>()
    w.said = w.said
      .sort((a, b) => a.at.localeCompare(b.at))
      .filter((x) => {
        const id = `${x.on}|${x.text}`
        return !seen.has(id) && !!seen.add(id)
      })
      .slice(-200)
    // the cards: each part's own, and its stack's, into the Work's
    const stacks = members.flatMap((m) => {
      const p = m.kind === 'pr' ? state.prs[m.key.slice(3)] : undefined
      return p?.stack && p.stack.length > 1 ? [`stack:${p.stack[0].repo}#${p.stack[0].number}`] : []
    })
    adoptCards(`work:${w.id}`, [...new Set([...members.map((m) => m.key), ...stacks])])
    n++
  }
  state.worksSeeded = true
  save()
  console.log(`works: filled ${n} from what their parts held`)
}
setTimeout(() => void seedWorks(), 30_000).unref()
// the fix marks left in this clone (from before the ledger, or a run that ended while this was down): into the ledger once
setTimeout(() => {
  if (fleet.mayWrite())
    void Promise.all(Object.keys(config.repos).map((repo) => collectFixes(repo, '', 'boot'))).then(() =>
      reharvestPending(),
    )
}, 20_000).unref()

/** The parts your words name with @ (a ticket @AI-1500, a PR @#5201 of this repository or @owner/repo#12): linked into
 *  `here`'s Work. Returns what the agent should be told about the ones that are new to it. */
function linkMentions(here: string, text: string, repo?: string): string {
  const named = [
    ...[...text.matchAll(/@([A-Z]{2,5}-\d{1,6})\b/g)].map((m) => `ticket:${m[1]}`),
    ...[...text.matchAll(/@(?:([\w.-]+\/[\w.-]+))?#(\d+)\b/g)]
      .map((m) => `pr:${m[1] ?? repo}#${m[2]}`)
      .filter((k) => !!state.prs[k.slice(3)]),
  ]
  const before = new Set(workOfMember(here).members.map((m) => m.key))
  const fresh = [...new Set(named)].filter((k) => k !== here && !before.has(k))
  if (!fresh.length) return ''
  const { w } = workOfMember(here)
  for (const k of fresh) w.links.push([here, k])
  workOfMember(here) // merges their Works into this one
  save()
  stale('/works')
  const about = fresh.map((k) => {
    if (k.startsWith('pr:')) {
      const x = state.prs[k.slice(3)]!
      return `- PR #${x.number} "${x.title}" (${x.head} into ${x.base})${x.job?.summary ? `; its agent last said: ${firstLine(x.job.summary)}` : ''}`
    }
    const t = execBoard.tickets.find((x) => x.id === k.slice(7))
    return `- Linear ticket ${k.slice(7)}${t ? ` "${t.title}"\n${t.description.slice(0, 2500)}` : ' (not on your board: read it in Linear)'}`
  })
  return `\n\n(Linked to this work just now, as the developer asked with @: it shares this work's memory from here on.\n${about.join('\n')}\nIf the message asks to bring one of them into this work (integrate a ticket into the stack, take over a PR), plan where it fits and do it as part of this work.)`
}

/** Where each other part of the Work stands now: a PR's branch and review, a ticket's run, branch and PRs. So an agent
 *  whose build needs a sibling's knows it is being made (and where) instead of failing for it. */
function workNow(members: { key: string; label: string }[], here: string): string {
  const lines = members
    .filter((m) => m.key !== here)
    .map((m) => {
      if (m.key.startsWith('pr:')) {
        const x = state.prs[m.key.slice(3)]
        return (
          x &&
          `- PR #${x.number}: branch ${x.head} into ${x.base}, ${x.closed ? 'closed' : x.reviewDecision === 'APPROVED' ? 'APPROVED' : 'in review'}${x.job?.state === 'running' ? ', its agent working now' : ''}`
        )
      }
      const id = m.key.slice(7),
        r = Object.values(state.execs)
          .filter((x) => x.ids.includes(id))
          .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
      const o = r?.outcomes[id]
      return `- ${id}: ${!r ? 'no run yet' : r.state === 'running' || r.state === 'queued' ? `its agent is ${r.state === 'running' ? 'WORKING now' : 'queued'}${r.label ? ` (${r.label})` : ''}` : `its last run ${r.state}`}${o?.branch ? `, building on branch ${o.branch}${o.sha ? ` at ${o.sha.slice(0, 9)}` : ''}` : ''}${r?.prs.length ? `, PRs ${r.prs.map((p) => `#${p.number}`).join(', ')}` : ''}`
    })
    .filter(Boolean)
  return lines.length ? `\n\nWhere the other parts stand now (Concierge, live):\n${lines.join('\n')}` : ''
}

setLinkNote(({ pr: p, ticketIds }) => {
  const here = p
    ? `pr:${p.id}`
    : ticketIds?.[0] && execBoard.tickets.some((t) => t.id === ticketIds[0])
      ? `ticket:${ticketIds[0]}`
      : undefined
  const shared = here
    ? (() => {
        const { w, members } = workOfMember(here)
        return workBrief(w, members, here) + workNow(members, here)
      })()
    : ''
  const others = p
    ? linksOfPr(p)
    : (ticketIds ?? []).flatMap((id) => {
        const t = execBoard.tickets.find((x) => x.id === id)
        return t ? linksOfTicket(t) : []
      })
  // the PRD of the plan its tickets belong to (prd.ts): Product's part wins, and its decisions come back as DECISION lines
  const agreed = prdNoteFor(p ? others.filter((l) => l.kind === 'ticket').map((l) => l.id) : (ticketIds ?? []))
  if (!others.length) return shared + agreed
  const line = (l: Linked) =>
    `- ${l.kind === 'ticket' ? `Linear ticket ${l.id}` : `PR ${l.label}`} "${l.title}": its agent is ${l.agent === 'working' ? 'WORKING on it right now' : l.agent === 'asks' ? 'waiting on the owner' : l.agent === 'idle' ? 'idle' : 'not started'}${l.said ? `; its last word: "${l.said}"` : ''}`
  return (
    shared +
    '\n\nLinked work, handled by another agent of Concierge (the owner can hand the work between you):\n' +
    others.map(line).join('\n') +
    '\nIf it is working right now, do not push to the same branch or post on the same threads; say in your final message what you left for it.' +
    agreed
  )
})
bus.on('decisions', (ids: string[], text: string, from: string) => decisionsFrom(ids, text, from))
// publishing turned on (publish.ts): what an automatic path held for it goes now; the align and the stack links follow on
// the next sync by themselves
bus.on('publish-on', () => {
  forgetOwed()
  writeHeldDecisions()
  void doPoll().catch(() => {})
})
bus.on('pr-decisions', (p: Pr, text: string) =>
  decisionsFrom(
    linksOfPr(p)
      .filter((l) => l.kind === 'ticket')
      .map((l) => l.id),
    text,
    `PR #${p.number}`,
  ),
)

const app = new Hono().basePath('/api')
// another website can't make Concierge act: a page you visit could otherwise POST to 127.0.0.1 and start a run, post
// a review or write to Linear (it can't read the answer, but the action would happen). Browsers say where a request
// comes from (Sec-Fetch-Site); anything changing state from another site is refused. This page's own calls are
// same-origin, and scripts and the other machines send no such header.
app.use('*', async (c, next) => {
  const m = c.req.method,
    site = c.req.header('sec-fetch-site')
  if (
    m !== 'GET' &&
    m !== 'HEAD' &&
    m !== 'OPTIONS' &&
    (site === 'cross-site' || site === 'same-site' || !originOk(c.req.header('origin'), extraHosts()))
  ) {
    return c.json({ error: 'Refused: this request came from another website' }, 403)
  }
  // a read from another site's page is refused too (an <img> or a link there pointing here): it couldn't see the
  // answer, but some reads start work that is paid for (a ticket's environment, an agent's next steps)
  if (site === 'cross-site') return c.json({ error: 'Refused: this request came from another website' }, 403)
  await next()
})
// your own publishing clicks: each such route's operation goes out under its grant (publish.ts clickGrants)
clickGrants(app)
// every refusal carries a code beside its sentence, so a page (or a script) decides on the code and shows the sentence:
// the route's own when it gave one (elsewhere, held, busy, handed_over), else the kind its status means
const CODE: Record<number, string> = {
  400: 'invalid',
  401: 'signed_out',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'too_large',
  429: 'limited',
  502: 'unreachable',
  503: 'unavailable',
}
app.use('*', async (c, next) => {
  await next()
  if (c.res.status < 400 || !c.res.headers.get('content-type')?.includes('json')) return
  const body = (await c.res
    .clone()
    .json()
    .catch(() => undefined)) as { error?: unknown; code?: unknown } | undefined
  if (!body || typeof body !== 'object' || body.error === undefined || body.code !== undefined) return
  const res = c.res
  c.res = undefined
  c.res = new Response(
    JSON.stringify({
      ...body,
      code: /^Publishing is off:/.test(String(body.error))
        ? 'publish-off'
        : (CODE[res.status] ?? (res.status >= 500 ? 'failed' : 'refused')),
    }),
    { status: res.status, headers: res.headers },
  )
})
// what is sent is bounded (a snapshot of a page is the largest thing a page sends: a few megabytes), so one request
// can't make the server hold whatever it is given
app.use(
  '*',
  bodyLimit({
    maxSize: 32 * 1024 * 1024,
    onError: (c) => c.json({ error: 'That is too large to send (32 MB at most)' }, 413),
  }),
)
// a route that throws answers with what went wrong, as JSON like every other answer (not the framework's bare
// "Internal Server Error", which the page can't read), and says so in the log with the route
app.onError((e, c) => {
  // what was sent couldn't be read as JSON: the sender's mistake (400), not a fault here
  if (e instanceof SyntaxError && /JSON/i.test(e.message))
    return c.json({ error: 'That request wasn’t valid JSON' }, 400)
  console.error(`[api] ${c.req.method} ${c.req.path}:`, e)
  return c.json({ error: e instanceof Error ? e.message : String(e) }, 500)
})
// an answer that hasn't changed goes back as an empty 304 (the page's browser keeps the last one and asks with its
// ETag): the big reads (an explanation, a feed, the setup) aren't sent and parsed again. Never the live stream or a profile
const tagged = etag({ weak: true })
app.use('*', async (c, next) => {
  if (c.req.method !== 'GET' || c.req.path.endsWith('/events') || c.req.path.includes('/debug/')) return next()
  await tagged(c, next)
  if (c.res.status === 200 || c.res.status === 304) c.header('Cache-Control', 'no-cache') // kept, but asked again every time
})
// --- scope: this machine or the whole fleet --------------------------------------------------------------------------
// Every machine follows the same state, so it is one API; the scope only filters what the lists return. Asked for with
// ?scope=self|fleet or the page's x-concierge-scope header; unsaid, it follows how the page was opened: this machine's
// localhost is that machine (self), the tailnet link is the fleet. One machine: always the fleet (it is this one)
type ViewScope = 'self' | 'fleet'
const scopeOf = (c: {
  req: { query: (k: string) => string | undefined; header: (k: string) => string | undefined }
}): ViewScope => {
  const said = c.req.query('scope') ?? c.req.header('x-concierge-scope')
  if (fleetMachines().length < 2) return 'fleet'
  if (said === 'self' || said === 'fleet') return said
  return c.req.header('x-forwarded-for') ? 'fleet' : 'self'
}
/** The repositories this machine doesn't have (not allowed here, or unticked and kept for now): what self leaves out. */
const awayHere = () => new Set(Object.keys(config.repos).filter(notHere))
const repoOfPr = (id: string) => state.prs[id]?.repo ?? id.split('#')[0]

// the role the page is in comes with each request: what it starts runs that role's commands (roles.ts)
app.use('*', (c, next) => withRole(c.req.header('x-concierge-role'), next))
// a machine that may not save (another one holds the lease, or this one just woke) does no click itself: a reply or a
// run started here would live only in its memory. It hands the click to the machine that saves, over the machines' own
// link (the machine key), so a page opened on any machine's localhost stays live; the result comes back here within 2s
// (replica.ts). No machine that saves answering: refused, as before
// What acts on this machine itself stays here, on any machine: updating it, its own sign-ins, its clones and worktrees,
// a terminal on it. None of it is the shared state
const HERE_ONLY =
  /^\/api\/(update$|claude-auth\/|azure\/login$|github\/login$|connections\/login|accounts\/[^/]+\/(login|adopt-login|gemini-code)$|setup\/(clone|validate|skills)$|worktrees\/clean$|debug\/|(prs|exec)\/[^/]+\/resume-terminal$)/
// what only the main server knows whole (every machine, how full each is, the joins, where they differ): a follower
// shows the main server's, so Settings → Machines lists the whole fleet on any machine's localhost
// (an account's machines and its sync check ask every machine, which only the main one knows)
const FLEET_VIEW =
  /^\/api\/(hooks|machines|machines\/joins|machines\/[^/]+\/logs|fleet\/alignment|repos\/held|accounts\/[^/]+\/(machines|security))$/
app.use('*', async (c, next) => {
  if (fleet.mayWrite() || (c.req.method === 'GET' ? !FLEET_VIEW.test(c.req.path) : HERE_ONLY.test(c.req.path)))
    return next()
  const main = (await replicaPeers()).find((p) => p.active)
  if (main)
    try {
      const r = await call<{ status: number; text: string; type?: string }>(
        main.base,
        machineToken(),
        'POST',
        '/x/api',
        {
          method: c.req.method,
          path: c.req.path + new URL(c.req.url).search,
          body: await c.req.text(),
          role: c.req.header('x-concierge-role'),
        },
        120_000,
      )
      return new Response(r.text, { status: r.status, headers: { 'content-type': r.type ?? 'application/json' } })
    } catch (e) {
      console.warn(`api: couldn't hand ${c.req.method} ${c.req.path} to ${main.name}: ${(e as Error).message}`)
    }
  if (c.req.method === 'GET') return next() // the main server didn't answer: this machine's own view, as before
  return c.json(
    {
      error:
        fleet.whyNot?.() ??
        `${fleet.elsewhere() ?? 'Another machine'} runs Concierge now: nothing done here is kept. Reload in a moment.`,
      code: 'elsewhere',
    },
    409,
  )
})
// one click sent twice (a double click, a slow network, two tabs): the same words to the same agent within a few seconds
// go once; the second is answered as if sent. On the machine that acts (a follower hands it on above)
const SENDS =
  /^\/api\/(prs\/[^/]+\/(reply|steer)|exec\/[^/]+\/(reply|steer)|exec\/tickets\/[^/]+\/(steer|actions|route)|exec\/action|handover\/new|handoff)$/
const recentSends = new Map<string, number>()
app.use('*', async (c, next) => {
  if (c.req.method !== 'POST' || !SENDS.test(c.req.path)) return next()
  const now = Date.now(),
    key = `${c.req.path}|${await c.req.raw.clone().text()}`
  for (const [k, at] of recentSends) if (now - at > 8000) recentSends.delete(k)
  if (recentSends.has(key)) return c.json({ ok: true, duplicate: true })
  recentSends.set(key, now)
  return next()
})
// an application no machine can work on now (machines.ts heldWhy): its pull requests and tickets are there to read, but
// nothing is started for them (a run, a reply, an explanation, an action, a post), so nothing lands where it can't go.
// What only reads or tidies stays open: marking read, dismissing, cancelling or stopping what runs, its domain
const OPEN_ON_HELD = /^(read|dismiss|op\/dismiss|cancel|background\/stop|domain|resume-terminal)$/
async function heldTarget(c: { req: { path: string; json: <T>() => Promise<T> } }): Promise<string | undefined> {
  const m = c.req.path.match(
    /^\/api\/(?:prs\/([^/]+)\/(.+)|exec\/tickets\/([^/]+)\/(actions|steer)|exec\/([^/]+)\/(reply|steer)|exec\/(action|plan)|stacks\/(say|drive))$/,
  )
  if (!m) return undefined
  const body = () =>
    c.req
      .json<{ id?: unknown; ids?: unknown; pr?: unknown }>()
      .catch(() => ({}) as { id?: unknown; ids?: unknown; pr?: unknown })
  const ticketRepo = (id: unknown) =>
    typeof id === 'string' ? ticketViews().find((t) => t.id === id)?.repo : undefined
  const repos: (string | undefined)[] = m[1]
    ? OPEN_ON_HELD.test(m[2])
      ? []
      : [repoOfPr(decodeURIComponent(m[1]))]
    : m[3]
      ? [ticketRepo(decodeURIComponent(m[3]))]
      : m[5]
        ? [state.execs[m[5]]?.repo]
        : m[7] === 'action'
          ? [ticketRepo((await body()).id)]
          : m[7] === 'plan'
            ? [((await body()).ids as unknown[] | undefined) ?? []].flat().map(ticketRepo)
            : m[8] === 'say'
              ? [((await body()).ids as unknown[] | undefined) ?? []]
                  .flat()
                  .map((id) => (typeof id === 'string' ? repoOfPr(id) : undefined))
              : [typeof (await body()).pr === 'string' ? repoOfPr((await body()).pr as string) : undefined]
  for (const r of repos) {
    const why = r && heldWhy(r)
    if (why) return why
  }
  return undefined
}
app.use('*', async (c, next) => {
  if (c.req.method !== 'POST' || !fleet.machine) return next()
  const why = await heldTarget(c)
  if (!why) return next()
  return c.json(
    {
      error: `No machine can work on this now: ${why}. It is here to read; actions wait until one of its machines is back.`,
      held: true,
      code: 'held',
    },
    409,
  )
})
app.get('/alerts', (c) => c.json(alerts()))
// dim a ticket for now: it stays listed, faded and last in its group, until its state changes
app.post('/exec/tickets/:id/dim', async (c) => {
  const { on } = await c.req.json<{ on?: boolean }>()
  const id = c.req.param('id'),
    v = ticketViews().find((t) => t.id === id)
  if (!v) return c.json({ error: 'No such ticket' }, 404)
  const d = { ...state.dimmed }
  for (const k of Object.keys(d)) if (!execBoard.tickets.some((t) => t.id === k)) delete d[k] // gone from your list
  if (on) d[id] = v.bucket
  else delete d[id]
  state.dimmed = d
  save()
  bus.emit('exec')
  return c.json({ ok: true })
})
// bookmarks: on or off for a PR ("pr:<id>") or a ticket ("ticket:<id>")
// set aside: a PR, a stack or a ticket you can't move on now, out of your lists' way (one quiet folded section) and out
// of the counts, until you bring it back; kept across devices
app.post('/aside', async (c) => {
  const b = await bodyOf(c, PinBody)
  if (!b.ok) return b.res
  const { key, on } = b.body
  if (!key || !/^(pr|stack|ticket):\S+$/.test(key))
    return c.json({ error: 'key must be pr:<id>, stack:<repo>#<n> or ticket:<id>' }, 400)
  state.aside = on ? [...new Set([...(state.aside ?? []), key])] : (state.aside ?? []).filter((k) => k !== key)
  save()
  bus.emit('change')
  bus.emit('exec')
  return c.json({ ok: true })
})
app.post('/pins', async (c) => {
  const b = await bodyOf(c, PinBody)
  if (!b.ok) return b.res
  const { key, on } = b.body
  if (!key || !/^(pr|ticket):\S+$/.test(key)) return c.json({ error: 'key must be pr:<id> or ticket:<id>' }, 400)
  pin(key, !!on)
  watchPins()
  bus.emit('change')
  bus.emit('exec')
  return c.json({ ok: true })
})
// each change of a bookmarked item's state is an alert; a merged, closed or done one loses its bookmark
function watchPins() {
  const keys = Object.keys(pins())
  if (!keys.length) return
  const prs = keys.some((k) => k.startsWith('pr:')) ? new Map(views().map((p) => [p.id, p])) : new Map<string, PrView>()
  const tickets = keys.some((k) => k.startsWith('ticket:'))
    ? new Map(ticketViews().map((t) => [t.id, t]))
    : new Map<string, TicketView>()
  const now: Seen[] = keys.flatMap((key): Seen[] => {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    if (kind === 'pr') {
      const raw = state.prs[id]
      if (raw?.closed) return [{ key, text: 'Closed or merged', you: false, gone: true }]
      const p = prs.get(id)
      return p ? [{ key, text: prText(p.status, !!p.mine), you: prYours(p.status, !!p.mine) }] : []
    }
    const t = tickets.get(id)
    return t ? [{ key, text: ticketText(t.bucket), you: ticketYours(t.bucket), gone: t.bucket === 'closed' }] : []
  })
  for (const ch of watch(now)) {
    const [kind, id] = [ch.key.slice(0, ch.key.indexOf(':')), ch.key.slice(ch.key.indexOf(':') + 1)]
    const target = kind === 'pr' ? state.prs[id] && prTarget(state.prs[id]) : ticketTarget(id)
    if (target)
      alertAs(target, {
        action: ch.gone ? (/merged/i.test(ch.text) ? 'merged' : 'closed') : 'status-changed',
        tone: ch.you ? 'you' : ch.gone ? 'ok' : 'info',
        needs: ch.you,
        pin: true,
        source: { kind: 'concierge', name: 'Bookmark' },
        detail: ch.text,
        text: ch.text,
      })
  }
}
let pinsSoon: ReturnType<typeof setTimeout> | undefined
const pinsLater = () => {
  pinsSoon ??= setTimeout(() => {
    pinsSoon = undefined
    watchPins()
  }, 2000)
}
bus.on('change', pinsLater)
bus.on('exec', pinsLater)
app.post('/alerts/seen', async (c) => {
  const { keys } = await c.req.json<{ keys?: string[] }>().catch(() => ({ keys: undefined }))
  seeAlerts(keys)
  return c.json({ ok: true })
})
const pr = (id: string) => state.prs[decodeURIComponent(id)]

// machine: which of two machines runs it (DECK_NAME), so crit links opened through the shared link reach this one.
// alive: answers without asking anything else (GitHub, the agents), for Docker's health check
app.get('/alive', (c) => c.text('ok'))
app.get('/me', async (c) =>
  c.json({
    ...(await getMe()),
    machine: fleet.reach ? fleet.machine : undefined,
    reach: fleet.reach,
    viewer: await viewerOf(c.req.header('x-forwarded-for'), c.req.header('tailscale-user-login')),
    serving: { role: process.env.DECK_ROLE, version: process.env.DECK_VERSION, control: fleet.mayWrite() },
  }),
)
/** Who opens the page: no forwarded address is this machine itself (localhost); else the tailnet device that address is. */
async function viewerOf(fwd?: string, login?: string) {
  const ip = fwd?.split(',')[0]?.trim()
  if (!ip) return { here: true }
  const s = await tsStatus()
  const p = [s?.Self, ...Object.values(s?.Peer ?? {})].find((x) => x?.TailscaleIPs?.includes(ip))
  return { here: false, ip, device: p?.HostName, os: p?.OS, login: login?.trim() || undefined }
}
// updating a Docker install: the container can't rebuild itself, so the button leaves a note that bin/update
// (run every minute by cron on the host) picks up; its log and the commit it deployed come back the same way
// where it runs: this machine, the other one, their heartbeats and the sync between them (Settings → About)
app.get('/infra', async (c) => c.json(await infraView()))
// the machines routes: server/routes/machines.ts
machinesRoutes(app, { signinHere, forgetMachine: (...a: Parameters<typeof forgetMachine>) => forgetMachine(...a) })
// the keys every machine uses (sharedEnv.ts): whether each is set and since when, never the value
const KEY_LABEL: Record<SharedKey, string> = {
  GITHUB_TOKEN: 'GitHub token',
  LINEAR_API_KEY: 'Linear API key',
  CLAUDE_CODE_OAUTH_TOKEN: 'Claude token (claude setup-token)',
  LINEAR_APP_CLIENT_ID: 'Linear app: client id',
  LINEAR_APP_CLIENT_SECRET: 'Linear app: client secret',
  LINEAR_APP_WEBHOOK_SECRET: 'Linear app: webhook signing secret',
}
app.get('/shared-keys', (c) =>
  c.json(
    SHARED_KEYS.map((k) => ({
      name: k,
      label: KEY_LABEL[k],
      shared: sharedNow()[k]?.at,
      from: sharedNow()[k]?.from,
      here: !!localKeys[k],
    })),
  ),
)
/** Who a key belongs to, or why it isn't accepted: checked before it is kept, since a wrong key would stop every machine at once. */
async function whoseKey(k: SharedKey, v: string): Promise<{ who?: string; error?: string }> {
  if (k === 'GITHUB_TOKEN') {
    const r = await fetch('https://api.github.com/user', {
      headers: { authorization: `Bearer ${v}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined)
    if (!r?.ok) return { error: "GitHub didn't accept that token" }
    const u = (await r.json().catch(() => ({}))) as { login?: string }
    return { who: u.login }
  }
  if (k === 'LINEAR_API_KEY') {
    const r = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { authorization: v, 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ viewer { name } organization { name } }' }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined)
    if (!r?.ok) return { error: "Linear didn't accept that key" }
    const d = (
      (await r.json().catch(() => ({}))) as { data?: { viewer?: { name?: string }; organization?: { name?: string } } }
    ).data
    return { who: [d?.viewer?.name, d?.organization?.name].filter(Boolean).join(', ') || undefined }
  }
  if (k === 'CLAUDE_CODE_OAUTH_TOKEN' && !/^sk-ant-oat/.test(v))
    return { error: "That isn't a claude setup-token token (it starts with sk-ant-oat)" }
  return {}
}
/** Keep (or, with null, drop) a key every machine uses. */
function keepKey(k: SharedKey, v: string | null) {
  const shared = { ...sharedNow() }
  if (v) shared[k] = { value: v, at: new Date().toISOString(), from: 'you' }
  else delete shared[k]
  saveSecrets({ shared })
  sharedChanged(applyShared(true))
  if (k === 'CLAUDE_CODE_OAUTH_TOKEN') markLimited('claude', 0) // a limit the old token hit is its plan's, not this one's
  console.log(`shared keys: ${KEY_LABEL[k]} ${v ? 'set' : 'removed'}`)
}
app.post('/shared-keys', async (c) => {
  const { name, value } = (await c.req.json()) as { name?: string; value?: string | null }
  if (!SHARED_KEYS.includes(name as SharedKey)) return c.json({ error: 'Unknown key' }, 400)
  const k = name as SharedKey
  const v = typeof value === 'string' ? value.trim() : null
  if (v !== null && (v.length < 20 || v.length > 4000 || /\s/.test(v)))
    return c.json({ error: "That doesn't look like a key" }, 400)
  const w = v ? await whoseKey(k, v) : {}
  if (w.error) return c.json({ error: w.error }, 400)
  keepKey(k, v)
  return c.json({ ok: true, who: w.who })
})
// GitHub without a token to paste: the GitHub CLI's device sign-in (githubLogin.ts); the token it gets is kept as GITHUB_TOKEN
app.post('/github/login', async (c) => {
  try {
    return c.json(
      await startGithubLogin(async (token) => {
        const w = await whoseKey('GITHUB_TOKEN', token)
        if (w.error) throw new Error(w.error)
        keepKey('GITHUB_TOKEN', token)
        return w.who
      }),
    )
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/github/login', (c) => c.json(githubLoginState() ?? null))

// --- GitHub webhooks, set up from Settings → Machines (hooks.ts, hookSetup.ts) -----------------------------------------
// the hooks routes: server/routes/hooks.ts
hooksRoutes(app, { hookPort, hooked, keepKey, startHooks, whoseKey })
export type { HooksView } from './routes/hooks.ts'
/** Shared keys changed (here, or on another machine through the sync): the parts that keep their own copy pick them up. */
function sharedChanged(changed: SharedKey[]) {
  if (!changed.length) return
  rereadSecrets()
  if (changed.includes('GITHUB_TOKEN')) {
    tokenChanged()
    void checks(true)
    void gitIdentity()
  } // a new sign-in: the GitHub check reads it again
  if (changed.includes('LINEAR_API_KEY')) void pollTickets()
}
every('shared keys', () => sharedChanged(applyShared()), 30_000)
void writeGate()
  .then(() => linkStoreTypes([WORK_DIR, STATE_DIR, ...(CLONES ? [CLONES] : [])], Object.values(config.repos)))
  .catch((e) => console.warn('push gate:', (e as Error).message)) // every agent's push typechecks first (gate.ts)
every(
  'store types',
  () => linkStoreTypes([WORK_DIR, STATE_DIR, ...(CLONES ? [CLONES] : [])], Object.values(config.repos)),
  600_000,
) // the agents' own typechecks see the @types CI sees (gate.ts)
void gitIdentity() // a token from an earlier sign-in: commits carry its account from the start
void makeClones() // Concierge's own clones on the container's disk (DECK_CLONES): repos switch over as each is made
// the debug routes: server/routes/debug.ts
debugRoutes(app)
export const forgetMachine = async (name?: string) => {
  if (typeof name === 'string' && /^[\w.-]{1,64}$/.test(name) && name !== fleet.machine)
    await rm(join(STATE_DIR, 'hosts', `${name}.json`), { force: true })
  return true
}
// the machines out of step for 5 minutes (the one followed doesn't answer, or files can't come over): an alert that
// clears itself once they are back in step
let outOfStep: number | undefined
if (fleet.machine)
  every(
    'out of step',
    () => {
      const r = replicaStatus()
      const late = r.following && (r.stateError || !r.caughtUp)
      outOfStep = late ? (outOfStep ?? Date.now()) : undefined
      const mins = outOfStep ? Math.round((Date.now() - outOfStep) / 60_000) : 0
      condition(
        'replica',
        'Machines in step',
        mins >= 5
          ? `Not in step with ${r.following} for ${mins} minutes${r.stateError ? ` (${r.stateError})` : ''}: what happens there doesn't reach this machine`
          : undefined,
      )
    },
    60_000,
  )
// the lane of what you are typing, read by a small model when you pause (laneModel.ts): it confirms or corrects the
// rules the box applied at once
app.post('/lane', async (c) => {
  const b = await bodyOf(c, LaneBody)
  if (!b.ok) return b.res
  const { text, asked } = b.body
  if (!text?.trim() || text.length > 4000) return c.json({ error: 'nothing to read' }, 400)
  try {
    const r = await laneByModel(text, asked)
    if (r.costUsd) addSpend(r.costUsd)
    return c.json({ lane: r.lane, sure: r.sure })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502)
  }
})
// Tailscale says when the tailnet changes (pushed, not polled): the page's list of your other machines follows
watchTailnet((now, before) => {
  stale('/fleet/nearby')
  const came = now.filter((m) => m.online && !before.some((b) => b.name === m.name && b.online))
  if (came.length) console.log(`tailnet: ${came.map((m) => m.name).join(' and ')} came online`)
})
// the standby writing join.json: the page hears it then (a file event, not a timer)
try {
  fsWatch(STATE_DIR, (_e, f) => {
    if (f === 'join.json') stale('/fleet/nearby')
  }).unref()
} catch {
  /* no events here: it shows on the next tailnet change */
}
// the run history, from the event log: the latest runs (each as it ended) and per-day totals (Settings → Usage)
// the standup routes: server/routes/standup.ts
standupRoutes(app, { ticketViews })
// the Intent and Understanding discussions beside a PR or ticket (discussions.ts). target: "pr:<id>" or "ticket:<id>"
// what the Explain view shows of a PR, compact, for the Understanding discussion
async function explainedOf(id: string, max = 8000) {
  const res = await Promise.resolve(app.request(`/api/prs/${encodeURIComponent(id)}/explain`)).catch(() => undefined)
  const r = res?.ok
    ? ((await res.json().catch(() => undefined)) as { overlay?: unknown; stale?: boolean } | undefined)
    : undefined
  return r?.overlay
    ? `${r.stale ? '(for an older push) ' : ''}${JSON.stringify(r.overlay).slice(0, max)}`
    : '(not explained yet)'
}
// the discussions routes: server/routes/discussions.ts
// what gets used on a page (src/next/kit/usage.ts): appended to this machine's usage.jsonl, read by hand; it leaves nowhere
app.post('/usage', async (c) => {
  const b = await bodyOf(c, Usage)
  if (!b.ok) return b.res
  if (b.body.events.length)
    appendUsage(
      ownFile(join(STATE_DIR, 'usage.jsonl')),
      b.body.events.map((e) => JSON.stringify({ at: e.at, what: e.what, id: e.id, s: e.s })).join('\n') + '\n',
      () => {},
    )
  return c.json({ ok: true })
})
discussionsRoutes(app, {
  execBoard: {
    get tickets() {
      return execBoard.tickets
    },
  },
  explainedOf,
  ticketViews,
  ticketsOf,
  workEdges,
  workOfMember,
  findingsOf: async (p) => {
    const r = await ownReview(p)
    return r
      ? [...(r.json.review_comments ?? []), ...Object.values(r.json.files ?? {}).flatMap((f) => f.comments ?? [])]
          .filter((x) => !x.resolved && x.body)
          .map((x) => x.body!)
      : []
  },
})

// the skillsAdvice routes: server/routes/skillsAdvice.ts
skillsAdviceRoutes(app)
app.get('/runs', async (c) => {
  const days = Math.min(90, Number(c.req.query('days')) || 7)
  let list = await runs(days)
  if (scopeOf(c) === 'self') {
    // this machine's runs: where it ran (the run's state says), else its repository is here
    const away = awayHere()
    const where = (r: (typeof list)[number]): { machine?: string; repo?: string } =>
      r.entity === 'exec'
        ? { machine: state.execs[r.run]?.machine, repo: state.execs[r.run]?.repo }
        : r.entity === 'base'
          ? { repo: r.id }
          : { machine: state.prs[r.id]?.job?.machine, repo: repoOfPr(r.id) }
    list = list.filter((r) => {
      const w = where(r)
      return w.machine ? w.machine === fleet.machine : !w.repo || !away.has(w.repo)
    })
  }
  return c.json({ runs: list.slice(0, 200), totals: await totals(days) })
})
app.get('/update', async (c) => {
  // ?check: the status bar's Check for updates reads GitHub now instead of waiting up to 5 minutes for checkVersions
  // (any machine: a GET stays on the machine it asks)
  if (c.req.query('check') != null)
    await readLatest(10_000).catch((e) => console.warn('versions:', (e as Error).message))
  // asked and not yet handled by this machine (bin/update notes the ask each machine handled; the folder syncs)
  const read = (f: string) =>
    readFile(join(STATE_DIR, f), 'utf8').then(
      (t) => t.trim(),
      () => '',
    )
  const [asked, deployed, log] = await Promise.all([
    Promise.all([read('update-asked'), read(`update-handled${fleet.machine ? `.${fleet.machine}` : ''}`)]).then(
      ([a, h]) => !!a && a !== h,
    ),
    readFile(join(STATE_DIR, `deployed${fleet.machine ? `.${fleet.machine}` : ''}`), 'utf8').then(
      (t) => t.trim().slice(0, 7),
      () => undefined,
    ),
    readUpdateLog().then(
      (t) => t.trim().split('\n').slice(-3),
      () => [] as string[],
    ),
  ])
  // where the update stands now, from bin/update's own lines and files (updateStatus.ts)
  const me = fleet.machine ? `.${fleet.machine}` : ''
  const [ask, full, lock, drain] = await Promise.all([
    read('update-asked'),
    readUpdateLog().catch(() => ''),
    stat(join(STATE_DIR, 'update.lock.d')).catch(() => undefined),
    read(`draining${me}`),
  ])
  const askedAt = asked
    ? (/^now (\d+)/.exec(ask)
        ? Number(/^now (\d+)/.exec(ask)![1]) * 1000
        : Date.parse(ask.replace(/^upstream /, ''))) || Date.now()
    : undefined
  const status = updateStatus(full.split('\n').slice(-60), {
    askedAt,
    locked: !!lock && Date.now() - lock.mtimeMs < 3 * 3600_000,
    lockedAt: lock?.mtimeMs,
    drainingSince: Number(drain) * 1000 || undefined,
    running: process.env.DECK_VERSION,
    agents: children.size,
  })
  const latest = latestHeads().app
  // a fork: what the original repo has that it lacks, and bin/update's last word on merging it
  const up = await readUpstream()
  const note =
    up &&
    full
      .split('\n')
      .reverse()
      .find((l) => /upstream/.test(l))
  // standby: the fleet's standby does the update on this machine (it may run Docker; the app, which runs agents, may not).
  // Without one, you run bin/update yourself (or a cron line of yours does)
  return c.json({
    asked,
    deployed,
    log,
    version: process.env.DECK_VERSION,
    status,
    standby: !!process.env.DECK_ROLE,
    latest: latest && { sha: latest.sha.slice(0, 7), at: latest.at, n: latest.n },
    upstream: up && { ...up, note: note?.replace(/^.*?\d{4}: /, '') },
  }) // the build this server runs (bin/update)
})
/** A fork's distance from the original repo, as bin/update last fetched it ("<count> <at> <url>", then "<sha> <subject>" lines). */
async function readUpstream() {
  const t = await readFile(join(STATE_DIR, `upstream${fleet.machine ? `.${fleet.machine}` : ''}`), 'utf8').catch(
    () => '',
  )
  const [head, ...lines] = t.trim().split('\n')
  const [n, at, url] = (head ?? '').split(' ')
  if (!url) return undefined
  return {
    behind: Number(n) || 0,
    at,
    url: url.replace(/\.git$/, ''),
    commits: lines
      .filter(Boolean)
      .map((l) => ({ sha: l.slice(0, l.indexOf(' ')), subject: l.slice(l.indexOf(' ') + 1) })),
  }
}
// a fork behind the original repo: said now and then (every 3 days at most, or sooner once it is 10 commits further)
async function remindUpstream() {
  const up = await readUpstream()
  if (!up?.behind) return
  const last = state.upstreamTold
  if (last && Date.now() - Date.parse(last.at) < 3 * 86400_000 && up.behind < last.behind + 10) return
  state.upstreamTold = { at: new Date().toISOString(), behind: up.behind }
  alertAs(
    { kind: 'system', id: 'upstream', label: 'Concierge updates', title: 'Concierge updates' },
    {
      action: 'update-available',
      tone: 'info',
      source: { kind: 'concierge' },
      detail: `${up.behind} new commit${up.behind === 1 ? '' : 's'}`,
      text: `The original Concierge has ${up.behind} new commit${up.behind === 1 ? '' : 's'} your fork lacks: Settings → Machines → Updates merges them`,
    },
  )
}
setTimeout(() => void remindUpstream(), 60_000).unref()
every('upstream reminder', () => remindUpstream(), 3600_000)
// "now": restart even with agents working (they continue after, losing what ran in their background)
// this machine's update log (bin/update writes update.<machine>.log), else the shared one of an older install
const readUpdateLog = () =>
  readFile(join(STATE_DIR, `update${fleet.machine ? `.${fleet.machine}` : ''}.log`), 'utf8').catch(() =>
    readFile(join(STATE_DIR, 'update.log'), 'utf8'),
  )
app.post('/update', async (c) => {
  const { now, upstream } = await c.req
    .json<{ now?: boolean; upstream?: boolean }>()
    .catch(() => ({ now: false, upstream: false }))
  // one at a time: while one is under way a second ask only restarts it, so it is refused, except "now" (it's a skip)
  const lock = await stat(join(STATE_DIR, 'update.lock.d')).catch(() => undefined)
  if (!now && lock && Date.now() - lock.mtimeMs < 3 * 3600_000)
    return c.json(
      { error: 'An update is already under way: Settings → Machines shows where it stands', code: 'busy' },
      409,
    )
  const text = now
    ? `now ${Math.floor(Date.now() / 1000)}`
    : `${upstream ? 'upstream ' : ''}${new Date().toISOString()}`
  await writeFile(join(STATE_DIR, 'update-asked'), text)
  // the other machines too: each reads its own update-asked (it never travels), so the button reached only the
  // machine it was pressed on. A machine on an older version doesn't know the call and updates on its own schedule
  if (!upstream && machines.size) void ask('updateAsked', { text }).catch(() => {})
  return c.json({ ok: true })
})

// --- exec mode: your Linear tickets, shipped by the configured exec command ---------------------
type PrHealth = Awaited<ReturnType<typeof prHealth>>
let issuesAt = 0 // when your GitHub issues were last searched (the ticket sync)
const execBoard: {
  tickets: Ticket[]
  health: Record<string, PrHealth>
  at?: string
  error?: string
  polling: boolean
} = { tickets: [], health: {}, polling: false }

type TicketPr = Ticket['prs'][number] & Partial<PrHealth>
export type TicketView = Omit<Ticket, 'prs'> & {
  replanning?: string
  cut?: true
  aside?: boolean
  queued?: Queued
  waitsOn?: string
  background: number
  prs: TicketPr[]
  closedPrs: TicketPr[]
  bucket: Bucket
  repo?: string
  pr?: TicketPr
  run?: ExecRun
  busy: boolean
  env: Env & { asking?: boolean }
  linked: Linked[]
  stack?: TicketStack
  pinned?: boolean
  dimmed?: boolean
  handed?: HandedView
}
/** A ticket handed over to its PRs, as the page shows it: which ones (their state), the one new words go to, what went along. */
export type HandedView = Omit<TicketHandover, 'to'> & {
  to: (TicketPr & { prState: 'open' | 'merged' | 'closed'; tracked: boolean })[]
  main: number
  mainId: string
  mainState: 'open' | 'merged' | 'closed'
}
// which environment a ticket is about: cached from Sentry, else plain words in the ticket, else unknown
const envAsked = new Set<string>()
function envOf(t: Ticket): Env & { asking?: boolean } {
  if (state.envs[t.id]) return state.envs[t.id]
  const text = `${t.title}\n${t.description}`
  // a Sentry link is read when the ticket is opened; until then the ticket's own words are the guess
  const guess = textEnv(text)
  if (sentryRef(text))
    return {
      ...(guess ?? {
        env: 'unknown',
        source: 'none',
        detail: envAsked.has(t.id) ? 'asking Sentry…' : 'Sentry not read yet',
      }),
      asking: envAsked.has(t.id),
    }
  return guess ?? { env: 'unknown', source: 'none', detail: 'no Sentry link, and the ticket does not say' }
}
/** Read the ticket's environment from Sentry once (about a cent); later calls use the cache. */
function askEnv(t: Ticket) {
  const ref = sentryRef(`${t.title}\n${t.description}`)
  if (!ref || state.envs[t.id] || envAsked.has(t.id)) return
  envAsked.add(t.id)
  bus.emit('exec')
  sentryEnv(ref.org, ref.issue).then(
    ({ env, costUsd }) => {
      addSpend(costUsd)
      if (env.env !== 'unknown') state.envs[t.id] = { ...env, at: new Date().toISOString() }
      else envAsked.delete(t.id)
      save()
      bus.emit('exec')
      bus.emit('health')
    },
    (e: Error) => {
      console.error(`sentry env for ${t.id}:`, e.message)
      envAsked.delete(t.id)
      bus.emit('exec')
    },
  )
}

// the PRs linked on Linear plus the ones its latest run opened, in repos you track (a run's text can name example URLs)
// each ticket's latest run, from one pass over the runs, kept until one changes state (prsOf asked a pass per ticket)
let latestRuns: { epoch: number; at: number; by: Map<string, ExecRun> } | undefined
function latestRun(id: string) {
  if (!latestRuns || latestRuns.epoch !== stateEpoch || Date.now() - latestRuns.at > 2000) {
    const by = new Map<string, ExecRun>()
    for (const r of Object.values(state.execs))
      for (const t of r.ids) if (!by.has(t) || r.queuedAt > by.get(t)!.queuedAt) by.set(t, r)
    latestRuns = { epoch: stateEpoch, at: Date.now(), by }
  }
  return latestRuns.by.get(id)
}
const prsOf = (t: Ticket, run = latestRun(t.id)) =>
  (
    [...t.prs, ...(run?.prs ?? []).filter((p) => p.repo in config.repos)].filter(
      (p, i, a) => a.findIndex((q) => q.url === p.url) === i,
    ) as Ticket['prs']
  ).map((p) => ({ ...p, title: p.title ?? t.prs.find((q) => q.url === p.url)?.title }))
// built once for the PR list and the board together (both read it on every change), kept half a second
let ticketCache: { at: number; v: TicketView[] } | undefined
function ticketViews(): TicketView[] {
  if (ticketCache && Date.now() - ticketCache.at < 500) return ticketCache.v
  ticketCache = { at: Date.now(), v: buildTicketViews() }
  return ticketCache.v
}
function buildTicketViews(): TicketView[] {
  const runs = Object.values(state.execs).sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))
  const views: TicketView[] = execBoard.tickets.map((t) => {
    const latest = latestRun(t.id) // the index, not a search of every run per ticket (profiled)
    // handed over to its PRs: the run's own next steps are stale, so the view has none (the list, the bucket and the
    // linked cards stop saying it asks you); the PR's agent's are the ones the page shows
    const h = activeHandover(state.handed?.[t.id], latest)
    // every PR the ticket has, bottom of the stack first, each with its own CI and threads
    const all = stackOrder(prsOf(t, latest).map((p) => ({ ...p, ...execBoard.health[`${p.repo}#${p.number}`] })))
    const prs = all.filter((p) => !p.merged && p.state !== 'CLOSED')
    // status follows the Work (work.ts shippedByMerge): every PR of it merged, so it shipped, whatever its run still
    // listed as next before the merge (it sat under Needs you with steps for a PR that was already in). A question
    // waiting on Linear is still a question. Read from the facts, and only when none of its PRs is open (the board asks
    // on every rebuild). Local only: nothing is told to Linear here
    const fs =
      all.length && !prs.length && !t.agentWaiting
        ? factsFor(all.map((p) => `pr:${p.repo}#${p.number}`)).prs
        : undefined
    const merged =
      !!fs &&
      shippedByMerge(
        all.map((p) => ({
          state: fs.find((f) => f.repo === p.repo && f.number === p.number)?.state ?? prStateOf(p),
          at: state.prs[`${p.repo}#${p.number}`]?.closedAt,
        })),
        latest,
      )
    const run = (h || merged) && latest?.next ? { ...latest, next: undefined } : latest
    const pr = prs.find((p) => p.actionable) ?? prs.at(-1) ?? all.at(-1)
    // out of a run that still works on the others: its outcome is in, so it is yours (parked) or shipped, not "running"
    // ready in a stack that isn't submitted yet: the tickets it waits on (the stack submits once they're ready too)
    const b = run?.batch && !run.role ? state.batches[run.batch] : undefined,
      inStack = b?.stacks.find((s) => s.includes(t.id))
    const g = b && inStack && inStack.length > 1 && !b.submitted[inStack[0]] ? gate(inStack, runs, b.id) : undefined
    const waitsOn = g && 'waiting' in g && g.ready.includes(t.id) ? g.waiting.join(', ') : undefined
    const settled = settledIn(run, t.id),
      bucket0 = handedBack(
        ticketBusy(t.id) ? undefined : run,
        bucketOf(t, pr && { actionable: prs.some((p) => p.actionable) }),
      )
    const bucket = merged && bucket0 !== 'closed' && bucket0 !== 'handed' ? ('shipped' as const) : bucket0
    return {
      // the open ones (all of them when none is open); closed and merged ones apart, so they show but don't count
      ...t,
      ...(run && replanningWhy({ run }) && { replanning: replanningWhy({ run }) }),
      ...(waitsOn && !ticketBusy(t.id) && { waitsOn }),
      ...(run?.state === 'queued' && { queued: queuedWhy(run, 'exec', undefined, run.repo) }),
      background: run ? openTasks(`exec:${run.id}`) : 0,
      prs: prs.length ? prs : all,
      closedPrs: prs.length ? all.filter((p) => !prs.includes(p)) : [],
      env: envOf(t),
      repo: repoFor(t.id, config.exec.repoByPrefix),
      run,
      busy: ticketBusy(t.id) && !settled,
      bucket: settled === 'parked' && bucket !== 'closed' && bucket !== 'handed' ? ('needs-you' as const) : bucket,
      pr,
      linked: linksOfTicket(t, `${run?.summary ?? ''}\n${t.lastComment?.body ?? ''}`),
      ...(h && { handed: handedView(h, all) }),
    }
  })
  // the tickets that ship together (their PRs stacked on GitHub, or one run's), for the list to keep as one
  const stacks = ticketStacks(views, (k) => state.prs[k]?.stack)
  // dimmed for now: until its state moves on (another bucket), then it's back to normal by itself
  return views.map((v) => ({
    ...v,
    stack: stacks.get(v.id),
    aside: !!state.aside?.some(
      (k) => k === `ticket:${v.id}` || (!!stacks.get(v.id) && k === `stack:ticket:${stacks.get(v.id)!.key}`),
    ),
    pinned: `ticket:${v.id}` in pins(),
    dimmed: state.dimmed?.[v.id] === v.bucket,
  }))
}
const handedView = (h: TicketHandover, all: TicketPr[]): HandedView => {
  const main = mainOf(h, isOpen)!
  return {
    ...h,
    main: main.number,
    mainId: prKey(main),
    mainState: prStateOf(main),
    to: h.to.map((p) => ({
      ...(all.find((q) => q.repo === p.repo && q.number === p.number) ?? {
        ...p,
        url: state.prs[prKey(p)]?.url ?? '',
        title: state.prs[prKey(p)]?.title,
      }),
      prState: prStateOf(p),
      tracked: !!state.prs[prKey(p)],
    })),
  }
}
const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t)
/**
 * A ticket as the board sends it: the run without what only the server reads (its prompt, plan, brief, handovers), and
 * a done one without its long text. Measured: 2 MB a send before, most of it closed tickets' descriptions and runs'
 * prompts, sent again on every change.
 */
function slimTicket(t: TicketView): TicketView & { cut?: true } {
  const r =
    t.run &&
    (({ prompt: _p, plan: _l, brief: _b, handovers: _h, ...x }) => ({
      ...x,
      ...(x.summary && { summary: cap(x.summary, 1500) }),
    }))(t.run as typeof t.run & { plan?: unknown; brief?: unknown; handovers?: unknown })
  // the board went whole to every page as it connected (1.5 MB for 370 tickets), most of it text only an opened ticket
  // shows: its description, the last comment, the run's last words. The list carries their start (what a row and a
  // preview show), and says so (cut); the ticket's page reads the rest when it opens (GET /exec/tickets/:id/text)
  const done = t.bucket === 'closed',
    d = done ? 400 : 1200,
    c = done ? 300 : 800
  const cut = t.description.length > d || (t.lastComment?.body.length ?? 0) > c || (r?.summary?.length ?? 0) > 600
  if (done) {
    // a closed ticket (300 of 375, 1 MB of the 1.4): kept so the standup and the stacks can name it, so it goes lean.
    // Its run without its last words (read with the text when the ticket opens) or its bookkeeping, its hand-over
    // without the steps it carried and with its PRs as references, its own text gone (cut: read when it opens)
    const {
      summary: _s,
      resume: _rs,
      replyTo: _rt,
      tokens: _t,
      denials: _d,
      refused: _rf,
      ...run
    } = (r ?? {}) as Record<string, unknown>
    const h = t.handed && {
      ...t.handed,
      carry: undefined,
      to: t.handed.to.map((p) => ({
        repo: p.repo,
        number: p.number,
        url: p.url,
        title: p.title,
        prState: p.prState,
        tracked: p.tracked,
      })),
    }
    return {
      ...t,
      ...(r && { run: run as typeof t.run }),
      ...(h && { handed: h as typeof t.handed }),
      description: '',
      lastComment: undefined,
      cut: true as const,
    }
  }
  return {
    ...t,
    ...(r && { run: { ...r, ...(r.summary && { summary: cap(r.summary, 600) }) } as typeof t.run }),
    description: cap(t.description, d),
    ...(t.lastComment && { lastComment: { ...t.lastComment, body: cap(t.lastComment.body, c) } }),
    ...(cut && { cut: true as const }),
  }
}
// The board, like the PR list (prsHub): worked out once for every open page, which gets the whole board when it
// connects and then only the tickets that changed, the ones that went, the order, and the rest when it changed.
// A burst of changes (each line of a run says 'exec') is one rebuild, at most one a second.
const execHub = (() => {
  let byId = new Map<string, string>(),
    order = '',
    meta = '',
    full: ExecView | undefined
  const pages = new Set<(data: string, id: string) => void>()
  let soon: ReturnType<typeof setTimeout> | undefined
  const refresh = () => {
    soon = undefined
    const t = performance.now()
    const v = execView(),
      { tickets, ...rest } = v
    const next = new Map(tickets.map((x) => [x.id, JSON.stringify(x)]))
    const set = tickets.filter((x) => byId.get(x.id) !== next.get(x.id))
    const del = [...byId.keys()].filter((id) => !next.has(id))
    const nextOrder = tickets.map((x) => x.id).join('\n'),
      nextMeta = JSON.stringify(rest)
    slow('execView (live update)', t)
    full = v
    if (!set.length && !del.length && nextOrder === order && nextMeta === meta) return
    const patch = JSON.stringify({
      set,
      del,
      order: tickets.map((x) => x.id),
      ...(nextMeta !== meta && { meta: rest }),
    })
    byId = next
    order = nextOrder
    meta = nextMeta
    const id = recordPatch('exec-patch', patch)
    for (const send of pages) send(patch, id)
  }
  bus.on('exec', () => {
    soon ??= setTimeout(refresh, 1000)
  })
  // what changes says so ('exec', above): this only catches what changed without saying (a time passing, a change
  // made somewhere that doesn't emit). It rebuilt the whole board every 5s whether or not anything changed
  every(
    'ticket views',
    () => {
      if (pages.size) refresh()
    },
    30_000,
  )
  return {
    join(send: (data: string, id: string) => void) {
      if (!pages.size || !full) refresh()
      pages.add(send)
      return full!
    },
    leave(send: (data: string, id: string) => void) {
      pages.delete(send)
    },
  }
})()
const execView = () => ({
  actions: config.exec.actions.map(({ id, label, hint, icon, confirm, env, prompt }) => ({
    id,
    label,
    hint,
    icon,
    confirm,
    env,
    missing: missingFor(prompt),
  })),
  missing: missingFor(slot('exec')), // skills the exec command needs that this machine lacks
  tickets: ticketViews().map(slimTicket),
  at: execBoard.at,
  error: execBoard.error,
  polling: execBoard.polling,
  configured:
    (!!config.exec.command && Object.keys(config.exec.repoByPrefix).length > 0) ||
    execBoard.tickets.some((t) => t.source === 'github'),
  hasKey: hasKey(),
})
export type ExecView = ReturnType<typeof execView>

const TICKET_ID = /\b[A-Z]{2,5}-\d+\b/g
const REREAD = 10 * 60_000
const notFound = new Set<string>() // ids Linear doesn't have: not asked again until a restart
// when each was last read, in memory: stamped on the stored ticket it made every re-read a change to save and to send
// to the other machines, though nothing in the ticket had changed (nine tenths of the change log were these)
const refReadAt = new Map<string, number>()
/**
 * The tickets named here that aren't on your Linear list any more: one you handed over (still yours to drive, never
 * picked) or one closed (only its name and page, for the standup and the runs that name it). Named by a run, a written
 * standup or one of your PRs' titles; once nothing names one, it is dropped. Each re-read at most every 10 minutes.
 */
async function offList(mine: Ticket[]): Promise<Ticket[]> {
  const on = new Set(mine.map((t) => t.id))
  const named = new Set(
    [
      ...Object.values(state.execs).flatMap((r) => r.ids),
      ...Object.values(state.standups ?? {}).flatMap((w) => w.text.match(TICKET_ID) ?? []),
      ...Object.values(state.prs)
        .filter((p) => p.mine)
        .flatMap((p) => p.title.match(TICKET_ID) ?? []),
    ].filter((id) => !on.has(id) && !issueOf(id) && repoFor(id, config.exec.repoByPrefix)),
  )
  const refs = (state.ticketRefs ??= {})
  for (const id of Object.keys(refs)) if (!named.has(id)) delete refs[id]
  // ponytail: 50 a poll keeps one query small; a backlog of more fills in over a few polls
  const due = [...named]
    .filter((id) => !notFound.has(id) && (!refs[id] || Date.now() - (refReadAt.get(id) ?? 0) > REREAD))
    .slice(0, 50)
  if (due.length) {
    // one id Linear doesn't have (deleted, another workspace's) fails the whole query: then one at a time, and that one is skipped
    const got = await ticketsById(due).catch(async () =>
      (
        await Promise.all(
          due.map((id) =>
            ticketsById([id]).catch((e) => {
              if (/not found/i.test((e as Error).message)) notFound.add(id)
              else console.error('tickets by id:', (e as Error).message)
              return []
            }),
          ),
        )
      ).flat(),
    )
    for (const id of due) refReadAt.set(id, Date.now())
    for (const t of got) if (!on.has(t.id) && !t.gone) refs[t.id] = t
    // deleted in Linear (in its bin, or gone for good): off the list, whatever run still names it
    const there = new Set(got.filter((t) => !t.gone).map((t) => t.id))
    for (const id of due)
      if (!there.has(id) && (got.some((t) => t.id === id) || notFound.has(id))) {
        delete refs[id]
        notFound.add(id)
      }
  }
  // a run that stopped (cancelled, failed, interrupted) on tickets that are all over since (deleted, cancelled, done)
  // has nothing to run again: it is cleared, so "Stopped · Run again" never offers work on a ticket that isn't there
  const overNow = (id: string) => notFound.has(id) || !!(refs[id] ?? mine.find((t) => t.id === id))?.closed
  let cleared = 0
  for (const r of Object.values(state.execs))
    if (
      ['cancelled', 'failed', 'interrupted'].includes(r.state) &&
      r.ids.length &&
      r.ids.every((id) => !issueOf(id) && overNow(id))
    ) {
      delete state.execs[r.id]
      cleared++
    }
  if (cleared) {
    save()
    bus.emit('exec')
  }
  for (const id of refReadAt.keys()) if (!named.has(id)) refReadAt.delete(id)
  return Object.values(refs)
    .filter((t) => !on.has(t.id))
    .map(({ readAt: _, ...t }) => t)
}

const healthAt = new Map<string, number>()
export async function pollTickets() {
  if (fleet.elsewhere()) return // a worker: the control plane polls
  if (execBoard.polling) return
  execBoard.polling = true
  bus.emit('exec')
  try {
    const linear = hasKey() && config.exec.command ? await myTickets() : []
    // and your GitHub issues in the repos you watch: for work not tracked in Linear
    const taken = new Set([...Object.keys(config.exec.repoByPrefix), ...linear.map((t) => t.id.split('-')[0])])
    const prs = Object.values(state.prs).map((p) => ({
      repo: p.repo,
      number: p.number,
      url: p.url,
      title: p.title,
      body: p.body,
      head: p.head,
    }))
    const login = (await getMe().catch(() => undefined))?.login?.toLowerCase()
    const own = Object.keys(config.repos).filter((r) => !!login && r.split('/')[0].toLowerCase() === login) // your own repositories: their unassigned issues are yours
    // two searches each time, and GitHub's search allowance is small (shared with your agents' gh): every 5 minutes
    const fresh = Date.now() - issuesAt > 5 * 60_000
    const issues = !fresh
      ? execBoard.tickets.filter((t) => t.source === 'github')
      : await myIssues(
          Object.keys(config.repos),
          (k) => taken.has(k),
          prs,
          (q) => gh(`/search/issues?q=${encodeURIComponent(q)}&per_page=100`),
          own,
        )
          .then((x) => {
            issuesAt = Date.now()
            return x
          })
          .catch((e: Error) => {
            console.error('github issues:', e.message)
            return execBoard.tickets.filter((t) => t.source === 'github')
          })
    const tickets = [...linear, ...issues]
    // PR health for tickets in review: red CI or open threads mean "tend"
    // every linked PR (a ticket can ship as a stack, up to 12) whose CI and threads weren't read for 5 minutes (they move
    // slowly, and GitHub's budget is shared with your gh): the 60 read longest ago, 20 a query, never all at once. A PR
    // tried and not answered waits its 5 minutes too: retrying them all every minute was the burst that kept GitHub
    // asking Concierge to slow down
    const due = [
      ...new Map(
        tickets
          .filter((t) => t.state.toLowerCase().includes('review'))
          .flatMap((t) => prsOf(t).slice(-12))
          .map((pr) => [`${pr.repo}#${pr.number}`, { repo: pr.repo, number: pr.number }] as const),
      ).entries(),
    ]
      .filter(([key]) => Date.now() - (healthAt.get(key) ?? 0) >= 5 * 60_000)
      .sort(([a], [b]) => (healthAt.get(a) ?? 0) - (healthAt.get(b) ?? 0))
      .slice(0, 60)
    for (const [key] of due) healthAt.set(key, Date.now())
    const read = await prHealthMany(due.map(([, p]) => p)).catch((e: Error) => {
      console.error('PR health:', e.message)
      return new Map<string, PrHealth>()
    })
    for (const [key, h] of read) execBoard.health[key] = h
    execBoard.tickets = [...tickets, ...(hasKey() ? await offList(linear) : [])]
    // their Linear status follows the work done here (linearSync.ts); what it moved is read again right away
    void syncStatuses(linear)
      .then((moved) => {
        if (moved.length) {
          forgetTickets()
          setTimeout(() => void pollTickets(), 1500)
        }
      })
      .catch((e: Error) => console.warn('linear sync:', e.message))
    execBoard.error = undefined
    settleHandovers() // a PR newly linked on Linear, or merged since
    save()
  } catch (e) {
    execBoard.error = (e as Error).message
  }
  execBoard.at = new Date().toISOString()
  execBoard.polling = false
  bus.emit('exec')
}

// what the board leaves out of a ticket (slimTicket): its whole description, last comment and run's last words
app.get('/exec/tickets/:id/text', (c) => {
  const t = ticketViews().find((x) => x.id === c.req.param('id'))
  if (!t) return c.json({ error: 'No such ticket' }, 404)
  return c.json({ description: t.description, lastComment: t.lastComment?.body, summary: t.run?.summary })
})
app.get('/exec', (c) => {
  const v = execView(),
    away = scopeOf(c) === 'self' ? awayHere() : undefined
  return c.json(away ? { ...v, tickets: v.tickets.filter((t) => !t.repo || !away.has(t.repo)) } : v)
})
// steer a running exec run without stopping it: it reads your words between steps, or right after it ends
app.post('/exec/:run/steer', async (c) => {
  const b = await bodyOf(c, Words)
  if (!b.ok) return b.res
  const { text } = b.body
  const words = typeof text === 'string' ? text.trim().slice(0, 4000) : ''
  if (!words) return c.json({ error: 'Write what it should do first' }, 400)
  const run = state.execs[c.req.param('run')]
  const sent = run ? tell(`exec:${run.id}`, words, continueExec(run)) : 'idle'
  return sent === 'idle' ? c.json({ error: 'That run is not running', code: 'busy' }, 409) : c.json({ ok: true, sent })
})
// ?tail=n: the newest part only (runner.ts tailOf)
app.get('/exec/:run/activity', async (c) => {
  watchFeed(c)
  return c.json(tailOf(await loadActivity(`exec:${c.req.param('run')}`), Number(c.req.query('tail'))))
})
app.get('/exec/tickets/:id/activity', async (c) => {
  watchFeed(c)
  return c.json(tailOf(await ticketActivity(c.req.param('id')), Number(c.req.query('tail'))))
})
// you asked for it now: the whole list, not only what Linear says changed
app.post('/exec/poll', async (c) => {
  forgetTickets()
  await pollTickets()
  return c.json(execView())
})
// picked tickets, checked: every id well-formed, mapped to a repo with a checkout, none already running
function pickedTickets(
  ids: unknown,
): { error: string; code: 400 | 409 } | { id: string; title: string; description: string; repo: string }[] {
  if (!Array.isArray(ids) || !ids.length || ids.some((i) => typeof i !== 'string' || !/^[A-Z][A-Z0-9]*-\d+$/.test(i)))
    return { error: 'Pick one or more tickets', code: 400 }
  if (!config.exec.command && !(ids as string[]).every((i) => issueOf(i)))
    return { error: 'Set the command that ships tickets in Settings → Ship', code: 400 }
  const unmapped = (ids as string[]).filter((i) => !repoFor(i, config.exec.repoByPrefix))
  if (unmapped.length) return { error: `No repository mapped for ${unmapped.join(', ')}`, code: 400 }
  const noCheckout = (ids as string[]).map((i) => repoFor(i, config.exec.repoByPrefix)!).filter((r) => !config.repos[r])
  if (noCheckout.length) return { error: `${noCheckout[0]} has no local checkout`, code: 400 }
  if (ids.some(ticketBusy)) return { error: 'A picked ticket is already running', code: 409 }
  const held = (ids as string[]).find((i) => liveFor(`ticket:${i}`))
  if (held)
    return {
      error: `${held}'s pull request has an agent at work: one agent per piece of work, so it starts once that one ends (or tell it there)`,
      code: 409,
    }
  const lacks = missingFor(slot('exec'))
  if (lacks.length) return { error: missingError(lacks), code: 400 }
  return (ids as string[]).map((id) => {
    const t = execBoard.tickets.find((x) => x.id === id)
    return {
      id,
      title: t?.title ?? '',
      description: t?.description ?? '',
      repo: repoFor(id, config.exec.repoByPrefix)!,
    }
  })
}
// which tickets build on which: dependent ones become one stack, independent ones run side by side. Shown before it runs.
/** Your direction for picked tickets: plain text, bounded. */
const noteOf = (n: unknown) => (typeof n === 'string' ? n.trim().slice(0, 2000) : '')
app.post('/exec/plan', async (c) => {
  const body = (await c.req.json()) as { ids?: unknown; note?: unknown }
  const picked = pickedTickets(body.ids)
  if ('error' in picked) return c.json({ error: picked.error }, picked.code)
  const plan = await planStacks(picked, noteOf(body.note))
  if (plan.costUsd || plan.tokens) {
    addSpend(plan.costUsd, plan.provider, plan.tokens)
    save()
    bus.emit('health')
  }
  return c.json({ stacks: plan.stacks, why: plan.why, prep: plan.prep })
})
// run the picked tickets: as the plan you confirmed (`stacks`), or planned now
app.post('/exec', async (c) => {
  const b = await bodyOf(c, StartRun)
  if (!b.ok) return b.res
  const { ids, stacks, note: given, mode } = b.body,
    prep = b.body.prep as Prep | undefined
  const picked = pickedTickets(ids),
    note = noteOf(given)
  if ('error' in picked) return c.json({ error: picked.error }, picked.code)
  // Ship as one PR: no plan to make; one agent works them together into one PR
  if (mode === 'one-pr') {
    if (new Set(picked.map((t) => t.repo)).size > 1)
      return c.json({ error: 'One PR is one repository: pick tickets of one repository' }, 400)
    const ids1 = picked.map((t) => t.id),
      { run, merge } = shipTogether(ids1, note)
    if (!run) return c.json({ error: "It couldn't start: one of them is busy", code: 'busy' }, 409)
    return c.json({ stacks: [ids1], why: '', runs: [run], merge })
  }
  let plan: { stacks: string[][]; why: string; prep?: Prep }
  if (stacks !== undefined) {
    if (
      !Array.isArray(stacks) ||
      !stacks.every((s) => Array.isArray(s) && s.every((x) => typeof x === 'string')) ||
      !valid(stacks as string[][], picked)
    )
      return c.json({ error: 'That plan does not cover each picked ticket once, one repo per stack' }, 400)
    // the prep you saw in the plan, checked again (it comes from the page)
    plan = {
      stacks: stacks as string[][],
      why: '',
      prep: prep && Array.isArray(prep.ids) && typeof prep.task === 'string' ? validPrep(prep, picked) : undefined,
    }
  } else {
    const p = await planStacks(picked, note)
    if (p.costUsd || p.tokens) {
      addSpend(p.costUsd, p.provider, p.tokens)
      save()
      bus.emit('health')
    }
    plan = p
  }
  // every ticket at once (after the prep, when there is one); each stack submits once all of it is ready
  const runs = startBatch(plan.stacks, note, plan.prep)
  return c.json({ stacks: plan.stacks, why: plan.why, prep: plan.prep, runs })
})
// A way past a ticket that waits on you: reply on Linear and re-run, or a configured action (proceed, write the ADR…).
app.post('/exec/action', async (c) => {
  const b = await bodyOf(c, TicketAction)
  if (!b.ok) return b.res
  const { id, action, note } = b.body
  const t = execBoard.tickets.find((x) => x.id === id)
  if (!t) return c.json({ error: 'Unknown ticket' }, 404)
  const repo = repoFor(t.id, config.exec.repoByPrefix)
  if (!repo) return c.json({ error: `No repository mapped for ${t.team}` }, 400)
  if (ticketBusy(t.id))
    return c.json({ error: `${t.id} is running; its session is in use until the run ends`, code: 'busy' }, 409)
  if (liveFor(`ticket:${t.id}`))
    return c.json(
      {
        error: `${t.id}'s pull request has an agent at work: one agent per piece of work, so say it there or wait until it ends`,
        code: 'busy',
      },
      409,
    )
  const text = typeof note === 'string' ? note.trim().slice(0, 4000) : ''
  // refuse before anything is posted when the run would need a skill this machine lacks
  const lacks = missingFor(action === 'reply' ? slot('exec') : config.exec.actions.find((x) => x.id === action)?.prompt)
  if (lacks.length) return c.json({ error: missingError(lacks) }, 400)
  if (action === 'reply') {
    if (!text) return c.json({ error: 'Write your answer first' }, 400)
    // your words, posted as you: no AI marker. The exec command reads a newer human reply as the go-ahead.
    let url: string
    // answer where the agent asked: in the thread of its latest comment
    try {
      url = issueOf(t.id)
        ? await commentOnIssue(t.id, text)
        : await postComment(t.id, text, t.agentWaiting ? t.lastComment?.threadId : undefined)
    } catch (e) {
      console.error(`reply on ${t.id} failed:`, (e as Error).message)
      return c.json({ error: `${issueOf(t.id) ? 'GitHub' : 'Linear'}: ${(e as Error).message}` }, 502)
    }
    console.log(`replied on ${t.id}: ${url}`)
    const run = enqueueExec([t.id], repo)
    return c.json({ commentUrl: url, run })
  }
  const run = await execAction(t, action ?? '', text)
  return run ? c.json({ run }) : c.json({ error: 'Could not start the run' }, 400)
})
async function execAction(t: Ticket, action: string, note = '') {
  const a = config.exec.actions.find((x) => x.id === action)
  const repo = repoFor(t.id, config.exec.repoByPrefix)
  if (!a || !repo) return undefined
  // {skill:name} → that skill's file, so a session that can't load it by name (synced skills) can still follow it
  const files = new Map(
    await Promise.all(
      [...a.prompt.matchAll(/\{skill:([\w-]+)\}/g)].map(async ([, n]) => [n, await skillFile(n)] as const),
    ),
  )

  const withSkills = a.prompt.replace(/\{skill:([\w-]+)\}/g, (_, n: string) => files.get(n) ?? `the ${n} skill`)
  const prompt =
    fill(withSkills, {
      command: execCommand(slot('exec'), [t.id]),
      id: t.id,
      title: t.title,
      url: t.url,
      slug: t.branch || t.id.toLowerCase(),
      note: note ? `\n\nGuidance from the ticket owner: ${note}` : '',
    }) + (a.env ? azureNote() : '')
  // an investigation reads the database: right after a restart its connectors take a minute; it waits in the queue
  // (its activity says so) and starts once they are there
  return enqueueExec([t.id], repo, false, {
    label: a.label,
    prompt,
    allowedTools: a.allowedTools,
    said: note ? `${a.label}: ${note}` : a.label,
    byYou: true,
  })
}

// the tools menu on a ticket: run it (alone, with its stack, or every ticket in its column), the configured
// ways past a waiting ticket, and the linked PR's own tools
type TicketScope = 'this' | 'stack' | 'all'
function ticketTools(id: string) {
  const views = ticketViews()
  const t = views.find((x) => x.id === id)
  if (!t) return undefined
  const free = (x: typeof t) => !x.busy && !!x.repo
  const lastRun = t.run && t.run.ids.length > 1 ? t.run.ids : undefined
  const column = views.filter((x) => x.bucket === t.bucket && free(x))
  const defs: {
    id: string
    group: string
    label: string
    hint: string
    confirm?: string
    missing?: string[]
    targets: Partial<Record<TicketScope, string[]>>
    go: (ids: string[], scope: TicketScope, note: string) => unknown
  }[] = [
    {
      id: 'run',
      group: 'Ticket',
      label: t.run ? 'Run again' : 'Run',
      missing: missingFor(slot('exec')),
      hint: 'Start the exec command on it. Stack re-runs the tickets of its last run together, in order; All starts one run per ticket in this column.',
      confirm: 'Start exec on {n}?',
      targets: {
        this: free(t) ? [t.id] : [],
        stack: lastRun && lastRun.every((i) => !ticketBusy(i)) ? lastRun : [],
        all: column.map((x) => x.id),
      },
      // with a note: the command, then your words, so the run starts the way you want it to
      go: (ids, scope, note) => {
        // a stack: built side by side, submitted together once all of it is ready
        return scope === 'stack'
          ? startBatch([ids], note)
          : ids.forEach((i) =>
              enqueueExec([i], repoFor(i, config.exec.repoByPrefix)!, false, note ? { said: note } : undefined),
            )
      },
    },
    {
      id: 'one-pr',
      group: 'Ticket',
      label: 'Ship as one PR',
      missing: missingFor(slot('exec')),
      hint: `One agent works them together, with one shared memory, deciding on its own (no questions), into one pull request${(config.mergeOnGreen ?? []).includes(t.repo ?? '') ? ', merged once its checks pass' : ''}. All takes every ticket of this repository in this column.`,
      confirm: 'Ship {n} as one PR?',
      targets: {
        this: free(t) ? [t.id] : [],
        stack: lastRun && lastRun.every((i) => !ticketBusy(i)) ? lastRun : [],
        all: column.filter((x) => x.repo === t.repo).map((x) => x.id),
      },
      go: (ids, _scope, note) => shipTogether(ids, note),
    },
    ...config.exec.actions
      .filter((a) => !a.env || t.env.env === 'unknown' || a.env === t.env.env)
      .map((a) => ({
        id: `action:${a.id}`,
        group: a.env ? 'Investigate' : 'Ticket',
        label: a.label,
        missing: missingFor(a.prompt),
        hint:
          a.env && t.env.env !== 'unknown'
            ? `${t.env.detail}. ${a.hint}`
            : a.env
              ? `Environment not known yet (${t.env.detail}). ${a.hint}`
              : a.hint,
        confirm: a.env ? a.confirm : (a.confirm ?? `${a.label}: start on {n}?`),
        targets: a.env
          ? { this: free(t) ? [t.id] : [] }
          : { this: free(t) ? [t.id] : [], all: column.map((x) => x.id) },
        go: (ids: string[], _: TicketScope, note: string) =>
          Promise.all(
            ids.map((i) =>
              execAction(
                execBoard.tickets.find((x) => x.id === i)!,
                a.id,
                note,
              ),
            ),
          ),
      })),
    {
      id: 'cancel',
      group: 'Ticket',
      label: 'Cancel run',
      hint: 'Stop the run working on it.',
      targets: { this: t.busy && t.run ? [t.id] : [], all: views.filter((x) => x.busy && x.run).map((x) => x.id) },
      go: (ids) =>
        new Set(ids.map((i) => views.find((x) => x.id === i)?.run?.id)).forEach((r) => {
          if (r) {
            cancelExec(r)
            logged(`exec:${r}`, 'You cancelled the run')
          }
        }),
    },
  ]
  const linked = t.pr && state.prs[`${t.pr.repo}#${t.pr.number}`]
  return { t, defs, linked }
}
// a ticket's environment: what is known (a read), and looking it up in Sentry (a paid agent call: asked for, never a read's doing)
app.get('/exec/tickets/:id/env', (c) => {
  const t = execBoard.tickets.find((x) => x.id === c.req.param('id'))
  return t ? c.json(envOf(t)) : c.json({ error: 'Unknown ticket' }, 404)
})
app.post('/exec/tickets/:id/env', (c) => {
  const t = execBoard.tickets.find((x) => x.id === c.req.param('id'))
  if (!t) return c.json({ error: 'Unknown ticket' }, 404)
  askEnv(t)
  return c.json(envOf(t))
})
app.get('/exec/tickets/:id/actions', (c) => {
  const x = ticketTools(c.req.param('id'))
  if (!x) return c.json({ error: 'Unknown ticket' }, 404)
  const own = x.defs.map(({ id, group, label, hint, confirm, targets, missing }) => ({
    id,
    group,
    label,
    hint,
    confirm,
    missing,
    counts: Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, v!.length])),
  }))
  // the PR's tools, minus the ones about reviewing it
  const pr = x.linked
    ? actionsFor(x.linked)
        .filter((a) => a.group !== 'Agent')
        .map((a) => ({
          ...a,
          id: `pr:${a.id}`,
          group: a.group === 'Pull request' ? `PR #${x.linked!.number}` : a.group,
        }))
    : []
  return c.json([...own, ...pr])
})
app.post('/exec/tickets/:id/actions', async (c) => {
  const { action, scope, note } = await c.req.json<{ action: string; scope: TicketScope; note?: string }>()
  const x = ticketTools(c.req.param('id'))
  if (!x) return c.json({ error: 'Unknown ticket' }, 404)
  if (action.startsWith('pr:')) {
    if (!x.linked) return c.json({ error: 'No tracked PR on this ticket' }, 400)
    return runAction(x.linked, action.slice(3), scope, x.t.run ? [`exec:${x.t.run.id}`] : []).then(
      (r) => c.json(r),
      (e: Error) => c.json({ error: e.message }, 400),
    )
  }
  const d = x.defs.find((y) => y.id === action)
  const ids = d?.targets[scope] ?? []
  if (!d || !ids.length) return c.json({ error: 'Nothing to do here' }, 400)
  if (d.missing?.length) return c.json({ error: missingError(d.missing) }, 400)
  if (!config.exec.command) return c.json({ error: 'Set the command that ships tickets in Settings → Ship' }, 400)
  d.go(ids, scope, typeof note === 'string' ? note.trim().slice(0, 4000) : '')
  bus.emit('exec')
  return c.json({ label: d.label, count: ids.length })
})
// what is running (agents, crit servers) and what it costs; and one call to stop a kind of it, or all
app.get('/load', async (c) => c.json(await load()))
// worktrees: what each is and whether it can go; one call removes those that can (never with uncommitted or unpushed work)
// the agents' Claude Code: your claude.ai login (its connectors come along) or the model-only token
app.get('/claude-auth', async (c) =>
  c.json({ ...(await claudeAuth()), lapsed: state.claudeLoginLapsed, login: claudeLoginState() }),
)
app.post('/claude-auth/login', async (c) => {
  try {
    return c.json({ url: await startClaudeLogin() })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/claude-auth/finish', async (c) => {
  const { input } = await c.req.json<{ input?: string }>()
  try {
    finishClaudeLogin(String(input ?? ''))
    return c.json({ ok: true })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/claude-auth/token', (c) => {
  stopUsingLogin()
  return c.json({ ok: true })
})
keepClaudeAuth()
// the accounts you added: their login on this machine, checked every 2 minutes (keepAccountLogins, beside readCan);
// lapsed, their runs go on their fallback token, and this machine says which (its status) so the control plane shows it
/**
 * One notice for every machine where an added Claude account's login stopped working: raised the moment a machine says
 * so, with where to sign it in again (the ticket that waits on it has the button too). Gone once each is signed in.
 */
export async function loginNotice() {
  if (fleet.elsewhere()) return
  const where = new Map<string, string[]>() // account → machines
  const add = (m: string, ids: string[] = []) => {
    for (const id of ids) where.set(id, [...(where.get(id) ?? []), m])
  }
  add(fleet.machine ?? 'this machine', lapsedLogins())
  for (const m of machines.values()) add(m.name, m.status?.lapsed)
  // only the accounts that have work (picked for some, in the order, or a repository's): an idle one is no news
  const used = new Set(
    [
      ...Object.values(config.providers?.use ?? {}),
      ...(config.providers?.fallback ?? []),
      ...Object.values(config.repoAccounts ?? {}),
    ].filter(Boolean) as string[],
  )
  const lines = [...where]
    .filter(([id]) => used.has(id))
    .map(
      ([id, ms]) =>
        `${accountOf(id).label} isn't signed in on ${ms.join(' and ')}: ${accountToken(id) ? 'its runs there use its fallback token, without its claude.ai connectors' : 'that machine takes none of its work (add a fallback token so it never stops)'}`,
    )
  condition(
    'login-lapsed',
    'Claude accounts',
    lines.length
      ? `${lines.join('; ')}. Sign in again: Settings → Accounts → the account → Sign in on the machine.`
      : undefined,
  )
}
every('login notice', () => loginNotice(), 60_000)
// every account's folder has its links on this machine too (they are made where the account was added, and don't travel)
for (const a of accounts())
  if (a.home && (a.kind === 'claude' || a.kind === 'openai'))
    void prepareHome(a.home, a.kind).catch((e) => console.warn(`accounts: ${a.label}: ${(e as Error).message}`))
// the organization's skills: mirrored for every machine, offered to every run (orgSkills.ts)
const syncSkills = () =>
  fleet.elsewhere()
    ? Promise.resolve()
    : syncOrgSkills().catch((e) => console.warn('org skills:', (e as Error).message))
void syncSkills()
every('org skills', () => syncSkills(), 10 * 60_000)
// what a skill says, for the feed's preview: the company's (mirrored) first, then your own skills and commands
// every skill and command here, each with the command it would run as for a workflow (?work=review|revise|stack|exec)
app.get('/skills', async (c) => {
  const work = c.req.query('work') ?? 'review'
  return c.json((await scanSkills()).map((x) => ({ ...x, ...commandFor(x.invoke, x.argumentHint, work) })))
})
app.get('/skills/:name', async (c) => {
  const name = c.req.param('name').split(':').pop() ?? ''
  if (!/^[\w.-]{1,100}$/.test(name) || name.startsWith('.')) return c.json({ error: 'not a skill name' }, 400)
  const home = join(homedir(), '.claude')
  const files = [
    orgSkills().find((s) => s.name === name)?.file,
    join(home, 'skills', name, 'SKILL.md'),
    join(home, 'commands', `${name}.md`),
  ].filter(Boolean) as string[]
  for (const f of files) {
    const text = await readFile(f, 'utf8').catch(() => undefined)
    if (text === undefined) continue
    const fm = text.match(/^---\n([\s\S]*?)\n---\n?/)
    const description = fm?.[1].match(/^description:\s*["']?([\s\S]*?)["']?\s*$/m)?.[1]
    return c.json({
      name,
      description,
      body: (fm ? text.slice(fm[0].length) : text).slice(0, 40_000),
      company: files[0] === f && !!orgSkills().find((s) => s.name === name)?.company,
    })
  }
  return c.json({ name, missing: true })
})
app.get('/org-skills', async (c) => {
  if (c.req.query('fresh') === '1') await syncSkills()
  return c.json(orgSkills())
})
app.post('/org-skills/:name/mode', async (c) => {
  const { mode } = await c.req.json<{ mode?: string }>()
  if (mode !== 'auto' && mode !== 'always' && mode !== 'off') return c.json({ error: 'auto, always or off' }, 400)
  if (!orgSkills().some((s) => s.name === c.req.param('name'))) return c.json({ error: 'No such org skill' }, 404)
  setMode(c.req.param('name'), mode)
  return c.json({ ok: true })
})
// the connections routes: server/routes/connections.ts
connectionsRoutes(app, { execBoard, pushConnectors: () => pushConnectors() }) // (defined further down: called through, not passed before it exists)
// the agents' worktree pool on every machine (pool.ts): the Circuit shows which one each PR is worked in
app.get('/pool', async (c) => c.json(await poolAll()))
// The Running view: every agent at work or queued, any run something it started still runs for (or ended unread), and
// the worktrees they hold (pool.ts). Each background list itself is read from the run's own /background.
// what kind of work a PR's run is at, in the words the Agents view shows under its row
const JOB_DOING: Record<string, string> = {
  review: 'Reviewing',
  revise: 'Revising',
  post: 'Posting the review',
  approve: 'Approving',
  publish: 'Publishing',
  reply: 'Replying',
}
app.get('/running', async (c) => {
  // ponytail: a day is the horizon: a task nobody looked at since (its machine never asked again) counts as gone
  const recent = (t: BgTask) =>
    !t.stoppedAt && Date.now() - Date.parse(t.endedAt ?? t.at) < 86400_000 && (!t.endedAt || !t.checkedAt)
  const live = (k: string) => (state.background?.[k] ?? []).filter((t) => !t.parent && recent(t))
  // kids: the same list with what helpers started themselves (parent: the helper's `task`), so the Agents graph can nest them
  const kidsOf = (k: string) =>
    (state.background?.[k] ?? [])
      .filter(recent)
      .slice(-40)
      .map((t) => ({
        id: t.id,
        kind: t.kind,
        cmd: t.cmd.slice(0, 300),
        at: t.at,
        ...(t.endedAt && { endedAt: t.endedAt }),
        ...(t.parent && { parent: t.parent }),
        ...(t.task && { task: t.task }),
      }))
  const watchesOf = (k: string) =>
    Object.entries(state.watches ?? {})
      .filter(([, w]) => w.key === k)
      .map(([id, w]) => ({
        id,
        check: w.check,
        then: w.then,
        until: w.until,
        at: w.at,
        ...(w.job && {
          run: w.job.cmd,
          ...(w.job.log && { log: w.job.log }),
          ...(w.on && { on: w.on }),
          ...(w.job.error && { error: w.job.error }),
        }),
      }))
  const runs: {
    key: string
    kind: 'pr' | 'exec'
    id: string
    label: string
    state: string
    since?: string
    machine?: string
    tasks: number
    ended: number
    watches: ReturnType<typeof watchesOf>
    parent?: string
    role?: string
    helpers?: number
    doing?: string
    costUsd?: number
    kids: ReturnType<typeof kidsOf>
    session?: string
  }[] = []
  // parent: whom a side quest works for (it is drawn under it); helpers: the agents it fanned out, still at work
  const add = (
    key: string,
    kind: 'pr' | 'exec',
    id: string,
    label: string,
    st: string,
    since?: string,
    machine?: string,
    parent?: string,
    role?: string,
    doing?: string,
    costUsd?: number,
    session?: string,
  ) => {
    const l = live(key),
      helpers = l.filter((t) => t.kind === 'agent' && !t.endedAt).length
    runs.push({
      key,
      kind,
      id,
      label,
      state: st,
      since,
      machine,
      ...(parent && { parent }),
      ...(role && { role }),
      ...(helpers && { helpers }),
      ...(doing && { doing }),
      ...(costUsd && { costUsd: Math.round(costUsd * 100) / 100 }),
      tasks: l.filter((t) => !t.endedAt && !t.stoppedAt).length,
      ended: l.filter((t) => t.endedAt).length,
      watches: watchesOf(key),
      kids: kidsOf(key),
      ...(session && { session }),
    })
  }
  for (const p of Object.values(state.prs)) {
    const j = p.job,
      on = j && (j.state === 'running' || j.state === 'queued')
    if (on || live(p.id).length || watchesOf(p.id).length)
      add(
        p.id,
        'pr',
        p.id,
        `#${p.number} ${p.title}`,
        on ? j!.state : 'done',
        on ? (j!.startedAt ?? j!.queuedAt) : j?.endedAt,
        j?.machine,
        undefined,
        undefined,
        on ? JOB_DOING[j!.kind] : undefined,
        j?.sessionCostUsd,
        j?.sessionId,
      )
  }
  for (const r of Object.values(state.execs)) {
    const on = r.state === 'running' || r.state === 'queued',
      k = `exec:${r.id}`
    if (on || live(k).length || watchesOf(k).length)
      add(
        k,
        'exec',
        r.ids[0] ?? r.id,
        `${r.role === 'stack' ? 'Stack pass' : r.ids.join(', ')}${r.said ? `: ${r.said}` : ''}`,
        on ? r.state : 'done',
        r.startedAt,
        r.machine,
        r.parent,
        r.role,
        on && r.state === 'running' && r.phase ? phaseDoing(r.phase) : undefined,
        r.costUsd,
        r.sessionId,
      )
  }
  // each worktree with the PR it is held for (by branch), when one is known
  const open = Object.values(state.prs).filter((p) => !p.closed)
  // and by who holds it: a run's lease names it (gate.ts runTag), a job's is side-<watch>; that wins over the branch
  const byTag = new Map(runs.map((r) => [runTag(r.key), r.key]))
  const holder = (who?: string) =>
    !who
      ? undefined
      : who.startsWith('side-')
        ? state.watches?.[who.slice(5)]?.key
        : byTag.get(who.replace(/\.[^.]*$/, ''))
  const slots = (await poolAll()).map((x) => {
    const run = holder(x.who)
    if (run)
      return {
        ...x,
        run,
        ...(state.prs[run] && { pr: run, label: `#${state.prs[run].number} ${state.prs[run].title}` }),
      }
    const p = open.find(
      (q) =>
        q.repo === x.repo &&
        (x.for?.includes(q.head) ||
          x.ref === `origin/${q.head}` ||
          x.ref === q.head ||
          (!!x.sha && x.sha === q.headSha)),
    )
    return { ...x, ...(p && { pr: p.id, label: `#${p.number} ${p.title}` }) }
  })
  // where jobs run (the machine on your VPN): every machine to pick from, and which answers now
  const hosts = [
    { name: fleet.machine ?? 'this machine', up: true, here: true },
    ...[...machines.values()].map((m) => ({ name: m.name, up: !!m.status, here: false })),
  ]
  return c.json({
    runs: runs.sort(
      (a, b) => Number(b.state !== 'done') - Number(a.state !== 'done') || (b.since ?? '').localeCompare(a.since ?? ''),
    ),
    slots,
    jobs: { on: state.settings.jobMachine ?? fleet.machine ?? 'this machine', hosts },
  })
})
// a side mission ended: a run that finished while a command it left running (nohup, setsid, &) still ran was waiting
// for its results, so it is told once the command ends, to read them and carry on: a PR's run, a ticket's or a stack's.
// And one that has printed nothing for a while is said on its run's feed, once, so a hung one is seen. ponytail: this
// machine's runs, read once a minute
const QUIET_MIN = 20
every(
  'side missions',
  async () => {
    if (fleet.elsewhere()) return
    for (const [key, list] of Object.entries(state.background ?? {})) {
      const p = state.prs[key],
        r = key.startsWith('exec:') ? state.execs[key.slice(5)] : undefined
      const ended = p
        ? !p.closed && p.job?.state === 'done'
          ? p.job.endedAt
          : undefined
        : r?.state === 'done'
          ? r.endedAt
          : undefined
      const open = (t: BgTask) => t.kind === 'detached' && !t.endedAt && !t.stoppedAt
      if (!list.some(open) && !list.some((t) => t.kind === 'detached' && !t.told && !t.checkedAt && !t.stoppedAt))
        continue
      // its processes are on the machine it ran on: read here only when that's this one (a job of ours always is)
      const on = p ? p.job?.machine : r?.machine,
        here = !on || on === fleet.machine
      if (here && list.some(open)) await bgView(key).catch(() => undefined) // notes the ones gone
      for (const t of list.filter((x) => open(x) && x.output && !x.quietAt && (here || x.id.startsWith('side-')))) {
        const m = await stat(t.output!).then(
          (x) => x.mtimeMs,
          () => 0,
        )
        if (m && Date.now() - m > QUIET_MIN * 60_000) {
          t.quietAt = new Date().toISOString()
          note(p ? `pr:${key}` : key, {
            at: t.quietAt,
            kind: 'event',
            text: `Running in the background but quiet: nothing printed for ${QUIET_MIN} minutes (${t.cmd.slice(0, 160)}). Stop it from the background list if it hung.`,
          })
          save()
        }
      }
      if (!ended || !here) continue
      const done = list.filter(
        (t) => t.kind === 'detached' && t.endedAt && !t.told && !t.checkedAt && t.endedAt > ended,
      )
      if (!done.length || list.some((t) => open(t) && !t.told)) continue // all of them first: one wake
      for (const t of done) t.told = new Date().toISOString()
      save()
      wakeKey(
        key,
        `What you left running in the background ended:\n${done.map((t) => `- ${t.cmd.slice(0, 200)}${t.output ? ` (output: ${t.output})` : ''}`).join('\n')}\nRead its results and carry on with what you were waiting for.`,
      )
    }
  },
  60_000,
)
app.get('/worktrees', async (c) => c.json(await worktrees(c.req.query('fresh') === '1')))
app.post('/worktrees/clean', async (c) => {
  const { force } = await c.req.json<{ force?: boolean }>().catch(() => ({ force: false }))
  // by force, the pool too: its free worktrees past the 5 it keeps go now, not after their idle minutes
  if (force) await shrinkPool(Object.values(config.repos), 0)
  return c.json(await cleanWorktrees(undefined, !!force))
})
app.post('/worktrees/auto', async (c) => {
  const { on } = await c.req.json<{ on?: boolean }>()
  state.autoClean = !!on
  save()
  return c.json({ on: state.autoClean, last: state.lastClean })
})
app.get('/worktrees/auto', (c) => c.json({ on: state.autoClean, last: state.lastClean }))
/** The automatic cleanup: after a PR closes (only its worktrees), and every hour on each machine (everything the rules allow). */
async function autoClean(why: string, only?: Parameters<typeof cleanWorktrees>[0]) {
  const r = await cleanWorktrees(only).catch((e: Error) => {
    console.error('auto clean:', e.message)
    return undefined
  })
  if (!r || !r.removed) return
  state.lastClean = { at: new Date().toISOString(), removed: r.removed, mb: r.mb, why }
  console.log(`auto clean (${why}): removed ${r.removed} worktree(s), ${r.mb} MB`)
  save()
}
// the hourly sweep, on every machine (each runs its own): checked at boot and every 10 minutes, due an hour after the last
const sweep = () => {
  // a worker sweeps only while it runs nothing for the control plane: it can't tell which worktrees those runs use
  // (and the sweep never takes one with uncommitted or unpushed work either way)
  if (
    (fleet.elsewhere() && hosted().size) ||
    !state.autoClean ||
    Date.now() - Date.parse(state.lastSweepAt ?? '0') < 3600_000
  )
    return
  state.lastSweepAt = new Date().toISOString()
  save() // claimed first: a slow sweep is not started twice
  void autoClean('hourly sweep')
}
setTimeout(sweep, 2 * 60_000) // after boot, once restarted work has settled
every('worktree sweep', sweep, 10 * 60_000)
// the agents' worktree pool shrinks back to its warm few (gate.ts shrinkPool); leased ones are never touched
every('worktree pool', () => void shrinkPool(Object.values(config.repos)), 5 * 60_000)
setTimeout(() => void worktrees().catch(() => {}), 30_000) // size them in the background before anyone opens the list
// stopped runs go again: one (its key), or every one in the list
app.post('/load/again', async (c) => {
  const { key } = (await c.req.json()) as { key?: unknown }
  const keys = typeof key === 'string' ? [key] : stoppedRuns().map((r) => r.key)
  const failed = keys.map((k) => runAgain(k)).filter(Boolean) as string[]
  if (failed.length === keys.length && keys.length) return c.json({ error: failed[0] }, 409)
  return c.json({ started: keys.length - failed.length, failed })
})
app.post('/load/stop', async (c) => {
  const { what } = await c.req.json<{ what: 'crit' | 'runs' | 'all' }>()
  if (!['crit', 'runs', 'all'].includes(what)) return c.json({ error: 'what: crit | runs | all' }, 400)
  return c.json({ stopped: await stop(what) })
})
app.post('/exec/:run/cancel', (c) => {
  cancelExec(c.req.param('run'))
  void dropLeases(`exec:${c.req.param('run')}`)
  logged(`exec:${c.req.param('run')}`, 'You cancelled the run')
  return c.json({ ok: true })
})
app.post('/exec/:run/resume-terminal', (c) => {
  const run = state.execs[c.req.param('run')]
  const path = run && config.repos[run.repo]
  if (!run || !path) return c.json({ error: 'no session to resume' }, 400)
  const out = resume(c, `cd ${shq(path)} && claude --resume ${shq(run.sessionId)}`)
  if (out.opened)
    logged(`exec:${run.id}`, `Session opened in your terminal (claude --resume ${run.sessionId.slice(0, 8)}…)`)
  return c.json(out)
})

// the codebase routes: server/routes/codebase.ts
codebaseRoutes(app)
// --- onboarding and settings: everything the app needs, saved to ~/.config/concierge/config.json ---
// The slow part of the setup view (reading every skill's source, following links, asking CLIs their versions): about
// twelve seconds on a machine with many skills, and Settings waited for it each time it opened. Kept, and given at
// once; read again in the background when it is over a minute old (the page is told when it changed), and at once
// after a change to the configuration
type SlowSetup = {
  checks: Awaited<ReturnType<typeof checks>>
  skills: Awaited<ReturnType<typeof sourceSkills>>
  brokenLinks: Awaited<ReturnType<typeof brokenSkillLinks>>
  needed: Awaited<ReturnType<typeof skillsNeeded>>
  commands: { review: boolean; revise: boolean; stack: boolean }
}
let slowSetup: { at: number; v: SlowSetup; said: string } | undefined, slowReading: Promise<SlowSetup> | undefined
const readSlowSetup = (): Promise<SlowSetup> =>
  (slowReading ??= (async () => {
    const [c, skills, brokenLinks, needed, review, revise, stack] = await Promise.all([
      checks(),
      sourceSkills().catch(() => []),
      brokenSkillLinks(),
      skillsNeeded([
        config.agent.review.command,
        config.agent.revise.command,
        config.agent.stack ?? '',
        config.exec.command,
        ...config.exec.actions.map((x) => x.prompt),
      ]),
      skillExists(config.agent.review.command),
      skillExists(config.agent.revise.command),
      config.agent.stack ? skillExists(config.agent.stack) : Promise.resolve(false),
    ])
    const v: SlowSetup = {
      checks: c,
      skills,
      brokenLinks,
      needed,
      commands: { review, revise, stack: !!config.agent.stack && stack },
    }
    const said = JSON.stringify(v),
      changed = !!slowSetup && slowSetup.said !== said
    slowSetup = { at: Date.now(), v, said }
    if (changed) stale('/setup')
    return v
  })().finally(() => {
    slowReading = undefined
  }))
// the commands the settings run, as they are now: a kept answer about other ones is read again before it is given
const setupKey = () =>
  JSON.stringify([
    config.agent.review.command,
    config.agent.revise.command,
    config.agent.stack,
    config.exec.command,
    config.exec.actions.map((x) => x.prompt),
    config.skillsRepo,
  ])
let slowKey = ''
async function slowSetupNow(fresh = false): Promise<SlowSetup> {
  if (fresh || !slowSetup || slowKey !== setupKey()) {
    slowKey = setupKey()
    return slowReading && !fresh ? slowReading : ((slowSetup = undefined), readSlowSetup())
  }
  if (Date.now() - slowSetup.at > 60_000) void readSlowSetup().catch(() => {})
  return slowSetup.v
}
setTimeout(() => void readSlowSetup().catch(() => {}), 20_000).unref() // ready before Settings is first opened
// light: what the app needs to start, never waiting on the slow part (what is kept of it, if anything). fresh: after
// something that changes it (a skill installed), read again before answering
export const setupView = async (light = false, fresh = false) => {
  const slow = light ? slowSetup?.v : await slowSetupNow(fresh)
  return {
    configured: configured(),
    configFile: CONFIG_FILE,
    checks: slow?.checks,
    skills: slow?.skills ?? [],
    // your skills that are links this machine can't follow (Docker: the folder they point into isn't mounted; bin/up mounts it)
    brokenLinks: slow?.brokenLinks ?? [],
    skillSources: skillSources(),
    reviewIn: reviewIn(),
    critInstalled: critInstalled(),
    workDir: WORK_DIR,
    clones: cloneState(),
    away: Object.keys(config.repos).filter(notHere),
    machine: fleet.machine,
    machines: fleetMachines(),
    machineNames: config.machineNames ?? {},
    cloneOn: config.cloneOn ?? {},
    removeFrom: config.removeFrom ?? {},
    // where each repository is checked out now: this machine's, and each worker's as it reports (machines.ts)
    checkedOut: {
      ...(fleet.machine && { [fleet.machine]: Object.keys(config.repos).filter((r) => !(r in cloneState())) }),
      ...Object.fromEntries(
        [...machines.values()].filter((m) => m.status?.repos).map((m) => [m.name, m.status!.repos!]),
      ),
    } as Record<string, string[]>,
    config: {
      repos: config.repos,
      connections: {
        scope: config.connections?.scope ?? {},
        talk: config.connections?.talk ?? [],
        use: config.connections?.use ?? {},
      },
      repoAccounts: config.repoAccounts ?? {},
      mergeOnGreen: config.mergeOnGreen ?? [],
      startIn: config.startIn ?? {},
      visuals: config.visuals ?? {},
      review: config.agent.review.command,
      revise: config.agent.revise.command,
      stack: config.agent.stack ?? '',
      workspaces: workspaces(),
      linearDesktop: !!config.linearDesktop,
      terminal: config.terminal,
      compliance: config.compliance ?? {},
      orgs: config.orgs ?? {},
      explainBudgetUsd: config.explainBudgetUsd,
      exec: config.exec,
    },
    linearKey: hasKey(), // whether it is set; the key itself never leaves the server
    // the fleet extension is loaded (fleet/compose.fleet.yml sets it): onboarding then signs Tailscale in after GitHub
    fleet: !!process.env.CONCIERGE_FLEET,
    codeDirSet: CODE_DIR_SET, // CODE_DIR unset: clones go to Concierge's own folder (workDir), and setup says so
    placement: fleet.machine ? matrix() : [], // where each repository's work runs (machines.ts route)
    onboardingStep: state.onboardingStep,
    publish: publishOn(), // the publishing switch (publish.ts), as /health says it too
    // every skill the settings run (and the ones they name), found or missing here: a new machine shows what to sync
    needed:
      slow?.needed ??
      (await skillsNeeded([
        config.agent.review.command,
        config.agent.revise.command,
        config.agent.stack ?? '',
        config.exec.command,
        ...config.exec.actions.map((x) => x.prompt),
      ])),
    commands: slow?.commands ?? {
      review: await skillExists(config.agent.review.command),
      revise: await skillExists(config.agent.revise.command),
      stack: !!config.agent.stack && (await skillExists(config.agent.stack)),
    },
  }
}
export type SetupView = Awaited<ReturnType<typeof setupView>>
// light: what the app needs to start (no CLI checks, no skill source): it shows its boot screen until this answers
app.get('/setup', async (c) => c.json(await setupView(c.req.query('light') === '1', c.req.query('fresh') === '1')))
app.get('/setup/repos', async (c) => c.json(await suggestions()))
// the onboarding's repository search: every repository you reach, by name or description, or one pasted as a link
app.get('/setup/repos/search', async (c) => {
  try {
    return c.json(await findRepos((c.req.query('q') ?? '').slice(0, 200)))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502)
  }
})
// where onboarding was left: the step's id, kept so it opens there again
app.post('/setup/step', async (c) => {
  const { step } = await c.req.json<{ step?: unknown }>().catch(() => ({ step: undefined }))
  if (typeof step !== 'string' || !/^[a-z]{1,20}$/.test(step)) return c.json({ error: 'Not a step' }, 400)
  if (state.onboardingStep !== step) {
    state.onboardingStep = step
    save()
  }
  return c.json({ ok: true })
})
/** Which machines may clone a repository (several machines: a company may keep one off some). Allowing it here clones it. */
app.post('/repos/clone-on', async (c) => {
  const { repo, machine, on } = (await c.req.json()) as { repo?: string; machine?: string; on?: boolean }
  // a repository, or a whole organization ("owner/*": its repositories now and later)
  const org = repo?.endsWith('/*') ? repo.slice(0, -2) : undefined
  if (!repo || !(org ? Object.keys(config.repos).some((r) => r.startsWith(`${org}/`)) : repo in config.repos))
    return c.json({ error: 'Not a watched repository or organization' }, 400)
  if (!machine || !fleetMachines().includes(machine)) return c.json({ error: 'No such machine' }, 400)
  allowClone(repo, machine, !!on)
  void ensureClones()
  alignLater(machine) // that machine clones it (or takes it off) now, if it is online
  return c.json(await setupView())
})
// unticking also takes the checkout off that machine (when nothing would be lost: setup.ts takeOff); ticking again undoes it
export const allowClone = (repo: string, machine: string, on: boolean) => {
  const now = new Set(config.cloneOn?.[repo] ?? []),
    off = new Set(config.removeFrom?.[repo] ?? [])
  if (on) {
    now.add(machine)
    off.delete(machine)
  } else {
    now.delete(machine)
    if (!repo.endsWith('/*')) off.add(machine)
  }
  const removeFrom = { ...config.removeFrom, [repo]: [...off] }
  // a whole organization ticked on a machine: the newest choice wins over an older untick of one of its repositories
  // there (that untick kept the repository off the machine while the main server counted it allowed, and its work
  // waited on a clone that never came: "still being cloned")
  if (on && repo.endsWith('/*'))
    for (const r of Object.keys(removeFrom))
      if (r.startsWith(repo.slice(0, -1))) removeFrom[r] = removeFrom[r].filter((m) => m !== machine)
  saveConfig({ cloneOn: { ...config.cloneOn, [repo]: [...now] }, removeFrom })
}
app.post('/setup/clone', async (c) => {
  const { repo } = (await c.req.json()) as { repo: string }
  // cloning it here by hand allows it here
  if (fleet.machine && repo in config.repos) allowClone(String(repo), fleet.machine, true)
  try {
    return c.json(await cloneRepo(String(repo)))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/setup/validate', async (c) => {
  const { repo, path } = (await c.req.json()) as { repo: string; path: string }
  return c.json(await validate(String(repo), String(path)))
})
app.post('/setup/skills', async (c) => c.json(await installSourceSkills()))
// Settings → Skills: which skill each feature uses (method.ts), its default, and whether it is installed here
app.get('/method', async (c) =>
  c.json({
    source: skillSources().join(', '),
    features: await Promise.all(
      (Object.keys(FEATURES) as (keyof typeof FEATURES)[]).map(async (k) => ({
        key: k,
        label: FEATURES[k].label,
        hint: FEATURES[k].hint,
        default: FEATURES[k].skill,
        skill: skillFor(k),
        found: !!(await skillPath(skillFor(k))),
      })),
    ),
  }),
)
// the profile once had the company's name: it isn't kept
// the settings routes: server/routes/settings.ts
settingsRoutes(app, {
  doPoll,
  pollTickets,
  allowClone: (...a: Parameters<typeof allowClone>) => allowClone(...a),
  alignLater: (...a: Parameters<typeof alignLater>) => alignLater(...a),
  setupView: (...a: Parameters<typeof setupView>) => setupView(...a),
  healthView: (...a: Parameters<typeof healthView>) => healthView(...a),
})
app.get('/compliance/suggest', async (c) => c.json(await suggestCompliance(c.req.query('fresh') === '1')))
// who may open it through the tailnet link: the list, and changes to it (never empty while someone is on it: the last
// one can't be removed from a request through the link, so the owner can't lock themselves out)
// nobody allowed through the link yet, and the tailnet is one person's (every untagged device signed in as one login):
// that person, without waiting for them to open it first. Checked every minute on the main server
const ownerIn = () => {
  if (fleet.elsewhere() || allowedLogins().length) return
  void tailnetOwner().then(
    (who) => {
      if (!who || allowedLogins().length) return
      saveConfig({ access: { logins: [who] } })
      console.log(`access: ${who} may open it through the link (every person's device on the tailnet is theirs)`)
    },
    () => {},
  )
}
setTimeout(ownerIn, 10_000).unref()
every('owner', ownerIn, 60_000)
// who does the work: accounts (Claude, OpenAI, Llama; more of each, every one signed in on its own), one per kind of
// work, the fallback order, budgets, models, and what each spent today (providers.ts)
void readOpenaiAuth()
every('openai auth', () => readOpenaiAuth(), 10 * 60_000)
void watchOllamas()
every('ollama watch', () => watchOllamas(), 60_000)
/**
 * Whose plan a Claude account spends: the claude.ai login's email, organization and tier. A setup token says none of
 * that (Anthropic doesn't tell a token's owner): for one, when it was set and by whom. Two accounts signed in as the
 * same claude.ai login are one plan under two names (samePlanAs).
 */
async function whoOf(a: { id: string; home?: string }) {
  const auth = await claudeAuth(a.home)
  const token = !a.home && !auth.usingLogin ? sharedNow().CLAUDE_CODE_OAUTH_TOKEN : undefined
  if (auth.loggedIn)
    setIdentity(
      a.id,
      a.home || auth.usingLogin
        ? `login:${auth.email ?? '?'}|${auth.org ?? '?'}`
        : `token:${createHash('sha256')
            .update(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? '')
            .digest('hex')
            .slice(0, 12)}`,
    )
  return {
    signedIn: auth.loggedIn,
    email: auth.email,
    org: auth.org,
    tier: auth.plan,
    byToken: !a.home && !auth.usingLogin,
    ...(token && { tokenSet: token.at, tokenFrom: token.from }),
  }
}
/** The other Claude account signed in as the same login as `id`, if any. */
const twinOf = (id: string) =>
  accounts().find(
    (x) =>
      x.kind === 'claude' &&
      x.id !== id &&
      identityOf(x.id)?.startsWith('login:') &&
      identityOf(x.id) === identityOf(id),
  )
// who each Claude account is now, read every 5 minutes too: a sign-in changed elsewhere (Connections, a new token)
// shows in its plan and limits without opening Settings
const readIdentities = () =>
  Promise.all(
    accounts()
      .filter((a) => a.kind === 'claude')
      .map((a) => whoOf(a).catch(() => undefined)),
  ).then(() => {
    // two accounts signed in as one claude.ai login: one plan under two names, so neither adds anything to the other
    const twins = accounts().filter((a) => a.kind === 'claude' && twinOf(a.id))
    condition(
      'same-plan',
      'Claude accounts',
      twins.length
        ? `${twins.map((a) => a.label).join(' and ')} are signed in as the same claude.ai account (${identityOf(twins[0].id)!.slice(6).split('|')[0]}), so they share one plan. Sign one in to another account (Settings → Accounts → Sign in again, approved in a browser signed in to that account).`
        : undefined,
    )
  })
setTimeout(() => void readIdentities(), 5_000).unref()
every('identities', () => readIdentities(), 5 * 60_000)

// --- one account, one login, on every machine (several machines) -------------------------------------------------------
/** Each machine's login for `account`: this one's and what every other one says (machines.ts status.who). */
export const loginsOf = (account: string): Record<string, string | undefined> => ({
  [fleet.machine!]: identityOf(account),
  ...Object.fromEntries([...machines.values()].filter((m) => m.status).map((m) => [m.name, m.status!.who?.[account]])),
})
/** Keep (or change) the login an account is: the synced config, so every machine compares itself with the same one. */
export function pinLogin(id: string, login: string) {
  const mine = userConfig().accounts ?? [],
    had = mine.find((a) => a.id === id)
  const a = accountOf(id)
  saveConfig({
    accounts: had
      ? mine.map((x) => (x.id === id ? { ...x, login } : x))
      : [...mine, { id, label: a.label, kind: a.kind, login }],
  })
  alignLater() // which machines now differ from it
}
// every 30s on the main server: an account without a login yet takes the first one seen (here first); a machine signed in
// as someone else under its name takes none of its work (machines.ts loginOk), and the page says where and who
every(
  'logins per machine',
  () => {
    if (!fleet.machine || fleet.elsewhere() || !machines.size) return
    const off: string[] = []
    for (const a of accounts()) {
      const by = loginsOf(a.id)
      if (!a.login) {
        const first = by[fleet.machine] ?? Object.values(by).find(Boolean)
        if (first) pinLogin(a.id, first)
        continue
      }
      const other = Object.entries(by).filter(([, w]) => w && w !== a.login)
      if (other.length)
        off.push(
          `${a.label} is ${loginText(a.login)}, but ${other.map(([m, w]) => `${m} has it signed in as ${loginText(w)}`).join(', ')}`,
        )
    }
    condition(
      'logins',
      'Accounts',
      off.length
        ? `${off.join('; ')}. That machine takes none of the account's work until it signs in again as its login, or you make its login the account's (Settings → Agents).`
        : undefined,
    )
  },
  30_000,
)
// the accounts routes: server/routes/accounts.ts
accountsRoutes(app, {
  pinLogin,
  loginsOf: (...a: Parameters<typeof loginsOf>) => loginsOf(...a),
  providersView: (...a: Parameters<typeof providersView>) => providersView(...a),
  loginNotice,
  alignLater: (...a: Parameters<typeof alignLater>) => alignLater(...a),
  days: (...a: Parameters<typeof days>) => days(...a),
})
// says so wherever they show (their pull requests and tickets stay to read; their runs wait). Several machines only
app.get('/repos/held', (c) =>
  c.json(
    fleet.machine
      ? Object.fromEntries(
          matrix()
            .filter((r) => !r.order.length && r.why)
            .map((r) => [r.repo, r.why]),
        )
      : {},
  ),
)
let placedAs = ''
every(
  'placement',
  () => {
    if (!fleet.machine || fleet.elsewhere()) return
    const m = matrix(),
      now = JSON.stringify(m.map((r) => [r.repo, r.order]))
    if (now === placedAs) return
    if (placedAs)
      console.log(`placement: ${m.map((r) => `${r.repo} → ${r.order.join(', ') || `nowhere (${r.why})`}`).join('; ')}`)
    placedAs = now
    bus.emit('change')
    pump()
    stale('/repos/held')
  },
  15_000,
)
export const providersView = async () => ({
  use: config.providers?.use ?? {},
  fallback: config.providers?.fallback ?? [],
  budgets: config.providers?.budgets ?? {},
  stopAt: Math.round(stopAt() * 100),
  login: { claude: claudeLoginState(), openai: openaiLoginState() },
  routing: routing(),
  accounts: await Promise.all(
    accounts().map(async (a) => {
      const who = a.kind === 'claude' ? await whoOf(a) : undefined
      return {
        id: a.id,
        label: a.label,
        kind: a.kind,
        host: a.host,
        builtIn: ['claude', 'openai', 'llama'].includes(a.id),
        models: { large: modelOf(a.id, 'large'), small: modelOf(a.id, 'small') },
        available: available(a.id),
        why: whyNot(a.id)?.why,
        limitedUntil: limitedUntil(a.id),
        plan: a.kind === 'claude' ? planSpent(a.id) : undefined,
        who: who && { ...who, ...(twinOf(a.id) && { samePlanAs: accountOf(twinOf(a.id)!.id).label }) },
        signedIn:
          a.kind === 'claude'
            ? who!.signedIn || (!!a.keyEverywhere && !!accountToken(a.id))
            : a.kind === 'openai'
              ? openaiAuth(a.id) !== 'none'
              : a.kind === 'gemini'
                ? geminiSignedIn(a.id)
                : undefined,
        // an added Claude account's own setup token: since when it is set (never the value), and whether runs here use it now
        fallbackToken:
          a.kind === 'claude' && a.home
            ? { set: accountTokenAt(a.id), inUse: onFallbackToken(a.id), everywhere: !!a.keyEverywhere }
            : undefined,
        openai: a.kind === 'openai' ? openaiAuth(a.id) : undefined,
        llama: a.kind === 'llama' ? { ...(await ollamaState(a.id)), pulling: llamaPulling(a.id) } : undefined,
        today: state.spendBy?.[today()]?.[a.id],
      }
    }),
  ),
})
void readCodexWindows()
every('codex windows', () => readCodexWindows(), 2 * 60_000)
// is a Llama account's Ollama on the GPU, and how fast: what it has loaded (and how much of it in GPU memory), and a short
// timed answer from its small model (or its large one, or any model it could use: ?model=, tried before it is chosen; an
// Ollama Cloud one is fetched first, which only registers it)
app.get('/ollama/check', async (c) => {
  const id = c.req.query('account') ?? 'llama',
    host = ollamaOf(id),
    asked = c.req.query('model')
  if (asked && !/^[\w.\/-]+(:[\w.-]+)?$/.test(asked))
    return c.json({ error: 'A model name looks like gemma4:31b-cloud' }, 400)
  const model = asked || modelOf(id, c.req.query('size') === 'large' ? 'large' : 'small'),
    t0 = Date.now()
  let fresh = false // fetched for this try: dropped again when it can't answer, so the list keeps only usable ones
  try {
    if (asked && /cloud$/.test(asked) && !(await ollamaState(id)).models.includes(asked)) {
      const p = await fetch(`${host}/api/pull`, {
        method: 'POST',
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({ model, stream: false }),
      })
      const pe = ((await p.json()) as { error?: string }).error
      if (pe)
        return c.json({ model, error: /file does not exist/.test(pe) ? 'Ollama Cloud has no model by that name' : pe })
      fresh = true
    }
    const r = await fetch(`${host}/api/generate`, {
      method: 'POST',
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model,
        prompt: `Summarise in one line: ${'the quick brown fox jumps over the lazy dog. '.repeat(60)}`,
        stream: false,
        options: { num_predict: 48 },
      }),
    })
    const g = (await r.json()) as {
      prompt_eval_count?: number
      prompt_eval_duration?: number
      eval_count?: number
      eval_duration?: number
      error?: string
    }
    if (g.error && fresh)
      await fetch(`${host}/api/delete`, { method: 'DELETE', body: JSON.stringify({ model }) }).catch(() => {})
    const ps = await fetch(`${host}/api/ps`).then(
      (x) => x.json() as Promise<{ models?: { name: string; size: number; size_vram: number }[] }>,
    )
    return c.json({
      model,
      error: g.error,
      seconds: Math.round((Date.now() - t0) / 100) / 10,
      readingPerSecond:
        g.prompt_eval_count && g.prompt_eval_duration
          ? Math.round(g.prompt_eval_count / (g.prompt_eval_duration / 1e9))
          : undefined,
      writingPerSecond:
        g.eval_count && g.eval_duration ? Math.round((g.eval_count / (g.eval_duration / 1e9)) * 10) / 10 : undefined,
      loaded: (ps.models ?? []).map((m) => ({
        name: m.name,
        gb: Math.round(m.size / 1e8) / 10,
        onGpu: m.size ? Math.round((m.size_vram / m.size) * 100) : 0,
      })),
    })
  } catch (e) {
    return c.json({ model, error: (e as Error).message }, 502)
  }
})
// a fresh ticket run is planned before it starts: the skills that fit it and the environment it reads (router.ts)
planRunsWith(async (run) => {
  const t = execBoard.tickets.find((x) => x.id === run.ids[0])
  if (!t) return
  const plan = await planFor({
    id: t.id,
    title: t.title,
    description: run.said ? `${t.description}\n\nThe person's direction: ${run.said}` : t.description,
    labels: t.labels,
    env: ((e) => (e === 'prod' || e === 'dev' ? e : undefined))(state.envs[t.id]?.env),
  })
  if (!plan) return
  run.plan = plan
  if (plan.costUsd) addSpend(plan.costUsd, providerFor('small'))
  note(`exec:${run.id}`, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `Plan (${plan.by === 'rules' ? 'by rule' : 'picked by a small model'}): ${plan.skills.length ? `use ${plan.skills.map((s) => s.name).join(', ')}` : 'no skill fits especially'}${plan.env ? `; ${plan.env === 'prod' ? 'production' : 'development'} data` : ''}.`,
    plan: { skills: plan.skills, steps: plan.steps, env: plan.env, by: plan.by },
  })
})
const readAccountConnections = async () => {
  for (const a of accounts()) await accountConnections(a.id, a.kind, accountEnv(a.id)).catch(() => {})
}
setTimeout(() => void readAccountConnections(), 30_000).unref()
every('account connections', () => readAccountConnections(), 10 * 60_000)

// the design routes: server/routes/design.ts
designRoutes(app, { execBoard, ticketsOf })
app.get('/prs', (c) => {
  const away = scopeOf(c) === 'self' ? awayHere() : undefined
  return c.json(away ? views().filter((p) => !away.has(p.repo)) : views())
})
app.get('/prs/:id/activity', async (c) => {
  watchFeed(c)
  return c.json(tailOf(await loadActivity(decodeURIComponent(c.req.param('id'))), Number(c.req.query('tail'))))
})
app.post('/poll', async (c) => {
  await doPoll(true)
  return c.json(healthView())
})
// a review request Auto-review starts on its own: in the Review workspace, with a checkout, and not started yet
const autoReviews = (pr: Pr) =>
  !pr.mine &&
  workspaces().includes('review') &&
  !!config.repos[pr.repo] &&
  !pr.closed &&
  statusOf(pr, undefined, true) === 'new'
app.post('/auto-start', async (c) => {
  const was = state.autoStart
  const b = await bodyOf(c, AutoStartBody)
  if (!b.ok) return b.res
  state.autoStart = !!b.body.on
  // switched on: what already waits goes too, not only what is requested from now on; a stack bottom first, each
  // review after the one below it
  if (state.autoStart && !was) {
    for (const p of Object.values(state.prs).filter(autoReviews)) enqueue(p, 'review') // side by side, like a stack you start
  }
  save()
  bus.emit('health')
  return c.json(healthView())
})

// Post or approve: resume the review's own session and hand it your answers (note, GIF),
// so the skill submits exactly as it would if you typed the request in the terminal.
app.post('/prs/:id/submit', async (c) => {
  const p = pr(c.req.param('id'))
  if (p?.mine) return c.json({ error: 'you cannot review your own PR' }, 400)
  if (!p?.job?.reviewDone) return c.json({ error: 'run the review before posting it' }, 400)
  if (p.job.state === 'running' || p.job.state === 'queued')
    return c.json({ error: 'an agent run is already in progress', code: 'busy' }, 409)
  const b = (await c.req.json()) as { event?: string; note?: string; gif?: string; findings?: 'post' | 'drop' }
  if (b.event !== 'APPROVE' && b.event !== 'COMMENT') return c.json({ error: 'event must be APPROVE or COMMENT' }, 400)
  const note = (b.note ?? '').trim().slice(0, 4000)
  const gif = (b.gif ?? '').trim()
  if (gif && !/^https:\/\/\S+$/.test(gif)) return c.json({ error: 'GIF must be an https:// URL' }, 400)
  if (b.event === 'COMMENT' && b.findings === 'drop' && !note)
    return c.json({ error: 'nothing to post: no findings and no note' }, 400)
  const prompt =
    fill(config.agent.post, {
      event: b.event,
      note: note ? JSON.stringify(note) : '(none, leave the note out)',
      gif: b.event === 'APPROVE' ? gif || '(none, skip the GIF)' : '(not an approval, no GIF)',
    }) +
    (b.findings === 'drop'
      ? '\nThe reviewer chose to leave the crit findings out: do not post them, not even summarised. Submit only the note (and the GIF, if any); with no note, an approval goes with an empty body.'
      : '')
  const what =
    b.event === 'APPROVE' ? (b.findings === 'drop' ? 'Approve without the findings' : 'Approve') : 'Post the review'
  // which of the review's findings you kept and which you left out, when you post: how good the review was, by your
  // own hand (review-kept.jsonl in the state folder; each line a finding's first line, never its whole text)
  void ownReview(p)
    .then((r) => {
      if (!r) return
      const all = [
        ...(r.json.review_comments ?? []),
        ...Object.values(r.json.files ?? {}).flatMap((f) => f.comments ?? []),
      ]
      const head = (x: OwnComment) => (x.body ?? '').trim().split('\n')[0].slice(0, 160)
      const out = b.findings === 'drop'
      appendUsage(
        ownFile(join(STATE_DIR, 'review-kept.jsonl')),
        JSON.stringify({
          at: new Date().toISOString(),
          pr: p.id,
          event: b.event,
          kept: out ? [] : all.filter((x) => !x.resolved).map(head),
          dropped: all.filter((x) => out || x.resolved).map(head),
        }) + '\n',
        () => {},
      )
    })
    .catch(() => {})
  enqueue(p, b.event === 'APPROVE' ? 'approve' : 'post', prompt, `${what}${note ? `: ${note}` : ''}`)
  return c.json({ ok: true })
})

// everything answered: ask the reviewers to look again (GitHub notifies them)
// a review read in Concierge (no crit): its findings, from the file the agent wrote where crit keeps reviews (crit.ts
// ownReviewFile), and keeping or dropping one. A dropped finding is marked resolved, so posting leaves it out
type OwnComment = {
  id: string
  start_line?: string
  end_line?: string
  body?: string
  resolved?: boolean
  scope?: string
}
const ownReview = async (p: Pr) => {
  const key = p.job?.critKey
  if (!key?.startsWith('cc-')) return undefined
  const file = ownReviewFile(key)
  const json = JSON.parse(await readFile(file, 'utf8').catch(() => '{}')) as {
    files?: Record<string, { comments?: OwnComment[] }>
    review_comments?: OwnComment[]
  }
  return { file, json }
}
app.get('/prs/:id/findings', async (c) => {
  const p = pr(c.req.param('id'))
  const r = p && (await ownReview(p))
  if (!r) return c.json({ own: false, findings: [] })
  const one = (x: OwnComment, path?: string) => ({
    id: x.id,
    path,
    line: x.start_line ? Number(x.start_line) : undefined,
    end: x.end_line ? Number(x.end_line) : undefined,
    body: x.body ?? '',
    dropped: !!x.resolved,
  })
  return c.json({
    own: true,
    findings: [
      ...(r.json.review_comments ?? []).map((x) => one(x)),
      ...Object.entries(r.json.files ?? {}).flatMap(([path, f]) => (f.comments ?? []).map((x) => one(x, path))),
    ],
  })
})
app.post('/prs/:id/findings/:cid', async (c) => {
  const p = pr(c.req.param('id')),
    cid = c.req.param('cid')
  const { dropped } = await c.req.json<{ dropped?: boolean }>().catch(() => ({ dropped: undefined }))
  const r = p && (await ownReview(p))
  if (!r || typeof dropped !== 'boolean') return c.json({ error: 'no such finding' }, 404)
  const all = [...(r.json.review_comments ?? []), ...Object.values(r.json.files ?? {}).flatMap((f) => f.comments ?? [])]
  const x = all.find((y) => y.id === cid)
  if (!x) return c.json({ error: 'no such finding' }, 404)
  x.resolved = dropped
  await writeFile(r.file + '.tmp', JSON.stringify(r.json, null, 2))
  await rename(r.file + '.tmp', r.file)
  await refreshCrit()
  bus.emit('change')
  return c.json({ ok: true })
})

// the review's NORM findings (code that differs from a written convention) and the repo's deliberate exceptions
app.get('/prs/:id/norms', (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  const crit = critOfPr(p)
  return c.json({ norms: normsOf(crit?.sessionKey), exceptions: exceptionsOf(p.repo), live: !!crit?.live })
})
// "This is deliberate": you chose it, so the finding is answered and resolved in crit (it won't be posted), and the
// repo remembers the exception so later reviews don't file it again
app.post('/prs/:id/norms/:cid/deliberate', async (c) => {
  const p = pr(c.req.param('id')),
    cid = c.req.param('cid')
  const { why = '' } = await c.req.json<{ why?: string }>().catch(() => ({ why: '' }))
  const crit = p && critOfPr(p)
  const n = normsOf(crit?.sessionKey).find((x) => x.id === cid)
  if (!p || !crit?.sessionKey || !n) return c.json({ error: 'no such norm finding' }, 404)
  if (!/^c_[\w-]+$/.test(cid) || why.length > 500) return c.json({ error: 'bad request' }, 400)
  const args = [
    'comment',
    '--session',
    crit.sessionKey,
    '--reply-to',
    cid,
    ...(n.path ? ['--path', n.path] : []),
    '--resolve',
    '--author',
    'Concierge',
    deliberateNote(why),
  ]
  const err = await new Promise<Error | null>((resolve) =>
    execFile('crit', args, { cwd: crit.cwd, timeout: 15_000 }, (e) => resolve(e)),
  )
  if (err) return c.json({ error: `crit: ${err.message.split('\n').pop()}` }, 502)
  await addException(p.repo, {
    norm: n.norm,
    source: n.source,
    why: why.trim(),
    pr: p.number,
    at: new Date().toISOString(),
  })
  await refreshCrit()
  logged(p.id, `Kept on purpose: ${n.norm}`)
  return c.json({ ok: true })
})
/** Ask who opened its threads or asked for changes, and hasn't approved (p.reviewers), to review again. */
function rerequestReviews(p: Pr): Promise<string[]> {
  if (!p.mine || !p.reviewers?.length) return Promise.resolve([])
  if (!once(`rerequest:${p.id}:${p.headSha ?? p.head}`, 3_600_000)) return Promise.resolve([]) // once per head (an hour, when it has no sha): not once per Publish pressed
  const args = [
    'api',
    '-X',
    'POST',
    `repos/${p.repo}/pulls/${p.number}/requested_reviewers`,
    ...p.reviewers.flatMap((r) => ['-f', `reviewers[]=${r}`]),
  ]
  try {
    assertCommand('gh', args, p.repo)
  } catch (e) {
    return Promise.reject(e)
  }
  return new Promise((resolve, reject) =>
    execFile('gh', args, (err) => {
      if (err) return reject(new Error(err.message.split('\n').pop()))
      logged(p.id, `Asked ${p.reviewers!.join(', ')} to review again`)
      resolve(p.reviewers!)
    }),
  )
}
app.post('/prs/:id/rerequest', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.mine || !p.reviewers?.length) return c.json({ error: 'no reviewers to ask' }, 400)
  return rerequestReviews(p).then(
    (reviewers) => c.json({ ok: true, reviewers }),
    (e: Error) => c.json({ error: e.message }, 502),
  )
})
app.post('/prs/:id/run', (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  if (!config.repos[p.repo]) return c.json({ error: `no local checkout for ${p.repo} in config.json` }, 400)
  const lacks = missingFor(slot(p.mine ? 'revise' : 'review'))
  if (lacks.length) return c.json({ error: missingError(lacks) }, 400)
  enqueue(p, p.mine ? 'revise' : 'review')
  return c.json({ ok: true })
})

// several reviews as planned (the list's picks): each stack's in order, each waiting for the one below; the stacks side by side
app.post('/review/run', async (c) => {
  const { stacks } = (await c.req.json()) as { stacks?: unknown }
  if (
    !Array.isArray(stacks) ||
    !stacks.length ||
    !stacks.every((s) => Array.isArray(s) && s.length && s.every((x) => typeof x === 'string'))
  )
    return c.json({ error: 'stacks: lists of PR ids' }, 400)
  const ps = (stacks as string[][]).map((s) => s.map((id) => pr(id)))
  const bad = (stacks as string[][]).flat().find((id) => {
    const p = pr(id)
    return !p || !config.repos[p.repo] || p.closed
  })
  if (bad) return c.json({ error: `${bad} can't be reviewed here (unknown, closed, or no local checkout)` }, 400)
  const lacks = [...new Set(ps.flat().map((p) => (p!.mine ? ('revise' as const) : ('review' as const))))].flatMap((k) =>
    missingFor(slot(k)),
  )
  if (lacks.length) return c.json({ error: missingError(lacks) }, 400)
  for (const s of ps) {
    // every PR of a stack at once: a review reads its own PR's diff, and your revises commit to side branches that Land
    // puts on in order, so none waits for the one below
    for (const p of s) enqueue(p!, p!.mine ? 'revise' : 'review')
  }
  return c.json({ ok: true })
})

// Your PR: resume the revise session with the explicit go-ahead to publish.
app.post('/prs/:id/publish', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.mine) return c.json({ error: 'publish is for your own PRs' }, 400)
  // fixes in the ledger: Concierge lands them (the stack's Publish, one push) and then has the replies posted. An agent
  // run here can't push (the gate refuses it), found the fixes not landed and asked again: Publish looped
  // and every PR of a stack: it's pushed together, by Smart publish, never by an agent run on one PR
  // a mark not collected yet (its run's collect missed it, or ran on a machine that was away): taken now, where it ran
  if (!pendingFor(state.fixes, p.id).length && p.job?.endedAt) {
    const m = p.job.machine && p.job.machine !== fleet.machine ? machines.get(p.job.machine) : undefined
    await collectFixes(p.repo, '', 'publish', m && { name: m.name, base: m.base }, p.mine ? [p.head] : [])
  }
  // a stack with nothing of Concierge's to land or post (no fix waits, no reply drafted, none behind): what is left is in
  // the agent's own message (replies it wrote out), so its run posts them: the stack's Publish would say "nothing to land"
  // for ever, and Publish, Go and Go again all did that same nothing
  const chainIds = (p.stack ?? []).map((x) => `${x.repo}#${x.number}`)
  const nothing =
    p.stack &&
    p.stack.length > 1 &&
    !chainIds.some(
      (id) =>
        pendingFor(state.fixes, id).length ||
        draftsFor(state.replies, id).length ||
        state.prs[id]?.behindBase ||
        (state.prs[id] && heldRebase(state.prs[id])),
    )
  if (
    !nothing &&
    ((p.stack && p.stack.length > 1) || pendingFor(state.fixes, p.id).length || draftsFor(state.replies, p.id).length)
  ) {
    const r = await publishStack(p)
    return 'error' in r ? c.json(r, 409) : c.json({ ok: true, ...r })
  }
  // any finished run of yours may be published: a follow-up (a Fix CI, a reply) that committed never sets reviewDone
  if (!p.job?.reviewDone && p.job?.state !== 'done') return c.json({ error: 'run revise before publishing' }, 400)
  if (p.job.state === 'running' || p.job.state === 'queued')
    return c.json({ error: 'an agent run is already in progress', code: 'busy' }, 409)
  // stacked on a PR that moved: you may ask for this branch to be rebased onto it first (the one rewrite you approve here)
  const { rebaseFirst } = await c.req.json<{ rebaseFirst?: boolean }>().catch(() => ({ rebaseFirst: false }))
  const first =
    rebaseFirst && p.behindBase
      ? `\n\nBefore pushing: this PR is stacked on \`${p.base}\`, which moved past this branch (the PR below was pushed or rebased). The author chose to rebase first. ` +
        `Fetch, then rebase only this PR's own commits (the ones that are not in the PR below) onto origin/${p.base}, resolve any conflict keeping the intent of both sides, ` +
        'push with --force-with-lease (CI runs the checks on the push: no typecheck, lint or test suites here). That one rewrite of this branch is approved for this push; nothing else may be rewritten. ' +
        'Do not touch the PRs above: they will show as outdated and get their own smart rebase.'
      : ''
  // the replies are Concierge's to post (once, from the ledger): the run pushes and lists them, whatever its saved prompt says
  enqueue(
    p,
    'publish',
    config.agent.publish +
      first +
      ' Never post a reply or comment yourself, whatever is said above (gh refuses it): ' +
      REPLIES_NOTE +
      MOVES_REMINDER,
    first
      ? 'Rebase onto the PR below, push the fixes and post the drafted replies'
      : 'Push the fixes and post the drafted replies',
  )
  return c.json({ ok: true })
})
// --- Drive: each PR of a stack you mark goes on to ready-to-publish by itself. Whenever one is idle (one still running when
// you clicked included: it gets its turn as it ends), it gets its next step: a revise (which in a stack fixes in the same
// run), a fix round for what it classed as fix, a retry after a failure. It stops where only you can go on: a decision it
// asks, comments it found nothing to do about, ready (fixes committed, replies drafted). No PR waits for another: each
// works on its own side branch, and Publish lands them and posts the replies. DRIVE_RUNS a PR at most between your words
const DRIVE_RUNS = 4
const DRIVE_FIX = `Apply the fixes for the threads you classed as fix and commit them, then mark them for Publish (git update-ref refs/concierge/fix/<the PR's branch> HEAD; never push: Publish pushes the stack together), and draft a reply on every open thread in your final message. Do not post replies or comments on GitHub: those wait for Publish. ${REPLIES_NOTE}`
const busyPr = (p: Pr) => p.job?.state === 'running' || p.job?.state === 'queued' || ops.get(p.id)?.state === 'running'
// a decision still open, as the page shows it (prNext): not one the stack agent already took up, nor one handed over
const asksYou = (p: Pr) =>
  !answered(p) &&
  !!p.job?.next?.steps?.some(
    (x) => x.kind === 'decide' && x.blocking && !(p.handoffs ?? []).some((h) => stepHash(h.text) === stepHash(x.text)),
  )
export const driveStep = (p: Pr, v: PrView) =>
  driveStepOf({
    busy: busyPr(p),
    next: v.flow.next,
    asks: asksYou(p),
    runs: state.driven?.[p.id]?.runs ?? 0,
    cap: DRIVE_RUNS,
    stale: !!state.driven?.[p.id] && (p.job?.queuedAt ?? '') < state.driven[p.id].at,
    sideOnly:
      v.flow.next === 'answer' &&
      !!p.stack &&
      p.stack.length > 1 &&
      !!p.job?.next?.steps?.length &&
      p.job.next.steps.every((x) => gitStep(x.text)),
  })
/** What holds a PR now: its agent (running or queued), or a tool run on it (a land holds every PR it covers). */
const lockOf = (p: Pr): string | undefined =>
  p.job?.state === 'running' || p.job?.state === 'queued'
    ? 'agent'
    : ops.get(p.id)?.state === 'running'
      ? ops.get(p.id)!.action
      : undefined
/** A stack's members as the pipeline reads them, from the sync's stack, and its plan (pipeline.ts). */
function planOf(p: Pr, byId: Map<string, PrView> = new Map(baseViews().map((v) => [v.id, v]))) {
  const tree = treeChain(p)
    .map((x) => state.prs[`${x.repo}#${x.number}`])
    .filter((x): x is Pr => !!x && !x.closed)
  // the PRs below merged, so its stack is gone ([]): it is a chain of one, or Publish found nothing to land (#5869, 4 fixes waiting)
  const chain = tree.length || p.closed ? tree : [p]
  const members: Member[] = chain.map((x) => {
    const v = byId.get(x.id),
      op = ops.get(x.id)
    return {
      id: x.id,
      number: x.number,
      mine: !!x.mine,
      driven: !!state.driven?.[x.id],
      lock: lockOf(x) ?? (posting.has(x.id) ? 'publish' : undefined),
      step: v ? driveStep(x, v) : 'busy',
      fixes: pendingFor(state.fixes, x.id).length > 0 || draftsFor(state.replies, x.id).length > 0 || !!heldRebase(x),
      behind: !!x.behindBase,
      landFailed:
        (op?.action === 'publish' || op?.action === 'smart-rebase') && op.state === 'failed' && !op.interrupted,
    }
  })
  return { chain, plan: pipelinePlan(members) }
}
const toldStack = new Set<string>() // `${stack run}:${pr}:${step}` its agent was told about (driveTick)
/** Every 10s, each stack Drive moves or that publishes by itself: start what its plan says may start now. Nothing else decides. */
function driveTick() {
  if (fleet.elsewhere()) return
  // Drive (every PR pushed on to ready by itself) is gone: the stack's card offers the moves and you press Go. A PR
  // still marked from before is let go, so nothing starts by itself
  if (state.driven && Object.keys(state.driven).length) {
    state.driven = {}
    save()
  }
  const dv = (state.driven ??= {})
  let moved = false
  for (const id of Object.keys(dv))
    if (!state.prs[id] || state.prs[id].closed) {
      delete dv[id]
      moved = true
    }
  const open = Object.values(state.prs).filter((x) => !x.closed)
  if (state.autoPublish) {
    delete state.autoPublish
    moved = true
  } // the old "publish by itself" switch, removed
  const heads = new Map<string, Pr>()
  for (const x of open) if (dv[x.id]) heads.set(driveKey(x), x)
  for (const x of open) if (!heads.has(driveKey(x)) && stackRunOf(x)) heads.set(driveKey(x), x) // a stack its agent runs: told what its PRs still need
  if (!heads.size) {
    if (moved) {
      save()
      bus.emit('change')
    }
    return
  }
  const byId = new Map(baseViews().map((v) => [v.id, v]))
  for (const [, head] of heads) {
    const sr = stackRunOf(head)
    const { plan } = planOf(head, byId)
    // the stack's own agent drives it now: no PR's run starts beside it; each PR with steps to go is told to it once
    if (sr) {
      // a Publish of it under way (landing, or its replies still posting): told once that ends. Told during it, the
      // agent drafted the very replies being posted, and the next Publish posted them a second time
      if (publishing.has(driveKey(head)) || Object.keys(plan.lanes).some((id) => posting.has(id))) continue
      for (const [id, lane] of Object.entries(plan.lanes)) {
        const p = state.prs[id]
        if (lane !== 'todo' || !p?.mine) continue
        const v = byId.get(id),
          step = v ? driveStep(p, v) : 'revise',
          k = `${sr.id}:${id}:${step}`
        if (toldStack.has(k)) continue
        toldStack.add(k)
        const need =
          step === 'fix'
            ? 'review comments waiting for fixes and replies'
            : step === 'push'
              ? 'fix commits to mark for Publish'
              : 'review threads to answer and fix'
        const words = `From Concierge: #${p.number} (${p.head}) also has ${need}. Take it in this run, with a helper of its own, side by side with the rest, and mark its fixes for Publish.`
        if (sr.state === 'queued') holdWords(sr, `exec:${sr.id}`, words)
        else tell(`exec:${sr.id}`, words, continueExec(sr))
        note(`pr:${p.id}`, {
          at: new Date().toISOString(),
          kind: 'event',
          text: `The stack's agent was told #${p.number} has ${need}: it takes it in its run`,
        })
      }
      continue
    }
    // a stack: one engine, its pass. PR runs beside it wrote a state of their own that the pass's then overwrote, and
    // asked to push or post, which they can't (CLAUDE.md "One pass"). Single PRs keep their own runs below
    if (treeChain(head).length > 1) {
      if (plan.start.length && !ticketBusy(driveKey(head))) {
        for (const { id } of plan.start) dv[id].runs++ // the cap (side.ts driveStepOf) ends it if the pass changes nothing
        void driveStack(
          head,
          undefined,
          `Drive: one pass for ${plan.start.length} PR${plan.start.length === 1 ? '' : 's'} with work left`,
        )
        moved = true
      }
      continue
    }
    for (const { id, step } of plan.start) {
      const p = state.prs[id],
        d = dv[id]
      if (step === 'revise') enqueue(p, 'revise')
      else if (step === 'fix') sendReply(p, DRIVE_FIX)
      else
        sendReply(
          p,
          `Don't push: a stack is pushed together, by Publish. Mark your fix commits for it (git update-ref ${fixRef(p.head)} HEAD), then carry on to ready.`,
        )
      d.runs++
      moved = true
    }
  }
  if (moved) {
    save()
    bus.emit('change')
  }
}
// the pipeline runs on events: any change (a run ended, a sync brought a comment or a merge, a land finished) re-plans
// within a second, a burst of changes as one pass. The tick sends a change only when it starts something, so the pass
// after finds nothing new and stops. Once a minute too, for what changes without an event
let tickSoon: NodeJS.Timeout | undefined
bus.on('change', () => {
  tickSoon ??= setTimeout(() => {
    tickSoon = undefined
    driveTick()
  }, 1000)
})
every('stack drive', driveTick, 60_000)

// --- Concierge checks itself (audit.ts): what must never be true is found, said once on the PR or run it is about, and
// put right where one answer is safe (a step with nothing behind it fails, so it can be retried; an orphan watch, job
// or side quest ends). GET /api/audit lists what it finds now, changing nothing
const auditFacts = (): AuditFacts => ({
  goes: state.goes ?? {},
  watches: state.watches ?? {},
  replies: state.replies ?? {},
  holder: (key) => {
    if (key.startsWith('exec:')) {
      const r = state.execs[key.slice(5)]
      return r && { state: r.state }
    }
    const p = state.prs[key]
    return p && { state: p.job?.state ?? 'none', closed: !!p.closed }
  },
  running: (id) => ['running', 'queued'].includes(state.execs[id]?.state ?? '') || ops.get(id)?.state === 'running',
  sides: Object.values(state.execs)
    .filter((r) => r.role === 'side')
    .map((r) => ({ id: r.id, parent: r.parent, state: r.state })),
  // per branch, not per whole Work: each of your open PRs with its tickets' runs and its stack's run. Tickets of one
  // stack built at the same time, each by its own run on its own branch, are one Work with several runs by design.
  // Only what is really running: a queued run has no session at work yet (a PR run queued behind its ticket's or its
  // stack's is held, which is the rule working)
  works: Object.values(state.prs)
    .filter((p) => p.mine && !p.closed && p.job?.state === 'running')
    .map((p) => {
      const sr = stackRunOf(p)
      return [...branchRuns(p.id), ...(sr ? [asRun(`exec:${sr.id}`, `pr:${p.id}`, sr, true)] : [])].filter(
        (r) => r.state === 'running',
      )
    }),
})
// a go two minutes old at least: one just pressed is still starting its steps
const auditFind = () =>
  audit(auditFacts()).filter(
    (f) => f.fix?.kind !== 'fail-step' || Date.now() - Date.parse(state.goes![f.fix.go].at) > 120_000,
  )
async function auditTick() {
  let changed = false
  for (const f of auditFind()) {
    const where = f.key.startsWith('exec:') ? f.key : `pr:${f.key}`
    // what can't be put right stays true at every check: said once (a week), not every five minutes
    if (!f.fix && !once(`audit:${f.rule}:${f.key}:${f.what}`, 7 * 86_400_000)) continue
    if (f.fix?.kind === 'fail-step') {
      const st = state.goes![f.fix.go].steps.find((x) => x.i === (f.fix as { step: number }).step)
      if (st) {
        st.state = 'failed'
        st.note = 'what ran it is gone (a restart, or it was stopped): run it again'
        changed = true
      }
    } else if (f.fix?.kind === 'end-watch') {
      const w = state.watches?.[f.fix.watch]
      if (w) {
        await endWatch(w)
        changed = true
      }
    } else if (f.fix?.kind === 'cancel-run') {
      cancelExec(f.fix.run)
      changed = true
    }
    note(where, {
      at: new Date().toISOString(),
      kind: f.fix ? 'event' : 'error',
      text: `Concierge's own check: ${f.what}${f.fix ? '. Put right' : ''}`,
    })
  }
  if (changed) {
    save()
    bus.emit('change')
  }
}
setTimeout(() => void auditTick().catch((e) => console.error('audit:', e.message)), 90_000)
every('audit', () => auditTick().catch((e) => console.error('audit:', e.message)), 5 * 60_000)
app.get('/audit', (c) => c.json({ findings: auditFind() }))
setAlignGate(async (chain) => planOf(chain[0]).plan.alignable)
// Publish: from the bottom of the stack up to the first PR that isn't ready, land their fixes (one push) and then post each
// ready one's drafted replies. A PR above keeps working meanwhile: its side branch lands with a later Publish
const publishing = new Set<string>() // stacks landing now: a second Publish (yours or the automatic one) waits for it
/** Land the ready PRs from the bottom up to the first one that isn't, then post their drafted replies. */
// ready: replies drafted, to post. landable too: one whose replies are out (or that had none) but whose fixes still sit on
// its side branch: they must land, or a reply says "fixed" over code the PR doesn't have
const posting = new Set<string>() // PRs whose drafted replies Concierge is posting now (publishStack)
busyNow.push(() => publishing.size + posting.size)
/** The drafted replies of these PRs, posted by Concierge: paced, one PR after another, each saved as it lands. The one poster (replies.ts). */
async function postHeld(held: Pr[]) {
  for (const m of held) {
    try {
      const r = await postReplies(state.replies!, m, ghSend, undefined, undefined, (path) => gh(path), save)
      note(`pr:${m.id}`, {
        at: new Date().toISOString(),
        kind: r.failed ? 'error' : 'event',
        text: `Concierge posted ${r.posted} drafted repl${r.posted === 1 ? 'y' : 'ies'}${r.failed ? `; ${r.failed} failed (their drafts say why)` : ''}`,
      })
    } finally {
      posting.delete(m.id)
      save()
      bus.emit('change')
    }
  }
}
async function publishStack(p: Pr): Promise<{ landing: number[]; posting: number[] } | { error: string }> {
  const key = driveKey(p)
  if (publishing.has(key)) return { error: 'The stack is publishing already' }
  publishing.add(key) // a land being planned: its locks are taken the moment it starts (landStack), this covers the look before
  const { plan } = planOf(p)
  if (!plan.land) {
    publishing.delete(key)
    return {
      error: plan.landing.length
        ? 'The stack is landing already'
        : 'Nothing is ready to publish yet: the PRs at the bottom are still working or wait on you',
    }
  }
  const upTo = plan.land.ids.map((id) => state.prs[id]),
    ready = plan.land.post.map((id) => state.prs[id])
  const began = new Date().toISOString()
  void landStack(upTo)
    .then((op) => {
      for (const m of upTo.slice(0, 1))
        alertAs(prTarget(m), {
          action: op.state === 'done' ? 'published' : 'publish-failed',
          tone: op.state === 'done' ? 'ok' : 'warn',
          needs: op.state !== 'done',
          source: { kind: 'concierge', name: 'Publish' },
          detail: op.state === 'done' ? (upTo.length > 1 ? `${upTo.length} PRs` : undefined) : gistOf(op.error, 80),
        })
      if (op.state !== 'done') return
      // a fix that couldn't go on (the PR changed under it) was left out, so the push never waited: its PR's agent redoes
      // it on the PR as it is now, and the next Publish lands that
      // all to the stack's pass, in one message (one engine): each PR's own agent was woken before, a run per PR
      const left = upTo.flatMap((m) =>
        Object.values(state.fixes ?? {})
          .filter((f) => f.pr === m.id && f.state === 'failed' && (f.endedAt ?? '') >= began)
          .map(
            (f) => `- #${m.number} (${m.head}): ${f.subjects.join('; ').slice(0, 200)}: ${f.why ?? "it doesn't apply"}`,
          ),
      )
      if (left.length && treeChain(upTo[0]).length > 1)
        void driveStack(
          upTo[0],
          `Publish left out these fixes: redo each on its PR as it is now (\`wt=$(concierge-wt origin/<branch>)\`, the same change, commit, \`git update-ref refs/concierge/fix/<branch> HEAD\`, \`concierge-wt done "$wt"\`), or skip one whose change is already there. Don't push.\n${left.join('\n')}`,
          `Concierge: ${left.length} fix${left.length === 1 ? '' : 'es'} Publish left out`,
        )
      else if (left.length)
        sendReply(
          upTo[0],
          `Publish left out your fix: ${left[0].slice(2)}. Redo it on the PR as it is now: \`wt=$(concierge-wt origin/${upTo[0].head})\`, make the same change there, commit, then \`git update-ref ${fixRef(upTo[0].head)} HEAD\` and \`concierge-wt done "$wt"\`. Don't push.`,
        )
      // once per head: a Publish again over the same commit posts nothing again (its replies went the first time)
      // drafted replies Concierge holds: posted by it, paced, one PR after another (no agent woken to post them)
      const held = upTo.filter((m) => draftsFor(state.replies, m.id).length)
      // while they post, those PRs read as landing (planOf), never as still ready: the count drops once, not one by one
      for (const m of held) posting.add(m.id)
      bus.emit('change')
      void postHeld(held)
      // no agent is woken to post: what a stack publishes is the ledger (fixes, drafts), nothing else. One woken per PR
      // found nothing to post, a run each, minutes and tokens for nothing
      // and, ticked on the stack, who hasn't approved is asked to look again now that the fixes are on the branch
      if (state.rerequest?.[key])
        for (const m of upTo)
          void rerequestReviews(m).catch((e: Error) =>
            note(`pr:${m.id}`, {
              at: new Date().toISOString(),
              kind: 'error',
              text: `Couldn't ask the reviewers again: ${e.message}`,
            }),
          )
      save()
      bus.emit('change')
    })
    .finally(() => publishing.delete(key))
  // what it really posts: the held drafts of every PR it lands (not only the ones that read ready)
  return {
    landing: upTo.map((m) => m.number),
    posting: [
      ...new Set([...ready, ...upTo.filter((m) => draftsFor(state.replies, m.id).length)].map((m) => m.number)),
    ],
  }
}
/**
 * Publishing is on and a run you started by talking ended with fixes marked or replies drafted: Publish them now, by the
 * same path as your click (publish.ts publishWhenDone). Anything that stops it (a red gate, a conflict, the switch
 * turned off meanwhile) leaves it ready to publish, with the reason in the feed, as a click would.
 */
function autoPublish(p: Pr, key: string, run: { done: boolean; byYou: boolean; clicked?: boolean }) {
  const ids = () => (p.stack && p.stack.length > 1 ? p.stack.map((s) => `${s.repo}#${s.number}`) : [p.id])
  publishWhenDone({ mine: !!p.mine && !p.closed, ...run }, key, {
    repo: p.repo,
    once: (k) => once(k, 6 * 3600_000),
    ready: () =>
      !p.closed && ids().some((id) => pendingFor(state.fixes, id).length || draftsFor(state.replies, id).length),
    publish: () =>
      publishStack(p).then(
        (r) =>
          note(`pr:${p.id}`, {
            at: new Date().toISOString(),
            kind: 'error' in r ? 'error' : 'event',
            text:
              'error' in r
                ? `Publishing is on, but this stays ready to publish: ${r.error}`
                : `Published by Concierge because publishing is on${r.landing.length ? `: landing ${r.landing.map((n) => `#${n}`).join(', ')}` : ''}${r.posting.length ? `, posting the replies on ${r.posting.map((n) => `#${n}`).join(', ')}` : ''}`,
          }),
        (e: Error) =>
          note(`pr:${p.id}`, {
            at: new Date().toISOString(),
            kind: 'error',
            text: `Publishing is on, but this stays ready to publish: ${e.message}`,
          }),
      ),
  })
}
// a stack's run you started (your words, Resolve, a Go): the same, for its stack
bus.on('exec-finished', (run: ExecRun) => {
  if (run.role !== 'stack' || fleet.elsewhere()) return
  const anchor = Object.values(state.prs).find((p) => p.mine && !p.closed && driveKey(p) === run.ids[0])
  if (anchor)
    autoPublish(anchor, `exec:${run.id}`, { done: run.state === 'done', byYou: !!run.byYou, clicked: !!run.publish })
})
// Fix CI: a stack's red PRs go to its one pass in one message (a failure inherited from below is fixed once, where it
// starts); a single PR's to its own agent. Either way the fix is a marked commit, so the PR turns ready to publish and
// stays so across syncs; the red it took is noted (its signature, ci.ts), so the same red isn't offered again
async function fixCi(p: Pr, ids?: string[]): Promise<{ status: 200 | 400 | 409; body: Record<string, unknown> }> {
  const stacked = treeChain(p).length > 1
  const chain = stacked
    ? treeChain(p)
        .map((x) => state.prs[`${x.repo}#${x.number}`])
        .filter((x): x is Pr => !!x && !x.closed && !!x.mine)
    : [p]
  const reds = chain.filter((x) => (!ids || ids.includes(x.id)) && ciRed(x))
  if (!reds.length)
    return {
      status: 400,
      body: { error: 'No red CI to fix: its checks pass, still run, or a fix of this red already ran' },
    }
  const was = reds.map((x) => [x, x.ciFixedFor, x.ciFixAt] as const)
  const at = new Date().toISOString()
  for (const x of reds) {
    x.ciFixedFor = x.ci!.sig
    x.ciFixAt = at
  }
  save()
  const r = stacked
    ? await driveStack(
        chain[0],
        ciAsk(
          p.repo,
          reds.map((x, i) => ({
            number: x.number,
            head: x.head,
            failing: x.ci?.failing,
            again: was[i][1] === x.ci?.sig,
          })),
          true,
        ),
        `Concierge: CI fails on ${reds.length === 1 ? `#${reds[0].number}` : `${reds.length} PRs`}`,
      )
    : await runAction(p, 'fix-ci', 'this').then(
        (b) => ({ status: 200 as const, body: b as unknown as Record<string, unknown> }),
        (e: Error) => ({ status: 400 as const, body: { error: e.message } }),
      )
  if (r.status !== 200) {
    for (const [x, f, a] of was) {
      x.ciFixedFor = f
      x.ciFixAt = a
    }
    save()
  } // it didn't start: the red is still yours
  bus.emit('change')
  return { status: r.status, body: { ...r.body, prs: reds.map((x) => x.number) } }
}
app.post('/prs/:id/fix-ci', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  const { ids } = await c.req.json<{ ids?: string[] }>().catch(() => ({}) as { ids?: string[] })
  const r = await fixCi(p, ids)
  return c.json(r.body, r.status)
})
app.post('/stacks/publish', async (c) => {
  const { pr: id } = await c.req.json<{ pr?: string }>().catch(() => ({}) as { pr?: string })
  const p = id ? pr(id) : undefined
  if (!p) return c.json({ error: 'Unknown pull request' }, 400)
  const r = await publishStack(p)
  return 'error' in r ? c.json(r, 409) : c.json({ ok: true, ...r })
})
// publish by itself once every driven PR of the stack is ready (or has nothing left): your tick on the stack page
app.post('/stacks/rerequest', async (c) => {
  const { pr: id, on } = await c.req
    .json<{ pr?: string; on?: boolean }>()
    .catch(() => ({}) as { pr?: string; on?: boolean })
  const p = id ? pr(id) : undefined
  if (!p) return c.json({ error: 'Unknown pull request' }, 400)
  state.rerequest ??= {}
  if (on) state.rerequest[driveKey(p)] = true
  else delete state.rerequest[driveKey(p)]
  save()
  bus.emit('change')
  return c.json({ ok: true })
})
// The PR overlay plus only the slice of the repo map it references.
app.get('/prs/:id/explain', (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  const overlay = loadOverlay(p)
  const all = loadNodes(p.repo)
  const paths = new Set(
    Object.entries(overlay?.facts.views ?? {}).flatMap(([d, v]) => [
      d,
      ...v.children.map((k) => k.drill ?? k.path),
      ...v.children.map((k) => k.path),
    ]),
  )
  const nodes = Object.fromEntries(
    [...paths]
      .filter((x) => all[x])
      .map((x) => [
        x,
        { summary: all[x].summary, responsibilities: all[x].responsibilities, businessRole: all[x].businessRole },
      ]),
  )
  return c.json({
    task: p.explain,
    overlay,
    skeleton: loadSkeleton(p.repo),
    nodes,
    stale: !!overlay && overlay.headSha !== p.headSha,
    base: { meta: loadBase(p.repo), waiting: !!p.explainAfterBase },
  })
})
// roles: the setups you joined, and who each skill belongs to (roles.ts)
app.get('/roles', async (c) => {
  const names = [...new Set([...(await scanSkills()).map((x) => x.name), ...Object.keys(roles().skills)])]
  return c.json({ ...roles(), base: baseSlots(), owners: Object.fromEntries(names.map((n) => [n, ownerOf(n)])) })
})
app.post('/roles', async (c) => {
  try {
    return c.json(setRoles(await c.req.json()))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/roles/skill', async (c) => {
  const { name, owner } = await c.req.json<{ name: string; owner: Owner }>()
  try {
    setOwner(String(name), owner)
    return c.json({ ok: true, owner: ownerOf(name) })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 403)
  }
})
// the plans routes: server/routes/plans.ts
plansRoutes(app)
// the product lens (Product and Design roles): kept per PR, written on request from what is already known
app.get('/prs/:id/domain', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  const d = await domainOf(p.id)
  return c.json({
    domain: d ?? null,
    stale: !!d && d.headSha !== p.headSha,
    writing: writingDomain(p.id),
    explained: !!loadOverlay(p),
  })
})
app.post('/prs/:id/domain', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  const tickets =
    ticketsOf(p)
      .map((t) => `- ${t.id} ${t.title}\n${t.description.slice(0, 2000)}`)
      .join('\n') || '(none)'
  const context =
    `The change: "${p.title}" in ${p.repo}.\n\nIts description:\n${(p.body ?? '').slice(0, 4000) || '(none)'}\n\nThe tickets it names:\n${tickets}` +
    `\n\nWhat an engineer's explanation of it says:\n${await explainedOf(p.id)}`
  writeDomain(
    p.id,
    p.headSha,
    context,
    (r) => {
      addSpend(r.costUsd, r.provider, r.tokens)
      save()
      bus.emit('health')
    },
    (e) => console.error(`domain ${p.id}: ${e.message}`),
  )
  return c.json({ ok: true })
})
app.get('/exec/tickets/:id/domain', async (c) => {
  const t = ticketViews().find((x) => x.id === c.req.param('id'))
  if (!t) return c.json({ error: 'No such ticket' }, 404)
  const key = `ticket:${t.id}`,
    d = await domainOf(key)
  return c.json({
    domain: d ?? null,
    stale: !!d && d.headSha !== ticketVersion(t),
    writing: writingDomain(key),
    explained: t.prs.some((x) => {
      const p = state.prs[`${x.repo}#${x.number}`]
      return !!p && !!loadOverlay(p)
    }),
  })
})
app.post('/exec/tickets/:id/domain', async (c) => {
  const t = ticketViews().find((x) => x.id === c.req.param('id'))
  if (!t) return c.json({ error: 'No such ticket' }, 404)
  const explained = await Promise.all(
    t.prs.map(async (x) => `#${x.number}: ${await explainedOf(`${x.repo}#${x.number}`)}`),
  )
  const context =
    `The change: the ticket ${t.id} "${t.title}".\n\nThe ticket:\n${t.description.slice(0, 5000) || '(no description)'}` +
    `\n\nIts pull requests, as an engineer's explanation describes them:\n${explained.join('\n\n') || '(none yet: read only the ticket)'}`
  writeDomain(
    `ticket:${t.id}`,
    ticketVersion(t),
    context,
    (r) => {
      addSpend(r.costUsd, r.provider, r.tokens)
      save()
      bus.emit('health')
    },
    (e) => console.error(`domain ${t.id}: ${e.message}`),
  )
  return c.json({ ok: true })
})
// what a ticket's lens was written from: its PRs' heads (none: the ticket alone)
const ticketVersion = (t: { prs: { repo: string; number: number }[] }) =>
  t.prs.map((x) => state.prs[`${x.repo}#${x.number}`]?.headSha.slice(0, 7) ?? x.number).join(',') || 'ticket'
app.get('/prs/:id/turns', (c) => {
  const p = pr(c.req.param('id'))
  return c.json({ turns: (p && state.turns?.[p.id]?.list) ?? [] })
})
// the stack's tour: cached (and whether it still matches the stack), or written on request (about a cent)
app.get('/prs/:id/stack-tour', (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
  return c.json({ tour: cachedStackTour(p.stack) ?? null, writing: writingStackTour(p.stack) })
})
app.post('/prs/:id/stack-tour', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
  return makeStackTour(p.stack).then(
    (t) => {
      addSpend(t.costUsd, t.provider, t.tokens)
      save()
      bus.emit('health')
      return c.json({ tour: t })
    },
    (e: Error) => c.json({ error: e.message }, 502),
  )
})
/** Every PR of the tree `p` sits in, as refs, each after the one it is built on (PRs built on the same one are one stack). */
function treeChain(p: Pr): StackRef[] {
  const root = (x: Pr) => x.stack?.[0].number ?? x.number
  const refs = new Map<number, StackRef>()
  for (const x of Object.values(state.prs))
    if (!x.closed && x.repo === p.repo && root(x) === root(p))
      for (const r of x.stack ?? []) if (!refs.has(r.number)) refs.set(r.number, r)
  const byHead = new Map([...refs.values()].map((r) => [r.head, r])),
    out: StackRef[] = [],
    seen = new Set<number>()
  const walk = (r: StackRef) => {
    if (seen.has(r.number)) return
    seen.add(r.number)
    out.push(r)
    for (const k of [...refs.values()].filter((x) => x.base === r.head).sort((a, b) => a.number - b.number)) walk(k)
  }
  for (const r of [...refs.values()].filter((x) => !byHead.has(x.base)).sort((a, b) => a.number - b.number)) walk(r)
  for (const r of refs.values()) walk(r)
  return out
}
// across a stack: where its PRs disagree with each other (stackCheck.ts). A PR in no stack has nothing to compare
app.get('/prs/:id/stack-check', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.stack) return c.json({ check: null, checking: false, direction: null })
  return c.json({
    check: (await cachedStackCheck(treeChain(p))) ?? null,
    checking: checkingStack(treeChain(p)),
    direction: directionOf(p) ?? null,
  })
})
app.post('/prs/:id/stack-check', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
  const chain = treeChain(p),
    had = directionOf(p)
  return checkStack(chain, had?.by === 'you' ? had.text : '').then(
    (t) => {
      addSpend(t.costUsd, t.provider, t.tokens)
      // the check's reading becomes the stack's direction unless you wrote one yourself: yours stands until you change it
      if (t.direction && had?.by !== 'you') setDirection(chain, t.direction, 'check')
      save()
      bus.emit('health')
      return c.json({ check: { ...t, stale: false }, direction: directionOf(p) ?? null })
    },
    (e: Error) => c.json({ error: e.message }, 400),
  )
})
// the stack's direction in your own words (none: it is dropped, and the next check writes one again)
app.post('/prs/:id/stack-direction', async (c) => {
  const p = pr(c.req.param('id'))
  const { text, append } = await c.req.json<{ text?: string; append?: string }>()
  if (!p?.stack) return c.json({ error: 'not in a stack' }, 404)
  // append: what you just decided for the stack, kept on top of the direction it had, so no agent of it asks again
  const had = directionOf(p)?.text ?? ''
  const next =
    append !== undefined
      ? [
          had,
          ...String(append)
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !had.includes(l)),
        ]
          .filter(Boolean)
          .join('\n')
      : String(text ?? '')
  setDirection(treeChain(p), next, 'you')
  return c.json({ direction: directionOf(p) ?? null })
})
// what a stack's agents wait on, boiled down to a few decisions and steps (stackPlan.ts); `again`: read afresh
app.post('/stacks/plan', async (c) => {
  const b = await c.req
    .json<{ items?: PlanItem[]; steer?: string; again?: boolean; pr?: string }>()
    .catch(() => ({}) as { items?: PlanItem[]; steer?: string; again?: boolean; pr?: string })
  const items = b.items
  if (
    !Array.isArray(items) ||
    items.length < 2 ||
    items.length > 200 ||
    items.some(
      (x) => typeof x?.id !== 'string' || typeof x.text !== 'string' || !['decide', 'do', 'publish'].includes(x.kind),
    )
  )
    return c.json({ error: 'items: the steps, each with an id, a kind and its text' }, 400)
  const of = b.pr ? pr(b.pr) : undefined
  return planStack(items, String(b.steer ?? '').slice(0, 4000), (of && directionOf(of)?.text) || '', !!b.again).then(
    ({ costUsd, provider, tokens, ...plan }) => {
      if (costUsd) {
        addSpend(costUsd, provider, tokens)
        save()
        bus.emit('health')
      }
      return c.json(plan)
    },
    (e: Error) => c.json({ error: e.message }, 502),
  )
})
app.get('/prs/:id/diff', async (c) => {
  const p = pr(c.req.param('id'))
  const path = c.req.query('path') ?? ''
  const o = p && loadOverlay(p)
  const repo = p && config.repos[p.repo]
  if (p && !checkedOut(p.repo))
    return c.json(
      {
        error: `${p.repo} isn't checked out on this machine: ${heldWhy(p.repo) ?? 'its diff is read where it is'}`,
        code: 'held',
      },
      409,
    )
  if (!o || !repo || !o.facts.changes.some((x) => x.path === path))
    return c.json({ error: 'not a file this PR changes' }, 404)
  const diff = await git(repo, 'diff', '--no-color', '-U3', o.baseSha, o.headSha, '--', path).catch(
    (e: Error) => `could not read the diff: ${e.message}`,
  )
  return c.json({
    diff: diff.length > 60_000 ? diff.slice(0, 60_000) + '\n… (cut: open it on GitHub for the rest)' : diff,
  })
})
// explain a stacked PR with everything below it: the missing or outdated ones first, bottom up (enqueueExplain orders it)
app.post('/prs/:id/explain-stack', (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  enqueueExplain(p)
  return c.json({ ok: true })
})
app.post('/prs/:id/explain-follow', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  const { on } = await c.req.json<{ on?: boolean }>()
  p.explainFollow = on === true
  // switched on behind the latest commit: catch up now
  if (
    p.explainFollow &&
    p.explain &&
    p.explain.headSha !== p.headSha &&
    (p.explain.state === 'done' || p.explain.state === 'failed')
  )
    enqueueExplain(p)
  save()
  bus.emit('change')
  return c.json({ ok: true })
})
app.post('/prs/:id/explain', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  if (!config.repos[p.repo]) return c.json({ error: `no local checkout for ${p.repo} in config.json` }, 400)
  const {
    fresh,
    cancel: stop,
    afterBase,
  } = (await c.req.json().catch(() => ({}))) as { fresh?: boolean; cancel?: boolean; afterBase?: boolean }
  if (stop) {
    cancelExplain(p)
    p.explainAfterBase = false
    save()
    bus.emit('change')
  } else if (afterBase) explainAfterBase(p, true)
  else enqueueExplain(p, !!fresh)
  return c.json({ ok: true })
})

// --- what a finished run waits on, and answering it -------------------------------------------
/** The run's final message: stored since this feature, else the last result in its log. */
// its own answer only: a run that ended with none (stopped, failed before a word) never reads the run before it, whose
// offers came back as if this one had made them
const finalMessage = (job: { summary?: string; startedAt?: string; queuedAt?: string } | undefined, feedId: string) =>
  job?.summary ??
  [...activity(feedId)].reverse().find((a) => a.kind === 'result' && a.at >= (job?.startedAt ?? job?.queuedAt ?? ''))
    ?.text
/** A read may not pay for a model call: when the steps aren't read yet, it says so, and the page asks for them (a POST). */
const ASK = Symbol('ask')
const stepsFor = async (
  holder: { summary?: string; next?: NextSteps; state: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
) => withoutCiWatch((await stepsOf(holder, feedId)) as NextSteps | null)
const stepsKnown = (
  holder: { summary?: string; next?: NextSteps; state: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
) => stepsOf(holder, feedId, false).then((n) => (n === ASK ? ASK : withoutCiWatch(n as NextSteps | null)))
async function stepsOf(
  holder: { summary?: string; next?: NextSteps; state: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
  pay = true,
): Promise<NextSteps | null | typeof ASK> {
  if (!holder || holder.state === 'running' || holder.state === 'queued') return null
  const msg = finalMessage(holder, feedId)
  // the agent's own block, or read before (one saved before checklists: its decisions and moves as one)
  if (msg && holder.next?.for === hashOf(msg))
    return holder.next.steps
      ? holder.next
      : { ...holder.next, steps: toSteps(holder.next.decisions, holder.next.actions) }
  if (!msg || msg.length < 40) return null
  if (!pay) return ASK
  // two reads at once share one call (next.ts): its cost is counted once, by whichever comes back first
  const got = await nextSteps(msg)
  if (holder.next?.for !== got.for) {
    holder.next = got
    if (got.costUsd || got.tokens) addSpend(got.costUsd ?? 0, got.provider, got.tokens)
    save()
  }
  return holder.next
}
// each PR has its own agent: one never changes another PR's branch, it names the work and Concierge hands it over
const OWN_PR =
  'Change only this PR\'s branch. Work that belongs to another of my PRs goes to that PR\'s own agent: offer it as a handover step to that PR ({"act":"handover","to":"#<number>","text":…,"brief":…}) instead of doing it here. Work on someone else\'s PR is never an agent\'s: offer to draft a comment to its author instead. A task I ask you to hand to a ticket\'s agent (or one that belongs to a ticket, not to a PR): write a line HANDOVER <TICKET-ID>: <what to do>, the brief going on over the next lines until a blank one, and Concierge starts that ticket\'s own run with it; never say you can\'t hand over. Work you only suggest handing over is a handover step in your next moves (to: the ticket id, or "new"), so I choose it. Never suggest again a step that was already handed over. '
const REPLY_NOTE =
  '\n\n(Sent from Concierge: this is my answer to your last message. Carry on from where you stopped. ' +
  OWN_PR +
  'Push, post or submit only if I said so above.' +
  MOVES_REMINDER +
  ')'
const AFTER_NOTE =
  '\n\n(Sent from Concierge while you were finishing that run: carry on from where you ended, with this in mind. ' +
  'Push, post or submit only if I said so above.' +
  MOVES_REMINDER +
  ')'
// words for an exec run that was wrapping up: once it ends, its session goes on with them (on a re-read of the run,
// so its cost then is the one carried over)
// byYou: your words (most callers); a wake Concierge delivers (a watch ended, a job) is not. A Go's push order for a ticket
// with no PR yet (goWith) is your click: the run it starts may publish (pushGrant, for that one start)
const pushGrant = new Set<string>()
const continueExec =
  (run: ExecRun, byYou = true) =>
  (t: string): boolean => {
    const r = state.execs[run.id] ?? run
    // another run of its Work is at work by now (its PR's agent, on the same branch): that one is told, and this
    // session is not resumed beside it
    const other = liveFor(`exec:${r.id}`)
    if (
      other &&
      tellLive(
        other,
        `${t}\n\n(Meant for ${r.ids.join(', ')}'s run, which has ended: you are at work on the same piece of work, so it comes to you.)`,
      ) !== 'idle'
    )
      return true
    if (
      enqueueExec(r.ids, r.repo, false, {
        label: 'Your steer',
        prompt: t + AFTER_NOTE,
        resume: r.sessionId,
        said: t,
        costBefore: (r.costBefore ?? 0) + (r.costUsd ?? 0),
        allowedTools: r.allowedTools,
        ...(byYou && { byYou }),
        ...(pushGrant.has(`exec:${r.id}`) && { publish: true }),
      })
    )
      return true
    note(`exec:${r.id}`, {
      at: new Date().toISOString(),
      kind: 'error',
      text: `Your words didn't reach it (the ticket is busy again): ${t.slice(0, 200)}`,
    })
    return false // (a wake is kept and tried again: wakeKey)
  }

// a stack's waiting steps, read together: which are the same action and which can't both happen (stackSteps.ts)
app.post('/stacks/steps-review', async (c) => {
  const { items } = await c.req.json<{ items?: StackItem[] }>().catch(() => ({ items: undefined }))
  if (
    !Array.isArray(items) ||
    items.length > 200 ||
    items.some((x) => typeof x?.id !== 'string' || typeof x.text !== 'string')
  )
    return c.json({ error: 'items: the steps, each with an id and its text' }, 400)
  const r = await reviewStack(
    items.map((x) => ({
      id: x.id,
      pr: Number(x.pr) || 0,
      text: x.text.slice(0, 500),
      kind: String(x.kind ?? 'do'),
      options: Array.isArray(x.options) ? x.options.slice(0, 6).map(String) : undefined,
    })),
  )
  if (r.costUsd || r.tokens) {
    addSpend(r.costUsd, r.provider, r.tokens)
    save()
  }
  return c.json({ duplicates: r.duplicates, conflicts: r.conflicts })
})
/**
 * What a PR or a ticket's run offers you now: the one reading of it. The card shows it and Go runs from it, so a go can
 * only run what was shown (the go endpoints read the agent's raw answer before, past every rule applied here). `turn`
 * names the answer it was made from: a go for another turn is refused with the offer as it is now.
 */
type Offer = { steps: NextSteps | null; turn?: string; gone?: Gone[]; now?: Now; replan?: Replan }
/**
 * The offer as the page and Go read it (offer.ts): the agent's directions checked step by step against the facts as
 * they are now, Concierge's own directions first (a conflict offers the rebase, held fixes offer Publish, an approved
 * ADR offers the build), what no longer applies listed with why, and the one sentence of who has the move. `turn` is
 * the epoch: it changes when a fact an offer can depend on changes, when the agent answers again, and when the
 * directions themselves change (a PR going busy drops a rule), so a Go can only run the card that was on the page.
 */
function factsOn({ p, run }: { p?: Pr; run?: ExecRun }): Facts {
  const own = p
    ? [`pr:${p.id}`, ...(p.stack ?? []).map((x) => `pr:${x.repo}#${x.number}`)]
    : [...run!.prs.map((x) => `pr:${x.repo}#${x.number}`), ...run!.ids.map((id) => `ticket:${id}`)]
  const work = workOfMember(p ? `pr:${p.id}` : (memberOf(`exec:${run!.id}`) ?? `ticket:${run!.ids[0]}`)).members.map(
    (m) => m.key,
  )
  return factsFor([...new Set([...own, ...(work.length <= 12 ? work : [])])])
}
// --- one driver per Work (work.ts driverOf): a ticket's run and each of its PRs kept their own next steps, session and
// conversation, and the two drifted (the ticket still offered its old steps after its PR's agent had moved on; a reply
// on the ticket resumed its session on the PR's branch while the PR's agent worked there). Now one of them holds
// "what's next" for the whole Work: every member's page shows its offer and its now, and sends Go and words to it.
type Driver = { kind: 'pr'; p: Pr } | { kind: 'run'; run: ExecRun }
const driverKey = (d: Driver) => (d.kind === 'pr' ? d.p.id : `exec:${d.run.id}`)
const feedOf = (d: Driver) => (d.kind === 'pr' ? `pr:${d.p.id}` : `exec:${d.run.id}`)
const holderOf = (d: Driver) => (d.kind === 'pr' ? d.p.job : d.run)
const isLive = (d: Driver) => {
  const s = holderOf(d)?.state
  return s === 'running' || s === 'queued'
}
const atOf = (d: Driver): { p?: Pr; run?: ExecRun } => (d.kind === 'pr' ? { p: d.p } : { run: d.run })
/** What a /next, a go and a reply answer with, so a page can say "driven from #12" and knows whether that is itself. */
const driverTag = (d: Driver, self?: string) => ({
  kind: d.kind,
  key: driverKey(d),
  label: d.kind === 'pr' ? `#${d.p.number}` : d.run.role === 'stack' ? 'the stack' : d.run.ids.join(', '),
  self: driverKey(d) === self,
})
const toDriver = (key: string): Driver | undefined => {
  if (key.startsWith('exec:')) {
    const run = state.execs[key.slice(5)]
    return run && { kind: 'run', run }
  }
  if (key.startsWith('ticket:')) {
    const run = latestRun(key.slice(7))
    return run && { kind: 'run', run }
  }
  const p = state.prs[key]
  return p && { kind: 'pr', p }
}
/** The Work member a holder is: a PR; a ticket's run, its first ticket; a stack's run, its bottom PR (its id names it). A side quest is nobody's member. */
function memberOf(key: string): string | undefined {
  if (key.startsWith('ticket:')) return key
  if (!key.startsWith('exec:')) return state.prs[key] ? `pr:${key}` : undefined
  const run = state.execs[key.slice(5)],
    sk = /^STACK-(.+)-(\d+)$/.exec(run?.ids[0] ?? '')
  if (!run?.ids.length || run.role === 'side') return undefined
  if (!sk) return `ticket:${run.ids[0]}`
  const b = Object.values(state.prs).find(
    (x) => !x.closed && x.number === Number(sk[2]) && x.repo.split('/')[1] === sk[1],
  )
  return b && `pr:${b.id}`
}
/** These members' runs as driverOf reads them, keyed as a holder is (a PR's id, exec:<run>): each ticket's newest run, each of your open PRs' job, and with `stacks` a stack's own run (marked: it speaks for every PR of it). */
function runsOver(keys: string[], stacks: boolean): WorkRun[] {
  const by = new Map<string, WorkRun>()
  for (const k of keys) {
    if (k.startsWith('ticket:')) {
      const r = latestRun(k.slice(7))
      if (r && r.role !== 'side' && !by.has(`exec:${r.id}`)) by.set(`exec:${r.id}`, asRun(`exec:${r.id}`, k, r))
    } else {
      const p = state.prs[k.slice(3)]
      if (!p?.mine || p.closed) continue // a PR you review has a reviewer, not a driver of your work
      if (p.job) by.set(p.id, asRun(p.id, k, p.job))
      const sr = stacks && (p.stack?.length ?? 0) > 1 ? driveOf(driveKey(p)) : undefined
      if (sr && !by.has(`exec:${sr.id}`)) by.set(`exec:${sr.id}`, asRun(`exec:${sr.id}`, k, sr, true))
    }
  }
  return [...by.values()]
}
/**
 * The runs of a member's Work that can own what's next. A Work of more than a dozen members has none (as factsOn): a
 * repo without tickets makes every PR of it one Work, and there each PR drives itself.
 */
function workRuns(member: string): WorkRun[] {
  const keys = workOfMember(member).members.map((m) => m.key)
  return keys.length > 12 ? [] : runsOver(keys, true)
}
/**
 * Who drives the Work this PR (its id), run (exec:<id>) or ticket (ticket:<id>) is part of. Itself when its Work has
 * no run at all, when it is a PR that isn't yours or is merged or closed (workEdges leaves those out of a Work: words
 * on one are new work that follows it), or a side quest. And itself while its own run is at work or waits to: words
 * on the page of an agent that is working are for that agent (tickets of one stack built at the same time, each by
 * its own run, are one Work with several runs going: none of them speaks for the others meanwhile).
 */
function driverFor(key: string): Driver | undefined {
  const self = toDriver(key),
    member = memberOf(key)
  if (!member || (self && isLive(self)) || (self?.kind === 'pr' && (!self.p.mine || self.p.closed))) return self
  // its own branch decides: a PR with its tickets' runs, a ticket with its PRs' jobs. A sibling PR of the same Work is
  // another branch with its own agent (words typed on #12 went to #13's), and a stack's run drives its PRs only while
  // it is at work (one that ever ran took every PR's page for good)
  const d = driverOf([
    ...branchRuns(key),
    ...workRuns(member).filter((r) => r.stack && (r.state === 'running' || r.state === 'queued')),
  ])
  return (d && toDriver(d.key)) ?? self
}
/**
 * The runs on this one's branch: a PR's job and its tickets' runs, a ticket's run and its PRs' jobs. Never two PRs or
 * two tickets of a Work (each has its own branch, and a batch builds them at the same time by design), nor a stack's
 * run (stackRunOf holds its PRs already).
 */
function branchRuns(key: string): WorkRun[] {
  const run = key.startsWith('exec:') ? state.execs[key.slice(5)] : undefined
  if (run && (run.role === 'side' || run.role === 'stack')) return []
  const own = run
    ? run.ids.map((id) => `ticket:${id}`)
    : key.startsWith('ticket:')
      ? [key]
      : state.prs[key]?.mine && !state.prs[key].closed
        ? [`pr:${key}`]
        : []
  const other = own[0]?.startsWith('pr:') ? 'ticket:' : 'pr:'
  const runs = runsOver(
    [
      ...new Set([
        ...own,
        ...own.flatMap(workEdges).filter((k) => k.startsWith(other)),
        ...(run?.prs ?? []).map((x) => `pr:${x.repo}#${x.number}`),
      ]),
    ],
    false,
  )
  return run && !runs.some((r) => r.key === key) ? [...runs, asRun(key, own[0], run)] : runs
}
/** A run on this one's branch that is at work now and is not this one (work.ts liveOther): it is told, and this one is not started beside it. */
function liveFor(key: string): Driver | undefined {
  const self = toDriver(key),
    d = liveOther(branchRuns(key), self ? driverKey(self) : '')
  return d && toDriver(d.key)
}
/** Words for a run that is at work: told between its steps, or held for it while it is queued. 'idle': no agent was there to tell. */
function tellLive(d: Driver, text: string): 'now' | 'after' | 'queued' | 'idle' {
  const j = holderOf(d),
    key = driverKey(d)
  if (j?.state === 'queued') {
    holdWords(j, key, text)
    return 'queued'
  }
  return d.kind === 'pr'
    ? tell(key, text, (t) => enqueue(d.p, 'reply', t + REPLY_NOTE, t))
    : tell(key, text, continueExec(d.run))
}
const driverOfferRaw = (d: Driver, pay: boolean) => (d.kind === 'pr' ? prOffer(d.p, pay) : runOffer(d.run, pay))
/**
 * The latest agent's word wins. A PR's or ticket's agent answered, and then the stack's agent worked the same PRs and
 * ended: what the first one proposed was for the stack as it was before (the same fix, the same replies, offered again
 * after they were done, round after round). Its directions go under "No longer applies"; Concierge's own, read from
 * how things are now, stay.
 */
function afterStack(d: Driver, o: Offer | typeof ASK): Offer | typeof ASK {
  if (o === ASK || isLive(d) || (d.kind === 'run' && d.run.role === 'stack')) return o
  const ps =
    d.kind === 'pr'
      ? [d.p]
      : (d.run.prs ?? []).map((x) => state.prs[`${x.repo}#${x.number}`]).filter((x): x is Pr => !!x)
  const sr = ps
    .map((x) => (x.stack && x.stack.length > 1 ? driveOf(driveKey(x)) : undefined))
    .find((r) => r?.state === 'done' && (r.endedAt ?? '') > (holderOf(d)?.endedAt ?? ''))
  const ds = (o.steps as { directions?: Offered[] } | null)?.directions ?? []
  const old = ds.filter((x) => x.by !== 'concierge')
  if (!sr || !old.length) return o
  const kept = ds.filter((x) => x.by === 'concierge')
  const why = `outdated: the stack's agent worked this stack after it was proposed (${new Date(sr.endedAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
  return {
    ...o,
    steps: kept.length ? ({ ...o.steps!, directions: kept } as NextSteps) : null,
    gone: [
      ...(o.gone ?? []),
      ...old.flatMap((x) => x.steps.map((m) => ({ dir: x.title, act: m.act, text: m.text, why }))),
    ],
    now: kept.length
      ? {
          who: 'you',
          state: 'ready',
          line: `Ready for you: ${kept.length} ${kept.length === 1 ? 'way' : 'ways'} forward`,
          tone: 'wait',
        }
      : {
          who: 'nobody',
          state: 'done',
          line: "Nothing waits on you here: the stack's agent took it from there",
          tone: 'ok',
        },
  }
}
/**
 * What your remarks on the cards put into the plan (an answer there said the work should change): one step each, for
 * this work's agent, offered until that agent has run again (it was told, or the work moved on).
 */
function steered(d: Driver, o: Offer | typeof ASK): Offer | typeof ASK {
  if (o === ASK || isLive(d)) return o
  const ps =
    d.kind === 'pr'
      ? [d.p]
      : (d.run.prs ?? []).map((x) => state.prs[`${x.repo}#${x.number}`]).filter((x): x is Pr => !!x)
  const keys = [...ps.map((x) => `pr:${x.id}`), ...(d.kind === 'run' ? d.run.ids.map((id) => `ticket:${id}`) : [])]
  const targets = [
    ...new Set([
      ...keys,
      ...keys
        .map((k) => state.workOf?.[k])
        .filter(Boolean)
        .map((id) => `work:${id}`),
      ...ps.filter((x) => x.stack?.length).map((x) => `stack:${x.repo}#${x.stack![0].number}`),
    ]),
  ]
  const steers = steersOf(targets, holderOf(d)?.endedAt ?? '')
  if (!steers.length) return o
  const had = (o.steps as { directions?: Offered[] } | null)?.directions ?? []
  const mine: Offered[] = steers
    .filter((x) => !had.some((h) => h.steps.some((m) => m.text === x.text)))
    .map((x) => ({
      title: `From your remark: ${x.text.length > 70 ? `${x.text.slice(0, 69)}…` : x.text}`,
      why: `You remarked on "${x.on.slice(0, 120)}", and the answer was that the work should change`,
      by: 'concierge' as const,
      steps: [{ id: `steer-${stepHash(x.text)}`, act: 'agent' as const, need: 'must' as const, text: x.text }],
    }))
  if (!mine.length) return o
  const ds = [...mine, ...had]
  return {
    ...o,
    steps: {
      ...(o.steps ?? { steps: [], decisions: [], actions: [], costUsd: 0 }),
      directions: ds,
    } as unknown as NextSteps,
    now: {
      who: 'you',
      state: 'ready',
      line: `Ready for you: ${ds.length} ${ds.length === 1 ? 'way' : 'ways'} forward`,
      tone: 'wait',
    },
  }
}
const driverOffer = (d: Driver, pay: boolean) => driverOfferRaw(d, pay).then((o) => steered(d, afterStack(d, o)))
/** Words typed on a member that another one drives: shown where they were typed, with where they went. */
function sentOn(feed: string, msg: string, d: Driver) {
  const at = new Date().toISOString()
  note(feed, { at, kind: 'you', text: msg })
  note(feed, {
    at,
    kind: 'event',
    text: `Sent to ${d.kind === 'pr' ? `#${d.p.number}'s agent` : d.run.role === 'stack' ? "the stack's agent" : `${d.run.ids.join(', ')}'s agent`}, which drives this piece of work.`,
  })
  bus.emit('change')
  bus.emit('exec')
}
/** A driver's re-planning as the card says it: about to start, running, or held by the day's cap (with a button). */
const replanOf = (at: { p?: Pr; run?: ExecRun }): Replan | undefined => {
  const j = at.p ? at.p.job : at.run,
    st = (at.p || at.run) && state.replans?.[at.p ? at.p.id : `exec:${at.run!.id}`]
  if (!st?.why) return
  if (st.runAt && (j?.state === 'running' || j?.state === 'queued')) return { state: 'running', why: st.why }
  return st.dueAt
    ? { state: 'due', why: st.why, at: st.dueAt }
    : !st.runAt
      ? { state: 'capped', why: st.why }
      : undefined
}
/** Why a PR's or a run's plan is being read again right now, for its row in the list (it was said only on the opened page). */
function replanningWhy(at: { p?: Pr; run?: ExecRun }) {
  const r = replanOf(at)
  return r?.state === 'running' ? r.why : undefined
}
function shown(o: Offer, at: { p?: Pr; run?: ExecRun }): Offer {
  const { p, run } = at
  if (!p && !run) return o
  const key = p ? p.id : `exec:${run!.id}`
  // the facts read: this PR and its stack, and the rest of its Work when that is a handful (a repo with no tickets
  // makes every PR of it one Work: fifty PRs' rebases are not this page's to offer)
  const facts = factsOn(at),
    sig = sigOf(facts)
  const pk = p ? `pr:${p.id}` : run!.prs.length === 1 ? `pr:${run!.prs[0].repo}#${run!.prs[0].number}` : undefined
  const go = liveGo(key),
    holder = p ? p.job : run
  const idle: Now = { who: 'nobody', state: 'done', line: '', tone: 'idle' }
  const view = offerOf({
    facts,
    sig,
    pr: pk,
    answer: o.steps?.directions?.length ? { id: o.turn ?? '', directions: o.steps.directions } : undefined,
    go,
    now: idle,
  })
  if (p?.closed) view.directions.length = 0 // a merged or closed PR offers nothing, its Work's other PRs' rebases included
  const asks = view.directions.flatMap((d) => d.steps).find((m) => m.act === 'decide' && m.blocking)?.text
  // a Publish under way counts as Concierge running until its last reply is posted: the push's own op ends first, and
  // the replies then go out one by one. The card offered "Publish: … post 5 replies", then 2, then none, each with a Go
  const left = p ? draftsFor(state.replies, p.id).length : 0
  const pub = !!p && (posting.has(p.id) || publishing.has(driveKey(p)))
  const op = p
    ? pub && ops.get(p.id)?.state !== 'running'
      ? {
          action: 'publish',
          label: `Publish${left ? `, ${left} ${left === 1 ? 'reply' : 'replies'} still to post` : ''}`,
          state: 'running' as const,
          at: '',
        }
      : ops.get(p.id)
    : undefined
  if (op?.state === 'running') view.directions = view.directions.filter((d) => d.by !== 'concierge')
  // (what the agent left running waits behind anything Concierge itself offers: a watch for "the push landed" must not
  // lock the Publish that lands it)
  const held = view.directions.some((d) => d.by === 'concierge')
    ? undefined
    : Object.values(state.watches ?? {}).find((w) => w.key === key)
  const now = nowOf({
    run: holder
      ? {
          state: holder.state as 'running',
          phase: (holder as { phase?: string }).phase,
          since: holder.startedAt,
          error: holder.error,
        }
      : { state: 'none' },
    go,
    op: op && { label: op.label, state: op.state, error: op.error },
    waits: held && { what: held.job ? `the job "${held.job.cmd.slice(0, 60)}"` : 'a watch', since: held.at },
    facts,
    pr: pk,
    asks,
    offered: view.directions.length,
    replan: replanOf(at),
  })
  const replan = replanOf(at)
  if (replan) o = { ...o, replan }
  // what Concierge last ran here failed in a way that has a remedy (errors.ts): the remedy is the first thing offered,
  // never the same run again (a .git that can't be written was retried five times as a conflict)
  if (op?.state === 'failed' && op.remedy && p) {
    const r = op.remedy,
      text = r.text
    view.directions.unshift({
      title: text,
      why: `${op.label} failed: ${(op.error ?? '').slice(0, 200)}`,
      by: 'concierge',
      recommended: !view.directions.some((d) => d.recommended),
      steps: [
        {
          act: r.act,
          need: 'must',
          text,
          ...(r.brief && { brief: r.brief }),
          ...(r.action && { action: r.action, pr: p.number }),
          id: stepHash(`remedy:${text}`),
        },
      ],
    })
  }
  if (!view.directions.length && !o.steps) return { ...o, gone: view.gone, now }
  const base: NextSteps = o.steps ?? { steps: [], decisions: [], actions: [], for: 'rules', costUsd: 0 }
  return {
    ...o,
    steps: { ...base, directions: view.directions },
    turn: `${view.epoch}:${stepHash(view.directions.map((d) => d.title + d.steps.map((m) => m.id).join()).join('|'))}`,
    gone: view.gone,
    now,
  }
}
const turnOf = (holder: { startedAt?: string; queuedAt?: string } | undefined, n: NextSteps | null | undefined) =>
  n ? `${holder?.startedAt ?? holder?.queuedAt ?? ''}:${n.for}` : undefined
/** What an agent offers, checked against the PRs as GitHub has them (conds.ts pastBlocked): the card and Go read this. */
const factsChecked = <T extends NextSteps | null | undefined>(n: T, repo?: string, pr?: number): T =>
  n?.directions && repo ? { ...n, directions: pastBlocked(n.directions, (k) => state.prs[`${repo}#${k}`], pr) } : n
async function prOffer(p: Pr | undefined, pay: boolean): Promise<Offer | typeof ASK> {
  {
    // the stack's agent's word on it is its latest state: what it asks is this PR's ask, anything else asks nothing
    if (p?.mine && stackWordHolds(p)) {
      const b = p.byStack!
      const st =
        b.state === 'yours'
          ? ({
              steps: [
                {
                  kind: 'decide',
                  text:
                    (b.note ?? "The stack's agent needs you on this PR").replace(
                      /\s*\(?\b(?:recommended|my pick)\b.*$/is,
                      '',
                    ) ||
                    (b.note ?? ''),
                  why: "The stack's agent asks",
                  blocking: true,
                  options: stackChoices(b.note ?? ''),
                },
              ],
              decisions: [],
              actions: [],
              for: `stack:${b.run}:${b.at}`,
              costUsd: 0,
            } satisfies NextSteps)
          : null
      return shown({ steps: st, turn: st?.for }, { p })
    }
    if (p && answered(p)) return shown({ steps: null }, { p }) // answered with the whole stack: its agent took them up
    const n = pay ? await stepsFor(p?.job, p?.id ?? '') : await stepsKnown(p?.job, p?.id ?? '')
    if (n === ASK) return ASK
    // a step already handed over isn't offered again: the same wording, compared by hash (case, punctuation and spacing
    // aside), so a new suggestion worded the same is recognised and one worded differently is shown
    const gone = new Set((p?.handoffs ?? []).map((h) => stepHash(h.text)))
    const handed = (text: string) => gone.has(stepHash(text))
    // in a stack, pushing, rebasing and restacking are Publish's (it pushes the stack together): an agent's "push X" or
    // "rebase X" isn't put to you. Its marked fixes show in the pipeline as waiting for Publish
    const stacked = !!p?.stack && p.stack.length > 1
    // yours: pushing and posting are Smart publish's, here as in the PR's own view (asksOf): the stack's card and Answer
    // the stack read this, and offered "Post the drafted reply" that the view had dropped
    const m = n && p?.mine ? (p.stack && p.stack.length > 1 ? decisionsOnly(n) : noPublish(n)) : n
    const out = factsChecked(
      withDirections(
        m && (gone.size || stacked)
          ? { ...m, steps: (m.steps ?? []).filter((x) => !handed(x.text) && !(stacked && gitAsk(x.text))) }
          : m,
      ),
      p?.repo,
      p?.number,
    )
    return shown({ steps: out ?? null, turn: turnOf(p?.job, out) }, { p })
  }
}
/**
 * What a member's page shows: its Work's driver's offer, now and go, never a second set of its own (`driver` says
 * whose, and `self` whether that is this page). `ask` stays the page's own URL: asking there asks the driver.
 */
async function nextOf(
  c: Context,
  self: string | undefined,
  ask: string,
  none: () => Promise<Offer | typeof ASK>,
  pay: boolean,
) {
  const d = self ? driverFor(self) : undefined
  try {
    const o = await (d ? driverOffer(d, pay) : none())
    // board: this server takes `board` on words and serves what the agent drew (shared/board.ts): the page sends it only then;
    // 2: it also takes `tour: true` there and serves the answer as a tour
    if (o === ASK) return c.json({ pending: true, ask, board: 2 })
    const key = d && driverKey(d),
      j = d && holderOf(d)
    if (key) await settleGo(key, o.steps?.directions, j?.state === 'done' ? j.endedAt : undefined)
    // publish: the switch, and whether this item's last run could publish (publish.ts), so the page can say so
    return c.json({
      steps: o.steps,
      turn: o.turn,
      gone: o.gone,
      now: o.now,
      replan: o.replan,
      go: key && liveGo(key),
      board: 2,
      ...(d && { driver: driverTag(d, self) }),
      publish: {
        on: publishOn(),
        enforced: gateOn(),
        ...(key && runRight(key) !== undefined && { run: runRight(key) }),
      },
    })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502)
  }
}
const prNext = (pay: boolean) => (c: Context) => {
  const p = pr(c.req.param('id') ?? '')
  return nextOf(c, p?.id, `/prs/${encodeURIComponent(p?.id ?? '')}/next`, () => prOffer(p, pay), pay)
}
// what the agent's last message asks of you. Read: what is known (it is read when a run ends). Not read yet: the page
// is told to ask, and asking (POST) is what may cost a small model call
// go with one of the agent's directions (moves.ts): { dir, ticked, picks, text }
type GoBody = {
  turn?: string
  dir?: number
  direction?: unknown
  ticked?: Record<number, boolean>
  picks?: Record<number, number>
  text?: string
}
const goBody = async (c: Context) => c.req.json<GoBody>().catch(() => ({}) as GoBody)
// a job's output so far, wherever it runs (the go card's terminal): its log here, or the machine it runs on asked
app.get('/jobs/tail', async (c) => {
  const log = c.req.query('log') ?? '',
    on = c.req.query('on')
  const m = on && on !== fleet.machine ? machines.get(on) : undefined
  const tail = m
    ? await call<string>(m.base, machineToken(), 'POST', '/x/job-tail', { log }, 15_000).catch(
        () => `${on} can't be reached`,
      )
    : await jobTail(log)
  return c.json({ tail })
})
// a failed job or watch of a go, run again as it was: its end wakes the agent with the new result
app.post('/go/retry', async (c) => {
  const { key, text } = await c.req.json<{ key?: string; text?: string }>()
  const g = key ? state.goes?.[key] : undefined,
    st = g?.steps.find((x) => x.text === text && x.state === 'failed')
  const run = key?.startsWith('exec:') ? state.execs[key.slice(5)] : undefined,
    p = key && !run ? state.prs[key] : undefined
  const m =
    st?.move ??
    withDirections(run?.next ?? p?.job?.next)
      ?.directions?.flatMap((d) => d.steps)
      .find((x) => x.text === text)
  if (!g || !st || !m || (m.act !== 'job' && m.act !== 'watch'))
    return c.json({ error: 'Nothing to retry: only a failed job or watch runs again' }, 404)
  try {
    startWait(key!, run?.repo ?? p!.repo, p, g, st, m)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
  delete g.woke
  save()
  bus.emit('change')
  void checkWatches()
  return c.json({ go: liveGo(key!) })
})
// a go runs a direction of the offer as it stands (prOffer, runOffer): the one the card showed. For another turn (the
// agent answered since, a head moved): refused, with the offer as it is now, so the card shows that instead of failing
const offered = (o: Offer | typeof ASK, b: GoBody) => {
  // only what the offer holds now is ever run: the card's turn must be this one, and a caller that names none must
  // name the direction by its title (what the page sent was run as it came before, past every check made here)
  const ds = (o === ASK ? null : o.steps)?.directions ?? [],
    title = (b.direction as { title?: unknown } | undefined)?.title
  const d = b.turn
    ? o !== ASK && b.turn === o.turn
      ? ds[Number(b.dir) || 0]
      : undefined
    : ds.find((x) => x.title === title)
  return { d, now: o === ASK ? undefined : o }
}
const GONE = 'That direction is gone: things changed since the card was shown. These are the moves now'
// (from any member's page: the go is its Work's driver's, the card it was shown being that one's offer)
async function goOf(c: Context, self: string | undefined, none: () => Promise<Offer | typeof ASK>) {
  const h = self ? driverFor(self) : undefined,
    b = await goBody(c)
  const { d, now } = offered(await (h ? driverOffer(h, false) : none()), b)
  if (!h || !d)
    return c.json(
      {
        error: GONE,
        steps: now?.steps,
        turn: now?.turn,
        gone: now?.gone,
        now: now?.now,
        ...(h && { driver: driverTag(h, self) }),
      },
      409,
    )
  // answered at once: the go shows its steps starting, and runs on (a publish or a job's start takes seconds)
  const key = driverKey(h)
  void goWith(
    key,
    h.kind === 'pr' ? h.p.repo : h.run.repo,
    h.kind === 'pr' ? h.p : undefined,
    d,
    b.ticked ?? {},
    b.picks ?? {},
    String(b.text ?? '').slice(0, 6000),
  ).catch((e: Error) =>
    note(feedOf(h), { at: new Date().toISOString(), kind: 'error', text: `The go stopped: ${e.message}` }),
  )
  return c.json({ go: liveGo(key), driver: driverTag(h, self) })
}
app.post('/prs/:id/go', (c) => {
  const p = pr(c.req.param('id'))
  return goOf(c, p?.id, () => prOffer(p, false))
})
app.post('/exec/:run/go', (c) => {
  const run = state.execs[c.req.param('run')] as ExecRun | undefined
  return goOf(c, run && `exec:${run.id}`, () => runOffer(run, false))
})
/**
 * The environment changed under an answer: Concierge's own rules already show what they cover (the card is read from
 * the facts); what needs thought runs the agent again with what changed, after a quiet spell, within the day's spend
 * for that PR (replan.ts). New comments on your own PR woke nobody before, and a plan whose steps had all stopped
 * applying stayed on the card until someone asked again.
 * One loop per Work, its driver's: a PR's job, or the ticket's (or the stack's) run that drives it, re-run the way a
 * reply continues it. Before, every PR had its own loop and a ticket's run was never re-run.
 * ponytail: found from your open PRs (a Work with none has no PR fact to change), and the day's spend is kept per
 * driver: a Work whose driver changes starts a new count. Carry it on the Work if that ever lets a cap slip.
 */
async function replanTick(force?: string) {
  const now = new Date(),
    all = (state.replans ??= {})
  const drivers = new Map<string, Driver>()
  for (const p of Object.values(state.prs))
    if (p.mine && !p.closed && !p.dismissed) {
      const d = driverFor(p.id)
      if (d) drivers.set(driverKey(d), d)
    }
  for (const k of Object.keys(all)) if (!drivers.has(k)) delete all[k]
  for (const [key, d] of drivers) {
    const j = holderOf(d),
      st = all[key],
      facts = factsOn(atOf(d)),
      live = isLive(d)
    // its re-plan run ended: what it cost counts against the day
    if (st?.runAt && !live) {
      Object.assign(st, spend(st, j?.endedAt && j.endedAt > st.runAt ? (j.costUsd ?? 0) : 0, now))
      delete st.runAt
      delete st.why
    }
    const before = st?.facts
    if (!before) {
      all[key] = { ...(st ?? { day: '', spent: 0, runs: 0 }), facts }
      continue
    }
    // a head Concierge moved itself (its publish, its rebase) is not news to its agent
    const ours = (k: string) => {
      const op = ops.get(k.replace(/^pr:/, ''))
      return !!op?.endedAt && now.getTime() - Date.parse(op.endedAt) < 10 * 60_000
    }
    const changes = changed(before, facts).filter((c) => !(c.kind === 'push' && (ours(key) || ours(c.key) || live)))
    const o = j?.next ? await driverOffer(d, false).catch(() => undefined) : undefined
    const offer = o && o !== ASK ? o : undefined
    // the member its answer is about: the PR, or the one PR a ticket's run opened (as shown reads it)
    const pk =
      d.kind === 'pr'
        ? `pr:${d.p.id}`
        : d.run.prs.length === 1
          ? `pr:${d.run.prs[0].repo}#${d.run.prs[0].number}`
          : undefined
    const dec = decide({
      changes,
      facts,
      pr: pk,
      answered: !!j?.next,
      mine: true,
      running: live,
      directions: offer?.steps?.directions?.filter((x) => (x as { by?: string }).by !== 'concierge').length ?? 0,
      gone: offer?.gone?.length ?? 0,
      st,
      cap: state.settings.replanCapUsd ?? 3,
      cost: 0.5,
      now,
    })
    const next = (all[key] = { ...dec.st, facts, ...(st?.runAt && { runAt: st.runAt }) })
    if (dec.action === 'tell' && changes.length)
      tell(
        key,
        `Things changed while you work (from Concierge, not the developer): ${dec.why}. Take it into account in what you do and in your closing block.`,
        () => {},
        false,
      )
    if ((due(next, now) || force === key) && !live && next.why) {
      const why = next.why
      delete next.dueAt
      next.runAt = now.toISOString()
      note(feedOf(d), { at: next.runAt, kind: 'event', text: `Re-planning: ${why}` })
      const prompt =
        replanPrompt(
          why.split('; ').map((text) => ({ key: pk ?? memberOf(key) ?? key, kind: 'feedback' as const, text })),
          (offer?.gone ?? []).map((g) => `${g.text}: ${g.why}`),
        ) + MOVES_REMINDER
      if (d.kind === 'pr') enqueue(d.p, 'reply', prompt)
      else {
        // its session goes on as a new run, which is the driver from here: the day's count moves to it
        const run = resumeRun(
          d.run,
          d.run.ids.filter((id) => !ticketBusy(id)),
          prompt,
          { label: 'Re-plan' },
        )
        if (run) {
          all[`exec:${run.id}`] = next
          delete all[key]
        } else {
          delete next.runAt
          next.dueAt = new Date(now.getTime() + 60_000).toISOString()
        } // its ticket is busy elsewhere: tried again in a minute
      }
    }
  }
  save()
  bus.emit('change')
}
every('replan', () => replanTick().catch((e: Error) => console.error('replan', e.message)), 30_000)
// re-plan now, past the day's cap: yours to press when the card says it is held
app.post('/prs/:id/replan', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p?.mine) return c.json({ error: 'Not a PR of yours' }, 404)
  const d = driverFor(p.id),
    key = d ? driverKey(d) : p.id // its Work's driver is the one that re-plans
  const st = state.replans?.[key]
  if (!st?.why) return c.json({ error: 'Nothing changed since the agent last answered' }, 409)
  await replanTick(key)
  return c.json({ ok: true })
})
app.get('/prs/:id/next', prNext(false))
app.post('/prs/:id/next', prNext(true))
// --- a task handed to another agent from a PR's discussion or chat: onto the ticket it names, or a new ticket made in
// the workspace's tracker (Linear for an organization that manages its work there, else the repo's GitHub issues),
// assigned to you; then its own Ship run starts with the brief, and the PR's feed says where it went
const making = new Set<string>() // PRs a handover ticket is being made for now
app.post('/handover/new', async (c) => {
  const { prId, label, brief, ticket } = await c.req.json<{
    prId: string
    label: string
    brief: string
    ticket?: string
  }>()
  const p = pr(prId)
  if (!p || !brief?.trim()) return c.json({ error: 'Say which PR, and what to hand over' }, 400)
  const repo = p.repo,
    title = (label || brief.split('\n')[0]).slice(0, 120)
  const body = `${brief.trim()}\n\nHanded over from ${p.url ?? `${repo}#${p.number}`}.`
  let id = ticket?.trim().toUpperCase()
  // a ticket this PR's handover made in the last day is the one: never a second for it. An agent offered "hand over to a
  // new ticket" again in each answer, reworded, and four Go's made four tickets for one piece of work. What differs goes
  // to that ticket as words; a really separate ticket is yours to make
  let made = !id ? (p.madeTickets ?? []).filter((t) => Date.now() - Date.parse(t.at) < 86_400_000).at(-1) : undefined
  // the one it made is over since (you deleted or cancelled it, or it is done): not that one again, a new ticket
  if (made && (await ticketEnded(made.id))) made = undefined
  if (id && !issueOf(id)) {
    const why = await ticketEnded(id)
    if (why)
      return c.json({ error: `${id} is ${why} in Linear: hand it to a new ticket, as a follow-up of ${id}` }, 400)
  }
  if (made) {
    const busy = ticketBusy(made.id)
    logged(
      p.id,
      `Not a new ticket: this PR's handover already made ${made.id} ("${made.title.slice(0, 80)}"). ${busy ? 'Its run is going, so nothing new was started' : 'The brief went to it'}`,
    )
    if (!busy)
      enqueueExec([made.id], repo, false, {
        label: `Handed over from #${p.number}`,
        prompt: `Handed over again from ${repo}#${p.number}:\n${brief.trim()}`,
      })
    return c.json({ id: made.id, started: false, again: true })
  }
  if (!id && making.has(p.id)) return c.json({ error: 'A ticket is being made for this PR already' }, 409) // two clicks, one ticket
  if (!id) making.add(p.id)
  try {
    if (!id) {
      const org = (await orgs()).find((o) => o.owner === repo.split('/')[0])
      if (org?.tracker === 'linear') {
        const prefix = Object.entries(config.exec.repoByPrefix).find(([, r]) => r === repo)?.[0]
        if (!prefix)
          return c.json({ error: `No Linear team works in ${repo}: give it one under Settings › Workspaces` }, 400)
        // the ticket this PR is for (named in its title or branch): the new one is its follow-up, and takes after it
        // (its team, project, milestone, cycle, parent, priority and labels), with the two linked as related. It was made bare, in the
        // first team mapped to the repo, with nothing saying where it came from but a line of text
        type Main = {
          id: string
          identifier: string
          priority: number
          team: { id: string; key: string }
          project?: { id: string }
          projectMilestone?: { id: string }
          cycle?: { id: string; endsAt: string }
          parent?: { id: string }
          labels: { nodes: { id: string; name: string }[] }
        }
        let main: Main | undefined
        for (const tid of [...new Set(`${p.title} ${p.head}`.toUpperCase().match(TICKET_ID) ?? [])]
          .filter((x) => !issueOf(x))
          .slice(0, 3)) {
          main = await gql<{ issue: Main }>(
            'query($id: String!) { issue(id: $id) { id identifier priority team { id key } project { id } projectMilestone { id } cycle { id endsAt } parent { id } labels { nodes { id name } } } }',
            { id: tid },
          ).then(
            (x) => x.issue,
            () => undefined,
          )
          if (main) break
        }
        const team = main?.team ?? (await linearTeams()).find((t) => t.key === prefix)
        if (!team) return c.json({ error: `Linear has no team ${prefix} your key can see` }, 400)
        // and by what Linear itself has: a ticket handed over from this PR in the last day (made before this rule, or
        // on a state that was lost) is the one. Unreadable: go on and make it
        const since = new Date(Date.now() - 86_400_000).toISOString()
        const seen = p.url
          ? await gql<{ issues: { nodes: { identifier: string; title: string }[] } }>(
              'query($f: IssueFilter) { issues(filter: $f, first: 1, orderBy: createdAt) { nodes { identifier title } } }',
              {
                f: {
                  team: { id: { eq: team.id } },
                  createdAt: { gt: since },
                  description: { contains: `Handed over from ${p.url}` },
                },
              },
            ).then(
              (x) => x.issues.nodes[0],
              () => undefined,
            )
          : undefined
        if (seen) {
          ;(p.madeTickets ??= []).push({ id: seen.identifier, at: new Date().toISOString(), title: seen.title })
          save()
          logged(
            p.id,
            `Not a new ticket: Linear already has ${seen.identifier} ("${seen.title.slice(0, 80)}"), handed over from this PR in the last day`,
          )
          return c.json({ id: seen.identifier, started: false, again: true })
        }
        const me = await gql<{ viewer: { id: string } }>('{ viewer { id } }')
        const make = (i: Record<string, unknown>) =>
          gql<{ issueCreate: { issue: { id: string; identifier: string } } }>(
            'mutation($i: IssueCreateInput!) { issueCreate(input: $i) { issue { id identifier } } }',
            { i },
          ).then((x) => x.issueCreate.issue)
        const plain = {
          teamId: team.id,
          title,
          description: main ? `Follow-up of ${main.identifier}.\n\n${body}` : body,
          assigneeId: me.viewer.id,
        }
        // (labels that say where a ticket stands in its own life, like Refinement, are not the follow-up's)
        const labelIds = (main?.labels.nodes ?? [])
          .filter((l) => !/refine|triage|blocked|needs/i.test(l.name))
          .map((l) => l.id)
        const like = main && {
          ...plain,
          priority: main.priority,
          ...(main.project && { projectId: main.project.id }),
          ...(main.projectMilestone && { projectMilestoneId: main.projectMilestone.id }),
          // its cycle while that still runs, and its parent (a follow-up of a sub-issue is its sibling)
          ...(main.cycle && Date.parse(main.cycle.endsAt) > Date.now() && { cycleId: main.cycle.id }),
          ...(main.parent && { parentId: main.parent.id }),
          ...(labelIds.length && { labelIds }),
        }
        // Linear refusing what it inherits (a milestone of another project, a retired label) must not lose the ticket: then bare
        const made = like
          ? await make(like).catch((e: Error) => {
              logged(
                p.id,
                `The new ticket couldn't take after ${main!.identifier} (${e.message.split('\n')[0].slice(0, 160)}): made without its project and labels`,
              )
              return make(plain)
            })
          : await make(plain)
        id = made.identifier
        if (main)
          await gql('mutation($i: IssueRelationCreateInput!) { issueRelationCreate(input: $i) { success } }', {
            i: { issueId: made.id, relatedIssueId: main.id, type: 'related' },
          }).catch((e: Error) =>
            logged(
              p.id,
              `${id} was made, but couldn't be linked to ${main!.identifier} as related (${e.message.split('\n')[0].slice(0, 160)})`,
            ),
          )
      } else {
        const key =
          [...issueKeys].find(([, r]) => r === repo)?.[0] ?? keyFor(repo, (k) => k in config.exec.repoByPrefix)
        const r = await ghSend<{ number: number }>('POST', `/repos/${repo}/issues`, {
          title,
          body,
          assignees: [await getMe()],
        })
        id = `${key}-${r.number}`
      }
    }
  } catch (e) {
    return c.json({ error: `Couldn't make its ticket: ${(e as Error).message.split('\n')[0]}` }, 502)
  } finally {
    making.delete(p.id)
  }
  if (!ticket) {
    ;(p.madeTickets ??= []).push({ id: id!, at: new Date().toISOString(), title })
    save()
  } // before anything else can fail: it exists now
  if (ticketBusy(id)) {
    logged(p.id, `Handed over to ${id}, which already has a run going: the brief waits for you there`)
    return c.json({ id, started: false })
  }
  const cmd = slot('exec') ? execCommand(slot('exec'), [id]) : ''
  const run = enqueueExec([id], repo, false, {
    label: `Handed over from #${p.number}`,
    prompt: `${cmd}\n\nHanded over from ${repo}#${p.number}, whose discussion decided this:\n${brief.trim()}`.trim(),
  })
  logged(
    p.id,
    run
      ? `Handed over to ${id}: its own run started, and its progress shows on ${id}.\n${brief.trim()}`
      : `Made ${id}, but its run couldn't start: start it from Ship`,
  )
  void pollTickets()
  return c.json({ id, started: !!run })
})

app.post('/prs/:id/reply', async (c) => {
  const p = pr(c.req.param('id'))
  const b = await bodyOf(c, Words)
  if (!b.ok) return b.res
  const { text } = b.body
  const msg = typeof text === 'string' ? text.trim().slice(0, 6000) : ''
  if (!p) return c.json({ error: 'Unknown PR' }, 404)
  if (!msg) return c.json({ error: 'Pick something or write your answer' }, 400)
  rememberSaid(`pr:${p.id}`, msg) // on the member you typed them on, whoever drives
  if (state.driven?.[p.id]) state.driven[p.id].runs = 0 // your words: a driven PR may go on again as far as before
  // said on the Board: the agent may draw its answer there (shared/board.ts); the feed shows your words without the note
  const linked = linkMentions(`pr:${p.id}`, msg, p.repo) + boardHint(b.body.board, msg)
  // one place for words: its Work's driver (itself, mostly). Another PR's agent, or the ticket's or the stack's run
  const d = driverFor(p.id) ?? { kind: 'pr' as const, p }
  if (driverKey(d) === p.id) return c.json({ ...replyPr(p, msg, linked), driver: driverTag(d, p.id) })
  sentOn(`pr:${p.id}`, msg, d)
  const from = `\n\n(Said on #${p.number} "${p.title}", branch ${p.head}: part of the same piece of work, which you drive.)`
  if (d.kind === 'pr') return c.json({ ...replyPr(d.p, msg, linked + from), driver: driverTag(d, p.id) })
  const r = replyRun(d.run, msg + linked + from, msg)
  return c.json({ ...r.body, driver: driverTag(d, p.id) }, r.status)
})
/** Your words to a PR's agent, as its own box sends them: what names another of your PRs goes to that one's agent. */
function replyPr(p: Pr, msg: string, linked: string) {
  if (state.driven?.[p.id]) state.driven[p.id].runs = 0
  // steps that name another open PR of the same repo go to that PR's agent, as a handover with this one's last word
  // only my own PRs have an agent of mine to take work; a review PR's agent reviews, and someone else's branch isn't ours
  const peers = new Map(
    Object.values(state.prs)
      .filter((x) => x.repo === p.repo && !x.closed && x.id !== p.id && x.mine)
      .map((x) => [x.number, x]),
  )
  // a step for a PR that isn't mine (someone else's, or not tracked): no agent can take it, so this agent drafts a
  // comment to that PR's author instead of being told to do it (which it would refuse, and suggest again)
  const route = routeSteps(msg, p.number, new Set(peers.keys()))
  const { there } = route,
    foreign = { here: route.here, there: route.foreign }
  const askAuthor = [...foreign.there].map(
    ([n, lines]) =>
      `For #${n}, which isn't my PR (no agent of mine works on it, and its branch isn't ours): draft a short comment to its author asking for the following, show it to me, and don't post it or change their branch.\n${lines.join('\n')}`,
  )
  const here = [foreign.here, ...askAuthor].filter(Boolean).join('\n\n')
  const record = (to: number, lines: string[]) => {
    p.handoffs = [
      ...(p.handoffs ?? []),
      ...lines.map((l) => ({ to, text: l.replace(/^- /, ''), at: new Date().toISOString() })),
    ].slice(-20)
  }
  for (const [n, lines] of [...there, ...foreign.there]) record(n, lines)
  for (const [n, lines] of there) {
    const t = peers.get(n)!
    const ctx = p.job?.summary
      ? `\n\nWhat the agent on #${p.number} said last, for context:\n${p.job.summary.slice(0, 3000)}`
      : ''
    sendReply(
      t,
      `Handed over from the agent on #${p.number} ("${p.title}"): do these here, on this PR.\n${lines.join('\n')}${ctx}`,
    )
    logged(p.id, `Handed over to #${n}'s agent: ${lines.map((l) => l.replace(/^- /, '')).join('; ')}`)
  }
  // what went over is done here: those steps leave this PR's Next panel (a reply here brings a new list anyway)
  const moved = new Set(
    [...there.values(), ...foreign.there.values()].flat().map((l) => stepHash(l.replace(/^- /, ''))),
  )
  if (moved.size && p.job?.next) {
    const n = p.job.next,
      was = (t?: string) => !!t && moved.has(stepHash(t))
    p.job.next = {
      ...n,
      steps: (n.steps ?? []).filter((x) => !was(x.text)),
      actions: n.actions.filter((x) => !was(x.label) && !was(x.reply)),
    }
    save()
    bus.emit('change')
  }
  if (there.size || foreign.there.size) save()
  const handedOver = [...there.keys()]
  return {
    ok: true,
    handedOver,
    askAuthor: [...foreign.there.keys()],
    sent: here ? sendReply(p, here + linked + handedNote(p)) : undefined,
  }
}
/**
 * Your words for work still in the queue: kept on it (they survive a restart) and shown in its feed now, then told to
 * it between its first steps once it starts; one that is already done by then gets them as a reply, like any run.
 */
function holdWords(holder: { heldWords?: string[] }, key: string, text: string) {
  ;(holder.heldWords ??= []).push(text)
  note(key, { at: new Date().toISOString(), kind: 'you', text })
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: 'It waits in the queue: it reads this the moment it starts.',
  })
  save()
  bus.emit('change')
  bus.emit('exec')
}
function sayHeld(holder: { heldWords?: string[] }, key: string, then: (t: string) => void) {
  const words = holder.heldWords
  if (!words?.length) return
  delete holder.heldWords
  save()
  // the started signal comes just before its agent does: give it a moment to be there to tell
  // its agent already gone by then (it failed at once, or was requeued): the words go the way a reply does, not nowhere
  setTimeout(() => {
    for (const w of words) if (tell(key, w, then, true) === 'idle') then(w)
  }, 1500)
}
bus.on('started', (id: string, job: Job) => {
  const p = state.prs[id]
  if (p) sayHeld(job, id, (t) => enqueue(p, 'reply', t + REPLY_NOTE, t))
})
bus.on('exec-started', (run: ExecRun) => sayHeld(run, `exec:${run.id}`, continueExec(run)))
/** What this PR's agent already sent elsewhere, so it doesn't suggest it again. */
const handedNote = (p: Pr) =>
  p.handoffs?.length
    ? `\n\n(Already handed over, so don't suggest these again: ${p.handoffs
        .slice(-8)
        .map((h) => `#${h.to}: ${h.text}`)
        .join('; ')})`
    : ''
function followUp(p: Pr, msg: string) {
  enqueue(p, 'reply', msg + followUpNote(p), msg)
  if (p.job) {
    p.job.followUp = true
    save()
  }
}
/** Your words to a PR's agent: they start a run, reach the running one between steps, or replace a queued start. */
// one message to a whole stack: each PR's agent gets it in its own conversation, told that it is one of several
export const STACK_MARK = '\n\n(To the whole stack'
// one agent for the whole stack (the drive-stack skill): it works bottom-up through every PR, settles what crosses them,
// restacks and checks again after each, and ends done or with one question. One run instead of a resume per PR's agent
// a PR's agent's questions are answered once the stack was resolved after it finished: the stack's run took them up
// (a new run of the PR's own ends later, and asks anew)
const answeredAt = (p: Pr) => {
  if (!p.job?.endedAt || !p.stack || p.stack.length < 2) return undefined
  const r = driveOf(driveKey(p))
  return r?.queuedAt && r.queuedAt > p.job.endedAt ? r.queuedAt : undefined
}
const answered = (p: Pr) => !!answeredAt(p)
// A stack pass isn't finished while a comment waiting on you has neither a drafted reply nor a skip: the pass is asked
// again for exactly those (twice at most), never you. Before, it said "nothing to change", the comments kept waiting,
// and the PR sat orange ("Nothing new since the last run") until you cleared it by hand
const coverAsked = new Map<string, number>()
bus.on('exec-finished', (run: ExecRun) => {
  if (run.role !== 'stack' || run.state !== 'done' || fleet.elsewhere()) return
  const key = run.ids[0],
    anchor = Object.values(state.prs).find((p) => p.mine && !p.closed && driveKey(p) === key)
  if (!anchor) return
  const replies = Object.values(state.replies ?? {})
  const open = treeChain(anchor)
    .map((s) => state.prs[`${s.repo}#${s.number}`])
    .filter((p): p is Pr => !!p?.mine && !p.closed && !(p.byStack?.run === run.id && p.byStack.state === 'yours'))
    .flatMap((p) =>
      uncovered(
        p.waitingRefs ?? [],
        replies.filter((r) => r.pr === p.id),
        needsNoReply,
      ).map((r) => `- #${p.number}: comment ${r.thread ?? r.db ?? r.id}${r.thread ? ' (its thread)' : ' (on the PR)'}`),
    )
  if (!open.length) {
    coverAsked.delete(key)
    return
  }
  const n = coverAsked.get(key) ?? 0
  if (n >= 2)
    return note(`pr:${anchor.id}`, {
      at: new Date().toISOString(),
      kind: 'error',
      text: `The stack's agent left ${open.length} waiting comment(s) without a reply or a skip, twice: ${open.join(' ').slice(0, 300)}`,
    })
  coverAsked.set(key, n + 1)
  void driveStack(
    anchor,
    `Not finished: these comments wait on the author with neither a drafted reply nor a skip. Read each, fix first where it asks for a change, then give each an entry in deck-replies (a reply, or a skip with why):\n${open.join('\n')}`,
    'Concierge: comments still without a reply',
  )
})
const driveKey = (p: Pr) => {
  const c = treeChain(p)
  return `STACK-${p.repo.split('/')[1]}-${c[0]?.number ?? p.number}`
}
// each stack's latest drive, from one pass over the runs, kept half a second: every PR of the list asks (profiled: a
// scan of every run per PR was the PR list's heaviest part)
let drives: { at: number; n: number; by: Map<string, ExecRun> } | undefined
const driveOf = (key: string) => {
  const n = Object.keys(state.execs).length
  if (!drives || drives.n !== n || Date.now() - drives.at > 500) {
    const by = new Map<string, ExecRun>()
    for (const r of Object.values(state.execs)) {
      const k = r.ids[0]
      if (k?.startsWith('STACK-') && (!by.has(k) || (r.queuedAt ?? '') > (by.get(k)!.queuedAt ?? ''))) by.set(k, r)
    }
    drives = { at: Date.now(), n, by }
  }
  return drives.by.get(key)
}
const execFileP = promisify(execFile)
// the stack's page on GitHub (gh stack links a stack there: /<owner>/<repo>/stack/<number>), found by any of its PRs.
// gh() keeps an ETag, so asking again costs no quota when nothing changed
app.get('/stacks/github', async (c) => {
  const repo = c.req.query('repo') ?? '',
    nums = (c.req.query('prs') ?? '').split(',').map(Number).filter(Boolean)
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !nums.length) return c.json({ error: 'repo and prs are needed' }, 400)
  const all = await gh<{ number: number; open: boolean; pull_requests: { number: number }[] }[]>(
    `/repos/${repo}/stacks`,
  ).catch(() => [])
  const s = all.find((x) => x.open && x.pull_requests.some((p) => nums.includes(p.number)))
  return c.json({ url: s ? `https://github.com/${repo}/stack/${s.number}` : null })
})
app.get('/stacks/drive', (c) => {
  const p = pr(c.req.query('pr') ?? '')
  const r = p && driveOf(driveKey(p))
  return c.json({
    run: r
      ? {
          id: r.id,
          state: r.state,
          summary: r.summary?.slice(-1500),
          costUsd: r.costUsd,
          at: r.endedAt ?? r.startedAt ?? r.queuedAt,
          helpers: kindOf(r.provider ?? 'claude') === 'claude',
        }
      : null,
  })
})
// --- a stack's next moves as one offer (stackOffer.ts): the same answer shape as a PR's /next, so the same card shows it
const stackRead = new Map<string, { sig: string; dirs: Offered[]; reading?: boolean }>()
const stackMembers = (p: Pr) =>
  treeChain(p)
    .map((r) => state.prs[`${r.repo}#${r.number}`])
    .filter((x): x is Pr => !!x && !x.closed && !!x.mine && !x.dismissed)
/** Each PR's own offer as its page shows it (its driver's, when a ticket's or the stack's run drives it). */
async function stackOffers(ps: Pr[]): Promise<StackMember[]> {
  // the stack's own agent offers too (a rebase of the whole stack, what it asks): read with the PRs' offers into the one
  // card, as "pr 0". It had a card and a Go of its own beside the combined one
  const sr = ps[0] && driveOf(driveKey(ps[0]))
  const own = sr
    ? await runOffer(sr, false).then(
        (o) => (o === ASK ? [] : (((o as Offer).steps?.directions ?? []) as Offered[])),
        () => [] as Offered[],
      )
    : []
  const mine: StackMember[] =
    sr && own.length
      ? [
          {
            pr: 0,
            id: `exec:${sr.id}`,
            title: "The stack's own agent (its steps are for the whole stack)",
            directions: own,
          },
        ]
      : []
  return [...mine, ...(await stackOffersOf(ps))]
}
async function stackOffersOf(ps: Pr[]): Promise<StackMember[]> {
  return Promise.all(
    ps.map(async (m) => {
      const d = driverFor(m.id),
        o = await (d ? driverOffer(d, false) : prOffer(m, false)).catch(() => ASK)
      return {
        pr: m.number,
        id: m.id,
        title: m.title,
        directions: o === ASK ? [] : (((o as Offer).steps?.directions ?? []) as Offered[]),
      }
    }),
  )
}
async function stackView(p: Pr) {
  const ps = stackMembers(p),
    key = `stack:${driveKey(p)}`,
    go = liveGo(key) as StackGo | undefined
  // read from the PRs as the app's own sync last brought them from GitHub: nothing is fetched here
  const members = await stackOffers(ps),
    sig = stackSig(members),
    had = stackRead.get(key)
  const offering = members.filter((m) => m.directions.length)
  // read together by the small model only when the PRs' offers changed, and only when there is something to arrange
  // (two PRs offering, or one with several ways); one PR with one way is shown as it is
  // the PRs' offers moved under the plan (GitHub changed, an agent answered): the plan stays, each step a PR no longer
  // offers marked outdated with why, while the model reads the new offers
  const fresh = stackPlain(members),
    old = stackOutdated(members, had?.dirs ?? fresh)
  let dirs = old.dirs.length ? old.dirs : fresh
  const arrange = offering.length > 1 || offering.some((m) => m.directions.length > 1)
  // (not while its plan runs: every step moves the PRs' offers, and the card shows the go, not a new plan)
  const underWay = !!go?.steps.some((x) => x.state === 'running' || x.state === 'held')
  if (had?.sig !== sig && !underWay) {
    stackRead.set(key, { sig, dirs: arrange ? dirs : fresh, reading: arrange })
    if (!arrange) dirs = fresh
    if (arrange)
      void haiku<Combined>(
        stackPrompt(members),
        STACK_SCHEMA,
        STACK_SYSTEM,
        0.05,
        'haiku',
        providerFor('small', p.repo),
      )
        .then(
          ({ out, costUsd, provider, tokens }) => {
            if (costUsd) addSpend(costUsd, provider, tokens)
            const built = stackBuild(members, out)
            if (stackRead.get(key)?.sig === sig) stackRead.set(key, { sig, dirs: built.length ? built : fresh })
          },
          () => {
            if (stackRead.get(key)?.sig === sig) stackRead.set(key, { sig, dirs: fresh })
          },
        )
        .finally(() => {
          save()
          bus.emit('change')
        })
  }
  const reading = !underWay && !!stackRead.get(key)?.reading
  const running = underWay,
    done = go?.steps.filter((x) => x.state === 'done').length ?? 0
  const working = ps.filter((m) => m.job?.state === 'running' || m.job?.state === 'queued')
  if (running) dirs = dirs.filter((d) => d.title === go!.dir)
  const now: Now = running
    ? {
        who: 'concierge',
        state: 'running',
        line: `Concierge runs the stack's plan: ${done} of ${go!.steps.length} steps done`,
        since: go!.at,
        stop: false,
        tone: 'run',
      }
    : reading
      ? {
          who: 'concierge',
          state: 'replanning',
          line: `Reading the next moves of ${offering.filter((m) => m.pr).length} PRs together`,
          stop: false,
          tone: 'run',
        }
      : dirs.length
        ? {
            who: 'you',
            state: 'ready',
            line: `Ready for you: ${dirs.length} ${dirs.length === 1 ? 'way' : 'ways'} forward`,
            tone: 'wait',
          }
        : working.length
          ? {
              who: 'agent',
              state: 'working',
              line: `${working.length === 1 ? `#${working[0].number}'s agent is` : `${working.length} agents are`} working`,
              stop: false,
              tone: 'run',
            }
          : { who: 'nobody', state: 'done', line: 'Nothing waits on you here', tone: 'ok' }
  const steps: NextSteps | null = dirs.length
    ? ({ steps: [], decisions: [], actions: [], for: 'stack', costUsd: 0, directions: dirs } as unknown as NextSteps)
    : null
  return {
    members,
    key,
    view: {
      steps,
      turn: stepHash(sig + dirs.map((d) => d.title + d.steps.map((m) => m.text).join()).join('|')),
      gone: old.gone,
      now,
      go,
      ...(reading && {
        replan: {
          state: 'running' as const,
          why: `reading the next moves of ${offering.filter((m) => m.pr).length} PRs together`,
        },
      }),
    },
  }
}
app.get('/stacks/:id/next', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'Unknown pull request' }, 404)
  return c.json((await stackView(p)).view)
})
/** Go with one of the stack's directions: each step runs its PR steps on their own PRs, in the order the plan gives. */
app.post('/stacks/:id/go', async (c) => {
  const p = pr(c.req.param('id')),
    b = await goBody(c)
  if (!p) return c.json({ error: 'Unknown pull request' }, 404)
  const { members, key, view } = await stackView(p)
  const want = (b.direction as { title?: string } | undefined)?.title
  const d = view.steps?.directions?.find((x) => x.title === want) as
    (Omit<Offered, 'steps'> & { steps: StackStep[] }) | undefined
  if (!d || b.turn !== view.turn || view.go?.steps.some((x) => x.state === 'running' || x.state === 'held'))
    return c.json({ error: GONE, ...view }, 409)
  const kept = d.steps.map((m, i) => ({ m, i })).filter(({ m, i }) => m.need === 'must' || (b.ticked?.[i] ?? true))
  const at = new Map(kept.map(({ i }, n) => [i, n]))
  const g: StackGo = {
    id: randomUUID().slice(0, 8),
    dir: d.title,
    at: new Date().toISOString(),
    anchor: p.id,
    results: [],
    steps: kept.map(({ m, i }) => {
      const moves = stackMoves(members, m.from)
      return {
        i,
        act: m.act,
        text: m.text,
        state: 'held' as const,
        waits: (m.waits ?? []).map((j) => at.get(j)).filter((j): j is number => j !== undefined),
        moves,
        own: !moves.length,
      }
    }),
  }
  ;(state.goes ??= {})[key] = g as unknown as Go
  note(`pr:${p.id}`, {
    at: g.at,
    kind: 'event',
    text: `You chose for the stack: ${d.title} (${g.steps.length} step${g.steps.length === 1 ? '' : 's'}).`,
  })
  save()
  bus.emit('change')
  void stackAdvance()
  return c.json({ go: liveGo(key) })
})
/**
 * A stack go, moved on: steps whose turn has come start (each PR's moves as one go on that PR, by the road a Go pressed
 * there takes; a step of the plan's own as words to the stack's agent), and a running step ends when every PR it went
 * to has nothing of it left running. One pass at a time; called on a Go and every few seconds while one runs.
 */
let stackAdvancing = false
async function stackAdvance() {
  if (stackAdvancing) return
  stackAdvancing = true
  try {
    for (const [key, raw] of Object.entries(state.goes ?? {})) {
      if (!key.startsWith('stack:')) continue
      const g = raw as unknown as StackGo,
        anchor = state.prs[g.anchor]
      if (!g.steps.some((x) => x.state === 'running' || x.state === 'held')) continue
      let changed = false
      // what runs: has it ended on every PR it went to?
      for (const st of g.steps.filter((x) => x.state === 'running')) {
        if (st.own) {
          if (!anchor || !ticketBusy(driveKey(anchor))) {
            st.state = 'done'
            changed = true
          }
          continue
        }
        const ends = Object.entries(st.went ?? {}).map(([k, id]) => {
          const pg = state.goes?.[k],
            p = state.prs[k],
            xr = k.startsWith('exec:') ? state.execs[k.slice(5)] : undefined,
            d = xr ? undefined : driverFor(p?.id ?? k)
          if (!pg || pg.id !== id) return 'done' // another go took its place there: no longer this step's
          // Publish found nothing of its own to push or post: the step before did it already (its agent pushed, or a
          // stack's one Publish took it along). Done, not a failure that takes the rest of the plan down with it
          const bad = pg.steps.find(
            (x) =>
              x.state === 'failed' &&
              !/nothing is ready|nothing to (publish|land)|run revise before publishing/i.test(x.note ?? ''),
          )
          if (bad) return bad.note ?? 'failed'
          if (pg.steps.some((x) => x.state === 'failed')) return 'done'
          const busy =
            pg.steps.some((x) => x.state === 'started' || x.state === 'running') ||
            Object.values(state.watches ?? {}).some((w) => w.key === k && w.group === pg.id) ||
            (d ? isLive(d) : false) ||
            xr?.state === 'running' ||
            xr?.state === 'queued' ||
            (p ? ops.get(p.id)?.state === 'running' || posting.has(p.id) : false)
          return busy ? 'busy' : 'done'
        })
        if (ends.includes('busy')) continue
        const why = ends.find((x) => x !== 'done')
        Object.assign(st, why ? { state: 'failed', note: String(why).slice(0, 300) } : { state: 'done' })
        changed = true
      }
      // (a failure runs down the whole chain at once: what waited on a step that just failed for that fails too)
      let { start, fail } = startable(g)
      while (fail.length) {
        for (const n of fail) {
          Object.assign(g.steps[n], { state: 'failed', note: 'not run: a step it comes after failed' })
          changed = true
        }
        ;({ start, fail } = startable(g))
      }
      // the plan's own steps go to the stack's agent in one message
      const own = start.filter((n) => g.steps[n].own)
      if (own.length) {
        const r = anchor
          ? await driveStack(anchor, own.map((n) => `- ${g.steps[n].text}`).join('\n')).catch((e: Error) => ({
              status: 400 as const,
              body: { error: e.message },
            }))
          : { status: 400 as const, body: { error: 'the stack is gone' } }
        for (const n of own)
          Object.assign(
            g.steps[n],
            r.status === 200
              ? { state: 'running' }
              : { state: 'failed', note: String(r.body.error ?? 'the stack agent could not start').slice(0, 300) },
          )
        changed = true
      }
      for (const n of start.filter((x) => !g.steps[x].own)) {
        const st = g.steps[n],
          by = new Map<string, NonNullable<typeof st.moves>[number]['m'][]>()
        // a rebase with a Publish still to come in the plan is made here and not pushed: pushing it moved every PR's head,
        // and the plan's other steps (made for the PRs as they were) no longer applied
        const hold = g.steps.some(
          (x, j) => j !== n && x.state === 'held' && x.moves?.some((y) => y.m.act === 'publish'),
        )
        for (const x of st.moves ?? [])
          by.set(x.pr, [
            ...(by.get(x.pr) ?? []),
            x.m.act === 'action' && x.m.action === 'smart-rebase' && hold ? { ...x.m, hold: true } : x.m,
          ])
        st.went = {}
        st.state = 'running'
        changed = true
        for (const [id, moves] of by) {
          if (id.startsWith('exec:')) {
            // the stack's own agent's step: a go on its run
            const run = state.execs[id.slice(5)]
            try {
              if (!run) throw new Error("the stack's run is gone")
              st.went[id] = (
                await goWith(
                  id,
                  run.repo,
                  undefined,
                  { title: g.dir, steps: moves.map((m) => ({ ...m, need: 'must' as const })) },
                  {},
                  {},
                  '',
                )
              ).id
            } catch (e) {
              Object.assign(st, { state: 'failed', note: (e as Error).message.slice(0, 300) })
              break
            }
            continue
          }
          const p = state.prs[id],
            d = p && driverFor(p.id)
          if (!p || !d) {
            Object.assign(st, { state: 'failed', note: `#${id.split('#')[1]} is no longer open` })
            break
          }
          const k = driverKey(d)
          try {
            st.went[k] = (
              await goWith(
                k,
                p.repo,
                d.kind === 'pr' ? d.p : undefined,
                { title: g.dir, steps: moves.map((m) => ({ ...m, need: 'must' as const })) },
                {},
                {},
                '',
              )
            ).id
          } catch (e) {
            const why = (e as Error).message
            // a stack publishes as one: the step before is still pushing (wait for it), or it took this step's part with it
            if (/(landing|publishing) already/i.test(why)) Object.assign(st, { state: 'held', went: undefined })
            else if (/nothing is ready|nothing to (publish|land)/i.test(why)) continue
            else Object.assign(st, { state: 'failed', note: why.slice(0, 300) })
            break
          }
        }
      }
      if (changed) {
        save()
        bus.emit('change')
      }
    }
  } finally {
    stackAdvancing = false
  }
}
every('stack advance', () => stackAdvance().catch(() => {}), 5000)

app.post('/stacks/drive', async (c) => {
  const b = await c.req
    .json<{ pr?: string; text?: string; push?: boolean }>()
    .catch(() => ({}) as { pr?: string; text?: string; push?: boolean })
  const p = b.pr ? pr(b.pr) : undefined
  if (!p || !config.repos[p.repo])
    return c.json({ error: 'Unknown pull request, or no local checkout for its repository' }, 400)
  const r = await driveStack(p, b.text)
  return c.json(r.body, r.status)
})
// ponytail: once, for states saved before POST_REFUSED: a reply GitHub refused isn't a failed check
for (const p of Object.values(state.prs))
  if (p.byStack?.state === 'check-failed' && POST_REFUSED.test(p.byStack.note ?? '')) p.byStack.state = 'checked'
const AUTO_GO_ON = 'Go on: the last run ended before it finished'
async function driveStack(
  p: Pr,
  text?: string,
  said?: string,
): Promise<{ status: 200 | 400 | 409; body: Record<string, unknown> }> {
  const res = (body: Record<string, unknown>, status: 200 | 400 | 409 = 200) => ({ body, status })
  const key = driveKey(p)
  // a run going: your words steer it (between its steps; a queued one reads them as it starts), never refused. It is
  // told which PRs have their own agent working right now, so it leaves those to them instead of doing the work twice
  if (ticketBusy(key)) {
    const words = String(text ?? '')
        .trim()
        .slice(0, 12_000),
      r = driveOf(key)
    if (!words || !r)
      return res({ error: 'The stack already has a run going: it reads new words once it ends', code: 'busy' }, 409)
    rememberSaid(`pr:${p.id}`, words)
    const busyPrs = treeChain(p)
      .map((x) => state.prs[`${x.repo}#${x.number}`])
      .filter((x): x is Pr => !!x && busyPr(x))
      .map((x) => `#${x.number}`)
    const msg = `${words}\n\n(Sent while you run. ${busyPrs.length ? `PRs whose own agent is working right now: ${busyPrs.join(', ')}. Don't redo what they are doing, and don't push to their branches until they end: fold this in for the others, and for those say what you left them.` : 'No PR agent in the stack is working right now.'} Finish what you are in the middle of first, then take this in.)`
    if (r.state === 'queued') {
      holdWords(r, `exec:${r.id}`, msg)
      return res({ ok: true, sent: 'queued' })
    }
    const sent = tell(`exec:${r.id}`, msg, continueExec(r))
    if (sent !== 'idle') return res({ ok: true, sent, busy: busyPrs })
  }
  if (text?.trim()) rememberSaid(`pr:${p.id}`, text)
  const chain = treeChain(p),
    dir = directionOf(p)?.text,
    check = await cachedStackCheck(chain)
  // the same click brings what the old process left onto this one: cut patches rebuilt (a failed one waits for Publish
  // again), "nothing new" no longer parks a PR (the pass covers each waiting comment instead), and the prompt asks for
  // the replies earlier runs drafted but never posted, into deck-replies
  const ids = new Set(chain.map((s) => `${s.repo}#${s.number}`))
  for (const f of Object.values(state.fixes ?? {}).filter(
    (x) => ids.has(x.pr) && (x.state === 'pending' || x.state === 'failed'),
  ))
    await repair(config.repos[p.repo], f).catch(() => false)
  for (const id of ids) if (state.prs[id]?.settledIds) delete state.prs[id].settledIds
  save()
  const lines = chain.map((s, i) => {
    const t = state.prs[`${s.repo}#${s.number}`]
    return `${i + 1}. #${s.number} "${s.title}" branch ${t?.head ?? '?'} into ${s.base}${t?.mine ? '' : " (not the person's: never change it)"}`
  })
  const parts = chain.map((s, i) => partOf(s, i, state.prs[`${s.repo}#${s.number}`]).text)
  const words = String(text ?? '')
    .trim()
    .slice(0, 12_000)
  const prompt = [
    `Use the drive-stack skill. The stack in ${p.repo}, bottom first:\n${lines.join('\n')}`,
    dir && `The direction the stack follows:\n${dir}`,
    words && `What the person says now (their answers and steer; it wins over the PRs' own notes):\n${words}`,
    driveOf(key)?.summary &&
      `The last stack run ended with this (continue from its worktree and branches; don't redo what it did):\n${driveOf(key)!.summary!.slice(-6000)}`,
    // stopped before it ended: this run goes on in its session (enqueueExec resumes the stack's last one), so it picks up its helpers
    driveOf(key) &&
      STOPPED.has(driveOf(key)!.state) &&
      `Your last run on this stack was stopped before it finished; this is the same conversation. ${SUBAGENTS_RESUME}`,
    check?.issues.length
      ? `The agreement check found (it may be out of date: verify against the branches):\n${check.issues.map((x) => `- ${x.title} (${x.prs.map((n) => `#${n}`).join(', ')}): ${x.why} Fix: ${x.fix}`).join('\n')}`
      : '',
    `What each PR's own agent last found and left open:\n${parts.join('\n\n')}`,
    // the Work's memory: what was said and decided on any of its parts (tickets included) holds for the whole stack
    (() => {
      const { w, members } = workOfMember(`pr:${p.id}`)
      return workBrief(w, members, `pr:${p.id}`).trim()
    })(),
    `Never push, rebase, restack or force-push the PRs' branches: a stack is pushed together, when the person presses Publish, bottom first in one push (a push to a PR branch is refused). For each PR: take a worktree with \`wt=$(concierge-wt origin/<its branch>)\` (a reused one, packages already installed; never \`git worktree add\`), commit its fixes on top, then mark them for Publish with \`git update-ref refs/concierge/fix/<its branch> HEAD\` (every worktree of the clone sees it; move it after each new commit), then \`concierge-wt done "$wt"\`. Never make a new branch for fixes. Never post replies, comments or reviews on GitHub in this run: draft every reply in your report and list them in the deck-replies block (below): Concierge posts them, paced (a burst of posts gets refused by GitHub as abuse, HTTP 422). A reply not posted is never a failed check. Never ask the person to publish: Publish is their button, always offered; when only Publish is left, end with \`STACK done\`. After that line, close with your next moves (the deck-next directions in your instructions): what the stack needs next, each a step from the set (the stack's Smart publish is a publish step; link-stack, smart-rebase and straighten-stack are action steps for the whole stack; a PR beside the line, two on one base, is straighten-stack, never a publish); a question for the person is a decide step in them, never only prose. You drive every PR of this stack: an item that says to hand something to #N's agent, or to ask the #N agent, is yours (do it, or give it to your subagent for #N), never a HANDOVER line, and never "not worked in this run". New work I ask for that isn't a fix of these PRs (a feature to build, new branches) is never \`nothing to change\` and never refused: hand it over, one line per ticket, \`HANDOVER <TICKET-ID>: <the brief>\` (the brief on the next lines until a blank one), in build order, and Concierge starts one run for them once this one ends, a later ticket stacked on an earlier one's branch. Every PR with an item gets worked before you end. Git's way here is always a rebase, never a merge commit, and how branches move is Publish's (gh stack's restack): never ask the person how to push, merge or rebase. Fan out: one subagent per PR that has work, all at once, up to 20 (Claude Code refuses more); start the next as one ends. Don't do PRs one after another when they can go side by side. Never sleep, poll or start a background command to wait for helpers: each one's report comes to you by itself, so end your turn and you are woken when one does. While helpers work, don't answer each of their reports with a status line ("Waiting on 3 agents"): say something only when a PR is finished or something needs the person. To check a fix compiles, typecheck only what it touches (\`NX_CACHE_DIRECTORY=$(git rev-parse --git-common-dir)/concierge-nx-cache npx nx affected -t typecheck --base=origin/<its branch> --head=HEAD\`), never the whole repo. Check in parallel, never one after another: as a PR's helper marks its fixes, start a checker helper for that PR (fresh eyes, read-only: every item and open thread for the PR is answered by the marked commits, and the narrow typecheck passes); checkers run side by side with the fixers, and a failed check goes back to a fixer for that PR, then is checked again. Say how each PR stands the moment it changes, on a line of its own, exactly one of: \`PR #<n>: working\`, \`PR #<n>: marked <sha>\`, \`PR #<n>: checked <sha>\`, \`PR #<n>: check failed: <why>\`, \`PR #<n>: nothing to change\`, \`PR #<n>: needs you: <the question>? (a) <option>, or (b) <option>. My pick: <option>\`. Concierge writes each into that PR's own state, so the PR shows where it stands. Your final message repeats each PR's last line. ${REPLIES_NOTE}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  const run = enqueueExec([key], p.repo, false, {
    label: 'Resolve stack',
    prompt,
    said: said ?? (words || 'Resolve the stack'),
    role: 'stack',
    ...(said === undefined && { byYou: true }),
  })
  return run
    ? res({ ok: true, run: { id: run.id, state: run.state } })
    : res({ error: 'Could not start the stack run' }, 400)
}
/**
 * Your words on a PR that is merged or closed: there is no branch to change any more, so they are new work that follows
 * it, from the latest of its base on a new branch, opened as a new PR (which Concierge then tracks like any of yours).
 * Before, they were queued and then cancelled with the closed PR's other runs, with nothing said.
 */
const followUpNote = (p: Pr) =>
  `\n\n(Sent from Concierge about ${p.mine ? 'my' : 'a'} pull request ${p.url}: "${p.title}". It is ${p.merged ? `merged into ${p.base}` : 'closed without being merged'}, so its branch is done: ` +
  `this is new work that follows it. Read #${p.number} with gh for what it did. Start from the latest ${p.base} on a new branch (a short name for this work), ` +
  `do it there, and open a new pull request into ${p.base} whose description says it follows #${p.number}. Don't change #${p.number} or its branch. ` +
  'If what I asked needs a decision from me first, ask me before you change anything. Push and open the PR only once the work is done and checked.)'
// the stack's own run, while it works or waits to: the one driver of its PRs (CLAUDE.md "One driver per stack")
const stackRunOf = (p: Pr) => {
  if (!p.mine || (p.stack?.length ?? 0) < 2) return
  const r = driveOf(driveKey(p))
  return r && (r.state === 'running' || r.state === 'queued') ? r : undefined
}
/** A run of this PR's Work (its ticket's) that is at work or waits to, when the PR's own job is not the one driving. */
const workRunOf = (p: Pr) => {
  const d = p.mine ? liveFor(p.id) : undefined
  return d?.kind === 'run' ? d.run : undefined
}
// (a queued PR run waits for the ticket's run only while that one is really running: two queued ones never hold each other)
setStackHolds((p) =>
  p && stackRunOf(p)
    ? `the stack's agent is working this stack: your words for #${p.number} went to it, and this run waits until it ends`
    : p && p.job?.state === 'queued' && workRunOf(p)?.state === 'running'
      ? `its ticket's run is working on this branch: this run waits until it ends`
      : undefined,
)
function sendReply(p: Pr, msg: string): string | undefined {
  // a stack its own agent drives now: words for one of its PRs go to that agent, not to a run of the PR's own (unless
  // one is already going: it is never stopped, it reads them between steps)
  // the same for the ticket's run while it works (its branch is this PR's): no PR run is started beside it
  const sr = !p.closed && p.job?.state !== 'running' ? (stackRunOf(p) ?? workRunOf(p)) : undefined
  if (sr) {
    rememberSaid(`pr:${p.id}`, msg)
    const about = `About #${p.number} (${p.head}), from the person: ${msg}`
    if (sr.state === 'queued') {
      holdWords(sr, `exec:${sr.id}`, about)
      return 'queued'
    }
    const sent = tell(`exec:${sr.id}`, about, continueExec(sr))
    if (sent !== 'idle') return sent
  }
  if (p.closed) {
    // what tickets handed over to it left open was about this PR (its builds, its merge): done with it, not carried on
    carriedTo(p, true)
    if (p.job?.state === 'running') {
      const sent = tell(p.id, msg, (t) => followUp(p, t))
      if (sent !== 'idle') return sent
    }
    if (p.job?.state === 'queued') {
      holdWords(p.job, p.id, msg)
      return 'queued'
    }
    followUp(p, msg)
    return 'started'
  }
  msg += carriedTo(p) // what a ticket that handed over to this PR left open, once
  // no run has worked on it yet: your words start one
  if (!p.job?.sessionId) {
    enqueue(
      p,
      'reply',
      `${msg}\n\n(Sent from Concierge about ${p.mine ? 'my' : 'a'} pull request ${p.url}: "${p.title}", branch ${p.head} into ${p.base}. ` +
        'Read it with gh and the checkout here before acting. ' +
        OWN_PR +
        'Push, post or submit only if I said so above.)',
      msg,
    )
    return 'started'
  }
  // a running agent is never stopped: it reads your words between steps, or gets them the moment it ends
  if (p.job.state === 'running') {
    const sent = tell(p.id, msg, (t) => enqueue(p, 'reply', t + REPLY_NOTE, t))
    if (sent !== 'idle') return sent
  }
  // not started yet: your words wait with it, and it reads them the moment it starts
  if (p.job.state === 'queued') {
    holdWords(p.job, p.id, msg)
    return 'queued'
  }
  enqueue(p, 'reply', msg + REPLY_NOTE, msg)
  return 'started'
}
async function runOffer(run: ExecRun | undefined, pay: boolean): Promise<Offer | typeof ASK> {
  // (a run whose PR's agent has taken over is no longer the Work's driver: the pages read that agent's offer through
  // driverFor, so nothing here turns this run's steps into handovers any more)
  const n = pay ? await stepsFor(run, `exec:${run?.id}`) : await stepsKnown(run, `exec:${run?.id}`)
  if (n === ASK) return ASK
  const out = factsChecked(withDirections(n), run?.prs[0]?.repo)
  return shown({ steps: out ?? null, turn: turnOf(run, out) }, { run })
}
const runNext = (pay: boolean) => (c: Context) => {
  const run = state.execs[c.req.param('run') ?? ''] as ExecRun | undefined
  return nextOf(c, run && `exec:${run.id}`, `/exec/${run?.id}/next`, () => runOffer(run, pay), pay)
}
app.get('/exec/:run/next', runNext(false))
app.post('/exec/:run/next', runNext(true))
app.post('/exec/:run/reply', async (c) => {
  const run = state.execs[c.req.param('run')]
  const b = await bodyOf(c, Words)
  if (!b.ok) return b.res
  const { text } = b.body
  const msg = typeof text === 'string' ? text.trim().slice(0, 6000) : ''
  if (!run) return c.json({ error: 'Unknown run' }, 404)
  if (!msg) return c.json({ error: 'Pick something or write your answer' }, 400)
  for (const id of run.ids)
    if (execBoard.tickets.some((t) => t.id === id)) {
      rememberSaid(`ticket:${id}`, msg)
      linkMentions(`ticket:${id}`, msg, run.repo)
      break
    }
  // one place for words: its Work's driver. A ticket whose PR's agent has taken over is not refused any more ("handed
  // over", a 409): its words go to that agent, and an older run's to the ticket's newest
  const self = `exec:${run.id}`,
    d = driverFor(self) ?? { kind: 'run' as const, run }
  if (driverKey(d) !== self) sentOn(self, msg, d)
  const hint = boardHint(b.body.board, msg) // said on the Board (shared/board.ts)
  if (d.kind === 'pr')
    return c.json({
      ...replyPr(
        d.p,
        msg,
        `\n\n(Said on ${run.ids.join(', ')}, the ticket this pull request is for: one piece of work, which you drive.)${hint}`,
      ),
      driver: driverTag(d, self),
    })
  const r = replyRun(d.run, msg + hint, msg)
  return c.json({ ...r.body, driver: driverTag(d, self) }, r.status)
})
/** Your words to a ticket's (or a stack's) run, as its own box sends them: told while it works, else its session goes on with them. */
function replyRun(run: ExecRun, msg: string, said = msg): { status: 200 | 400; body: Record<string, unknown> } {
  const res = (body: Record<string, unknown>, status: 200 | 400 = 200) => ({ body, status })
  // still at it: a running one reads your words between steps; a queued one, the moment it starts
  if (run.state === 'queued') {
    holdWords(run, `exec:${run.id}`, msg)
    return res({ ok: true, sent: 'queued' })
  }
  if (run.state === 'running') {
    const sent = tell(`exec:${run.id}`, msg, continueExec(run))
    if (sent !== 'idle') return res({ ok: true, sent })
  }
  // a ticket of this run that another run works on now: your words reach that run between its steps, and this one
  // leaves it alone, instead of the whole reply being refused
  const busy = run.ids.filter(ticketBusy),
    free = run.ids.filter((id) => !busy.includes(id))
  for (const id of busy) {
    const other = Object.values(state.execs).find(
      (r) => (r.state === 'running' || r.state === 'queued') && r.ids.includes(id),
    )
    if (other)
      tell(
        `exec:${other.id}`,
        `My answer, given on an earlier run that also held ${id} (what concerns ${id} is yours):\n${msg}`,
        continueExec(other),
      )
  }
  if (!free.length) return res({ ok: true, passedTo: busy })
  const elsewhere = busy.length
    ? `\n\n(${busy.join(', ')} ${busy.length === 1 ? 'is' : 'are'} being worked on by another run right now, which got this answer too: leave ${busy.length === 1 ? 'it' : 'them'} alone here.)`
    : ''
  const next = resumeRun(run, free, msg + elsewhere + REPLY_NOTE, { label: 'Your reply', said })
  return next ? res({ run: next, passedTo: busy }) : res({ error: 'Could not resume the session' }, 400)
}
/** A run's session goes on with a message, as a new run of its tickets: a reply of yours, or a re-plan (replanTick). */
const resumeRun = (run: ExecRun, ids: string[], prompt: string, o: { label: string; said?: string }) =>
  enqueueExec(ids, run.repo, false, {
    ...o,
    prompt,
    resume: run.sessionId,
    costBefore: (run.costBefore ?? 0) + (run.costUsd ?? 0),
    batch: run.batch,
    role: run.role, // a reply to a prep or a stacked ticket still moves its batch on
  })

// where words on a handed ticket would go, before they are sent: shown with a one-click override (handover.ts)
app.post('/exec/tickets/:id/route', async (c) => {
  const t = ticketViews().find((x) => x.id === c.req.param('id'))
  const { text } = (await c.req.json().catch(() => ({}))) as { text?: string }
  if (!t?.handed) return c.json({ error: `${c.req.param('id')} isn't handed over to a PR` }, 404)
  return c.json(await routeFor(t, typeof text === 'string' ? text.trim().slice(0, 6000) : ''))
})
/** The rule, then (for an open PR it doesn't settle) a small model reading the words against the PR's scope. */
function routeFor(t: TicketView, text: string): Promise<Routed> {
  const h = t.handed!,
    p = state.prs[h.mainId]
  const pr = {
    number: h.main,
    state: h.mainState,
    approved: p?.reviewDecision === 'APPROVED',
    agent: !!p?.mine && !!config.repos[p.repo],
  }
  return routeInstruction(
    text,
    pr,
    p &&
      (() =>
        haiku<{ route: 'same' | 'new'; why: string }>(
          routePrompt({
            ticket: `${t.id} "${t.title}"`,
            text,
            pr: { number: p.number, title: p.title, body: p.body, said: p.job?.summary ?? p.lastSaid?.summary },
          }),
          ROUTE_SCHEMA,
          'You decide which pull request new work belongs in. Return only the structured output.',
        ).then(({ out, costUsd, provider, tokens }) => {
          addSpend(costUsd, provider, tokens)
          save()
          return out
        })),
  )
}
/** Words on a handed ticket, where routing sent them: its PR's agent (as a handover), or a new run for a PR on top. */
async function sendHanded(t: TicketView, msg: string, r: Routed): Promise<{ sent?: string; run?: ExecRun }> {
  const h = t.handed!,
    p = state.prs[h.mainId],
    feed = `exec:${h.run}`,
    at = new Date().toISOString()
  if (r.to === 'pr') {
    if (h.mainState !== 'open')
      throw new Error(`#${h.main} is ${h.mainState}: it can't take more. Start a new PR instead.`)
    if (!p || !p.mine || !config.repos[p.repo])
      throw new Error(
        `#${h.main} isn't one of your PRs tracked here, so no agent of yours works on it. Start a new PR instead, or open it in Review.`,
      )
    rememberSaid(`ticket:${t.id}`, msg)
    // the same way one PR's agent hands work to another's (/prs/:id/reply): a handover the PR's feed shows as one
    const sent = sendReply(
      p,
      `Handed over from ticket ${t.id} ("${t.title}"): it handed over to this PR, so its new work comes to you. Do this here, on this PR:\n\n${msg}`,
    )
    note(feed, { at, kind: 'you', text: msg })
    note(feed, { at, kind: 'event', text: `Sent to #${h.main}'s agent (${r.why}).` })
    bus.emit('exec')
    return { sent }
  }
  const below = p ?? { number: h.main, url: h.to.find((x) => x.number === h.main)?.url ?? '', head: '', base: '' }
  const prompt = stackedPrompt({
    ticket: t.id,
    title: t.title,
    url: t.url,
    text: msg,
    command: slot('exec') ? execCommand(slot('exec'), [t.id]) : undefined,
    pr: {
      number: below.number,
      url: below.url,
      head: below.head || `#${below.number}'s branch`,
      base: below.base || 'the default branch',
      merged: h.mainState !== 'open',
    },
  })
  const run = enqueueExec([t.id], t.repo!, false, {
    label: h.mainState === 'open' ? `New PR on #${h.main}` : `New PR after #${h.main}`,
    prompt,
    said: msg,
    byYou: true,
  })
  if (!run) throw new Error('Could not start the run for the new PR')
  rememberSaid(`ticket:${t.id}`, msg)
  note(feed, {
    at,
    kind: 'event',
    text: `${h.mainState === 'open' ? `A new PR stacked on #${h.main}` : `A new PR (#${h.main} is ${h.mainState})`} is being built for this (${r.why}).`,
  })
  return { run }
}

// Steer a ticket from the dock whatever state it is in: a running agent is stopped first, then the ticket's one
// session continues with your direction; a ticket never run here gets a run told where its work lives.
app.post('/exec/tickets/:id/steer', async (c) => {
  const t = ticketViews().find((x) => x.id === c.req.param('id'))
  const b = await bodyOf(c, TicketWords)
  if (!b.ok) return b.res
  const { text } = b.body,
    to = b.body.to as RouteTo | undefined
  const msg = typeof text === 'string' ? text.trim().slice(0, 6000) : ''
  if (!t) return c.json({ error: 'Unknown ticket' }, 404)
  if (!msg) return c.json({ error: 'Write your direction first' }, 400)
  if (!t.repo) return c.json({ error: `No repository mapped for ${t.team}` }, 400)
  const asked = msg + boardHint(b.body.board, msg) // what the agent reads: with the Board's note when said there (shared/board.ts)
  // handed over to its PR: the words go to that PR's agent, or to a new PR stacked on it (handover.ts)
  if (t.handed && !ticketBusy(t.id)) {
    const r =
      to === 'pr' || to === 'stack'
        ? { to, pr: t.handed.main, why: 'you picked it', by: 'rule' as const }
        : await routeFor(t, msg)
    return sendHanded(t, msg, r).then(
      (x) => c.json({ ok: true, routed: r, ...x }),
      (e: Error) => c.json({ error: e.message }, 400),
    )
  }
  if (ticketBusy(t.id) && t.run) {
    // a parked ticket still lives in its run: your words go there
    const run = state.execs[t.run.id]
    // queued, not started: your direction waits with it, and it reads it the moment it starts
    if (run?.state === 'queued') {
      holdWords(run, `exec:${run.id}`, asked)
      return c.json({ ok: true, sent: 'queued' })
    }
    const sent = run ? tell(`exec:${run.id}`, asked, continueExec(run)) : 'idle'
    if (sent !== 'idle') return c.json({ ok: true, sent })
    for (let i = 0; i < 40 && ticketBusy(t.id); i++) await new Promise((r) => setTimeout(r, 250))
    if (ticketBusy(t.id)) return c.json({ error: 'The agent is busy; try again in a moment', code: 'busy' }, 409)
  }
  // its PR's agent is at work (the same branch): it is told, and no run of the ticket is started beside it
  const live = liveFor(`ticket:${t.id}`)
  if (live) {
    const sent = tellLive(
      live,
      `${asked}\n\n(Said on ${t.id} "${t.title}", the ticket this work is for: one piece of work, which you are at work on.)`,
    )
    if (sent !== 'idle') {
      rememberSaid(`ticket:${t.id}`, msg)
      if (t.run) sentOn(`exec:${t.run.id}`, msg, live)
      return c.json({ ok: true, sent, driver: driverTag(live) })
    }
  }
  const pr = t.pr ?? t.run?.prs[0]
  // the ticket's session (sessionOf, inside enqueueExec) already knows the ticket; a fresh one is told where the work is
  const where = `${t.id} "${t.title}" (${t.url})${pr ? `; its PR is ${pr.url}${t.branch ? ` on branch ${t.branch}` : ''}` : ''}`
  const prompt =
    `Direction from the ticket owner for ${where}:\n\n${asked}\n\nApply it to the existing implementation: work on the ticket's branch the way your exec command does (worktree, checks), ` +
    `then update the PR (follow the repo's rules for amending or adding commits, and never rewrite history others built on). End with what changed.`
  const run = enqueueExec([t.id], t.repo, false, { label: 'Your direction', prompt, said: msg, byYou: true })
  return run ? c.json({ run }) : c.json({ error: 'Could not start the run' }, 400)
})

// crit stopped (crashed, rebooted, Finish with nothing open…): reattach the same session on the same port
app.post('/prs/:id/crit-restart', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  // the same tracked path as Tools → Restart crit, so it shows in Activity
  return runAction(p, 'crit-restart', 'this').then(
    () => c.json({ ok: true }),
    (e: Error) => c.json({ error: e.message }, 409),
  )
})

// the tools menu: what can be done to this PR, its stack, or all of them, and running one
// put a failed tool run away (its story stays in Activity)
// what waits on you needs no answer (a status note, "holding approval until…"): it stops waiting, without a run
app.post('/prs/:id/read', async (c) => {
  const p = pr(c.req.param('id'))
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  // these comments, by id, need no answer (a new one there counts again); the time still covers review bodies
  markNotWaiting(p.waitingIds ?? [])
  p.readAt = new Date().toISOString()
  logged(p.id, 'Marked what waited on you as needing no answer')
  save()
  await refreshOne(p.id).catch((e) => console.error('refresh', p.id, e.message))
  bus.emit('change')
  return c.json({ ok: true })
})
app.post('/prs/:id/op/dismiss', (c) => {
  ops.delete(decodeURIComponent(c.req.param('id')))
  bus.emit('change')
  return c.json({ ok: true })
})
app.get('/prs/:id/actions', (c) => {
  const p = pr(c.req.param('id'))
  return p ? c.json(actionsFor(p)) : c.json({ error: 'unknown PR' }, 404)
})
app.post('/prs/:id/actions', async (c) => {
  const p = pr(c.req.param('id'))
  const { action, scope, hold } = await c.req.json<{ action: string; scope: Scope; hold?: boolean }>()
  if (!p) return c.json({ error: 'unknown PR' }, 404)
  return runAction(p, action, scope, [], !!hold).then(
    (r) => c.json(r),
    (e: Error) => c.json({ error: e.message }, 400),
  )
})

app.post('/prs/:id/cancel', (c) => {
  const p = pr(c.req.param('id'))
  if (p) {
    cancel(p)
    void dropLeases(p.id)
    logged(p.id, 'You cancelled the run')
  }
  return c.json({ ok: true })
})
app.post('/prs/:id/dismiss', (c) => {
  const p = pr(c.req.param('id'))
  if (p) {
    cancel(p)
    p.dismissed = true
    logged(p.id, 'Dismissed until it is requested again')
    save()
    bus.emit('change')
  }
  return c.json({ ok: true })
})
app.post('/prs/:id/resume-terminal', (c) => {
  const p = pr(c.req.param('id'))
  const repoPath = p && config.repos[p.repo]
  if (!p?.job || !repoPath) return c.json({ error: 'no session to resume' }, 400)
  // each value is one quoted word of the command (shell.ts): whatever a path holds, the shell runs none of it
  const out = resume(c, `cd ${shq(repoPath)} && claude --resume ${shq(p.job.sessionId)}`)
  if (out.opened) logged(p.id, `Session opened in your terminal (claude --resume ${p.job.sessionId.slice(0, 8)}…)`)
  return c.json(out)
})

// The PR list, worked out once for every open page and sent as patches: each page gets the whole list when it
// connects, then only the PRs that changed and the ones that went. Recomputed after a change (several in a row make
// one) and every 4s (crit's state lives on disk, with nothing to say it changed).
// --- the live stream's memory: the last patches sent, numbered, so a page that comes back after a drop (a laptop that
// slept, a network blip) is sent what it missed instead of both whole lists again. The number restarts with the server
// (`boot` says which run of it a number is from): a page with another run's number gets the whole lists.
const boot = Math.random().toString(36).slice(2, 8)
let patchSeq = 0
const sent: { n: number; event: 'prs-patch' | 'exec-patch'; data: string }[] = []
const recordPatch = (event: 'prs-patch' | 'exec-patch', data: string): string => {
  sent.push({ n: ++patchSeq, event, data })
  if (sent.length > 400) sent.shift()
  return `${boot}:${patchSeq}`
}
/** The patches after the one a page last got, or undefined when they can't all be given (another run of the server, or too long ago). */
function missedSince(lastId: string | undefined): typeof sent | undefined {
  const [b, raw] = (lastId ?? '').split(':'),
    n = Number(raw)
  if (b !== boot || !Number.isInteger(n) || n > patchSeq) return undefined
  if (n === patchSeq) return []
  return sent.length && sent[0].n <= n + 1 ? sent.filter((x) => x.n > n) : undefined
}

const prsHub = (() => {
  let byId = new Map<string, string>(),
    list: PrView[] = [],
    order = ''
  const pages = new Set<(event: 'prs-patch', data: string, id: string) => void>()
  let soon: ReturnType<typeof setTimeout> | undefined
  const refresh = () => {
    soon = undefined
    const t = performance.now()
    const next = views()
    const nextById = new Map(next.map((p) => [p.id, JSON.stringify(p)]))
    const set = next.filter((p) => byId.get(p.id) !== nextById.get(p.id))
    const del = [...byId.keys()].filter((id) => !nextById.has(id))
    const nextOrder = next.map((p) => p.id).join('\n')
    slow('views (live update)', t)
    if (!set.length && !del.length && nextOrder === order) return
    byId = nextById
    list = next
    order = nextOrder
    const data = JSON.stringify({ set, del, order: next.map((p) => p.id) }),
      id = recordPatch('prs-patch', data)
    for (const send of pages) send('prs-patch', data, id)
  }
  bus.on('change', () => {
    soon ??= setTimeout(refresh, 400)
  }) // a run's burst of changes is one rebuild: views() is the server's heaviest read
  // (as the board's: a safety net for what changes without saying; it was every 4s, the server's heaviest read)
  every(
    'pr views',
    () => {
      if (pages.size) refresh()
    },
    30_000,
  )
  return {
    join(send: (event: 'prs-patch', data: string, id: string) => void) {
      if (!pages.size) refresh()
      pages.add(send)
      return list
    },
    leave(send: (event: 'prs-patch', data: string, id: string) => void) {
      pages.delete(send)
    },
  }
})()

// a PR's description, when you open it: kept out of the live list, which every change sends to every page
app.get('/prs/:id/body', (c) => {
  const p = state.prs[c.req.param('id')]
  return p ? c.json({ body: p.body ?? '', bodyHtml: p.bodyHtml ?? '' }) : c.json({ error: 'not found' }, 404)
})

// what a page reads as it starts, in one answer (the page asks for these by path; lib.ts takes each from here once)
const BOOT_READS = ['/setup?light=1', '/roles', '/repos/held']
app.get('/boot', async (c) => {
  const headers = new Headers(c.req.raw.headers)
  headers.delete('if-none-match')
  const answers = await Promise.all(
    BOOT_READS.map(async (path) => {
      try {
        const r = await app.request(`/api${path}`, { headers })
        return r.ok ? ([path, await r.json()] as const) : undefined
      } catch {
        return undefined
      }
    }),
  )
  return c.json(Object.fromEntries(answers.filter((x): x is readonly [string, unknown] => !!x)))
})

// what every page gets the same: built once for all of them (each page built its own copy of the health before, and
// each of a run's lines was turned into text once per page)
const everyPage = new Set<(event: 'health' | 'activity', data: string, feed?: string) => void>()
// which feeds each connected page has read (and so keeps up to date): a run's lines go to those pages only. Before, every
// line of every run went to every tab, three or four times for a run of several tickets (its own feed and each
// ticket's). A page says so by reading a feed with its stream's id (?sid=&watch=); one that never does (a tab from
// before this, a script) gets every line, as before. null: too many to list, so everything
const watching = new Map<string, Set<string> | null>(),
  streams = new Set<string>()
function watchFeed(c: Context) {
  const sid = c.req.query('sid'),
    id = c.req.query('watch')
  if (!sid || !id || !streams.has(sid)) return
  const w = watching.get(sid)
  if (w === null) return
  if (!w) watching.set(sid, new Set([id]))
  else if (w.size >= 500) watching.set(sid, null)
  else w.add(id)
}
let healthSoon: ReturnType<typeof setTimeout> | undefined
bus.on('health', () => {
  healthSoon ??= setTimeout(() => {
    healthSoon = undefined
    if (!everyPage.size) return
    const data = JSON.stringify(healthView())
    for (const send of everyPage) send('health', data)
  }, 150)
})
bus.on('activity', (id: string, a: Activity) => {
  if (!everyPage.size) return
  const data = JSON.stringify({ id, a })
  for (const send of everyPage) send('activity', data, id)
})

app.get('/events', (c) =>
  streamSSE(c, async (stream) => {
    // self: this machine's lists only (scopeOf), filtered per page from the one list every page shares
    const self = scopeOf(c) === 'self',
      away = () => (self ? awayHere() : new Set<string>())
    const hiddenPrs = new Set<string>(),
      hiddenTickets = new Set<string>()
    const patch = (event: 'prs-patch', data: string, id: string) =>
      void stream.writeSSE({ event, id, data: self ? selfPatch(data, away(), hiddenPrs) : data })
    // a burst of changes (a run's every line says 'exec') is one send, at most one a second, built once for every page
    const execPatch = (data: string, id: string) =>
      void stream.writeSSE({ event: 'exec-patch', id, data: self ? selfPatch(data, away(), hiddenTickets) : data })
    const sid = randomUUID()
    streams.add(sid)
    const same = (event: 'health' | 'activity', data: string, feed?: string) => {
      if (feed !== undefined) {
        const w = watching.get(sid)
        if (w && !w.has(feed)) return
      }
      void stream.writeSSE({ event, data })
    }
    // first, this stream's id: the page reads its feeds with it, which is how it says which ones it follows
    await stream.writeSSE({ event: 'hello', data: sid })
    const sendAlerts = () => stream.writeSSE({ event: 'alerts', data: JSON.stringify(alerts()) })
    // what changed, by API path: gathered for a moment so a burst of saves is one message
    let pending = new Set<string>(),
      flush: ReturnType<typeof setTimeout> | undefined
    const onStale = (paths: string[]) => {
      for (const x of paths) pending.add(x)
      flush ??= setTimeout(() => {
        flush = undefined
        const out = [...pending]
        pending = new Set()
        void stream.writeSSE({ event: 'stale', data: JSON.stringify(out) })
      }, 250)
    }
    live.on('stale', onStale)
    bus.on('alerts', sendAlerts)
    everyPage.add(same)
    // joining the lists first: each is brought up to date as it is joined (and what that changed is numbered like any
    // patch), so what this page missed is known before anything is sent to it
    const a = away(),
      list = prsHub.join(patch),
      board = execHub.join(execPatch)
    for (const p of list) if (a.has(p.repo)) hiddenPrs.add(p.id)
    for (const t of board.tickets) if (t.repo && a.has(t.repo)) hiddenTickets.add(t.id)
    const missed = missedSince(c.req.header('last-event-id'))
    if (missed) {
      // back after a drop, and everything since is still remembered: only that, in order, in one go (nothing new can come between)
      for (const m of missed) {
        if (m.event === 'prs-patch') patch(m.event, m.data, `${boot}:${m.n}`)
        else execPatch(m.data, `${boot}:${m.n}`)
      }
    } else {
      // the whole lists once; from here on the hubs send this page patches. The number says where the patches go on from
      await stream.writeSSE({
        event: 'prs',
        id: `${boot}:${patchSeq}`,
        data: JSON.stringify(list.filter((p) => !hiddenPrs.has(p.id))),
      })
      await stream.writeSSE({
        event: 'exec',
        id: `${boot}:${patchSeq}`,
        data: JSON.stringify(
          self ? { ...board, tickets: board.tickets.filter((t) => !hiddenTickets.has(t.id)) } : board,
        ),
      })
    }
    await stream.writeSSE({ event: 'health', data: JSON.stringify(healthView()) })
    await sendAlerts()
    const tick = setInterval(() => {
      stream.writeSSE({ event: 'ping', data: '' })
    }, 4000)
    await new Promise<void>((resolve) => stream.onAbort(resolve))
    clearInterval(tick)
    prsHub.leave(patch)
    bus.off('alerts', sendAlerts)
    live.off('stale', onStale)
    if (flush) clearTimeout(flush)
    execHub.leave(execPatch)
    everyPage.delete(same)
    streams.delete(sid)
    watching.delete(sid)
  }),
)

// a restart killed these mid-run: runs and jobs already went back in the queue to continue their own session
// (store.ts pickUp). One still `interrupted` is waiting for you on purpose (stopped by restart after restart): starting
// it over here with its original command would re-post or re-push what it may already have done.
// a codebase map interrupted by a restart picks up where it stopped (finished batches are saved)
for (const [repo, t] of Object.entries(state.base)) if (t.state === 'interrupted') enqueueBase(repo, t.under)
const stoppedRestarts = (s?: string) => !!s && /restarts in a row/.test(s)
// your words for a run that was finishing when the server stopped: given now, as they would have been when it ended
setTimeout(() => {
  for (const [key, text] of heldAfter()) {
    const run = key.startsWith('exec:') ? state.execs[key.slice(5)] : undefined,
      p = state.prs[key]
    try {
      if (run) continueExec(run)(text)
      else if (p) enqueue(p, 'reply', text + REPLY_NOTE, text)
      else console.warn(`words kept for ${key} couldn't be given: nothing runs under it any more`)
    } catch (e) {
      console.warn(`words kept for ${key}: ${(e as Error).message}`)
    }
  }
}, 5000).unref()
for (const p of Object.values(state.prs)) {
  // an explanation only reads, and you asked for it: it always picks back up
  if (p.explain?.state === 'interrupted' && !p.closed) enqueueExplain(p, p.explain.fresh)
  // one that just ran out of restarts asks you, once
  if (p.job?.state === 'interrupted' && !p.closed && stoppedRestarts(p.job.error) && !p.job.alerted) {
    alertAs(prTarget(p), {
      action: 'run-failed',
      tone: 'you',
      needs: true,
      source: agentOf(JOB[p.job.kind]),
      detail: gistOf(p.job.error, 120),
      text: `${JOB[p.job.kind] ?? 'Agent'} stopped: ${p.job.error}`,
    })
    p.job.alerted = true
  }
}
for (const r of Object.values(state.execs)) {
  if (r.state === 'interrupted' && stoppedRestarts(r.error) && !r.alerted) {
    for (const id of r.ids)
      alertAs(ticketTarget(id), {
        action: 'run-failed',
        tone: 'you',
        needs: true,
        source: agentOf(r.label ?? 'Ship'),
        detail: gistOf(r.error, 120),
        text: `${r.label ?? 'Ship'} stopped: ${r.error}`,
      })
    r.alerted = true
  }
}

// a merged or closed PR's queued or running work is pointless, and nothing on screen could cancel it any more. Not
// what you asked for on it after it closed: that is new work (sendReply, followUpNote), which is the point
function dropClosed() {
  for (const p of Object.values(state.prs)) {
    if (!p.closed) continue
    if ((p.job?.state === 'queued' || p.job?.state === 'running') && !p.job.followUp) cancel(p)
    if (p.explain?.state === 'queued' || p.explain?.state === 'running') cancelExplain(p)
  }
}
dropClosed()
// only the machine that runs it: a follower's copy of the state is the holder's to act on
if (!fleet.elsewhere()) followUnfollowed()
// a Smart rebase, a Publish or an align a restart cut mid-way: said on its PRs and run again, once (actions.ts
// resumeInterrupted). After the first sync, so it runs on the PRs as they are now
if (!fleet.elsewhere())
  setTimeout(
    () =>
      resumeInterrupted(
        (id, action, scope) => {
          const x = state.prs[id]
          if (!x || x.closed) throw new Error('the PR is closed')
          void (action === 'publish' ? publishStack(x) : runAction(x, action, scope)).then(
            (r) => {
              if (r && 'error' in r)
                note(id, { at: new Date().toISOString(), kind: 'event', text: `It didn't run again: ${r.error}` })
            },
            (e: Error) =>
              note(id, {
                at: new Date().toISOString(),
                kind: 'error',
                text: `It couldn't run again by itself: ${e.message}`,
              }),
          )
        },
        (id, text) => note(id, { at: new Date().toISOString(), kind: 'event', text }),
      ),
    45_000,
  ).unref()
// runs whose whole "answer" was Claude's refusal for a limit (read as an answer before that was recognised): they
// failed, and their "next steps" (switch model, manage credits) were never the agent's. Failed ones can be run again
if (!fleet.elsewhere()) {
  let n = 0
  for (const p of Object.values(state.prs))
    if (p.job?.state === 'done' && refusedForLimit(p.job.summary)) {
      transition(
        'job',
        p.id,
        p.job.queuedAt,
        p.job,
        'failed',
        'refused for a limit',
        { error: p.job.summary!.trim().slice(0, 400), summary: undefined, next: undefined },
        { kind: p.job.kind },
      )
      n++
      if (refusedForLimit(p.lastSaid?.summary)) delete p.lastSaid
    }
  for (const r of Object.values(state.execs))
    if (r.state === 'done' && refusedForLimit(r.summary)) {
      transition(
        'exec',
        r.ids.join(' → '),
        r.id,
        r,
        'failed',
        'refused for a limit',
        { error: r.summary!.trim().slice(0, 400), summary: undefined, next: undefined },
        { kind: r.label ?? 'exec' },
      )
      n++
    }
  if (n) {
    console.log(`runs: ${n} that only got a limit refusal are marked failed (they can be run again)`)
    save()
  }
}
pump() // whatever waited in the queue before the restart starts now

// Linear has its own clock, so a slow GitHub sync never holds up the ticket board
pollTickets()
every('poll tickets', () => pollTickets(), config.pollSeconds * 1000)
// a change made in Linear shows here within seconds: one small query every 15s, and the list is read again when it moved
every(
  'linear changes',
  () =>
    fleet.elsewhere()
      ? undefined
      : linearChanged()
          .then((yes) => {
            if (yes) {
              forgetTickets()
              void pollTickets()
            }
          })
          .catch(() => {}),
  15_000,
)

doPoll()
every('poll prs', doPoll, config.pollSeconds * 1000)
// your skills, kept current from their repo (fast-forward only: local edits are never overwritten)
// the control plane only: ~/.claude is synced, and two machines pulling into it would fight
const pullSkills = () =>
  fleet.elsewhere()
    ? undefined
    : [config.skillsRepo ?? []]
        .flat()
        .forEach((dir) =>
          execFile(
            'git',
            ['-C', dir.replace(/^~/, process.env.HOME ?? '~'), 'pull', '--ff-only', '--quiet'],
            { timeout: 60_000 },
            (e) => e && console.warn(`skills pull (${dir}): ${e.message.split('\n')[0]}`),
          ),
        )
pullSkills()
every('pull skills', pullSkills, 3600_000)
// a state.json that only grew: trimmed once a day (and at every start, store.ts)
every(
  'prune state',
  () => {
    const n = prune()
    if (n) {
      console.log(`state: pruned ${n} old closed PRs and exec runs`)
      save()
    }
  },
  86400_000,
)
// what the runs leave on disk, by its keeping (retention.ts): a few minutes after a start, then daily. Off until
// CONCIERGE_RETENTION=1: until then it only says what would go
const expireNow = () =>
  void expireOld().then(
    (x) => {
      if (x.files)
        console.log(
          x.removed
            ? `retention: removed ${x.files} files past their keeping (${Math.round(x.bytes / 1e6)} MB)`
            : `retention is off: ${x.files} files (${Math.round(x.bytes / 1e6)} MB) are past their keeping and would go with CONCIERGE_RETENTION=1`,
        )
    },
    (e: Error) => console.warn(`retention: ${e.message}`),
  )
setTimeout(expireNow, 5 * 60_000).unref()
every('retention', expireNow, 86400_000)
// a copy of the state a day, seven kept (store.ts): what a start falls back to if the file can't be opened
const copyState = () => {
  try {
    const f = snapshotNow()
    if (f) console.log(`state: kept a copy (${f})`)
  } catch (e) {
    console.warn(`state: couldn't keep a copy: ${(e as Error).message}`)
  }
}
setTimeout(copyState, 10 * 60_000).unref()
every('state snapshot', copyState, 6 * 3600_000)
// several machines (fleet.ts): their own alerts, such as the sync between them being down
fleet.watch?.(condition)
// several machines: this one also runs agents another machine (the control plane) sends it (machines.ts)
// a machine whose claude CLI was repaired into Concierge's own folder keeps using that copy (cliRepair.ts)
void import('./cliRepair.ts').then((m) => m.useOwnIfBroken()).catch(() => {})
serveMachine(
  () => state.settings.maxJobs,
  ownUsage,
  {
    // the state and the files the other machines follow this one by (replica.ts)
    ...replicaExtras,
    // a run here for the control plane ended: the fixes it marked, as patch text, for the ledger there (fixes.ts)
    pool: async () => poolHere(),
    // a run the control plane placed here died because this machine's claude CLI can't start: repaired here (cliRepair.ts)
    'repair-cli': async () => (await import('./cliRepair.ts')).repairOnce(),
    // a job the control plane sends here (this machine is the one on your VPN): started, checked and ended here (watch.ts)
    'job-start': async (b: { w: Watch; ref: string }) => {
      const w = { ...b.w, job: { ...b.w.job! } },
        clone = config.repos[w.repo]
      if (!clone) return { job: { ...w.job, error: `no clone of ${w.repo} on ${fleet.machine}` }, check: 'true' }
      await startJob(w, clone, b.ref, join(HOOKS_DIR, 'bin', 'concierge-wt'), join(STATE_DIR, 'jobs'))
      return { job: w.job, check: w.check }
    },
    'job-check': async (b: { check: string }) => runCheck(String(b.check), undefined),
    'job-tail': async (b: { log: string }) => jobTail(String(b.log)),
    'job-end': async (b: { w: Watch; met: boolean }) => {
      const w = b.w,
        j = w.job!
      if (!b.met && j.pid) {
        try {
          process.kill(-j.pid, 'SIGTERM')
        } catch {
          /* gone */
        }
      }
      if (j.dir)
        await promisify(execFile)(join(HOOKS_DIR, 'bin', 'concierge-wt'), ['done', j.dir], { cwd: j.dir }).catch(
          () => {},
        )
      return `${await jobText(w, b.met)}\n(It ran on ${fleet.machine}.)`
    },
    'fixes-out': async (b: { repo?: string; since?: string; heads?: string[] }) => {
      const dir = config.repos[String(b.repo)]
      return dir ? drainFixes(dir, b.since || undefined, Array.isArray(b.heads) ? b.heads.map(String) : []) : []
    },
    // a click made on another machine's page (its localhost), done here, where the state is kept (the write hand-off above)
    api: async (b: { method?: string; path?: string; body?: string; role?: string }) => {
      if (!fleet.mayWrite()) throw new Error('this machine does not run Concierge now')
      const method = String(b.method ?? ''),
        path = String(b.path ?? '')
      if (
        !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ||
        !path.startsWith('/api/') ||
        path.includes('..')
      )
        throw new Error('bad request')
      const r = await app.request(path, {
        method,
        body: method === 'GET' ? undefined : b.body || undefined,
        headers: { 'content-type': 'application/json', ...(b.role && { 'x-concierge-role': String(b.role) }) },
      })
      return { status: r.status, text: await r.text(), type: r.headers.get('content-type') ?? undefined }
    },
    // the control plane's connectors, made this machine's too (applyConnectors)
    connectors: (b: { custom?: Record<string, string>; connected?: string[] }) =>
      applyConnectors(b.custom ?? {}, b.connected ?? []),
    // which connectors this machine has for an account, and in what state (the markers on Settings → Connections)
    has: async (b: { account?: string }) => connectorsHere(b.account),
    // a machine taken out of the list (POST /machines/:name/forget): its heartbeat file goes here too
    forget: (b: { name?: string }) => forgetMachine(b.name),
    // "Update now", pressed on the machine that runs Concierge: this one's own bin/update reads it within a minute
    updateAsked: async (b: { text?: string }) => {
      if (typeof b.text === 'string' && /^(now \d+|\d{4}-\d\d-\d\dT[\d:.]+Z)$/.test(b.text))
        await writeFile(join(STATE_DIR, 'update-asked'), b.text)
      return true
    },
    // this machine's numbers for the Machines page
    stats: async () => statsHere(ownUsage, hosted().size, slotsHere(state.settings.maxJobs)),
    // the keys in this machine's own .env, for the control plane to share when it lacks one (adoptKeys); tailnet only,
    // and only with the machine key
    keys: async () => localKeys,
    // whether an account is signed in here, and signing it in from the dashboard (the page relays the code)
    signedIn: async (b: { account?: string }) => signedInHere(b.account),
    // whether an account works here, and how: its own sign-in, or the account's shared key (Settings → Accounts → Machines)
    ready: async (b: { account?: string }) => readyHere(b.account ?? 'claude'),
    // how an account's sign-in is kept here, for Settings → Accounts → Sync & security (never the key: a short hash of it)
    security: async (b: { account?: string }) => securityHere(b.account ?? 'claude'),
    // the keys file back to readable only by you (Sync & security's fix)
    fixSecrets: async () => {
      const { chmod } = await import('node:fs/promises')
      await chmod(SECRETS_FILE, 0o600).catch(() => {})
      return true
    },
    signin: async (b: { account?: string; step?: string; input?: string }) => signinHere(b),
    // the alignment protocol: bring this machine in line with the shared settings, and say what still differs
    align: async () => alignHere(),
    // a hosted run's background, here where its processes are (the control plane keeps its task list)
    bg: async (b: { id: string; tasks: BgTask[] }) => bgViewOf(b.tasks ?? [], hosted().get(b.id)?.child.pid),
    bgStop: async (b: { id: string; task?: BgTask; pid?: number }) =>
      bgStopOf(b.task, b.pid, hosted().get(b.id)?.child.pid),
  },
  () => canHere,
  { hello: joinHello, ask: joinAsk, status: joinStatus },
)
// the accounts this machine can run (signed in here, or its Ollama up): checked every minute, so a run is only sent
// to a machine that can do it
let canHere: string[] = []
const readCan = async () => {
  if (!fleet.elsewhere()) return // only a worker is asked
  const out: string[] = []
  for (const a of accounts()) if (onFallbackToken(a.id) || (await signedInHere(a.id).catch(() => false))) out.push(a.id)
  canHere = out
}
void readCan()
every('hook rights', () => readCan(), 60_000)
// (started here, after readCan: a lapse or a recovery is told to the control plane at once)
keepAccountLogins(
  () => accounts().filter((a) => a.kind === 'claude' && !!a.home),
  () => {
    void readCan()
    void loginNotice()
  },
)
/** Whether an account works on this machine, and how: its sign-in here, or its shared key (an added Claude account's). */
async function readyHere(account: string) {
  const key = onFallbackToken(account) || (!!accountOf(account).keyEverywhere && !!accountToken(account))
  const login = accountOf(account).keyEverywhere ? false : await signedInHere(account).catch(() => false)
  return { login, key, who: identityOf(account) }
}
/**
 * How an account's sign-in is kept on this machine: which key it has (a short hash, so machines are compared without the
 * key leaving any of them), whether the file that holds the key and this machine's login file are readable only by you,
 * and whether this machine has the main machine's settings (so it follows the account's setting).
 */
async function securityHere(account: string) {
  const a = accountOf(account)
  const mode = async (f: string) =>
    stat(f).then(
      (s) => (s.mode & 0o777).toString(8),
      () => undefined,
    )
  const token = a.kind === 'claude' && a.home ? accountToken(account) : undefined
  return {
    keyHash: token ? createHash('sha256').update(token).digest('hex').slice(0, 12) : undefined,
    keyEverywhere: !!a.keyEverywhere,
    secretsMode: await mode(SECRETS_FILE),
    loginMode:
      a.kind === 'claude' ? await mode(join(a.home ?? join(homedir(), '.claude'), '.credentials.json')) : undefined,
  }
}
/** Is this account signed in on this machine (its own session)? */
async function signedInHere(account = 'claude') {
  const a = accounts().find((x) => x.id === account)
  if (!a) return false
  if (a.kind === 'openai') return openaiAuth(a.id) !== 'none'
  if (a.kind === 'llama') return (await ollamaState(a.id)).up
  if (a.kind === 'gemini') return geminiSignedIn(a.id) // its Google sign-in is on the machine it was made on
  if (a.keyEverywhere && accountToken(a.id)) return true // its one key, shared with every machine: nothing to sign in here
  return (await claudeAuth(a.home)).loggedIn
}
// --- aligning the machines: one protocol over the tailnet, between machines that are online -----------------------------
// The main server asks each machine to align when it comes online, and again when something every machine must agree on
// changes (which machines may have a repository, the skill sources, the accounts, an account's login). Each machine
// fixes what it can by itself: clones the repositories allowed on it (and takes off the ones no longer allowed, once
// nothing would be lost), fetches the skill sources. Then it says what still differs; what only you can do (a sign-in,
// a clone that failed) shows in Settings → Machines and as one notice. Nothing is polled and nothing times out: an
// offline machine is aligned when it is back.
export type AlignReport = {
  version?: string
  repos: Record<string, string>
  checkedOut: string[]
  missingSkills: string[]
  brokenLinks: string[]
  accounts: { id: string; signedIn: boolean; who?: string; fallback?: boolean }[] // fallback: not signed in, its runs on its fallback token
}
async function alignHere(): Promise<AlignReport> {
  await ensureClones().catch((e: Error) => console.warn('align: clones:', e.message))
  if (skillSources().length) await installSourceSkills().catch((e: Error) => console.warn('align: skills:', e.message))
  const needed = await skillsNeeded([
    config.agent.review.command,
    config.agent.revise.command,
    config.agent.stack ?? '',
    config.exec.command,
    ...config.exec.actions.map((x) => x.prompt),
  ])
  const clones = cloneState()
  return {
    version: process.env.DECK_VERSION,
    repos: clones,
    checkedOut: Object.keys(config.repos).filter((r) => !(r in clones)),
    missingSkills: needed.filter((x) => !x.found).map((x) => x.name),
    brokenLinks: (await brokenSkillLinks()).map((l) => l.name),
    accounts: await Promise.all(
      accounts().map(async (a) => ({
        id: a.id,
        signedIn: await signedInHere(a.id).catch(() => false),
        who: identityOf(a.id),
        fallback: onFallbackToken(a.id),
      })),
    ),
  }
}
type AlignItem = { machine: string; what: string; state: 'fixing' | 'needs-you'; fix?: string }
let alignment: { at?: string; items: AlignItem[]; asked: string[] } = { items: [], asked: [] }
/** Ask every online machine (or one) to align, and gather what still differs. */
async function alignAll(only?: string) {
  if (!fleet.machine || fleet.elsewhere()) return
  const here = only && only !== fleet.machine ? undefined : await alignHere().catch(() => undefined)
  const there = await ask<AlignReport>('align', {}, only && only !== fleet.machine ? only : undefined)
  const reports = new Map<string, AlignReport | undefined>([
    ...(here ? [[fleet.machine, here] as const] : []),
    ...there,
  ])
  // what each account must be (one account, one login) and which ones the work uses
  const used = new Set(
    [...Object.values(config.providers?.use ?? {}), ...(config.providers?.fallback ?? []), 'claude'].filter(
      Boolean,
    ) as string[],
  )
  const items: AlignItem[] = []
  for (const [m, r] of reports) {
    if (!r) {
      items.push({
        machine: m,
        what: "didn't answer the alignment (an older version: it updates itself)",
        state: 'fixing',
      })
      continue
    }
    if (r.version && process.env.DECK_VERSION && r.version !== process.env.DECK_VERSION)
      items.push({
        machine: m,
        what: `runs build ${r.version}, this one ${process.env.DECK_VERSION}: it updates itself when idle`,
        state: 'fixing',
      })
    for (const [repo, st] of Object.entries(r.repos)) {
      if (st === 'not-here') continue // not allowed there: as it should be
      items.push(
        st === 'cloning'
          ? { machine: m, what: `cloning ${repo}`, state: 'fixing' }
          : {
              machine: m,
              what: `couldn't clone ${repo}: ${st}`,
              state: 'needs-you',
              fix: 'Check the repository and its access from that machine (Settings → Repositories)',
            },
      )
    }
    if (r.missingSkills.length)
      items.push({
        machine: m,
        what: `lacks ${r.missingSkills.map((x) => `/${x}`).join(', ')}, which your settings run`,
        state: 'needs-you',
        fix: 'Add a skill source that has them (Settings → Skills), or the skills on that machine',
      })
    if (r.brokenLinks.length)
      items.push({
        machine: m,
        what: `can't follow its skill links ${r.brokenLinks.join(', ')}`,
        state: 'needs-you',
        fix: 'Run bin/up on that machine: it mounts the folder they point into',
      })
    for (const a of r.accounts) {
      if (!used.has(a.id)) continue
      const acc = accountOf(a.id)
      if (!a.signedIn)
        items.push({
          machine: m,
          what: a.fallback
            ? `${acc.label} isn't signed in: its runs there use its fallback token, without its claude.ai connectors`
            : `${acc.label} isn't signed in`,
          state: 'needs-you',
          fix: `Settings → Accounts → ${acc.label} → Sign in on ${m}`,
        })
      else if (acc.login && a.who && a.who !== acc.login)
        items.push({
          machine: m,
          what: `${acc.label} is signed in as ${loginText(a.who)}, not ${loginText(acc.login)}`,
          state: 'needs-you',
          fix: `Sign it in again there, or make that login the account's (Settings → Accounts)`,
        })
    }
  }
  // what a machine that answered no longer has: gone from the list; one that didn't answer this time keeps its items
  const answered = new Set(reports.keys())
  alignment = {
    at: new Date().toISOString(),
    asked: [...answered],
    items: [...(only ? alignment.items.filter((x) => !answered.has(x.machine)) : []), ...items],
  }
  const mine = alignment.items.filter((x) => x.state === 'needs-you')
  condition(
    'alignment',
    'Machines',
    mine.length
      ? `${mine.length} thing${mine.length === 1 ? '' : 's'} only you can do to align your machines: ${mine
          .slice(0, 3)
          .map((x) => `${x.machine}: ${x.what}`)
          .join('; ')}${mine.length > 3 ? '…' : ''} (Settings → Machines)`
      : undefined,
  )
  stale('/fleet/alignment')
  if (items.length) console.log(`align: ${items.map((x) => `${x.machine}: ${x.what}`).join('; ')}`)
}
// asked a moment after a change, once for a burst of them
let alignSoon: NodeJS.Timeout | undefined
export const alignLater = (only?: string) => {
  clearTimeout(alignSoon)
  alignSoon = setTimeout(() => void alignAll(only), 3_000)
}
app.get('/fleet/alignment', (c) => c.json(alignment))
app.post('/fleet/align', async (c) => {
  await alignAll()
  return c.json(alignment)
})

/** Sign an account in on this machine: start (an address to approve), finish (the code it showed), state. */
export async function signinHere(b: { account?: string; step?: string; input?: string }) {
  const a = accounts().find((x) => x.id === (b.account ?? 'claude'))
  if (!a || a.kind === 'llama') throw new Error('Nothing to sign in to')
  if (b.step === 'start') return a.kind === 'openai' ? startOpenaiLogin(a.id) : { url: await startClaudeLogin(a.home) }
  if (b.step === 'finish') {
    finishClaudeLogin(String(b.input ?? ''))
    return { ok: true }
  }
  return {
    state: (a.kind === 'openai' ? openaiLoginState() : claudeLoginState()) ?? null,
    signedIn: await signedInHere(a.id),
  }
}
/**
 * The shared keys fill themselves: one not shared yet is taken from this machine's .env, else from another machine's
 * (asked over the worker channel), and kept for all. Only the control plane does this; a key you replace stays yours.
 */
async function adoptKeys() {
  if (fleet.elsewhere()) return
  const missing = SHARED_KEYS.filter((k) => !k.startsWith('LINEAR_APP_') && !sharedNow()[k]) // (the Linear app's are typed in once, in Settings: no machine's .env has them)
  if (!missing.length) return
  const theirs = missing.some((k) => !localKeys[k]) ? await ask<Partial<Record<SharedKey, string>>>('keys', {}) : []
  const shared = { ...sharedNow() }
  for (const k of missing) {
    const here = localKeys[k],
      there = theirs.find(([, r]) => r?.[k])
    const value = here ?? there?.[1]?.[k]
    if (value)
      shared[k] = { value, at: new Date().toISOString(), from: here ? (fleet.machine ?? 'this machine') : there![0] }
  }
  if (Object.keys(shared).length === Object.keys(sharedNow()).length) return
  saveSecrets({ shared })
  sharedChanged(applyShared(true))
  console.log(
    `shared keys: took ${missing
      .filter((k) => shared[k])
      .map((k) => `${KEY_LABEL[k]} from ${shared[k]!.from}`)
      .join(', ')}`,
  )
}
setTimeout(() => void adoptKeys().catch(() => {}), 60_000).unref()
every('adopt keys', () => adoptKeys(), 10 * 60_000)
// every machine on the latest commit: read from GitHub, and an alert for one that stays behind past an update's time
async function checkVersions() {
  if (fleet.elsewhere()) return
  await readLatest().catch((e) => console.warn('versions:', (e as Error).message))
  const others = fleet.machine ? await ask<Stats>('stats', {}).catch(() => []) : []
  const all: (Running & { name: string })[] = [
    { name: fleet.machine ?? 'this machine', ...runningHere() },
    ...others.flatMap(([, r]) => (r ? [r] : [])),
  ]
  const late = all.filter((m) => overdue(m))
  condition(
    'versions',
    'Updates',
    late.length
      ? `Not on the latest commit: ${late.map((m) => `${m.name} (runs ${m.version ?? 'an older build'}${behind(m).includes('fleet') ? `, fleet ${m.fleet ?? 'older'}` : ''})`).join(', ')}. Its update log (Settings → Machines) says why.`
      : undefined,
  )
}
setTimeout(() => void checkVersions(), 30_000).unref()
every('versions', () => checkVersions(), 5 * 60_000)
/** Every other machine gets the control plane's connectors: after a change here, and when one comes back. */
const pushConnectors = (only?: string) => {
  if (machines.size)
    void ask('connectors', { custom: state.customConnectors ?? {}, connected: state.connected ?? [] }, only)
}
onCameBack((name, atStart) => {
  pushConnectors(name)
  alignLater(name) // back online, however long it was away: brought in line, and what still differs is said
  // a machine came online: said once, as a notification (pin), unless this one only just started and is seeing it for the first time
  if (!atStart)
    alertAs(
      { kind: 'system', id: `machine:${name}`, label: 'Machines', title: `${name} is online` },
      { action: 'machine-online', tone: 'info', pin: true, source: { kind: 'machine', name } },
    )
})
/** An account's connectors on this machine: name → state. */
async function connectorsHere(account = 'claude'): Promise<Record<string, string>> {
  const a = accounts().find((x) => x.id === account)
  const list = !a || a.id === 'claude' ? await connections() : await accountConnections(a.id, a.kind, accountEnv(a.id))
  return Object.fromEntries(list.map((x) => [x.name, x.status]))
}
// where each of an account's connectors works: this machine and every other one (Settings → Connections)
/**
 * Where an account works (Settings → Accounts → its Machines): each machine, ready or not and how. ready: signed in
 * there, or on the account's shared key; not: signed out, signed in as another login (it takes none of the work), or
 * no answer (offline, or an older version). With the account's key, if it has one, and whether every machine uses it.
 */
type MachineReady = {
  name: string
  state: 'signed-in' | 'key' | 'signed-out' | 'other-login' | 'no-answer'
  who?: string
}
app.get('/accounts/:id/machines', async (c) => {
  const a = accounts().find((x) => x.id === c.req.param('id'))
  if (!a) return c.json({ error: 'No such account' }, 404)
  const [here, there] = await Promise.all([
    readyHere(a.id),
    machines.size
      ? ask<Awaited<ReturnType<typeof readyHere>>>('ready', { account: a.id })
      : Promise.resolve([] as [string, Awaited<ReturnType<typeof readyHere>> | undefined][]),
  ])
  const stateOf = (r?: Awaited<ReturnType<typeof readyHere>>): MachineReady['state'] =>
    !r
      ? 'no-answer'
      : r.key
        ? 'key'
        : !r.login
          ? 'signed-out'
          : a.login && r.who && r.who !== a.login
            ? 'other-login'
            : 'signed-in'
  const list: MachineReady[] = [[fleet.machine ?? 'This machine', here] as const, ...there].map(([name, r]) => ({
    name,
    state: stateOf(r),
    ...(r?.who && { who: loginText(r.who) }),
  }))
  return c.json({
    machines: list,
    login: a.login ? loginText(a.login) : undefined,
    // the shared key: only an added Claude account has one of its own (the first account's is Settings → Machines' Claude token)
    key: a.kind === 'claude' && a.home ? { set: accountTokenAt(a.id), everywhere: !!a.keyEverywhere } : undefined,
  })
})
/**
 * Sync & security for an account, every machine asked: does each have the same key as this one (synced), is the key's
 * file and the login file private there, and does each follow the account's one-key setting. ok: nothing to fix.
 */
app.get('/accounts/:id/security', async (c) => {
  const a = accounts().find((x) => x.id === c.req.param('id'))
  if (!a) return c.json({ error: 'No such account' }, 404)
  type Sec = Awaited<ReturnType<typeof securityHere>>
  const [here, there] = await Promise.all([
    securityHere(a.id),
    machines.size ? ask<Sec>('security', { account: a.id }) : Promise.resolve([] as [string, Sec | undefined][]),
  ])
  const priv = (m?: string) => !m || m === '600' || m === '400' // no file: nothing to keep private
  const rows = ([[fleet.machine ?? 'This machine', here] as const, ...there] as [string, Sec | undefined][]).map(
    ([name, s]) => {
      if (!s) return { name, answered: false, problems: ["didn't answer (offline or updating)"] }
      const problems: string[] = []
      if (here.keyHash && s.keyHash !== here.keyHash)
        problems.push(
          s.keyHash
            ? 'has a different key: its copy of the settings is behind'
            : "doesn't have the key yet: its copy of the settings is behind",
        )
      if (s.keyEverywhere !== here.keyEverywhere)
        problems.push("doesn't follow the one-key setting yet: its copy of the settings is behind")
      if (!priv(s.secretsMode))
        problems.push(`the keys file can be read by others there (permissions ${s.secretsMode})`)
      if (!priv(s.loginMode)) problems.push(`its sign-in file can be read by others there (permissions ${s.loginMode})`)
      return { name, answered: true, hasKey: !!s.keyHash, problems }
    },
  )
  return c.json({
    checkedAt: new Date().toISOString(),
    hasKey: !!here.keyHash,
    keyEverywhere: here.keyEverywhere,
    machines: rows,
    ok: rows.every((r) => r.answered && !r.problems.length),
  })
})
/** Make the keys file private again on this machine and every other (Sync & security's fix). */
app.post('/accounts/:id/security/fix', async (c) => {
  const fix = async () => {
    const { chmod } = await import('node:fs/promises')
    await chmod(SECRETS_FILE, 0o600).catch(() => {})
  }
  await fix()
  if (machines.size) await ask('fixSecrets', {})
  return c.json({ ok: true })
})
app.get('/connections/where', async (c) => {
  const account = c.req.query('account') ?? 'claude'
  if (!machines.size) return c.json({ machines: [] })
  const [here, others, inHere, inThere] = await Promise.all([
    connectorsHere(account),
    ask<Record<string, string>>('has', { account }),
    signedInHere(account),
    ask<boolean>('signedIn', { account }),
  ])
  return c.json({
    machines: [fleet.machine, ...others.map(([n]) => n)],
    has: { [fleet.machine!]: here, ...Object.fromEntries(others.filter(([, r]) => r)) },
    // a machine that didn't answer (offline, or an older version) is said apart: neither signed in nor not
    signedIn: {
      [fleet.machine!]: inHere,
      ...Object.fromEntries(inThere.map(([n, r]) => [n, r === undefined ? null : !!r])),
    },
    // who it is on each machine, and who it should be (one account, one login)
    who: Object.fromEntries(Object.entries(loginsOf(account)).map(([m, w]) => [m, w ? loginText(w) : undefined])),
    login: accountOf(account).login ? loginText(accountOf(account).login) : undefined,
    off: Object.entries(loginsOf(account))
      .filter(([, w]) => w && accountOf(account).login && w !== accountOf(account).login)
      .map(([m]) => m),
    silent: [...others, ...inThere]
      .filter(([, r]) => r === undefined)
      .map(([n]) => n)
      .filter((n, i, a) => a.indexOf(n) === i),
  })
})
// which account takes the work: when it moves to a fallback (a plan window spent, a limit, a lapsed sign-in), an alert
// says so until it moves back, and the sidebar follows at once
let routedAs = ''
every(
  'routing',
  () => {
    const r = routing(),
      now = JSON.stringify(r.map((x) => [x.work, x.using, x.stuck]))
    if (now === routedAs) return
    const first = !routedAs
    routedAs = now
    const moved = r.filter((x) => x.using !== x.chosen),
      stuck = r.filter((x) => x.stuck)
    const names = (xs: typeof r) => [...new Set(xs.map((x) => x.chosenLabel))].join(' and ')
    const text = moved.length
      ? `${names(moved)} can't take work now (${moved[0].why ?? 'its limit or budget'}): ${[...new Set(moved.map((x) => x.label))].join(' and ')} stands in` +
        (stuck.length ? `; ${names(stuck)} work waits` : '')
      : stuck.length
        ? `${names(stuck)} can't take work now (${stuck[0].why}) and nothing is set to stand in: its work waits (Settings → Agents)`
        : undefined
    if (!first) console.log(`accounts: ${text ?? 'every kind of work is back on its own account'}`)
    condition('accounts', 'Accounts', text)
    bus.emit('health')
  },
  30_000,
)
// a run that has said nothing for a while: you hear about it, once per silence
bus.on('stalled', (key: string, label: string) => {
  const p = state.prs[key]
  if (p)
    alertAs(prTarget(p), {
      action: 'run-stuck',
      tone: 'warn',
      source: agentOf(label),
      detail: 'no output for 15 minutes',
    })
  else if (key.startsWith('exec:'))
    for (const id of state.execs[key.slice(5)]?.ids ?? [])
      alertAs(ticketTarget(id), {
        action: 'run-stuck',
        tone: 'warn',
        source: agentOf(label),
        detail: 'no output for 15 minutes',
      })
})

let exiting = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  // a deploy never waits for the agents' work: each run is saved as it stands and the next start continues it. It
  // only waits (5s at most) for them to exit and their last log lines to land, which the continued run reads back
  process.on(sig, async () => {
    if (exiting) return
    exiting = true
    shutdown()
    await drained()
    saveNow()
    server.close()
    process.exit(0)
  })
}

// last: root.route copies the routes app has right now, so every route must be registered above this
const root = new Hono()
// through the tailnet link, only the people allowed (access.ts); on this machine itself, as always
// by the name it was asked under (guard.ts): a page elsewhere that points a name of its own at this machine is refused
const extraHosts = () =>
  (setting('HOSTS') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
root.use('/*', async (c, next) => {
  if (hostOk(c.req.header('host'), extraHosts())) return next()
  console.warn(`refused: asked as ${c.req.header('host')} (add it to CONCIERGE_HOSTS if that is a name of yours)`)
  return c.text('Concierge is not served under this name. If it is yours, add it to CONCIERGE_HOSTS.', 403)
})
root.use('/*', async (c, next) => {
  const why = refuse(whoFrom((n) => c.req.header(n)))
  if (!why) return next()
  return c.req.path.startsWith('/api/')
    ? c.json({ error: why }, 403)
    : c.html(
        `<!doctype html><meta name="viewport" content="width=device-width"><title>Concierge</title><body style="font:15px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#333"><h1 style="font-size:20px">Not for you, yet</h1><p>${why.replace(/[<>&]/g, '')}</p></body>`,
        403,
      )
})
// a password, when set: anyone who reaches the dashboard can start agents that run commands and push
if (setting('PASSWORD'))
  root.use('/*', basicAuth({ username: setting('USER') ?? 'deck', password: setting('PASSWORD')! }))
// compressed (the bundle and the PR list shrink ~4x over a tailnet or a phone). The live event stream too, which is
// where the lists come from as a page connects (1-2 MB of JSON as it was sent): gzip that is flushed after every
// event, so nothing is held back (a plain compressor waits for more and the page sees nothing)
const squeeze = compress()
root.use('/*', async (c, next) => {
  if (!c.req.path.endsWith('/events')) return squeeze(c, next)
  await next()
  const body = c.res.body
  if (!body || !/\bgzip\b/.test(c.req.header('accept-encoding') ?? '') || c.res.headers.get('content-encoding')) return
  const z = createGzip({ flush: zconst.Z_SYNC_FLUSH })
  const out = new ReadableStream<Uint8Array>({
    start(ctrl) {
      z.on('data', (b: Buffer) => {
        try {
          ctrl.enqueue(new Uint8Array(b))
        } catch {
          /* the page went */
        }
      })
      z.on('end', () => {
        try {
          ctrl.close()
        } catch {
          /* closed */
        }
      })
      z.on('error', () => {
        try {
          ctrl.close()
        } catch {
          /* closed */
        }
      })
      void (async () => {
        const r = body.getReader()
        try {
          for (;;) {
            const { done, value } = await r.read()
            if (done) break
            z.write(value)
          }
        } catch {
          /* the page went */
        }
        z.end()
      })()
    },
    cancel() {
      void body.cancel().catch(() => {})
      z.destroy()
    },
  })
  const headers = new Headers(c.res.headers)
  headers.set('content-encoding', 'gzip')
  headers.delete('content-length')
  headers.append('vary', 'accept-encoding')
  c.res = new Response(out, { status: c.res.status, headers })
})
root.route('/', app)
// MSW's worker for a built Storybook that asks for it at the site's root (see /visuals/sb): the one beside the page that
// asks, found by its address; its scope is that page's folder (the page registers it so), never Concierge's own pages
root.get('/mockServiceWorker.js', async (c) => {
  // the Storybook that asks, by its address; the browser's own update checks don't say, and get any build's worker
  // (MSW's worker is the same file for a version). No Service-Worker-Allowed: each page registers it for its own folder,
  // under the root this address already allows, and one shared address serves every Storybook's folder
  const from = /\/api\/visuals\/sb\/([^/]+)\/([0-9a-f]{7,40})\/([^/]+)\//.exec(c.req.header('referer') ?? '')
  let path = from ? await storybookFile(from[1], from[2], `${from[3]}/mockServiceWorker.js`) : undefined
  if (!path) path = await anyWorker()
  if (!path) return c.body(null, 404)
  return new Response(await readFile(path), {
    headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' },
  })
})
/** Any built Storybook's MSW worker, the newest baseline's first. */
async function anyWorker(): Promise<string | undefined> {
  const { readdir } = await import('node:fs/promises')
  const { VISUALS_DIR } = await import('./visuals.ts')
  for (const slug of (await readdir(VISUALS_DIR).catch(() => [] as string[])).filter((x) => x.startsWith('repo-'))) {
    const shas = await Promise.all(
      (await readdir(join(VISUALS_DIR, slug)).catch(() => [] as string[])).map(
        async (x) => [x, (await stat(join(VISUALS_DIR, slug, x)).catch(() => undefined))?.mtimeMs ?? 0] as const,
      ),
    )
    for (const [sha] of shas.sort((x, y) => y[1] - x[1]))
      for (const book of await readdir(join(VISUALS_DIR, slug, sha, 'storybook')).catch(() => [] as string[])) {
        const p = await storybookFile(slug, sha, `${book}/mockServiceWorker.js`)
        if (p) return p
      }
  }
  return undefined
}
if (process.env.NODE_ENV === 'production') {
  const dist = new URL('../dist', import.meta.url).pathname
  // hashed file names: a browser keeps them for good and only index.html is asked for again
  root.use('/assets/*', async (c, next) => {
    await next()
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
  })
  root.use('/*', serveStatic({ root: dist }))
  root.get('/*', serveStatic({ path: `${dist}/index.html` }))
}

bus.setMaxListeners(50)
// runs and replies another machine made before it stopped, arrived late through the sync: shown, and queued ones start
afterMerge(() => {
  bus.emit('change')
  bus.emit('exec')
  pump()
})
const server = serve({ fetch: root.fetch, hostname: setting('HOST') ?? '127.0.0.1', port: config.port }, ({ port }) =>
  console.log(`Concierge on http://${setting('HOST') ?? '127.0.0.1'}:${port}`),
)
if ((setting('HOST') ?? '127.0.0.1') !== '127.0.0.1' && !setting('PASSWORD'))
  console.warn(
    'Concierge listens beyond this machine with no CONCIERGE_PASSWORD: only do this on a private network such as a tailnet',
  )
// every machine keeps a checkout of each watched repository: cloned at start, and again when config.json (synced) adds one
// what is missing here is known from the start (the clones themselves wait 15s): before, a page opened in those
// seconds took every repository for checked out on this machine
markClones()
setTimeout(() => void ensureClones(), 15_000).unref()
every('config and clones', () => reloadConfig().then(ensureClones), 5 * 60_000)

// --- Concierge as an agent in Linear (linearAgent.ts): a ticket delegated to it there starts its run here ---------------
const originOf = (c: { req: { header: (n: string) => string | undefined; url: string } }) => {
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host
  return `${c.req.header('x-forwarded-proto') ?? (/^(127\.|localhost)/.test(host) ? 'http' : 'https')}://${host}`
}
app.get('/linear/app', (c) => {
  return c.json({
    ...appStatus(),
    callback: callbackOf(originOf(c)),
    webhook: state.hooks?.url,
    door: hooksListening(),
  })
})
app.get('/linear/app/install', (c) => {
  try {
    return c.redirect(installUrl(originOf(c)))
  } catch (e) {
    return c.text((e as Error).message, 400)
  }
})
app.get('/linear/app/callback', async (c) => {
  const code = c.req.query('code'),
    st = c.req.query('state')
  if (!code || !st)
    return c.text(`Linear didn't approve the install${c.req.query('error') ? ` (${c.req.query('error')})` : ''}.`, 400)
  try {
    await finishInstall(code, st)
    return c.redirect('/')
  } catch (e) {
    return c.text((e as Error).message, 400)
  }
})
const runOfTicket = (id: string) =>
  Object.values(state.execs)
    .filter((r) => r.ids.includes(id))
    .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
const ticketUrl = (id: string) => `${appOrigin() ?? ''}/work#${encodeURIComponent(id)}`
async function onLinearSession(payload: Record<string, unknown>) {
  const ev = readEvent(payload)
  if (!ev) return
  const sessions = (state.linearSessions ??= {})
  const ticket = ev.ticket ?? sessions[ev.session]?.ticket
  const t = ticket ? ticketViews().find((x) => x.id === ticket) : undefined
  if (ev.kind === 'created') {
    // within ten seconds, or Linear shows the session as unresponsive
    await sayInLinear(ev.session, { type: 'thought', body: 'Starting an agent on it.' })
    if (!t || !ticket)
      return sayInLinear(ev.session, {
        type: 'error',
        body: `${ticket ?? 'This ticket'} isn't on the list of the person this Concierge belongs to: it only works on tickets assigned to them.`,
      })
    if (!t.repo)
      return sayInLinear(ev.session, {
        type: 'error',
        body: `No repository is set for ${t.team} tickets in Concierge.`,
      })
    sessions[ev.session] = { ticket, at: new Date().toISOString() }
    save()
    void linkBack(ev.session, ticketUrl(ticket))
    if (ticketBusy(ticket))
      return sayInLinear(ev.session, {
        type: 'thought',
        body: 'An agent is already working on it: what it ends with will show here.',
      })
    if (
      !enqueueExec([ticket], t.repo, false, {
        byYou: true,
        ...(ev.text?.trim() && { said: ev.text.trim().slice(0, 6000) }),
      })
    )
      return sayInLinear(ev.session, {
        type: 'error',
        body: 'The run could not be started. Open Concierge to see why.',
      })
    return
  }
  if (!t || !ticket) return
  const run = runOfTicket(ticket)
  if (ev.kind === 'stop') {
    if (run && (run.state === 'running' || run.state === 'queued')) cancelExec(run.id)
    return sayInLinear(ev.session, { type: 'response', body: 'Stopped.' })
  }
  const words = ev.text?.trim().slice(0, 6000)
  if (!words) return
  if (sessions[ev.session]) {
    sessions[ev.session].told = undefined
    save()
  }
  rememberSaid(`ticket:${ticket}`, words)
  if (run) replyRun(run, words)
  else if (t.repo) enqueueExec([ticket], t.repo, false, { byYou: true, said: words })
}
// what a session's run ended with is said in Linear, once (with publishing off: only that it ended)
let linearTellAt: NodeJS.Timeout | undefined
bus.on('exec', () => {
  if (!state.linearSessions || !appStatus().installed || fleet.elsewhere()) return
  clearTimeout(linearTellAt)
  linearTellAt = setTimeout(() => {
    const week = Date.now() - 7 * 86_400_000
    for (const [session, s] of Object.entries(state.linearSessions ?? {})) {
      if (Date.parse(s.at) < week) {
        delete state.linearSessions![session]
        continue
      }
      const run = runOfTicket(s.ticket),
        mark = run && `${run.id}:${run.state}`
      if (!run || s.told === mark) continue
      const words = endWords(
        {
          id: run.id,
          state: run.state,
          summary: run.summary,
          asks: pendingOf(run.next) > 0 ? run.summary : undefined,
          prs: run.prs.map((p) => p.url),
        },
        publishOn() || !gateOn(),
        ticketUrl(s.ticket),
      )
      if (!words) continue
      s.told = mark
      save()
      void sayInLinear(session, words)
    }
  }, 2000)
  linearTellAt.unref?.()
})
