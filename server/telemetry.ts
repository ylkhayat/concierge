// OpenTelemetry for agent runs (server/otel.ts is the receiver; dev/spikes/otel/FINDINGS.md the research). OFF by
// default: nothing listens and no child's env changes unless config `telemetry: 'on'` or CONCIERGE_OTEL=1. When on, a
// listener of its own on 127.0.0.1 (never the app port, like hooks.ts) takes what each agent CLI reports, and
// spawnAgent adds envForRun(runId, port)[kind] to that child's env (providers.ts).
import { randomBytes } from 'node:crypto'
import type { Server } from 'node:http'
import { serve } from '@hono/node-server'
import { config, addTokens } from './store.ts'
import { setting } from './paths.ts'
import { createStore, envForRun, otelApp, overBudget, type Cli, type Record_ } from './otel.ts'
import type { ProviderId } from './providers.ts'

/** On unless turned off (config telemetry 'off', or CONCIERGE_OTEL=0): numbers only, over a loopback listener. */
export const telemetryOn = () => setting('OTEL') !== '0' && config.telemetry !== 'off'

type Run = { provider: ProviderId; kind: string; capUsd?: number; abort: () => void; tripped?: boolean }
const runs = new Map<string, Run>()
const lately: { runId: string; provider: string; usd: number; input: number; output: number }[] = [] // for a look, newest last

/**
 * Where the numbers go, and the one rule that keeps them from being counted twice: Concierge's own figure for a run (the
 * CLI's result line: total_cost_usd and tokens, which actions.ts, turns.ts and the rest pass to addSpend) stays the source
 * of truth wherever it is known, so OTel NEVER touches the dollars in the store.
 *  - Claude: reports cost and tokens itself. OTel's cost is only a cross-check (kept here, logged when the run ends) and
 *    the live number for the soft cap.
 *  - Copilot: its result line carries no tokens (copilotTranslator), so the tokens from its spans fill that gap through
 *    addTokens (tokens only: no dollars, no run count; the AIU is not money). This is the one writer into the store.
 *  - Gemini: tokens already come from its own output, and it reports no cost: the OTel numbers are cross-check only.
 *  - Codex gets no OTel env at all.
 */
function write(r: Record_) {
  const run = runs.get(r.runId)
  if (!run) return
  if (run.kind === 'copilot' && r.source === 'span' && (r.input || r.output))
    addTokens(run.provider, { input: r.input, output: r.output })
  // soft cap: the live OTel cost against the cap the run already carries (its --max-budget-usd); the flag stays the hard stop
  if (run.capUsd && !run.tripped && overBudget(store, r.runId, run.capUsd)) {
    run.tripped = true
    run.abort()
  }
}
export const store = createStore(write)

let server: Server | undefined
let bound = 0
/** Start the listener on 127.0.0.1 (once). Port: CONCIERGE_OTEL_PORT, else any free one. Resolves with the port. */
export function startTelemetry(port = Number(setting('OTEL_PORT') ?? 0)): Promise<number> {
  if (server) return Promise.resolve(bound)
  return new Promise((resolve, reject) => {
    const s = serve({ fetch: otelApp({ store }).fetch, port, hostname: '127.0.0.1' }, (info) => {
      server = s as Server
      bound = info.port
      console.log(`telemetry: listening on 127.0.0.1:${bound}`)
      resolve(bound)
    })
    s.on('error', (e: Error) => {
      console.error(`telemetry: can't listen: ${e.message}`)
      reject(e)
    })
  })
}
export const stopTelemetry = () => {
  server?.close()
  server = undefined
  bound = 0
}
export const telemetryPort = () => (server ? bound : 0)

/** A run id the receiver accepts ([\w.-]{1,64}); one Concierge has is cleaned, none given: a new one. */
export const runIdOf = (id?: string) =>
  id?.replace(/[^\w.-]/g, '_').slice(0, 64) || `a${randomBytes(6).toString('hex')}`

/** What to add to this child's env: nothing at all unless it is on and listening, and nothing for a CLI without OTel env. */
export function telemetryEnv(runId: string, kind: string): Record<string, string> {
  if (!telemetryOn() || !server) return {}
  return envForRun(runId, bound)[kind as Cli] ?? {}
}

/** The cap a run carries today: its --max-budget-usd (nothing is invented: no flag, no soft cap). */
export function capOf(args: string[]): number | undefined {
  const at = args.indexOf('--max-budget-usd')
  const v = at >= 0 ? Number(args[at + 1]) : NaN
  return v > 0 ? v : undefined
}

/** Follow a run: its numbers are matched to it, and it is aborted when OTel's cost passes its cap. Returns the stop. */
export function watchRun(runId: string, run: Omit<Run, 'tripped'>) {
  runs.set(runId, run)
  return () => {
    runs.delete(runId)
    const t = store.tokens(runId)
    const usd = store.costUsd(runId)
    if (usd || t.input || t.output) {
      lately.push({ runId, provider: run.provider, usd, input: t.input, output: t.output })
      lately.splice(0, Math.max(0, lately.length - 50))
      console.log(`telemetry: ${runId} ${run.provider} otel $${usd.toFixed(4)} in ${t.input} out ${t.output}`)
    }
  }
}
export const recentRuns = () => lately.slice()
