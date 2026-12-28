// How an agent stands, and which runs are agents: a helper under its run is not one more.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentSection, agentsIn, workOf, type AgentRun } from './agents.ts'

const run = (more: Partial<AgentRun> = {}): AgentRun => ({
  key: 'acme/app#1',
  kind: 'pr',
  id: 'acme/app#1',
  label: '#1 Pause a seat',
  state: 'running',
  tasks: 0,
  ...more,
})

test('a run is stuck when it asked, failed, lost its job or says nothing; else where its run is', () => {
  assert.equal(agentSection(run(), false), 'working')
  assert.equal(agentSection(run(), true), 'stuck')
  assert.equal(agentSection(run({ quiet: { since: 'x' } }), false), 'stuck')
  assert.equal(agentSection(run({ state: 'done', watches: [{ run: 'pnpm eval', error: 'no space' }] }), false), 'stuck')
  assert.equal(agentSection(run({ state: 'queued' }), false), 'queued')
  assert.equal(agentSection(run({ state: 'done', watches: [{}] }), false), 'waiting')
  assert.equal(agentSection(run({ state: 'done', tasks: 1 }), false), 'waiting')
  assert.equal(agentSection(run({ state: 'done' }), false), 'finished')
})

test('a run that works for another is not an agent of its own while that one is listed', () => {
  const main = run(),
    side = run({ key: 'exec:side', parent: main.key })
  assert.deepEqual(agentsIn([main, side]), [main])
  assert.deepEqual(agentsIn([side]), [side])
})

test('the work of a run, by the Inbox’s keys', () => {
  assert.deepEqual(workOf(run()), ['pr:acme/app#1'])
  assert.deepEqual(workOf(run({ kind: 'exec', id: 'AC-1', label: 'AC-1, AC-2: Export' })), [
    'ticket:AC-1',
    'ticket:AC-2',
  ])
  assert.deepEqual(workOf(run({ kind: 'exec', id: 'AC-1', label: 'Export' })), ['ticket:AC-1'])
  assert.deepEqual(workOf(run({ kind: 'plan', id: 'p1' })), [])
})
