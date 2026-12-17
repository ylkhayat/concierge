import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settle } from './runner.ts'
import { config } from './store.ts'

// where a run goes when its message picked an account by hand: the pick, whatever the order says (modelChoice.ts)
test('a run whose message picked an account goes there, and the order does not move it back', () => {
  config.providers = { use: { review: 'openai' }, fallback: ['openai', 'claude'] } // the order says OpenAI
  const t: Parameters<typeof settle>[0] = { sessionId: 's', pick: { account: 'claude', model: 'opus' } }
  settle(t, 'review', 'pr-1')
  assert.equal(t.provider, undefined) // Claude Code is the unnamed one
  assert.deepEqual(t.pick, { account: 'claude', model: 'opus' }) // kept for the run
})

test('a picked account that cannot run by the time the run starts drops the pick: the order decides', () => {
  config.providers = { use: { review: 'claude' }, fallback: ['claude'] }
  // OpenAI is not signed in here: available() says no
  const t: Parameters<typeof settle>[0] = { sessionId: 's', pick: { account: 'openai', model: 'gpt-5' } }
  settle(t, 'review', 'pr-2')
  assert.equal(t.pick, undefined)
  assert.equal(t.provider, undefined)
})
