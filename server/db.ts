// The state on disk: one SQLite database per machine (Node's built-in node:sqlite, no dependency), instead of a whole
// JSON file rewritten on every change. Each entry (one PR, one run, one setting: merge.ts's keys) is a row, and every
// change is also appended to a change log, so another machine can follow this one by asking for what changed since
// the last change it has (replica.ts): a run's update moves a few kilobytes, not the 7 MB file a file sync re-sent.
// Only the machine holding the lease writes its own changes (fleet.ts); the others apply what they pull, and log it too,
// so whichever machine holds the lease next can be followed the same way.
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { renameSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { MIGRATIONS, type Migration } from './migrations/index.ts'

export type Change = { seq: number; key: string; value: string | null; at: string } // value null: the entry was deleted
// Changes kept for a follower to catch up from; one further behind takes every entry instead, which is the smaller
// download anyway (the whole state is a few megabytes, the log of a day far more). So the log is kept short.
const KEEP = 20_000
const TRIM_EVERY = 10 * 60_000 // and trimmed by the clock: a count of this process's writes never got there across restarts

/** One event of the event log as the table holds it: what it is about (entity, ent), which run, where it went, who wrote it, and its line. */
export type EventRow = {
  at: string
  entity: string
  ent: string
  run: string
  to: string
  cause: string
  machine: string
  body: string
}
/** How opening went for the shape: a step that failed (the database is as it was before it), or a copy that couldn't be kept. */
export type MigrationFailure = { n: number; name: string; error: string }
export type OpenOptions = {
  migrations?: Migration[] // the steps to take (a test gives its own)
  /** Called once before the first step a database with rows in it takes: keep a copy. If it throws, no step is taken. */
  before?: (db: StateDb, from: number, to: number) => void
  /** Check the file is sound before anything else is done with it (check()); a damaged one is not opened: it throws. */
  check?: boolean
}
// SQLite's two results that are about the file itself: it is damaged, or it is no database. node:sqlite puts the
// result on its errors as `errcode`, whose low byte is the result and the rest its kind (a damaged index, …)
const SQLITE_CORRUPT = 11,
  SQLITE_NOTADB = 26
/**
 * Whether an error from opening or reading a database says its file is damaged. Anything else (another process holds
 * it, the disk is full, it may not be written) says nothing about what the file holds.
 */
export function damaged(e: unknown): boolean {
  const code = (e as { errcode?: unknown } | undefined)?.errcode
  return typeof code === 'number' && [SQLITE_CORRUPT, SQLITE_NOTADB].includes(code & 0xff)
}

/**
 * A copy of a database in a file of its own, as it is at one moment, without the change log (it is for followers, and
 * a copy without it is a tenth the size). VACUUM INTO reads in one transaction: what another connection writes
 * meanwhile goes to the write-ahead log and is not in the copy.
 */
export function copyWithoutLog(from: DatabaseSync, dest: string) {
  from.prepare('VACUUM INTO ?').run(dest)
  const copy = new DatabaseSync(dest)
  try {
    copy.exec('DELETE FROM changes; VACUUM;')
  } finally {
    copy.close()
  }
}
/** What a copy still being made ends in (its rollback journal's name too): never taken for a copy. */
export const UNFINISHED = /\.unfinished(-journal)?$/
const COPY_MS = 30 * 60_000 // a copy that takes longer is stuck: half a minute is the longest seen on a busy machine

// How much one answer to another machine holds: a page this size is read, sent and compared in a few milliseconds each,
// where a whole state held the thread for a second and more on both sides
const PAGE = 2_000_000
/** `rows` until they hold PAGE characters, one row at least. */
function upTo<T extends { value: string | null }>(rows: Iterable<T>): T[] {
  const out: T[] = []
  let chars = 0
  for (const r of rows) {
    out.push(r)
    chars += r.value?.length ?? 0
    if (chars >= PAGE) break
  }
  return out
}

/**
 * Another machine's whole state as it comes, page by page, beside this one's, which this leaves as it is: `changes` says
 * what would make it theirs, and whoever asks writes that in one go. The pages are of different moments, so together
 * they are a state that machine may never have had until what changed there since the first of them is in too (`log`).
 * Written as they come are only the entries of the kind `ahead` (a top-level name) that are new here: for what nothing
 * reads until the entry it belongs to is here too, and is most of a state's size (patches.ts). A take that is given up
 * leaves those, and the next one removes what that machine no longer has.
 */
export class Incoming {
  private db: StateDb
  private theirs = new Map<string, string>()
  private differ = new Set<string>()
  private from: number
  private ahead?: string
  constructor(db: StateDb, ahead?: string) {
    this.db = db
    this.ahead = ahead
    this.from = db.head()
  }
  add(page: [string, string][]) {
    const now: { key: string; value: string }[] = []
    for (const [key, value] of page) {
      this.theirs.set(key, value)
      const ours = this.db.get(key)
      if (ours === undefined && this.ahead && key.startsWith(`${this.ahead}/`)) now.push({ key, value })
      else if (ours !== value) this.differ.add(key)
    }
    this.db.write(now)
  }
  /** What changed there since, oldest first. */
  log(changes: { key: string; value: string | null }[]) {
    for (const { key, value } of changes)
      if (value === null) {
        this.theirs.delete(key)
        this.differ.delete(key)
      } else {
        this.theirs.set(key, value)
        this.differ.add(key)
      }
  }
  /** What makes this state theirs. What changed here since the first page is compared again. */
  changes(): { key: string; value: string | null }[] {
    for (const k of this.db.changedKeys(this.from)) if (this.theirs.has(k)) this.differ.add(k)
    return [
      ...[...this.differ].flatMap((key) => {
        const value = this.theirs.get(key)!
        return this.db.get(key) === value ? [] : [{ key, value }]
      }),
      ...this.db.keys().flatMap((key) => (this.theirs.has(key) ? [] : [{ key, value: null }])),
    ]
  }
}

const hashOf = (key: string, value: string) => createHash('sha256').update(key).update('\0').update(value).digest()

export class StateDb {
  private db: DatabaseSync
  private file: string
  private trimmedAt = 0
  private keep: number
  /** A step of the shape that didn't go through at this opening (none: all taken). */
  failed?: MigrationFailure
  constructor(file: string, keep = KEEP, opts: OpenOptions = {}) {
    this.keep = keep
    this.file = file
    this.db = new DatabaseSync(file)
    // WAL: a write never waits for a read; NORMAL: durable at each checkpoint, which is what a crash can cost here
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;')
    if (opts.check) {
      const wrong = this.check()
      if (wrong.length) {
        try {
          this.db.close()
        } catch {
          /* as it is */
        }
        throw Object.assign(
          new Error(
            `it is damaged: ${wrong.slice(0, 3).join('; ')}${wrong.length > 3 ? `; and ${wrong.length - 3} more` : ''}`,
          ),
          { errcode: SQLITE_CORRUPT },
        )
      }
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL, at TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, value TEXT, at TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;`)
    this.migrate(opts.migrations ?? MIGRATIONS, opts.before)
    // on opening: an old log is cut to what is kept, and the room it held given back to the disk
    this.trim()
    this.compact()
  }
  /**
   * What SQLite finds wrong with the file (none: it is sound). PRAGMA integrity_check, the full one: every page, every
   * row, and every index against its table (an index that disagrees with its table is an entry that is there and not
   * found by its key). quick_check leaves the indexes out and is no faster here: nearly all of the file is the entries'
   * own values, which both read (87 MB of state: 140 ms cold, 22 ms warm, either way; dev/overhaul/storage.md).
   * A check that can't be made (the file is held, the disk is full) found nothing: that error is thrown as it is.
   */
  check(): string[] {
    try {
      return (this.db.prepare('PRAGMA integrity_check(20)').all() as { integrity_check: string }[])
        .map((r) => r.integrity_check)
        .filter((x) => x !== 'ok')
    } catch (e) {
      if (!damaged(e)) throw e
      return [(e as Error).message]
    }
  }
  /** The number of the last step of the shape this database has taken (0: the three tables it began with). */
  get schema(): number {
    return Number(this.getKv('schema') ?? 0) || 0
  }
  /**
   * Take the steps this database hasn't yet (migrations/index.ts), in order, each in its own transaction with its
   * number: a step either happened whole and is counted, or didn't happen. The first that fails stops the rest, is said,
   * and is tried again at the next opening.
   */
  private migrate(list: Migration[], before?: OpenOptions['before']) {
    const from = this.schema,
      todo = list.filter((m) => m.n > from).sort((a, b) => a.n - b.n)
    const known = list.reduce((n, m) => Math.max(n, m.n), 0)
    if (from > known)
      console.warn(
        `state: this database is at step ${from} of its shape and this version knows ${known}: opened as it is (a newer version made it)`,
      )
    if (!todo.length) return
    const to = todo.at(-1)!.n
    // a database with nothing in it has nothing to lose: no copy
    const fresh = this.empty && this.head() === 0
    if (before && !fresh) {
      try {
        before(this, from, to)
      } catch (e) {
        this.failed = {
          n: todo[0].n,
          name: todo[0].name,
          error: `no copy could be kept first (${(e as Error).message})`,
        }
        console.error(
          `state: the database stays at step ${from} of its shape: ${this.failed.error}. Step ${todo[0].n} (${todo[0].name}) is tried again at the next start.`,
        )
        return
      }
    }
    for (const m of todo) {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        m.up(this.db)
        this.setKv('schema', String(m.n))
        this.db.exec('COMMIT')
      } catch (e) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          /* SQLite already rolled it back */
        }
        this.failed = { n: m.n, name: m.name, error: (e as Error).message }
        console.error(
          `state: step ${m.n} of the database's shape (${m.name}) failed and was undone: ${this.failed.error}. The database is as it was, at step ${this.schema}; it is tried again at the next start.`,
        )
        return
      }
    }
    if (!fresh)
      console.log(`state: the database's shape went from step ${from} to ${to} (${todo.map((m) => m.name).join('; ')})`)
  }
  /** Cut the change log to the last `keep` changes. */
  trim() {
    this.trimmedAt = Date.now()
    this.db.prepare('DELETE FROM changes WHERE seq <= ?').run(this.head() - this.keep)
  }
  /** Give freed pages back to the disk when they are most of the file (a log that was never trimmed): a rewrite of what is live. */
  private compact() {
    const n = (q: string) => Object.values(this.db.prepare(q).get() as Record<string, number>)[0]
    const pages = n('PRAGMA page_count'),
      free = n('PRAGMA freelist_count')
    if (pages < 2560 || free < pages / 2) return // under 10 MB, or mostly live: nothing worth a rewrite
    try {
      this.db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);')
    } catch {
      /* another reader has it open: next start */
    }
  }
  private tables = new Set<string>()
  /** Whether a table is there (a step that failed leaves its table out, and what would use it does without). */
  private has(table: string): boolean {
    if (
      !this.tables.has(table) &&
      this.db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
    )
      this.tables.add(table)
    return this.tables.has(table)
  }

  // --- the cache: what can be read or worked out again. Beside the entries, with an expiry per row; never in the change
  // log, so never sent to another machine (each fills its own). Without its table (its step failed) nothing is kept.
  get cacheReady(): boolean {
    return this.has('cache')
  }
  /** Every cached value that hasn't expired, by key. */
  cacheAll(now = Date.now()): Map<string, string> {
    const out = new Map<string, string>()
    if (!this.cacheReady) return out
    for (const r of this.db.prepare('SELECT key, value FROM cache WHERE expires IS NULL OR expires > ?').all(now) as {
      key: string
      value: string
    }[])
      out.set(r.key, r.value)
    return out
  }
  cacheGet(key: string, now = Date.now()): string | undefined {
    if (!this.cacheReady) return undefined
    return (
      this.db.prepare('SELECT value FROM cache WHERE key = ? AND (expires IS NULL OR expires > ?)').get(key, now) as
        { value: string } | undefined
    )?.value
  }
  /** Set (JSON) or drop (null) cached values in one transaction. `ttl`: how long each counts from now, in ms (none: it stays). */
  cacheWrite(
    changes: { key: string; value: string | null }[],
    ttl: (key: string) => number | undefined = () => undefined,
    now = Date.now(),
  ) {
    if (!changes.length || !this.cacheReady) return
    const set = this.db.prepare(
      'INSERT INTO cache (key, value, at, expires) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at, expires = excluded.expires',
    )
    const del = this.db.prepare('DELETE FROM cache WHERE key = ?')
    const at = new Date(now).toISOString()
    this.db.exec('BEGIN')
    try {
      for (const c of changes) {
        if (c.value === null) del.run(c.key)
        else {
          const t = ttl(c.key)
          set.run(c.key, c.value, at, t === undefined ? null : now + t)
        }
      }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  /** Remove the cached values that have expired. Returns how many went. */
  cachePurge(now = Date.now()): number {
    if (!this.cacheReady) return 0
    return Number(this.db.prepare('DELETE FROM cache WHERE expires IS NOT NULL AND expires <= ?').run(now).changes)
  }
  /** The entries of these kinds (a top-level name: itself and everything under "<name>/"). */
  entriesOfKinds(kinds: string[]): { key: string; value: string; at: string }[] {
    const q = this.db.prepare('SELECT key, value, at FROM entries WHERE key = ? OR (key > ? AND key < ?)') // "/" is followed by "0"
    return kinds.flatMap((k) => q.all(k, `${k}/`, `${k}0`) as { key: string; value: string; at: string }[])
  }
  /**
   * Move the entries of these kinds into the cache, in one transaction: each is copied there (unless the cache has a
   * newer one), taken out of the entries, and logged as gone, so a machine following this one drops its copy too (it
   * reads them again itself if it ever runs Concierge). `before` is called first when there is anything to move: keep a
   * copy. Returns how many moved; none without the cache's table.
   */
  moveToCache(
    kinds: string[],
    ttl: (key: string) => number | undefined = () => undefined,
    before?: (rows: number) => void,
    now = Date.now(),
  ): number {
    if (!this.cacheReady || !kinds.length) return 0
    const rows = this.entriesOfKinds(kinds)
    if (!rows.length) return 0
    before?.(rows.length)
    const put = this.db.prepare(
      'INSERT INTO cache (key, value, at, expires) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at, expires = excluded.expires WHERE excluded.at > cache.at',
    )
    const del = this.db.prepare('DELETE FROM entries WHERE key = ?')
    const log = this.db.prepare('INSERT INTO changes (key, value, at) VALUES (?, NULL, ?)')
    const at = new Date(now).toISOString()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const r of rows) {
        const t = ttl(r.key)
        put.run(r.key, r.value, r.at, t === undefined ? null : now + t)
        del.run(r.key)
        log.run(r.key, at)
      }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    this.sums = undefined // (read again when next asked)
    return rows.length
  }

  // --- the event log's rows (lifecycle.ts): every machine's events, read from their files and written as they happen.
  // Not in the change log: each machine fills its own from the files, which are what travels.
  get eventsReady(): boolean {
    return this.has('events')
  }
  /** Add events; one already there (the same change, read again from its file) is left as it is. Returns how many were new. */
  eventsAdd(rows: EventRow[]): number {
    if (!rows.length || !this.eventsReady) return 0
    const add = this.db.prepare(
      'INSERT OR IGNORE INTO events (at, entity, ent, run, to_state, cause, machine, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    let n = 0
    this.db.exec('BEGIN')
    try {
      for (const r of rows) n += Number(add.run(r.at, r.entity, r.ent, r.run, r.to, r.cause, r.machine, r.body).changes)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    return n
  }
  /** The events from `at` on (all: ''), oldest first: each as its line has it, and the machine that wrote it. */
  eventsSince(at = ''): EventRow[] {
    if (!this.eventsReady) return []
    return this.db
      .prepare(
        'SELECT at, entity, ent, run, to_state AS "to", cause, machine, body FROM events WHERE at >= ? ORDER BY at, id',
      )
      .all(at) as EventRow[]
  }
  /** One thing's events (a PR's jobs, a ticket's runs), oldest first. */
  eventsOf(entity: string, ent: string, at = ''): EventRow[] {
    if (!this.eventsReady) return []
    return this.db
      .prepare(
        'SELECT at, entity, ent, run, to_state AS "to", cause, machine, body FROM events WHERE entity = ? AND ent = ? AND at >= ? ORDER BY at, id',
      )
      .all(entity, ent, at) as EventRow[]
  }
  /** The last event's number (0: none): it moves whenever one is added. */
  eventsHead(): number {
    return this.eventsReady
      ? (this.db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM events').get() as { n: number }).n
      : 0
  }

  /** Every entry, by key (its JSON); without those of the kind `but` (a top-level name), which are not read. */
  all(but = ''): Map<string, string> {
    const out = new Map<string, string>()
    const rows = but
      ? this.db.prepare('SELECT key, value FROM entries WHERE key < ? OR key >= ?').all(`${but}/`, `${but}0`) // "/" is followed by "0"
      : this.db.prepare('SELECT key, value FROM entries').all()
    for (const r of rows as { key: string; value: string }[]) out.set(r.key, r.value)
    return out
  }
  /** One entry's JSON (undefined: there is none). */
  get(key: string): string | undefined {
    return (this.db.prepare('SELECT value FROM entries WHERE key = ?').get(key) as { value: string } | undefined)?.value
  }
  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM entries').get() as { n: number }).n
  }
  get empty() {
    return !this.db.prepare('SELECT 1 AS x FROM entries LIMIT 1').get()
  }
  /**
   * Write changes in one transaction: each entry set (JSON) or deleted (null), and logged. `own`: this machine's own
   * work, not what it takes from another: the number of the last such change is kept with it (ownWork).
   */
  write(changes: { key: string; value: string | null }[], at = new Date().toISOString(), own = false) {
    if (!changes.length) return
    const set = this.db.prepare(
      'INSERT INTO entries (key, value, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at',
    )
    const del = this.db.prepare('DELETE FROM entries WHERE key = ?')
    const log = this.db.prepare('INSERT INTO changes (key, value, at) VALUES (?, ?, ?)')
    this.db.exec('BEGIN')
    try {
      for (const c of changes) {
        if (c.value === null) del.run(c.key)
        else set.run(c.key, c.value, at)
        log.run(c.key, c.value, at)
      }
      if (own) this.setKv('own', String(this.head()))
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    if (this.sums) for (const c of changes) this.mix(c.key, c.value)
    // the log is trimmed now and then, not on every write
    if (Date.now() - this.trimmedAt > TRIM_EVERY) this.trim()
  }
  /**
   * What the entries hold, in one value: two machines with the same entries have the same one, whatever order they
   * were written in (each entry's hash, combined by xor). Read once from the table, then kept up with every write:
   * asking costs nothing, where hashing a large state each time took a fraction of a second.
   */
  digest(): string {
    if (!this.sums) {
      this.sums = new Map()
      this.sum.fill(0)
      const rows = this.db.prepare('SELECT key, value FROM entries').iterate() as Iterable<{
        key: string
        value: string
      }>
      for (const r of rows) this.mix(r.key, r.value)
    }
    return this.sum.toString('hex')
  }
  /**
   * The same of these entries as a machine holds them that has each entry of `kind` inside another one (patches.ts):
   * `into`: that one's key; `whole`: its value there. What is hashed for it is kept, for as long as both stay the same.
   */
  digestWithin(kind: string, into: (key: string) => string, whole: (key: string) => string): string {
    const sum = Buffer.from(this.digest(), 'hex')
    const xor = (h: Buffer) => {
      for (let i = 0; i < 32; i++) sum[i] ^= h[i]
    }
    const kept = new Map<string, { of: string; hash: Buffer }>()
    for (const [key, h] of this.sums!) {
      if (!key.startsWith(`${kind}/`)) continue
      xor(h)
      const to = into(key),
        outer = this.sums!.get(to)
      if (!outer) continue // (nothing to be in: not there either)
      xor(outer)
      const of = `${h.toString('hex')}${outer.toString('hex')}`,
        was = this.within.get(key)
      const now = was?.of === of ? was : { of, hash: hashOf(to, whole(to)) }
      kept.set(key, now)
      xor(now.hash)
    }
    this.within = kept
    return sum.toString('hex')
  }
  private within = new Map<string, { of: string; hash: Buffer }>()
  private sums?: Map<string, Buffer> // each entry's hash, once digest() was asked
  private sum = Buffer.alloc(32)
  private mix(key: string, value: string | null) {
    const xor = (h: Buffer) => {
      for (let i = 0; i < 32; i++) this.sum[i] ^= h[i]
    }
    const was = this.sums!.get(key)
    if (was) xor(was)
    if (value === null) this.sums!.delete(key)
    else {
      const h = hashOf(key, value)
      this.sums!.set(key, h)
      xor(h)
    }
  }
  /** Make the entries exactly these (a follower that was too far behind takes every entry), logged as changes. */
  replace(entries: Map<string, string>, at = new Date().toISOString()) {
    const have = this.all()
    const changes: { key: string; value: string | null }[] = []
    for (const [k, v] of entries) if (have.get(k) !== v) changes.push({ key: k, value: v })
    for (const k of have.keys()) if (!entries.has(k)) changes.push({ key: k, value: null })
    this.write(changes, at)
    return changes
  }
  /** The connection itself, for jobs.ts: its table sits beside the entries and is read and written as SQL, not as JSON entries. */
  get raw(): DatabaseSync {
    return this.db
  }
  /** The last change's number (0: none yet), also where the log itself was left out (a copy: snapshot). */
  head(): number {
    return (
      this.db.prepare("SELECT COALESCE(MAX(seq), 0) AS n FROM sqlite_sequence WHERE name = 'changes'").get() as {
        n: number
      }
    ).n
  }
  /** Whether this file is a copy (snapshot) nothing was written to since: it had changes, and its log holds none. */
  get isCopy(): boolean {
    return this.head() > 0 && this.oldest() === 0
  }
  /** The oldest change still kept, 0 when none is (a follower behind it takes every entry). */
  oldest(): number {
    return (this.db.prepare('SELECT COALESCE(MIN(seq), 0) AS n FROM changes').get() as { n: number }).n
  }
  /** What changed after `seq`, oldest first: at most `limit` changes, and no more once they hold PAGE characters. */
  since(seq: number, limit = 2000): Change[] {
    return upTo(
      this.db
        .prepare('SELECT seq, key, value, at FROM changes WHERE seq > ? ORDER BY seq LIMIT ?')
        .iterate(seq, limit) as Iterable<Change>,
    )
  }
  /**
   * Change `seq` in one value: its number, its entry, what it set and when. Two changes that ever had one number differ
   * in it, the same entry set to the same again too (the time). Undefined: that change is not kept (any more). What it
   * is made of is compared between machines of different versions: never change it.
   */
  markOf(seq: number): string | undefined {
    if (this.marked?.seq === seq) return this.marked.mark // (asked for the same one every two seconds; a change is never edited)
    const c = this.db.prepare('SELECT seq, key, value, at FROM changes WHERE seq = ?').get(seq) as Change | undefined
    if (!c) return undefined
    const mark = createHash('sha256')
      .update(JSON.stringify([c.seq, c.key, c.value, c.at]))
      .digest('hex')
      .slice(0, 32)
    this.marked = { seq, mark }
    return mark
  }
  private marked?: { seq: number; mark: string }
  /**
   * Everything written so far, on the disk itself. A write is otherwise there at the next checkpoint only: a power cut
   * takes the last ones. One small commit that waits for the disk takes all of the log before it along (`fullfsync`:
   * macOS, where the plain wait ends at the disk's own cache; a word without effect elsewhere). 5 ms on a laptop.
   */
  sync() {
    this.db.exec('PRAGMA synchronous = FULL; PRAGMA fullfsync = ON;')
    try {
      this.setKv('synced', new Date().toISOString())
    } finally {
      this.db.exec('PRAGMA synchronous = NORMAL; PRAGMA fullfsync = OFF;')
    }
  }
  /** The last change that was this machine's own work, since it last held another one's state (0: none). */
  get ownWork(): number {
    return Number(this.getKv('own') ?? 0)
  }
  /** What is here is another machine's state now, and none of it this one's own work any more. */
  noOwnWork() {
    if (this.ownWork) this.setKv('own', '0')
  }
  /** What is kept under `<name>:<of>`, by `of` ("applied:mac": what this machine took of mac's log). */
  kvOf(name: string): [string, string][] {
    return (
      this.db.prepare('SELECT k, v FROM kv WHERE k > ? AND k < ?').all(`${name}:`, `${name};`) as {
        k: string // ":" is followed by ";"
        v: string
      }[]
    ).map((r) => [r.k.slice(name.length + 1), r.v])
  }
  /** The entries after `key`, in the order of their keys, until they hold PAGE characters. None: that was the last. */
  page(key: string): [string, string][] {
    return upTo(
      this.db.prepare('SELECT key, value FROM entries WHERE key > ? ORDER BY key').iterate(key) as Iterable<{
        key: string
        value: string
      }>,
    ).map((r) => [r.key, r.value])
  }
  /** The keys that changed after `seq`, each once. */
  changedKeys(seq: number): string[] {
    return (this.db.prepare('SELECT DISTINCT key FROM changes WHERE seq > ?').all(seq) as { key: string }[]).map(
      (r) => r.key,
    )
  }
  keys(): string[] {
    return (this.db.prepare('SELECT key FROM entries').all() as { key: string }[]).map((r) => r.key)
  }
  getKv(k: string): string | undefined {
    return (this.db.prepare('SELECT v FROM kv WHERE k = ?').get(k) as { v: string } | undefined)?.v
  }
  setKv(k: string, v: string) {
    this.db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v)
  }
  /**
   * A copy of the entries as they are now, made before this returns: for what must not go on without one (a change of
   * the shape, a state replaced whole). It holds the thread for as long as it takes, seconds on a large state.
   */
  snapshot(dest: string) {
    copyWithoutLog(this.db, dest)
  }
  /**
   * The same copy, made by a process of its own (stateCopy.ts) while this one goes on reading and writing: what a start
   * falls back to when this file is damaged. It holds every write that landed before the copy began and none after. It
   * has its name only once it is whole and checked: one cut short, or that failed, leaves nothing at `dest`.
   */
  async snapshotAside(dest: string) {
    const making = `${dest}.${randomUUID().slice(0, 8)}.unfinished`
    try {
      await promisify(execFile)(
        process.execPath,
        [fileURLToPath(new URL('./stateCopy.ts', import.meta.url)), this.file, making],
        { timeout: COPY_MS, killSignal: 'SIGKILL' },
      )
      renameSync(making, dest)
    } finally {
      for (const f of [making, `${making}-journal`]) rmSync(f, { force: true })
    }
  }
  close() {
    this.db.close()
  }
}
