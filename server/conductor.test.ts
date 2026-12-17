import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'
import { Jobs } from './jobs.ts'
import { Conductors } from './conductors.ts'
import { Engine, type Deps, type PrInfo, type RunInfo, type Tag } from './conductor.ts'
import { fakePlanner, invalid, nextSteps, stepOf, type StepSpec } from './conductorPlan.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'rd-cond-'))

/** A world of fake runs and PRs, and the Deps over it: no agent, no process. */
function world(file = join(dir(), 's.db'), machine = 'a') {
  const db = new StateDb(file)
  const jobs = new Jobs(db, () => machine)
  const table = new Conductors(db)
  const w = {
    db,
    jobs,
    table,
    ledger: {} as Record<string, string>,
    write: true,
    daily: false,
    runs: new Map<string, RunInfo & { tag?: Tag }>(),
    prs: new Map<string, PrInfo>(),
    busyTickets: new Set<string>(),
    calls: [] as string[],
    notes: [] as string[],
    grants: [] as string[],
    stops: [] as string[],
    told: [] as string[],
    n: 0,
    level: 'basic' as 'basic' | 'advanced',
  }
  const deps: Deps = {
    jobs,
    table,
    ledger: w.ledger,
    saved: () => {},
    mayWrite: () => w.write,
    machine: () => machine,
    now: () => Date.now(),
    level: () => w.level,
    defaults: () => ({ capUsd: 2, maxRuns: 6 }),
    overBudget: () => w.daily,
    run: (ref) => w.runs.get(ref) ?? { state: 'gone', costUsd: 0 },
    tagged: (t) =>
      [...w.runs].find(
        ([, r]) => r.tag && r.tag.conductor === t.conductor && r.tag.step === t.step && r.tag.attempt === t.attempt,
      )?.[0],
    ticketBusy: (id) => w.busyTickets.has(id),
    pr: (id) => w.prs.get(id),
    repoOf: () => 'o/r',
    startExec: (ids, repo, tag) => {
      w.calls.push(`startExec ${ids.join()} ${repo}`)
      const ref = `exec:r${++w.n}`
      w.runs.set(ref, { state: 'running', costUsd: 0, tag })
      return ref
    },
    startPr: (pr, kind, tag) => {
      w.calls.push(`startPr ${pr} ${kind}`)
      const ref = `pr:${pr}`
      w.runs.set(ref, { state: 'running', costUsd: 0, tag })
      return ref
    },
    place: (ref, m) => w.calls.push(`place ${ref} ${m}`),
    tell: (ref, text) => {
      w.told.push(`${ref}:${text}`)
      return w.runs.get(ref)?.state === 'running' ? 'now' : 'idle'
    },
    driveStack: async (pr, tag) => {
      w.calls.push(`driveStack ${pr}`)
      const ref = `exec:s${++w.n}`
      w.runs.set(ref, { state: 'running', costUsd: 0, tag })
      return ref
    },
    restack: async (prs) => {
      w.calls.push(`restack ${prs.join()}`)
      return 'restacked'
    },
    land: async (prs) => {
      w.calls.push(`land ${prs.join()}`)
      return { ok: true }
    },
    grant: (what, fn) => {
      w.grants.push(what)
      return fn()
    },
    stop: (ref) => {
      w.stops.push(ref)
      const r = w.runs.get(ref)!
      if (r.machine) return 'remote'
      r.state = 'cancelled'
      return 'stopped'
    },
    note: (ref, text) => w.notes.push(`${ref}: ${text}`),
  }
  const engine = new Engine(deps)
  return { ...w, w, deps, engine }
}
const pr = (id: string, o: Partial<PrInfo> = {}): PrInfo => ({
  id,
  mine: true,
  repo: 'o/r',
  busy: false,
  driven: false,
  chain: [id],
  reviewed: false,
  ...o,
})
const stateOf = (x: ReturnType<typeof world>, id: string, step: string) =>
  x.table.get(id)!.plan.steps.find((s) => s.id === step)!.state
const go = async (x: ReturnType<typeof world>) => {
  for (let i = 0; i < 4; i++) await x.engine.processDue()
}

