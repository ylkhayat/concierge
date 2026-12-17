// Work that must survive a restart and must not be done twice: a durable queue in the state database (migration 3).
//
// What it holds: the wakes owed to agents (a watch's result, a go's results: kind 'wake'), and the lease each live run
// holds while it works (kind 'run'). What it is not: the runs' own state (state.prs / state.execs and the event log stay
// the truth about a run), and the loops that poll (watch.ts, every.ts), which have no row to keep.
//
// A job is a row: kind, key (one active job per kind and key: enqueueing it again returns the one there), payload (JSON),
// state (queued, running, done, failed), run_at (a delayed job is not claimed before it), attempts, and a lease.
//   enqueue(kind, key, payload, opts)  add it; the same active key is the same job
//   claim({kinds, key, limit})         take what is ready: running, owned by this machine, leased for leaseMs
//   beat()                             this machine's running jobs hold their lease (every 15 s; not logged, see below)
//   complete(id) / fail(id, why) / defer(id, ms)   done; failed with a retry after backoff (or failed for good after
//                                      max attempts); put back without counting an attempt (not ready yet)
//   sweep()                            a lease nobody renewed ran out: the job is claimable again (or failed, at its max);
//                                      what expired is failed; old finished rows go
//   stats() / list()                   for the page and for the updater: queued, scheduled, running, failed, busy
//
// A step is at-least-once. A job whose owner died (a crash, a deploy, a laptop asleep) is run again from its start, not
// resumed: a CLI child that was killed with its machine is run again (its session continues from disk, so the run is
// told to continue), never picked up mid-way. So every step must be safe to do twice: the wake is told to a session that
// may have heard it, an act that leaves the machine goes through effects.ts's ledger first.
//
// One writer: only the lease holder claims and enqueues (fleet.ts); a follower applies what the holder sends. Rows
// replicate with the replica answer (replica.ts), each by its own `updated`, not through the change log: the log is
// entries as JSON for every version, and a row an older machine can't read must never land in its entries. A lease
// renewal (`beat`) does not change `updated`, so it is not sent: a follower sees the lease as of the claim, and a holder
// that dies is reclaimed once that lease has run out, which is the same rule a crash here follows.
import { randomUUID } from 'node:crypto'
import type { StateDb } from './db.ts'

export type JobState = 'queued' | 'running' | 'done' | 'failed'
export type Job = {
  id: string
  kind: string
  key: string
  payload: unknown
  state: JobState
  runAt: number // ms since 1970: not claimed before
  attempts: number // claims so far
  maxAttempts: number
  backoffMs: number // the wait after the first failed attempt; doubled for each next one
  owner?: string // the machine holding it (running)
  leaseUntil?: number // ms: when the owner's hold runs out unless it beats
  error?: string
  created: number
  updated: number
  expires?: number // ms: a job not done by then is failed
}
type Row = {
  id: string
  kind: string
  key: string
  payload: string
  state: JobState
  run_at: number
  attempts: number
  max_attempts: number
  backoff_ms: number
  owner: string | null
  lease_until: number | null
  error: string | null
  created: number
  updated: number
  expires: number | null
}
const toJob = (r: Row): Job => ({
  id: r.id,
  kind: r.kind,
  key: r.key,
  payload: JSON.parse(r.payload),
  state: r.state,
  runAt: r.run_at,
  attempts: r.attempts,
  maxAttempts: r.max_attempts,
  backoffMs: r.backoff_ms,
  ...(r.owner !== null && { owner: r.owner }),
  ...(r.lease_until !== null && { leaseUntil: r.lease_until }),
  ...(r.error !== null && { error: r.error }),
  created: r.created,
  updated: r.updated,
  ...(r.expires !== null && { expires: r.expires }),
})

export type EnqueueOptions = {
  runAt?: number // not before (ms since 1970)
  maxAttempts?: number // claims before it is failed for good (3)
  backoffMs?: number // the wait after the first failure, doubled each time (30 s)
  ttlMs?: number // failed if not done by then
  dedupeMs?: number // an equal key that finished within this long ago counts as this job (it is not made again)
}
export type ClaimOptions = { kinds?: string[]; key?: string; limit?: number; leaseMs?: number }

export const LEASE_MS = 60_000 // a claim holds this long without a beat
const DONE_KEEP = 86_400_000 // finished rows are kept a day (they are what dedupeMs asks about) and failed ones a week
const FAILED_KEEP = 7 * 86_400_000

