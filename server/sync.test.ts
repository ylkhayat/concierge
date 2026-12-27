// The GitHub sync on the real app's parts (server/app/core.ts), with an empty state: nothing is asked of GitHub.
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { after, test } from 'node:test'

const port = await new Promise<number>((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => done(port))
  })
})
process.env.CONCIERGE_PORT = String(port)

const { doPoll, health } = await import('./app/core.ts')
const { state } = await import('./store.ts')
after(() => setTimeout(() => process.exit(), 50).unref()) // (the app's parts keep timers of their own)

test('a sync that fails half-way, or in what follows it, never keeps the next one out', async () => {
  state.prs.bad = null as never // (reading it throws, in the sync and again after it)
  try {
    await assert.rejects(doPoll(true), TypeError)
  } finally {
    delete state.prs.bad
  }
  assert.equal(health.polling, false)
  assert.ok(health.pollError)
})
