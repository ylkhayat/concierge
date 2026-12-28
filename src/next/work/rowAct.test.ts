// A list row's one step (rowAct.ts): the same write its page's main button makes, and nothing where the step needs
// your eyes first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PrView, TicketView } from '../../../server/index.ts'
import { FIX_ROUND, prRowDo as rowDo, ticketRowDo, type RowDo } from './rowAct.ts'

const pr = (o: Record<string, unknown>) =>
  ({
    id: 'acme/app#7',
    repo: 'acme/app',
    mine: true,
    status: 'feedback',
    flow: { next: 'run' },
    ...o,
  }) as unknown as PrView
const ticket = (o: Record<string, unknown>) =>
  ({ id: 'AC-1', repo: 'acme/app', bucket: 'open', ...o }) as unknown as TicketView

const prRowDo = (p: PrView, lacks?: string) => rowDo(p, lacks) as RowDo | undefined

test('a pull request: the flow’s next step is the row’s button, named by what it acts on', () => {
  const run = prRowDo(pr({ awaiting: 5 }))!
  assert.equal(run.label, 'Revise 5 threads')
  assert.equal(run.path, '/prs/acme%2Fapp%237/run')
  assert.equal(prRowDo(pr({ awaiting: 1 }))!.label, 'Revise 1 thread')
  assert.equal(prRowDo(pr({}))!.label, 'Revise')
  assert.equal(prRowDo(pr({ mine: false }))!.label, 'Review')
  const ci = prRowDo(pr({ flow: { next: 'fix-ci' } }))!
  assert.deepEqual([ci.label, ci.path, ci.body], ['Fix CI', '/prs/acme%2Fapp%237/fix-ci', { ids: ['acme/app#7'] }])
  const fix = prRowDo(pr({ flow: { next: 'fix' }, unresolved: 2 }))!
  assert.deepEqual([fix.label, fix.body], ['Fix 2 threads', { text: FIX_ROUND }])
  assert.equal(prRowDo(pr({ flow: { next: 'rerequest' }, reviewers: ['ana'] }))!.told, 'Asked ana to review again')
})

test('a pull request: nothing while an agent has it, when closed, or when the step needs you on its page', () => {
  assert.equal(prRowDo(pr({ closed: true })), undefined)
  for (const status of ['preparing', 'queued', 'posting']) assert.equal(prRowDo(pr({ status })), undefined)
  for (const next of ['publish', 'post', 'merge', 'crit', 'answer', 'cancel', undefined])
    assert.equal(prRowDo(pr({ flow: { next } })), undefined, String(next))
  // a failed post is tried again on the page (it opens its dialog); a failed run is not
  assert.equal(prRowDo(pr({ flow: { next: 'retry' }, job: { kind: 'post' } })), undefined)
  assert.equal(prRowDo(pr({ flow: { next: 'retry' }, job: { kind: 'prepare' } }))!.label, 'Try again')
  // tools missing on this machine: the button is there, off, and says what lacks
  assert.equal(prRowDo(pr({}), 'crit is not installed')!.off, 'crit is not installed')
})

test('Publish is on the row of a pull request that holds something, and on no row of a stack', () => {
  const ready = { status: 'to-publish', flow: { state: 'fixed', next: 'publish' }, held: { fixes: 1, replies: 0 } }
  assert.equal(prRowDo(pr(ready))!.key, 'publish')
  assert.equal(prRowDo(pr({ ...ready, stack: [{ number: 7 }, { number: 8 }] })), undefined)
  // it stays there while it lands and for a moment after, to say how it went; a publish that failed is pressed again there
  const op = (o: object) => ({ op: { action: 'publish', at: new Date().toISOString(), ...o } })
  assert.equal(prRowDo(pr({ ...ready, ...op({ state: 'running' }) }))!.key, 'publish')
  assert.equal(prRowDo(pr({ status: 'answered', flow: {}, ...op({ state: 'done' }) }))!.key, 'publish')
  const old = { state: 'done', endedAt: '2026-12-01T10:00:00Z' }
  assert.equal(prRowDo(pr({ status: 'answered', flow: {}, ...op(old) })), undefined)
  assert.equal(prRowDo(pr({ flow: { next: 'retry' }, job: { kind: 'publish' } }))!.key, 'publish')
})

test('a ticket: Run where nobody started it, Run again after a failed run, nothing in any other group', () => {
  const run = ticketRowDo(ticket({}), 'todo')!
  assert.deepEqual([run.label, run.short, run.body], ['Run', 'Run', { ids: ['AC-1'] }])
  for (const g of ['triage', 'backlog']) assert.equal(ticketRowDo(ticket({}), g)!.label, 'Run')
  assert.equal(ticketRowDo(ticket({ run: { id: 'r', state: 'failed' } }), 'failed')!.label, 'Run again')
  // its step is elsewhere: an agent has it, it asks you, its pull request has threads, it shipped
  // gone quiet, no pull request: Run, or Run again when an agent had it; with a pull request its step is there
  assert.equal(ticketRowDo(ticket({}), 'stalled')!.label, 'Run')
  assert.equal(ticketRowDo(ticket({ run: { id: 'r', state: 'done' } }), 'stalled')!.label, 'Run again')
  assert.equal(ticketRowDo(ticket({ pr: { repo: 'a/b', number: 1 } }), 'stalled'), undefined)
  for (const g of ['running', 'needs-you', 'tend', 'in-progress', 'shipped', 'handed', 'closed'])
    assert.equal(ticketRowDo(ticket({}), g), undefined, g)
  assert.equal(ticketRowDo(ticket({ busy: true }), 'todo'), undefined)
  assert.equal(ticketRowDo(ticket({ repo: undefined }), 'todo'), undefined)
  assert.equal(ticketRowDo(ticket({ bucket: 'closed' }), 'todo'), undefined)
})
