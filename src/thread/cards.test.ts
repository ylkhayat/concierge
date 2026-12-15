import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CardView } from '../../server/discussions.ts'
import { pairAction, tileOf } from './cards.ts'

const base: CardView = {
  target: 'pr:o/r#1',
  topic: 'intent',
  messages: [],
  stage: 'open',
  status: '',
  summary: '',
  costUsd: 0,
}
const brief = {
  version: 'v',
  status: 'Decided; 2 open',
  short: 's',
  long: '',
  at: 'T',
  view: {
    status: 'Decided; 2 open',
    problem: 'p',
    chosen: { label: '', why: '' },
    setAside: [],
    watch: [],
    sources: [],
  },
}

test('a tile is in one of five states', () => {
  assert.deepEqual(tileOf(undefined), { state: 'unwritten', text: 'Not written yet' })
  assert.deepEqual(tileOf(base), { state: 'unwritten', text: 'Not written yet' })
  assert.deepEqual(tileOf({ ...base, brief }), { state: 'ready', text: 'Decided; 2 open' })
  assert.deepEqual(tileOf({ ...base, brief, stale: true, staleWhy: 'push' }), {
    state: 'stale',
    text: 'Decided; 2 open',
    mark: 'out of date',
    why: 'It is from before the last push.',
  })
  assert.deepEqual(tileOf({ ...base, busy: true, phase: 'refreshing' }), {
    state: 'writing',
    text: 'Writing…',
    mark: 'writing',
  })
  assert.deepEqual(tileOf({ ...base, error: "The card couldn't be written: no budget", failed: 'card' }), {
    state: 'failed',
    text: 'Couldn’t be written',
    why: "The card couldn't be written: no budget",
  })
})

test('a card being written says its first words as they come; one written again keeps what it said', () => {
  assert.equal(tileOf({ ...base, busy: true, phase: 'refreshing', draft: { status: 'Decided' } }).text, 'Decided')
  assert.equal(tileOf({ ...base, brief, stale: true, busy: true, phase: 'refreshing' }).text, 'Decided; 2 open')
  assert.equal(
    tileOf({ ...base, brief, busy: true, phase: 'refreshing', error: 'an earlier failure' }).state,
    'writing',
  )
})

test('a failure shows on the tile, with the card it had; a question that failed does not (the chat says it)', () => {
  assert.deepEqual(tileOf({ ...base, brief, stale: true, error: 'it stopped (1)', failed: 'card' }), {
    state: 'failed',
    text: 'Decided; 2 open',
    mark: 'update failed',
    why: 'it stopped (1)',
  })
  assert.equal(
    tileOf({ ...base, brief, error: "The agent's answer couldn't be read", failed: 'answer' }).state,
    'ready',
  )
  assert.equal(tileOf({ ...base, brief, error: 'from a machine before failed was said' }).state, 'failed')
})

test('a question being answered, or Explain being written, is not a state of the card', () => {
  assert.equal(tileOf({ ...base, brief, busy: true, phase: 'answering' }).state, 'ready')
  assert.equal(tileOf({ ...base, brief, busy: true, phase: 'reading' }).state, 'ready')
  assert.equal(
    tileOf({ ...base, busy: true, phase: 'reading', messages: [{ who: 'you', text: 'q', at: 'T' }] }).state,
    'unwritten',
  )
})

test('one button for the pair: write, refresh, try again or start over; none while one is being written', () => {
  const ready = { ...base, brief },
    stale = { ...ready, stale: true },
    failed = { ...base, error: 'x', failed: 'card' as const },
    writing = { ...base, busy: true, phase: 'refreshing' as const }
  assert.equal(pairAction(base, base), 'write')
  assert.equal(pairAction(undefined, undefined), 'write')
  assert.equal(pairAction(ready, base), 'refresh')
  assert.equal(pairAction(ready, stale), 'refresh')
  assert.equal(pairAction(failed, ready), 'retry')
  assert.equal(pairAction(ready, ready), 'over')
  assert.equal(pairAction(writing, failed), undefined)
})
