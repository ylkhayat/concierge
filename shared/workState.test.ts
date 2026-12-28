import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  actionOf,
  GROUPS,
  groupOfState,
  lookOf,
  mostPressing,
  REST_IDS,
  sayStanding,
  STATE_IDS,
  stateOfPr,
  stateOfTicket,
  WORK_STATES,
  wordOf,
  type PrFacts,
} from './workState.ts'

test('every state has a word, a tone, a mark, a group, and an action where there is one to take', () => {
  assert.equal(STATE_IDS.length, 18)
  for (const id of STATE_IDS) {
    const s = WORK_STATES[id]
    assert.ok(s.word && s.tone && s.mark.shape, id)
    assert.ok(GROUPS.includes(s.group), id)
    if ('glyph' in s.mark) assert.ok(s.mark.glyph, id)
  }
  // nothing to press while a publish is under way, or when nothing is left
  assert.deepEqual(
    STATE_IDS.filter((id) => !actionOf(id)),
    ['publishing', 'clear'],
  )
})

test('no two states share a word, and the groups follow one another in the table', () => {
  const words = [...STATE_IDS, ...REST_IDS].map((id) => lookOf(id).word.toLowerCase())
  assert.equal(new Set(words).size, words.length)
  const at = STATE_IDS.map((id) => GROUPS.indexOf(WORK_STATES[id].group))
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
  )
  assert.equal(new Set(at).size, GROUPS.length)
})

test('solid is for what is ready, approved or failed; the publish colour is for publishing alone', () => {
  const solid = STATE_IDS.filter((id) => ['tile', 'triangle', 'disc'].includes(WORK_STATES[id].mark.shape))
  assert.deepEqual(solid, ['publish', 'reviewed', 'ci', 'failed', 'approved'])
  assert.deepEqual(
    STATE_IDS.filter((id) => WORK_STATES[id].tone === 'publish'),
    ['publish'],
  )
  assert.equal(WORK_STATES.rebase.tone, 'wait')
})

const pr = (o: Partial<PrFacts> & { at?: string }): PrFacts => ({
  mine: true,
  status: 'clear',
  ...o,
  flow: o.flow ?? { state: o.at ?? 'x' },
})
const of = (o: Partial<PrFacts> & { at?: string }) => stateOfPr(pr(o)).state

test('a pull request: held work first, then what the agent asks, then red, then the rest', () => {
  assert.equal(of({ status: 'to-publish', at: 'fixed' }), 'publish')
  assert.equal(
    sayStanding(stateOfPr({ ...pr({ status: 'to-publish', at: 'fixed' }), held: { fixes: 2, replies: 3 } })),
    'Ready to publish · 2 fixes · 3 replies',
  )
  // (a tool that failed on it is said beside it, never lost)
  assert.equal(
    sayStanding(stateOfPr(pr({ status: 'to-publish', at: 'tool-failed' }))),
    'Ready to publish · a tool run on it failed',
  )
  assert.equal(of({ status: 'ready', at: 'asks' }), 'asks')
  assert.equal(of({ status: 'failed', at: 'failed' }), 'failed')
  assert.equal(of({ status: 'approved', at: 'tool-failed' }), 'failed')
  assert.equal(of({ status: 'interrupted', at: 'failed' }), 'cut')
  assert.equal(of({ status: 'ci-failed', at: 'ci-failed' }), 'ci')
  assert.equal(of({ status: 'conflict' }), 'rebase')
  assert.equal(of({ status: 'approved' }), 'approved')
  assert.equal(of({ status: 'answered' }), 'reviewers')
  assert.equal(of({ status: 'in-review', at: 'waiting' }), 'reviewers')
  assert.equal(of({ status: 'clear' }), 'clear')
  assert.equal(of({ status: 'closed', closed: true, merged: true }), 'merged')
  assert.equal(of({ status: 'closed', closed: true }), 'closed')
})

test('a pull request at work: which kind of work', () => {
  assert.equal(of({ status: 'preparing', at: 'working', job: { state: 'running' } }), 'working')
  assert.equal(of({ status: 'queued', at: 'working' }), 'queued')
  assert.equal(of({ status: 'posting', at: 'working' }), 'publishing')
  assert.equal(of({ status: 'to-publish', at: 'fixed', lane: 'landing' }), 'publishing')
  const waits = stateOfPr(pr({ status: 'preparing', flow: { state: 'working', waits: 'CI' } }))
  assert.equal(wordOf(waits), 'Waiting for CI')
  assert.equal(wordOf('waiting'), 'Waiting')
})

test('an agent that stopped saying anything in the middle of its turn needs you: it does not read as at work', () => {
  const silent = { key: 'o/r#1', since: '2026-01-10T12:00:00Z', did: 'pnpm test' }
  assert.equal(of({ status: 'preparing', at: 'working', job: { state: 'running' }, silent }), 'silent')
  assert.equal(of({ status: 'posting', at: 'working', silent }), 'silent')
  assert.equal(sayStanding(stateOfTicket({ bucket: 'in-progress', busy: true, silent }, 'running')), 'Not responding')
  assert.equal(groupOfState('silent'), 'Needs you')
})

test("a pull request: threads on yours, a review on someone else's", () => {
  assert.equal(sayStanding(stateOfPr(pr({ status: 'new', awaiting: 3 }))), 'Threads to answer · 3')
  assert.equal(sayStanding(stateOfPr(pr({ status: 'ci-failed', awaiting: 1 }))), 'CI failing · 1 thread to answer')
  assert.equal(of({ mine: false, status: 'new' }), 'toreview')
  assert.equal(of({ mine: false, status: 'new', headSha: 'a', job: { state: 'cancelled', headSha: 'a' } }), 'stopped')
  // pushed to since: asked of you again
  assert.equal(of({ mine: false, status: 'new', headSha: 'b', job: { state: 'cancelled', headSha: 'a' } }), 'toreview')
  assert.equal(of({ mine: false, status: 'ready' }), 'reviewed')
  assert.equal(of({ mine: false, status: 'reviewed' }), 'seen')
})

test('a ticket: the same names for the same things', () => {
  const at = (group: string, t: object = {}) => sayStanding(stateOfTicket({ bucket: group, ...t }, group))
  assert.equal(at('running', { busy: true }), 'Working')
  assert.equal(at('todo', { queued: { why: '2 ahead' } }), 'Queued · 2 ahead')
  assert.equal(at('needs-you'), 'Asks you')
  assert.equal(at('tend', { pr: { ci: 'failure', openThreads: 2 } }), 'CI failing · 2 threads to answer')
  assert.equal(at('tend', { pr: { ci: 'success', openThreads: 2 } }), 'Threads to answer · 2')
  assert.equal(at('failed', { run: { state: 'failed' } }), 'Failed')
  assert.equal(at('failed', { run: { state: 'interrupted' } }), 'Interrupted')
  assert.equal(at('shipped'), 'With reviewers')
  assert.equal(at('todo'), 'Not started')
  assert.equal(at('todo', { run: { state: 'cancelled' } }), 'Stopped')
  assert.equal(at('closed'), 'Done')
})

test('the most pressing of several is the first in the table', () => {
  assert.equal(mostPressing(['clear', 'ci', 'working']), 'ci')
  assert.equal(mostPressing(['ci', 'publish']), 'publish')
  assert.equal(mostPressing([]), undefined)
  assert.equal(groupOfState('ci'), 'Failing')
  assert.equal(groupOfState('merged'), undefined)
})
