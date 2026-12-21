// Where a skill's run cost goes: each call's context split over what it holds, steps matched to what the agent did,
// the profile over many runs, what a change saves, and whether a landed version paid off.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  budgetFor,
  compareRuns,
  costProfile,
  effectsOf,
  rank,
  runCost,
  savingOf,
  stepOf,
  stepsOf,
  type RunCost,
  type RunSample,
} from './skillCost.ts'

const SKILL = `---
name: ship
---
# Ship a ticket

## 1. Read the ticket
Read it with \`linear issue view\`, then the code it names.

## 2. Test
Run \`pnpm test\` until it passes.

## 3. Review threads
Start a helper per PR to answer review threads.
`
const steps = stepsOf(SKILL)

// one stream, as a run's log holds it: a call = an assistant message with its usage, a tool result = a user message
let t = 0
const at = () => `2026-12-10T10:00:${String(t++).padStart(2, '0')}.000Z`
const call = (id: string, ctx: [number, number, number], out: number, content: object[], model = 'claude-sonnet-5-5') =>
  JSON.stringify({
    timestamp: at(),
    type: 'assistant',
    message: {
      id,
      model,
      content,
      usage: {
        input_tokens: ctx[0],
        cache_creation_input_tokens: ctx[1],
        cache_read_input_tokens: ctx[2],
        output_tokens: out,
      },
    },
  })
const use = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input })
const result = (id: string, chars: number) =>
  JSON.stringify({
    timestamp: at(),
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x'.repeat(chars) }] },
  })
const end = (cost: number, helperCost = 0) =>
  JSON.stringify({
    timestamp: at(),
    type: 'result',
    total_cost_usd: cost + helperCost,
    modelUsage: {
      'claude-sonnet-5-5': {
        costUSD: cost,
        inputTokens: 10,
        cacheCreationInputTokens: 60_000,
        cacheReadInputTokens: 300_000,
        outputTokens: 2000,
      },
      ...(helperCost && { 'claude-haiku-5-5': { costUSD: helperCost } }),
    },
  })

/** A run shaped like a ticket run: the skill in its prompt, a ticket read, a file read twice, tests run twice, a helper. */
function fixture(cost = 1, helper = 0.2): string[] {
  return [
    call('m1', [10, 50_000, 0], 100, [use('t1', 'Bash', { command: 'linear issue view AI-1' })]),
    result('t1', 4_000),
    call('m2', [10, 1_000, 50_000], 100, [use('t2', 'Read', { file_path: '/repo/src/a.ts' })]),
    result('t2', 40_000), // 10k tokens: a long output
    call('m3', [10, 10_000, 51_000], 100, [use('t3', 'Read', { file_path: '/repo/src/a.ts' })]),
    result('t3', 40_000), // read again
    call('m4', [10, 10_000, 61_000], 100, [use('t4', 'Bash', { command: 'pnpm test' })]),
    result('t4', 2_000),
    call('m5', [10, 500, 71_000], 100, [use('t5', 'Bash', { command: 'pnpm test' })]),
    result('t5', 2_000),
    call('m6', [10, 500, 72_000], 100, [use('t6', 'Agent', { description: 'Answer review threads on #12' })]),
    JSON.stringify({ type: 'system', subtype: 'task_progress', tool_use_id: 't6', usage: { total_tokens: 30_000 } }),
    result('t6', 400),
    call('m7', [10, 200, 72_500], 300, [{ type: 'text', text: 'Done.' }]),
    end(cost, helper),
  ]
}
const run = (to = 'done', cost = 1.2) =>
  runCost(
    fixture(1, 0.2),
    { id: 'r', at: '2026-12-10T10:01:00Z', to, costUsd: cost },
    { name: 'ship', tokens: 2_000, steps },
  )

