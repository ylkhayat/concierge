// The signals of this server (shared/signals.ts): read from the lists as the open pages have them (the hubs), the runs
// and the words the front desk holds, and pushed on the event stream (stream.ts) when what they say changed.
import { alerts } from '../alerts.ts'
import { conditions, setupNow } from '../conditions.ts'
import { config } from '../config.ts'
import { every } from '../every.ts'
import { whenJoins } from '../join.ts'
import { live, stale } from '../live.ts'
import { bus } from '../runner.ts'
import { signalsOf, signalsPush } from '../signals.ts'
import { desk } from './frontDesk.ts'
import { awayHere } from './scopeView.ts'
import { prsHub } from './stream.ts'
import { conditionOf } from '../../shared/setup.ts'
import { app } from './works.ts'
import { execHub, hearRuns, runningRuns, silent } from './ticketBoard.ts'

export const signals = signalsPush((self) => {
  const away = self ? awayHere() : new Set<string>()
  return signalsOf({
    prs: prsHub.list().filter((p) => !away.has(p.repo)),
    tickets: execHub.tickets().filter((t) => !t.repo || !away.has(t.repo)),
    runs: runningRuns().map((r) => ({ ...r, quiet: silent.has(r.key) })),
    routed: desk.list(),
    alerts: alerts(),
    setup: setupNow(),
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
let told = ''
/** The pages read it again when it says something else: one started or ended, a machine asks, or its 30 minutes are over. */
const tellSetup = () => {
  const now = JSON.stringify(conditionsView())
  if (now === told) return
  told = now
  stale('/conditions')
  signals.refresh()
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startSignals() {
  app.get('/conditions', (c) => c.json(conditionsView()))
  bus.on('setup', tellSetup)
  whenJoins(tellSetup)
  bus.on('lists', signals.refresh) // a list was just sent: what counts it goes right after
  bus.on('change', refresh) // the front desk and the runs
  live.on('stale', (paths: string[]) => {
    if (paths.some((p) => p === '/running' || p === '/frontdesk')) refresh()
  })
  bus.on('alerts', signals.refresh)
  bus.on('silent', refresh) // a run stopped saying anything, or spoke again
  // what changes with no word said: midnight, and a run gone silent
  every(
    'signals',
    async () => {
      if (signals.open()) await hearRuns()
      tellSetup()
      signals.refresh()
    },
    30_000,
  )
}
