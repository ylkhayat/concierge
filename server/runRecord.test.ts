import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FULL,
  heardOf,
  jobsOf,
  jobTask,
  execTask,
  KEEP_DAYS,
  KEEP_LOOSE,
  KEEP_MAX,
  latestOf,
  offeredOf,
  onwardOf,
  showed,
  summaryFor,
  tookWay,
  trimRuns,
  windowOf,
  type RunRecord,
  type Runs,
} from './runRecord.ts'

const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const rec = (o: Partial<RunRecord> = {}): RunRecord => ({
  id: 'job:acme/app#1:a',
  key: 'acme/app#1',
  work: 'pr:acme/app#1',
  task: 'Revise',
  title: 'A title',
  provider: 'claude',
  at: '2026-12-20T10:00:00.000Z',
  endedAt: '2026-12-20T10:10:00.000Z',
  ended: 'done',
  session: 's1',
  ...o,
})
const many = (n: number, o: (i: number) => Partial<RunRecord>): Runs =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`r${i}`, rec({ id: `r${i}`, ...o(i) })]))

test('the bound: a month, the newest few hundred, fewer of those for no work; an open run is never dropped', () => {
  const at = (min: number) => new Date(NOW - min * 60_000).toISOString()
  const all = many(KEEP_MAX + 5, (i) => ({ endedAt: at(i) }))
  all.open = rec({ id: 'open', endedAt: undefined, at: at(90 * 1440) })
  all.old = rec({ id: 'old', endedAt: at((KEEP_DAYS + 1) * 1440) })
  const gone = trimRuns(all, NOW)
  assert.equal(gone.length, 6)
  assert.ok(all.open && !all.old && all.r0 && !all[`r${KEEP_MAX}`])
  const loose = many(KEEP_LOOSE + 3, (i) => ({ endedAt: at(i), work: undefined }))
  loose.named = rec({ id: 'named', endedAt: at(1000) })
  assert.deepEqual(
    trimRuns(loose, NOW),
    [0, 1, 2].map((i) => `r${KEEP_LOOSE + i}`),
  )
  assert.ok(loose.named)
})

test('its task is said in the words you use for it', () => {
  assert.equal(jobTask({ kind: 'revise' }), 'Revise')
  assert.equal(jobTask({ kind: 'reply', said: 'Fix CI' }), 'Fix CI')
  assert.equal(jobTask({ kind: 'reply', said: 'and rename it' }), 'Follow-up')
  assert.equal(execTask({}), 'Ship')
  assert.equal(execTask({ role: 'stack', label: 'Anything' }), 'Drive stack')
  assert.equal(execTask({ label: 'Create the ADR' }), 'Create the ADR')
})

test('its stream says its conversation, how full it is and what it cost; a helper’s lines say nothing of it', () => {
  assert.deepEqual(heardOf({ type: 'system', subtype: 'init', session_id: 's9' }), { session: 's9' })
  const usage = {
    input_tokens: 10,
    cache_read_input_tokens: 80_000,
    cache_creation_input_tokens: 9_990,
    output_tokens: 5_000,
  }
  const line = { type: 'assistant', message: { model: 'big-1', usage } }
  assert.deepEqual(heardOf(line), { model: 'big-1', context: { used: 95_000 } })
  assert.deepEqual(heardOf({ ...line, parent_tool_use_id: 't1' }), {})
  const result = {
    type: 'result',
    session_id: 's9',
    total_cost_usd: 0.4,
    num_turns: 7,
    result: 'Done.',
    modelUsage: { 'big-1': { contextWindow: 200_000 }, 'small-1': { contextWindow: 100_000 } },
  }
  assert.deepEqual(heardOf(result), { session: 's9', costUsd: 0.4, turns: 7, text: 'Done.' })
  assert.equal(windowOf(result, 'big-1'), 200_000)
  assert.equal(windowOf(result), undefined) // two models and not told which: not known, never guessed
})