test('the plan is checked: kinds, ids, references, circles; nextSteps says what may start and what is skipped', () => {
  const ok = fakePlanner.plan('ship it', { tickets: ['A-1'] }).valueOf() as StepSpec[]
  assert.equal(invalid({ steps: ok.map(stepOf) }), undefined)
  assert.match(invalid({ steps: [] })!, /no steps/)
  assert.match(invalid({ steps: [stepOf({ id: 'a', kind: 'land', args: {} })] })!, /needs a pr/)
  assert.match(
    invalid({
      steps: [stepOf({ id: 'a', kind: 'report', after: ['b'] }), stepOf({ id: 'b', kind: 'report', after: ['a'] })],
    })!,
    /circle/,
  )
  const plan = { steps: ok.map(stepOf) }
  assert.deepEqual(
    nextSteps(plan).ready.map((s) => s.id),
    ['s1'],
  )
  plan.steps[0].state = 'failed'
  const n = nextSteps(plan)
  assert.deepEqual(
    n.skip.map((k) => k.id),
    ['s2'],
  ) // what followed a failure is skipped; the report waits for the rest
  // stack goal: drive, wait, land, report
  const st = fakePlanner.plan('land the stack', { prs: ['o/r#1'] }) as StepSpec[]
  assert.deepEqual(
    st.map((s) => s.kind),
    ['drive_stack', 'wait_for', 'land', 'report'],
  )
})

test('a conductor starts a run (tagged, with a feed line) and waits for it, then reports', async () => {
  const x = world()
  const c = await x.engine.create({ goal: 'ship A-1', targets: { tickets: ['A-1'] }, approve: true })
  await go(x)
  assert.deepEqual(x.calls, ['startExec A-1 o/r'])
  const t = x.table.get(c.id)!
  assert.equal(t.plan.steps[0].state, 'done')
  assert.equal(t.plan.steps[0].runRef, 'exec:r1')
  assert.deepEqual(t.runs, ['exec:r1'])
  assert.equal(x.runs.get('exec:r1')!.tag!.step, 's1')
  assert.match(x.notes[0], /Started by the conductor: step s1/)
  assert.equal(stateOf(x, c.id, 's2'), 'waiting')
  assert.equal(t.status, 'waiting')
  x.runs.get('exec:r1')!.state = 'done'
  x.runs.get('exec:r1')!.costUsd = 0.5
  x.jobs.expedite('conductor.tick', c.id)
  await go(x)
  const d = x.table.get(c.id)!
  assert.equal(d.status, 'done')
  assert.equal(d.spentUsd, 0.5)
  assert.equal(x.calls.length, 1) // never started twice
})

test('a restart after the run started and before the row said so adopts the tagged run: one run, not two', async () => {
  const file = join(dir(), 's.db')
  const x = world(file)
  const c = await x.engine.create({ goal: 'ship A-1', targets: { tickets: ['A-1'] }, approve: true })
  // the tick made the step ready and queued its job; the owner starts the run and dies before it writes the row
  x.jobs.claim({ kinds: ['conductor.tick'] })
  x.engine.tick(c.id)
  const step = x.table.get(c.id)!.plan.steps[0]
  assert.equal(step.state, 'running')
  x.runs.set('exec:old', { state: 'running', costUsd: 0, tag: { conductor: c.id, step: 's1', attempt: step.attempt } })
  x.jobs.claim({ kinds: ['conductor.step'] }) // claimed, never finished: the machine died
  // the new process
  const y = world(file)
  y.runs.set('exec:old', x.runs.get('exec:old')!)
  y.engine.start() // recovers what this machine held
  await go(y)
  assert.deepEqual(y.calls, []) // no second start
  assert.equal(y.table.get(c.id)!.plan.steps[0].runRef, 'exec:old')
  assert.equal(stateOf(y, c.id, 's1'), 'done')
})

