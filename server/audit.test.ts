import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askedOnce } from './planOps.ts'
import { audit, type Facts } from './audit.ts'

const facts = (o: Partial<Facts>): Facts => ({
  goes: {},
  watches: {},
  replies: {},
  holder: () => ({ state: 'done' }),
  running: () => false,
  sides: [],
  ...o,
})
const go = (steps: any[]) => ({ id: 'g', dir: 'd', at: '2026-01-01T00:00:00Z', results: [], steps })

test('a clean state has no findings', () => {
  assert.deepEqual(
    audit(
      facts({
        goes: {
          a: go([
            { i: 0, act: 'job', text: 'x', state: 'running', watch: 'w1' },
            { i: 1, act: 'agent', text: 'y', state: 'sent' },
          ]) as any,
        },
        watches: { w1: { id: 'w1', key: 'a', check: 'true', group: 'g' } as any },
      }),
    ),
    [],
  )
})

test('a step going with nothing behind it is found, with its fix', () => {
  const f = audit(
    facts({
      goes: {
        a: go([
          { i: 0, act: 'job', text: 'eval', state: 'running', watch: 'gone' },
          { i: 1, act: 'side', text: 'q', state: 'running', run: 'r1' },
          { i: 2, act: 'action', text: 'z', state: 'running', op: 'o1' },
        ]) as any,
      },
      running: (id) => id === 'o1',
    }),
  )
  assert.deepEqual(
    f.map((x) => [x.rule, x.fix]),
    [
      ['stuck-step', { kind: 'fail-step', go: 'a', step: 0 }],
      ['stuck-step', { kind: 'fail-step', go: 'a', step: 1 }],
    ],
  )
})

test('a watch for a closed PR, a gone run or a stopped one is an orphan; a plain watch of a finished run is not', () => {
  const holder = (k: string) =>
    k === 'closed'
      ? { state: 'done', closed: true }
      : k === 'gone'
        ? undefined
        : k === 'stopped'
          ? { state: 'cancelled' }
          : { state: 'done' }
  const w = (id: string, key: string, group?: string) => ({ id, key, check: 'c', ...(group && { group }) }) as any
  const f = audit(
    facts({
      holder,
      watches: { a: w('a', 'closed'), b: w('b', 'gone'), c: w('c', 'stopped', 'g'), d: w('d', 'ok', 'g') },
    }),
  )
  assert.deepEqual(
    f.map((x) => x.fix),
    [
      { kind: 'end-watch', watch: 'a' },
      { kind: 'end-watch', watch: 'b' },
      { kind: 'end-watch', watch: 'c' },
    ],
  )
})

test('two replies of ours on one thread within the hour are reported; a later round is not', () => {
  const r = (id: string, comment: number, endedAt: string) =>
    ({ id, pr: 'o/r#1', comment, body: 'b', at: endedAt, endedAt, state: 'posted' }) as any
  const f = audit(
    facts({
      replies: {
        a: r('a', 5, '2026-01-01T10:00:00Z'),
        b: r('b', 5, '2026-01-01T10:05:00Z'),
        c: r('c', 6, '2026-01-01T10:00:00Z'),
        d: r('d', 6, '2026-01-02T10:00:00Z'),
      },
    }),
    Date.parse('2026-01-02T12:00:00Z'),
  )
  assert.deepEqual(
    f.map((x) => x.rule),
    ['double-reply'],
  )
})

test('drafts held for a closed PR and a side quest of a stopped run are found', () => {
  const f = audit(
    facts({
      holder: (k) =>
        k === 'o/r#2' ? { state: 'done', closed: true } : k === 'exec:p' ? { state: 'cancelled' } : { state: 'done' },
      replies: { a: { id: 'a', pr: 'o/r#2', body: 'b', at: '1', state: 'draft' } as any },
      sides: [{ id: 's', parent: 'exec:p', state: 'running' }],
    }),
  )
  assert.deepEqual(f.map((x) => x.rule).sort(), ['draft-on-closed', 'orphan-side'])
})

test('a CI watch that has seen no checks for a long time is named', async () => {
  const { audit } = await import('./audit.ts')
  const now = Date.parse('2026-12-09T12:00:00Z')
  const w: any = {
    id: 'w1',
    key: 'o/r#1',
    repo: 'o/r',
    check: 'until CI is green on #1',
    then: 'x',
    every: 60,
    until: '2026-12-10T00:00:00Z',
    at: '2026-12-09T11:00:00Z',
    out: 'no checks on #1 yet',
    cond: { kind: 'ci-green', pr: 1, since: '2026-12-09T11:30:00Z' },
  }
  const f = {
    goes: {},
    watches: { w1: w },
    replies: {},
    holder: () => ({ state: 'done' }),
    running: () => false,
    sides: [],
  }
  assert.deepEqual(
    audit(f, now).map((x) => x.rule),
    ['silent-ci'],
  )
  assert.deepEqual(
    audit(f, Date.parse('2026-12-09T11:40:00Z')).map((x) => x.rule),
    [],
  )
})