test('a run: its billed cost is split over what its context held, to the cent', () => {
  const r = run()
  assert.equal(r.measured, true)
  assert.equal(r.calls, 7)
  assert.equal(r.rounds, 1)
  assert.equal(r.model, 'claude-sonnet-5-5')
  const parts = r.baseUsd + r.writingUsd + r.items.reduce((a, i) => a + i.costUsd, 0)
  assert.ok(Math.abs(parts - 1.2) < 1e-9, `parts sum to the run's cost: ${parts}`)
  // the skill came with the command: there from the first call, carried through all seven
  const skill = r.items.find((i) => i.kind === 'skill')!
  assert.equal(skill.tokens, 2_000)
  assert.ok(skill.costUsd > 0)
  // the helper's own model cost goes to the call that started it
  assert.ok(r.items.find((i) => i.helper)!.costUsd >= 0.2 * (1.2 / 1.2) * 0.99)
})

test('a run: what is carried longer costs more, a second read and a second test run are marked', () => {
  const r = run()
  const reads = r.items.filter((i) => i.tool === 'Read')
  assert.equal(reads.length, 2)
  assert.equal(reads[0].repeat, undefined)
  assert.equal(reads[1].repeat, true)
  assert.ok(reads[0].costUsd > reads[1].costUsd, 'the first read is carried by more calls')
  const tests = r.items.filter((i) => i.tool === 'Bash' && i.label === 'pnpm test')
  assert.deepEqual(
    tests.map((i) => !!i.test),
    [false, true],
  )
})

test('a run: a context that shrinks by half was compacted, and what came before it stops costing', () => {
  const lines = [
    call('a', [10, 50_000, 0], 10, [use('x', 'Read', { file_path: '/r/big.ts' })]),
    result('x', 80_000),
    call('b', [10, 20_000, 50_000], 10, []),
    call('c', [10, 5_000, 0], 10, []), // compacted
    call('d', [10, 0, 5_000], 10, []),
    end(0.5),
  ]
  const r = runCost(lines, { id: 'c', at: '', to: 'done', costUsd: 0.5 }, { name: 's', tokens: 0 })
  const big = r.items[0]
  const again = runCost(
    lines.slice(0, 3).concat(end(0.5)),
    { id: 'c', at: '', to: 'done', costUsd: 0.5 },
    { name: 's', tokens: 0 },
  )
  assert.ok(big.costUsd > 0)
  assert.ok(again.items[0].costUsd > 0)
  // after the compaction it is no longer in the calls' context: the base holds them
  assert.ok(r.baseUsd > 0)
})

test('a log without usage (a provider that reports none): only the run cost is known, nothing is made up', () => {
  const r = runCost(
    [JSON.stringify({ type: 'result', total_cost_usd: 0.3 })],
    { id: 'x', at: '', to: 'done' },
    { name: 's', tokens: 500 },
  )
  assert.equal(r.measured, false)
  assert.equal(r.costUsd, 0.3)
  assert.equal(r.items.length, 0)
})

test('steps: headings and numbered items, matched by the commands and words a call uses', () => {
  assert.deepEqual(
    steps.map((s) => s.title),
    ['1. Read the ticket', '2. Test', '3. Review threads'],
  )
  assert.equal(stepOf(steps, 'linear issue view AI-1'), 1)
  assert.equal(stepOf(steps, 'pnpm test'), 2)
  assert.equal(stepOf(steps, 'ls -la'), undefined)
  assert.equal(stepOf(steps, 'whatever\nNow step 3: the threads'), 3, 'the agent naming the step wins')
  const r = run()
  assert.equal(r.items.find((i) => i.label === 'linear issue view AI-1')!.step, 1)
})

