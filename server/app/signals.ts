// The signals of this server (shared/signals.ts): read from the lists as the open pages have them (the hubs), the front
// desk's ledger and the words it holds, and pushed on the event stream (stream.ts) when what they say changed.
import { every } from '../every.ts'
import { live } from '../live.ts'
import { bus } from '../runner.ts'
import { signalsOf, signalsPush } from '../signals.ts'
import { desk, ledgerNow } from './frontDesk.ts'
import { awayHere } from './scopeView.ts'
import { prsHub } from './stream.ts'
import { execHub, runningRuns } from './ticketBoard.ts'

export const signals = signalsPush((self) => {
  const away = self ? awayHere() : new Set<string>()
  const goesOn = new Set(
    runningRuns()
      .filter((r) => r.tasks || r.watches.length)
      .map((r) => r.key),
  )
  return signalsOf({
    prs: prsHub.list().filter((p) => !away.has(p.repo)),
    tickets: execHub.tickets().filter((t) => !t.repo || !away.has(t.repo)),
    ledger: ledgerNow().map((j) => ({ ...j, waits: !!j.run && goesOn.has(j.run) })),
    routed: desk.list(),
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
  every('signals', () => signals.refresh(), 30_000) // what changes with no word said: midnight
}
