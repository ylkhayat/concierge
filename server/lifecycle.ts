// Every state change of a job, exec run, explanation or codebase map goes through transition(): it checks the move
// against one table of what may follow what, and appends it to the event log (events.jsonl, append-only). The log is
// the history nothing else keeps: state.json holds each PR's latest job only, and a feed only what the agent said.
// The Runs view and its totals are read from it. Own paths (no import of store.ts, which calls this while loading).
//
// The files are what is written first and what travels between machines (replica.ts). Readers ask the database's
// events table instead (db.ts events*, handed over by store.ts once the database is open): every machine's file is
// read into it from where the last reading stopped, and this machine's own events are also written to it as they
// happen. Without the table (a test of this file alone, or its step of the database's shape failed) the files are read.
import { appendFile } from 'node:fs/promises'
import { appendFileSync, closeSync, mkdirSync, openSync, readSync, renameSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { EventRow, StateDb } from './db.ts'
import { STATE_DIR } from './paths.ts'
import { copies, mine, readLines } from './perMachine.ts'

export type RunState = 'queued' | 'running' | 'done' | 'failed' | 'interrupted' | 'cancelled'
export type Entity = 'job' | 'exec' | 'explain' | 'base' | 'op' // op: a tool run on a PR (Smart rebase, re-run checks…)

// what may follow what. running → queued: its session was gone (it starts over) or a restart stopped it (it continues).
// A finished one starts again only as a new run (queued). interrupted is final until you act: nothing restarts it.
const LEGAL: Record<RunState, RunState[]> = {
  queued: ['running', 'cancelled', 'interrupted'],
  running: ['done', 'failed', 'cancelled', 'interrupted', 'queued'],
  done: ['queued', 'failed'], // failed: found afterwards to have ended on a refusal, not an answer
  failed: ['queued'],
  cancelled: ['queued'],
  interrupted: ['queued', 'cancelled'],
}
export const legal = (from: RunState | undefined, to: RunState) =>
  from === undefined || from === to || LEGAL[from].includes(to)

export const EVENTS = join(STATE_DIR, 'events.jsonl')
mkdirSync(join(EVENTS, '..'), { recursive: true })
// a log that only grows: past 20 MB (months of runs) it moves aside as events-<date>.jsonl and a new one starts
// each machine appends to its own copy (perMachine.ts); runs() reads them all, in time order
const OWN_EVENTS = mine(EVENTS)
try {
  if (statSync(OWN_EVENTS).size > 20 * 1024 * 1024)
    renameSync(OWN_EVENTS, OWN_EVENTS.replace(/\.jsonl$/, `-${new Date().toISOString().slice(0, 10)}.jsonl`))
} catch {
  /* none yet */
}

export type RunEvent = {
  at: string
  entity: Entity
  id: string // the PR, ticket run or repo it belongs to
  run: string // one run of it: a PR job's queuedAt, an exec run's id, a task's queuedAt
  kind?: string
  from?: RunState
  to: RunState
  cause: string
  costUsd?: number
  turns?: number
  refused?: number
  error?: string
  illegal?: true
  skills?: string[]
  steers?: number // on its last event: the skills it used, and how many times you steered it while it ran
}

// --- the events table: the files, read into the database ------------------------------------------------------------
let table: StateDb | undefined
let tableSaid = false
/** The table failed (a full disk, a locked file): said once, and the files are read instead. */
const tableFailed = (what: string, e: unknown) => {
  if (!tableSaid) {
    tableSaid = true
    console.error(`events: ${what} (${(e as Error).message}); the event files are read instead`)
  }
}
/** Which machine wrote an events file, by its name: events.<machine>.jsonl; the plain one: '' (one machine, or from before there were several). */
const machineOf = (file: string) => /^events\.([\w.-]+)\.jsonl$/.exec(basename(file))?.[1] ?? ''
const OWN = machineOf(OWN_EVENTS)
const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v))
const rowOf = (e: RunEvent, machine: string, body: string): EventRow | undefined =>
  e && typeof e === 'object' && typeof e.at === 'string'
    ? {
        at: e.at,
        entity: str(e.entity),
        ent: str(e.id),
        run: str(e.run),
        to: str(e.to),
        cause: str(e.cause),
        machine,
        body,
      }
    : undefined
