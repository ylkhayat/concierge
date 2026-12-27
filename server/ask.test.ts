// The gateway for small model calls (ask.ts), against the stand-in CLI of the bench: no model is called.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'

const tmp = mkdtempSync(join(tmpdir(), 'rd-ask-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.PATH = `${resolve('dev/overhaul/bench')}:${process.env.PATH}`
process.env.STUB_LOG = join(tmp, 'stub.jsonl')
process.env.STUB_SMALL_MS = '150'
process.env.DECK_STANDBY_MIN_MB = '0' // a process is started ahead whatever memory this machine has free
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'DECK_STANDBY', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
  delete process.env[k]
mkdirSync(join(tmp, 'home'), { recursive: true })
mkdirSync(join(tmp, 'state'), { recursive: true })
writeFileSync(process.env.STUB_LOG, '')

const { ask, askStats, forgetAnswers, stopStandby } = await import('./ask.ts')
const { state, addSpend } = await import('./store.ts')
const { LIMIT_MS } = await import('./launches.ts')
const { isTimeout } = await import('./errors.ts')
const { judge, verdictOf } = await import('./judge.ts')
const { summarise } = await import('./gists.ts')
after(() => {
  stopStandby()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})

type Line = { t: number; what: string; small: boolean; ahead?: boolean; waited?: number; text?: string }
const lines = () =>
  readFileSync(process.env.STUB_LOG!, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Line)
/** How many questions reached the model: a process started for one, or one started ahead that was given its question. */
const started = () => lines().filter((l) => (l.what === 'start' && !l.ahead) || l.what === 'asked ahead').length
const SCHEMA = { type: 'object', required: ['route'], properties: { route: { type: 'string' } } }
const q = (prompt: string, more: object = {}) => ({ prompt, schema: SCHEMA, system: 'Sort it.', ...more })

test('the same question is asked once: again within ten minutes it is answered from memory, for nothing', async () => {
  const a = await ask<{ route: string }>(q('one'))
  assert.deepEqual(a.out, { route: 'edit' })
  assert.equal(a.costUsd, 0.001)
  assert.equal(a.cached, undefined)
  const b = await ask<{ route: string }>(q('one'))
  assert.deepEqual(b.out, { route: 'edit' })
  assert.equal(b.costUsd, 0)
  assert.equal(b.cached, true) // a caller that counts spend adds nothing twice
  assert.equal(started(), 1)
  // another question, other instructions or another schema is another call
  await ask(q('one', { system: 'Sort it otherwise.' }))
  assert.equal(started(), 2)
  // asked again on purpose: a new call, and its answer is not what the next asker gets from memory
  await ask(q('one', { fresh: true }))
  assert.equal(started(), 3)
})

test('two askers of one question at the same moment share one call', async () => {
  const before = started()
  const [a, b] = await Promise.all([ask<{ route: string }>(q('shared')), ask<{ route: string }>(q('shared'))])
  assert.deepEqual(a.out, b.out)
  assert.equal(started() - before, 1)
  assert.equal([a, b].filter((x) => x.costUsd > 0).length, 1) // paid once
})

test('a longer piece written with tools is asked again to get another: never from memory', async () => {
  const before = started()
  await ask(q('write the card', { model: 'sonnet' }))
  await ask(q('write the card', { model: 'sonnet' }))
  assert.equal(started() - before, 2)
})

test('a kind of question asked twice gets its next process started ahead: that call only sends its prompt', async () => {
  forgetAnswers()
  stopStandby()
  const kind = { system: 'Sort this kind.' }
  await ask(q('first', kind))
  await ask(q('second', kind)) // asked twice in five minutes: the next one's process starts beside this call
  assert.equal(askStats().standingBy, 1)
  const waiting = lines()
    .filter((l) => l.what === 'start' && l.ahead)
    .at(-1)!
  await new Promise((r) => setTimeout(r, 120))
  const t = Date.now()
  const third = await ask<{ route: string }>(q('third', kind))
  assert.deepEqual(third.out, { route: 'edit' })
  const took = lines().find((l) => l.what === 'asked ahead' && l.text === 'third')!
  assert.ok(took, 'the process started ahead got the question on its stdin')
  assert.ok(waiting.t < t && took.waited! >= 100) // it was there before the question was
  assert.ok(askStats().ahead >= 1)
  // one question per process: the one started ahead answered `third` and is gone; another stands by for the next
  stopStandby()
  assert.equal(askStats().standingBy, 0)
})

test("today's budget holds for small calls: reached, a new one is refused, and what is in memory is still answered", async () => {
  await ask(q('kept before the budget ran out'))
  state.settings.dailyBudgetUsd = 0.5
  addSpend(1, 'claude')
  await assert.rejects(ask(q('a new question')), /budget is reached/)
  assert.equal((await ask(q('kept before the budget ran out'))).cached, true)
  state.settings.dailyBudgetUsd = undefined as never
})

test('calls that hang are ended at their limit and give their places back: the next call is answered', async () => {
  const limit = LIMIT_MS.small,
    quick = process.env.STUB_SMALL_MS
  LIMIT_MS.small = 1500
  process.env.STUB_SMALL_MS = '600000'
  try {
    const hung = [1, 2, 3, 4].map((n) => ask(q(`hangs ${n}`, { system: `Hang ${n}.` })))
    const all = Promise.allSettled(hung)
    LIMIT_MS.small = limit
    process.env.STUB_SMALL_MS = quick
    const next = ask<{ route: string }>(q('behind them', { system: 'Wait.' }))
    assert.equal(askStats().waiting, 1)
    for (const r of await all) assert.ok(r.status === 'rejected' && isTimeout(r.reason), JSON.stringify(r))
    assert.deepEqual((await next).out, { route: 'edit' })
  } finally {
    LIMIT_MS.small = limit
    process.env.STUB_SMALL_MS = quick
  }
})

test('the sync goes on without a verdict when the call hangs, and makes no other call for a while', async () => {
  const limit = LIMIT_MS.small,
    quick = process.env.STUB_SMALL_MS
  LIMIT_MS.small = 1000
  process.env.STUB_SMALL_MS = '600000'
  try {
    await judge([{ id: 'c1', body: 'Is this right?' }])
    assert.equal(verdictOf('c1'), undefined) // not judged: it counts as waiting
    const before = started()
    await judge([{ id: 'c2', body: 'And this?' }])
    await summarise(['A long comment. '.repeat(100)])
    assert.equal(started(), before)
  } finally {
    LIMIT_MS.small = limit
    process.env.STUB_SMALL_MS = quick
  }
})
