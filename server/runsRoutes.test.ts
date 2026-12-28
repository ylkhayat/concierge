// The runs' routes on the real app (server/app/runs.ts): one run read whole with the way on from it, and the two acts
// refused with a reason when there is nothing to go on with or nobody to ask.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

// (a state folder of its own: the files the runner starts side by side are handed the same one)
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-runs-routes-'))
process.env.CONCIERGE_PORT = '0' // (any free one: another test's app may hold the usual one)
const { state } = await import('./store.ts')
state.settings.dailyBudgetUsd = 0
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { app } = await import('./app/works.ts')
const { startRuns } = await import('./app/runs.ts')
startRuns()
after(() => setTimeout(() => process.exit(0), 50).unref()) // (the app's parts keep timers of their own)

const at = new Date().toISOString()
const run = { task: 'Revise', title: 'Exports', provider: 'claude', at, endedAt: at, ended: 'done' as const }
state.prs['acme/app#1'] = {
  id: 'acme/app#1',
  repo: 'acme/app',
  number: 1,
  title: 'Exports',
  head: 'b1',
  headSha: 'a',
  mine: true,
  job: { kind: 'revise', state: 'running', sessionId: 's', headSha: 'a', queuedAt: at },
} as never
state.runs = {
  'job:acme/app#1:a': { ...run, id: 'job:acme/app#1:a', key: 'acme/app#1', work: 'pr:acme/app#1', session: 's' },
  'run:plan': { ...run, id: 'run:plan', key: 'plan:p1', work: 'plan:p1' },
}
const call = async (path: string, body?: unknown) => {
  const r = await app.request(
    `/api${path}`,
    body === undefined
      ? undefined
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  )
  return [r.status, (await r.json()) as Record<string, unknown>] as const
}
const id = encodeURIComponent('job:acme/app#1:a')

test('a run is read whole, with the one way on from it; a plan’s has none', async () => {
  const [ok, r] = await call(`/runs/${id}`)
  assert.deepEqual([ok, r.title, r.on], [200, 'Exports', { how: 'new', why: 'gone' }])
  assert.equal((await call('/runs/run%3Aplan'))[1].on, undefined)
  assert.equal((await call('/runs/nope'))[0], 404)
})
test('no second agent starts beside one at work, and a run with no agent to go on with says so', async () => {
  const [busy, why] = await call(`/runs/${id}/continue`, {})
  assert.deepEqual([busy, why.error], [409, 'An agent is at work on this already.'])
  assert.equal((await call('/runs/run%3Aplan/continue', {}))[0], 409)
  assert.equal((await call('/runs/nope/continue', {}))[0], 404)
})
test('a run that is not at work can’t be asked', async () => {
  assert.deepEqual(await call('/running/ask', { key: 'acme/app#1' }), [409, { error: 'It is no longer at work.' }])
  assert.equal((await call('/running/ask', {}))[0], 400)
})
