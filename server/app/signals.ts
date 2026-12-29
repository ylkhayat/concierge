// The signals of this server (shared/signals.ts): read from the lists as the open pages have them (the hubs), the runs
// and the words the front desk holds, and pushed on the event stream (stream.ts) when what they say changed.
import { conditions, setupNow } from '../conditions.ts'
import { config } from '../config.ts'
import { every } from '../every.ts'
import { whenJoins } from '../join.ts'
import { fleet } from '../fleet.ts'
import { live, stale } from '../live.ts'
import { token as machineToken } from '../machines.ts'
import { peers as replicaPeers } from '../replica.ts'
import { call } from '../worker.ts'
import { bus } from '../runner.ts'
import { signalsOf, signalsPush } from '../signals.ts'
import { awayAt, awayRead, hereNow, meanwhileNow } from '../whileAway.ts'
import { desk } from './frontDesk.ts'
import { driveKey } from './handoff.ts'
import { awayHere } from './scopeView.ts'
import { prsHub } from './stream.ts'
import { conditionOf } from '../../shared/setup.ts'
import { app } from './works.ts'
import { execBoard, execHub, hearRuns, runningRuns, silent, ticketViews } from './ticketBoard.ts'
import { entriesOf } from '../../shared/inbox.ts'
import { noticesKept } from '../notices.ts'
import { backIn, wokenBy } from '../snooze.ts'
import { save, state, type ExecRun, type Job } from '../store.ts'

export const signals = signalsPush((self) => {
  const away = self ? awayHere() : new Set<string>()
  return signalsOf({
    prs: prsHub.list().filter((p) => !away.has(p.repo)),
    tickets: execHub.tickets().filter((t) => !t.repo || !away.has(t.repo)),
    runs: runningRuns().map((r) => ({ ...r, quiet: silent.has(r.key) })),
    routed: desk.list(),
    setup: conditionsNow().setup,
    away: meanwhileNow(),
    repos: Object.keys(config.repos).filter((x) => !away.has(x)),
    now: Date.now(),
  })
})

let soon: ReturnType<typeof setTimeout> | undefined
/** A burst of changes is one reading, at most one a second. */
const refresh = () => {
  if (signals.open())
    soon ??= setTimeout(() => {
      soon = undefined
      signals.refresh()
      look()
    }, 1000)
}

/** What Setup lists, and what Settings → Machines says of the rest: read by both pages. */
const conditionsView = () => ({
  setup: setupNow(),
  machines: conditions().flatMap(({ key, id, at, text, title }) => {
    const c = conditionOf(id)
    return c.home === 'machines' ? [{ key, at, text, title: title ?? c.title }] : []
  }),
})
export type ConditionsView = ReturnType<typeof conditionsView>
// a machine that follows shows what the main one says (scopeView.ts FLEET_VIEW): who asks to join is known there only,
// so the number beside the heading is counted from the same answer
let theirs: ConditionsView | undefined
const conditionsNow = () => theirs ?? conditionsView()
async function readTheirs() {
  const main = fleet.mayWrite() ? undefined : (await replicaPeers()).find((p) => p.active)
  theirs = main && (await call<{ status: number; text: string }>(main.base, machineToken(), 'POST', '/x/api', { method: 'GET', path: '/api/conditions' }, 10_000).then((r) => (r.status === 200 ? (JSON.parse(r.text) as ConditionsView) : undefined), () => theirs)) // prettier-ignore
}
const awayView = () => ({ away: awayAt() })
export type AwayView = ReturnType<typeof awayView>
const told = new Map<string, string>()
/** The pages read these again when they say something else: a condition started or ended, a machine asks, or its 30
 *  minutes are over; you are away, or back. */
const tell = () => {
  let moved = false
  for (const [path, view] of [
    ['/conditions', conditionsNow],
    ['/away', awayView],
  ] as const) {
    const now = JSON.stringify(view())
    if (now === told.get(path)) continue
    told.set(path, now)
    stale(path)
    moved = true
  }
  if (moved) {
    signals.refresh()
    look()
  }
}