const CHUNK = 16 * 1024 * 1024
/**
 * Read into the table what every machine's events file has gained since it was last read (kv events:read:<file> holds
 * how far that was). Only whole lines; a line already there is left alone, so reading anything twice adds nothing.
 * ponytail: a file replaced by a longer one with other lines (moved aside past 20 MB and grown back past where the
 * reading stopped, all between two readings) would lose its first lines here; readings are minutes apart at most.
 */
function ingest(db: StateDb) {
  for (const f of copies(EVENTS)) {
    let size: number
    try {
      size = statSync(f).size
    } catch {
      continue
    }
    const k = `events:read:${basename(f)}`
    let from = Number(db.getKv(k) ?? 0) || 0
    if (from > size) from = 0 // a new, shorter file under that name (the old one was moved aside): from its start
    while (from < size) {
      const n = Math.min(size - from, CHUNK),
        buf = Buffer.alloc(n),
        fd = openSync(f, 'r')
      try {
        readSync(fd, buf, 0, n, from)
      } finally {
        closeSync(fd)
      }
      const end = buf.lastIndexOf(10)
      if (end < 0) {
        if (n < CHUNK) break
        from += n
        continue
      } // a line still being written: next time
      const rows: EventRow[] = [],
        machine = machineOf(f)
      for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
        if (!line.startsWith('{')) continue
        try {
          const r = rowOf(JSON.parse(line), machine, line)
          if (r) rows.push(r)
        } catch {
          /* a line cut by a crash */
        }
      }
      db.eventsAdd(rows)
      from += end + 1
      db.setKv(k, String(from))
    }
  }
}
/** Hand over the open database (store.ts, before it asks for lastWords): from here on the events are read from its table. */
export function useEventsTable(db: StateDb | undefined) {
  table = db?.eventsReady ? db : undefined
  read = undefined
  if (table)
    try {
      ingest(table)
    } catch (e) {
      tableFailed("couldn't read the event files into the database", e)
      table = undefined
    }
}

let writing: Promise<void> = Promise.resolve()
let sync = false // while the server goes down: written at once, since nothing waits for a promise any more
export const eventsSync = () => {
  sync = true
}
function record(e: RunEvent) {
  const body = JSON.stringify(e),
    line = body + '\n'
  // the table too, at once: a reader sees it before the file has it (read from the file later, it is the same row)
  if (table)
    try {
      const r = rowOf(e, OWN, body)
      if (r) table.eventsAdd([r])
    } catch (err) {
      tableFailed("couldn't write an event to the database", err)
    }
  if (sync) {
    try {
      appendFileSync(OWN_EVENTS, line)
    } catch {
      /* nothing to do */
    }
    return
  }
  writing = writing
    .then(() => appendFile(OWN_EVENTS, line))
    .catch((err) => console.error('events:', (err as Error).message))
}
export const eventsWritten = () => writing

// --- what a restart may pick up -----------------------------------------------------------------------------------
// A machine starts with its own copy of the state, which may be minutes behind another machine's: it said `running`
// for runs that had ended elsewhere a quarter of an hour before, put them back in the queue ("running → queued,
// restart" after "done, result" in the log, seven times in two days) and, being the newer change, that stale entry
// then won over the finished one. The event log is appended at once and never behind, so a start asks it first.
export type LastWord = Pick<RunEvent, 'to' | 'at'> & { own: boolean } // own: this machine wrote it
export const runEventKey = (entity: Entity, id: string, run: string) => `${entity}|${id}|${run}`
/**
 * A run the loaded state calls running: continue it (`pick-up`), leave its entry alone because another machine has
 * said more about it since and its entry is on its way (`elsewhere`), or it ended (`ended`: here, so the state is set
 * to what the log says; a run with an end time never goes back in the queue either way).
 */