export class Jobs {
  private depth = 0
  private store: StateDb
  readonly machine: () => string
  private clock: () => number
  constructor(store: StateDb, machine: () => string, clock: () => number = Date.now) {
    this.store = store
    this.machine = machine
    this.clock = clock
  }
  private get db() {
    return this.store.raw
  }
  /** One transaction (a write lock taken at once: two machines on one file never claim the same row). Nested calls join it. */
  private tx<T>(fn: () => T): T {
    if (this.depth) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    this.depth++
    try {
      const r = fn()
      this.db.exec('COMMIT')
      return r
    } catch (e) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        /* already rolled back */
      }
      throw e
    } finally {
      this.depth--
    }
  }
  private row(id: string): Row | undefined {
    return this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Row | undefined
  }
  /** `updated` is unique and only grows across the table, so a follower asking "after this time" never misses a row changed in the same millisecond. */
  private stamp() {
    const top = (this.db.prepare('SELECT COALESCE(MAX(updated), 0) AS n FROM jobs').get() as { n: number }).n
    return Math.max(this.clock(), top + 1)
  }
  private set(id: string, f: Record<string, string | number | null>) {
    const cols = Object.keys(f)
    this.db
      .prepare(`UPDATE jobs SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated = ? WHERE id = ?`)
      .run(...cols.map((c) => f[c]), this.stamp(), id)
  }

  /** Add a job. The same kind and key while one is queued or running is that job (created: false), so a retried caller never doubles it. */
  enqueue(kind: string, key: string, payload: unknown, o: EnqueueOptions = {}): { job: Job; created: boolean } {
    return this.tx(() => {
      const now = this.clock()
      const active = this.db
        .prepare("SELECT * FROM jobs WHERE kind = ? AND key = ? AND state IN ('queued', 'running')")
        .get(kind, key) as Row | undefined
      if (active) return { job: toJob(active), created: false }
      if (o.dedupeMs) {
        const recent = this.db
          .prepare(
            "SELECT * FROM jobs WHERE kind = ? AND key = ? AND state = 'done' AND updated > ? ORDER BY updated DESC",
          )
          .get(kind, key, now - o.dedupeMs) as Row | undefined
        if (recent) return { job: toJob(recent), created: false }
      }
      const id = randomUUID().slice(0, 12)
      this.db
        .prepare(
          `INSERT INTO jobs (id, kind, key, payload, state, run_at, max_attempts, backoff_ms, created, updated, expires)
           VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          kind,
          key,
          JSON.stringify(payload ?? null),
          o.runAt ?? now,
          o.maxAttempts ?? 3,
          o.backoffMs ?? 30_000,
          now,
          this.stamp(),
          o.ttlMs ? now + o.ttlMs : null,
        )
      return { job: toJob(this.row(id)!), created: true }
    })
  }

  /** Take what is ready (oldest run_at first) for this machine: a lease for leaseMs, one more attempt. A lapsed lease is swept first. */
  claim(o: ClaimOptions = {}): Job[] {
    return this.tx(() => {
      const now = this.clock(),
        me = this.machine()
      this.reap(now)
      const where = ["state = 'queued'", 'run_at <= ?'],
        args: (string | number)[] = [now]
      if (o.kinds?.length) {
        where.push(`kind IN (${o.kinds.map(() => '?').join(',')})`)
        args.push(...o.kinds)
      }
      if (o.key !== undefined) {
        where.push('key = ?')
        args.push(o.key)
      }
      const rows = this.db
        .prepare(`SELECT id FROM jobs WHERE ${where.join(' AND ')} ORDER BY run_at, created LIMIT ?`)
        .all(...args, o.limit ?? 1) as { id: string }[]
      for (const { id } of rows)
        this.set(id, {
          state: 'running',
          owner: me,
          lease_until: now + (o.leaseMs ?? LEASE_MS),
          attempts: this.row(id)!.attempts + 1,
        })
      return rows.map((r) => toJob(this.row(r.id)!))
    })
  }
  /** A job this machine runs holds its lease on: a running job of its own gets leaseMs more. False: it isn't running here (it was reclaimed). */
  beat(id?: string, leaseMs = LEASE_MS): boolean {
    const now = this.clock()
    const r = this.db
      .prepare(`UPDATE jobs SET lease_until = ? WHERE state = 'running' AND owner = ? ${id ? 'AND id = ?' : ''}`)
      .run(now + leaseMs, this.machine(), ...(id ? [id] : []))
    return Number(r.changes) > 0
  }
  private mine(id: string): Row | undefined {
    const r = this.row(id)
    return r && r.state === 'running' && r.owner === this.machine() ? r : undefined
  }
  /** Done. False when this machine no longer holds it (its lease lapsed and another claimed it: that one's result stands). */
  complete(id: string): boolean {
    return this.tx(() => {
      if (!this.mine(id)) return false
      this.set(id, { state: 'done', owner: null, lease_until: null, error: null })
      return true
    })
  }
  /** It didn't work: queued again after the backoff (doubled each attempt), or failed for good at its max. Returns the state it ended in. */
  fail(id: string, error: string): JobState | undefined {
    return this.tx(() => {
      const r = this.mine(id)
      if (!r) return undefined
      const over = r.attempts >= r.max_attempts
      this.set(id, {
        state: over ? 'failed' : 'queued',
        owner: null,
        lease_until: null,
        error: error.slice(0, 500),
        run_at: this.clock() + r.backoff_ms * 2 ** Math.max(0, r.attempts - 1),
      })
      return over ? 'failed' : 'queued'
    })
  }
  /** Not ready yet (nothing was wrong): back in the queue for `ms`, and the attempt doesn't count. */
  defer(id: string, ms: number): boolean {
    return this.tx(() => {
      const r = this.mine(id)
      if (!r) return false
      this.set(id, {
        state: 'queued',
        owner: null,
        lease_until: null,
        run_at: this.clock() + ms,
        attempts: Math.max(0, r.attempts - 1),
      })
      return true
    })
  }
  /** A queued job that waits for its time is due now (an event woke it). False: none queued under that kind and key. */
  expedite(kind: string, key: string): boolean {
    return this.tx(() => {
      const r = this.db
        .prepare("SELECT id, run_at FROM jobs WHERE kind = ? AND key = ? AND state = 'queued'")
        .get(kind, key) as { id: string; run_at: number } | undefined
      if (!r) return false
      if (r.run_at > this.clock()) this.set(r.id, { run_at: this.clock() })
      return true
    })
  }
  /** Stop a job whatever it is doing here (the work it started is the caller's to stop): failed for good with `why`. Returns how many. */
  cancel(kind: string, keyOrPrefix: string, why: string): number {
    return this.tx(() => {
      const rows = this.db
        .prepare("SELECT id FROM jobs WHERE kind = ? AND (key = ? OR key LIKE ?) AND state IN ('queued', 'running')")
        .all(kind, keyOrPrefix, `${keyOrPrefix}:%`) as { id: string }[]
      for (const { id } of rows)
        this.set(id, { state: 'failed', owner: null, lease_until: null, error: why.slice(0, 500) })
      return rows.length
    })
  }
  /** Leases nobody renewed have run out: claimable again, or failed at their max. Expired ones fail; old finished rows go. Returns how many were reclaimed. */
  sweep(): number {
    return this.tx(() => {
      const now = this.clock()
      const n = this.reap(now)
      this.db.prepare("DELETE FROM jobs WHERE state = 'done' AND updated < ?").run(now - DONE_KEEP)
      this.db.prepare("DELETE FROM jobs WHERE state = 'failed' AND updated < ?").run(now - FAILED_KEEP)
      return n
    })
  }
  private reap(now: number): number {
    let n = 0
    for (const r of this.db
      .prepare("SELECT * FROM jobs WHERE state = 'running' AND lease_until < ?")
      .all(now) as Row[]) {
      n++
      this.set(r.id, {
        state: r.attempts >= r.max_attempts ? 'failed' : 'queued',
        owner: null,
        lease_until: null,
        error: `the lease of ${r.owner} ran out`,
        run_at: now,
      })
    }
    for (const r of this.db
      .prepare("SELECT id FROM jobs WHERE state IN ('queued', 'running') AND expires IS NOT NULL AND expires < ?")
      .all(now) as { id: string }[])
      this.set(r.id, { state: 'failed', owner: null, lease_until: null, error: 'it expired' })
    return n
  }
  /**
   * At a start: what this machine held when the process before it stopped is nobody's now, and is let go at once, not
   * after its lease. `to` 'queued': it is run again (a step is at-least-once). 'done': it was only a lease on work whose
   * truth is kept elsewhere (a run's own state), which the start picks up itself.
   */
  recover(kinds?: string[], to: 'queued' | 'done' = 'queued'): number {
    return this.tx(() => {
      const mine = (
        this.db.prepare("SELECT * FROM jobs WHERE state = 'running' AND owner = ?").all(this.machine()) as Row[]
      ).filter((r) => !kinds || kinds.includes(r.kind))
      for (const r of mine)
        this.set(r.id, {
          state: to === 'done' ? 'done' : r.attempts >= r.max_attempts ? 'failed' : 'queued',
          owner: null,
          lease_until: null,
          error: 'a restart cut it',
          run_at: this.clock(),
        })
      return mine.length
    })
  }

  get(id: string): Job | undefined {
    const r = this.row(id)
    return r && toJob(r)
  }
  /** The active job of a kind and key, else the latest. */
  byKey(kind: string, key: string): Job | undefined {
    const r = this.db
      .prepare(
        "SELECT * FROM jobs WHERE kind = ? AND key = ? ORDER BY state IN ('queued', 'running') DESC, updated DESC LIMIT 1",
      )
      .get(kind, key) as Row | undefined
    return r && toJob(r)
  }
  list(o: { kind?: string; state?: JobState; limit?: number } = {}): Job[] {
    const where = ['1 = 1'],
      args: (string | number)[] = []
    if (o.kind) (where.push('kind = ?'), args.push(o.kind))
    if (o.state) (where.push('state = ?'), args.push(o.state))
    return (
      this.db
        .prepare(`SELECT * FROM jobs WHERE ${where.join(' AND ')} ORDER BY updated DESC LIMIT ?`)
        .all(...args, o.limit ?? 200) as Row[]
    ).map(toJob)
  }
  /** Counts for the page and the updater. `scheduled`: queued but not due yet. `mine`: running here. */
  stats(): { queued: number; scheduled: number; running: number; failed: number; mine: number } {
    const now = this.clock()
    const c = (sql: string, ...a: (string | number)[]) => Number((this.db.prepare(sql).get(...a) as { n: number }).n)
    return {
      queued: c("SELECT COUNT(*) AS n FROM jobs WHERE state = 'queued' AND run_at <= ?", now),
      scheduled: c("SELECT COUNT(*) AS n FROM jobs WHERE state = 'queued' AND run_at > ?", now),
      running: c("SELECT COUNT(*) AS n FROM jobs WHERE state = 'running'"),
      failed: c("SELECT COUNT(*) AS n FROM jobs WHERE state = 'failed'"),
      mine: c("SELECT COUNT(*) AS n FROM jobs WHERE state = 'running' AND owner = ?", this.machine()),
    }
  }
  /** What the updater waits for: jobs this machine holds (a restart now would cut them). One source with the live runs, which hold a 'run' job each. */
  busy(): number {
    return this.stats().mine
  }

  // --- the replica answer (replica.ts) -------------------------------------------------------------------------------
  /** Rows changed after `since` (their `updated`), oldest first: the holder's answer to a follower. */
  changedSince(since: number, limit = 500): Job[] {
    return (
      this.db.prepare('SELECT * FROM jobs WHERE updated > ? ORDER BY updated LIMIT ?').all(since, limit) as Row[]
    ).map(toJob)
  }
  /** Take the holder's rows: each if it is newer than this machine's own copy. A row that would be a second active job of one key stays out. */
  apply(rows: Job[]): number {
    return this.tx(() => {
      let n = 0
      const put = this.db.prepare(
        `INSERT INTO jobs (id, kind, key, payload, state, run_at, attempts, max_attempts, backoff_ms, owner, lease_until, error, created, updated, expires)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, state = excluded.state, run_at = excluded.run_at,
           attempts = excluded.attempts, owner = excluded.owner, lease_until = excluded.lease_until, error = excluded.error,
           updated = excluded.updated, expires = excluded.expires WHERE excluded.updated > jobs.updated`,
      )
      for (const j of rows)
        try {
          const before = this.row(j.id)?.updated
          put.run(
            j.id,
            j.kind,
            j.key,
            JSON.stringify(j.payload ?? null),
            j.state,
            j.runAt,
            j.attempts,
            j.maxAttempts,
            j.backoffMs,
            j.owner ?? null,
            j.leaseUntil ?? null,
            j.error ?? null,
            j.created,
            j.updated,
            j.expires ?? null,
          )
          if (this.row(j.id)!.updated !== before) n++
        } catch {
          /* another active job of that key is here: the holder's rows settle it when it finishes */
        }
      return n
    })
  }
}
