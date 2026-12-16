// SPIKE (dev/spikes/otel/FINDINGS.md): a small in-process OTLP/HTTP receiver, so the agent CLIs report their own cost and
// tokens per run with no platform running. Not wired in. It would be mounted where the server builds its Hono app:
//     app.route('/', otelApp({ store: otelStore }))   // and the same app must be reachable on the port envForRun gets
// and envForRun(run.id, port) would be merged into the `env` that spawnAgent (providers.ts) takes in its opts.
//
// What is kept: numbers (tokens, USD, AIU), the model name and the run id. Everything else in a payload (prompts, tool
// input, responses, commands) is read past and dropped, never copied: a field is stored only if it is listed here.
import { Hono, type Context } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import { gunzipSync } from 'node:zlib'

export const MAX_BODY = 1_000_000 // bytes, after decompression too; a batch of metrics is a few KB
const RUN_ID = /^[\w.-]{1,64}$/

export type Record_ = {
  runId: string
  at: number
  source: 'metric' | 'event' | 'span'
  model?: string
  costUsd?: number
  aiu?: number // Copilot's own unit (1 AIU = 1e9 nano AIU); not dollars
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
}
export type Writer = (r: Record_) => void

export function createStore(write?: Writer) {
  const rows: Record_[] = []
  const last = new Map<string, number>() // cumulative counters: the last value seen, to add only the difference
  return {
    rows,
    last,
    append(r: Record_) {
      rows.push(r)
      write?.(r)
    },
    /** USD for a run. Claude sends cost twice (a metric and each api_request event); counting both would double it, so
     *  the metrics win when any came, else the events. */
    costUsd(runId: string) {
      const mine = rows.filter((r) => r.runId === runId && r.costUsd !== undefined)
      const pick = mine.some((r) => r.source === 'metric') ? 'metric' : 'event'
      return mine.filter((r) => r.source === pick).reduce((s, r) => s + (r.costUsd ?? 0), 0)
    },
    tokens(runId: string) {
      const mine = rows.filter((r) => r.runId === runId)
      const pick = mine.some((r) => r.source === 'metric')
        ? 'metric'
        : mine.some((r) => r.source === 'event')
          ? 'event'
          : 'span'
      const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
      for (const r of mine.filter((r) => r.source === pick)) {
        t.input += r.input ?? 0
        t.output += r.output ?? 0
        t.cacheRead += r.cacheRead ?? 0
        t.cacheWrite += r.cacheWrite ?? 0
      }
      return t
    },
    aiu(runId: string) {
      return rows.filter((r) => r.runId === runId).reduce((s, r) => s + (r.aiu ?? 0), 0)
    },
  }
}
export type Store = ReturnType<typeof createStore>

/** The soft cap: true once the run's collected cost reaches `capUsd`. Collected cost lags by the export interval (5 s in
 *  envForRun), so this is a soft cap; `--max-budget-usd` (Claude) stays the hard one. */
export const overBudget = (store: Store, runId: string, capUsd: number) => store.costUsd(runId) >= capUsd

// --- OTLP JSON reading (only the shapes used; everything unknown is ignored)
type AnyVal = { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean }
type KV = { key: string; value?: AnyVal }
const attrs = (kv?: KV[]) => {
  const o: Record<string, string | number> = {}
  for (const { key, value } of kv ?? []) {
    if (value?.stringValue !== undefined) o[key] = value.stringValue
    else if (value?.intValue !== undefined) o[key] = Number(value.intValue)
    else if (value?.doubleValue !== undefined) o[key] = value.doubleValue
  }
  return o
}
// Claude puts numbers in some attributes as strings, so any of the three forms is read as a number
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? n : undefined
}
const runOf = (...from: Record<string, string | number>[]) => {
  for (const a of from) {
    const v = a['concierge.run_id']
    if (typeof v === 'string' && RUN_ID.test(v)) return v
  }
}
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const TOKEN_TYPE: Record<string, 'input' | 'output' | 'cacheRead' | 'cacheWrite'> = {
  input: 'input',
  output: 'output',
  cacheRead: 'cacheRead',
  cacheCreation: 'cacheWrite',
  cache: 'cacheRead', // Gemini's name
}
const TOKEN_METRICS = new Set(['claude_code.token.usage', 'gemini_cli.token.usage'])

