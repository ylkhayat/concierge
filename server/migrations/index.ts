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
]
