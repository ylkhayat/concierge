// The conductors table (migration 4): one row per conductor, its plan as JSON (conductorPlan.ts). Like jobs.ts it sits
// beside the entries and not in the change log: a follower gets the rows in the replica answer, each by its own
// `updated` (replica.ts), so a row an older machine cannot read never lands in its entries. Only the lease holder
// writes (conductor.ts checks fleet.mayWrite); a follower applies what the holder sends.
//
// Every change goes through `update(id, fn)`: it re-reads the row, applies `fn` to the fresh copy and writes it, so a
// tick that awaited an effect never overwrites a press or a stop that came in meanwhile.
import { randomUUID } from 'node:crypto'
import type { StateDb } from './db.ts'
import type { Plan, Targets } from './conductorPlan.ts'

export type ConductorStatus =
  | 'draft' // planned, not approved: nothing runs
  | 'approved' // approved, the first tick has not run
  | 'running'
  | 'waiting' // only waits (on a run, CI, a review)
  | 'blocked' // a step needs you (a press, an answer, a cap raised)
  | 'paused'
  | 'stopping'
  | 'stopped'
  | 'done'
  | 'failed'

export const LIVE: ConductorStatus[] = ['approved', 'running', 'waiting', 'blocked']

/** What stop-everything did: runs it ended, and what it could not undo (said, never hidden). */
export type Stopped = { at: number; cancelled: string[]; notUndone: string[] }

export type Conductor = {
  id: string
  goal: string
  targets: Targets
  status: ConductorStatus
  plan: Plan
  budgetUsd: number // the most it may spend in all (conductorCapUsd)
  spentUsd: number // what its linked runs cost so far
  maxRuns: number // the most runs it may start
  runs: string[] // the runs it started: `exec:<id>` or `pr:<id>`
  note?: string // one line on why it is as it is ("blocked: cap")
  stopped?: Stopped
  ownerMachine?: string // the lease holder that approved it
  level?: string // Basic or Advanced when it was made
  created: number
  updated: number
}
type Row = {
  id: string
  goal: string
  targets: string
  status: ConductorStatus
  plan: string
  budget_usd: number
  spent_usd: number
  max_runs: number
  runs: string
  note: string | null
  stopped: string | null
  owner_machine: string | null
  level: string | null
  created: number
  updated: number
}
const toConductor = (r: Row): Conductor => ({
  id: r.id,
  goal: r.goal,
  targets: JSON.parse(r.targets),
  status: r.status,
  plan: JSON.parse(r.plan),
  budgetUsd: r.budget_usd,
  spentUsd: r.spent_usd,
  maxRuns: r.max_runs,
  runs: JSON.parse(r.runs),
  ...(r.note !== null && { note: r.note }),
  ...(r.stopped !== null && { stopped: JSON.parse(r.stopped) }),
  ...(r.owner_machine !== null && { ownerMachine: r.owner_machine }),
  ...(r.level !== null && { level: r.level }),
  created: r.created,
  updated: r.updated,
})
const params = (c: Conductor) =>
  [
    c.id,
    c.goal,
    JSON.stringify(c.targets),
    c.status,
    JSON.stringify(c.plan),
    c.budgetUsd,
    c.spentUsd,
    c.maxRuns,
    JSON.stringify(c.runs),
    c.note ?? null,
    c.stopped ? JSON.stringify(c.stopped) : null,
    c.ownerMachine ?? null,
    c.level ?? null,
    c.created,
    c.updated,
  ] as const

export class Conductors {
  private store: StateDb
  private clock: () => number
  constructor(store: StateDb, clock: () => number = Date.now) {
    this.store = store
    this.clock = clock
  }
  private get db() {
    return this.store.raw
  }
  /** `updated` is unique and only grows across the table (a follower asking "after this time" never misses a row). */
  private stamp() {
    const top = (this.db.prepare('SELECT COALESCE(MAX(updated), 0) AS n FROM conductors').get() as { n: number }).n
    return Math.max(this.clock(), top + 1)
  }
  create(c: Omit<Conductor, 'id' | 'created' | 'updated' | 'runs' | 'spentUsd'> & { id?: string }): Conductor {
    const now = this.clock()
    const row: Conductor = {
      ...c,
      id: c.id ?? randomUUID().slice(0, 8),
      runs: [],
      spentUsd: 0,
      created: now,
      updated: this.stamp(),
    }
    this.db
      .prepare(
        `INSERT INTO conductors (id, goal, targets, status, plan, budget_usd, spent_usd, max_runs, runs, note, stopped, owner_machine, level, created, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...params(row))
    return row
  }
  get(id: string): Conductor | undefined {
    const r = this.db.prepare('SELECT * FROM conductors WHERE id = ?').get(id) as Row | undefined
    return r && toConductor(r)
  }
  list(o: { live?: boolean; limit?: number } = {}): Conductor[] {
    return (this.db.prepare('SELECT * FROM conductors ORDER BY updated DESC LIMIT ?').all(o.limit ?? 200) as Row[])
      .map(toConductor)
      .filter((c) => !o.live || LIVE.includes(c.status) || c.status === 'stopping')
  }
  /** Change one conductor: `fn` gets a fresh copy and edits it (or returns false to leave it). Returns the row as written. */
  update(id: string, fn: (c: Conductor) => void | false): Conductor | undefined {
    const c = this.get(id)
    if (!c) return undefined
    if (fn(c) === false) return c
    c.updated = this.stamp()
    this.db
      .prepare(
        `UPDATE conductors SET goal = ?2, targets = ?3, status = ?4, plan = ?5, budget_usd = ?6, spent_usd = ?7, max_runs = ?8,
           runs = ?9, note = ?10, stopped = ?11, owner_machine = ?12, level = ?13, updated = ?15 WHERE id = ?1`,
      )
      .run(...params(c))
    return c
  }

  // --- the replica answer (replica.ts) -------------------------------------------------------------------------------
  changedSince(since: number, limit = 500): Conductor[] {
    return (
      this.db.prepare('SELECT * FROM conductors WHERE updated > ? ORDER BY updated LIMIT ?').all(since, limit) as Row[]
    ).map(toConductor)
  }
  /** Take the holder's rows: each if newer than this machine's own copy. */
  apply(rows: Conductor[]): number {
    let n = 0
    const put = this.db.prepare(
      `INSERT INTO conductors (id, goal, targets, status, plan, budget_usd, spent_usd, max_runs, runs, note, stopped, owner_machine, level, created, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET goal = excluded.goal, targets = excluded.targets, status = excluded.status,
         plan = excluded.plan, budget_usd = excluded.budget_usd, spent_usd = excluded.spent_usd, max_runs = excluded.max_runs,
         runs = excluded.runs, note = excluded.note, stopped = excluded.stopped, owner_machine = excluded.owner_machine,
         level = excluded.level, updated = excluded.updated WHERE excluded.updated > conductors.updated`,
    )
    for (const c of rows) {
      const before = this.get(c.id)?.updated
      put.run(...params(c))
      if (this.get(c.id)!.updated !== before) n++
    }
    return n
  }
}
