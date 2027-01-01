// A start, end to end through the runner, against the stand-in CLI of the bench (dev/overhaul/bench/claude): no model is
// called. What is held here: nothing that only sorts or plans stands between the request and the agent's process.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'

const tmp = mkdtempSync(join(tmpdir(), 'rd-starts-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.PATH = `${resolve('dev/overhaul/bench')}:${process.env.PATH}`
process.env.STUB_LOG = join(tmp, 'stub.jsonl')
const SMALL_MS = 700 // how long the stand-in's small model takes to answer
process.env.STUB_SMALL_MS = String(SMALL_MS)
process.env.STUB_FIRST_MS = '20'
process.env.STUB_WORK_MS = '200'
// no small-model process started ahead (ask.ts starts one only where memory is free, so on some machines and not
// others; and one started in an earlier test answers with that test's STUB_ROUTE). ask.test.ts covers those.
process.env.DECK_STANDBY = '0'
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'DECK_SLOTS', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
  delete process.env[k]
mkdirSync(join(tmp, 'home', '.claude', 'skills', 'bench-skill'), { recursive: true })
mkdirSync(join(tmp, 'state'), { recursive: true })
writeFileSync(
  join(tmp, 'home', '.claude', 'skills', 'bench-skill', 'SKILL.md'),
  '---\nname: bench-skill\ndescription: A skill for the bench\n---\n',
)
mkdirSync(join(tmp, 'repo'))
execFileSync('git', ['init', '-q', join(tmp, 'repo')])
writeFileSync(process.env.STUB_LOG, '')

const { state, config } = await import('./store.ts')
const runner = await import('./runner.ts')
const { starts } = await import('./startTimes.ts')
config.repos['bench/repo'] = join(tmp, 'repo')
state.settings.maxJobs = 8
config.providers = { ...config.providers, models: { claude: { large: 'opus' } } } as never // the agents' model, told apart from an edit's (sonnet)
after(() => {
  runner.stopAll()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})

type Line = { t: number; what: string; small: boolean; for?: string; model?: string; resume?: boolean }
const lines = () =>
  readFileSync(process.env.STUB_LOG!, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Line)
const until = async <T>(f: () => T | undefined | false, ms = 15_000): Promise<T> => {
  const end = Date.now() + ms
  for (;;) {
    const v = f()
    if (v) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
let n = 0
/** A PR of yours whose agent reported a moment ago, and a reply to it. Resolves with what the stand-in CLI saw, once the PR's run has ended. */
async function reply(said: string, env: Record<string, string> = {}) {
  await until(() => runner.running() === 0)
  await new Promise((r) => setTimeout(r, 50))
  Object.assign(process.env, { STUB_ROUTE: 'edit', STUB_WORK_MS: '200' }, env)
  const id = `bench/repo#${++n}`
  const pr = (state.prs[id] = {
    id,
    repo: 'bench/repo',
    number: n,
    title: 'A pull request',
    url: `https://github.com/bench/repo/pull/${n}`,
    head: `b${n}`,
    base: 'main',
    headSha: 'a'.repeat(40),
    mine: true,
    closed: false,
    job: {
      kind: 'revise',
      sessionId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      state: 'done',
      headSha: 'a'.repeat(40),
      queuedAt: new Date(Date.now() - 60_000).toISOString(),
      endedAt: new Date().toISOString(),
      summary: 'I renamed the helper and the tests pass.',
      sessionCostUsd: 0.4,
    },
  } as never) as import('./store.ts').Pr
  const t0 = Date.now()
  runner.enqueue(pr, 'reply', said, said)
  await until(() => pr.job!.state === 'done' || pr.job!.state === 'failed')
  await until(() => runner.running() === 0)
  const seen = lines().filter((l) => l.t >= t0)
  return {
    pr,
    t0,
    small: seen.filter((l) => l.small && l.what === 'start'),
    agents: seen.filter((l) => !l.small && l.for === id && l.what === 'start'),
    seen: seen.filter((l) => l.small || l.for === id),
  }
}

test('a reply that asks for a small act starts its agent at once, on the edit lane, while the small model sorts it beside', async () => {
  const r = await reply('rename foo to bar')
  assert.equal(r.agents.length, 1)
  assert.equal(r.agents[0].model, 'sonnet')
  assert.equal(r.agents[0].resume, true)
  assert.equal(r.small.length, 1) // sorted beside it
  // (against the small model's own start, never the clock alone: it answers 700 ms after it starts, so an agent that
  // started before that did not wait for it, however long a busy machine takes to start a process)
  const sortedBy = r.small[0].t + SMALL_MS
  assert.ok(
    r.agents[0].t < sortedBy,
    `the agent's process started ${r.agents[0].t - r.small[0].t} ms after the small model's: it waited for its answer (${SMALL_MS} ms)`,
  )
  assert.equal(r.pr.job!.route, 'edit')
  assert.equal(r.pr.job!.state, 'done')
  const kept = starts().starts.find((s) => s.key === r.pr.id)!
  // and the start is kept, stage by stage
  assert.ok(kept.totalMs !== undefined && kept.prepMs! <= kept.totalMs, JSON.stringify(kept))
})

test('real work starts at once on the large model, and nothing sorts it', async () => {
  const r = await reply('implement the retry with backoff in the worker')
  assert.equal(r.small.length, 0)
  assert.equal(r.agents.length, 1)
  assert.equal(r.agents[0].model, 'opus')
  assert.ok(r.agents[0].t - r.t0 < 5000) // (nothing stands before it; the bound is only against a start that hangs)
  assert.equal(r.pr.job!.route, 'change')
})

test('a small act the small model reads as real work is stopped and goes on with the large model, once', async () => {
  const r = await reply('go with option B', { STUB_ROUTE: 'change', STUB_WORK_MS: '2500' })
  assert.equal(r.agents.length, 2)
  assert.equal(r.agents[0].model, 'sonnet')
  assert.equal(r.agents[1].model, 'opus')
  assert.equal(r.agents[1].resume, true) // its conversation, not a new one
  assert.ok(r.seen.some((l) => !l.small && l.what === 'killed'))
  assert.equal(r.small.length, 1)
  assert.equal(r.pr.job!.route, 'change')
  assert.equal(r.pr.job!.escalated, true)
  assert.equal(r.pr.job!.state, 'done')
  assert.ok(runner.activity(r.pr.id).some((a) => /the large model takes it/.test(a.text)))
})

test('a reply that only asks is sorted first: answered from the last report with no agent, or sent to one', async () => {
  const a = await reply('why did the test fail?', { STUB_ROUTE: 'answer' })
  assert.equal(a.agents.length, 0)
  assert.equal(a.small.length, 1)
  assert.equal(a.pr.job!.summary, 'The stub says so.')
  assert.equal(a.pr.job!.route, 'answer')
  assert.equal(starts().starts.find((s) => s.key === a.pr.id)!.ended, 'answered')
  const b = await reply('why did the test fail?', { STUB_ROUTE: 'change' })
  assert.equal(b.agents.length, 1)
  assert.ok(b.agents[0].t - b.t0 >= 700) // after the small model, as before
})

test('a ticket run starts at once and is planned beside: the plan that comes in after its start is told to it between its steps', async () => {
  await until(() => runner.running() === 0)
  const { planFor, planNote } = await import('./router.ts')
  config.exec.command = '/ship {ids}'
  Object.assign(process.env, { STUB_WORK_MS: '1500' })
  runner.planRunsWith(async (run) => {
    const plan = await planFor({
      id: run.ids[0],
      title: 'Make the list sortable',
      description: 'People want to sort the list by date.',
    })
    if (plan) run.plan = plan
  })
  const t0 = Date.now(),
    run = runner.enqueueExec(['BEN-1'], 'bench/repo')!
  const key = `exec:${run.id}`
  const started = await until(() => lines().find((l) => !l.small && l.for === key && l.what === 'start'))
  // (against the small model's own start, as above: it reads the ticket for 700 ms)
  const reads = await until(() => lines().find((l) => l.small && l.t >= t0 && l.what === 'start'))
  assert.ok(
    started.t < reads.t + SMALL_MS,
    `the run's process started ${started.t - reads.t} ms after the small model's: it waited for its plan (${SMALL_MS} ms)`,
  )
  await until(() => run.state === 'done')
  const plan = run.plan as import('./router.ts').Plan | undefined
  assert.ok(plan?.steps.length) // planned beside
  // told to the agent on its stdin: its first line is the prompt, the second the plan
  const told = lines()
    .filter((l) => !l.small && l.for === key && l.what === 'stdin')
    .map((l) => (l as Line & { text: string }).text)
    .join('')
  assert.ok(told.includes(planNote(plan).trim().slice(0, 60)), told.slice(0, 300))
  assert.ok(!run.planning)
})

test('a run sent to a machine that turns out full is placed again at once, here: no minute waited, nothing counted against it', async () => {
  await until(() => runner.running() === 0)
  const { createServer } = await import('node:http')
  const { machines } = await import('./machines.ts')
  const asked: string[] = []
  // a machine that looked empty when it was last asked, and is full when the run arrives: it says so as a code, with how it stands
  const now = { name: 'win', slots: 1, running: 1, freeMb: 9000, takes: ['review', 'publish-gate'] }
  const win = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`)
    res.writeHead(req.url === '/run' ? 409 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(req.url === '/run' ? { error: 'win is full', code: 'busy', status: now } : now))
  })
  await new Promise<void>((ok) => win.listen(0, '127.0.0.1', ok))
  machines.set('win', {
    name: 'win',
    base: `http://127.0.0.1:${(win.address() as import('node:net').AddressInfo).port}`,
    seen: Date.now(),
    status: { ...now, slots: 50, running: 0 },
  })
  Object.assign(process.env, { STUB_WORK_MS: '200' })
  const id = `bench/repo#${++n}`
  const pr = (state.prs[id] = {
    id,
    repo: 'bench/repo',
    number: n,
    title: 'A pull request',
    url: `https://github.com/bench/repo/pull/${n}`,
    head: `b${n}`,
    base: 'main',
    headSha: 'a'.repeat(40),
    mine: false,
    closed: false,
  } as never) as import('./store.ts').Pr
  const t0 = Date.now()
  runner.enqueue(pr)
  const started = await until(() => lines().find((l) => !l.small && l.for === id && l.what === 'start'))
  assert.deepEqual(
    asked.filter((a) => a === 'POST /run'),
    ['POST /run'],
  ) // sent there once
  assert.ok(
    started.t - t0 < 2000,
    `placed again ${started.t - t0} ms after it was asked for (it waited a fixed minute before)`,
  )
  await until(() => pr.job!.state === 'done')
  assert.ok(!pr.job!.continued && !pr.job!.notBefore) // not a failure of the run's
  assert.equal(machines.get('win')!.status!.running, 1) // and the machine's room is known from its answer
  const kept = starts().starts.filter((s) => s.key === id)
  assert.deepEqual(kept.map((s) => s.ended ?? 'started').sort(), ['busy', 'started']) // both goes are in the measure
  machines.clear()
  win.close()
})

test('an account and model picked for the work is what its runs start on, whoever starts them; reset, the app’s', async () => {
  const { holdsPicks, setOwnPick } = await import('./ownPick.ts')
  const held: { account?: { account: string; model?: string } } = {} // (its Work: works.test.ts)
  holdsPicks({ read: () => held.account, hold: () => held, members: (key) => [{ key, label: key }] })
  config.level = 'advanced'
  const id = `bench/repo#${n + 1}`
  const started = reply('implement the retry with backoff in the worker') // (makes the PR, and waits for the one before)
  const first = await started
  assert.equal(first.agents[0].model, 'opus')
  const on = `pr:${id}`
  setOwnPick(on, { account: 'claude', model: 'haiku' })
  const again = async () => {
    const t0 = Date.now()
    await until(() => runner.running() === 0)
    runner.enqueue(first.pr, 'revise') // (no words of yours: Concierge's own next step)
    await until(() => lines().some((l) => l.t >= t0 && !l.small && l.for === id && l.what === 'start'))
    await until(() => first.pr.job!.state === 'done' || first.pr.job!.state === 'failed')
    await until(() => runner.running() === 0)
    return lines().find((l) => l.t >= t0 && !l.small && l.for === id && l.what === 'start')!.model
  }
  assert.equal(await again(), 'haiku')
  // what waits to start follows a change of mind
  const job = first.pr.job!
  Object.assign(job, { state: 'queued', pick: { account: 'claude', model: 'haiku' } })
  setOwnPick(on, undefined)
  assert.equal(job.pick, undefined)
  job.state = 'done'
  assert.equal(await again(), 'opus')
  config.level = 'basic'
})