export function readMetrics(body: Obj, store: Store, pathRun?: string): number {
  let n = 0
  for (const rm of arr<Obj>(body.resourceMetrics)) {
    const res = attrs(rm.resource?.attributes)
    for (const sm of arr<Obj>(rm.scopeMetrics))
      for (const m of arr<Obj>(sm.metrics)) {
        const isCost = m.name === 'claude_code.cost.usage'
        if (!isCost && !TOKEN_METRICS.has(m.name)) continue
        const sum = m.sum
        const cumulative = sum?.aggregationTemporality === 2
        for (const dp of arr<Obj>(sum?.dataPoints)) {
          const a = attrs(dp.attributes)
          const runId = pathRun ?? runOf(res, a)
          let v = num(dp.asDouble ?? dp.asInt)
          if (!runId || v === undefined) continue
          if (cumulative) {
            const key = `${runId}|${m.name}|${JSON.stringify(Object.entries(a).sort())}`
            const was = store.last.get(key) ?? 0
            store.last.set(key, v)
            v = v >= was ? v - was : v // a counter that went back began again
            if (v === 0) continue
          }
          const base = {
            runId,
            at: Date.now(),
            source: 'metric' as const,
            model: typeof a.model === 'string' ? a.model : undefined,
          }
          if (isCost) store.append({ ...base, costUsd: v })
          else {
            const k = TOKEN_TYPE[String(a.type)]
            if (k) store.append({ ...base, [k]: v })
          }
          n++
        }
      }
  }
  return n
}

export function readLogs(body: Obj, store: Store, pathRun?: string): number {
  let n = 0
  for (const rl of arr<Obj>(body.resourceLogs)) {
    const res = attrs(rl.resource?.attributes)
    for (const sl of arr<Obj>(rl.scopeLogs))
      for (const lr of arr<Obj>(sl.logRecords)) {
        const a = attrs(lr.attributes)
        const name = String(a['event.name'] ?? lr.body?.stringValue ?? '')
        if (!/(^|\.)api_request$/.test(name)) continue // tool_result, user_prompt and the rest carry nothing we keep
        const runId = pathRun ?? runOf(res, a)
        if (!runId) continue
        store.append({
          runId,
          at: Date.now(),
          source: 'event',
          model: typeof a.model === 'string' ? a.model : undefined,
          costUsd: num(a.cost_usd),
          input: num(a.input_tokens),
          output: num(a.output_tokens),
          cacheRead: num(a.cache_read_tokens),
          cacheWrite: num(a.cache_creation_tokens),
        })
        n++
      }
  }
  return n
}

/** Copilot CLI sends no cost metric: tokens and nano AIU sit on the spans; only the root invoke_agent span is read (the
 *  AIU also appears on its child chat spans, so counting those would double). */
export function readTraces(body: Obj, store: Store, pathRun?: string): number {
  let n = 0
  for (const rs of arr<Obj>(body.resourceSpans)) {
    const res = attrs(rs.resource?.attributes)
    for (const ss of arr<Obj>(rs.scopeSpans))
      for (const sp of arr<Obj>(ss.spans)) {
        if (!String(sp.name).startsWith('invoke_agent')) continue
        const a = attrs(sp.attributes)
        const runId = pathRun ?? runOf(res, a)
        if (!runId) continue
        const nano = num(a['github.copilot.nano_aiu'])
        store.append({
          runId,
          at: Date.now(),
          source: 'span',
          input: num(a['gen_ai.usage.input_tokens']),
          output: num(a['gen_ai.usage.output_tokens']),
          cacheRead: num(a['gen_ai.usage.cache_read.input_tokens']),
          cacheWrite: num(a['gen_ai.usage.cache_write.input_tokens']),
          aiu: nano === undefined ? undefined : nano / 1e9,
        })
        n++
      }
  }
  return n
}

// --- who may call: the loopback, and the private ranges a container network uses (Docker's bridge is 172.16/12)
export function isLocalAddress(addr: string | undefined): boolean {
  if (!addr) return false
  const a = addr.replace(/^::ffff:/i, '')
  if (a === '::1') return true
  if (/^fe80:/i.test(a) || /^f[cd][0-9a-f]{2}:/i.test(a)) return true
  const m = a.match(/^(\d+)\.(\d+)\.\d+\.\d+$/)
  if (!m) return false
  const [x, y] = [Number(m[1]), Number(m[2])]
  return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)
}

type Opts = { store: Store; remote?: (c: Context) => string | undefined }

