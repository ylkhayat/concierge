import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrange, keepVanished, rowsOf, VANISH_MS, type AgentRow, type Held, type Run } from './agentRows.ts'
import {
  holdKids,
  KID_FADE_MS,
  kidsOf,
  layout,
  lineage,
  step,
  STRIP_UNDER,
  type Density,
  type Graph,
  type Kid,
} from './graph.ts'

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
const kid = (id: string, more: Partial<Kid> = {}): Kid => ({
  id,
  kind: 'shell',
  cmd: `pnpm ${id}`,
  at: ago(5),
  ...more,
})
const hosts = [
  { name: 'mac', up: true, here: true },
  { name: 'studio', up: true, here: false },
  { name: 'zz-down', up: false, here: false },
]
const rowsFor = (runs: Run[], slots: Held[]): AgentRow[] => arrange(rowsOf(runs, slots))
const graph = (runs: Run[], slots: Held[], w = 1000, h = 840, force?: Density): Graph =>
  layout({ rows: rowsFor(runs, slots), slots, hosts, jobsOn: 'mac', now: NOW, w, h, force })
const boxes = (g: Graph) => g.nodes.map((n) => `${n.id}@${n.x},${n.y},${n.w},${n.h}`)

// a small fleet: a working agent with helpers (one runs two commands), a side quest on another machine, a queued one, a watch, a finished one
const fleet = () => {
  const runs = [
    run('a/w#1', {
      since: ago(70),
      machine: 'mac',
      kids: [
        kid('h1', { kind: 'agent', cmd: 'Check edge cases', task: 't1' }),
        kid('c1', { parent: 't1' }),
        kid('c2', { parent: 't1' }),
        kid('h2', { kind: 'agent', cmd: 'Read logs', task: 't2' }),
        kid('h3', { kind: 'agent', cmd: 'Draft reply', task: 't3' }),
      ],
    }),
    run('exec:side', { kind: 'exec', id: 'side', label: 'Stack pass: flaky test', parent: 'a/w#1', since: ago(9) }),
    run('a/w#2', { state: 'queued', since: ago(3) }),
    run('a/w#3', {
      state: 'done',
      since: ago(15),
      watches: [{ id: 'w1', check: 'CI', then: 'revise', until: ago(-60) }],
    }),
    run('a/w#4', { state: 'done', since: ago(200), ended: 1 }),
    run('a/w#5', { since: ago(30), machine: 'studio' }),
  ]
  const slots = [
    slot('mac', 1, { busy: true, run: 'a/w#1' }),
    slot('mac', 2),
    slot('mac', 3),
    slot('studio', 1, { busy: true, run: 'a/w#5' }),
    slot('studio', 2, { busy: true, run: 'exec:side' }),
    slot('zz-down', 1),
  ]
  return { runs, slots }
}

test('order is stable: the same runs and worktrees in another order give the same boxes', () => {
  const { runs, slots } = fleet()
  const a = graph(runs, slots),
    b = graph([...runs].reverse(), [...slots].reverse())
  assert.deepEqual(boxes(a), boxes(b))
  // a refetch where only the clock moved gives the same boxes too
  const c = layout({ rows: rowsFor(runs, slots), slots, hosts, jobsOn: 'mac', now: NOW + 30_000, w: 1000, h: 840 })
  assert.deepEqual(boxes(a), boxes(c))
  // machines by name, worktrees by number
  assert.deepEqual(
    a.nodes.filter((n) => n.kind === 'machine').map((n) => n.machine!.name),
    ['mac', 'studio', 'zz-down'],
  )
})

test('every node is inside the given size, at each density, and nothing overlaps', () => {
  const { runs, slots } = fleet()
  for (const [w, h, d] of [
    [1000, 840, 'comfortable'],
    [700, 600, 'compact'],
    [600, 420, 'dots'],
  ] as const) {
    const g = graph(runs, slots, w, h, d)
    assert.equal(g.density, d)
    for (const n of g.nodes)
      assert.ok(
        n.x >= 0 && n.y >= 0 && n.x + n.w <= w && n.y + n.h <= h,
        `${d}: ${n.id} at ${n.x},${n.y} ${n.w}x${n.h} is outside ${w}x${h}`,
      )
    const flat = g.nodes.filter((n) => n.kind !== 'machine') // a machine's block holds its worktrees
    for (const a of flat)
      for (const b of flat)
        if (a !== b)
          assert.ok(
            a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
            `${d}: ${a.id} overlaps ${b.id}`,
          )
  }
})

