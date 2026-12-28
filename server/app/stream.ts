import { HOOKS_DIR } from '../gate.ts'
import { stat, writeFile } from 'node:fs/promises'
import { stopOf as bgStopOf, viewOf as bgViewOf, type BgTask } from '../background.ts'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { live } from '../live.ts'
import { createLog, startBeat } from '../eventLog.ts'
import { resumeInterrupted, runAction } from '../actions.ts'
import { forgetTickets } from '../linear.ts'
import { alertAs, alerts } from '../alerts.ts'
import { condition } from '../conditions.ts'
import { gistOf } from '../../shared/alerts.ts'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { fleet } from '../fleet.ts'
import { selfPatch } from '../scope.ts'
import { serve as serveMachine, slotsHere, hosted, statsHere } from '../machines.ts'
import { accountToken, local as localKeys } from '../sharedEnv.ts'
import { heldAfter } from '../runner.ts'
import {
  bus,
  cancel,
  note,
  followUnfollowed,
  cancelExplain,
  enqueue,
  enqueueBase,
  enqueueExplain,
  pump,
  type Activity,
} from '../runner.ts'
import { ownUsage } from '../load.ts'
import { keepAccountLogins, onFallbackToken } from '../claudeLogin.ts'
import { checkSignIns, lapsedSignIns, signedIn } from '../signin.ts'
import { SECRETS_FILE } from '../scrub.ts'
import { applyConnectors } from '../connections.ts'
import { poolHere } from '../pool.ts'
import { accountOf, accounts, identityOf } from '../providers.ts'
import { drain as drainFixes, taken as takenFixes } from '../fixes.ts'
import { jobCheck, jobText, startJob, type Watch } from '../watch.ts'
import { ask as joinAsk, hello as joinHello, status as joinStatus } from '../join.ts'
import { config, prune, save, slow, state, STATE_DIR, snapshotNow } from '../store.ts'
import { refusedForLimit } from '../usage.ts'
import { transition } from '../lifecycle.ts'
import { sweep as expireOld } from '../retention.ts'
import { linearChanged } from '../linearSync.ts'
import { every } from '../every.ts'
import { unawaited } from '../unawaited.ts'
import { JOB, agentOf, jobTail, prTarget, ticketTarget } from './alertsFeed.ts'
import { alignHere, connectorsHere, signinHere } from './align.ts'
import { REPLY_NOTE, continueExec } from './answers.ts'
import { type PrView, doPoll, healthView, views } from './core.ts'
import { awayHere, scopeOf } from './scopeView.ts'
import { publishStack } from './selfCheck.ts'
import { noticesFor, signals } from './signals.ts'
import { execHub, loginNotice, pollTickets } from './ticketBoard.ts'
import { forgetMachine } from './webhookSetup.ts'
import { app } from './works.ts'
import { replicaExtras } from '../replica.ts'

// the live stream's memory (eventLog.ts): the patches and 'stale' events it sent, numbered, so a page that comes back
// after a drop is sent only what it missed (or told to start over: 'resync')
export const log = createLog({ max: 1000 })
export const boot = log.boot
export const recordPatch = (event: 'prs-patch' | 'exec-patch', data: string): string => log.record(event, data)
// what changed, by API path: gathered for a moment so a burst of saves is one message, said once to every page, and
// remembered like a patch (a page that missed it reads those paths again)
const staleSubs = new Set<(data: string, id: string) => void>()
let stalePending = new Set<string>(),
  staleFlush: ReturnType<typeof setTimeout> | undefined
const onStale = (paths: string[]) => {
  for (const x of paths) stalePending.add(x)
  staleFlush ??= setTimeout(() => {
    staleFlush = undefined
    const data = JSON.stringify([...stalePending])
    stalePending = new Set()
    const id = log.record('stale', data)
    for (const send of staleSubs) send(data, id)
  }, 250)
}

