// Stage B in the executor: decision points, the report and a replan's press, with fake runs and a fake model (no process).
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'
import { Jobs } from './jobs.ts'
import { Conductors } from './conductors.ts'
import { Engine, viewOf, type Deps, type PrInfo, type RunInfo, type Tag } from './conductor.ts'
import type { StepSpec } from './conductorPlan.ts'
import type { Decision, DecideInput, Model, Reported } from './conductorAsk.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'rd-condb-'))

function world(file = join(dir(), 's.db'), model?: Partial<Model>) {
  const db = new StateDb(file)
  const jobs = new Jobs(db, () => 'a')
  const table = new Conductors(db)
  const w = {
    runs: new Map<string, RunInfo & { tag?: Tag }>(),
    prs: new Map<string, PrInfo>(),
    calls: [] as string[],
    large: [] as boolean[],
    decisions: [] as DecideInput[],
    reports: 0,
    feed: [] as string[],
    answer: (() => ({ ok: true, choice: 'retry', reason: 'flaky', usd: 0.01, cached: false })) as (
      i: DecideInput,
    ) => Decision,
    n: 0,
    daily: false,
  }
  const m: Model = {
    plan: async () => ({ ok: false, why: 'signin', message: 'No account', usd: 0 }),
    decide: async (i) => {
      w.decisions.push(i)
      return w.answer(i)
    },
    report: async (): Promise<Reported> => {
      w.reports++
      return { ok: true, text: 'All went well.', usd: 0.02, cached: false }
    },
    ...model,
  }
  const deps: Deps = {
    jobs,
    table,
    ledger: {},
    saved: () => {},
    mayWrite: () => true,
    machine: () => 'a',
    now: () => Date.now(),
    level: () => 'advanced',
    defaults: () => ({ capUsd: 2, maxRuns: 6 }),
    overBudget: () => w.daily,
    run: (ref) => w.runs.get(ref) ?? { state: 'gone', costUsd: 0 },
    tagged: (t) =>
      [...w.runs].find(
        ([, r]) => r.tag && r.tag.conductor === t.conductor && r.tag.step === t.step && r.tag.attempt === t.attempt,
      )?.[0],
    ticketBusy: () => false,
    pr: (id) => w.prs.get(id),
    repoOf: () => 'o/r',
    startExec: (ids, _repo, tag, _said, o) => {
      w.calls.push(`startExec ${ids.join()}`)
      w.large.push(!!o?.large)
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
    place: () => {},
    tell: () => 'now',
    driveStack: async () => undefined,
    restack: async () => 'ok',
    land: async () => ({ ok: true }),
    grant: (_w, fn) => fn(),
    stop: () => 'stopped',
    note: () => {},
    model: m,
    feed: (_c, text) => w.feed.push(text),
  }
  return { ...w, w, db, jobs, table, engine: new Engine(deps) }
}
type W = ReturnType<typeof world>
const go = async (x: W) => {
  for (let i = 0; i < 5; i++) await x.engine.processDue()
}
const step = (x: W, id: string, s: string) => x.table.get(id)!.plan.steps.find((q) => q.id === s)!
const fail = async (x: W, cid: string, ref: string) => {
  x.runs.get(ref)!.state = 'failed'
  x.jobs.expedite('conductor.tick', cid)
  await go(x)
}
const mk = (x: W) => x.engine.create({ goal: 'ship A-1', targets: { tickets: ['A-1'] }, approve: true })

test('a failed run goes to a decision; retry starts it again (one more run), once per event', async () => {
  const x = world()
  const c = await mk(x)
  await go(x)
  await fail(x, c.id, 'exec:r1')
  assert.equal(x.decisions.length, 1)
  assert.deepEqual(x.decisions[0].options, ['retry', 'retry_large', 'skip', 'ask_user', 'stop'])
  assert.deepEqual(x.calls, ['startExec A-1', 'startExec A-1'])
  assert.equal(step(x, c.id, 's1').attempt, 2)
  assert.equal(step(x, c.id, 's2').state, 'waiting')
  assert.equal(x.table.get(c.id)!.plan.ai!.usd, 0.01) // counted on the conductor, with the plan's cost
  assert.equal(x.table.get(c.id)!.spentUsd, 0.01)
  // ticking again does not ask again about the same event
  await go(x)
  await go(x)
  assert.equal(x.decisions.length, 1)
})

test('retry with the large model starts the run on it; skip skips what follows; stop fails the plan', async () => {
  const x = world()
  x.w.answer = () => ({ ok: true, choice: 'retry_large', reason: 'needs depth', usd: 0.01, cached: false })
  const c = await mk(x)
  await go(x)
  await fail(x, c.id, 'exec:r1')
  assert.deepEqual(x.large, [false, true])
  const y = world()
  y.w.answer = () => ({ ok: true, choice: 'skip', reason: 'not needed', usd: 0, cached: false })
  const d = await mk(y)
  await go(y)
  await fail(y, d.id, 'exec:r1')
  assert.equal(step(y, d.id, 's2').state, 'skipped')
  assert.match(step(y, d.id, 's2').result!, /not needed/)
  assert.equal(y.table.get(d.id)!.status, 'done')
  const z = world()
  z.w.answer = () => ({ ok: true, choice: 'stop', reason: 'wasteful', usd: 0, cached: false })
  const e = await mk(z)
  await go(z)
  await fail(z, e.id, 'exec:r1')
  assert.equal(z.table.get(e.id)!.status, 'failed')
  assert.equal(z.decisions.length, 1) // a stop is final: not judged again under its new words
})

test('an off-list choice, low confidence or no model answer is blocked: needs you, with one button per option', async () => {
  for (const ans of [
    { ok: false, why: 'off-list', message: 'The model chose something that was not on offer.', usd: 0.01 },
    { ok: false, why: 'low-confidence', message: 'Not sure: it might be the network.', usd: 0.01 },
    { ok: false, why: 'signin', message: 'No account is signed in', usd: 0 },
    { ok: true, choice: 'land', reason: 'ship it', usd: 0.01, cached: false }, // the model said ok, the server's list says no
  ] as Decision[]) {
    const x = world()
    x.w.answer = () => ans
    const c = await mk(x)
    await go(x)
    await fail(x, c.id, 'exec:r1')
    const s = step(x, c.id, 's2')
    assert.equal(s.state, 'blocked-needs-you')
    assert.equal(x.table.get(c.id)!.status, 'blocked')
    assert.deepEqual(s.needs!.options, ['retry', 'retry_large', 'skip', 'ask_user', 'stop'])
    assert.equal(x.calls.length, 1) // nothing started on a guess
    const v = viewOf(x.table.get(c.id)!, { advanced: true, holder: true })
    assert.match(v.line, /needs you/)
    // a press without a valid choice is refused; a choice carries on
    assert.throws(() => x.engine.press(c.id, 's2', {}), /Choose one of/)
    assert.throws(() => x.engine.press(c.id, 's2', { choose: 'land' }), /Choose one of/)
    x.engine.press(c.id, 's2', { choose: 'retry' })
    await go(x)
    assert.equal(x.calls.length, 2)
  }
})

test('at most two automatic decisions per step: the third failure needs you', async () => {
  const x = world()
  const c = await mk(x)
  await go(x)
  await fail(x, c.id, 'exec:r1')
  await fail(x, c.id, 'exec:r2')
  assert.equal(x.decisions.length, 2)
  await fail(x, c.id, 'exec:r3')
  assert.equal(x.decisions.length, 2) // not asked a third time
  const s = step(x, c.id, 's2')
  assert.equal(s.state, 'blocked-needs-you')
  assert.match(s.needs!.text, /two automatic decisions/)
  assert.ok(!s.needs!.options!.includes('retry')) // three starts: the executor's own limit, so retry is not offered
})

test('"ask the user" blocks with the model’s line and the remaining options; the model never invents a step', async () => {
  const x = world()
  x.w.answer = () => ({
    ok: true,
    choice: 'ask_user',
    reason: 'The test looks like a real regression.',
    usd: 0,
    cached: false,
  })
  const c = await mk(x)
  await go(x)
  await fail(x, c.id, 'exec:r1')
  const s = step(x, c.id, 's2')
  assert.equal(s.state, 'blocked-needs-you')
  assert.match(s.needs!.text, /real regression/)
  assert.ok(!s.needs!.options!.includes('ask_user'))
  assert.equal(x.table.get(c.id)!.plan.steps.length, 3) // the plan is the same list
})

test('a decision job run again after a restart decides once: the step is not asked about twice', async () => {
  const file = join(dir(), 's.db')
  const x = world(file)
  const c = await mk(x)
  await go(x)
  x.runs.get('exec:r1')!.state = 'failed'
  x.jobs.expedite('conductor.tick', c.id)
  // the tick runs and enqueues the decision, then the process dies before the job is claimed
  x.engine.tick(c.id)
  const key = `${c.id}:s2:${step(x, c.id, 's2').deciding}`
  assert.ok(step(x, c.id, 's2').deciding)
  assert.ok(x.jobs.byKey('conductor.decide', key))
  const y = world(file)
  y.engine.start() // recover: running jobs of this machine are run again
  await go(y)
  assert.equal(y.decisions.length, 1)
  assert.equal(x.decisions.length, 0)
  assert.equal(y.jobs.list().filter((j) => j.kind === 'conductor.decide' && j.key === key).length, 1)
  // the same job again (a reclaim after the answer was written) finds the step decided: no second call
  y.jobs.enqueue('conductor.decide', key, { cid: c.id, step: 's2', hash: key.split(':')[2] })
  await go(y)
  assert.equal(y.decisions.length, 1)
})

test('no model, or a conductor stopped while it waits: nothing is asked', async () => {
  const x = world()
  const c = await mk(x)
  await go(x)
  x.runs.get('exec:r1')!.state = 'failed'
  x.jobs.expedite('conductor.tick', c.id)
  x.engine.tick(c.id) // the tick queues the decision
  await x.engine.stop(c.id)
  await go(x)
  assert.equal(x.decisions.length, 0)
  assert.equal(x.table.get(c.id)!.status, 'stopped')
})

test('over the conductor’s cap the failed step needs you without a model call', async () => {
  const x = world()
  const c = await mk(x)
  await go(x)
  x.table.update(c.id, (q) => {
    q.budgetUsd = 0.05
    q.plan.ai = { usd: 0.05, calls: 1 }
  })
  await fail(x, c.id, 'exec:r1')
  assert.equal(x.decisions.length, 0)
  assert.equal(step(x, c.id, 's2').state, 'blocked-needs-you')
})

test('the report: one model call at the end, stored on the conductor, posted to the feed once, and the facts line when it cannot', async () => {
  const x = world()
  const c = await mk(x)
  await go(x)
  x.runs.get('exec:r1')!.state = 'done'
  x.jobs.expedite('conductor.tick', c.id)
  await go(x)
  await go(x)
  const d = x.table.get(c.id)!
  assert.equal(d.status, 'done')
  assert.equal(x.w.reports, 1)
  assert.equal(d.plan.ai!.report, 'All went well.')
  assert.deepEqual(x.feed, ['All went well.'])
  assert.equal(viewOf(d, { advanced: false, holder: true }).report, 'All went well.')
  assert.equal(d.spentUsd, 0.02)
  // a restart does not write it twice
  x.engine.start()
  await go(x)
  assert.equal(x.w.reports, 1)
  // unavailable: the facts line, still posted once
  const y = world(undefined, { report: async () => ({ ok: false, why: 'cap', message: 'cap', usd: 0 }) })
  const e = await mk(y)
  await go(y)
  y.runs.get('exec:r1')!.state = 'done'
  y.jobs.expedite('conductor.tick', e.id)
  await go(y)
  await go(y)
  assert.match(y.table.get(e.id)!.plan.ai!.report!, /done/)
  assert.equal(y.table.get(e.id)!.plan.ai!.reportBy, 'facts')
  assert.equal(y.feed.length, 1)
})

test('a stopped conductor writes no report', async () => {
  const x = world()
  const c = await mk(x)
  await go(x)
  await x.engine.stop(c.id)
  await go(x)
  assert.equal(x.w.reports, 0)
})

test('plan: the model’s when it can write one (flagged), the deterministic planner when not (flagged, with the reason)', async () => {
  const y = world()
  const p = await y.engine.plan('ship A-1', { tickets: ['A-1'] })
  assert.equal(p.ai.planner, 'fallback')
  assert.equal(p.ai.why, 'No account')
  assert.equal(p.steps[0].kind, 'start_run')
  const spec = [
    { id: 's1', kind: 'start_run' as const, args: { ticket: 'A-1', kind: 'work' } },
    { id: 'r', kind: 'report' as const, after: ['s1'] },
  ]
  const x = world(undefined, { plan: async () => ({ ok: true, steps: spec, usd: 0.03, cached: false, hash: 'h' }) })
  const c = await x.engine.create({ goal: 'ship', targets: { tickets: ['A-1'] } })
  const v = viewOf(c, { advanced: true, holder: true })
  assert.equal(v.planner, 'model')
  assert.equal(c.plan.ai!.usd, 0.03)
  assert.deepEqual(
    c.plan.steps.map((s) => s.id),
    ['s1', 'r'],
  )
  // a rejected plan costs what it cost and falls back
  const z = world(undefined, {
    plan: async () => ({ ok: false, why: 'rejected', message: 'The model’s plan was not used: x.', usd: 0.02 }),
  })
  const f = await z.engine.create({ goal: 'ship', targets: { tickets: ['A-1'] } })
  assert.equal(f.plan.ai!.planner, 'fallback')
  assert.equal(f.plan.ai!.usd, 0.02)
  assert.match(viewOf(f, { advanced: true, holder: true }).plannerNote!, /not used/)
})

test('replan: a new step kind or a new target needs a press; a change inside the same target and kind does not', async () => {
  const x = world()
  const c = await x.engine.create({ goal: 'ship A-1', targets: { tickets: ['A-1'] }, approve: true })
  const plan = x.table.get(c.id)!.plan.steps
  const spec = (extra: StepSpec[] = [], first: object = {}): StepSpec[] => [
    { id: 's1', kind: 'start_run' as const, args: { ticket: 'A-1', kind: 'work', ...first } },
    { id: 's2', kind: 'wait_for' as const, args: { what: 'run', step: 's1' }, after: ['s1'] },
    ...extra,
    { id: plan[2].id, kind: 'report' as const, after: ['s1', 's2'] },
  ]
  // same target, same kind, other args: no press
  x.engine.editPlan(c.id, spec([], { note: 'careful' }))
  assert.equal(step(x, c.id, 's1').state === 'blocked-needs-you', false)
  // a kind the plan lacks (restack), on a PR it never named
  x.engine.editPlan(c.id, spec([{ id: 's9', kind: 'restack', args: { pr: 'o/r#5' } }]))
  assert.equal(step(x, c.id, 's9').state, 'blocked-needs-you')
  assert.equal(step(x, c.id, 's9').needs!.kind, 'press')
  // a kind the plan has, but on a target it never named
  x.engine.editPlan(c.id, spec([{ id: 's9', kind: 'wait_for', args: { what: 'ci', pr: 'o/r#7' } }]))
  assert.equal(step(x, c.id, 's9').state, 'blocked-needs-you')
  assert.match(step(x, c.id, 's9').needs!.text, /new target o\/r#7/)
  // a plan that is still a draft is not approved yet: the approval covers it
  const d = await x.engine.create({ goal: 'ship A-1', targets: { tickets: ['A-1'] } })
  x.engine.editPlan(d.id, [
    ...d.plan.steps.slice(0, 2).map((s) => ({ id: s.id, kind: s.kind, args: s.args, after: s.after })),
    { id: 's9', kind: 'restack' as const, args: { pr: 'o/r#5' } },
    { id: d.plan.steps[2].id, kind: 'report' as const, after: ['s1', 's2', 's9'] },
  ])
  assert.equal(step(x, d.id, 's9').state, 'pending')
  // the model's cost survives an edit
  assert.equal(x.table.get(c.id)!.plan.ai?.planner, 'fallback')
})
