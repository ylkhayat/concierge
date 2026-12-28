import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-save-'))
const { db, failedSaves, save, saveFirst, saveNow, state, touch } = await import('./store.ts')
const pr = (id: string, title: string) => ({ id, title, closed: false }) as never
const onDisk = (key: string) => {
  const j = db.all().get(key)
  return j === undefined ? undefined : JSON.parse(j)
}

test("a save that names its entries writes those and reads no others; one that doesn't writes whatever changed", async () => {
  state.prs['a/b#1'] = pr('a/b#1', 'one')
  state.prs['a/b#2'] = pr('a/b#2', 'two')
  save()
  await wait(1300) // the first save after a start reads everything
  assert.equal(onDisk('prs/a/b#1').title, 'one')
  assert.equal(onDisk('prs/a/b#2').title, 'two')
  const head = db.head()

  state.prs['a/b#1'].title = 'one, renamed'
  state.prs['a/b#2'].title = 'two, renamed, and not named'
  save('prs/a/b#1')
  await wait(1300)
  assert.equal(onDisk('prs/a/b#1').title, 'one, renamed')
  assert.equal(onDisk('prs/a/b#2').title, 'two') // not read: its writer didn't name it
  assert.equal(db.head(), head + 1) // one change in the log, for the followers

  save() // a save that doesn't say: every entry that may still change
  await wait(1300)
  assert.equal(onDisk('prs/a/b#2').title, 'two, renamed, and not named')

  // touch alone marks it; the next save of any kind writes it, and a deleted one goes
  state.prs['a/b#1'].title = 'touched'
  touch('prs/a/b#1')
  delete state.prs['a/b#2']
  save('prs/a/b#2')
  await wait(1300)
  assert.equal(onDisk('prs/a/b#1').title, 'touched')
  assert.equal(onDisk('prs/a/b#2'), undefined)
})

test('the save before a stop writes everything at once, named or not', () => {
  state.prs['a/b#3'] = pr('a/b#3', 'three')
  state.settings.maxJobs = 7
  saveNow()
  assert.equal(onDisk('prs/a/b#3').title, 'three')
  assert.equal(onDisk('settings/maxJobs'), 7)
})

/** The database refuses its next write of this kind (or `times` of them), as on a full disk; returns what puts it back as it was. */
function refuse(what: 'write' | 'cacheWrite', times = 1) {
  const real = db[what] as (...a: unknown[]) => void
  db[what] = function (this: typeof db, ...a: unknown[]) {
    if (times-- <= 0) return real.apply(this, a)
    throw new Error('database or disk is full')
  } as never
  return () => {
    db[what] = real as never
  }
}

test('a save whose write failed is tried again by itself: what it held is written, though nobody saves again', async () => {
  const error = console.error,
    said: string[] = []
  console.error = (...a: unknown[]) => {
    said.push(a.join(' '))
  }
  const restore = refuse('write')
  try {
    state.prs['a/b#4'] = pr('a/b#4', 'four')
    save('prs/a/b#4')
    await wait(1300)
    assert.equal(onDisk('prs/a/b#4'), undefined)
    assert.match(said.join('\n'), /save state: database or disk is full/)
    await wait(1300)
    assert.equal(onDisk('prs/a/b#4')?.title, 'four')
  } finally {
    restore()
    console.error = error
  }
})

test('the save before a stop writes what an earlier one could not', () => {
  const restore = refuse('write')
  try {
    state.prs['a/b#5'] = pr('a/b#5', 'five')
    assert.throws(() => saveNow(), /database or disk is full/)
    assert.equal(onDisk('prs/a/b#5'), undefined)
    saveNow()
    assert.equal(onDisk('prs/a/b#5')?.title, 'five')
  } finally {
    restore()
  }
})

test('a save of which only a part landed: that part is not written twice, and the rest goes out with the next', () => {
  const restore = refuse('cacheWrite')
  try {
    state.prs['a/b#6'] = pr('a/b#6', 'six')
    state.ticketRefs = { 'A-9': { id: 'A-9', title: 'off the list' } as never }
    const head = db.head()
    assert.throws(() => saveNow(), /database or disk is full/)
    assert.equal(onDisk('prs/a/b#6')?.title, 'six') // the entries landed
    assert.equal(db.head(), head + 1)
    assert.ok(!db.cacheAll().has('ticketRefs/A-9')) // what goes to the cache did not
    saveNow()
    assert.ok(db.cacheAll().has('ticketRefs/A-9'))
    assert.equal(db.head(), head + 1)
  } finally {
    restore()
  }
})

test('saves that keep failing are an alert, resolved by the first one that gets through', async () => {
  const { alerts, storageAlert } = await import('./alerts.ts')
  const room = 200 * 1024 ** 3,
    said = () =>
      alerts()
        .find((x) => x.key === 'system:storage')
        ?.updates.at(-1)
  const restore = refuse('write', 3)
  try {
    state.prs['a/b#7'] = pr('a/b#7', 'seven')
    assert.throws(() => saveNow())
    assert.throws(() => saveNow())
    storageAlert(room)
    assert.equal(said(), undefined) // twice may be a moment's trouble
    assert.throws(() => saveNow())
    assert.equal(failedSaves()?.n, 3)
    storageAlert(room)
    assert.equal(said()?.tone, 'warn')
    assert.match(said()!.text, /^The state is not being saved \(database or disk is full\)/)
    saveNow()
    assert.equal(failedSaves(), undefined)
    assert.equal(onDisk('prs/a/b#7')?.title, 'seven')
    storageAlert(room)
    assert.equal(said()?.tone, 'ok')
  } finally {
    restore()
  }
})

test('an entry written at once is written once: the save that follows does not write it again', () => {
  saveNow() // (whatever the tests before left unwritten)
  state.prs['a/b#9'] = pr('a/b#9', 'nine')
  const head = db.head()
  assert.equal(saveFirst('prs/a/b#9'), true)
  assert.equal(onDisk('prs/a/b#9').title, 'nine')
  assert.equal(db.head(), head + 1)
  saveNow()
  assert.equal(db.head(), head + 1) // nothing changed since, so no second change in the log
})

test('an entry written at once is on the disk itself when it is said to be kept, not in what a power cut takes', () => {
  // what SQLite was told to wait for at each commit, and whether the entry was written by then
  const commits: [unknown, unknown, boolean][] = [],
    setKv = db.setKv.bind(db)
  const pragma = (name: string) => Object.values(db.raw.prepare(`PRAGMA ${name}`).get() ?? {})[0]
  db.setKv = (k, v) => {
    commits.push([pragma('synchronous'), pragma('fullfsync'), !!onDisk('prs/a/b#10')])
    setKv(k, v)
  }
  const last = () => commits.at(-1)
  try {
    state.prs['a/b#10'] = pr('a/b#10', 'ten')
    assert.equal(saveFirst('prs/a/b#10'), true)
    assert.deepEqual(last(), [2, 1, true])
    assert.deepEqual([pragma('synchronous'), pragma('fullfsync')], [1, 0]) // (every other save waits for nothing)
    // written a moment before by a save that didn't wait: it does now
    commits.length = 0
    assert.equal(saveFirst('prs/a/b#10'), true)
    assert.deepEqual(last(), [2, 1, true])
    // one that can't be: not kept, and what waited for it is not let go
    db.setKv = () => {
      throw new Error('disk I/O error')
    }
    assert.throws(() => saveFirst('prs/a/b#10'), /disk I/)
    assert.equal(pragma('synchronous'), 1)
  } finally {
    db.setKv = setKv
  }
})