export const prsHub = (() => {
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
    bus.emit('lists')
  }
  // a run's burst of changes is one rebuild: views() is the server's heaviest read. With no page open there is none:
  // the first to join has the list brought up to date, and one that comes back gets what changed meanwhile as one patch
  bus.on('change', () => {
    if (pages.size) soon ??= setTimeout(refresh, 400)
  })
  // (as the board's: a safety net for what changes without saying; it was every 4s, the server's heaviest read)
  every(
    'pr views',
    () => {
      if (pages.size) refresh()
    },
    30_000,
  )
  return {
    /** The list as the pages have it. */
    list: () => list,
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

// what a page reads as it starts, in one answer (the page asks for these by path; lib.ts takes each from here once)
export const BOOT_READS = ['/setup?light=1', '/roles', '/repos/held']
// what every page gets the same: built once for all of them (each page built its own copy of the health before, and
// each of a run's lines was turned into text once per page)
export const everyPage = new Set<(event: 'health' | 'activity', data: string, feed?: string) => void>()
// which feeds each connected page has read (and so keeps up to date): a run's lines go to those pages only. Before, every
// line of every run went to every tab, three or four times for a run of several tickets (its own feed and each
// ticket's). A page says so by reading a feed with its stream's id (?sid=&watch=); one that never does (a tab from
// before this, a script) gets every line, as before. null: too many to list, so everything
export const watching = new Map<string, Set<string> | null>(),
  streams = new Set<string>()
export function watchFeed(c: Context) {
  const sid = c.req.query('sid'),
    id = c.req.query('watch')
  if (!sid || !id || !streams.has(sid)) return
  const w = watching.get(sid)
  if (w === null) return
  if (!w) watching.set(sid, new Set([id]))
  else if (w.size >= 500) watching.set(sid, null)
  else w.add(id)
}
export let healthSoon: ReturnType<typeof setTimeout> | undefined
export const stoppedRestarts = (s?: string) => !!s && /restarts in a row/.test(s)
// a merged or closed PR's queued or running work is pointless, and nothing on screen could cancel it any more. Not
// what you asked for on it after it closed: that is new work (sendReply, followUpNote), which is the point
export function dropClosed() {
  for (const p of Object.values(state.prs)) {
    if (!p.closed) continue
    if ((p.job?.state === 'queued' || p.job?.state === 'running') && !p.job.followUp) cancel(p)
    if (p.explain?.state === 'queued' || p.explain?.state === 'running') cancelExplain(p)
  }
}
// your skills, kept current from their repo (fast-forward only: local edits are never overwritten)
// the control plane only: ~/.claude is synced, and two machines pulling into it would fight
export const pullSkills = () =>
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
// what the runs leave on disk, by its keeping (retention.ts): a few minutes after a start, then daily. Off until
// CONCIERGE_RETENTION=1: until then it only says what would go
export const expireNow = () =>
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
// a copy of the state a day, seven kept (store.ts): what a start falls back to if the file is damaged
export const copyState = async () => {
  try {
    const f = await snapshotNow()
    if (f) console.log(`state: kept a copy (${f})`)
  } catch (e) {
    console.warn(`state: couldn't keep a copy: ${(e as Error).message}`)
  }
}
// the accounts this machine can run (signed in here, or its Ollama up): checked every minute, so a run is only sent
// to a machine that can do it
export let canHere: string[] = []
export const readCan = async () => {
  if (!fleet.elsewhere()) return // only a worker is asked
  const out: string[] = []
  const down = new Set(lapsedSignIns()) // a sign-in that stopped working here: none of its work, whatever its file says
  for (const a of accounts())
    if (!down.has(a.id) && (onFallbackToken(a.id) || (await signedInHere(a.id).catch(() => false)))) out.push(a.id)
  canHere = out
}
/** Whether an account works on this machine, and how: its sign-in here, or its shared key (an added Claude account's). */
export async function readyHere(account: string) {
  const key = onFallbackToken(account) || (!!accountOf(account).keyEverywhere && !!accountToken(account))
  const login = accountOf(account).keyEverywhere ? false : await signedInHere(account).catch(() => false)
  return { login, key, who: identityOf(account) }
}
/**
 * How an account's sign-in is kept on this machine: which key it has (a short hash, so machines are compared without the
 * key leaving any of them), whether the file that holds the key and this machine's login file are readable only by you,
 * and whether this machine has the main machine's settings (so it follows the account's setting).
 */
export async function securityHere(account: string) {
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
export async function signedInHere(account = 'claude') {
  const a = accounts().find((x) => x.id === account)
  if (!a) return false
  return signedIn(a)
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startStream() {
  live.on('stale', onStale)
  // a PR's description, when you open it: kept out of the live list, which every change sends to every page
  app.get('/prs/:id/body', (c) => {
    const p = state.prs[c.req.param('id')]
    return p ? c.json({ body: p.body ?? '', bodyHtml: p.bodyHtml ?? '' }) : c.json({ error: 'not found' }, 404)
  })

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
      await stream.writeSSE({ event: 'hello', data: sid, retry: 1000 }) // (a drop is tried again in 1 s, not the browser's 3)
      const sendAlerts = () => stream.writeSSE({ event: 'alerts', data: JSON.stringify(alerts()) })
      const sendNotices = () => void stream.writeSSE({ event: 'notices', data: JSON.stringify(noticesFor(self)) })
      const sendStale = (data: string, id: string) => void stream.writeSSE({ event: 'stale', id, data })
      everyPage.add(same)
      // joining the lists first: each is brought up to date as it is joined (and what that changed is numbered like any
      // patch), so what this page missed is known before anything is sent to it
      const a = away(),
        list = prsHub.join(patch),
        board = execHub.join(execPatch)
      for (const p of list) if (a.has(p.repo)) hiddenPrs.add(p.id)
      for (const t of board.tickets) if (t.repo && a.has(t.repo)) hiddenTickets.add(t.id)
      // back after a drop? the id of the last thing it got: the browser says it by itself when it retries (the header),
      // and the shared worker, which opens a new stream, says it as ?last=
      const catchup = log.since(c.req.query('last') ?? c.req.header('last-event-id'))
      if (catchup.kind === 'replay') {
        // everything since is still remembered: only that, in order, in one go (nothing new can come between: this
        // is all one turn, and the page is only added to the live senders after it)
        const stale = new Set<string>()
        for (const m of catchup.events) {
          if (m.event === 'prs-patch') patch(m.event, m.data, log.idOf(m.n))
          else if (m.event === 'exec-patch') execPatch(m.data, log.idOf(m.n))
          else for (const x of JSON.parse(m.data) as string[]) stale.add(x)
        }
        if (stale.size) sendStale(JSON.stringify([...stale]), log.last())
      } else {
        // the whole lists once; from here on the hubs send this page patches. The id says where the patches go on from.
        // A page that held an id and gets here is told first, so it reads the rest again as well ('resync')
        if (catchup.kind === 'resync') void stream.writeSSE({ event: 'resync', data: catchup.why })
        void stream.writeSSE({
          event: 'prs',
          id: log.last(),
          data: JSON.stringify(list.filter((p) => !hiddenPrs.has(p.id))),
        })
        void stream.writeSSE({
          event: 'exec',
          id: log.last(),
          data: JSON.stringify(
            self ? { ...board, tickets: board.tickets.filter((t) => !hiddenTickets.has(t.id)) } : board,
          ),
        })
      }
      staleSubs.add(sendStale)
      bus.on('alerts', sendAlerts)
      // the signals (shared/signals.ts), after the lists they count: whole, and again whenever they change. A page that
      // comes back joins again, so it is given them as they are now
      const sendSignals = (data: string) => void stream.writeSSE({ event: 'signals', data })
      signals.join(sendSignals, self)
      bus.on('notices', sendNotices)
      sendNotices()
      await stream.writeSSE({ event: 'health', data: JSON.stringify(healthView()) })
      await sendAlerts()
      // a word every 20 s, so a proxy doesn't close a quiet stream and the page can tell it is alive
      const stopBeat = startBeat(() => stream.writeSSE({ event: 'ping', data: '' }))
      await new Promise<void>((resolve) => stream.onAbort(resolve))
      stopBeat()
      staleSubs.delete(sendStale)
      prsHub.leave(patch)
      bus.off('alerts', sendAlerts)
      signals.leave(sendSignals)
      bus.off('notices', sendNotices)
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

  unawaited('poll prs', doPoll())
  every('poll prs', doPoll, config.pollSeconds * 1000)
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
  setTimeout(expireNow, 5 * 60_000).unref()
  every('retention', expireNow, 86400_000)
  setTimeout(() => void copyState(), 10 * 60_000).unref()
  every('state snapshot', copyState, 6 * 3600_000)
  // several machines (fleet.ts): what an extension says of its own, such as the sync between them being down
  fleet.watch?.((id, title, text) => condition('fleet', text && { title, text }, id))
  // several machines: this one also runs agents another machine (the control plane) sends it (machines.ts)
  // a machine whose claude CLI was repaired into Concierge's own folder keeps using that copy (cliRepair.ts)
  void import('../cliRepair.ts').then((m) => m.useOwnIfBroken()).catch(() => {})
  serveMachine(
    () => state.settings.maxJobs,
    ownUsage,
    {
      // the state and the files the other machines follow this one by (replica.ts)
      ...replicaExtras,
      // a run here for the control plane ended: the fixes it marked, as patch text, for the ledger there (fixes.ts)
      pool: async () => poolHere(),
      // a run the control plane placed here died because this machine's claude CLI can't start: repaired here (cliRepair.ts)
      'repair-cli': async () => (await import('../cliRepair.ts')).repairOnce(),
      // a job the control plane sends here (this machine is the one on your VPN): started, checked and ended here (watch.ts)
      'job-start': async (b: { w: Watch; ref: string }) => {
        const w = { ...b.w, job: { ...b.w.job! } },
          clone = config.repos[w.repo]
        if (!clone) return { job: { ...w.job, error: `no clone of ${w.repo} on ${fleet.machine}` }, check: 'true' }
        await startJob(w, clone, b.ref, join(HOOKS_DIR, 'bin', 'concierge-wt'), join(STATE_DIR, 'jobs'))
        return { job: w.job, check: w.check }
      },
      'job-check': async (b: { check: string }) => jobCheck(String(b.check)),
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
      // the control plane holds those fixes now: their marks leave this clone (a mark it never got is read again)
      'fixes-taken': async (b: { repo?: string; marks?: { head?: unknown; sha?: unknown }[] }) => {
        const dir = config.repos[String(b.repo)]
        if (dir && Array.isArray(b.marks))
          await takenFixes(
            dir,
            b.marks.map((m) => ({ head: String(m.head), sha: String(m.sha) })),
          )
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
  // every account's identity and every other kind's sign-in, on each machine (signin.ts)
  const heard = () => {
    void readCan()
    void loginNotice()
  }
  void checkSignIns(heard)
  every('sign-ins', () => checkSignIns(heard), 2 * 60_000)
}
