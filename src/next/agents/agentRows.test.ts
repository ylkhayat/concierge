import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  arrange,
  elapsed,
  freeLine,
  hintOf,
  keepVanished,
  lineOf,
  machinesOf,
  machineTone,
  placeOf,
  rowsOf,
  noteOf,
  standingOf,
  taskOf,
  sectionsOf,
  summaryOf,
  VANISH_MS,
  type Held,
  type Run,
} from './agentRows.ts'
import { wordOf } from '../../../shared/workState.ts'

const NOW = Date.UTC(2026, 0, 10, 12, 0)
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString()
const run = (key: string, more: Partial<Run> = {}): Run => ({
  key,
  kind: 'pr',
  id: key,
  label: `#${key.split('#')[1]} Title of ${key}`,
  state: 'running',
  since: ago(10),
  tasks: 0,
  ended: 0,
  ...more,
})
const slot = (machine: string, n: number, more: Partial<Held> = {}): Held => ({
  machine,
  repo: 'acme/web',
  slot: n,
  path: `/wt/${machine}/web/${n}`,
  busy: false,
  since: ago(60),
  ...more,
})
const lines = (runs: Run[], slots: Held[] = [], asked: { key: string; rank: string; why: string }[] = []) =>
  arrange(rowsOf(runs, slots, asked)).map((r) => `${r.section}:${r.ref}:${lineOf(r, NOW)}`)

test('sections come in a fixed order, and only the ones with rows are there', () => {
  const runs = [
    run('acme/web#4', { state: 'done', ended: 1 }),
    run('acme/web#3', { state: 'done', watches: [{ check: 'CI on #1', then: 'revise', until: ago(-60) }] }),
    run('acme/web#2', { state: 'queued' }),
    run('acme/web#1'),
    run('acme/web#5', { state: 'done', tasks: 1 }),
  ]
  const s = sectionsOf(arrange(rowsOf(runs, [], [{ key: 'pr:acme/web#4', rank: 'asks', why: 'Asked you a question' }])))
  assert.deepEqual(
    s.map((x) => `${x.id}:${x.count}`),
    ['needs:1', 'working:1', 'waiting:2', 'queued:1'],
  )
})

test('the Inbox joins by PR id and ticket id: a question or a failed run is "Needs you"; an Inbox row of another rank is not', () => {
  const runs = [
    run('acme/web#1', { state: 'done', tasks: 1 }),
    run('acme/web#2', { state: 'done', ended: 1 }),
    { ...run('exec:run-AI-7', { kind: 'exec', id: 'AI-7', label: 'AI-7: Fix emails', state: 'done', ended: 1 }) },
  ]
  const asked = [
    { key: 'pr:acme/web#1', rank: 'asks', why: 'Asked you a question' },
    { key: 'pr:acme/web#2', rank: 'yours', why: 'CI is red' },
    { key: 'ticket:AI-7', rank: 'failed', why: 'Its run failed while implementing' },
  ]
  const rows = arrange(rowsOf(runs, [], asked))
  assert.deepEqual(
    rows.map((r) => `${r.section}:${r.mark}`),
    ['needs:asks', 'needs:failed', 'finished:finished'],
  )
  assert.equal(lineOf(rows[0], NOW), 'Asked you a question')
  assert.equal(lineOf(rows[1], NOW), 'Its run failed while implementing')
})

test('a job with an error needs you, and says which command failed', () => {
  const r = run('acme/web#9', {
    state: 'done',
    watches: [{ check: 'job', then: 'revise', until: ago(-5), run: 'pnpm eval', error: 'no space' }],
  })
  const [row] = arrange(rowsOf([r], []))
  assert.equal(row.section, 'needs')
  assert.equal(row.mark, 'failed')
  assert.equal(lineOf(row, NOW), 'Its job failed: pnpm eval')
})

test('oldest first inside a section: a new agent lands at the end', () => {
  const got = arrange(
    rowsOf(
      [
        run('acme/web#3', { since: ago(1) }),
        run('acme/web#1', { since: ago(50) }),
        run('acme/web#2', { since: ago(20) }),
      ],
      [],
    ),
  ).map((r) => r.ref)
  assert.deepEqual(got, ['#1', '#2', '#3'])
})

