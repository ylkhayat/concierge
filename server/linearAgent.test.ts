import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { endWords, readEvent, verifyLinear } from './linearAgent.ts'

test("a delivery is taken only with Linear's signature over the raw body, sent within the last minute", () => {
  const now = 1_800_000_000_000,
    body = Buffer.from(JSON.stringify({ type: 'AgentSessionEvent', webhookTimestamp: now - 5000 }))
  const sig = createHmac('sha256', 's3').update(body).digest('hex')
  assert.equal(verifyLinear('s3', body, sig, now), true)
  assert.equal(verifyLinear('other', body, sig, now), false)
  assert.equal(verifyLinear('s3', body, sig, now + 120_000), false) // replayed later
  assert.equal(verifyLinear('s3', body, undefined, now), false)
  assert.equal(verifyLinear(undefined, body, sig, now), false)
})
test('a session event says what is asked: started, answered, or stopped', () => {
  const s = { id: 'S1', issue: { identifier: 'AC-1' } }
  assert.deepEqual(readEvent({ type: 'AgentSessionEvent', action: 'created', agentSession: s }), {
    kind: 'created',
    session: 'S1',
    ticket: 'AC-1',
    text: undefined,
  })
  assert.deepEqual(
    readEvent({ action: 'prompted', agentSession: s, agentActivity: { content: { body: 'use the cache' } } }),
    { kind: 'prompted', session: 'S1', ticket: 'AC-1', text: 'use the cache' },
  )
  assert.equal(readEvent({ action: 'prompted', agentSession: s, agentActivity: { signal: 'stop' } })?.kind, 'stop')
  assert.equal(readEvent({ type: 'Issue', action: 'update', data: {} }), undefined)
})
test("with publishing off, Linear is told only that it ended, never the agent's words", () => {
  const run = { id: 'r', state: 'done', summary: 'Changed the proration rule.', prs: ['https://github.com/a/b/pull/1'] }
  assert.match(endWords(run, true, 'https://c/x')!.body, /Changed the proration rule/)
  assert.doesNotMatch(endWords(run, false, 'https://c/x')!.body, /proration/)
  assert.equal(endWords({ ...run, asks: 'Which plan?' }, true, 'u')!.type, 'elicitation')
  assert.equal(endWords({ id: 'r', state: 'failed' }, false, 'u')!.type, 'error')
  assert.equal(endWords({ id: 'r', state: 'running' }, true, 'u'), undefined)
})

test('with publishing off the app writes nothing to Linear: a mutation is refused before anything is sent', async () => {
  const { appGql } = await import('./linearAgent.ts')
  const { isPublishOff, withGrant } = await import('./publish.ts')
  const { state } = await import('./store.ts')
  const settings = state.settings as { publish?: unknown; publishGate?: unknown }
  const was = { ...settings }
  delete settings.publishGate
  delete settings.publish
  try {
    await assert.rejects(appGql('mutation { agentActivityCreate { success } }'), isPublishOff)
    // a press of yours (its grant) gets past the switch: here it stops at the app not being installed, not at the switch
    await assert.rejects(
      withGrant('your reply in Linear', () => appGql('mutation { agentActivityCreate { success } }')),
      (e: Error) => !isPublishOff(e),
    )
  } finally {
    Object.assign(settings, was)
  }
})