test('caps stop it with "blocked: cap": runs, dollars, the daily budget; a press raises the cap and it goes on', async () => {
  const x = world()
  const c = await x.engine.create({
    goal: 'ship two',
    targets: { tickets: ['A-1', 'A-2'] },
    caps: { runs: 1 },
    approve: true,
  })
  await go(x)
  assert.equal(x.calls.length, 1)
  const t = x.table.get(c.id)!
  assert.equal(t.status, 'blocked')
  assert.match(t.note!, /^blocked: cap/)
  const blocked = t.plan.steps.find((s) => s.state === 'blocked-needs-you')!
  assert.equal(blocked.needs!.kind, 'cap')
  assert.throws(() => x.engine.press(c.id, blocked.id, {}), /raise/)
  x.engine.press(c.id, blocked.id, { raiseRuns: 1 })
  await go(x)
  assert.equal(x.calls.length, 2)
  // dollars: a run that cost more than the cap blocks the next start
  const y = world()
  const d = await y.engine.create({
    goal: 'g',
    targets: { tickets: ['A-1', 'A-2'] },
    caps: { usd: 1 },
    approve: true,
    steps: [
      { id: 's1', kind: 'start_run', args: { ticket: 'A-1', kind: 'work' } },
      { id: 's2', kind: 'wait_for', args: { what: 'run', step: 's1' }, after: ['s1'] },
      { id: 's3', kind: 'start_run', args: { ticket: 'A-2', kind: 'work' }, after: ['s2'] },
    ],
  })
  await go(y)
  y.runs.get('exec:r1')!.costUsd = 1.5
  y.runs.get('exec:r1')!.state = 'done'
  y.jobs.expedite('conductor.tick', d.id)
  await go(y)
  assert.match(y.table.get(d.id)!.note!, /^blocked: cap \(\$1\.50 of \$1\.00/)
  assert.equal(y.calls.length, 1)
  // the daily budget bounds it too
  const z = world()
  z.w.daily = true
  const e = await z.engine.create({ goal: 'g', targets: { tickets: ['A-1'] }, approve: true })
  await go(z)
  assert.equal(z.calls.length, 0)
  assert.match(z.table.get(e.id)!.note!, /daily budget/)
  assert.throws(() => z.engine.press(e.id, 's1', { raiseUsd: 5 }), /daily/)
})

test('a PR Drive or its own agent is working on is waited for, never acted on; when it is free the step goes', async () => {
  const x = world()
  x.prs.set('o/r#1', pr('o/r#1', { busy: true }))
  const c = await x.engine.create({ goal: 'review', targets: { prs: ['o/r#1'] }, approve: true })
  await go(x)
  assert.equal(x.calls.length, 0)
  assert.equal(stateOf(x, c.id, 's1'), 'waiting')
  assert.match(x.table.get(c.id)!.plan.steps[0].waitingOn!, /being worked on/)
  x.prs.set('o/r#1', pr('o/r#1', { stackRun: 'exec:zz' })) // its stack's agent
  x.jobs.expedite('conductor.tick', c.id)
  await go(x)
  assert.equal(x.calls.length, 0)
  x.prs.set('o/r#1', pr('o/r#1'))
  x.jobs.expedite('conductor.tick', c.id)
  await go(x)
  assert.deepEqual(x.calls, ['startPr o/r#1 review'])
  // a stack with a PR at work and no stack agent: drive_stack waits too
  const y = world()
  y.prs.set('o/r#2', pr('o/r#2', { busy: true, chain: ['o/r#2', 'o/r#3'] }))
  y.prs.set('o/r#3', pr('o/r#3', { chain: ['o/r#2', 'o/r#3'] }))
  await y.engine.create({ goal: 'the stack', targets: { prs: ['o/r#2'] }, approve: true })
  await go(y)
  assert.equal(y.calls.length, 0)
  // someone else's PR needs a press before a run starts on it
  const z = world()
  z.prs.set('o/r#9', pr('o/r#9', { mine: false }))
  const e = await z.engine.create({ goal: 'review', targets: { prs: ['o/r#9'] }, approve: true })
  await go(z)
  assert.equal(z.calls.length, 0)
  assert.equal(z.table.get(e.id)!.plan.steps[0].needs!.kind, 'press')
})

test('land never runs without a press; the press runs it once, under the grant', async () => {
  const x = world()
  x.prs.set('o/r#1', pr('o/r#1', { chain: ['o/r#1', 'o/r#2'] }))
  x.prs.set('o/r#2', pr('o/r#2', { chain: ['o/r#1', 'o/r#2'] }))
  const c = await x.engine.create({ goal: 'land the stack', targets: { prs: ['o/r#1'] }, approve: true })
  await go(x)
  assert.deepEqual(x.calls, ['driveStack o/r#1'])
  x.prs.set('o/r#1', pr('o/r#1', { chain: ['o/r#1', 'o/r#2'] }))
  x.runs.get('exec:s1')!.state = 'done'
  x.jobs.expedite('conductor.tick', c.id)
  await go(x)
  for (let i = 0; i < 3; i++) {
    x.jobs.expedite('conductor.tick', c.id)
    await go(x)
  }
  assert.ok(!x.calls.some((k) => k.startsWith('land')))
  assert.equal(x.grants.length, 0)
  const land = x.table.get(c.id)!.plan.steps.find((s) => s.kind === 'land')!
  assert.equal(land.state, 'blocked-needs-you')
  assert.equal(x.table.get(c.id)!.status, 'blocked')
  assert.match(x.table.get(c.id)!.note!, /^needs you: land/)
  x.engine.press(c.id, land.id)
  await go(x)
  assert.deepEqual(
    x.calls.filter((k) => k.startsWith('land')),
    ['land o/r#1,o/r#2'],
  )
  assert.equal(x.grants.length, 1)
  assert.equal(x.table.get(c.id)!.status, 'done')
  assert.equal(x.table.get(c.id)!.plan.steps.find((s) => s.kind === 'land')!.pressed, false) // the press is spent
})

test('a step on another machine waits for a press, then goes with the machine as its place', async () => {
  const x = world()
  const c = await x.engine.create({
    goal: 'ship',
    targets: { tickets: ['A-1'] },
    approve: true,
    steps: [{ id: 'w', kind: 'start_run', args: { ticket: 'A-1', kind: 'work', machine: 'b' } }],
  })
  await go(x)
  assert.equal(x.calls.length, 0)
  const s = x.table.get(c.id)!.plan.steps[0]
  assert.equal(s.state, 'blocked-needs-you')
  assert.deepEqual(s.needs, { kind: 'machine', text: 'run on b' })
  x.engine.press(c.id, 'w')
  await go(x)
  assert.deepEqual(x.calls, ['startExec A-1 o/r', 'place exec:r1 b'])
})

test('stop everything cancels the jobs and the runs, and lists what it could not undo', async () => {
  const x = world()
  const c = await x.engine.create({ goal: 'ship', targets: { tickets: ['A-1', 'A-2'] }, approve: true })
  await go(x)
  x.runs.get('exec:r2')!.machine = 'b' // one runs elsewhere
  const r = await x.engine.stop(c.id)
  assert.equal(r.status, 'stopped')
  assert.deepEqual(r.stopped!.cancelled, ['exec:r1'])
  assert.match(r.stopped!.notUndone[0], /exec:r2 runs on/)
  assert.equal(x.runs.get('exec:r1')!.state, 'cancelled')
  assert.ok(x.jobs.list({ state: 'queued' }).every((j) => !j.key.startsWith(c.id)))
  assert.ok(x.jobs.list({ state: 'running' }).every((j) => !j.key.startsWith(c.id)))
  assert.ok(r.plan.steps.every((s) => ['done', 'skipped'].includes(s.state)))
  await go(x)
  assert.equal(x.calls.length, 2) // nothing starts after it
})

test('only the lease holder ticks and writes: a follower does nothing and refuses the writes', async () => {
  const x = world()
  const c = await x.engine.create({ goal: 'ship', targets: { tickets: ['A-1'] }, approve: true })
  x.w.write = false
  assert.equal(await x.engine.processDue(), 0)
  assert.equal(x.calls.length, 0)
  assert.throws(() => x.engine.approve(c.id), /lease/)
  assert.throws(() => x.engine.press(c.id, 's1'), /lease/)
  await assert.rejects(x.engine.stop(c.id), /lease/)
  x.w.write = true
  await go(x)
  assert.equal(x.calls.length, 1)
})

test('the table replicates to a follower by updated; a newer copy there is not overwritten', async () => {
  const a = world(),
    b = world()
  const c = await a.engine.create({ goal: 'ship', targets: { tickets: ['A-1'] }, approve: true })
  assert.equal(b.table.apply(a.table.changedSince(0)), 1)
  assert.deepEqual(b.table.get(c.id), a.table.get(c.id))
  await go(a)
  const since = b.table.get(c.id)!.updated
  const rows = a.table.changedSince(since)
  assert.equal(rows.length, 1)
  assert.equal(b.table.apply(rows), 1)
  assert.equal(b.table.get(c.id)!.plan.steps[0].state, 'done')
  assert.equal(b.table.apply(rows), 0) // again: nothing newer
  assert.equal(a.table.changedSince(a.table.get(c.id)!.updated).length, 0)
})

test('editing the plan (steps that started stay) and the caps; a draft runs nothing until approved', async () => {
  const x = world()
  const c = await x.engine.create({ goal: 'ship', targets: { tickets: ['A-1'] } })
  await go(x)
  assert.equal(x.calls.length, 0)
  assert.equal(c.status, 'draft')
  const specs = fakePlanner.plan('ship', { tickets: ['A-1'] }) as StepSpec[]
  const e = x.engine.editPlan(c.id, [
    ...specs.slice(0, -1),
    { id: 'x', kind: 'reply_to_run', args: { step: 's1', text: 'hi' }, after: ['s2'] },
    specs.at(-1)!,
  ])
  assert.equal(e.plan.steps.length, 4)
  x.engine.approve(c.id)
  await go(x)
  assert.equal(x.calls.length, 1)
  assert.throws(() => x.engine.editPlan(c.id, specs.slice(1)), /started/)
  assert.throws(() => x.engine.editPlan(c.id, [{ id: 'q', kind: 'land', args: {} }]), /needs a pr|started/)
  assert.equal(x.engine.setCaps(c.id, { usd: 9, runs: 3 }).budgetUsd, 9)
})
