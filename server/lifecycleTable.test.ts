import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'

// an event log from before the table: whole lines, one cut by a crash, and a last line still being written
const home = mkdtempSync(join(tmpdir(), 'rd-evt-')),
  dir = join(home, 'concierge')
process.env.XDG_STATE_HOME = home
mkdirSync(dir, { recursive: true })
const ev = (o: object) =>
  JSON.stringify({ entity: 'job', id: 'a/b#1', run: 'q1', from: 'running', cause: 'result', ...o })
const old = [
  ev({ at: '2026-01-01T00:01:00.000Z', from: 'queued', to: 'running', cause: 'started', kind: 'review' }),
  'a line cut by a cra',
  ev({ at: '2026-01-01T00:05:00.000Z', to: 'done', costUsd: 0.5, turns: 4 }),
  ev({
    at: '2026-01-01T00:06:00.000Z',
    entity: 'exec',
    id: 'A-1',
    run: 'r1',
    to: 'failed',
    cause: 'exit 1',
    error: 'boom',
  }),
]
const file = join(dir, 'events.jsonl')
writeFileSync(file, old.join('\n') + '\n' + ev({ at: '2026-01-01T00:07:00.000Z', to: 'queued' }).slice(0, 40))
const { eventsFromFiles, eventsFromTable, eventsWritten, lastWords, runs, totals, transition, useEventsTable } =
  await import('./lifecycle.ts')
const db = new StateDb(join(dir, 'state.db'))
useEventsTable(db)
const rows = () => db.eventsSince().map((r) => JSON.parse(r.body))

test('the events files are read into the table: whole lines only, each once', () => {
  assert.deepEqual(
    rows().map((e) => `${e.id} ${e.to}`),
    ['a/b#1 running', 'a/b#1 done', 'A-1 failed'],
  )
  assert.equal(rows()[1].costUsd, 0.5) // the event as its line has it
  useEventsTable(db) // read again (a restart): nothing new
  assert.equal(db.eventsSince().length, 3)
  // the line that was being written is finished, and another machine's lines arrive: taken at the next reading
  appendFileSync(
    file,
    ev({ at: '2026-01-01T00:07:00.000Z', to: 'queued' }).slice(40) +
      '\n' +
      ev({ at: '2026-01-01T00:08:00.000Z', to: 'running', from: 'queued', cause: 'started' }) +
      '\n',
  )
  assert.deepEqual(
    eventsFromTable(db).map((e) => e.to),
    ['running', 'done', 'failed', 'queued', 'running'],
  )
  assert.equal(
    db.getKv('events:read:events.jsonl'),
    String(
      Buffer.byteLength(
        old.join('\n') +
          '\n' +
          ev({ at: '2026-01-01T00:07:00.000Z', to: 'queued' }) +
          '\n' +
          ev({ at: '2026-01-01T00:08:00.000Z', to: 'running', from: 'queued', cause: 'started' }) +
          '\n',
      ),
    ),
  )
})

test('a change is in the table the moment it is made, and reading it back from the file adds nothing', async () => {
  const run = { state: 'queued' as const, error: undefined as string | undefined }
  const before = db.eventsHead()
  transition('exec', 'BLI-1', 'r9', run, 'running', 'started', {}, { kind: 'exec' })
  assert.equal(db.eventsSince().at(-1)!.run, 'r9') // before the file has it
  transition('exec', 'BLI-1', 'r9', run, 'queued', 'restart')
  transition('exec', 'BLI-1', 'r9', run, 'running', 'continued')
  transition('exec', 'BLI-1', 'r9', run, 'done', 'result', {}, { kind: 'exec', costUsd: 1.25, turns: 9 })
  await eventsWritten()
  const n = db.eventsSince().length
  assert.equal(n, 5 + 4)
  assert.ok(db.eventsHead() > before)
  eventsFromTable(db)
  assert.equal(db.eventsSince().length, n)
})

test("the table and the files say the same: every event, each run as it ended, the totals, and each run's last word", async () => {
  await eventsWritten()
  const fromTable = eventsFromTable(db),
    fromFiles = await eventsFromFiles()
  assert.deepEqual(fromTable, fromFiles)
  const viaTable = { runs: await runs(36500), totals: await totals(36500), last: [...lastWords()] }
  const r = viaTable.runs.find((x) => x.run === 'r9')!
  assert.equal(r.to, 'done')
  assert.equal(r.restarts, 1)
  assert.equal(r.costUsd, 1.25)
  useEventsTable(undefined) // the files alone
  const viaFiles = { runs: await runs(36500), totals: await totals(36500), last: [...lastWords()] }
  useEventsTable(db)
  assert.deepEqual(viaTable.runs, viaFiles.runs)
  assert.deepEqual(viaTable.totals, viaFiles.totals)
  assert.deepEqual(viaTable.last.sort(), viaFiles.last.sort())
  assert.deepEqual(viaTable.last.find(([k]) => k === 'exec|BLI-1|r9')![1], { to: 'done', at: r.at, own: true })
})

test("one thing's events are asked by what it is and when; a window asks only for what is in it", () => {
  assert.deepEqual(
    db.eventsOf('job', 'a/b#1').map((r) => r.to),
    ['running', 'done', 'queued', 'running'],
  )
  assert.deepEqual(
    db.eventsOf('job', 'a/b#1', '2026-01-01T00:06:00.000Z').map((r) => r.to),
    ['queued', 'running'],
  )
  assert.deepEqual(
    db.eventsOf('exec', 'A-1').map((r) => r.machine),
    [''],
  )
  assert.equal(db.eventsSince('2026-01-01T00:07:30.000Z').filter((r) => r.at < '2026-01-02').length, 1)
})

test('a file started over under the same name (the old one moved aside) is read from its start, and the history stays in the table', () => {
  const n = db.eventsSince().length
  writeFileSync(file, ev({ at: '2026-03-01T00:00:00.000Z', id: 'a/b#2', run: 'q2', to: 'done' }) + '\n')
  const all = eventsFromTable(db)
  assert.equal(all.length, n + 1)
  assert.ok(all.some((e) => e.id === 'a/b#2'))
  assert.equal(
    db.getKv('events:read:events.jsonl'),
    String(Buffer.byteLength(ev({ at: '2026-03-01T00:00:00.000Z', id: 'a/b#2', run: 'q2', to: 'done' }) + '\n')),
  )
})

test("without the table (its step of the database's shape failed) the files are read, as before", async () => {
  const bare = new StateDb(join(mkdtempSync(join(tmpdir(), 'rd-evt-')), 'state.db'), 20_000, { migrations: [] })
  assert.equal(bare.eventsReady, false)
  assert.equal(
    bare.eventsAdd([{ at: 'x', entity: 'job', ent: 'a', run: 'r', to: 'done', cause: '', machine: '', body: '{}' }]),
    0,
  )
  useEventsTable(bare)
  assert.equal((await runs(36500)).find((x) => x.run === 'q2')?.to, 'done') // from the file
  useEventsTable(db)
})