// what is said outside the page (notices.ts), once everything it is read from has been read
const notices = noticesKept()
const look = () => {
  if (!signals.open() || !execBoard.at) return
  const entries = entriesOf(prsHub.list(), execHub.tickets())
  if (
    notices.look({
      entries,
      setup: conditionsNow().setup,
      runs: Object.values(state.runs ?? {}).map((r) => ({ ...r })),
    })
  )
    bus.emit('notices')
}
/** The last ones, for a page of this machine without those of the repositories it does not show. */
export const noticesFor = (self: boolean) => {
  const away = self ? awayHere() : undefined
  return notices.list().filter((n) => !n.repo || !away?.has(n.repo))
}
/** Work you set aside or snoozed comes back when its run failed or stopped responding: nothing else would show it. */
function comeBack(keys: string[]) {
  if ((!state.aside?.length && !state.snoozed) || !fleet.mayWrite()) return
  const all = keys.flatMap((k) => {
    const p = k.startsWith('pr:') ? state.prs[k.slice(3)] : undefined
    const run = p ? undefined : ticketViews().find((t) => `ticket:${t.id}` === k)?.stack
    return [k, ...(p?.stack?.length ? [`stack:${p.repo}#${p.stack[0].number}`] : []), ...(run ? [`stack:ticket:${run.key}`] : [])] // prettier-ignore
  })
  const left = backIn(state.aside, all),
    asleep = wokenBy(state.snoozed, all)
  if (left === state.aside && asleep === state.snoozed) return
  state.aside = left
  state.snoozed = asleep
  save()
  bus.emit('change')
  bus.emit('exec')
}
const broke = (s: string) => s === 'failed' || s === 'interrupted'
/** The work a run is for, as the Inbox names it: its pull request, its tickets, or the pull requests of its stack. */
const workOfRun = (key: string) =>
  !key.startsWith('exec:')
    ? [`pr:${key}`]
    : (state.execs[key.slice(5)]?.ids ?? []).flatMap((id) =>
        id.startsWith('STACK-')
          ? Object.values(state.prs)
              .filter((p) => !p.closed && driveKey(p) === id)
              .map((p) => `pr:${p.id}`)
          : [`ticket:${id}`],
      )

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startSignals() {
  app.get('/conditions', (c) => c.json(conditionsView()))
  bus.on('setup', tell)
  whenJoins(tell)
  // when you are away, and what happened then (whileAway.ts): a page in front of you says so, and its line once read
  app.get('/away', (c) => c.json(awayView()))
  app.post('/here', (c) => {
    hereNow()
    tell()
    return c.json({ ok: true })
  })
  app.post('/away/read', (c) => {
    awayRead()
    tell()
    return c.json({ ok: true, view: [{ path: '/away', data: awayView() }] })
  })
  bus.on('lists', signals.refresh) // a list was just sent: what counts it goes right after
  bus.on('lists', refresh)
  bus.on('change', refresh) // the front desk and the runs
  live.on('stale', (paths: string[]) => {
    if (paths.some((p) => p === '/running' || p === '/frontdesk')) refresh()
  })
  bus.on('silent', refresh) // a run stopped saying anything, or spoke again
  // (only what went silent now: one you put away as it is stays there when another run goes silent)
  let quiet = new Set<string>()
  bus.on('silent', () => {
    const now = new Map([...silent].map(([key, s]) => [`${key} ${s.since}`, key]))
    comeBack([...now].filter(([k]) => !quiet.has(k)).flatMap(([, key]) => workOfRun(key)))
    quiet = new Set(now.keys())
  })
  bus.on('finished', (id: string, job: Job) => {
    if (broke(job.state)) comeBack([`pr:${id}`])
  })
  bus.on('exec-finished', (run: ExecRun) => {
    if (broke(run.state)) comeBack(workOfRun(`exec:${run.id}`))
  })
  // what changes with no word said: midnight, and a run gone silent
  every(
    'signals',
    async () => {
      if (signals.open()) await Promise.all([hearRuns(), readTheirs()])
      tell()
      signals.refresh()
      look()
    },
    30_000,
  )
}
