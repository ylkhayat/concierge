// The copy of the state the server keeps each day (store.ts snapshotNow): one a day, seven kept, whole or not there.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'

const { db, DB_FILE, SNAPSHOTS, snapshotNow } = await import('./store.ts')

test('the daily copy: made while the thread goes on, once a day, seven kept, and what a stop cut short is cleared', async () => {
  mkdirSync(SNAPSHOTS, { recursive: true })
  const at = (name: string) => join(SNAPSHOTS, `${basename(DB_FILE)}.${name}`)
  for (let d = 1; d <= 9; d++) writeFileSync(at(`2020-01-0${d}.db`), '')
  const cut = at('2020-01-09.db.0a1b2c3d.unfinished'),
    going = at('2020-01-10.db.4e5f6a7b.unfinished') // another process's, being made
  for (const f of [cut, `${cut}-journal`, going]) writeFileSync(f, '')
  for (const f of [cut, `${cut}-journal`]) utimesSync(f, 0, 0)
  db.write([{ key: 'judged/c1', value: 'true' }])

  let turns = 0
  const counting = setInterval(() => turns++, 1)
  const copy = await snapshotNow()
  clearInterval(counting)
  assert.ok(turns > 5, `the thread turned ${turns} times while the copy was made`)

  assert.ok(copy)
  const kept = new StateDb(copy)
  assert.equal(kept.all().get('judged/c1'), 'true')
  kept.close()
  assert.equal(await snapshotNow(), undefined) // today's is there
  const copies = readdirSync(SNAPSHOTS).filter((f) => f.endsWith('.db'))
  assert.equal(copies.length, 7)
  assert.ok(copies.includes(basename(copy)) && !copies.includes(basename(at('2020-01-03.db'))))
  assert.ok(!existsSync(cut) && !existsSync(`${cut}-journal`) && existsSync(going))
})
