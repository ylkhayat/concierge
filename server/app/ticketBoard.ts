// --- exec mode: your Linear tickets, shipped by the configured exec command ---------------------
import { asTicket, isDraft } from '../drafts.ts'
import { openDrafts, publishDraft } from './newTask.ts'
import { runTag } from '../gate.ts'
import { shrinkPool } from '../worktree/pool.ts'
import { readFile, stat } from 'node:fs/promises'
import { openTasks, view as bgView, type BgTask } from '../background.ts'
import { join } from 'node:path'
import { scanSkills } from '../skillScan.ts'
import { allowClone, setupRoutes, setupView } from '../routes/setup.ts'
import { shippedByMerge, component } from '../work.ts'
import { actionsFor, runAction } from '../actions.ts'
import { getMe, gh, prHealth, prHealthMany } from '../github.ts'
import { commentOnIssue, issueOf, myIssues } from '../issues.ts'
import {
  bucketOf,
  forgetTickets,
  handedBack,
  hasKey,
  myTickets,
  postComment,
  ticketsById,
  type Bucket,
  type Ticket,
} from '../linear.ts'
import { execCommand, gate, repoFor, settledIn, stackOrder, ticketStacks, type TicketStack } from '../exec.ts'
import { sentryEnv, sentryRef, textEnv, type Env } from '../envOf.ts'
import { activeHandover, mainOf, type TicketHandover } from '../handover.ts'
import { condition } from '../conditions.ts'
import { pins } from '../pins.ts'
import { homedir } from 'node:os'
import { fleet } from '../fleet.ts'
import { machines, hosted, signInsThere, token as machineToken } from '../machines.ts'
import { accountToken, sharedNow } from '../sharedEnv.ts'
import { tailOf } from '../runner.ts'
import {
  tell,
  queuedWhy,
  loadActivity,
  ticketActivity,
  bus,
  note,
  cancelExec,
  runAgain,
  enqueueExec,
  ticketBusy,
} from '../runner.ts'
import { load, stop, stoppedRuns } from '../load.ts'
import { azureNote } from '../azure.ts'
import {
  claudeAuth,
  claudeLoginState,
  finishClaudeLogin,
  keepClaudeAuth,
  lapsedLogins,
  startClaudeLogin,
  stopUsingLogin,
} from '../claudeLogin.ts'
import { cleanWorktrees, worktrees } from '../worktree/cleanup.ts'
import { poolAll } from '../worktree/slots.ts'
import { phaseDoing } from '../../src/phases.ts'
import { planStacks, valid, validPrep, type Prep } from '../plan.ts'
import { fill, saveConfig, userConfig } from '../config.ts'
import { settingsFresh, peers as replicaPeers } from '../replica.ts'
import { call } from '../worker.ts'
import {
  accountOf,
  accounts,
  identityOf,
  setIdentity,
  watchOllamas,
  prepareHome,
  readOpenaiAuth,
} from '../providers.ts'
import { orgSkills, setMode, syncOrgSkills } from '../orgSkills.ts'
import { factsFor } from '../factsNow.ts'
import { slot } from '../roles.ts'
import { suggestCompliance } from '../complianceScan.ts'
import { allowed as allowedLogins } from '../access.ts'
import { missingError, missingFor, skillFile } from '../setup.ts'
import { launchesNow, launchOf, listed, PURPOSE_DOING, quietOf } from '../launches.ts'
import { config, save, slow, state, type ExecRun, addSpend } from '../store.ts'
import { tailnetOwner } from '../tailscale.ts'
import { runs as pastRuns, stateEpoch } from '../lifecycle.ts'
import { pastOf } from '../agentHistory.ts'
import { execTask, jobTask, PURPOSE_TASK } from '../runRecord.ts'
import { stateOfPr, type Silent } from '../../shared/workState.ts'
import { shq } from '../shell.ts'
import { connectionsRoutes } from '../routes/connections.ts'
import { codebaseRoutes } from '../routes/codebase.ts'
import { syncStatuses } from '../linearSync.ts'
import { SIGN_IN } from '../signinRules.ts'
import { claudeWho, forgetRemoved, lapsedSignIns } from '../signin.ts'
import { every } from '../every.ts'
import { bodyOf } from '../routes/validate.ts'
import { StartRun, TicketAction, Words } from '../../shared/api.ts'
import { settingsRoutes } from '../routes/settings.ts'
import { correctionRoutes } from '../routes/corrections.ts'
import { dropLeases, shipTogether, startBatch, wakeKey } from './alertsFeed.ts'
import { alignLater, pushConnectors } from './align.ts'
import { continueExec } from './answers.ts'
import { type Queued, doPoll, healthView, views } from './core.ts'
import { liveFor, replanningWhy } from './drivers.ts'
import { type Linked, linksOfTicket } from './linked.ts'
import { awayHere, scopeOf } from './scopeView.ts'
import { recordPatch, watchFeed } from './stream.ts'
import { isOpen, prKey, prStateOf, settleHandovers } from './ticketHandover.ts'
import { logged, resume } from './webhookIntake.ts'
import { app, workEdges } from './works.ts'
import { commandFor } from '../skillScan.ts'
import { planHold } from '../plans.ts'
import { snoozedView, ticketSig, type Snoozed } from '../snooze.ts'

