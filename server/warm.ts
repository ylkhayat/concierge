// Warm agent connections: an ACP agent (Gemini; Copilot is held back, see KINDS) already started and shaken hands with,
// kept idle so that a message starts at `session/new` instead of at a process start. One connection serves a run and is
// then, by default, ended: nothing is kept from one run to the next, only the start-up is paid in advance.
//
// What may be warm, and what that rests on (everything per PROCESS is part of the pool's key; everything per SESSION is
// set by the run when it gets the connection):
//  - per session, set at hand-out: the session itself (session/new or session/load), its cwd, its prompt, the
//    permission policy (acp.ts decide, client side), the updates read (filtered by session id).
//  - per process, so keyed: the CLI and its argv (model, --add-dir, built-in servers), the working directory it was
//    started in, its environment (account home, sign-in, the push gate), the sandbox mode and its wrapper (sandbox.ts
//    launch wraps once per process, with the folders it may write in). A run whose process-level inputs differ from the
//    warm one's gets a cold start, and the warm one is ended as stale. Hence: one warm connection per account, for the
//    account's most recent way of starting (which for chat in one folder is every message).
//  - per-run OpenTelemetry env (the run id rides in the endpoint and a resource attribute) is per process and cannot be
//    set per session: a warm process starts without it (withoutRunEnv), so a warm run reports no OTel numbers. Only
//    kinds whose cost does not depend on them may be warm: Gemini's tokens come from its own output. Copilot's tokens
//    come from its OTel spans, so it stays cold.
//  - CONCIERGE_RUN (a worktree lease key made per launch, gate.ts) is the warm process's own, so it serves one run only,
//    and a run tagged CONCIERGE_RUN_FOR (the Running view maps it by that tag) is started cold.
// Credentials: the account's environment is held only while a warm connection or a run of it exists (the same lifetime
// as the process); the last idle connection going away drops it.
// Never blocks: `acquire` is synchronous and answers nothing (a cold start) when no connection is ready and healthy.
import { createHash } from 'node:crypto'
import { openConn, type Conn, type ConnSpec } from './acp.ts'
import { envForRun } from './otel.ts'
import { config } from './store.ts'
import { sandboxMode } from './sandbox.ts'
import { capture } from './proc.ts'

/** The knobs. */
export const WARM = {
  enabled: true,
  kinds: ['gemini'] as string[], // the CLI kinds that may be warm
  idleMs: 10 * 60_000, // an unused connection is ended after this
  perAccount: 1, // idle or starting connections kept per account
  global: 3, // idle or starting connections in all
  maxRssMb: 1500, // an idle connection larger than this is ended
  maxSessions: 1, // sessions one connection serves before it is ended (1: never reused)
  heartbeatMs: 30_000, // how often the idle ones are looked at (alive, size, account still there)
  startMs: 30_000, // a handshake that takes longer than this is given up
}
export type WarmConfig = typeof WARM

export type WarmSpec = ConnSpec & { account: string }
export type Lease = { conn: Conn; release(ok: boolean): void }

type Entry = {
  conn: Conn
  profile: string
  sessions: number
  state: 'starting' | 'idle' | 'leased' | 'gone'
  idle?: NodeJS.Timeout
}
type Bucket = { spec: WarmSpec; entries: Entry[] }

/** The env without what is per run: the run-id-bearing OpenTelemetry variables (otel.ts envForRun) of that CLI. */
export function withoutRunEnv(env: NodeJS.ProcessEnv, kind: string): NodeJS.ProcessEnv {
  const drop = (envForRun('x', 0) as Record<string, Record<string, string>>)[kind] ?? {}
  const out = { ...env }
  for (const k of Object.keys(drop)) delete out[k]
  return out
}

/** What makes two ways of starting the same process: a digest, so no credential is kept in the key. */
export function profileOf(s: WarmSpec, mode: string): string {
  const env = Object.entries(s.env ?? {})
    .filter(([k]) => k !== 'CONCIERGE_RUN') // unique to each launch (gate.ts gateEnv): the process's own, see `acquire`
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return createHash('sha256')
    .update(JSON.stringify([mode, s.kind, s.file, s.argv, s.cwd, env]))
    .digest('hex')
}

type Deps = {
  open: (s: ConnSpec) => Conn
  rss: (pid: number) => Promise<number | undefined> // MB
  live: (account: string) => boolean // the account is still there
  mode: () => string
}
const defaults: Deps = {
  open: openConn,
  rss: async (pid) => {
    try {
      const { stdout } = await capture('ps', ['-o', 'rss=', '-p', String(pid)], { timeout: 3000 })
      const kb = Number(stdout.trim())
      return kb > 0 ? kb / 1024 : undefined
    } catch {
      return undefined
    }
  },
  live: (a) => (config.accounts ?? []).some((x) => x.id === a),
  mode: () => sandboxMode(),
}

