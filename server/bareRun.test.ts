// A run never shows as running with nothing behind it. Through the runner, against the stand-in CLI of the bench
// (dev/overhaul/bench/claude): no model is called. What is held here: a run that may not start yet stays queued and says
// why; a reply goes to its agent when its sorting does not answer; and a run found running with no process is picked up.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'

const tmp = mkdtempSync(join(tmpdir(), 'rd-bare-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
// a `gemini` that only fails comes first: nothing here may reach a real one
mkdirSync(join(tmp, 'bin'))
writeFileSync(join(tmp, 'bin', 'gemini'), '#!/bin/sh\nexit 1\n')
chmodSync(join(tmp, 'bin', 'gemini'), 0o755)
process.env.PATH = `${join(tmp, 'bin')}:${resolve('dev/overhaul/bench')}:${process.env.PATH}`
process.env.STUB_LOG = join(tmp, 'stub.jsonl')
process.env.STUB_FIRST_MS = '20'
process.env.STUB_WORK_MS = '200'
process.env.DECK_STANDBY = '0'
process.env.DECK_SORT_MS = '300' // how long a reply waits for its sorting (prRuns.ts)
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'DECK_SLOTS', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
  delete process.env[k]
mkdirSync(join(tmp, 'state'), { recursive: true })
mkdirSync(join(tmp, 'home'), { recursive: true })
for (const repo of ['repo', 'held']) {
  mkdirSync(join(tmp, repo))
  execFileSync('git', ['init', '-q', join(tmp, repo)])
}
// an account whose tool can't be held to a list of tools, signed in as far as Concierge can tell
mkdirSync(join(tmp, 'gem', '.gemini'), { recursive: true })
writeFileSync(join(tmp, 'gem', '.gemini', 'oauth_creds.json'), JSON.stringify({ refresh_token: 'none' }))
writeFileSync(process.env.STUB_LOG, '')

const { state, config } = await import('./store.ts')
const runner = await import('./runner.ts')
const { audit } = await import('./audit.ts')
config.repos['bench/repo'] = join(tmp, 'repo')
config.repos['bench/held'] = join(tmp, 'held')
config.accounts = [{ id: 'gem', label: 'Gemini', kind: 'gemini', home: join(tmp, 'gem') }] as never
state.settings.maxJobs = 8
after(() => {
  runner.stopAll()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})

type Line = { t: number; what: string; small: boolean; for?: string; resume?: boolean }
const lines = () =>
  readFileSync(process.env.STUB_LOG!, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Line)
const started = (id: string) => lines().filter((l) => !l.small && l.for === id && l.what === 'start')
const until = async <T>(f: () => T | undefined | false, ms = 8000): Promise<T> => {
  const end = Date.now() + ms
  for (;;) {
    const v = f()
    if (v) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
let n = 0
const pull = (repo: string, mine: boolean, job?: Partial<import('./store.ts').Job>) => {
  const id = `${repo}#${++n}`
  return (state.prs[id] = {
    id,
    repo,
    number: n,
    title: 'A pull request',
    url: `https://github.com/${repo}/pull/${n}`,
    head: `b${n}`,
    base: 'main',
    headSha: 'a'.repeat(40),
    mine,
    closed: false,
    ...(job && {
      job: {
        kind: 'revise',
        sessionId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        headSha: 'a'.repeat(40),
        queuedAt: new Date(Date.now() - 600_000).toISOString(),
        ...job,
      },
    }),
  } as never) as import('./store.ts').Pr
}
const facts = (runs: { key: string; bareMs: number }[]) => ({
  goes: {},
  watches: {},
  replies: {},
  holder: () => ({ state: 'running' }),
  running: () => false,
  sides: [],
  runs,
})

test('a run its account may not take while publishing is off waits in the queue and says why: it is never marked running', async () => {
  config.repoAccounts = { 'bench/held': 'gem' } as never // publishing is off (the default), and this repository's runs go to Gemini
  const pr = pull('bench/held', false)
  runner.enqueue(pr)
  await new Promise((r) => setTimeout(r, 400)) // the queue has looked at it by now
  assert.equal(pr.job!.state, 'queued')
  assert.equal(pr.job!.startedAt, undefined)
  assert.equal(pr.job!.error, undefined)
  assert.match(
    runner.queuedWhy(pr.job!, 'review', undefined, pr.repo).why,
    /^Gemini can't take it now: publishing is off/,
  )
  assert.deepEqual(runner.bareRuns(), []) // and a queued run is none of the self-check's business
  // a Claude account takes it: it starts
  config.repoAccounts = {}
  runner.pump()
  await until(() => pr.job!.state === 'done')
  assert.equal(started(pr.id).length, 1)
})

test('a reply whose sorting never answers goes to its agent after a moment', async () => {
  await until(() => runner.running() === 0)
  process.env.STUB_SMALL_MS = '20000' // the small model takes far longer than the reply waits for it
  const pr = pull('bench/repo', true, {
    state: 'done',
    endedAt: new Date().toISOString(),
    summary: 'I renamed the helper and the tests pass.',
    sessionCostUsd: 0.4,
  })
  runner.enqueue(pr, 'reply', 'why did the test fail?', 'why did the test fail?')
  await until(() => pr.job!.state === 'done')
  assert.equal(started(pr.id).length, 1)
  assert.equal(pr.job!.route, 'change') // the full agent, as when its sorting fails
})

test('a run that shows as running with no process, no launch and no lease behind it is picked up once that has lasted', async () => {
  await until(() => runner.running() === 0)
  process.env.STUB_SMALL_MS = '100'
  process.env.STUB_WORK_MS = '1500'
  // one that works: its process is behind it
  const live = pull('bench/repo', true, { state: 'done', endedAt: new Date().toISOString(), sessionCostUsd: 0.4 })
  runner.enqueue(live, 'reply', 'implement the retry with backoff in the worker', 'implement the retry')
  await until(() => started(live.id).length)
  // and one left running by a start that never got a process
  const bare = pull('bench/repo', true, { state: 'running', startedAt: new Date(Date.now() - 600_000).toISOString() })
  const t0 = Date.now()
  assert.deepEqual(runner.bareRuns(t0), [
    { key: live.id, bareMs: 0 },
    { key: bare.id, bareMs: 0 }, // seen bare for the first time: its time counts from here
  ])
  assert.deepEqual(audit(facts(runner.bareRuns(t0 + 60_000)) as never), []) // a start may take that long
  const found = audit(facts(runner.bareRuns(t0 + 5 * 60_000)) as never)
  assert.deepEqual(
    found.map((f) => [f.rule, f.key, f.fix]),
    [['run-no-process', bare.id, { kind: 'pick-up', run: bare.id }]],
  )
  await runner.pickUpBare(bare.id)
  // the way a restart's cut is: back in the queue to continue its conversation, counted, and said
  assert.equal(bare.job!.continued, 1)
  await until(() => bare.job!.state === 'done')
  assert.equal(started(bare.id)[0].resume, true)
  assert.ok(runner.activity(bare.id).some((a) => /It continues where it left off \(restart 1 of 3\)/.test(a.text)))
  await until(() => live.job!.state === 'done')
  assert.equal(started(live.id).length, 1) // the one at work was left alone
  await runner.pickUpBare(live.id) // and one that ended meanwhile is not touched
  assert.equal(live.job!.state, 'done')
})