export type PrHealth = Awaited<ReturnType<typeof prHealth>>
export let issuesAt = 0 // when your GitHub issues were last searched (the ticket sync)
export const execBoard: {
  tickets: Ticket[]
  health: Record<string, PrHealth>
  at?: string
  error?: string
  polling: boolean
} = { tickets: [], health: {}, polling: false }

export type TicketPr = Ticket['prs'][number] & Partial<PrHealth>
export type TicketView = Omit<Ticket, 'prs'> & {
  replanning?: string
  cut?: true
  aside?: boolean
  snoozed?: Snoozed // out of the Inbox until it changes or a time comes (snooze.ts)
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
  silent?: Silent // its agent stopped saying anything (shared/workState.ts)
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
export const envAsked = new Set<string>()
export function envOf(t: Ticket): Env & { asking?: boolean } {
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
export function askEnv(t: Ticket) {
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
export let latestRuns: { epoch: number; at: number; by: Map<string, ExecRun> } | undefined
export function latestRun(id: string) {
  if (!latestRuns || latestRuns.epoch !== stateEpoch || Date.now() - latestRuns.at > 2000) {
    const by = new Map<string, ExecRun>()
    for (const r of Object.values(state.execs))
      for (const t of r.ids) if (!by.has(t) || r.queuedAt > by.get(t)!.queuedAt) by.set(t, r)
    latestRuns = { epoch: stateEpoch, at: Date.now(), by }
  }
  return latestRuns.by.get(id)
}
export const prsOf = (t: Ticket, run = latestRun(t.id)) =>
  (
    [...t.prs, ...(run?.prs ?? []).filter((p) => p.repo in config.repos)].filter(
      (p, i, a) => a.findIndex((q) => q.url === p.url) === i,
    ) as Ticket['prs']
  ).map((p) => ({ ...p, title: p.title ?? t.prs.find((q) => q.url === p.url)?.title }))
// built once for the PR list and the board together (both read it on every change), kept half a second
export let ticketCache: { at: number; v: TicketView[] } | undefined
/** The kept list is thrown away: the next reader builds it again (another part changed what it shows). */
export const dropTicketCache = () => {
  ticketCache = undefined
}
/** The board changed outside a read of the trackers (a draft made or published): the next view is built anew. */
export const forgetBoard = () => {
  ticketCache = undefined
}
export function ticketViews(): TicketView[] {
  if (ticketCache && Date.now() - ticketCache.at < 500) return ticketCache.v
  ticketCache = { at: Date.now(), v: buildTicketViews() }
  return ticketCache.v
}
export function buildTicketViews(): TicketView[] {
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
      ...(run?.state === 'running' && !settled && { silent: silent.get(`exec:${run.id}`) }),
      bucket: settled === 'parked' && bucket !== 'closed' && bucket !== 'handed' ? ('needs-you' as const) : bucket,
      pr,
      linked: linksOfTicket(t, `${run?.summary ?? ''}\n${t.lastComment?.body ?? ''}`),
      ...(h && { handed: handedView(h, all) }),
    }
  })
  // the tickets that ship together (their PRs stacked on GitHub, or one run's), for the list to keep as one
  const stacks = ticketStacks(views, (k) => state.prs[k]?.stack)
  const sigOf = (key: string) => sigOfTicketKey(key, views, stacks)
  const snoozedOf = (id: string): Snoozed | undefined => {
    if (!state.snoozed) return undefined
    const group = stacks.get(id)
    for (const k of [`ticket:${id}`, ...(group ? [`stack:ticket:${group.key}`] : [])]) {
      const s = snoozedView(state.snoozed[k], () => sigOf(k))
      if (s) return s
    }
    return undefined
  }
  // dimmed for now: until its state moves on (another bucket), then it's back to normal by itself
  return views.map((v) => ({
    ...v,
    stack: stacks.get(v.id),
    aside: !!state.aside?.some(
      (k) => k === `ticket:${v.id}` || (!!stacks.get(v.id) && k === `stack:ticket:${stacks.get(v.id)!.key}`),
    ),
    snoozed: snoozedOf(v.id),
    pinned: `ticket:${v.id}` in pins(),
    dimmed: state.dimmed?.[v.id] === v.bucket,
  }))
}
/** The fingerprint of a ticket or of the tickets that ship together ("ticket:<id>", "stack:ticket:<key>") as they are. */
export function sigOfTicketKey(
  key: string,
  views: Parameters<typeof ticketSig>[0] = ticketViews(),
  stacks?: Map<string, TicketStack>,
): string | undefined {
  const of = key.startsWith('stack:ticket:') ? key.slice('stack:ticket:'.length) : undefined
  const group = (t: (typeof views)[number]) => (stacks ? stacks.get(t.id) : (t as TicketView).stack)?.key
  const found = views.filter((t) => (of === undefined ? `ticket:${t.id}` === key : group(t) === of))
  return found.length ? ticketSig(found) : undefined
}
export const handedView = (h: TicketHandover, all: TicketPr[]): HandedView => {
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
export const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t)
/**
 * A ticket as the board sends it: the run without what only the server reads (its prompt, plan, brief, handovers), and
 * a done one without its long text. Measured: 2 MB a send before, most of it closed tickets' descriptions and runs'
 * prompts, sent again on every change.
 */