test('the way you went is marked on what it offered, and stays when its directions are read again', () => {
  const ds = [
    { title: 'Publish', recommended: true, steps: [] },
    { title: 'Split it', steps: [] },
  ]
  const r = rec({ offered: offeredOf(ds) })
  tookWay(r, 'Split it', 'T')
  assert.deepEqual(offeredOf(ds, r.offered), [
    { title: 'Publish', pick: true },
    { title: 'Split it', took: 'T' },
  ])
  tookWay(r, 'Update the branch', 'T2') // one Concierge offered beside its own
  assert.deepEqual(r.offered!.at(-1), { title: 'Update the branch', took: 'T2' })
})

test('its jobs: its own commands with how long each ran; one that left the list stays as it was last seen', () => {
  const t = (o: object) =>
    ({ id: 'j1', kind: 'shell', cmd: 'pnpm test\n# all', at: '2026-12-20T10:01:00.000Z', ...o }) as never
  const first = jobsOf([t({}), t({ id: 'h', kind: 'agent' }), t({ id: 'k', parent: 'h' })], '2026-12-20T10:00:00.000Z')
  assert.deepEqual(first, [{ id: 'j1', cmd: 'pnpm test', ended: 'running' }])
  const then = jobsOf([t({ endedAt: '2026-12-20T10:03:00.000Z' })], '2026-12-20T10:00:00.000Z', first)
  assert.deepEqual(then, [{ id: 'j1', cmd: 'pnpm test', ended: 'ended', ms: 120_000 }])
  assert.deepEqual(jobsOf([], '2026-12-20T10:00:00.000Z', then), then)
  assert.equal(jobsOf([t({ at: '2026-12-19T10:00:00.000Z' })], '2026-12-20T10:00:00.000Z'), undefined) // an earlier run's
})

test('what it showed is kept whole, once, a tour to walk again and a picture by its ref', () => {
  const r = rec(),
    tour = [{ at: 'server', say: 'Here' }]
  const x = { tour, visuals: [{ id: 'v', ref: 'abc' }], titles: new Map([['v', 'The queue']]) }
  assert.equal(showed(r, x, 'How does it work?', 'T'), true)
  assert.equal(showed(r, x, 'How does it work?', 'T2'), false) // (its last words come twice)
  assert.deepEqual(r.showed, [
    { kind: 'tour', title: 'How does it work?', at: 'T', steps: tour, visuals: [{ id: 'v', ref: 'abc' }] },
    { kind: 'picture', title: 'The queue', at: 'T', ref: 'abc' },
  ])
  const none = rec()
  assert.equal(showed(none, {}, 'x', 'T'), false)
  assert.equal(none.showed, undefined)
})

test('the one way on: its own conversation while that has room and is there, else a new one', () => {
  const at = (used: number) => ({ context: { used, of: 100 } })
  assert.deepEqual(onwardOf(rec(at(62)), true), { how: 'continue', full: 0.62 })
  assert.deepEqual(onwardOf(rec(at(FULL * 100)), true), { how: 'new', why: 'full', full: 0.9 })
  assert.deepEqual(onwardOf(rec(at(10)), false), { how: 'new', why: 'gone', full: 0.1 })
  assert.deepEqual(onwardOf(rec(), true), { how: 'continue' }) // (a tool that never says how full it is)
  assert.equal(onwardOf(rec({ endedAt: undefined }), true), undefined)
  assert.equal(onwardOf(rec({ work: 'plan:p1', key: 'plan:p1' }), true), undefined)
  const s = summaryFor(
    rec({ asked: { text: 'Fix the seat', by: 'you' }, said: 'Half done.', offered: [{ title: 'Go on', took: 'T' }] }),
  )
  assert.match(s, /It was asked: Fix the seat[\s\S]*Half done\.[\s\S]*- Go on \(taken\)/)
})

test('the latest run of a key', () => {
  const runs = {
    a: rec({ id: 'a' }),
    b: rec({ id: 'b', at: '2026-12-20T11:00:00.000Z' }),
    c: rec({ id: 'c', key: 'x' }),
  }
  assert.equal(latestOf(runs, 'acme/app#1')?.id, 'b')
  assert.equal(latestOf(runs, 'none'), undefined)
})
