// A machine of several that starts from a copy of its state starts no run on it before the others were asked for the
// newest (store.ts OnCopy), and what works for an entry that state replaces is stopped. Through the runner, against the
// stand-in CLI of the bench (dev/overhaul/bench/claude): no model is called.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { StateDb } from './db.ts'

const tmp = mkdtempSync(join(tmpdir(), 'rd-oncopy-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.PATH = `${resolve('dev/overhaul/bench')}:${process.env.PATH}`
process.env.STUB_LOG = join(tmp, 'stub.jsonl')
process.env.STUB_FIRST_MS = '20'
process.env.STUB_WORK_MS = '200'
process.env.DECK_STANDBY = '0'
process.env.CONCIERGE_FLEET = resolve('server/testdata/fleet-test.mjs')
process.env.DECK_NAME = 'win'
process.env.HOLDER = 'win'
for (const k of [
  'HOLDER_FILE',
  'DECK_MACHINE',
  'DECK_ROLE',
  'DECK_SLOTS',
  'ANTHROPIC_API_KEY',
  'CLAUDE_CODE_OAUTH_TOKEN',
])
  delete process.env[k]
mkdirSync(join(tmp, 'state', 'concierge'), { recursive: true })
mkdirSync(join(tmp, 'home'), { recursive: true })
execFileSync('git', ['init', '-q', join(tmp, 'repo')])
writeFileSync(process.env.STUB_LOG, '')

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const pull = (n: number, job: Record<string, unknown>) => ({
  id: `bench/repo#${n}`,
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
    headSha: 'a'.repeat(40),
    queuedAt: minutesAgo(10),
    ...job,
  },
})
// the state file is a copy: a run was queued and another going when it was made
const was = new StateDb(join(tmp, 'was.db'))
was.write([
  { key: 'prs/bench/repo#1', value: JSON.stringify(pull(1, { state: 'queued' })) },
  { key: 'prs/bench/repo#2', value: JSON.stringify(pull(2, { state: 'running', startedAt: minutesAgo(9) })) },
])
was.snapshot(join(tmp, 'state', 'concierge', 'state.win.db'))
was.close()

const store = await import('./store.ts')
const runner = await import('./runner.ts')
const { state, config } = store
config.repos['bench/repo'] = join(tmp, 'repo')
state.settings.maxJobs = 8
after(() => {
  runner.stopAll()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})
const started = (n: number) =>
  readFileSync(process.env.STUB_LOG!, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { what: string; small: boolean; for?: string })
    .filter((l) => !l.small && l.for === `bench/repo#${n}` && l.what === 'start').length
const until = async (f: () => unknown, ms = 8000) => {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
const job = (n: number) => state.prs[`bench/repo#${n}`].job!

test('nothing starts on a copy of the state until the other machines were asked for the newest, and it says why', async () => {
  await new Promise((r) => setTimeout(r, 1500)) // the queue has been looked at, and the runs a restart cut asked for
  runner.pump()
  assert.equal(job(1).state, 'queued')
  assert.equal(job(2).state, 'running') // left as the copy has it: the newer state may say it ended
  assert.equal(started(1) + started(2), 0)
  assert.match(runner.waitReason()!, /older copy of its state/)
})

test('with no newer state to be had, it works on from the copy', async () => {
  store.goOnFromCopy()
  await until(() => started(1) === 1 && started(2) === 1)
})

test('a run at work for an entry the newest state replaced is stopped, and the entry says how the run stands', async () => {
  await until(() => runner.running() === 0)
  process.env.STUB_WORK_MS = '20000'
  const pr = state.prs['bench/repo#1']
  runner.enqueue(pr)
  await until(() => started(1) === 2)
  const mine = pr.job!
  // the newest state: the first was done long ago; the second was still going when the machine stopped
  const newest = new Map([...store.db.all()])
  newest.set(
    'prs/bench/repo#1',
    JSON.stringify(pull(1, { state: 'done', startedAt: minutesAgo(8), endedAt: minutesAgo(5), summary: 'All fixed.' })),
  )
  newest.set(
    'prs/bench/repo#2',
    JSON.stringify(pull(2, { state: 'running', startedAt: minutesAgo(7), queuedAt: minutesAgo(8) })),
  )
  const from = started(2)
  store.tookBack(store.applyRemote([], newest))
  await until(() => runner.running() === 0)
  await new Promise((r) => setTimeout(r, 100)) // its end was heard
  assert.equal(job(1).state, 'done')
  assert.equal(job(1).summary, 'All fixed.')
  assert.equal(mine.state, 'running') // (the object it wrote to is no longer the state, and its end is said nowhere)
  // nothing is behind the second here: picked up as after a restart
  assert.equal(job(2).state, 'running')
  assert.equal(store.recoverRuns(), true)
  assert.equal(job(2).state, 'queued')
  assert.equal(job(2).continuing, true)
  runner.pump()
  await until(() => started(2) === from + 1)
  assert.equal(started(1), 2)
  // a run whose entry stayed as it was goes on, and so does its lease
  const lease = () => store.jobs.list({ state: 'running' }).filter((j) => j.kind === 'run')
  assert.equal(lease().length, 1)
  store.tookBack([])
  assert.equal(runner.running(), 1)
  assert.equal(lease().length, 1)
})
