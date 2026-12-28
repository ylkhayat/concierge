import assert from 'node:assert/strict'
import { closeSync, mkdtempSync, openSync, readdirSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import { damaged, Incoming, StateDb } from './db.ts'

const fresh = () => new StateDb(join(mkdtempSync(join(tmpdir(), 'rd-db-')), 'state.db'))

test('entries are written, deleted and logged; a follower takes what changed since its last change', () => {
  const a = fresh(),
    b = fresh()
  assert.ok(a.empty)
  a.write([
    { key: 'prs/x#1', value: '{"n":1}' },
    { key: 'execAuto', value: 'false' },
  ])
  a.write([{ key: 'prs/x#1', value: '{"n":2}' }])
  a.write([{ key: 'execAuto', value: null }])
  assert.deepEqual([...a.all()], [['prs/x#1', '{"n":2}']])
  assert.equal(a.head(), 4)
  // b follows a from 2: the last two changes
  const got = a.since(2)
  assert.deepEqual(
    got.map((c) => [c.seq, c.key, c.value]),
    [
      [3, 'prs/x#1', '{"n":2}'],
      [4, 'execAuto', null],
    ],
  )
  b.write([{ key: 'execAuto', value: 'false' }])
  b.write(got.map(({ key, value }) => ({ key, value })))
  assert.deepEqual([...b.all()], [['prs/x#1', '{"n":2}']])
})

test('replace makes the entries exactly those given, and logs only the difference', () => {
  const a = fresh()
  a.write([
    { key: 'a', value: '1' },
    { key: 'b', value: '2' },
  ])
  const before = a.head()
  const changed = a.replace(
    new Map([
      ['a', '1'],
      ['c', '3'],
    ]),
  )
  assert.deepEqual(changed, [
    { key: 'c', value: '3' },
    { key: 'b', value: null },
  ])
  assert.deepEqual([...a.all()].sort(), [
    ['a', '1'],
    ['c', '3'],
  ])
  assert.equal(a.head(), before + 2)
  a.setKv('applied:win', '42')
  assert.equal(a.getKv('applied:win'), '42')
})

test('the change log keeps the last changes only, cut when the database is opened and as it is written', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'rd-db-')), 'state.db')
  const a = new StateDb(file, 5)
  for (let i = 1; i <= 12; i++) a.write([{ key: 'k', value: String(i) }])
  assert.equal(a.oldest(), 1) // not on every write
  a.trim()
  assert.equal(a.oldest(), 8)
  assert.equal(a.head(), 12)
  for (let i = 13; i <= 20; i++) a.write([{ key: 'k', value: String(i) }])
  a.close()
  // opened again (a restart): cut to what is kept, and the numbering goes on from where it was
  const b = new StateDb(file, 5)
  assert.equal(b.oldest(), 16)
  assert.equal(b.head(), 20)
  b.write([{ key: 'k', value: '21' }])
  assert.equal(b.head(), 21)
  assert.deepEqual([...b.all()], [['k', '21']])
})

test('a snapshot is the entries in a file of its own, opened like any state', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-db-')),
    a = new StateDb(join(dir, 'state.db'))
  a.write([
    { key: 'prs/x#1', value: '{"n":1}' },
    { key: 'settings/maxJobs', value: '2' },
  ])
  a.write([{ key: 'prs/x#1', value: '{"n":2}' }])
  a.snapshot(join(dir, 'snap.db'))
  a.write([{ key: 'prs/x#1', value: '{"n":3}' }]) // after it: not in the copy
  const b = new StateDb(join(dir, 'snap.db'))
  assert.deepEqual([...b.all()].sort(), [
    ['prs/x#1', '{"n":2}'],
    ['settings/maxJobs', '2'],
  ])
  assert.equal(b.since(0).length, 0)
})

test('a copy made beside the server, while it writes: one moment of the state, whole, and no write waited for it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-db-')),
    a = new StateDb(join(dir, 'state.db')),
    snap = join(dir, 'snap.db')
  // every write sets all of these to its number, in one transaction: a copy with two numbers in it is of two moments
  const keys = Array.from({ length: 100 }, (_, i) => `prs/x#${i}`)
  const writeAll = (n: number) => a.write(keys.map((key) => ({ key, value: `{"n":${n},"pad":"${'x'.repeat(500)}"}` })))
  a.write(Array.from({ length: 1000 }, (_, i) => ({ key: `fixes/${i}`, value: JSON.stringify('y'.repeat(10_000)) })))
  a.cacheWrite([{ key: 'ticketRefs/A-1', value: '{}' }])
  let n = 1
  writeAll(n)
  let going = true
  const copying = a.snapshotAside(snap).finally(() => (going = false))
  while (going) {
    if (n < 2000) writeAll(++n)
    await turn()
  }
  await copying
  assert.ok(n > 10, `only ${n} writes landed while it was made`)
  const b = new StateDb(snap)
  assert.deepEqual(b.check(), [])
  const all = b.all(),
    seen = new Set(keys.map((k) => JSON.parse(all.get(k)!).n as number))
  assert.equal(seen.size, 1, `the copy holds writes ${[...seen].join(', ')} at once`)
  assert.ok([...seen][0] >= 1 && [...seen][0] <= n)
  assert.equal(all.size, 1100)
  assert.equal(b.cacheGet('ticketRefs/A-1'), '{}')
  assert.equal(b.schema, a.schema)
  assert.equal(b.since(0).length, 0)
  b.close()
  // the state itself has every write, and is sound
  assert.equal(JSON.parse(a.all().get(keys[0])!).n, n)
  assert.deepEqual(a.check(), [])
  assert.deepEqual(
    readdirSync(dir).filter((f) => f.startsWith('snap')),
    ['snap.db'],
  )
})