test('the sentence under a row, for each state', () => {
  const slots = [slot('macbookpro', 1, { busy: true, run: 'acme/web#1' })]
  const got = lines(
    [
      run('acme/web#1', { machine: 'macbookpro', helpers: 1, tasks: 1, doing: 'Reviewing' }),
      run('acme/web#2', { state: 'queued' }),
      run('acme/web#3', { state: 'done', watches: [{ check: 'CI on #1', then: 'revise', until: ago(-60) }] }),
      run('acme/web#4', { state: 'done', tasks: 1 }),
      run('acme/web#5', { state: 'done', tasks: 3 }),
      run('acme/web#6', { state: 'done', ended: 1, since: ago(180) }),
      run('acme/web#7', {
        state: 'done',
        watches: [{ check: 'x', then: 'y', until: ago(-5), run: 'pnpm eval', on: 'studio' }],
      }),
      run('acme/web#8', { state: 'running' }),
    ],
    slots,
  )
  assert.deepEqual(got, [
    'working:#1:Reviewing · macbookpro, pool 1 · 1 helper',
    'working:#8:Working',
    'waiting:#3:Watching CI on #1, then revise · gives up in 1h 00m',
    'waiting:#4:1 command running in the background',
    'waiting:#5:3 commands running in the background',
    'waiting:#7:Running a job: pnpm eval, on studio · gives up in 5m',
    'queued:#2:Queued',
    'finished:#6:Finished 3h ago · 1 command ended',
  ])
})

test('a side quest sits under its parent, one step in, saying who it is for', () => {
  const rows = arrange(
    rowsOf(
      [
        run('acme/web#2', { since: ago(1) }),
        run('acme/web#9', { parent: 'acme/web#1', role: 'side', since: ago(5), doing: 'Looking into a flaky test' }),
        run('acme/web#1', { since: ago(30) }),
      ],
      [],
    ),
  )
  assert.deepEqual(
    rows.map((r) => `${r.ref}:${r.depth}`),
    ['#1:0', '#9:1', '#2:0'],
  )
  assert.equal(lineOf(rows[1], NOW), 'Looking into a flaky test · for #1')
})

test('a side quest whose parent is not listed stands alone, and still says who it is for', () => {
  const [row] = arrange(rowsOf([run('acme/web#9', { parent: 'acme/web#1' })], []))
  assert.equal(row.depth, 0)
  assert.equal(lineOf(row, NOW), 'Working · for #1')
})

test('a run that left the data stays for a minute, in place, "Finished just now", then goes', () => {
  const before = arrange(rowsOf([run('acme/web#1'), run('acme/web#2')], []))
  const live = rowsOf([run('acme/web#2')], [])
  const kept = arrange(keepVanished(live, before, NOW))
  assert.deepEqual(
    kept.map((r) => r.ref),
    ['#1', '#2'],
  )
  assert.equal(lineOf(kept[0], NOW), 'Finished just now')
  assert.equal(kept[0].mark, 'finished')
  assert.equal(sectionsOf(kept)[0].count, 1) // not counted
  const later = keepVanished(live, kept, NOW + VANISH_MS - 1)
  assert.equal(later.length, 2)
  assert.equal(later.find((r) => r.key === 'acme/web#1')!.vanishedAt, NOW) // the clock started when it left
  assert.equal(keepVanished(live, later, NOW + VANISH_MS).length, 1)
})

test('elapsed reads as a clock', () => {
  assert.equal(elapsed(ago(0), NOW), 'now')
  assert.equal(elapsed(ago(12), NOW), '12m')
  assert.equal(elapsed(ago(64), NOW), '1h 04m')
  assert.equal(elapsed(ago(26 * 60), NOW), '1d 2h')
})

test('the heading sentence and the empty state', () => {
  const slots = [slot('a', 1, { busy: true }), slot('a', 2), slot('b', 1), slot('b', 2)]
  assert.equal(
    summaryOf([run('x#1'), run('x#2'), run('x#3'), run('x#4', { state: 'queued' })], slots),
    '3 working · 1 queued · 1 of 4 worktrees in use',
  )
  assert.equal(summaryOf([], []), 'Nothing is working')
  assert.equal(freeLine([slot('a', 1), slot('a', 2)]), 'All 2 worktrees are free')
  assert.equal(freeLine([]), 'No worktree is known yet')
})

