import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pastOf, PAST_MAX, type PastRun } from './agentHistory.ts'
import type { Kept } from './assistant.ts'
import type { RunRecord } from './runRecord.ts'

const titles = {
  pr: (id: string) => (id === 'acme/app#102' ? 'fix(billing): paused seat' : undefined),
  ticket: () => 'Export the invoices',
}
const run = (o: Partial<PastRun>): PastRun => ({
  entity: 'job',
  id: 'acme/app#102',
  run: 'r1',
  to: 'done',
  at: '2026-12-20T10:10:00.000Z',
  ...o,
})
const rec = (o: Partial<RunRecord>): RunRecord => ({
  id: 'job:acme/app#102:r1',
  task: 'Revise',
  work: 'pr:acme/app#102',
  title: 'As it was called then',
  provider: 'claude',
  at: '2026-12-20T10:00:00.000Z',
  endedAt: '2026-12-20T10:10:00.000Z',
  ended: 'done',
  ...o,
})

test('a line per run that ended, the newest first: its record’s, or the event log’s for one with none', () => {
  const p = pastOf(
    [
      rec({ costUsd: 0.57, left: { fixes: 2 } }),
      rec({ id: 'open', endedAt: undefined, ended: undefined }), // still at work: Now has it
      rec({ id: 'run:x', task: 'Plan', work: 'plan:p1', title: 'Exports', endedAt: '2026-12-22T09:00:00.000Z' }),
      rec({
        id: 'run:y',
        task: 'Explain',
        work: undefined,
        title: 'Mapping apps',
        endedAt: '2026-12-19T09:00:00.000Z',
      }),
    ],
    [
      run({ kind: 'revise' }), // the one that has its record: said once
      run({
        entity: 'exec',
        id: 'AC-200 → AC-201',
        run: 'x1',
        to: 'failed',
        at: '2026-12-21T09:00:00.000Z',
        startedAt: '2026-12-21T08:50:00.000Z',
        error: 'pnpm test failed',
        skills: ['ship'],
      }),
      run({ run: 'r2', to: 'running' }),
      run({ entity: 'op', run: 'o1' }), // a tool run on a PR is no agent
    ],
    [],
    { ...titles, now: (id) => (id === 'acme/app#102' ? 'publish' : undefined) },
  )
  assert.deepEqual(
    p.map((x) => [x.kind, x.id, x.ref, x.task, x.ended, x.record]),
    [
      ['plan', 'p1', 'Plan', 'Plan', 'done', true],
      ['ticket', 'AC-200', 'AC-200, AC-201', 'Ship', 'failed', undefined],
      ['pr', 'acme/app#102', '#102', 'Revise', 'done', true],
      ['other', 'run:y', '', 'Explain', 'done', true],
    ],
  )
  assert.deepEqual([p[1].error, p[1].ms, p[1].skills], ['pnpm test failed', 600_000, ['ship']])
  // (its title and how it stands are the pull request's as they are now, not as they were)
  assert.deepEqual(
    [p[2].title, p[2].now, p[2].left, p[2].costUsd],
    ['fix(billing): paused seat', 'publish', { fixes: 2 }, 0.57],
  )
})

test('the guide’s kept answers are lines too, each with its tour to walk again', () => {
  const kept: Kept[] = [
    {
      id: 'k1',
      at: Date.parse('2026-12-22T08:00:00.000Z'),
      repo: 'acme/app',
      q: 'Where is billing?',
      answer: 'In server/billing.ts',
      tour: [{ at: 'server', say: 'Here' }],
      usd: 0,
    },
  ]
  const [g, r] = pastOf([], [run({})], kept, titles)
  assert.deepEqual(
    [g.kind, g.id, g.title, g.task, g.repo, g.tour, g.costUsd],
    ['guide', 'k1', 'Where is billing?', 'Tour', 'acme/app', 1, undefined],
  )
  assert.equal(r.kind, 'pr')
})

test('never more than the cap', () => {
  const many = Array.from({ length: PAST_MAX + 20 }, (_, i) =>
    run({ run: `r${i}`, at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() }),
  )
  assert.equal(pastOf([], many, [], titles).length, PAST_MAX)
})
