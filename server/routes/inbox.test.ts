import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { Snooze } from '../snooze.ts'
import { inboxRoutes, wake, type Deps } from './inbox.ts'

function fresh(over: Partial<Deps> = {}) {
  let all: Record<string, Snooze> = {},
    told = 0,
    clock = Date.parse('2026-03-02T10:00:00Z'),
    sig: string | undefined = 'as it was'
  const d: Deps = {
    held: (id) =>
      id === 'acme/app#1' ? [{ id, number: 1, title: 'One', fixes: [], replies: [{ body: 'Done' }] }] : undefined,
    sigOf: () => sig,
    all: () => all,
    keep: (x) => {
      all = x
      told++
    },
    now: () => clock,
    ...over,
  }
  const app = new Hono()
  inboxRoutes(app, d)
  const post = async (body: unknown) => {
    const r = await app.request('/snooze', { method: 'POST', body: JSON.stringify(body) })
    return { status: r.status, json: (await r.json()) as { error?: string; until?: string } }
  }
  return {
    app,
    d,
    post,
    all: () => all,
    told: () => told,
    later: (ms: number) => (clock += ms),
    changes: (s?: string) => (sig = s),
  }
}

test('what Publish will send is read by the pull request', async () => {
  const { app } = fresh()
  const r = await app.request('/prs/acme%2Fapp%231/held')
  assert.equal(((await r.json()) as { prs: { number: number }[] }).prs[0].number, 1)
  assert.equal((await app.request('/prs/acme%2Fapp%232/held')).status, 404)
})

test('snoozed until it changes, and back by itself', async () => {
  const x = fresh()
  assert.equal((await x.post({ key: 'pr:acme/app#1', on: true })).status, 200)
  assert.equal(x.all()['pr:acme/app#1'].sig, 'as it was')
  assert.equal(wake(x.d), false)
  assert.equal(x.told(), 1) // nothing is written, and no list is told, while nothing is back
  x.changes('something else')
  assert.equal(wake(x.d), true)
  assert.deepEqual(x.all(), {})
})

test('snoozed until a time, brought back by hand or by the clock', async () => {
  const x = fresh(),
    until = '2026-03-03T09:00:00.000Z'
  assert.equal((await x.post({ key: 'ticket:AC-1', on: true, until })).json.until, until)
  await x.post({ key: 'ticket:AC-1', on: false })
  assert.deepEqual(x.all(), {})
  await x.post({ key: 'ticket:AC-1', on: true, until })
  x.later(86_400_000)
  assert.equal(wake(x.d), true)
})

test('what is not a key or a time is refused, and nothing is kept', async () => {
  const x = fresh()
  assert.equal((await x.post({ key: 'acme/app#1', on: true })).status, 400)
  assert.equal((await x.post({ on: true })).status, 400)
  assert.match((await x.post({ key: 'pr:a#1', on: true, until: '2020-01-01' })).json.error!, /passed/)
  assert.equal(x.told(), 0)
})
