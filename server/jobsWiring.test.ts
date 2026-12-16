import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transition, runEventKey } from './lifecycle.ts'
import { load } from './load.ts'
import { jobs } from './store.ts'

test("a run holds a job while it runs, and the updater's busy is the one number from the table", async () => {
  assert.equal((await load()).busy, 0)
  const run = { state: 'queued' as const }
  transition('exec', 'A-1', 'r1', run, 'running', 'started')
  const key = runEventKey('exec', 'A-1', 'r1')
  assert.equal(jobs.byKey('run', key)?.state, 'running')
  assert.equal(jobs.busy(), 1)
  assert.ok((await load()).busy >= 1)
  transition('exec', 'A-1', 'r1', run, 'done', 'result')
  assert.equal(jobs.byKey('run', key)?.state, 'done')
  assert.equal((await load()).busy, 0)
})

test('a wake claimed and not finished keeps the updater waiting until it is done or deferred', async () => {
  jobs.enqueue('wake', 'w', { key: 'exec:r1', text: 'x' })
  const [j] = jobs.claim({ kinds: ['wake'] })
  assert.equal((await load()).busy, 1)
  jobs.defer(j.id, 60_000)
  assert.equal((await load()).busy, 0)
})