test('machines: held worktrees name their agent, free ones their idle time; a host with no worktree is still a card', () => {
  const runs = [run('acme/web#1')]
  const ms = machinesOf(
    [
      slot('macbookpro', 1, { busy: true, run: 'acme/web#1' }),
      slot('macbookpro', 2, { since: ago(60) }),
      slot('studio', 1, { since: undefined }),
    ],
    [
      { name: 'macbookpro', up: true, here: true },
      { name: 'studio', up: false, here: false },
      { name: 'mini', up: true, here: false },
    ],
    'macbookpro',
    runs,
    NOW,
  )
  assert.deepEqual(
    ms.map((m) => `${m.name}:${m.up}:${m.jobs}:${m.inUse}/${m.total}`),
    ['macbookpro:true:true:1/2', 'mini:true:false:0/0', 'studio:false:false:0/1'],
  )
  assert.deepEqual(
    ms[0].slots.map((s) => [s.name, s.holder?.ref, s.idle]),
    [
      ['pool 1 · web', '#1', 'in use'],
      ['pool 2 · web', undefined, 'free · idle 1h'],
    ],
  )
  assert.equal(ms[2].slots[0].idle, 'free · never used')
})

test('a row says what it does in a few words; where and for how long are its own columns', () => {
  const runs = [
    run('acme/web#1', { doing: 'Reviewing', helpers: 2, tasks: 3, machine: 'studio.tail-1.ts.net' }),
    run('acme/web#2', { state: 'queued' }),
    run('acme/web#3', { state: 'done', watches: [{ check: 'CI on #3', then: 'revise', until: ago(-60) }] }),
    run('acme/web#4', {
      state: 'done',
      watches: [{ check: 'e2e', then: 'revise', until: ago(-60), run: 'pnpm e2e', error: 'no disk' }],
    }),
    run('acme/web#5', { state: 'done', ended: 2 }),
    run('acme/web#6', { state: 'done', tasks: 1 }),
  ]
  const rows = rowsOf(runs, [slot('studio.tail-1.ts.net', 1, { busy: true, run: 'acme/web#1' })])
  assert.deepEqual(rows.map(hintOf), [
    'Reviewing · 2 helpers',
    'Queued',
    'Watching CI on #3, then revise',
    'Its job failed: pnpm e2e',
    'Finished · 2 commands ended',
    '1 command in the background',
  ])
  assert.equal(placeOf(rows[0]), 'studio · pool 1')
  assert.equal(placeOf(rows[1]), '')
})

test('a machine that is down is quiet, unless jobs are meant to run on it', () => {
  assert.equal(machineTone({ up: true, jobs: false }), 'ok')
  assert.equal(machineTone({ up: false, jobs: false }), 'idle')
  assert.equal(machineTone({ up: false, jobs: true }), 'wait')
})

test('a row says how its run stands in the words every list uses, what it is for, and where it is', () => {
  const at = (o: Partial<Run>) => {
    const [r] = rowsOf(
      [{ key: 'k', kind: 'pr', id: 'acme/app#1', label: '#1 x', state: 'done', tasks: 0, ended: 0, ...o }],
      [],
    )
    return [wordOf(standingOf(r)), taskOf(r), noteOf(r)]
  }
  const until = '2030-01-01T00:00:00Z'
  assert.deepEqual(at({ state: 'running', task: 'Revise', repo: 'acme/app', doing: 'Revising' }), [
    'Working',
    'Revise',
    'app · Revising',
  ])
  assert.deepEqual(at({ state: 'queued', repo: 'acme/app' }), ['Queued', 'Work', 'app'])
  assert.equal(at({ watches: [{ check: 'CI on #1', then: 'revise', until }] })[0], 'Waiting for CI')
  assert.equal(at({ watches: [{ check: 'x', then: 'y', until, run: 'pnpm eval' }] })[0], 'Waiting for a job')
  assert.equal(at({ tasks: 1 })[0], 'Waiting for a command')
  // silent in the middle of its turn: it needs you; once it said what it is doing, that is what its row says
  const quiet = { since: new Date(Date.now() - 12 * 60_000).toISOString(), did: 'ran `pnpm test`' }
  assert.deepEqual(at({ state: 'running', quiet }), [
    'Not responding',
    'Work',
    'nothing for 12m, last: ran `pnpm test`',
  ])
  assert.equal(
    rowsOf([{ key: 'k', kind: 'pr', id: 'a/b#1', label: '#1 x', state: 'running', tasks: 0, ended: 0, quiet }], [])[0]
      .section,
    'needs',
  )
  // busy in one long command: at work, and it says which and for how long
  const runs = { since: new Date(Date.now() - 12 * 60_000).toISOString(), cmd: 'pnpm test' }
  assert.deepEqual(at({ state: 'running', doing: 'Revising', runs }), [
    'Working',
    'Work',
    'running `pnpm test` for 12m',
  ])
  assert.equal(at({ state: 'running', runs: { since: runs.since } })[2], 'running a command for 12m')
  assert.equal(
    at({ state: 'running', asked: { at: until, answer: 'Waiting on the suite' } })[2],
    'it says: Waiting on the suite',
  )
})
