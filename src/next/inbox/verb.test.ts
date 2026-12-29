import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import type { Standing } from '../../../shared/workState.ts'
import { setupOf } from '../../../shared/setup.ts'
import { verbOf, type Of } from './verb.ts'

const pr = (more: object = {}) =>
  ({
    id: 'acme/app#7',
    number: 7,
    repo: 'acme/app',
    mine: true,
    status: 'ready',
    missing: [],
    author: { login: 'me' },
    url: 'https://github.com/acme/app/pull/7',
    flow: { state: 'feedback', step: 3, why: '', also: [] },
    ...more,
  }) as unknown as PrView
const of = (state: string, facts: Of) =>
  verbOf(
    {
      state: { state } as Standing,
      lead: facts.ticket
        ? { key: 'ticket:AC-1', kind: 'ticket', id: 'AC-1' }
        : { key: 'pr:acme/app#7', kind: 'pr', id: 'acme/app#7' },
    },
    facts,
  )

test('Publish is its own button, also for one that failed; the row writes nothing itself', () => {
  const v = of('publish', { pr: pr({ held: { fixes: 2, replies: 1 } }) })
  assert.equal(v.look, 'publish')
  assert.equal(v.write, undefined)
  const broke = pr({
    job: { kind: 'publish', state: 'failed' },
    flow: { state: 'failed', next: 'retry', why: 'refused' },
  })
  assert.equal(of('failed', { pr: broke }).look, 'publish')
})

test("a step the row may take is its page's own write; one that needs your eyes opens the page", () => {
  const threads = of('threads', { pr: pr({ awaiting: 2, flow: { state: 'feedback', next: 'run' } }) })
  assert.equal(threads.write?.path, '/prs/acme%2Fapp%237/run')
  const asks = of('asks', { pr: pr({ flow: { state: 'asks', next: 'answer' } }) })
  assert.equal(asks.write, undefined)
  assert.equal(asks.open, 'acme/app#7')
  assert.equal(of('approved', { pr: pr() }).href, 'https://github.com/acme/app/pull/7')
})

test('stopping an agent is asked once more; with no machine for the repository nothing starts', () => {
  const stop = of('working', { pr: pr({ status: 'preparing', job: { state: 'running' } }) })
  assert.equal(stop.write?.path, '/prs/acme%2Fapp%237/cancel')
  assert.ok(stop.sure)
  const why = 'No machine online for its repository'
  assert.equal(of('threads', { pr: pr({ awaiting: 1, flow: { next: 'run' } }), held: why }).off, why)
})

test('a run that stopped responding is asked what it is doing, by the key of the run at work', () => {
  const silent = { key: 'exec:stack', since: '2026-01-10T12:00:00Z' }
  const ask = of('silent', { pr: pr({ status: 'preparing', silent }) })
  assert.deepEqual([ask.word, ask.write], ['Ask it', { path: '/running/ask', body: { key: 'exec:stack' } }])
})

test("a ticket's failed run starts again through the run's own start", () => {
  const ticket = { id: 'AC-1', repo: 'acme/app', bucket: 'in-progress', prs: [] } as unknown as TicketView
  const v = of('failed', { ticket, group: 'failed' })
  assert.deepEqual(v.write, { path: '/exec', body: { ids: ['AC-1'] }, start: true })
  assert.equal(of('asks', { ticket, group: 'needs-you' }).open, 'AC-1')
})

test('a machine is let in only by a second press that says the codes match; what else is wrong opens where it is put right', () => {
  const at = '2026-01-10T12:00:00Z'
  const [ask, plan] = setupOf(
    [{ id: 'claude-login', key: 'claude-login', at, text: 'why' }],
    [{ id: 'j1', name: 'mini', ip: '1', code: '4821', at }],
  )
  const join = of('joining', { setup: ask })
  assert.deepEqual([join.word, join.sure], ['Approve', 'Codes match'])
  assert.deepEqual(join.write, { path: '/machines/joins/j1', body: { approve: true } })
  const sign = of('signin', { setup: plan })
  assert.deepEqual([sign.word, sign.write, sign.open], ['Sign in', undefined, 'accounts'])
})

test('a stack whose pass failed is tried again as its pass, never as a run of one of its pull requests', () => {
  const v = of('failed', {
    pr: pr({ stackEnded: 'failed', flow: { state: 'waiting', next: 'run', why: '', also: [] } }),
  })
  assert.deepEqual(v.write, { path: '/stacks/drive', body: { pr: 'acme/app#7', text: '' } })
})
