// OpenTelemetry for agent runs (server/otel.ts is the receiver; dev/spikes/otel/FINDINGS.md the research). Always on:
// a listener of its own on 127.0.0.1 (never the app port, like hooks.ts), started at boot, takes what each agent CLI
// reports (numbers only, content dropped), and spawnAgent adds envForRun(runId, port)[kind] to that child's env
// (providers.ts). A child gets none of it only when the listener could not start.
import { randomBytes } from 'node:crypto'
import type { Server } from 'node:http'
import { serve } from '@hono/node-server'
import { addTokens } from './store.ts'
import { createStore, envForRun, otelApp, overBudget, type Cli, type Record_ } from './otel.ts'
import type { ProviderId } from './providers.ts'

// for: the Concierge run this agent works for (a PR's id, exec:<run>), when the caller says so: the front desk's speed is read by it
type Run = { provider: ProviderId; kind: string; capUsd?: number; abort: () => void; tripped?: boolean; for?: string }
const runs = new Map<string, Run>()
const lately: { runId: string; provider: string; usd: number; input: number; output: number }[] = [] // for a look, newest last

/**
 * Where the numbers go, and the one rule that keeps them from being counted twice: Concierge's own figure for a run (the
 * CLI's result line: total_cost_usd and tokens, which actions.ts, turns.ts and the rest pass to addSpend) stays the source
 * of truth wherever it is known, so OTel NEVER touches the dollars in the store.
 *  - Claude: reports cost and tokens itself. OTel's cost is only a cross-check (kept here, logged when the run ends) and
 *    the live number for the soft cap.
 *  - Copilot: its result line carries no tokens (acpTranslator: its updates carry none), so the tokens from its spans fill that gap through
 *    addTokens (tokens only: no dollars, no run count; the AIU is not money). This is the one writer into the store.
 *  - Gemini: tokens already come from its own output, and it reports no cost: the OTel numbers are cross-check only.
 *  - Codex gets no OTel env at all.
 */
function write(r: Record_) {
  const run = runs.get(r.runId)
  if (!run) return
  if (run.for) noteRate(run.for, r)
  if (run.kind === 'copilot' && r.source === 'span' && (r.input || r.output))
    addTokens(run.provider, { input: r.input, output: r.output })
  // soft cap: the live OTel cost against the cap the run already carries (its --max-budget-usd); the flag stays the hard stop
  if (run.capUsd && !run.tripped && overBudget(store, r.runId, run.capUsd)) {
    run.tripped = true
    run.abort()
  }
}
export const store = createStore(write)

// --- how fast a run is going (the front desk's speed, app/frontDesk.ts): what its agents reported over the last minute.
// An agent reports the same tokens more than one way (a metric, an event per request, a span): as in otel.ts, one source
// counts per agent, the best it has sent so far. Only runs whose agent was started on this machine with its key are
// known here; a run on another machine, or a CLI that reports nothing, has no rate (never a made-up one).
const RATE_KEEP_MS = 5 * 60_000
const RANK = { metric: 0, event: 1, span: 2 } as const
const ticks: { key: string; runId: string; at: number; source: Record_['source']; tokens: number; usd: number }[] = []
const best = new Map<string, Record_['source']>() // per agent (its telemetry id): the source that counts
function noteRate(key: string, r: Record_) {
  const was = best.get(r.runId)
  if (!was || RANK[r.source] < RANK[was]) best.set(r.runId, r.source)
  // tokens: what was read and written (the log line's "in" and "out"); cache reads repeat the whole context each turn and would drown them
  ticks.push({
    key,
    runId: r.runId,
    at: r.at,
    source: r.source,
    tokens: (r.input ?? 0) + (r.output ?? 0),
    usd: r.costUsd ?? 0,
  })
  while (ticks.length && r.at - ticks[0].at > RATE_KEEP_MS) ticks.shift()
}
/** Tokens and dollars each run reported over the last `windowMs`, by run key. A run with an agent going here that reported
 *  nothing in that time is there with zeros; a run this machine has no agent for is absent (not known). */
export function ratesNow(now = Date.now(), windowMs = 60_000): Map<string, { tokens: number; usd: number }> {
  const out = new Map<string, { tokens: number; usd: number }>()
  for (const run of runs.values()) if (run.for) out.set(run.for, { tokens: 0, usd: 0 })
  for (let i = ticks.length - 1; i >= 0 && now - ticks[i].at <= windowMs; i--) {
    const t = ticks[i]
    if (t.at > now || best.get(t.runId) !== t.source) continue
    const o = out.get(t.key) ?? { tokens: 0, usd: 0 }
    o.tokens += t.tokens
    o.usd += t.usd
    out.set(t.key, o)
  }
  return out
}

let server: Server | undefined
let bound = 0
/** Start the listener on 127.0.0.1 (once). Port: any free one unless given (tests). Resolves with the port. */
export function startTelemetry(port = 0): Promise<number> {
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

/** What to add to this child's env: nothing unless the listener is up, and nothing for a CLI without OTel env. */
export function telemetryEnv(runId: string, kind: string): Record<string, string> {
  if (!server) return {}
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
    setTimeout(() => best.delete(runId), RATE_KEEP_MS).unref() // (its last numbers may still be on their way)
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
