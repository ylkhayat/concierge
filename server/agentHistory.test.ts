import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moreOf, pastOf, PAST_MAX, SAID_MAX, type PastRun } from './agentHistory.ts'
import type { Kept } from './assistant.ts'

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

test('a line per run that ended, the newest first, with what it was and how it went', () => {
  const p = pastOf(
    [
      run({ kind: 'revise', startedAt: '2026-12-20T10:00:00.000Z', costUsd: 0.57, skills: ['revise-pr'], steers: 2 }),
      run({
        entity: 'exec',
        id: 'AC-200 → AC-201',
        run: 'x1',
        to: 'failed',
        at: '2026-12-21T09:00:00.000Z',
        error: 'pnpm test failed',
      }),
      run({ run: 'r2', to: 'running' }), // still at work: the list above has it
      run({ entity: 'op', run: 'o1' }), // a tool run on a PR is no agent
      run({ entity: 'base', id: 'acme/app', run: 'b1' }),
    ],
    [],
    titles,
  )
  assert.deepEqual(
    p.map((x) => [x.kind, x.id, x.ref, x.what, x.ended]),
    [
      ['ticket', 'AC-200', 'AC-200, AC-201', 'implement', 'failed'],
      ['pr', 'acme/app#102', '#102', 'revise', 'done'],
    ],
  )
  assert.equal(p[0].error, 'pnpm test failed')
  assert.deepEqual(
    [p[1].title, p[1].ms, p[1].costUsd, p[1].skills, p[1].steers],
    ['fix(billing): paused seat', 600_000, 0.57, ['revise-pr'], 2],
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
  const [g, r] = pastOf([run({})], kept, titles)
  assert.deepEqual(
    [g.kind, g.id, g.title, g.repo, g.tour, g.costUsd],
    ['guide', 'k1', 'Where is billing?', 'acme/app', 1, undefined],
  )
  assert.equal(r.kind, 'pr')
})

test('never more than the cap', () => {
  const many = Array.from({ length: PAST_MAX + 20 }, (_, i) =>
    run({ run: `r${i}`, at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() }),
  )
  assert.equal(pastOf(many, [], titles).length, PAST_MAX)
})

test('what a past run left is said compactly: its last words, its directions by title, its commands by how they ended', () => {
  const m = moreOf({
    summary: `  ${'word '.repeat(200)}`,
    directions: [{ title: 'Publish the fix', recommended: true }, { title: 'Split it in two' }],
    tasks: [
      { cmd: 'pnpm test --filter billing\n# all of it', kind: 'shell', endedAt: 'x' },
      { cmd: 'pnpm dev', kind: 'detached' },
      { cmd: 'pnpm e2e', kind: 'shell', stoppedAt: 'x', endedAt: 'y' },
      { cmd: 'a helper', kind: 'agent' },
      { cmd: 'under a helper', kind: 'shell', parent: 't1' },
    ],
  })!
  assert.ok(m.said!.length <= SAID_MAX + 1 && m.said!.endsWith('…') && !m.said!.startsWith(' '))
  assert.deepEqual(m.offered, [{ title: 'Publish the fix', pick: true }, { title: 'Split it in two' }])
  assert.deepEqual(m.commands, [
    { cmd: 'pnpm test --filter billing', ended: 'ended' },
    { cmd: 'pnpm dev', ended: 'running' },
    { cmd: 'pnpm e2e', ended: 'stopped' },
  ])
  assert.equal(moreOf({}), undefined)
})

test('a past run carries what the state still holds of it, and nothing when it holds none', () => {
  const runs = [
    { entity: 'job', id: 'acme/app#102', run: 'r1', to: 'done', at: '2026-01-02T10:00:00Z' },
    { entity: 'job', id: 'acme/app#103', run: 'r2', to: 'done', at: '2026-01-02T09:00:00Z' },
  ]
  const out = pastOf(runs, [], {
    pr: () => 'A title',
    ticket: () => undefined,
    more: (r) => (r.run === 'r1' ? { said: 'Done.', offered: [{ title: 'Publish' }] } : undefined),
  })
  assert.deepEqual([out[0].said, out[0].offered, out[1].said], ['Done.', [{ title: 'Publish' }], undefined])
})
