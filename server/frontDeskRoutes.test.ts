// The front desk's routes on the real app (server/app/frontDesk.ts), with an empty state: the shapes of the contract
// (dev/overhaul/front-desk.md), and that nothing is sent or asked of a model when there is nothing to send to.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'

process.env.CONCIERGE_PORT = '0' // (any free one: another test's app may hold the usual one)
const { state } = await import('./store.ts')
state.settings.dailyBudgetUsd = 0 // today's budget is reached: no test here can reach a real model
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { app } = await import('./app/works.ts')
const { startFrontDesk, knownNow } = await import('./app/frontDesk.ts')
startFrontDesk()
after(() => setTimeout(() => process.exit(0), 50).unref()) // (the app's parts keep timers of their own)

const post = (path: string, body: unknown) =>
  app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('GET /api/frontdesk answers the contract’s shape', async () => {
  const r = await app.request('/api/frontdesk')
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ledger: [], routed: [], rate: { tokensPerMin: 0 }, repos: [] })
  assert.deepEqual(knownNow(), { prs: [], tickets: [], stacks: [], repos: [] })
})
test('POST /api/frontdesk: words nobody can place are held; the person cancels or redirects', async () => {
  assert.equal((await post('/api/frontdesk', { text: '  ' })).status, 400)
  assert.equal((await post('/api/frontdesk', { text: 5 })).status, 400)
  const r = await post('/api/frontdesk', { text: 'make it faster', here: 'pr:nope/x#1' })
  assert.equal(r.status, 200)
  const held = (await r.json()) as { id: string; verdict: string; by: string; options: unknown[]; text: string }
  assert.deepEqual(
    { verdict: held.verdict, by: held.by, options: held.options, text: held.text },
    { verdict: 'held', by: 'rule', options: [], text: 'make it faster' },
  )
  assert.equal(state.desk?.length, 1) // it waits across a restart
  const list = (await (await app.request('/api/frontdesk')).json()) as { routed: { id: string }[] }
  assert.deepEqual(
    list.routed.map((x) => x.id),
    [held.id],
  )
  assert.equal((await post(`/api/frontdesk/${held.id}`, { to: 'ticket:AC-1' })).status, 400)
  assert.equal((await post(`/api/frontdesk/${held.id}`, {})).status, 400)
  assert.equal((await post('/api/frontdesk/nope', { cancel: true })).status, 404)
  const c = await post(`/api/frontdesk/${held.id}`, { cancel: true })
  assert.equal(((await c.json()) as { verdict: string }).verdict, 'cancelled')
  assert.equal((await post(`/api/frontdesk/${held.id}`, { cancel: true })).status, 409)
  assert.equal(state.desk, undefined)
})
test('GET /api/frontdesk/to and /choices: who gets the words, and whom to pick, with nothing open', async () => {
  const to = await app.request('/api/frontdesk/to?text=make%20it%20faster&here=pr:nope/x%231&open=1')
  assert.equal(to.status, 200)
  assert.deepEqual(await to.json(), { why: 'Not sure yet: it names no PR, ticket or agent.' })
  const c = await app.request('/api/frontdesk/choices')
  assert.deepEqual(await c.json(), { now: [], earlier: [], fresh: [], more: [] })
  assert.equal(state.desk, undefined) // (asking keeps nothing)
})