test('a copy that fails leaves nothing that looks like one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-db-')),
    file = join(dir, 'state.db'),
    a = new StateDb(file)
  a.write(Array.from({ length: 300 }, (_, i) => ({ key: `k${i}`, value: JSON.stringify('x'.repeat(500)) })))
  a.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const fd = openSync(file, 'r+')
  writeSync(fd, Buffer.alloc(4096 * 6, 0xff), 0, 4096 * 6, 4096 * 2) // pages in the middle, as a disk fault leaves them
  closeSync(fd)
  await assert.rejects(a.snapshotAside(join(dir, 'snap.db')), /malformed|damaged/)
  assert.deepEqual(
    readdirSync(dir).filter((f) => f.startsWith('snap')),
    [],
  )
})

test('the cache: values with an expiry each, beside the entries and never in the change log', () => {
  const a = fresh(),
    t = Date.parse('2026-06-01T00:00:00Z')
  a.write([{ key: 'prs/x#1', value: '{"n":1}' }])
  const head = a.head()
  a.cacheWrite(
    [
      { key: 'ticketRefs/A-1', value: '{"id":"A-1"}' },
      { key: 'ticketRefs/A-2', value: '{"id":"A-2"}' },
      { key: 'me', value: '{"login":"x"}' },
    ],
    (k) => (k.startsWith('ticketRefs/') ? 1000 : undefined),
    t,
  )
  assert.equal(a.head(), head) // nothing for a follower
  assert.deepEqual([...a.all().keys()], ['prs/x#1'])
  assert.deepEqual([...a.cacheAll(t + 500).keys()].sort(), ['me', 'ticketRefs/A-1', 'ticketRefs/A-2'])
  assert.equal(a.cacheGet('ticketRefs/A-1', t + 500), '{"id":"A-1"}')
  // written again: its time starts over; dropped: gone
  a.cacheWrite(
    [
      { key: 'ticketRefs/A-2', value: '{"id":"A-2","v":2}' },
      { key: 'me', value: null },
    ],
    () => 1000,
    t + 900,
  )
  assert.equal(a.cacheGet('ticketRefs/A-1', t + 1500), undefined) // lapsed: not read, though still in the file
  assert.equal(a.cacheGet('ticketRefs/A-2', t + 1500), '{"id":"A-2","v":2}')
  assert.deepEqual([...a.cacheAll(t + 1500).keys()], ['ticketRefs/A-2'])
  assert.equal(a.cachePurge(t + 1500), 1)
  assert.equal(a.cachePurge(t + 1500), 0)
  assert.equal(a.head(), head)
})

test('entries of a kind move to the cache whole: each copied, taken out and logged as gone; an old follower following this machine just drops them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-db-')),
    rows = [
      { key: 'prs/x#1', value: '{"n":1}' },
      { key: 'ticketRefs/A-1', value: '{"id":"A-1"}' },
      { key: 'ticketRefs/A-2', value: '{"id":"A-2"}' },
      { key: 'ticketRefsOther/x', value: '1' },
      { key: 'ticketRefs0', value: '2' },
      { key: 'me', value: '{"login":"x"}' },
    ]
  // the holder, on this version, with what the version before left in its entries; its follower still on that version
  const holder = new StateDb(join(dir, 'holder.db')),
    follower = new StateDb(join(dir, 'follower.db'), 20_000, { migrations: [] })
  holder.write(rows)
  follower.write(rows)
  const at = holder.head()
  let told = 0
  assert.equal(
    holder.moveToCache(
      ['ticketRefs', 'me'],
      () => 5000,
      (n) => {
        told = n
      },
    ),
    3,
  )
  assert.equal(told, 3)
  assert.deepEqual([...holder.all().keys()].sort(), ['prs/x#1', 'ticketRefs0', 'ticketRefsOther/x']) // only that kind: not one whose name starts the same
  assert.deepEqual([...holder.cacheAll()].sort(), [
    ['me', '{"login":"x"}'],
    ['ticketRefs/A-1', '{"id":"A-1"}'],
    ['ticketRefs/A-2', '{"id":"A-2"}'],
  ])
  assert.equal(holder.moveToCache(['ticketRefs', 'me']), 0) // nothing left to move
  // the old follower takes the holder's changes as it always did: its copies of them go, the rest is as the holder's
  const got = holder.since(at)
  assert.deepEqual(got.map((c) => [c.key, c.value]).sort(), [
    ['me', null],
    ['ticketRefs/A-1', null],
    ['ticketRefs/A-2', null],
  ])
  follower.write(got.map(({ key, value }) => ({ key, value })))
  assert.deepEqual([...follower.all()].sort(), [...holder.all()].sort())
  // and one too far behind takes every entry: the same
  const far = new StateDb(join(dir, 'far.db'), 20_000, { migrations: [] })
  far.write(rows)
  far.replace(holder.all())
  assert.deepEqual([...far.all()].sort(), [...holder.all()].sort())
})

