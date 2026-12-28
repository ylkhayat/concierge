// The signals of this server (shared/signals.ts): read from the lists as the open pages have them (the hubs), the runs
// and the words the front desk holds, and pushed on the event stream (stream.ts) when what they say changed.
import { alerts } from '../alerts.ts'
import { every } from '../every.ts'
import { live } from '../live.ts'
import { bus } from '../runner.ts'
import { signalsOf, signalsPush } from '../signals.ts'
import { desk } from './frontDesk.ts'
import { awayHere } from './scopeView.ts'
import { prsHub } from './stream.ts'
import { execHub, hearRuns, runningRuns, silent } from './ticketBoard.ts'

export const signals = signalsPush((self) => {
  const away = self ? awayHere() : new Set<string>()
  return signalsOf({
    prs: prsHub.list().filter((p) => !away.has(p.repo)),
    tickets: execHub.tickets().filter((t) => !t.repo || !away.has(t.repo)),
    runs: runningRuns().map((r) => ({ ...r, quiet: silent.has(r.key) })),
    routed: desk.list(),
    alerts: alerts(),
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

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startSignals() {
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
      signals.refresh()
    },
    30_000,
  )
}