export function atBoot(
  run: { startedAt?: string; endedAt?: string; summary?: string; error?: string },
  last?: LastWord,
): { how: 'pick-up' } | { how: 'elsewhere' } | { how: 'ended'; to: RunState; at: string; logged: boolean } {
  const news = last && last.to !== 'running' && last.at >= (run.startedAt ?? '') ? last : undefined // an end older than the start the state knows isn't about this start
  const over = !!news && news.to !== 'queued'
  if (news && !news.own) return { how: 'elsewhere' }
  if (over) return { how: 'ended', to: news!.to, at: news!.at, logged: true }
  // an end time on a running run: it ended and only its last state wasn't saved (a start always clears the end time)
  if (run.endedAt)
    return { how: 'ended', to: run.summary && !run.error ? 'done' : 'failed', at: run.endedAt, logged: false }
  return { how: 'pick-up' } // also one this machine put back in the queue and didn't get to save
}
/** Each run's last word in the event log, from every machine's copy. Read once while the state loads (not on a
 *  request), and only the end of each file. ponytail: the last 4 MB per machine; a run older than that is picked up as before. */
export function lastWords(tail = 4 * 1024 * 1024): Map<string, LastWord> {
  const out = new Map<string, LastWord>()
  // from the table: every machine's events, however long ago (no tail)
  if (table)
    try {
      ingest(table)
      for (const e of table.eventsSince()) {
        const k = runEventKey(e.entity as Entity, e.ent, e.run),
          prev = out.get(k)
        if (!prev || e.at >= prev.at) out.set(k, { to: e.to as RunState, at: e.at, own: e.machine === OWN })
      }
      return out
    } catch (e) {
      tableFailed("couldn't read the events from the database", e)
      out.clear()
    }
  for (const f of copies(EVENTS)) {
    let text = ''
    try {
      const size = statSync(f).size,
        n = Math.min(size, tail),
        buf = Buffer.alloc(n),
        fd = openSync(f, 'r')
      try {
        readSync(fd, buf, 0, n, size - n)
      } finally {
        closeSync(fd)
      }
      text = buf.toString('utf8')
    } catch {
      continue
    }
    for (const line of text.split('\n')) {
      if (!line.startsWith('{')) continue
      let e: RunEvent
      try {
        e = JSON.parse(line)
      } catch {
        continue
      } // a line cut by a crash, or by where the tail starts
      const k = runEventKey(e.entity, e.id, e.run),
        prev = out.get(k)
      if (!prev || e.at >= prev.at) out.set(k, { to: e.to, at: e.at, own: f === OWN_EVENTS })
    }
  }
  return out
}

type Thing = { state: RunState; error?: string }
/**
 * Move `thing` to `to` for `cause` ("started", "result", "cancelled", "session gone", "restart"…), with what changes
 * alongside. An illegal move is still made (stopping a run halfway would be worse) but logged loudly and marked in
 * the event log, so a lifecycle bug shows up instead of hiding in a state nobody expected.
 */
/** Bumped on every state change: what is worked out from the runs' states can be kept until it moves. */
export let stateEpoch = 0
/** Told of each move (store.ts: a run that is going holds a job, jobs.ts, until it leaves `running`). */
export const onTransition: Array<
  (entity: Entity, id: string, run: string, from: RunState | undefined, to: RunState, facts: RunFacts) => void
> = []
/** What a move says of the run: what its last part cost, the skills it used, how often you steered it. */
type RunFacts = Pick<RunEvent, 'kind' | 'costUsd' | 'turns' | 'refused' | 'skills' | 'steers'>
export function transition<T extends Thing>(
  entity: Entity,
  id: string,
  run: string,
  thing: T,
  to: RunState,
  cause: string,
  extra: Partial<T> = {},
  facts: RunFacts = {},
): T {
  const from = thing.state
  const ok = legal(from, to)
  if (!ok) console.warn(`lifecycle: ${entity} ${id} went ${from} → ${to} (${cause}), which the table doesn't allow`)
  Object.assign(thing, extra, { state: to })
  stateEpoch++
  record({
    at: new Date().toISOString(),
    entity,
    id,
    run,
    from,
    to,
    cause,
    ...facts,
    ...(to === 'failed' || to === 'interrupted' ? { error: thing.error?.slice(0, 300) } : {}),
    ...(ok ? {} : { illegal: true as const }),
  })
  for (const f of onTransition) f(entity, id, run, from, to, facts)
  return thing
}