test('a moved entry never replaces a newer value the cache already has', () => {
  const a = fresh()
  a.write([{ key: 'ticketRefs/A-1', value: '"old"' }], '2026-01-01T00:00:00.000Z')
  a.cacheWrite([{ key: 'ticketRefs/A-1', value: '"newer"' }], undefined, Date.parse('2026-02-01T00:00:00.000Z'))
  assert.equal(a.moveToCache(['ticketRefs']), 1)
  assert.equal(a.cacheGet('ticketRefs/A-1'), '"newer"')
  assert.ok(a.empty)
})

test('without the cache table (its step failed) nothing is cached and nothing moves', () => {
  const a = new StateDb(join(mkdtempSync(join(tmpdir(), 'rd-db-')), 'state.db'), 20_000, { migrations: [] })
  a.write([{ key: 'ticketRefs/A-1', value: '1' }])
  assert.equal(a.cacheReady, false)
  a.cacheWrite([{ key: 'x', value: '1' }])
  assert.equal(a.cacheGet('x'), undefined)
  assert.equal(a.cacheAll().size, 0)
  assert.equal(a.cachePurge(), 0)
  assert.equal(a.moveToCache(['ticketRefs']), 0)
  assert.deepEqual([...a.all().keys()], ['ticketRefs/A-1'])
})

test('damaged: only what SQLite itself says about the file; a file it cannot open, or one another process holds, is not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-db-'))
  // no database at all
  writeFileSync(join(dir, 'text.db'), 'not a database: '.repeat(64))
  assert.throws(
    () => new StateDb(join(dir, 'text.db'), 20_000, { check: true }),
    (e) => damaged(e),
  )
  // pages of one overwritten: the check at opening finds it
  const file = join(dir, 'state.db'),
    a = new StateDb(file)
  a.write(Array.from({ length: 300 }, (_, i) => ({ key: `k${i}`, value: JSON.stringify('x'.repeat(500)) })))
  a.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  a.close()
  const fd = openSync(file, 'r+')
  writeSync(fd, Buffer.alloc(4096 * 6, 0xff), 0, 4096 * 6, 4096 * 2)
  closeSync(fd)
  assert.throws(
    () => new StateDb(file, 20_000, { check: true }),
    (e: Error) => damaged(e) && /it is damaged/.test(e.message),
  )
  // a folder that isn't there: the file can't be opened, which says nothing about what it holds
  assert.throws(
    () => new StateDb(join(dir, 'none', 'state.db')),
    (e) => !damaged(e),
  )
  assert.ok(damaged({ errcode: 11 | (3 << 8) })) // a kind of damage (an index) is damage
  assert.ok(!damaged({ errcode: 5 })) // another process holds it
  assert.ok(!damaged({ errcode: 13 })) // the disk is full
  assert.ok(!damaged(new Error('database is locked')))
})

test('the check lists what SQLite finds wrong with the file; a check that could not be made is an error, never a finding', () => {
  const a = fresh()
  assert.deepEqual(a.check(), [])
  a.close()
  assert.throws(
    () => a.check(),
    (e) => !damaged(e),
  )
})