test('a Work with two runs at once is named, on the first of them; one run, or ended ones, are not', () => {
  const t = { key: 'exec:t1', member: 'ticket:AB-1', state: 'running' as const, at: '2026-01-01T10:00:00Z' }
  const p = { key: 'o/r#12', member: 'pr:o/r#12', state: 'running' as const, at: '2026-01-01T11:00:00Z' }
  const found = audit(
    facts({
      works: [
        [{ ...p, key: 'o/r#11', member: 'pr:o/r#11', state: 'done' }, t, p],
        [{ ...t, key: 'exec:t2', member: 'ticket:AB-2' }],
      ],
    }),
  )
  assert.deepEqual(
    found.map((x) => [x.rule, x.key, x.fix]),
    [['two-drivers', 'exec:t1', undefined]],
  )
  assert.match(found[0].what, /AB-1 and #12/)
  assert.match(
    audit(facts({ works: [[p, { ...t, key: 'exec:k', member: 'pr:o/r#12', stack: true }]] }))[0].what,
    /#12 and the stack's run/,
  )
  assert.deepEqual(audit(facts({ works: [[t, { ...p, state: 'done' }], []] })), [])
})

test('a plan shown as working with no planner behind it is found, with the way to run it again; one at work is left', () => {
  const f = audit(
    facts({
      plans: [
        { id: 'p1', title: 'Seats', working: false },
        { id: 'p2', title: 'Calls', working: true },
      ],
    }),
  )
  assert.deepEqual(
    f.map((x) => [x.rule, x.key, x.fix]),
    [['stuck-plan', 'plan:p1', { kind: 'resume-plan', plan: 'p1' }]],
  )
})

test('a question that waits for you twice is asked once, as it was asked last', () => {
  const asked = [
    { id: 'p1', title: 'Seats', questions: ['Which first?', 'Who pays?', 'Which first?'] },
    { id: 'p2', title: 'Calls', questions: ['Which first?'] },
  ]
  assert.deepEqual(
    audit(facts({ asked })).map((x) => [x.rule, x.key, x.fix]),
    [['asked-twice', 'plan:p1', { kind: 'ask-once', plan: 'p1' }]],
  )
  const ask = (q: string, pick: number) => ({ q, options: ['a', 'b'], pick })
  assert.deepEqual(askedOnce([ask('Which first?', 0), ask('Who pays?', 0), ask('Which first?', 1)]), [
    ask('Who pays?', 0),
    ask('Which first?', 1),
  ])
})

test('a run that shows as running with nothing behind it is picked up, once that has lasted', () => {
  const f = audit(
    facts({
      runs: [
        { key: 'o/r#1', bareMs: 0 }, // its process is there
        { key: 'o/r#2', bareMs: 30_000 }, // between two steps of its start
        { key: 'exec:e1', bareMs: 10 * 60_000 },
      ],
    }),
  )
  assert.deepEqual(
    f.map((x) => [x.rule, x.key, x.fix]),
    [['run-no-process', 'exec:e1', { kind: 'pick-up', run: 'exec:e1' }]],
  )
})

test('a run that failed, asks or is silent, and is under no heading of the Inbox, is a fault; one that is listed is not', () => {
  const f = audit(
    facts({
      trouble: [
        { key: 'acme/app#1', work: '#1', how: 'failed', group: 'Failing' },
        { key: 'acme/app#2', work: '#2', how: 'silent' },
        { key: 'exec:r1', work: 'AC-1', how: 'failed' },
        { key: 'exec:r2', work: 'AC-2', how: 'asks' },
        { key: 'exec:r3', work: 'AC-3', how: 'failed', group: 'With reviewers' },
        { key: 'acme/app#4', work: '#4', how: 'failed', group: 'Ready to publish' },
      ],
    }),
  )
  assert.deepEqual(
    f.map((x) => [x.rule, x.key, x.fix]),
    [
      ['unseen-trouble', 'acme/app#2', undefined],
      ['unseen-trouble', 'exec:r1', undefined],
      ['unseen-trouble', 'exec:r2', undefined],
      ['unseen-trouble', 'exec:r3', undefined],
    ],
  )
})

test('a stack agent that waits for helpers nobody started is let go on', () => {
  const none = { goes: {}, watches: {}, replies: {}, holder: () => undefined, running: () => false, sides: [] }
  assert.deepEqual(
    audit({ ...none, unhelped: [{ id: 'r1' }] }).map((f) => [f.rule, f.key, f.fix]),
    [['lost-helpers', 'exec:r1', { kind: 'drop-helpers', run: 'r1' }]],
  )
})
