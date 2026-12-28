import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Journey } from '../../../shared/frontDesk.ts'
import {
  spanOf,
  domainOf,
  feedOf,
  findRows,
  gaugeOf,
  NEED_ROWS,
  phaseOf,
  pulseOf,
  restOf,
  rowsOf,
  summaryOf,
  taskOf,
} from './agentRows.ts'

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

test('a hundred agents take the room of four: the few that need you, a count of the others, the rest as two numbers', () => {
  const ledger = Array.from({ length: 100 }, (_, i) =>
    j({
      key: `pr:a#${i}`,
      since: `2026-01-01T10:${String(i % 60).padStart(2, '0')}:00Z`,
      state: i % 10 === 0 ? 'asks' : i % 25 === 3 ? 'queued' : 'running',
    }),
  )
  const s = summaryOf(rowsOf(ledger))
  assert.equal(s.need.length, NEED_ROWS)
  assert.equal(s.needs, 10)
  assert.equal(s.more, 7)
  assert.equal(s.queued, 4)
  assert.equal(s.working, 86)
  assert.equal(restOf(s), '86 running · 4 queued')
  assert.ok(s.need.every((r) => r.phase === 'asks'))
  // nobody needs you: no rows at all, only the counts
  const calm = summaryOf(rowsOf(ledger.map((x) => ({ ...x, state: 'running' as const }))))
  assert.deepEqual([calm.need.length, calm.more, calm.needs], [0, 0, 0])
  assert.equal(restOf(calm), '100 running')
  assert.equal(restOf(summaryOf([])), undefined)
})

test('one line says it all: who needs you, then the rest', () => {
  const one = rowsOf([j({ key: 'pr:a#1', state: 'asks' }), j({ key: 'pr:a#2' })])
  assert.equal(pulseOf(summaryOf(one)), '1 agent asks · 1 running')
  assert.equal(pulseOf(summaryOf(rowsOf([j({ key: 'pr:a#2' })]))), '1 agent running')
  assert.equal(pulseOf(summaryOf([])), undefined)
  assert.equal(pulseOf(summaryOf(one), 2), '2 held · 1 agent asks · 1 running')
  assert.equal(pulseOf(summaryOf([]), 1), '1 held')
})

test('typing keeps the rows that have every word, in the task, the domain or what it is doing', () => {
  const rows = rowsOf([
    j({ key: 'pr:a#1', title: 'Pause a seat', domain: 'Seats', doing: 'Running tests' }),
    j({ key: 'pr:a#2', title: 'Proration path', domain: 'Billing' }),
    j({ key: 'pr:a#3', title: 'Billing emails', domain: 'Emails', state: 'asks' }),
  ])
  const keys = (q: string) => findRows(rows, q).map((r) => r.key)
  assert.deepEqual(keys(''), ['pr:a#3', 'pr:a#1', 'pr:a#2'])
  assert.deepEqual(keys('billing'), ['pr:a#3', 'pr:a#2'])
  assert.deepEqual(keys('BILLING path'), ['pr:a#2'])
  assert.deepEqual(keys('tests'), ['pr:a#1'])
  assert.deepEqual(keys('waiting'), ['pr:a#3'])
  assert.deepEqual(keys('nothing here'), [])
})

test('the feed an agent writes to: a pull request by its id, anything else by its run', () => {
  assert.equal(feedOf(j({ key: 'pr:acme/app#110' })), 'acme/app#110')
  assert.equal(feedOf(j({ key: 'ticket:AC-200', kind: 'ticket', run: 'exec:run-200' })), 'exec:run-200')
  assert.equal(feedOf(j({ key: 'ticket:AC-200', kind: 'ticket', run: undefined })), 'ticket:AC-200')
})

test('what an agent is doing, as counts: its job, the round, the skill it follows, its steps and its plan', () => {
  const feed = [
    { kind: 'section', text: 'Review', earlier: 40 },
    { kind: 'tool', tool: 'Skill', text: 'review-pr' },
    { kind: 'tool', tool: 'Read', text: 'a.ts' },
    { kind: 'result', text: 'done' },
    { kind: 'section', text: 'Revise' },
    { kind: 'tool', tool: 'Skill', text: '/drive-stack now' },
    { kind: 'event', text: 'Loaded the company skill house-style', skill: 'house-style' },
    { kind: 'tool', tool: 'Edit', text: 'a.ts' },
    { kind: 'tool', tool: 'Bash', text: 'pnpm test' },
    { kind: 'denied', text: 'git push' },
    { kind: 'you', text: 'keep the flag' },
    {
      kind: 'tool',
      tool: 'TodoWrite',
      text: 'Plan',
      todos: [
        { text: 'Read', state: 'completed' },
        { text: 'Fix', state: 'in_progress' },
        { text: 'Test', state: 'pending' },
      ],
    },
  ]
  const g = gaugeOf(feed)
  assert.deepEqual(
    {
      job: g.job,
      rounds: g.rounds,
      more: g.more,
      skill: g.skill,
      steps: g.steps,
      refused: g.refused,
      steers: g.steers,
    },
    { job: 'Revise', rounds: 2, more: true, skill: 'house-style', steps: 2, refused: 1, steers: 1 },
  )
  assert.deepEqual(g.plan, { done: 1, of: 3, on: 'Fix' })
  assert.deepEqual(g.skills.map((x) => x.name).sort(), ['drive-stack', 'house-style', 'review-pr'])
  // no skill this round: it works on its own; a feed with no heading is one round; an empty one is none
  assert.equal(
    gaugeOf([...feed, { kind: 'section', text: 'Revise' }, { kind: 'tool', tool: 'Read', text: 'x' }]).skill,
    undefined,
  )
  assert.equal(gaugeOf([{ kind: 'tool', tool: 'Read', text: 'x' }]).rounds, 1)
  assert.equal(gaugeOf([]).rounds, 0)
})

test('the time beside an agent says what it measures: a waiting agent waits, it does not run', () => {
  assert.equal(spanOf('asks', (6 * 60 + 25) * 60_000), 'waiting for you 6h 25m')
  assert.equal(spanOf('working', 12 * 60_000), 'working 12m')
  assert.equal(spanOf('queued', 26 * 3_600_000), 'queued 1d 2h')
  assert.equal(spanOf('working', 20_000), 'just started')
  assert.equal(spanOf('asks', 0), 'waiting for you, just now')
  assert.equal(spanOf('gone', 60_000), '')
})
