import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Journey } from '../../../shared/frontDesk.ts'
import { domainOf, phaseOf, rowsOf, taskOf } from './agentRows.ts'

const j = (o: Partial<Journey> & Pick<Journey, 'key'>): Journey => ({
  kind: 'pr',
  id: o.key.replace(/^\w+:/, ''),
  label: 'PR',
  state: 'running',
  run: 'r',
  ...o,
})

test('a row is a domain and a task: no number in either when the server names them', () => {
  const a = j({ key: 'pr:acme/app#110', label: 'PR #110', title: 'Pause a seat (PR #110)', domain: 'Seats' })
  assert.equal(domainOf(a), 'Seats')
  assert.equal(taskOf(a), 'Pause a seat')
  assert.equal(taskOf(j({ key: 'ticket:AC-200', label: 'AC-200', title: 'Billing emails (AC-200)' })), 'Billing emails')
  assert.equal(taskOf(j({ key: 'pr:x#1', title: 'Fix the retry (twice)' })), 'Fix the retry (twice)')
})

test('with no domain from the server: the repository of a pull request, the team of a ticket', () => {
  assert.equal(domainOf(j({ key: 'pr:acme/app#110' })), 'app')
  assert.equal(domainOf(j({ key: 'ticket:AC-200', kind: 'ticket' })), 'AC')
  assert.equal(domainOf(j({ key: 'stack:acme/app#103', kind: 'stack' })), 'app')
  assert.equal(domainOf(j({ key: 'pr:acme/app#110', domain: '  ' })), 'app')
})

test('with no title: the label, so a row is never empty', () => {
  assert.equal(taskOf(j({ key: 'pr:acme/app#110', label: 'PR #110' })), 'PR #110')
})

test('the ones that need you are first; the rest in the order they came; no agent, no row', () => {
  const rows = rowsOf([
    j({ key: 'pr:a#1', since: '2026-01-01T10:00:00Z' }),
    j({ key: 'pr:a#2', since: '2026-01-01T09:00:00Z', state: 'queued' }),
    j({ key: 'pr:a#3', since: '2026-01-01T11:00:00Z', state: 'asks' }),
    j({ key: 'pr:a#4', state: 'idle', run: undefined }),
    j({ key: 'pr:a#5', state: 'idle' }),
  ])
  assert.deepEqual(
    rows.map((r) => r.key),
    ['pr:a#3', 'pr:a#2', 'pr:a#1'],
  )
  assert.deepEqual(
    rows.map((r) => r.words),
    ['waiting for you', 'waiting for a machine', 'working'],
  )
  assert.equal(phaseOf({ state: 'idle' }), 'gone')
})
