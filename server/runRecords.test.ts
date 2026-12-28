// The Run records written as runs happen: through the runner, against a stand-in CLI (no model is called) that says
// what a real one says on its stream. What is held here: one record per run whatever its processes, what it says once
// it ended, and that nothing is left open behind a server that went.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { after, test } from 'node:test'

const tmp = mkdtempSync(join(tmpdir(), 'rd-runs-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.DECK_STANDBY = '0'
process.env.STAND_IN = join(tmp, 'stand-in')
process.env.DECK_SORT_MS = '100'
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'DECK_SLOTS', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
  delete process.env[k]
for (const d of ['state', 'home', 'bin', 'repo', 'stand-in']) mkdirSync(join(tmp, d), { recursive: true })
execFileSync('git', ['init', '-q', join(tmp, 'repo')])
writeFileSync(
  join(tmp, 'bin', 'claude'),
  `#!/usr/bin/env node
const args = process.argv.slice(2), out = (m) => console.log(JSON.stringify(m))
if (args.includes('--version')) { console.log('0.0.0'); process.exit(0) }
if (args.includes('--json-schema')) { out({ type: 'result', is_error: false, structured_output: { route: 'change' }, total_cost_usd: 0 }); process.exit(0) }
process.stdin.on('data', () => {}); process.stdin.on('end', () => process.exit(0))
// (as the real one: it answers in the conversation it was given, and reports that conversation's running total)
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs'), given = (f) => args[args.indexOf(f) + 1]
const resumed = args.includes('--resume'), id = given(resumed ? '--resume' : '--session-id'), bill = process.env.STAND_IN + '/' + id
appendFileSync(process.env.STAND_IN + '/started', JSON.stringify({ id, resumed }) + '\\n')
let total = 0
try { total = Number(readFileSync(bill, 'utf8')) } catch {}
out({ type: 'system', subtype: 'init', session_id: id, mcp_servers: [] })
const tour = JSON.stringify({ tour: [{ at: 'problem', say: 'It starts here' }, { at: 'checks', say: 'And ends here' }] })
const text = 'It is fixed.\\n\\n\`\`\`board\\n' + tour + '\\n\`\`\`\\n\\n\`\`\`deck-next\\n{"state":"waiting","directions":[{"title":"Publish it","recommended":true,"steps":[{"act":"agent","text":"Go on","need":"must"}]},{"title":"Split it","steps":[{"act":"agent","text":"Split","need":"must"}]}]}\\n\`\`\`'
setTimeout(() => {
  out({ type: 'assistant', message: { model: 'big-1', content: [{ type: 'text', text }], usage: { input_tokens: 1000, cache_read_input_tokens: 60000, output_tokens: 1000 } } })
  writeFileSync(bill, String(total + 0.5)) // (one stopped before its answer, to go on another model, bills nothing)
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, result: text, session_id: id, total_cost_usd: total + 0.5, modelUsage: { 'big-1': { contextWindow: 100000 } } })
  setTimeout(() => process.exit(0), 100)
}, 100)
`,
)
chmodSync(join(tmp, 'bin', 'claude'), 0o755)
process.env.PATH = `${join(tmp, 'bin')}:${process.env.PATH}`

const { db, saveNow, state, config } = await import('./store.ts')
const runner = await import('./runner.ts')
const { keepRuns, looseRecords, endLoose, refreshRuns, tookDirection } = await import('./run/records.ts')
const { audit } = await import('./audit.ts')
const { addSecret } = await import('./scrub.ts')
const { spawnAgent } = await import('./providers.ts')
const { byYou, launched, launchesNow, listed } = await import('./launches.ts')
config.repos['acme/app'] = join(tmp, 'repo')
keepRuns()
keepRuns() // (listening twice is listening once)
after(() => {
  runner.stopAll()
  setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()
})
const until = async <T>(f: () => T | undefined | false): Promise<T> => {
  const end = Date.now() + 10_000
  for (;;) {
    const v = f()
    if (v) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const pr = (state.prs['acme/app#1'] = {
  id: 'acme/app#1',
  repo: 'acme/app',
  number: 1,
  title: 'Retry the export',
  url: 'https://github.com/acme/app/pull/1',
  head: 'b1',
  base: 'main',
  headSha: 'a'.repeat(40),
  mine: true,
  closed: false,
} as never) as import('./store.ts').Pr
/** The conversation the last agent that started was in, and whether it went on in one that was there. */
const lastStart = () =>
  JSON.parse(
    readFileSync(join(tmp, 'stand-in', 'started'), 'utf8')
      .trim()
      .split('\n')
      .at(-1)!,
  ) as {
    id: string
    resumed: boolean
  }
const first = () => state.runs![Object.keys(state.runs!).find((k) => k.startsWith('job:'))!]
const all = () => Object.values(state.runs ?? {})

test('a run has one record: what it was asked, its words, what it offered and showed, its cost and how full it is', async () => {
  runner.enqueue(pr, 'reply', 'please retry the export with backoff', 'please retry the export')
  await until(() => all().find((r) => !r.endedAt))
  const r = await until(() => all().find((x) => x.endedAt))
  await new Promise((f) => setTimeout(f, 200))
  refreshRuns()
  assert.equal(all().length, 1)
  assert.deepEqual(
    [r.key, r.work, r.task, r.title, r.asked, r.ended, r.said],
    [
      'acme/app#1',
      'pr:acme/app#1',
      'Follow-up',
      'Retry the export',
      { text: 'please retry the export', by: 'you' },
      'done',
      'It is fixed.',
    ],
  )
  assert.deepEqual([r.session, r.costUsd, r.turns, r.context], [lastStart().id, 0.5, 3, { used: 62_000, of: 100_000 }])
  assert.deepEqual(r.offered, [{ title: 'Publish it', pick: true }, { title: 'Split it' }])
  assert.deepEqual(
    r.showed?.map((s) => [s.kind, s.title, s.kind === 'tour' && s.steps.length]),
    [['tour', 'please retry the export', 2]],
  )
  tookDirection('acme/app#1', 'Split it', 'T')
  refreshRuns()
  assert.equal(r.offered![1].took, 'T')
})

test('another run of the same work is a record of its own, and the first stays', async () => {
  runner.enqueue(pr, 'reply', 'and again', 'and again')
  await until(() => all().filter((x) => x.endedAt).length === 2)
  assert.deepEqual(
    all()
      .map((r) => r.asked?.text)
      .sort(),
    ['and again', 'please retry the export'],
  )
})

test('a run of another kind has one too, about the work it names; a quick call has none', () => {
  const before = all().length
  launched({ purpose: 'small', provider: 'claude', work: { label: 'Naming it' } })()
  launched({ purpose: 'assistant', provider: 'claude' })()
  launched({ provider: 'claude' })()
  assert.equal(all().length, before)
  const end = launched({
    purpose: 'discussion',
    provider: 'claude',
    work: { label: 'Discussing the intent', about: 'pr:acme/app#1', asked: 'Why?' },
  })
  const r = all().at(-1)!
  assert.deepEqual(
    [r.task, r.work, r.title, r.asked],
    ['Discuss', 'pr:acme/app#1', 'Retry the export', { text: 'Why?', by: 'you' }],
  )
  assert.deepEqual(looseRecords(), []) // (its process is behind it)
  end(new Error('it ended with code 1'))
  assert.deepEqual([r.ended, r.error], ['failed', 'it ended with code 1'])
})

test('a quick call made as a run speaks or ends is not an agent at work; the run itself is, by its words', async () => {
  const quick: boolean[] = [],
    named: (string | undefined)[] = []
  const call = () => {
    named.push(launchesNow().find((l) => l.work?.key === 'capture:x')?.work?.label)
    const end = launched({ purpose: 'small', provider: 'claude' })
    quick.push(listed(launchesNow().at(-1)!))
    end()
  }
  await new Promise<void>((ok, fail) =>
    runner.runAgent({
      key: 'capture:x',
      label: 'Capturing the pages',
      args: ['-p', 'go', '--session-id', 'conv-x'],
      cwd: join(tmp, 'repo'),
      onMessage: call,
      onResult: call,
      onEnd: () => (call(), ok()),
      onError: fail,
    }),
  )
  assert.ok(quick.length > 3)
  assert.deepEqual([...new Set(quick)], [false])
  assert.equal(named[0], 'Capturing the pages')
})

test('a run stopped by you says so; one killed by anything else was cut off, and one that broke failed', async () => {
  const cli = join(tmp, 'bin', 'claude'),
    was = readFileSync(cli, 'utf8')
  const ends = async (body: string, stop: (c: { kill(): boolean }, abort: () => void) => void) => {
    writeFileSync(cli, `#!/usr/bin/env node\n${body}\n`)
    const ctrl = new AbortController(),
      child = spawnAgent('claude', ['-p', 'hello'], { cwd: tmp, purpose: 'discussion', signal: ctrl.signal })
    const r = all().at(-1)!
    child.on('error', () => {})
    const up = new Promise((ok) => child.stdout.once('data', ok)),
      gone = new Promise((ok) => child.once('close', ok))
    await up
    stop(child, () => ctrl.abort())
    await gone
    return r.ended
  }
  const waits = 'console.log("{}"); setTimeout(() => {}, 20000)',
    traps = `process.on('SIGTERM', () => process.exit(143)); ${waits}` // (as the real one ends on a SIGTERM)
  try {
    for (const body of [waits, traps]) {
      assert.equal(await ends(body, (c) => c.kill()), 'interrupted')
      assert.equal(await ends(body, (_, abort) => abort()), 'interrupted')
      assert.equal(await ends(body, (c) => byYou(() => c.kill())), 'cancelled')
      assert.equal(await ends(body, (_, abort) => byYou(abort)), 'cancelled')
    }
    const breaks = 'console.log("{}"); setTimeout(() => process.exit(2), 100)'
    assert.equal(await ends(breaks, () => {}), 'failed')
  } finally {
    writeFileSync(cli, was)
  }
})

test('no secret is kept in a record, in whatever it says: its words, its tour, its error, its jobs', async () => {
  const key = 'sk-live-fedcba9876543210'
  addSecret(key)
  const talk = async (text: string, bad = false) => {
    const out = new PassThrough()
    const end = launched({
      purpose: 'discussion',
      provider: 'claude',
      work: { label: 'Discussing', about: 'pr:acme/app#1', asked: `Why ${key}?` },
      out,
    })
    out.on('data', () => {})
    out.write(`${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`)
    out.write(`${JSON.stringify({ type: 'result', is_error: bad, result: text })}\n`)
    await new Promise((r) => setTimeout(r, 20))
    end()
    return all().at(-1)!
  }
  const tour = JSON.stringify({ tour: [{ at: 'problem', say: `The key is ${key}` }] })
  const well = await talk(`It uses ${key}.\n\n\`\`\`board\n${tour}\n\`\`\``)
  assert.equal(well.showed?.length, 1)
  const failed = await talk(`${'x'.repeat(285)} ${key}`, true) // (cut in the middle of it)
  assert.equal(failed.ended, 'failed')
  // a pull request's run: its last words, its directions and its jobs, as the state has them
  const own = first(),
    was = { summary: pr.job!.summary, next: pr.job!.next }
  Object.assign(pr.job!, {
    summary: `Done with ${key}`,
    next: { directions: [{ id: 'd', title: `Rotate ${key}`, steps: [] }], steps: [] },
  })
  state.background = {
    [pr.id]: [{ id: 'j', task: 'j', kind: 'bash', cmd: `curl -H ${key}`, at: '2999-01-01T00:00:00Z' }],
  } as never
  refreshRuns()
  const latest = all().findLast((r) => r.id.startsWith('job:'))!
  assert.ok(latest !== own && latest.jobs?.length && latest.offered?.length)
  assert.deepEqual(JSON.stringify(state.runs).match(/.{20}sk-.{8}/g), null)
  Object.assign(pr.job!, was)
  delete state.background[pr.id]
})

test('a record left open by a server that went is found by the self-check and closed', () => {
  state.runs!['run:left'] = {
    id: 'run:left',
    task: 'Plan',
    title: 'Exports',
    provider: 'claude',
    at: new Date().toISOString(),
  }
  const found = audit({
    goes: {},
    watches: {},
    replies: {},
    holder: () => undefined,
    running: () => false,
    sides: [],
    records: looseRecords(),
  })
  assert.deepEqual(
    found.map((f) => [f.rule, f.fix]),
    [['open-record', { kind: 'end-record', record: 'run:left' }]],
  )
  endLoose('run:left')
  assert.equal(state.runs!['run:left'].ended, 'interrupted')
  assert.deepEqual(looseRecords(), [])
})

test('a record past the bound leaves the disk with the save of the one that ended, not some time later', async () => {
  const long = new Date(Date.now() - 40 * 86_400_000).toISOString(),
    was = { task: 'Plan', title: 'x', provider: 'claude' }
  state.runs!['run:past'] = { ...was, id: 'run:past', at: long, endedAt: long, ended: 'done' }
  state.runs!['run:now'] = { ...was, id: 'run:now', at: new Date().toISOString() }
  saveNow()
  assert.ok(db.all().has('runs/run:past'))
  endLoose('run:now')
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(state.runs!['run:past'], undefined)
  assert.equal(db.all().has('runs/run:past'), false)
})

const { askNow, goOn, onward } = await import('./run/onward.ts')
const notes = { pr: ' (pr)', exec: ' (exec)' }
const keep = (id: string) => {
  const at = join(tmp, 'home', '.claude', 'projects', 'x')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, `${id}.jsonl`), '')
}

test('a run whose conversation is kept goes on in it; one whose conversation is gone starts anew from its summary', async () => {
  const r = first()
  assert.deepEqual(onward(r), { how: 'new', why: 'gone', full: 0.62 })
  keep(r.session!)
  assert.deepEqual(onward(r), { how: 'continue', full: 0.62 })
  assert.deepEqual(onward({ ...r, context: { used: 95, of: 100 } }), { how: 'new', why: 'full', full: 0.95 })
  assert.equal(onward({ ...r, id: 'run:x' }), undefined) // (a plan's or a discussion's: no agent to go on with)

  assert.deepEqual(goOn(r, notes), { how: 'continue' })
  assert.deepEqual([pr.job!.sessionId, pr.job!.said], [r.session, 'Continue from where you stopped'])
  assert.deepEqual(goOn(r, notes), { error: 'An agent is at work on this already.' })
  await until(() => pr.job!.state === 'done')

  assert.deepEqual(goOn({ ...r, context: { used: 95, of: 100 } }, notes), { how: 'new' })
  const anew = pr.job!.sessionId
  assert.notEqual(anew, r.session)
  assert.equal(pr.job!.resumed, false)
  assert.match(pr.job!.prompt!, /You take its place[^]*please retry the export[^]*It is fixed\./)
  await until(() => pr.job!.state === 'done')
  assert.deepEqual(lastStart(), { id: anew, resumed: false })
  // the full conversation is no longer the work's own: the next fresh run goes on in the new one
  runner.enqueue(pr, 'revise')
  assert.equal(pr.job!.sessionId, anew)
  await until(() => pr.job!.state === 'done')
  assert.deepEqual(lastStart(), { id: anew, resumed: true })
})

test('a ticket’s new agent takes the conversation’s place too: the ticket’s next run goes on in it', async () => {
  const opts = { label: 'Building it', prompt: 'build', said: 'build it', byYou: true }
  const run = runner.enqueueExec(['AC-7'], 'acme/app', false, opts)!
  await until(() => run.state === 'done')
  assert.equal(state.sessions['AC-7']?.id, run.sessionId)
  const r = state.runs![`exec:AC-7:${run.id}`]
  assert.deepEqual(goOn({ ...r, context: { used: 97, of: 100 } }, notes), { how: 'new' })
  const next = Object.values(state.execs).at(-1)!
  assert.notEqual(next.sessionId, run.sessionId)
  await until(() => next.state === 'done')
  assert.equal(state.sessions['AC-7']?.id, next.sessionId)
})

test('what a conversation cost before is its own total, not the sum of the records that are left', async () => {
  // a pull request's: the older of its two conversations, which cost 9 before the one record left of it (0.2)
  keep('conv-0')
  const r = { ...first(), session: 'conv-0', costUsd: 0.2 }
  state.runs!['job:acme/app#1:old'] = { ...r, id: 'job:acme/app#1:old' }
  state.sessions[pr.id] = { id: 'conv-0', total: 9.2 }
  writeFileSync(join(tmp, 'stand-in', 'conv-0'), '9.2')
  assert.deepEqual(goOn(r, notes), { how: 'continue' })
  assert.deepEqual([pr.job!.sessionId, pr.job!.sessionCostBefore], ['conv-0', 9.2])
  await until(() => pr.job!.state === 'done')
  assert.deepEqual([pr.job!.sessionCostUsd, Math.round(pr.job!.costUsd! * 100) / 100], [9.7, 0.5]) // (only its own)

  // a ticket's: its run says what the conversation had cost before it, and what it added
  keep('conv-t')
  const at = new Date().toISOString()
  state.execs.old = {
    id: 'old',
    ids: ['AC-8'],
    repo: 'acme/app',
    state: 'done',
    sessionId: 'conv-t',
    queuedAt: at,
    startedAt: at,
    costBefore: 12,
    costUsd: 3,
  } as never
  writeFileSync(join(tmp, 'stand-in', 'conv-t'), '15')
  const t = { ...r, id: 'exec:AC-8:old', key: 'exec:old', session: 'conv-t', costUsd: 3 }
  state.runs![t.id] = t
  assert.deepEqual(goOn(t, notes), { how: 'continue' })
  const next = Object.values(state.execs).find((x) => x.ids[0] === 'AC-8' && x.id !== 'old')!
  assert.deepEqual([next.resume, next.costBefore], ['conv-t', 15])
  await until(() => next.state === 'done')
  assert.equal(next.costUsd, 0.5)

  // nothing else knows it: the records do
  state.runs!['job:acme/app#1:older'] = { ...r, id: 'job:acme/app#1:older', session: 'conv-r' }
  keep('conv-r')
  assert.deepEqual(goOn(state.runs!['job:acme/app#1:older'], notes), { how: 'continue' })
  assert.equal(pr.job!.sessionCostBefore, 0.2)
  await until(() => pr.job!.state === 'done')
})

test('an older conversation is told its own last words when it can’t be resumed, never those of the run after it', async () => {
  const r = { ...first(), session: 'conv-0', said: 'The export now retries.' }
  Object.assign(pr.job!, { summary: 'The docs are written.', next: { steps: [{ text: 'Publish the docs' }] } })
  assert.deepEqual(goOn(r, notes), { how: 'continue' })
  assert.deepEqual([pr.job!.lastWords, pr.job!.lastSteps], ['The export now retries.', undefined])
  await until(() => pr.job!.state === 'done')
  Object.assign(pr.job!, { summary: 'The docs are written.', next: { steps: [{ text: 'Publish the docs' }] } })
  assert.deepEqual(goOn({ ...r, context: { used: 95, of: 100 } }, notes), { how: 'new' })
  assert.deepEqual([pr.job!.lastWords, pr.job!.lastSteps], ['The export now retries.', undefined])
  await until(() => pr.job!.state === 'done')
})

test('Continue goes on in the conversation itself, also when it cost a lot and went cold', async () => {
  // (a reply typed then starts a short one from the last report instead)
  const cold = new Date(Date.now() - 3600_000).toISOString()
  state.sessions[pr.id] = { id: 'conv-0', total: 20 }
  assert.deepEqual(goOn({ ...first(), session: 'conv-0', endedAt: cold }, notes), { how: 'continue' })
  await until(() => pr.job!.state === 'done')
  assert.deepEqual(lastStart(), { id: 'conv-0', resumed: true })
  // the one its next run resumes anyway
  Object.assign(pr.job!, { endedAt: cold, sessionCostUsd: 20 })
  assert.deepEqual(goOn({ ...first(), session: 'conv-0', endedAt: cold }, notes), { how: 'continue' })
  await until(() => pr.job!.state === 'done')
  assert.deepEqual(lastStart(), { id: 'conv-0', resumed: true })
})

test('a closed pull request offers no way on, and a run that is not at work can’t be asked', () => {
  pr.closed = true
  assert.equal(onward(first()), undefined)
  assert.ok('error' in goOn(first(), notes))
  pr.closed = false
  assert.deepEqual(askNow('acme/app#1'), { error: 'It is no longer at work.' })
})