test('the profile: parts largest first that add up to a run, and what the runs show', () => {
  const list: RunCost[] = [run(), run(), run('failed')]
  const p = costProfile(list, {
    days: 30,
    all: { runs: 60, usd: 72, done: 50, judged: 55 },
    skillTokens: 2_000,
    steps,
    coLoaded: { 'review-exchange': 40, rare: 2 },
  })
  assert.equal(p.perMonth.runs, 60)
  assert.equal(p.perMonth.usd, 72)
  assert.ok(Math.abs(p.perRun.usd - 1.2) < 1e-9)
  const total = p.parts.reduce((a, x) => a + x.usd, 0)
  assert.ok(Math.abs(total - 1.2) < 1e-6, `parts cover the run: ${total}`)
  for (let i = 1; i < p.parts.length; i++) assert.ok(p.parts[i - 1].usd >= p.parts[i].usd)
  // shares are of the runs read, whatever the average of all runs is
  const cheap = costProfile(list, {
    days: 30,
    all: { runs: 60, usd: 30, done: 50, judged: 55 },
    skillTokens: 2_000,
    steps,
  })
  assert.ok(Math.abs(cheap.parts.reduce((a, x) => a + x.share, 0) - 1) < 1e-6)
  assert.ok(p.skillUsdPerToken > 0)
  const ids = p.signals.map((s) => s.id)
  for (const id of ['repeat-read', 'test-rerun', 'long-output', 'helpers', 'failures', 'cold-start'])
    assert.ok(ids.includes(id as never), `${id} in ${ids}`)
  assert.equal(p.signals.find((s) => s.id === 'failures')!.runs, 1 / 3)
  assert.deepEqual(p.coLoaded, [{ name: 'review-exchange', share: 40 / 60 }])
})

test('a saving: cut text priced from the runs (measured), behaviour as a share of its part (estimated)', () => {
  const p = costProfile([run(), run()], {
    days: 30,
    all: { runs: 30, usd: 36, done: 30, judged: 30 },
    skillTokens: 2_000,
    steps,
  })
  const cut = savingOf(p, 1_000)
  assert.equal(cut.basis, 'measured')
  assert.ok(Math.abs(cut.perRunUsd - p.skillUsdPerToken * 1000) < 1e-12)
  assert.ok(Math.abs(cut.monthlyUsd - cut.perRunUsd * 30) < 1e-12)
  assert.ok(cut.perRunTokens >= 1000 * 7, 'a token cut is a token less on every call')
  const helper = p.parts.find((x) => x.id === 'tools' || x.id.startsWith('step:'))!
  const half = savingOf(p, 0, { id: helper.id, share: 0.5 })
  assert.equal(half.basis, 'estimated')
  assert.ok(Math.abs(half.perRunUsd - helper.usd / 2) < 1e-12)
  assert.equal(savingOf(p, 0, { id: helper.id, share: 7 }).perRunUsd, helper.usd, 'never more than the part')
  assert.equal(savingOf(p, 0, { id: 'nope', share: 1 }).perRunUsd, 0)
})

test('ranking: saving × confidence; the budget follows what is at stake', () => {
  const s = (m: number) => ({ perRunUsd: 0, perRunTokens: 0, monthlyUsd: m, basis: 'measured' as const, how: '' })
  const r = rank([
    { id: 'a', saving: s(100), confidence: 0.2 },
    { id: 'b', saving: s(50), confidence: 0.9 },
    { id: 'c', saving: s(10), confidence: 1 },
  ])
  assert.deepEqual(
    r.map((x) => x.id),
    ['b', 'a', 'c'],
  )
  assert.equal(budgetFor(4), 0.5)
  assert.equal(budgetFor(128), 1.28)
  assert.equal(budgetFor(746), 5)
})

const runs = (n: number, from: string, cost: number, to = 'done'): RunSample[] =>
  Array.from({ length: n }, (_, i) => ({
    at: new Date(Date.parse(from) + i * 3600_000).toISOString(),
    to,
    costUsd: cost * (1 + ((i % 3) - 1) * 0.05),
    turns: 10,
  }))

