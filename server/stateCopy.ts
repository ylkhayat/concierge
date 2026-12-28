// The daily copy of the state, made by a process of its own (db.ts snapshotAside starts it): node stateCopy.ts <state> <copy>.
// A process and not a worker thread: SQLite's copy can't be interrupted, and a stopping server would wait for the thread.
// It only reads the state, and a copy SQLite finds anything wrong with is a failure, not a copy.
import { DatabaseSync } from 'node:sqlite'
import { copyWithoutLog } from './db.ts'

const [from, dest] = process.argv.slice(2)
const state = new DatabaseSync(from, { readOnly: true })
state.exec('PRAGMA busy_timeout = 5000')
copyWithoutLog(state, dest)
state.close()

const copy = new DatabaseSync(dest, { readOnly: true })
const wrong = (copy.prepare('PRAGMA integrity_check(3)').all() as { integrity_check: string }[])
  .map((r) => r.integrity_check)
  .filter((x) => x !== 'ok')
copy.close()
if (wrong.length) throw new Error(`the copy is damaged: ${wrong.join('; ')}`)
