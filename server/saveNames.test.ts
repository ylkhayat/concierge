// The writers that save often say what they changed: their saves read those entries and nothing else (saves.ts).
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-save-names-'))
const { db, saveNow, state } = await import('./store.ts')
const { alert, seeAlerts } = await import('./alerts.ts')
const background = await import('./background.ts')
const { pin } = await import('./pins.ts')
const { once } = await import('./app/alertsFeed.ts')
const { driveTick } = await import('./app/drive.ts')
const { server } = await import('./app/align.ts')
server.close()

const onDisk = (key: string) => JSON.parse(db.all().get(key) ?? 'null')
const task = { id: 't1', kind: 'detached' as const, cmd: 'pnpm eval', at: '2026-01-01T00:00:00Z' }
const writers: { what: string; write: () => unknown; written: () => unknown }[] = [
  {
    what: 'an alert raised',
    write: () => alert({ kind: 'pr', id: 'a/b#1', label: '#1', title: 'one' }, 'its run ended'),
    written: () => onDisk('alerts/pr:a/b#1')?.updates.at(-1).text === 'its run ended',
  },
  { what: 'alerts seen', write: () => seeAlerts(), written: () => !!onDisk('alerts/pr:a/b#1')?.seen },
  {
    what: "a run's command that ended",
    write: () => {
      const list = ((state.background ??= {})['a/b#1'] = [{ ...task }])
      background.ended('a/b#1', list, [{ id: 't1', alive: false, gone: true }])
    },
    written: () => !!onDisk('background/a/b#1')?.[0].endedAt,
  },
  { what: 'an act done once', write: () => once('told:a/b#1'), written: () => !!onDisk('effects/told:a/b#1') },
  { what: 'a bookmark', write: () => pin('pr:a/b#1', true), written: () => onDisk('pinned/pr:a/b#1') === '' },
  {
    what: 'a bookmark taken away',
    write: () => pin('pr:a/b#1', false),
    written: () => !db.all().has('pinned/pr:a/b#1'),
  },
  {
    what: 'the old Drive marks let go',
    write: () => {
      state.driven = { 'a/b#1': { at: '', runs: 0 } }
      driveTick()
    },
    written: () => Object.keys(state.driven!).length === 0 && !db.all().has('driven/a/b#1'),
  },
]

test('a save by a writer that names its entries reads no other', { timeout: 30_000 }, async () => {
  state.base['a/b'] = { state: 'done', queuedAt: '' }
  await wait(1300) // the save a start asks for reads everything: let it be over
  saveNow()
  assert.ok(onDisk('base/a/b'))
  let edits = 0
  for (const w of writers) {
    state.base['a/b'].done = ++edits // changed here and said by nobody: a save that reads everything writes it
    w.write()
    await wait(1300)
    assert.ok(w.written(), `${w.what}: written`)
    assert.equal(onDisk('base/a/b').done, undefined, `${w.what}: read more than it changed`)
  }
})
