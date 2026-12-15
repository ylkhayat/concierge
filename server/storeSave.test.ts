import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-save-'))
const { db, save, saveNow, state, touch } = await import('./store.ts')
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