test('the digest is the same for the same entries, however they came to be, and another one for any other entry', () => {
  const a = fresh(),
    b = fresh()
  const empty = a.digest()
  a.write([
    { key: 'prs/x#1', value: '{"n":1}' },
    { key: 'prs/x#2', value: '{"n":2}' },
  ])
  b.write([{ key: 'prs/x#2', value: '{"n":2}' }]) // asked only after its first write: read from the table
  b.write([{ key: 'prs/x#1', value: '{"n":0}' }])
  assert.notEqual(a.digest(), b.digest())
  b.write([{ key: 'prs/x#1', value: '{"n":1}' }]) // kept up with each write from here
  assert.equal(a.digest(), b.digest())
  b.write([{ key: 'prs/x#3', value: '{"n":1}' }])
  assert.notEqual(a.digest(), b.digest())
  b.replace(a.all())
  assert.equal(a.digest(), b.digest())
  a.write([
    { key: 'prs/x#1', value: null },
    { key: 'prs/x#2', value: null },
  ])
  assert.equal(a.digest(), empty)
  // a value under another key is another state
  a.write([{ key: 'k', value: '1' }])
  b.replace(new Map([['k1', '']]))
  assert.notEqual(a.digest(), b.digest())
})

test("another machine's whole state, page by page: nothing changes here until it is all in, and what changed here meanwhile is compared again", () => {
  const theirs = new StateDb(':memory:'),
    ours = new StateDb(':memory:')
  const big = 'x'.repeat(900_000)
  theirs.write([
    { key: 'a', value: '1' },
    { key: 'b', value: big },
    { key: 'c', value: big },
    { key: 'd', value: big },
    { key: 'e', value: '5' },
  ])
  ours.write([
    { key: 'a', value: '1' },
    { key: 'b', value: 'old' },
    { key: 'gone', value: '1' },
  ])
  const was = ours.all(),
    incoming = new Incoming(ours)
  let after = '',
    pages = 0
  for (let part; (part = theirs.page(after)).length; after = part.at(-1)![0], pages++) incoming.add(part)
  assert.equal(pages, 2) // a page ends once it holds two million characters
  assert.deepEqual(ours.all(), was)
  ours.write([
    { key: 'a', value: '2' }, // it was the same as theirs when its page came
    { key: 'new', value: '1' },
  ])
  const changes = incoming.changes()
  assert.deepEqual(changes.map((c) => c.key).sort(), ['a', 'b', 'c', 'd', 'e', 'gone', 'new'])
  ours.write(changes)
  assert.deepEqual(ours.all(), theirs.all())
  assert.deepEqual(incoming.changes(), [])
  // the pages are of different moments: what changed there since the first of them evens them out
  theirs.write([
    { key: 'a', value: null },
    { key: 'e', value: '6' },
    { key: 'z', value: '1' },
  ])
  incoming.log(theirs.since(5))
  ours.write(incoming.changes())
  assert.deepEqual(ours.all(), theirs.all())
  // what may come ahead is written with its page, where it is new here; the rest of the page still waits
  const early = new Incoming(ours, 'texts')
  ours.write([{ key: 'texts/1', value: 'mine' }])
  early.add([
    ['f', '1'],
    ['texts/1', 'theirs'],
    ['texts/2', 'new'],
  ])
  assert.deepEqual([ours.get('f'), ours.get('texts/1'), ours.get('texts/2')], [undefined, 'mine', 'new'])
  // the change log is read in pages too, one change at least
  assert.deepEqual(
    theirs.since(0).map((c) => c.key),
    ['a', 'b', 'c', 'd'],
  )
  assert.deepEqual(
    theirs.since(4).map((c) => c.key),
    ['e', 'a', 'e', 'z'],
  )
})

test('a change in one value: the same for as long as it is kept, another for any other change of its number', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'rd-db-')), 'state.db'),
    d = new StateDb(file)
  d.write([{ key: 'a', value: '1' }], '2026-01-01T00:00:00.000Z')
  // (what it is made of is compared between machines of different versions: this value never changes)
  assert.equal(d.markOf(1), 'eeb976c2d9acea5cd27cb34ae122c9fa')
  assert.equal(d.markOf(2), undefined)
  d.write([{ key: 'a', value: null }])
  assert.ok(d.markOf(2))
  d.close()
  const again = new StateDb(file)
  assert.equal(again.markOf(1), 'eeb976c2d9acea5cd27cb34ae122c9fa')
  again.close()
  // the same entry set to the same, later: what a machine that lost its last change writes in its place
  const other = fresh()
  other.write([{ key: 'a', value: '1' }], '2026-01-01T00:00:00.001Z')
  assert.notEqual(other.markOf(1), 'eeb976c2d9acea5cd27cb34ae122c9fa')
  other.close()
})

test('the last change that was own work is known, whatever came from another machine since', () => {
  const d = new StateDb(':memory:')
  d.write([{ key: 'a', value: '1' }])
  assert.equal(d.ownWork, 0)
  d.write(
    [
      { key: 'b', value: '1' },
      { key: 'c', value: '1' },
    ],
    undefined,
    true,
  )
  d.write([{ key: 'd', value: '1' }])
  assert.equal(d.ownWork, 3)
  d.noOwnWork()
  assert.equal(d.ownWork, 0)
})
