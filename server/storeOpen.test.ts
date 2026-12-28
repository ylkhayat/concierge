// How a start opens the state file (store.ts openDb), each start in a process of its own with its own state folder:
// a file another process holds, or that can't be opened for any reason that is not damage, is never set aside for a
// copy; a file SQLite finds damaged is, as before; and no start goes on with an empty state over a file that is there.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { StateDb } from './db.ts'

const STORE = new URL('./store.ts', import.meta.url).href
const title = (t: string) => JSON.stringify({ id: 'o/r#1', title: t, closed: false })
/** A state folder: a state file whose PR says "today", and (unless `copy` is false) the copy made before, which says "yesterday". */
function folder(copy = true) {
  const home = mkdtempSync(join(tmpdir(), 'rd-open-')),
    dir = join(home, 'concierge'),
    file = join(dir, 'state.db')
  mkdirSync(join(dir, 'snapshots'), { recursive: true })
  const db = new StateDb(file)
  db.write([
    { key: 'prs/o/r#1', value: title('yesterday') },
    // enough entries that the file has pages to damage
    ...Array.from({ length: 300 }, (_, i) => ({ key: `judged/c${i}`, value: JSON.stringify('x'.repeat(500)) })),
  ])
  if (copy) db.snapshot(join(dir, 'snapshots', 'state.db.2026-01-01.db'))
  db.write([{ key: 'prs/o/r#1', value: title('today') }])
  db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  db.close()
  return { home, dir, file }
}
const asides = (dir: string) => readdirSync(dir).filter((f) => f.includes('.unreadable-'))
const titleIn = (file: string) => {
  const db = new StateDb(file)
  try {
    return JSON.parse(db.all().get('prs/o/r#1')!).title as string
  } finally {
    db.close()
  }
}
/** Pages in the middle of the file overwritten: what a disk fault leaves. */
function damagePages(file: string) {
  const fd = openSync(file, 'r+')
  writeSync(fd, Buffer.alloc(4096 * 6, 0xff), 0, 4096 * 6, 4096 * 2)
  closeSync(fd)
}

// no process started here outlives the tests, whatever fails
const children = new Set<ChildProcess>()
after(() => {
  for (const p of children) p.kill('SIGKILL')
})
const child = (code: string, args: string[], o: Parameters<typeof spawn>[2]) => {
  const p = spawn(process.execPath, ['--input-type=module', '-e', code, ...args], o)
  children.add(p)
  p.on('close', () => children.delete(p))
  return p
}
type Start = { code: number | null; prs?: Record<string, { title: string }>; held?: boolean; err: string }
/**
 * The store loaded in a process of its own, as a start of the server loads it: how it ended, the PRs it then held (the
 * one line of JSON it prints, among whatever the store logs), and its error output. `said`: called with that output as it grows.
 */
function start(home: string, env: Record<string, string> = {}, said: (err: string) => void = () => {}) {
  const p = child(
    `const { state, heldOnCopy } = await import(${JSON.stringify(STORE)})
     process.stdout.write('\\n' + JSON.stringify({ prs: state.prs, held: heldOnCopy() }) + '\\n', () => process.exit(0))`,
    [],
    {
      env: { PATH: process.env.PATH, HOME: home, XDG_STATE_HOME: home, XDG_CONFIG_HOME: join(home, 'config'), ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let out = '',
    err = ''
  p.stdout!.on('data', (d) => (out += d))
  p.stderr!.on('data', (d) => said((err += d)))
  return new Promise<Start>((done) =>
    p.on('close', (code) => {
      const line = out.split('\n').find((l) => l.startsWith('{"prs":'))
      done({ code, ...(line && JSON.parse(line)), err })
    }),
  )
}
/** Another process that holds the state file's write lock until `release` is called. */
function hold(file: string) {
  const p = child(
    `import { DatabaseSync } from 'node:sqlite'
     const d = new DatabaseSync(process.argv[1])
     d.exec('BEGIN IMMEDIATE')
     process.stdout.write('held\\n')
     process.stdin.on('end', () => (d.exec('COMMIT'), d.close())).resume()`,
    [file],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  return new Promise<{ release: () => void }>((done) =>
    p.stdout!.once('data', () => done({ release: () => p.stdin!.end() })),
  )
}

test(
  'a state file another process holds is waited for and opened as it is; with no time left the start stops, the file untouched',
  { timeout: 60_000 },
  async () => {
    const f = folder()
    const holder = await hold(f.file)
    // two starts while it is held: one with no time to wait, one with the usual time
    const stops = start(f.home, { CONCIERGE_OPEN_WAIT_MS: '1' })
    let waiting = () => {}
    const triedOnce = new Promise<void>((ok) => (waiting = ok))
    const waits = start(f.home, {}, (err) => err.includes("can't be opened yet") && waiting())
    const stopped = await stops
    assert.notEqual(stopped.code, 0, 'a start that could not open the state went on')
    assert.equal(stopped.prs, undefined)
    assert.ok(stopped.err.includes(f.file), stopped.err)
    assert.match(stopped.err, /database is locked/)
    assert.deepEqual(asides(f.dir), [])
    // the other is still trying: the holder lets go, and it starts with the state as it was
    await Promise.race([triedOnce, waits])
    holder.release()
    const started = await waits
    assert.equal(started.code, 0, started.err)
    assert.equal(started.prs?.['o/r#1']?.title, 'today')
    assert.deepEqual(asides(f.dir), [])
    assert.equal(titleIn(f.file), 'today')
  },
)

test(
  'a state file SQLite finds damaged, or that is no database, is set aside and the newest sound copy takes its place',
  { timeout: 60_000 },
  async () => {
    const pages = folder(),
      cut = folder()
    damagePages(pages.file)
    writeFileSync(cut.file, 'not a database: '.repeat(64))
    for (const f of [pages, cut]) {
      const r = await start(f.home)
      assert.equal(r.code, 0, r.err)
      assert.equal(r.prs?.['o/r#1']?.title, 'yesterday')
      assert.equal(asides(f.dir).filter((x) => /^state\.db\.unreadable-\d+$/.test(x)).length, 1)
      assert.match(r.err, /set aside/)
      assert.equal(r.held, false) // one machine: nobody has a newer state to wait for
      assert.equal(titleIn(f.file), 'yesterday')
    }
  },
)

test(
  'a damaged state file with no copy to start from stops the start: the file stays where it is, never an empty state in its place',
  { timeout: 60_000 },
  async () => {
    const f = folder(false)
    damagePages(f.file)
    const before = readFileSync(f.file)
    const r = await start(f.home)
    assert.notEqual(r.code, 0, 'it started with an empty state')
    assert.equal(r.prs, undefined)
    assert.ok(r.err.includes(f.file), r.err)
    assert.match(r.err, /no copy/)
    assert.deepEqual(asides(f.dir), [])
    assert.ok(readFileSync(f.file).equals(before))
    // and the next start (a container that restarts by itself) finds the same, not an empty folder to begin in
    assert.notEqual((await start(f.home)).code, 0)
  },
)