export function slimTicket(t: TicketView): TicketView & { cut?: true } {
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
export const execHub = (() => {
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
    bus.emit('lists')
  }
  // (with no page open nothing is rebuilt: join brings the board up to date)
  bus.on('exec', () => {
    if (pages.size) soon ??= setTimeout(refresh, 1000)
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
    /** The board's tickets as the pages have them. */
    tickets: () => full?.tickets ?? [],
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
export const execView = () => ({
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

export const TICKET_ID = /\b[A-Z]{2,5}-\d+\b/g
export const REREAD = 10 * 60_000
export const notFound = new Set<string>() // ids Linear doesn't have: not asked again until a restart
// when each was last read, in memory: stamped on the stored ticket it made every re-read a change to save and to send
// to the other machines, though nothing in the ticket had changed (nine tenths of the change log were these)
export const refReadAt = new Map<string, number>()
/**
 * The tickets named here that aren't on your Linear list any more: one you handed over (still yours to drive, never
 * picked) or one closed (only its name and page, for the standup and the runs that name it). Named by a run, a written
 * standup or one of your PRs' titles; once nothing names one, it is dropped. Each re-read at most every 10 minutes.
 */
export async function offList(mine: Ticket[]): Promise<Ticket[]> {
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

export const healthAt = new Map<string, number>()
/**
 * On a machine that follows, the tickets are the main machine's: only that one reads Linear, so this one's own list
 * was empty and its page showed none. Taken whole, once a minute, over the machines' own link.
 */
export async function followTickets() {
  if (!fleet.machine || fleet.mayWrite()) return
  const main = (await replicaPeers()).find((p) => p.active)
  if (!main) return
  const b = await call<typeof execBoard>(main.base, machineToken(), 'POST', '/x/tickets', {}, 20_000).catch(
    () => undefined,
  )
  if (!b || !Array.isArray(b.tickets)) return
  Object.assign(execBoard, { tickets: b.tickets, health: b.health ?? {}, at: b.at, error: b.error })
  bus.emit('exec')
}

export async function pollTickets() {
  openDrafts() // (their repositories are known before anything is read: a tracker that fails must not lose them)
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
    // and the tasks held here until they are published (drafts.ts): tickets nobody outside can see
    const tickets = [...linear, ...issues, ...openDrafts().map(asTicket)]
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

// picked tickets, checked: every id well-formed, mapped to a repo with a checkout, none already running
export function pickedTickets(
  ids: unknown,
): { error: string; code: 400 | 409 } | { id: string; title: string; description: string; repo: string }[] {
  if (!Array.isArray(ids) || !ids.length || ids.some((i) => typeof i !== 'string' || !/^[A-Z][A-Z0-9]*-\d+$/.test(i)))
    return { error: 'Pick one or more tickets', code: 400 }
  if (!config.exec.command && !(ids as string[]).every((i) => issueOf(i) || isDraft(i)))
    return { error: 'Set the command that ships tickets in Settings → Workflows', code: 400 }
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
export const noteOf = (n: unknown) => (typeof n === 'string' ? n.trim().slice(0, 2000) : '')
export async function execAction(t: Ticket, action: string, note = '') {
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
export type TicketScope = 'this' | 'stack' | 'all'
export function ticketTools(id: string) {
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
  add(fleet.machine ?? 'this machine', [...lapsedLogins(), ...lapsedSignIns()])
  for (const [m, s] of signInsThere()) add(m, s.lapsed)
  // only the accounts that have work (picked for some, in the order, or a repository's): an idle one is no news
  const used = new Set(
    [
      ...Object.values(config.providers?.use ?? {}),
      ...(config.providers?.fallback ?? []),
      ...Object.values(config.repoAccounts ?? {}),
    ].filter(Boolean) as string[],
  )
  const off = [...where].filter(([id]) => used.has(id))
  const lines = off.map(
    ([id, ms]) =>
      `${accountOf(id).label} isn't signed in on ${ms.join(' and ')}: ${
        accountToken(id)
          ? 'its runs there use its fallback token, without its claude.ai connectors'
          : accountOf(id).kind === 'claude'
            ? 'that machine takes none of its work (add a fallback token so it never stops)'
            : 'that machine takes none of its work'
      }`,
  )
  condition(
    'login-lapsed',
    lines.length
      ? {
          title:
            off.length === 1
              ? `${accountOf(off[0][0]).label} is signed out on ${off[0][1].join(' and ')}`
              : `${off.length} accounts are signed out`,
          text: `${lines.join('; ')}.`,
        }
      : undefined,
  )
}
// the organization's skills: mirrored for every machine, offered to every run (orgSkills.ts)
export const syncSkills = () =>
  fleet.elsewhere()
    ? Promise.resolve()
    : syncOrgSkills().catch((e) => console.warn('org skills:', (e as Error).message))
// The Running view: every agent at work or queued, any run something it started still runs for (or ended unread), and
// the worktrees they hold (worktree/slots.ts). Each background list itself is read from the run's own /background.
// what kind of work a PR's run is at, in the words the Agents view shows under its row
export const JOB_DOING: Record<string, string> = {
  review: 'Reviewing',
  revise: 'Revising',
  post: 'Posting the review',
  approve: 'Approving',
  publish: 'Publishing',
  reply: 'Replying',
}
// a side mission ended: a run that finished while a command it left running (nohup, setsid, &) still ran was waiting
// for its results, so it is told once the command ends, to read them and carry on: a PR's run, a ticket's or a stack's.
// And one that has printed nothing for a while is said on its run's feed, once, so a hung one is seen. ponytail: this
// machine's runs, read once a minute
export const QUIET_MIN = 20
/** The automatic cleanup: after a PR closes (only its worktrees), and every hour on each machine (everything the rules allow). */
export async function autoClean(why: string, only?: Parameters<typeof cleanWorktrees>[0]) {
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
export const sweep = () => {
  // a worker sweeps only while it runs nothing for the control plane: it can't tell which worktrees those runs use
  // (and the sweep never takes one with uncommitted or unpushed work either way)
  if (
    (fleet.elsewhere() && hosted().size) ||
    !state.autoClean ||
    Date.now() - Date.parse(state.lastSweepAt ?? '0') < 3600_000
  )
    return
  state.lastSweepAt = new Date().toISOString()
  save('lastSweepAt') // claimed first: a slow sweep is not started twice
  void autoClean('hourly sweep')
}
// who may open it through the tailnet link: the list, and changes to it (never empty while someone is on it: the last
// one can't be removed from a request through the link, so the owner can't lock themselves out)
// nobody allowed through the link yet, and the tailnet is one person's (every untagged device signed in as one login):
// that person, without waiting for them to open it first. Checked every minute on the main server
export const ownerIn = () => {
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
/**
 * Whose plan a Claude account spends: the claude.ai login's email, organization and tier. A setup token says none of
 * that (Anthropic doesn't tell a token's owner): for one, when it was set and by whom. Two accounts signed in as the
 * same claude.ai login are one plan under two names (samePlanAs).
 */
export async function whoOf(a: { id: string; home?: string }) {
  const auth = await claudeAuth(a.home)
  const token = !a.home && !auth.usingLogin ? sharedNow().CLAUDE_CODE_OAUTH_TOKEN : undefined
  const who = claudeWho(a, auth)
  if (who) setIdentity(a.id, who)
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
export const twinOf = (id: string) =>
  accounts().find(
    (x) =>
      x.kind === 'claude' &&
      x.id !== id &&
      identityOf(x.id)?.startsWith('login:') &&
      identityOf(x.id) === identityOf(id),
  )
// who each Claude account is now, read every 5 minutes too: a sign-in changed elsewhere (Connections, a new token)
// shows in its plan and limits without opening Settings
export const readIdentities = () =>
  Promise.all(
    accounts()
      .filter((a) => a.kind === 'claude')
      .map((a) => whoOf(a).catch(() => undefined)),
  ).then(() => {
    // two accounts signed in as one claude.ai login: one plan under two names, so neither adds anything to the other
    const twins = accounts().filter((a) => a.kind === 'claude' && twinOf(a.id))
    condition(
      'same-plan',
      twins.length
        ? `${twins.map((a) => a.label).join(' and ')} are signed in as the same claude.ai account (${identityOf(twins[0].id)!.slice(6).split('|')[0]}), so they share one plan. Sign one in to another account (Settings → Accounts → Sign in again, approved in a browser signed in to that account).`
        : undefined,
    )
  })

/** The runs GET /running lists: every PR job and exec run that is at work, waits to, or left something going (a
 *  background task, a watch). Unsorted. The front desk's ledger is built from the same list (app/frontDesk.ts). */
export function runningRuns() {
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
    kind: 'pr' | 'exec' | 'plan' | 'other'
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
    task?: string // what it is for, in a word or two: Revise, Ship (runRecord.ts)
    repo?: string
  }[] = []
  // parent: whom a side quest works for (it is drawn under it); helpers: the agents it fanned out, still at work
  const add = (
    key: string,
    kind: 'pr' | 'exec' | 'plan' | 'other',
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
    task?: string,
    repo?: string,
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
      ...(task && { task }),
      ...(repo && { repo }),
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
        j && jobTask(j),
        p.repo,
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
        execTask(r),
        r.repo,
      )
  }
  // a planner at work on a plan: an agent as any other, so the chat box of its page and the count of agents say it
  for (const p of Object.values(state.plans ?? {}))
    if (p.busy)
      add(
        `plan:${p.id}`,
        'plan',
        p.id,
        p.title,
        'running',
        p.at,
        undefined,
        undefined,
        undefined,
        'Planning',
        undefined,
        p.sessionId,
        'Plan',
      )
  // every other model run of this process (launches.ts): one its own engine lists above is found by what it works
  // for; a pull request with a run and no job is listed as that pull request's; the rest by what they are for
  for (const l of launchesNow().filter(listed)) {
    const key = l.work?.key ?? `run:${l.id}`
    if (runs.some((r) => r.key === key)) continue
    const pr = state.prs[key],
      doing = PURPOSE_DOING[l.purpose] ?? 'Working'
    const task = PURPOSE_TASK[l.purpose]
    if (pr)
      add(
        key,
        'pr',
        key,
        `#${pr.number} ${pr.title}`,
        'running',
        l.at,
        undefined,
        undefined,
        undefined,
        l.work?.label || doing,
        undefined,
        undefined,
        task,
        pr.repo,
      )
    else
      add(
        key,
        'other',
        l.id,
        l.work?.label || doing,
        'running',
        l.at,
        undefined,
        undefined,
        undefined,
        doing,
        undefined,
        undefined,
        task,
      )
  }
  return runs
}

/** The runs that said nothing in the middle of their turn when last asked, by key: each one's work needs you
 *  (shared/workState.ts), and the signals count it as stuck. */
export const silent = new Map<string, Silent>()
/** The runs, with what each does in a quiet moment (busy in a long command, or not responding), and what it answered
 *  when you asked (launches.ts). */
export async function hearRuns(runs = runningRuns()) {
  const heard = await Promise.all(
    runs.map(async (r) => {
      const l = r.state === 'running' ? launchOf(r.key) : undefined
      return { ...r, ...(l && (await quietOf(l))), ...(l?.asked && { asked: l.asked }) }
    }),
  )
  const now = heard.flatMap((r): Silent[] => ('quiet' in r && r.quiet ? [{ key: r.key, ...r.quiet }] : []))
  if (now.length !== silent.size || now.some((s) => silent.get(s.key)?.since !== s.since)) {
    silent.clear()
    for (const s of now) silent.set(s.key, s)
    bus.emit('silent')
    // its pull request or ticket stands otherwise now: the lists are built again
    forgetBoard()
    bus.emit('change')
    bus.emit('exec')
  }
  return heard
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startTicketBoard() {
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
    return sent === 'idle'
      ? c.json({ error: 'That run is not running', code: 'busy' }, 409)
      : c.json({ ok: true, sent })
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
    // a ticket of a plan that waits for another plan, or that was replaced: held once, with the reason (plans.ts)
    const held = b.body.anyway ? undefined : planHold(picked.map((t) => t.id))
    if (held) return c.json({ error: held, code: 'plan-waits' }, 409)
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
    const lacks = missingFor(
      action === 'reply' ? slot('exec') : config.exec.actions.find((x) => x.id === action)?.prompt,
    )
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
    if (!config.exec.command)
      return c.json({ error: 'Set the command that ships tickets in Settings → Workflows' }, 400)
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
  every('login notice', () => loginNotice(), 60_000)
  // every account's folder has its links on this machine too (they are made where the account was added, and don't travel)
  // and an account added on another machine since: its folder is made here within a minute, not at the next restart
  const prepared = new Set<string>()
  const prepareHomes = () => {
    for (const a of accounts()) {
      if (!a.home || prepared.has(a.home) || !SIGN_IN[a.kind].folder) continue
      prepared.add(a.home)
      const home = a.home
      void prepareHome(home, a.kind as 'claude' | 'openai' | 'gemini').catch((e) => {
        prepared.delete(home)
        console.warn(`accounts: ${a.label}: ${(e as Error).message}`)
      })
    }
  }
  const folders = () => {
    prepareHomes()
    // only on settings this machine knows are current: an old copy could name an account that is one again
    if (settingsFresh())
      void forgetRemoved(
        userConfig().removedAccounts,
        accounts().map((a) => a.id),
      )
  }
  folders()
  every('account folders', folders, 60_000)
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
  // the agents' worktree pool on every machine (worktree/slots.ts): the Circuit shows which one each PR is worked in
  app.get('/pool', async (c) => c.json(await poolAll()))
  // a task held in Concierge is published: it becomes a real ticket (your click: publish.ts CLICKS), and keeps its runs
  app.post('/drafts/:id/publish', async (c) => {
    const r = await publishDraft(c.req.param('id'))
    if (!r.ok) return c.json({ error: r.error }, r.status)
    forgetTickets()
    void pollTickets()
    return c.json({ id: r.id })
  })
  // the agents no longer at work (agentHistory.ts), for "Earlier": a line each
  app.get('/agents/history', async (c) => {
    const days = Math.min(90, Number(c.req.query('days')) || 30)
    const tickets = new Map(ticketViews().map((t) => [t.id, t.title]))
    const kept = (state.assistant?.kept ?? []).filter((k) => Date.now() - k.at < days * 864e5)
    const prs = new Map(views().map((v) => [v.id, stateOfPr(v).state]))
    return c.json(
      pastOf(Object.values(state.runs ?? {}), await pastRuns(days), kept, {
        pr: (id) => state.prs[id]?.title,
        ticket: (id) => tickets.get(id),
        now: (id) => prs.get(id),
      }),
    )
  })
  app.get('/running', async (c) => {
    const runs = runningRuns()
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
    const heard = await hearRuns(runs)
    return c.json({
      runs: heard.sort(
        (a, b) =>
          Number(b.state !== 'done') - Number(a.state !== 'done') || (b.since ?? '').localeCompare(a.since ?? ''),
      ),
      slots,
      jobs: { on: state.settings.jobMachine ?? fleet.machine ?? 'this machine', hosts },
    })
  })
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
  setTimeout(sweep, 2 * 60_000) // after boot, once restarted work has settled
  every('worktree sweep', sweep, 10 * 60_000)
  // the agents' worktree pool shrinks back to its warm few (worktree/pool.ts shrinkPool); leased ones are never touched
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
  setupRoutes(app, { alignLater: (only) => alignLater(only) })
  correctionRoutes(app, { workOf: (key) => component(key, workEdges) })
  settingsRoutes(app, {
    doPoll,
    pollTickets,
    allowClone: (...a: Parameters<typeof allowClone>) => allowClone(...a),
    alignLater: (...a: Parameters<typeof alignLater>) => alignLater(...a),
    setupView: (...a: Parameters<typeof setupView>) => setupView(...a),
    healthView: (...a: Parameters<typeof healthView>) => healthView(...a),
  })
  app.get('/compliance/suggest', async (c) => c.json(await suggestCompliance(c.req.query('fresh') === '1')))
  setTimeout(ownerIn, 10_000).unref()
  every('owner', ownerIn, 60_000)
  // who does the work: accounts (Claude, OpenAI, Llama; more of each, every one signed in on its own), one per kind of
  // work, the fallback order, budgets, models, and what each spent today (providers.ts)
  void readOpenaiAuth()
  every('openai auth', () => readOpenaiAuth(), 10 * 60_000)
  void watchOllamas()
  every('ollama watch', () => watchOllamas(), 60_000)
  setTimeout(() => void readIdentities(), 5_000).unref()
  every('identities', () => readIdentities(), 5 * 60_000)
}
