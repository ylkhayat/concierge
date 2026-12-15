import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'rd-life-'))
process.env.XDG_STATE_HOME = dir
const { EVENTS, atBoot, eventsWritten, lastWords, legal, runEventKey, runs, totals, transition } =
  await import('./lifecycle.ts')
const read = async () => {
  await eventsWritten()
  return readFileSync(EVENTS, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
}

test('the table: what may follow what', () => {
  assert.ok(legal('queued', 'running'))
  assert.ok(legal('running', 'queued')) // session gone, or a restart: it goes back to continue
  assert.ok(legal('failed', 'queued')) // you run it again
  assert.ok(!legal('done', 'running')) // a finished run never runs again in place: a new run is queued
  assert.ok(!legal('queued', 'done'))
  assert.ok(!legal('interrupted', 'running')) // waits for you: only a new queue (you acting) moves it
})

test('every change is recorded with its cause; an illegal one is made but marked', async () => {
  const job = { state: 'queued' as const, error: undefined as string | undefined }
  transition('job', 'a/b#1', 'q1', job, 'running', 'started', {}, { kind: 'review' })
  job.error = 'boom'
  transition('job', 'a/b#1', 'q1', job, 'failed', 'exit 1', {}, { kind: 'review', costUsd: 0.4, refused: 2 })
  transition('job', 'a/b#1', 'q1', job, 'running', 'oops') // failed → running isn't allowed
  const ev = await read()
  assert.deepEqual(
    ev.map((e) => `${e.from}→${e.to}:${e.cause}`),
    ['queued→running:started', 'running→failed:exit 1', 'failed→running:oops'],
  )
  assert.equal(ev[1].error, 'boom')
  assert.equal(ev[1].costUsd, 0.4)
  assert.equal(ev[2].illegal, true)
  assert.equal(job.state, 'running') // still made: stopping halfway would be worse
})

test('the run history: each run as it ended, restarts counted, and per-day totals', async () => {
  const run = { state: 'queued' as const, error: undefined }
  transition('exec', 'BLI-1', 'r1', run, 'running', 'started', {}, { kind: 'exec' })
  transition('exec', 'BLI-1', 'r1', run, 'queued', 'restart')
  transition('exec', 'BLI-1', 'r1', run, 'running', 'continued')
  transition('exec', 'BLI-1', 'r1', run, 'done', 'result', {}, { kind: 'exec', costUsd: 1.25, turns: 9 })
  await eventsWritten()
  const r = (await runs(1)).find((x) => x.run === 'r1')!
  assert.equal(r.to, 'done')
  assert.equal(r.restarts, 1)
  assert.equal(r.costUsd, 1.25)
  assert.ok(r.startedAt)
  const day = (await totals(1)).at(-1)!
  assert.ok(day.runs >= 1)
  assert.ok(day.done >= 1)
  assert.ok(day.costUsd >= 1.25)
})

test('what a restart may pick up: only a run nobody has said more about since it started', () => {
  const run = { startedAt: '2026-01-01T00:01:00.000Z' },
    later = '2026-01-01T00:20:00.000Z'
  assert.deepEqual(atBoot(run), { how: 'pick-up' }) // the log knows nothing of it
  assert.deepEqual(atBoot(run, { to: 'running', at: later, own: true }), { how: 'pick-up' })
  assert.deepEqual(atBoot(run, { to: 'running', at: later, own: false }), { how: 'pick-up' })
  // it ended on this machine and the state wasn't saved: the log's word is taken
  assert.deepEqual(atBoot(run, { to: 'done', at: later, own: true }), {
    how: 'ended',
    to: 'done',
    at: later,
    logged: true,
  })
  assert.deepEqual(atBoot(run, { to: 'failed', at: later, own: true }), {
    how: 'ended',
    to: 'failed',
    at: later,
    logged: true,
  })
  // another machine said more since (it ended there, or that machine already put it back in the queue): this copy is
  // behind, and is left for the newer entry to replace. The incident: "done, result" then "running → queued, restart"
  assert.deepEqual(atBoot(run, { to: 'done', at: later, own: false }), { how: 'elsewhere' })
  assert.deepEqual(atBoot(run, { to: 'queued', at: later, own: false }), { how: 'elsewhere' })
  // this machine put it back in the queue and stopped before saving that: picked up as usual
  assert.deepEqual(atBoot(run, { to: 'queued', at: later, own: true }), { how: 'pick-up' })
  // an end from before the start the state knows is an earlier turn of the same run
  assert.deepEqual(atBoot(run, { to: 'done', at: '2026-01-01T00:00:30.000Z', own: false }), { how: 'pick-up' })
  // an end time on a running run: ended, whatever the log has
  assert.deepEqual(atBoot({ ...run, endedAt: later, summary: 'Done.' }), {
    how: 'ended',
    to: 'done',
    at: later,
    logged: false,
  })
  assert.deepEqual(
    atBoot({ ...run, endedAt: later, error: 'exit 1' }, { to: 'running', at: run.startedAt, own: true }),
    { how: 'ended', to: 'failed', at: later, logged: false },
  )
})

test("each run's last word is read from the end of the log", async () => {
  const t = { state: 'queued' as const }
  transition('job', 'o/r#9', 'q9', t, 'running', 'started')
  transition('job', 'o/r#9', 'q9', t, 'done', 'result')
  await eventsWritten()
  const w = lastWords().get(runEventKey('job', 'o/r#9', 'q9'))!
  assert.equal(w.to, 'done')
  assert.equal(w.own, true)
  assert.equal(lastWords(40).get(runEventKey('job', 'o/r#9', 'q9')), undefined) // a tail too short to hold a whole line reads nothing, never throws
})