export function otelApp({ store, remote = (c) => getConnInfo(c).remote.address }: Opts) {
  const app = new Hono()
  const handle = (read: (b: Obj, s: Store, run?: string) => number) => async (c: Context) => {
    if (!isLocalAddress(remote(c))) return c.json({ error: 'local only' }, 403)
    // a proxy in front means the peer is not the caller: refuse anything that says it was forwarded
    if (c.req.header('x-forwarded-for') || c.req.header('forwarded')) return c.json({ error: 'local only' }, 403)
    const type = (c.req.header('content-type') ?? '').split(';')[0].trim()
    if (type !== 'application/json')
      return c.json({ error: 'OTLP JSON only (OTEL_EXPORTER_OTLP_PROTOCOL=http/json)' }, 415)
    const declared = Number(c.req.header('content-length') ?? 0)
    if (declared > MAX_BODY) return c.json({ error: 'too large' }, 413)
    let raw: Buffer
    try {
      raw = Buffer.from(await c.req.arrayBuffer())
      if (raw.length > MAX_BODY) return c.json({ error: 'too large' }, 413)
      if (c.req.header('content-encoding') === 'gzip') raw = gunzipSync(raw, { maxOutputLength: MAX_BODY })
    } catch {
      return c.json({ error: 'unreadable' }, 400) // a gzip that inflates past the limit lands here too
    }
    let body: Obj
    try {
      body = JSON.parse(raw.toString('utf8'))
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
    } catch {
      return c.json({ error: 'malformed' }, 400)
    }
    const run = c.req.param('run')
    if (run !== undefined && !RUN_ID.test(run)) return c.json({ error: 'bad run id' }, 400)
    read(body, store, run)
    return c.json({}) // OTLP's success body: an empty partial_success
  }
  for (const prefix of ['', '/r/:run']) {
    app.post(`${prefix}/v1/metrics`, handle(readMetrics))
    app.post(`${prefix}/v1/logs`, handle(readLogs))
    app.post(`${prefix}/v1/traces`, handle(readTraces))
  }
  return app
}

export type Cli = 'claude' | 'codex' | 'gemini' | 'copilot'

/** The env to add to a child for each CLI, content logging off. The run id rides twice: in the endpoint path (/r/<id>,
 *  works for every CLI, the exporters append /v1/<signal>) and as the resource attribute concierge.run_id. Codex: {}
 *  because it exports only OTLP protobuf (docs show protocol = "binary" alone) and is set by config.toml, not env. */
export function envForRun(runId: string, port: number, host = '127.0.0.1'): Record<Cli, Record<string, string>> {
  if (!RUN_ID.test(runId)) throw new Error(`bad run id: ${runId}`)
  const endpoint = `http://${host}:${port}/r/${runId}`
  const tag = `concierge.run_id=${runId}`
  return {
    claude: {
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      OTEL_METRICS_EXPORTER: 'otlp',
      OTEL_LOGS_EXPORTER: 'otlp',
      OTEL_TRACES_EXPORTER: 'none',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
      OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
      OTEL_METRIC_EXPORT_INTERVAL: '5000',
      OTEL_LOGS_EXPORT_INTERVAL: '5000',
      OTEL_RESOURCE_ATTRIBUTES: tag,
      OTEL_LOG_USER_PROMPTS: '0',
      OTEL_LOG_TOOL_DETAILS: '0',
      OTEL_LOG_TOOL_CONTENT: '0',
      OTEL_LOG_ASSISTANT_RESPONSES: '0',
      OTEL_LOG_RAW_API_BODIES: '0',
      OTEL_LOG_MANAGED_SETTINGS: '0',
    },
    copilot: {
      COPILOT_OTEL_ENABLED: 'true',
      COPILOT_OTEL_EXPORTER_TYPE: 'otlp-http',
      OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT: 'NO_CONTENT',
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'false',
      OTEL_RESOURCE_ATTRIBUTES: tag,
    },
    gemini: {
      GEMINI_TELEMETRY_ENABLED: 'true',
      GEMINI_TELEMETRY_TARGET: 'local',
      GEMINI_TELEMETRY_OTLP_ENDPOINT: endpoint,
      GEMINI_TELEMETRY_OTLP_PROTOCOL: 'http',
      GEMINI_TELEMETRY_LOG_PROMPTS: 'false',
      OTEL_RESOURCE_ATTRIBUTES: tag, // not in Gemini's docs; the path above is what tags the run
    },
    codex: {},
  }
}