export function createPool(cfg: WarmConfig = WARM, d: Partial<Deps> = {}) {
  const dep = { ...defaults, ...d }
  const buckets = new Map<string, Bucket>()
  const counts = { spawned: 0, hits: 0, misses: 0, recycled: 0 }
  let beat: NodeJS.Timeout | undefined

  const pooled = (b: Bucket) => b.entries.filter((e) => e.state === 'starting' || e.state === 'idle')
  const total = () => [...buckets.values()].reduce((n, b) => n + pooled(b).length, 0)

  const end = (b: Bucket, e: Entry) => {
    if (e.state === 'gone') return
    e.state = 'gone'
    clearTimeout(e.idle)
    e.conn.close()
    b.entries = b.entries.filter((x) => x !== e)
    const now = buckets.get(b.spec.account)
    if (now && now !== b) now.entries = now.entries.filter((x) => x !== e)
    counts.recycled++
    forget()
  }
  /** a bucket with no connection holds nothing, least of all the account's environment */
  const forget = () => {
    for (const [k, b] of buckets) if (!b.entries.length) buckets.delete(k)
    if (!buckets.size && beat) {
      clearInterval(beat)
      beat = undefined
    }
  }
  const startBeat = () => {
    if (beat) return
    beat = setInterval(() => void sweep(), cfg.heartbeatMs)
    beat.unref()
  }
  const goIdle = (b: Bucket, e: Entry) => {
    e.state = 'idle'
    e.idle = setTimeout(() => end(b, e), cfg.idleMs)
    e.idle.unref()
  }

  const spawn = (b: Bucket) => {
    const spec = b.spec
    const e: Entry = { conn: dep.open(spec), profile: profileOf(spec, dep.mode()), sessions: 0, state: 'starting' }
    b.entries.push(e)
    counts.spawned++
    startBeat()
    const limit = setTimeout(() => end(b, e), cfg.startMs) // a handshake that never comes
    limit.unref()
    e.conn.onError(() => end(b, e))
    e.conn.ready.then(
      () => {
        clearTimeout(limit)
        if (e.state === 'starting') goIdle(b, e)
      },
      () => {
        clearTimeout(limit)
        end(b, e)
      },
    )
    void e.conn.exited.then(() => end(b, e))
  }

  /** Keep connections coming for this way of starting, within the caps. */
  const replenish = (spec: WarmSpec) => {
    let b = buckets.get(spec.account)
    if (!b) buckets.set(spec.account, (b = { spec, entries: [] }))
    b.spec = spec
    // a leased connection that will come back counts: it is the account's one
    const coming = () => b!.entries.filter((e) => e.state === 'leased' && reusable(b!, e)).length
    while (pooled(b).length + coming() < cfg.perAccount && total() < cfg.global) spawn(b)
    forget()
  }

  /** whether a run's connection goes back to the pool afterwards (if it is clean) */
  const reusable = (b: Bucket, e: Entry) => e.sessions + 1 < cfg.maxSessions && !b.spec.env?.CONCIERGE_RUN // its lease key is the process's own: one run only

  const lease = (b: Bucket, e: Entry): Lease => {
    e.state = 'leased'
    clearTimeout(e.idle)
    let released = false
    return {
      conn: e.conn,
      release(ok) {
        if (released) return
        released = true
        e.sessions++
        const cur = buckets.get(b.spec.account)
        const keep =
          ok &&
          !e.conn.dead &&
          e.sessions < cfg.maxSessions &&
          !b.spec.env?.CONCIERGE_RUN &&
          !!cur &&
          pooled(cur).length < cfg.perAccount &&
          dep.live(b.spec.account)
        if (keep) goIdle(cur!, e)
        else {
          e.state = 'gone'
          e.conn.close()
          counts.recycled++
        }
        b.entries = b.entries.filter((x) => x !== e)
        if (keep) cur!.entries.push(e)
        forget()
      },
    }
  }

  /** A warm connection for this start, if one is ready and was started the way this run needs; otherwise nothing. */
  function acquire(spec: WarmSpec): Lease | undefined {
    if (!cfg.enabled || !cfg.kinds.includes(spec.kind)) return undefined
    // a run tagged for the Running view (CONCIERGE_RUN_FOR) needs its own CONCIERGE_RUN, made at launch: cold
    if (spec.env?.CONCIERGE_RUN_FOR) return undefined
    const alive = dep.live(spec.account)
    const b = buckets.get(spec.account)
    let got: Lease | undefined
    if (b) {
      const want = profileOf(spec, dep.mode())
      for (const e of [...b.entries]) {
        if (e.state !== 'idle') continue
        if (e.conn.dead || !alive || e.profile !== want)
          end(b, e) // gone, or started another way: stale
        else if (!got) got = lease(b, e)
      }
    }
    if (got) counts.hits++
    else counts.misses++
    if (alive) replenish(spec)
    return got
  }

  /** The heartbeat: ended are those that died, grew past the ceiling, or whose account is gone. */
  async function sweep() {
    for (const b of [...buckets.values()]) {
      for (const e of [...b.entries]) {
        if (e.state === 'leased' || e.state === 'gone') continue
        if (e.conn.dead || !dep.live(b.spec.account)) {
          end(b, e)
          continue
        }
        const pid = e.conn.child.pid
        const mb = e.state === 'idle' && pid ? await dep.rss(pid) : undefined
        if (mb !== undefined && mb > cfg.maxRssMb) end(b, e)
      }
    }
  }

  /** End the idle connections of one account (signed out, config changed), or all. */
  async function drain(account?: string) {
    const gone: Promise<unknown>[] = []
    for (const [k, b] of [...buckets]) {
      if (account && k !== account) continue
      for (const e of [...b.entries]) {
        if (e.state === 'leased') continue
        gone.push(e.conn.exited)
        end(b, e)
      }
    }
    await Promise.race([Promise.all(gone), new Promise((r) => setTimeout(r, 4000).unref())])
  }

  const stats = () => {
    const accounts: Record<string, number> = {}
    for (const [k, b] of buckets) {
      const n = b.entries.filter((e) => e.state === 'idle').length
      if (n) accounts[k] = n
    }
    return { ...counts, warm: Object.values(accounts).reduce((a, b) => a + b, 0), accounts }
  }
  return { acquire, drain, sweep, stats }
}

export const pool = createPool()
export const acquireWarm = pool.acquire
export const drainWarm = pool.drain
export const warmStats = pool.stats
// the server going down: the idle connections go with it (startChild's cleanup would end them too)
process.once('exit', () => void pool.drain())