// The event log, read and parsed once for as long as its files stay as they are (their sizes and dates): the runs
// page, the standup and the skills views each asked for it, some twice in one request, and each read and parsed every
// machine's whole file again.
let read: { sig: string; from: string; events: RunEvent[] } | undefined
/** The events from `since` on (an ISO time; the files give them all), oldest first. */
async function events(since = ''): Promise<RunEvent[]> {
  if (table)
    try {
      return eventsFromTable(table, since)
    } catch (e) {
      tableFailed("couldn't read the events from the database", e)
    }
  return eventsFromFiles()
}
/** From the table: what the files gained is read in first; kept until an event is added, for callers asking twice. */
export function eventsFromTable(db: StateDb, since = ''): RunEvent[] {
  ingest(db)
  const sig = `table:${db.eventsHead()}`
  if (read && read.sig === sig && read.from <= since) return read.events
  const out: RunEvent[] = []
  for (const r of db.eventsSince(since))
    try {
      out.push(JSON.parse(r.body))
    } catch {
      /* never written that way */
    }
  read = { sig, from: since, events: out }
  return out
}
/** From the files: every machine's whole file, parsed once for as long as they stay as they are. */
export async function eventsFromFiles(): Promise<RunEvent[]> {
  const sig = copies(EVENTS)
    .map((f) => {
      try {
        const s = statSync(f)
        return `${f}:${s.size}:${s.mtimeMs}`
      } catch {
        return f
      }
    })
    .join('|')
  if (read && read.sig === sig) return read.events
  const out: RunEvent[] = []
  for (const line of (await readLines(EVENTS)).split('\n')) {
    if (line)
      try {
        out.push(JSON.parse(line))
      } catch {
        /* a line cut by a crash */
      }
  }
  read = { sig, from: '', events: out }
  return out
}

/** The event log's runs, newest first: each run's last word (its state now) with what it cost and why it ended. */
export async function runs(sinceDays = 7) {
  const since = new Date(Date.now() - sinceDays * 86400_000).toISOString()
  const byRun = new Map<string, RunEvent & { startedAt?: string; queuedAt?: string; restarts: number }>()
  for (const e of await events(since)) {
    if (e.at < since) continue
    const k = `${e.entity}|${e.id}|${e.run}`
    const prev = byRun.get(k)
    const r = {
      ...prev,
      ...e,
      restarts: (prev?.restarts ?? 0) + (e.cause === 'restart' ? 1 : 0),
      queuedAt: prev?.queuedAt ?? (e.to === 'queued' ? e.at : undefined),
      startedAt: prev?.startedAt ?? (e.to === 'running' ? e.at : undefined),
      // a run that was paused or continued ran in parts, each event carrying its own part's cost: the run cost their sum
      costUsd:
        e.from === 'running' ? (prev?.costUsd ?? 0) + (e.costUsd ?? 0) || undefined : (prev?.costUsd ?? e.costUsd),
      turns: e.turns ?? prev?.turns,
      refused: e.refused ?? prev?.refused,
      kind: e.kind ?? prev?.kind,
      skills: e.skills ?? prev?.skills,
      steers: e.steers ?? prev?.steers,
    }
    byRun.set(k, r)
  }
  return [...byRun.values()].sort((a, b) => b.at.localeCompare(a.at))
}

/** Per day: how many runs ended, how they ended, what they cost, how many commands were refused. */
export async function totals(sinceDays = 7) {
  const days = new Map<
    string,
    {
      day: string
      runs: number
      done: number
      failed: number
      cancelled: number
      interrupted: number
      refused: number
      costUsd: number
    }
  >()
  for (const r of await runs(sinceDays)) {
    if (!['done', 'failed', 'cancelled', 'interrupted'].includes(r.to)) continue
    const day = new Date(r.at).toLocaleDateString('en-CA')
    const d = days.get(day) ?? {
      day,
      runs: 0,
      done: 0,
      failed: 0,
      cancelled: 0,
      interrupted: 0,
      refused: 0,
      costUsd: 0,
    }
    d.runs++
    ;(d as any)[r.to]++
    d.refused += r.refused ?? 0
    d.costUsd += r.costUsd ?? 0
    days.set(day, d)
  }
  return [...days.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((d) => ({ ...d, costUsd: Math.round(d.costUsd * 100) / 100 }))
}
