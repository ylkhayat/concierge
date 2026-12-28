// An answer whose closing block can't be read, end to end through the runner against a stand-in CLI: asked for once
// more in the same conversation, busy until then, and a failure with its own kind when it fails again.
import './test-port.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

const tmp = mkdtempSync(join(tmpdir(), 'rd-block-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.DECK_STANDBY = '0'
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'DECK_SLOTS', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
  delete process.env[k]
for (const d of ['state', 'home', 'bin', 'repo']) mkdirSync(join(tmp, d))
execFileSync('git', ['init', '-q', join(tmp, 'repo')])
// each agent run takes the next answer of answers.json and writes what it was asked to asked.jsonl
writeFileSync(
  join(tmp, 'bin', 'claude'),
  `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args.includes('--version')) { console.log('0.0.0 (stub)'); process.exit(0) }
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
if (!args.includes('stream-json')) { out({ type: 'result', result: '{}', structured_output: {} }); process.exit(0) }
process.stdin.once('data', (c) => {
  const list = JSON.parse(fs.readFileSync(${JSON.stringify(join(tmp, 'answers.json'))}, 'utf8'))
  const answer = list.shift() ?? {}
  fs.writeFileSync(${JSON.stringify(join(tmp, 'answers.json'))}, JSON.stringify(list))
  const at = args.indexOf('--resume')
  fs.appendFileSync(${JSON.stringify(join(tmp, 'asked.jsonl'))}, JSON.stringify({ prompt: JSON.parse(String(c).split('\\n')[0]).message.content, resume: at < 0 ? undefined : args[at + 1] }) + '\\n')
  out({ type: 'system', subtype: 'init', session_id: 'stub', mcp_servers: [] })
  if (answer.dies) process.kill(process.pid, 'SIGKILL')
  if (answer.gone) { process.stderr.write('No conversation found with session ID: stub\\n'); process.exit(1) }
  setTimeout(() => {
    out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, total_cost_usd: 0, ...answer })
    process.exit(0)
  }, 50)
})
`,
)
chmodSync(join(tmp, 'bin', 'claude'), 0o755)
process.env.PATH = `${join(tmp, 'bin')}:${process.env.PATH}`

const { state, config, spentToday } = await import('./store.ts')
const runner = await import('./runner.ts')
await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
Object.assign(state, { works: {}, workOf: {} })
const { busyPr, planOf } = await import('./app/drive.ts')
const { classify } = await import('./errors.ts')
type Pr = import('./store.ts').Pr
config.repos['bench/repo'] = join(tmp, 'repo')
config.exec.command = '/ship {ids}'
after(() => {
  runner.stopAll()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref() // (a run ended keeps a timer for 5s)
})

const asked = () =>
  readFileSync(join(tmp, 'asked.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { prompt: string; resume?: string })
const until = async (f: () => boolean) => {
  const end = Date.now() + 15_000
  while (!f()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
beforeEach(async () => {
  await until(() => runner.running() === 0)
  writeFileSync(join(tmp, 'asked.jsonl'), '')
})
const answers = (list: object[]) => writeFileSync(join(tmp, 'answers.json'), JSON.stringify(list))
const block = (o: object) => '```deck-next\n' + JSON.stringify(o) + '\n```'
const ENDED = ['done', 'failed', 'cancelled', 'interrupted']

let n = 0
/** A review of a PR of yours answered with these, and how its job stood at each change until it ended. */
async function revise(list: object[]) {
  answers(list)
  const id = `bench/repo#${++n}`
  const pr = (state.prs[id] = {
    id,
    repo: 'bench/repo',
    number: n,
    title: 'A pull request',
    body: '',
    bodyHtml: '',
    url: `https://github.com/bench/repo/pull/${n}`,
    author: { login: 'me', avatar: '' },
    head: `b${n}`,
    base: 'main',
    headSha: 'a'.repeat(40),
    mine: true,
    closed: false,
    checks: [],
    comments: [],
  } as never) as Pr
  // something to publish: a Publish offered while it waits for its repair turn would carry this
  ;(state.replies ??= {})[id] = { id, pr: id, body: 'a held draft', at: new Date().toISOString(), state: 'draft' }
  const seen: { state: string; asked: boolean; busy: boolean; lane: string; land: boolean }[] = []
  const look = () => {
    const { plan } = planOf(pr)
    seen.push({
      state: pr.job!.state,
      asked: !!pr.job!.blockAsked,
      busy: busyPr(pr),
      lane: plan.lanes[id],
      land: !!plan.land,
    })
  }
  let finished = 0
  const onEnd = (x: string) => void (x === id && finished++)
  runner.bus.on('change', look)
  runner.bus.on('finished', onEnd)
  runner.enqueue(pr, 'revise')
  await until(() => ENDED.includes(pr.job!.state))
  runner.bus.off('change', look)
  runner.bus.off('finished', onEnd)
  return { pr, job: pr.job!, seen, finished, plan: planOf(pr).plan }
}

test('no closing block: asked for it once in the same conversation, and what it then says is taken', async () => {
  const before = spentToday()
  const r = await revise([
    { result: 'I fixed the null check in the loader.', total_cost_usd: 0.4 },
    {
      result: block({ state: 'done', replies: [{ pr: n + 1, comment: 4, body: 'fixed' }], directions: [] }),
      total_cost_usd: 0.5, // the conversation's running total
    },
  ])
  const [first, again, ...more] = asked()
  assert.equal(more.length, 0)
  assert.equal(again.resume, r.job.sessionId)
  assert.ok(!first.prompt.includes('could not be read'))
  assert.match(again.prompt, /could not be read: there is no deck-next block in it/)
  assert.equal(r.job.state, 'done')
  assert.equal(r.job.unread, undefined)
  assert.match(r.job.summary!, /^I fixed the null check in the loader\./) // the answer stays what it wrote first
  assert.equal(r.job.leftNothing, true)
  assert.ok(Object.values(state.replies!).some((x) => x.pr === r.pr.id && x.body === 'fixed'))
  assert.ok(Math.abs(spentToday() - before - 0.5) < 1e-9, `${spentToday() - before} spent`) // both turns, each once
  assert.ok((await runner.loadActivity(r.pr.id)).some((a) => /asked for it again, once/.test(a.text)))
})

test('until its repair turn has ended it is busy to the tick and Publish, and it finishes once', async () => {
  const r = await revise([{ result: 'Done.' }, { result: block({ state: 'done', directions: [] }) }])
  const waiting = r.seen.filter((x) => x.asked && x.state !== 'done')
  assert.ok(waiting.some((x) => x.state === 'queued'))
  assert.ok(waiting.some((x) => x.state === 'running'))
  for (const x of waiting)
    assert.deepEqual({ ...x, state: '' }, { state: '', asked: true, busy: true, lane: 'busy', land: false })
  assert.ok(!r.seen.some((x) => x.state === 'done' && !x.asked), 'it read as done before it was asked')
  assert.equal(r.finished, 1)
  assert.ok(r.plan.land, 'and once it ended, the held draft can be published')
})

test('a second answer that cannot be read is a failure of its own kind, shown, and never asked a third time', async () => {
  const r = await revise([
    { result: 'Done.' },
    { result: 'Done.\n\n```deck-next\n{"state": done}\n```' },
    { result: 'x' },
  ])
  assert.equal(asked().length, 2)
  assert.equal(r.job.state, 'failed')
  assert.equal(classify(r.job.error!).kind, 'unread')
  assert.match(r.job.error!, /its JSON does not parse/)
  assert.ok((await runner.loadActivity(r.pr.id)).some((a) => a.kind === 'error' && a.text === r.job.error))
  assert.equal(r.finished, 1)
})

test('a run that failed, was killed or answered is not asked', async () => {
  const failed = await revise([{ result: 'The tool broke.', is_error: true }])
  assert.equal(failed.job.state, 'failed')
  assert.equal(failed.job.error, 'The tool broke.')
  const killed = await revise([{ dies: true }])
  assert.match(killed.job.error!, /was killed/)
  const fine = await revise([{ result: `Done.\n\n${block({ state: 'done', directions: [], extra: 1 })}\n\nBye.` }])
  assert.equal(fine.job.state, 'done')
  assert.equal(asked().length, 3)
  // what was left out of a block that was read is said in the feed
  assert.ok((await runner.loadActivity(fine.pr.id)).some((a) => a.items?.some((x) => x.label.startsWith('extra:'))))
})

test('a ticket’s run the same: asked once, its outcome taken from the repaired block; a second failure is shown', async () => {
  const ship = async (id: string, list: object[]) => {
    answers(list)
    const run = runner.enqueueExec([id], 'bench/repo')!
    await until(() => ENDED.includes(run.state))
    return run
  }
  const ok = await ship('BEN-1', [
    { result: 'Shipped it.\n\n```deck-next\n{"tickets":[{"id":"BEN-1"\n```' },
    {
      result: block({
        state: 'done',
        tickets: [{ id: 'BEN-1', state: 'shipped', branch: 'b', sha: 'abc1234' }],
        directions: [],
      }),
    },
  ])
  assert.equal(ok.state, 'done')
  assert.equal(ok.outcomes['BEN-1']?.outcome, 'shipped')
  assert.match(ok.summary!, /^Shipped it\./)
  assert.match(asked()[1].prompt, /its JSON does not parse/)
  assert.equal(asked()[1].resume, ok.sessionId)
  const bad = await ship('BEN-2', [{ result: 'Shipped it.' }, { result: 'I said so.' }, { result: 'x' }])
  assert.equal(asked().length, 4)
  assert.equal(bad.state, 'failed')
  assert.equal(classify(bad.error!).kind, 'unread')
})

test('asked for its block again, it stays on the account that holds its conversation, whatever the order says by then', () => {
  // (a run that finished on one account while the order came to prefer another: moved, it was handed a new session
  // and its whole command again)
  let handed = 0
  const moved = { provider: 'codex' as never, continuing: true }
  runner.settle(moved, 'exec', 'k', () => void handed++)
  assert.equal(handed, 1) // any other run that continues is handed over, as before
  const t = { provider: 'codex' as never, continuing: true, unread: 'no block', blockAsked: true }
  runner.settle(t, 'exec', 'k', () => void handed++)
  assert.equal(handed, 1)
  assert.equal(t.provider, 'codex')
})

test('its conversation gone when it is asked again: a failure that says so, never the same work started over', async () => {
  const r = await revise([{ result: 'I fixed the null check in the loader.' }, { gone: true }, { result: 'again' }])
  assert.equal(asked().length, 2) // the command, then the ask: no third run from the start
  assert.equal(r.job.state, 'failed')
  assert.equal(classify(r.job.error!).kind, 'unread')
})
