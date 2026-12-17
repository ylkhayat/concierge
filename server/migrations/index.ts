// The database's shape, step by step. `kv.schema` holds the number of the last step a database has taken; opening it
// runs the ones after that, in order, each in a transaction of its own, after a copy of the database was kept
// (db.ts migrate, store.ts openDb). A step that fails is rolled back: the database stays as it was, the server says so
// and goes on without what the step would have added.
//
// The rules a step follows:
// - Three machines update a quarter of an hour apart and none goes back, and each has its own database file. So a step
//   only adds (a table, an index, a column with a default): the version before must still open the file and work.
// - It never deletes a row of what people made. Moving rows is a copy and a delete in the same transaction.
// - What followers read (`entries`, `changes`: replica.ts) keeps its shape. A step that would change it is designed
//   first, in dev/overhaul/storage.md.
// - A step that has shipped is never edited: the next change is the next number.
// - Each has a test in server/migrations.test.ts that runs it on a copy and compares the rows before and after.
import type { DatabaseSync } from 'node:sqlite'

export type Migration = { n: number; name: string; up: (db: DatabaseSync) => void }

export const MIGRATIONS: Migration[] = [
  {
    // What can be read or worked out again (db.ts cache*): beside the state, never in the change log, so never sent to
    // the other machines. expires: when a row stops counting, in milliseconds since 1970 (none: it stays)
    n: 1,
    name: 'a cache table for what can be read again',
    up: (db) =>
      db.exec(`CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, at TEXT NOT NULL, expires INTEGER) STRICT;
      CREATE INDEX cache_expires ON cache (expires) WHERE expires IS NOT NULL;`),
  },
  {
    // The event log (lifecycle.ts), one row per state change of a run, from every machine's events file: the files are
    // still written and still what travels between machines; this is where they are read from. body: the event as its
    // line has it. A line is one row however often it is read (the UNIQUE), so reading a file again adds nothing.
    n: 2,
    name: 'an events table, by what it is about and when',
    up: (db) =>
      db.exec(`CREATE TABLE events (
        id INTEGER PRIMARY KEY, at TEXT NOT NULL, entity TEXT NOT NULL, ent TEXT NOT NULL, run TEXT NOT NULL,
        to_state TEXT NOT NULL, cause TEXT NOT NULL, machine TEXT NOT NULL, body TEXT NOT NULL,
        UNIQUE (at, entity, ent, run, to_state, cause, machine)) STRICT;
      CREATE INDEX events_entity ON events (entity, ent, at);
      CREATE INDEX events_at ON events (at);`),
  },
  {
    // Work that must survive a restart and must not be done twice (jobs.ts): the wakes owed to agents (they were the
    // entries `outbox/<id>`, moved here in this transaction) and the lease each live run holds. Beside the entries and
    // not in the change log: followers get its rows in the replica answer (replica.ts), so an older machine never sees them.
    n: 3,
    name: 'a jobs table, for work that must survive a restart',
    up: (db) => {
      db.exec(`CREATE TABLE jobs (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL,
        run_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL,
        backoff_ms INTEGER NOT NULL, owner TEXT, lease_until INTEGER, error TEXT,
        created INTEGER NOT NULL, updated INTEGER NOT NULL, expires INTEGER) STRICT;
      CREATE UNIQUE INDEX jobs_active_key ON jobs (kind, key) WHERE state IN ('queued', 'running');
      CREATE INDEX jobs_ready ON jobs (state, run_at);
      CREATE INDEX jobs_updated ON jobs (updated);`)
      const ins = db.prepare(
        `INSERT OR IGNORE INTO jobs (id, kind, key, payload, state, run_at, max_attempts, backoff_ms, created, updated, expires)
         VALUES (?, 'wake', ?, ?, 'queued', ?, 100000, 60000, ?, ?, ?)`,
      )
      for (const r of db.prepare("SELECT key, value FROM entries WHERE key LIKE 'outbox/%'").all() as {
        key: string
        value: string
      }[]) {
        try {
          const o = JSON.parse(r.value) as { id: string; key: string; text: string; at: string }
          const t = Date.parse(o.at) || Date.now()
          ins.run(`wake-${o.id}`, o.id, JSON.stringify({ key: o.key, text: o.text }), t, t, t, t + 86_400_000)
        } catch {
          /* an entry that can't be read was owed to nobody */
        }
      }
      db.exec("DELETE FROM entries WHERE key LIKE 'outbox/%'")
    },
  },
  {
    // The conductors (conductor.ts): a goal and its plan as data, run by the server. Beside the entries, like jobs: the
    // follower gets its rows in the replica answer, by `updated` (replica.ts), so an older machine never sees them.
    n: 4,
    name: 'a conductors table, for plans the server runs',
    up: (db) =>
      db.exec(`CREATE TABLE conductors (
        id TEXT PRIMARY KEY, goal TEXT NOT NULL, targets TEXT NOT NULL, status TEXT NOT NULL, plan TEXT NOT NULL,
        budget_usd REAL NOT NULL, spent_usd REAL NOT NULL DEFAULT 0, max_runs INTEGER NOT NULL, runs TEXT NOT NULL,
        note TEXT, stopped TEXT, owner_machine TEXT, level TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL) STRICT;
      CREATE INDEX conductors_updated ON conductors (updated);`),
  },
]
