import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'
import { StateDb } from './db.ts'

// a state database as the version before the cache left it: tickets off the list (ticketRefs) among its entries
const home = mkdtempSync(join(tmpdir(), 'rd-cache-')),
  dir = join(home, 'concierge')
process.env.XDG_STATE_HOME = home
mkdirSync(dir, { recursive: true })
const ticket = (id: string, title: string) => JSON.stringify({ id, title, url: `https://linear.app/x/${id}` })
{
  const old = new StateDb(join(dir, 'state.db'), 20_000, { migrations: [] })
  old.write([
    { key: 'prs/o/r#1', value: JSON.stringify({ id: 'o/r#1', title: 'one', closed: false }) },
    { key: 'ticketRefs/A-1', value: ticket('A-1', 'handed over') },
    { key: 'ticketRefs/A-2', value: ticket('A-2', 'closed') },
    { key: 'judged/c1', value: 'true' },
    { key: 'seeded', value: 'true' },
  ])
  old.close()
}
const { applyRemote, db, save, saveNow, SNAPSHOTS, state } = await import('./store.ts')
const entryKeys = () => [...db.all().keys()].sort()

test('a database from before the cache: its tickets off the list move into the cache, nothing is lost, and a copy was kept first', () => {
  assert.equal(state.ticketRefs?.['A-1']?.title, 'handed over')
  assert.equal(state.ticketRefs?.['A-2']?.title, 'closed')
  assert.equal(state.prs['o/r#1'].title, 'one')
  assert.equal(state.judged?.c1, true) // what costs a model call stays in the state
  assert.ok(!entryKeys().some((k) => k.startsWith('ticketRefs')))
  assert.ok(entryKeys().includes('judged/c1') && entryKeys().includes('prs/o/r#1'))
  assert.deepEqual([...db.cacheAll().keys()].sort(), ['ticketRefs/A-1', 'ticketRefs/A-2'])
  // the followers are told they went (an old one drops its copies and reads them again if it ever runs Concierge)
  assert.deepEqual(
    db
      .since(0)
      .filter((c) => c.value === null)
      .map((c) => c.key)
      .sort(),
    ['ticketRefs/A-1', 'ticketRefs/A-2'],
  )
  // the copy from before the shape changed: every entry as it was, the tickets among them
  const copies = readdirSync(SNAPSHOTS).filter((f) => f.startsWith('before-migration.state.db.'))
  assert.equal(copies.length, 1)
  assert.equal(readdirSync(SNAPSHOTS).filter((f) => f.startsWith('before-cache-move.')).length, 0) // one copy for the one start
  const copy = new StateDb(join(SNAPSHOTS, copies[0]), 20_000, { migrations: [] })
  try {
    assert.equal(copy.all().size, 5)
    assert.equal(copy.all().get('ticketRefs/A-1'), ticket('A-1', 'handed over'))
    assert.equal(copy.schema, 0)
  } finally {
    copy.close()
  }
})

test('a ticket read again is saved to the cache and never to the change log; one nothing names any more goes from it', async () => {
  await wait(1300) // the save every start makes
  const head = db.head()
  state.ticketRefs!['A-1'] = { ...state.ticketRefs!['A-1'], title: 'handed over, renamed' }
  state.ticketRefs!['A-3'] = JSON.parse(ticket('A-3', 'new'))
  delete state.ticketRefs!['A-2']
  state.prs['o/r#1'].title = 'one, renamed'
  save()
  await wait(1300)
  assert.equal(db.head(), head + 1) // the PR alone
  assert.deepEqual(
    db.since(head).map((c) => c.key),
    ['prs/o/r#1'],
  )
  assert.deepEqual([...db.cacheAll().keys()].sort(), ['ticketRefs/A-1', 'ticketRefs/A-3'])
  assert.equal(JSON.parse(db.cacheGet('ticketRefs/A-1')!).title, 'handed over, renamed')
  assert.ok(!entryKeys().some((k) => k.startsWith('ticketRefs')))
})

test('following a machine on the version before (it still sends them in its state): taken into the cache, its deletions of them not followed', () => {
  const head = db.head()
  assert.equal(
    applyRemote([
      { key: 'ticketRefs/B-1', value: ticket('B-1', 'from the old holder') },
      { key: 'prs/o/r#2', value: JSON.stringify({ id: 'o/r#2', title: 'two' }) },
    ]).length,
    2,
  )
  assert.equal(state.ticketRefs?.['B-1']?.title, 'from the old holder')
  assert.equal(state.prs['o/r#2'].title, 'two')
  assert.ok(db.cacheGet('ticketRefs/B-1'))
  assert.ok(!entryKeys().includes('ticketRefs/B-1'))
  assert.deepEqual(
    db.since(head).map((c) => c.key),
    ['prs/o/r#2'],
  ) // only the entry is logged, for whoever follows this machine next
  // a newer holder moved its own to its cache and says they went: ours stay
  assert.equal(
    applyRemote([
      { key: 'ticketRefs/B-1', value: null },
      { key: 'ticketRefs/A-1', value: null },
    ]).length,
    0,
  )
  assert.equal(state.ticketRefs?.['B-1']?.title, 'from the old holder')
  assert.ok(state.ticketRefs?.['A-1'])
  // the same value again changes nothing
  assert.equal(applyRemote([{ key: 'ticketRefs/B-1', value: ticket('B-1', 'from the old holder') }]).length, 0)
})

test('taking every entry from a machine on the version before: its tickets go to the cache, the entries become exactly its others', () => {
  const full = new Map([
    ['prs/o/r#9', JSON.stringify({ id: 'o/r#9', title: 'nine' })],
    ['seeded', 'true'],
    ['ticketRefs/C-1', ticket('C-1', 'in a whole copy')],
  ])
  applyRemote([], full)
  assert.deepEqual(entryKeys(), ['prs/o/r#9', 'seeded'])
  assert.deepEqual(Object.keys(state.prs), ['o/r#9'])
  assert.equal(state.ticketRefs?.['C-1']?.title, 'in a whole copy')
  assert.ok(state.ticketRefs?.['A-1'] && state.ticketRefs?.['B-1']) // what the cache had stays: a whole copy from a newer machine has none of them
  // and from a machine on this version, whose copy has none: nothing of the cache goes
  applyRemote(
    [],
    new Map([
      ['prs/o/r#9', JSON.stringify({ id: 'o/r#9', title: 'nine' })],
      ['seeded', 'true'],
    ]),
  )
  assert.ok(state.ticketRefs?.['C-1'])
  assert.ok(db.cacheGet('ticketRefs/C-1'))
  saveNow()
  assert.deepEqual(entryKeys(), ['prs/o/r#9', 'seeded'])
})