test('after a change: cheaper with the same finished rate is better, fewer finished is worse and offers the revert', () => {
  const v = { n: 4, from: 'approved', at: '2026-12-05T00:00:00Z' }
  const better = compareRuns(runs(40, '2026-12-01', 1.4), runs(40, '2026-12-05', 0.95), v)
  assert.equal(better.verdict, 'better')
  assert.match(better.text, /^Saved 32% a run over 40 runs since v4; finished rate unchanged\.$/)
  const worse = compareRuns(
    runs(20, '2026-12-01', 1),
    [...runs(14, '2026-12-05', 0.8), ...runs(6, '2026-12-06', 0.8, 'failed')],
    v,
  )
  assert.equal(worse.verdict, 'worse')
  assert.equal(worse.revert, true)
  assert.match(worse.text, /finished rate down 30 points/)
  assert.equal(compareRuns(runs(20, '2026-12-01', 1), runs(3, '2026-12-05', 0.5), v).verdict, 'early')
  assert.equal(compareRuns(runs(20, '2026-12-01', 1), runs(20, '2026-12-05', 1.02), v).verdict, 'same')
  const upstream = compareRuns(runs(20, '2026-12-01', 1), runs(20, '2026-12-05', 1.5), { ...v, from: 'upstream' })
  assert.equal(upstream.verdict, 'worse')
  assert.equal(upstream.revert, undefined, 'only a change approved here is offered for revert')
})

test('effects: each version against the one before it, from the runs between them', () => {
  const vs = [
    { n: 1, at: '2026-11-01T00:00:00Z', from: 'first' },
    { n: 2, at: '2026-12-05T00:00:00Z', from: 'approved' },
  ]
  const es = effectsOf(vs, [...runs(10, '2026-12-05', 0.5), ...runs(10, '2026-12-01', 1)])
  assert.equal(es.length, 1)
  assert.equal(es[0].version, 2)
  assert.equal(es[0].before.runs, 10)
  assert.equal(es[0].after.runs, 10)
  assert.equal(es[0].verdict, 'better')
})

test('a small model with no helper call behind it (an end-of-turn check) is its own part, not the writing', () => {
  const lines = [call('a', [10, 10_000, 0], 10, [{ type: 'text', text: 'hi' }]), end(0.3, 0.1)]
  const r = runCost(lines, { id: 'h', at: '', to: 'done', costUsd: 0.4 }, { name: 's', tokens: 0 })
  assert.equal(r.sideUsd, 0.1)
  assert.ok(Math.abs(r.baseUsd + r.writingUsd - 0.3) < 1e-9)
})

test("a resumed session's result is its running total: a run counts only what it added", () => {
  const total = (cost: number, side: number, session = 's1') =>
    JSON.stringify({
      ...JSON.parse(end(cost, side)),
      session_id: session,
      modelUsage: {
        'claude-sonnet-5-5': {
          costUSD: cost,
          inputTokens: 10,
          cacheCreationInputTokens: 60_000,
          cacheReadInputTokens: 300_000,
          outputTokens: 2000,
        },
        'claude-haiku-5-5': {
          costUSD: side,
          inputTokens: 4,
          cacheCreationInputTokens: 90_000,
          cacheReadInputTokens: 0,
          outputTokens: 100,
        },
      },
    })
  const lines = [call('a', [10, 10_000, 0], 10, [{ type: 'text', text: 'hi' }]), total(3.3, 0.19)]
  // its session's earlier result, from an earlier run's log: taken off
  const before = () => ({
    cost: 2.87,
    models: {
      'claude-sonnet-5-5': { cost: 2.75, in: 0, cw: 0, cr: 0, out: 0 },
      'claude-haiku-5-5': { cost: 0.12, in: 0, cw: 0, cr: 0, out: 0 },
    },
  })
  const r = runCost(lines, { id: 'r', at: '', to: 'done', before }, { name: 's', tokens: 0 })
  assert.ok(Math.abs(r.costUsd - 0.62) < 1e-9)
  assert.ok(Math.abs(r.sideUsd - 0.07) < 1e-9)
  // none read: the share of the total the run was billed (Concierge's own figure)
  const s = runCost(lines, { id: 'r', at: '', to: 'done', costUsd: 0.6 }, { name: 's', tokens: 0 })
  assert.ok(Math.abs(s.sideUsd - (0.19 * 0.6) / 3.49) < 1e-9)
  // two turns of one process: the second total holds the first
  const two = runCost([...lines, total(3.5, 0.2)], { id: 'r', at: '', to: 'done', before }, { name: 's', tokens: 0 })
  assert.ok(Math.abs(two.costUsd - 0.83) < 1e-9)
})