test('the density is chosen by how much there is: finished runs fold first, then free worktrees, then everything shrinks', () => {
  const { runs, slots } = fleet()
  const few = graph(runs, slots, 1100, 900)
  assert.equal(few.density, 'comfortable')
  assert.ok(
    few.nodes.some((n) => n.id === 'a:a/w#4'),
    'room for all: the finished run is drawn',
  )
  const many = Array.from({ length: 24 }, (_, i) =>
    run(`a/w#${100 + i}`, {
      since: ago(100 - i),
      machine: i % 2 ? 'mac' : 'studio',
      kids: i % 3 ? [] : [kid(`k${i}`)],
    }),
  )
  const lots = [
    ...many.map((r, i) => slot(i % 2 ? 'mac' : 'studio', 10 + i, { busy: true, run: r.key })),
    ...Array.from({ length: 6 }, (_, i) => slot('zz-down', i + 1)),
  ]
  const g = graph([...many, run('a/w#99', { state: 'done', ended: 1, since: ago(300) })], lots, 1000, 840)
  assert.notEqual(g.density, 'comfortable')
  assert.ok(g.used <= 840, `fits: ${g.used}`)
  assert.equal(g.nodes.find((n) => n.kind === 'finished')?.count, 1, 'finished folded into one chip')
  assert.equal(g.nodes.find((n) => n.id === 'free:zz-down')?.count, 6, 'free worktrees folded into one chip')
})

test("wires: worktree → agent, agent → what it started (a helper → its commands), parent → side quest, and the side quest's own worktree", () => {
  const { runs, slots } = fleet()
  const g = graph(runs, slots)
  const has = (from: string, to: string, kind?: string) =>
    g.edges.some((e) => e.from === from && e.to === to && (!kind || e.kind === kind))
  assert.ok(has('s:/wt/mac/web/1', 'a:a/w#1', 'hold'))
  assert.ok(has('a:a/w#1', 'k:a/w#1|h1', 'kid'))
  assert.ok(has('k:a/w#1|h1', 'k:a/w#1|c1', 'kid') && has('k:a/w#1|h1', 'k:a/w#1|c2', 'kid'))
  assert.ok(has('a:a/w#1', 'a:exec:side', 'side'))
  assert.ok(has('s:/wt/studio/web/2', 'a:exec:side', 'hold'))
  assert.ok(has('queue', 'a:a/w#2'))
  assert.ok(has('a:a/w#3', 'k:a/w#3|w:w1'))
  // every drawn wire starts at its from's right edge (or a side quest's foot) and ends at its to's left edge
  for (const e of g.edges.filter((x) => x.kind !== 'contain')) {
    const to = g.byId.get(e.to)!,
      end = e.d.split(' ').slice(-1)[0]
    assert.equal(Number(end), Math.round(to.x * 10) / 10, `${e.id} ends at ${end}, its node at ${to.x}`)
  }
})

test("hovering an agent lights its worktree, machine, side quest, side quest's worktree and what it started; not the others", () => {
  const { runs, slots } = fleet()
  const g = graph(runs, slots),
    lit = lineage(g, 'a:a/w#1')
  for (const id of ['s:/wt/mac/web/1', 'm:mac', 'k:a/w#1|h1', 'k:a/w#1|c2', 'a:exec:side', 's:/wt/studio/web/2'])
    assert.ok(lit.has(id), id)
  for (const id of ['a:a/w#5', 's:/wt/mac/web/2', 'a:a/w#2']) assert.ok(!lit.has(id), id)
})

test('keys walk the graph: right to the first thing started, left back, down to the next', () => {
  const { runs, slots } = fleet()
  const g = graph(runs, slots)
  assert.equal(step(g, undefined, 'down'), 'a:a/w#1')
  assert.equal(step(g, 'a:a/w#1', 'right'), 'k:a/w#1|h1')
  assert.equal(step(g, 'k:a/w#1|h1', 'right'), 'k:a/w#1|c1')
  assert.equal(step(g, 'k:a/w#1|c1', 'left'), 'k:a/w#1|h1')
  assert.equal(step(g, 'a:a/w#1', 'left'), 's:/wt/mac/web/1')
  assert.equal(step(g, 'a:a/w#1', 'down'), 'a:exec:side')
})

