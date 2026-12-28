import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import type { Standing } from '../../../shared/workState.ts'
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

test('Publish is the write the stack page makes, asked once more, and says what it sends', () => {
  const v = of('publish', { pr: pr({ held: { fixes: 2, replies: 1 } }) })
  assert.deepEqual(v.write, { path: '/stacks/publish', body: { pr: 'acme/app#7' } })
  assert.ok(v.sure)
  assert.match(v.tip, /2 fixes and 1 reply/)
  // a stack's is one Publish: it counts what every pull request of it holds
  const members = [pr({ held: { fixes: 2, replies: 1 } }), pr({ id: 'acme/app#8', held: { fixes: 1, replies: 0 } })]
  assert.match(of('publish', { pr: members[0], members }).tip, /3 fixes and 1 reply/)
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
  assert.equal(of('publish', { pr: pr(), held: why }).off, why)
})

test("a ticket's failed run starts again through the run's own start", () => {
  const ticket = { id: 'AC-1', repo: 'acme/app', bucket: 'in-progress', prs: [] } as unknown as TicketView
  const v = of('failed', { ticket, group: 'failed' })
  assert.deepEqual(v.write, { path: '/exec', body: { ids: ['AC-1'] }, start: true })
  assert.equal(of('asks', { ticket, group: 'needs-you' }).open, 'AC-1')
})
