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

export const MIGRATIONS: Migration[] = []
