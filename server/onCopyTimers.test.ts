// What is due on an older copy of the state waits while the other machines are asked for the newest (store.ts OnCopy):
// besides the runs (onCopy.test.ts), whatever else a timer or a click would start from what that copy says.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'

process.env.GITHUB_TOKEN = 'none'
process.env.CONCIERGE_PORT = '0' // (any free one: closed at once)
process.env.CONCIERGE_FLEET = resolve('server/testdata/fleet-test.mjs')
process.env.DECK_NAME = 'win'
process.env.HOLDER = 'win'
delete process.env.HOLDER_FILE
const dir = join(process.env.XDG_STATE_HOME!, 'concierge')
mkdirSync(dir, { recursive: true })
const was = new StateDb(join(process.env.XDG_STATE_HOME!, 'was.db'))
was.write([
  { key: 'prs/o/r#1', value: JSON.stringify({ id: 'o/r#1', repo: 'o/r', number: 1, title: 'One', mine: true }) },
])
was.snapshot(join(dir, 'state.win.db'))
was.close()

const store = await import('./store.ts')
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { server } = await import('./app/align.ts')
const { checkWatches, flushOutbox } = await import('./app/alertsFeed.ts')
const { stackAdvance } = await import('./app/stackMoves.ts')
const { publishStack } = await import('./app/selfCheck.ts')
const { state } = store
server.close()

test("words owed to an agent, jobs, a stack's steps and Publish wait for the newest state", async () => {
  const pr = state.prs['o/r#1'],
    until = new Date(Date.now() + 3600_000).toISOString()
  const wake = store.jobs.enqueue('wake', 'w', { key: pr.id, text: 'The job ended.' }).job
  const job = { cmd: 'true' } as { cmd: string; error?: string }
  const watch = {
    id: 'j',
    key: pr.id,
    repo: 'no/clone',
    check: 'true',
    then: 'go on',
    every: 60,
    until,
    at: until,
    job,
  }
  const step = { text: 'Fix it', own: true, state: 'running' }
  state.watches = { j: watch }
  ;(state.goes ??= {})['stack:gone'] = { id: 'g', at: until, anchor: 'gone', steps: [step] } as never
  assert.ok(store.heldOnCopy())
  try {
    flushOutbox()
    await checkWatches()
    await stackAdvance()
    assert.equal(store.jobs.get(wake.id)?.state, 'queued')
    assert.ok(state.watches.j && !job.error, 'the job was not started')
    assert.equal(step.state, 'running')
    const r = await publishStack(pr)
    assert.match('error' in r ? r.error : '', /older copy of its state/)
  } finally {
    store.jobs.complete(wake.id)
    delete state.watches.j
    delete state.goes['stack:gone']
  }
})
