import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { StateDb } from './db.ts'
import { MIGRATIONS, type Migration } from './migrations/index.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'rd-mig-'))
/** A database as the version before any step left it: the three tables, with rows in each. */
function v0(file: string) {
  const a = new StateDb(file, 20_000, { migrations: [] })
  a.write([
    { key: 'prs/o/r#1', value: '{"id":"o/r#1","title":"One"}' },
    { key: 'execs/ab12', value: '{"id":"ab12","state":"done"}' },
    { key: 'ticketRefs/A-1', value: '{"id":"A-1","title":"T"}' },
    { key: 'autoStart', value: 'false' },
  ])
  a.write([
    { key: 'prs/o/r#1', value: '{"id":"o/r#1","title":"One, again"}' },
    { key: 'autoStart', value: null },
  ])
  a.setKv('epoch', 'e-1')
  a.setKv('applied:win', '42')
  a.close()
}
/** Every table's rows (the tables as they were before a step), to compare a copy before and after. */
const TABLES = { entries: 'key', changes: 'seq', kv: 'k' }
function rows(file: string) {
  const d = new DatabaseSync(file, { readOnly: true })
  try {
    return Object.fromEntries(
      Object.entries(TABLES).map(([t, by]) => [
        t,
        d.prepare(`SELECT * FROM ${t} ${t === 'kv' ? "WHERE k <> 'schema'" : ''} ORDER BY ${by}`).all(),
      ]),
    )
  } finally {
    d.close()
  }
}
const tables = (file: string) => {
  const d = new DatabaseSync(file, { readOnly: true })
  try {
    return (
      d
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all() as { name: string }[]
    ).map((r) => r.name)
  } finally {
    d.close()
  }
}

test('the steps are numbered 1, 2, 3… with no gap, each named', () => {
  assert.deepEqual(
    MIGRATIONS.map((m) => m.n),
    MIGRATIONS.map((_, i) => i + 1),
  )
  for (const m of MIGRATIONS) assert.ok(m.name.length > 3)
})

test('a new database takes every step and says which it is at; opening it again takes none', () => {
  const file = join(dir(), 'state.db')
  let copies = 0
  const a = new StateDb(file, 20_000, {
    before: () => {
      copies++
    },
  })
  assert.equal(a.schema, MIGRATIONS.length)
  assert.equal(a.failed, undefined)
  assert.equal(copies, 0) // nothing in it yet: nothing to copy
  a.write([{ key: 'a', value: '1' }])
  a.close()
  const b = new StateDb(file, 20_000, {
    before: () => {
      copies++
    },
  })
  assert.equal(b.schema, MIGRATIONS.length)
  assert.equal(copies, 0)
  b.close()
})

test('each step, run on a copy of a database from before it: every row that was there is still there, unchanged', () => {
  const d = dir(),
    from = join(d, 'v0.db')
  v0(from)
  for (const m of MIGRATIONS) {
    // the database as the step before left it, and a copy of it that takes this step
    const before = join(d, `before-${m.n}.db`),
      after = join(d, `after-${m.n}.db`)
    copyFileSync(m.n === 1 ? from : join(d, `after-${m.n - 1}.db`), before)
    copyFileSync(before, after)
    const was = rows(before)
    const x = new StateDb(after, 20_000, { migrations: MIGRATIONS.filter((y) => y.n <= m.n) })
    assert.equal(x.failed, undefined, m.name)
    assert.equal(x.schema, m.n)
    x.close()
    const now = rows(after)
    for (const t of Object.keys(TABLES)) assert.equal(now[t].length, was[t].length, `${m.name}: ${t} has as many rows`)
    assert.deepEqual(now, was, `${m.name}: the rows are the same`)
    assert.ok(
      tables(before).every((t) => tables(after).includes(t)),
      `${m.name}: no table went`,
    )
  }
})

test('a copy is kept before the first step of a database with rows in it, once', () => {
  const file = join(dir(), 'state.db')
  v0(file)
  const seen: [number, number][] = []
  const steps: Migration[] = [
    { n: 1, name: 'a table', up: (d) => d.exec('CREATE TABLE one (x TEXT) STRICT') },
    { n: 2, name: 'another', up: (d) => d.exec('CREATE TABLE two (x TEXT) STRICT') },
  ]
  const a = new StateDb(file, 20_000, {
    migrations: steps,
    before: (db, from, to) => {
      seen.push([from, to])
      assert.equal(db.all().size, 3)
    },
  })
  assert.deepEqual(seen, [[0, 2]])
  assert.equal(a.schema, 2)
  a.close()
})