test('a run that left the data stays a minute where it was, on its worktree, then goes', () => {
  const { runs, slots } = fleet()
  const before = rowsFor(runs, slots).map((r) => ({
    ...r,
    slotPath: '/wt/studio/web/1' === slots[3].path && r.key === 'a/w#5' ? slots[3].path : undefined,
  }))
  const left = runs.filter((r) => r.key !== 'a/w#5'),
    freed = slots.map((x) => (x.run === 'a/w#5' ? { ...x, busy: false, run: undefined } : x))
  const kept = arrange(keepVanished(rowsOf(left, freed), before, NOW))
  const g = layout({ rows: kept, slots: freed, hosts, jobsOn: 'mac', now: NOW, w: 1000, h: 840 })
  const a = g.byId.get('a:a/w#5'),
    s = g.byId.get('s:/wt/studio/web/1')
  assert.ok(a && a.row!.vanishedAt, 'still drawn, marked as gone')
  assert.ok(s && Math.abs(a.y + a.h / 2 - (s.y + s.h / 2)) < 1, 'on the band of the worktree it held')
  assert.ok(!keepVanished(rowsOf(left, freed), kept, NOW + VANISH_MS).some((r) => r.key === 'a/w#5'))
})

test("what an agent started: ended ones stay a minute, a helper's commands under it, jobs and watches with them; an older server gives counts", () => {
  const r = run('a/w#1', {
    kids: [
      kid('h', { kind: 'agent', cmd: 'Helper', task: 't' }),
      kid('c', { parent: 't', cmd: 'nohup pnpm test > /tmp/x.log 2>&1 &' }),
      kid('old', { endedAt: ago(5) }),
      kid('new', { endedAt: ago(0.5) }),
    ],
    watches: [
      { id: 'j', check: 'eval', then: 'revise', until: ago(-5), run: 'pnpm eval', error: 'no space' },
      { id: 'w', check: 'CI', then: 'revise', until: ago(-5) },
    ],
  })
  const t = kidsOf(r, NOW)
  assert.deepEqual(
    t.map((k) => `${k.kind}:${k.label}:${k.live}`),
    ['agent:Helper:true', 'shell:pnpm new:false', 'job:pnpm eval:false', 'watch:then revise:true'],
  )
  assert.deepEqual(
    t[0].kids.map((k) => k.label),
    ['pnpm test'],
  )
  assert.equal(t[2].failed, true)
  assert.deepEqual(
    kidsOf(run('a/w#2', { helpers: 2, tasks: 3 }), NOW).map((k) => k.label),
    ['helper', 'helper', '1 command'],
  )
})

test('a narrow pane: the machines are a strip on top, the graph is agents → what they started', () => {
  const { runs, slots } = fleet()
  const g = graph(runs, slots, STRIP_UNDER - 20, 900)
  assert.ok(g.strip)
  const agent = g.byId.get('a:a/w#1')!,
    top = Math.max(...g.nodes.filter((n) => n.kind === 'machine').map((n) => n.y + n.h))
  assert.ok(agent.y > top && agent.x < 40)
  for (const n of g.nodes) assert.ok(n.x + n.w <= STRIP_UNDER - 20, n.id)
})

test('a command that is no longer listed stays a minute, ended, then goes', () => {
  const r = run('a/w#1', { kids: [kid('a'), kid('b')] })
  const first = holdKids([r], new Map(), NOW)
  const next = holdKids([{ ...r, kids: [kid('a')] }], first.kept, NOW + 1000)
  assert.deepEqual(
    next.runs[0].kids!.map((k) => `${k.id}:${!!k.endedAt}`),
    ['a:false', 'b:true'],
  )
  assert.equal(holdKids([{ ...r, kids: [kid('a')] }], next.kept, NOW + 1000 + KID_FADE_MS).runs[0].kids!.length, 1)
})