test('a step that fails leaves the database as it was, says so, and is tried again at the next opening', () => {
  const d = dir(),
    file = join(d, 'state.db'),
    copy = join(d, 'copy.db')
  v0(file)
  copyFileSync(file, copy)
  const was = rows(copy)
  const bad: Migration[] = [
    { n: 1, name: 'a table', up: (x) => x.exec('CREATE TABLE one (x TEXT) STRICT') },
    // changes rows and adds a table, then fails: none of it may stay
    {
      n: 2,
      name: 'one that breaks',
      up: (x) => {
        x.exec("CREATE TABLE two (x TEXT) STRICT; DELETE FROM entries; UPDATE kv SET v = 'gone' WHERE k = 'epoch'")
        throw new Error('the disk is full')
      },
    },
    { n: 3, name: 'never reached', up: (x) => x.exec('CREATE TABLE three (x TEXT) STRICT') },
  ]
  const said: string[] = [],
    error = console.error
  console.error = (m: string) => {
    said.push(m)
  }
  let a: StateDb
  try {
    a = new StateDb(file, 20_000, { migrations: bad })
  } finally {
    console.error = error
  }
  assert.equal(a.schema, 1) // the step before it stays taken
  assert.deepEqual(a.failed, { n: 2, name: 'one that breaks', error: 'the disk is full' })
  assert.match(said.join('\n'), /step 2 .*one that breaks.* failed and was undone: the disk is full/)
  // and it still works as a state
  a.write([{ key: 'b', value: '2' }])
  assert.equal(a.all().get('b'), '2')
  a.write([{ key: 'b', value: null }])
  a.close()
  assert.deepEqual(tables(file), ['changes', 'entries', 'kv', 'one'])
  const now = rows(file)
  assert.deepEqual(now.entries, was.entries)
  assert.deepEqual(now.kv, was.kv)
  // the next opening, with the step put right, takes it and the one after
  const good = [bad[0], { ...bad[1], up: (x: DatabaseSync) => x.exec('CREATE TABLE two (x TEXT) STRICT') }, bad[2]]
  const b = new StateDb(file, 20_000, { migrations: good })
  assert.equal(b.schema, 3)
  assert.equal(b.failed, undefined)
  b.close()
  assert.deepEqual(rows(file).entries, was.entries)
})

test("no copy, no step: when the copy can't be kept the database is left at the step it was", () => {
  const file = join(dir(), 'state.db')
  v0(file)
  const error = console.error
  console.error = () => {}
  let a: StateDb
  try {
    a = new StateDb(file, 20_000, {
      migrations: [{ n: 1, name: 'a table', up: (x) => x.exec('CREATE TABLE one (x TEXT) STRICT') }],
      before: () => {
        throw new Error('no room')
      },
    })
  } finally {
    console.error = error
  }
  assert.equal(a.schema, 0)
  assert.match(a.failed!.error, /no copy could be kept first \(no room\)/)
  assert.equal(a.all().size, 3)
  a.close()
  assert.deepEqual(tables(file), ['changes', 'entries', 'kv'])
})

test('the version before still opens a database that took every step (machines update at different times)', () => {
  const file = join(dir(), 'state.db')
  v0(file)
  new StateDb(file).close()
  const was = rows(file)
  // what the version before any step runs when it opens the file, and its writes
  const old = new DatabaseSync(file)
  old.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL, at TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, value TEXT, at TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;`)
  assert.equal((old.prepare('SELECT COUNT(*) AS n FROM entries').get() as { n: number }).n, was.entries.length)
  old.prepare('INSERT INTO entries (key, value, at) VALUES (?, ?, ?)').run('z', '1', 'now')
  old.close()
  // and this version opens it after that
  const b = new StateDb(file)
  assert.equal(b.all().get('z'), '1')
  assert.equal(b.schema, MIGRATIONS.length)
  b.close()
})

test('step 3 moves the wakes owed (entries outbox/*) into the jobs table, and keeps everything else', () => {
  const file = join(dir(), 'state.db')
  const a = new StateDb(file, 20_000, { migrations: MIGRATIONS.filter((m) => m.n < 3) })
  const o = { id: 'abc', key: 'exec:r1', text: 'CI is green', at: '2026-01-05T10:00:00.000Z' }
  a.write([
    { key: `outbox/${o.id}`, value: JSON.stringify(o) },
    { key: 'settings', value: '{}' },
  ])
  a.close()
  const b = new StateDb(file)
  assert.equal(b.failed, undefined)
  assert.deepEqual([...b.all().keys()], ['settings'])
  const rows = b.raw.prepare('SELECT kind, key, payload, state FROM jobs').all() as Record<string, string>[]
  assert.equal(rows.length, 1)
  assert.deepEqual(
    { ...rows[0], payload: JSON.parse(rows[0].payload) },
    { kind: 'wake', key: 'abc', payload: { key: 'exec:r1', text: o.text }, state: 'queued' },
  )
  b.close()
})
