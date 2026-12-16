// ACP transport against a FAKE agent (testdata/fake-acp-agent.mjs): no model, no login, no network.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { acpProcess, decide, outcomeFor, type AcpRun, type Policy } from './acp.ts'
import { chmodSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { spawnAgent, acpRun, copilotArgs, geminiArgs, transportOf } from './providers.ts'
import { config } from './store.ts'
import { offDeny } from './launch.ts'

function withAccounts(f: () => void) {
  const prev = config.accounts
  config.accounts = [
    { id: 'cp', label: 'Copilot', kind: 'copilot' },
    { id: 'gm', label: 'Gemini', kind: 'gemini' },
  ]
  try {
    f()
  } finally {
    config.accounts = prev
  }
}
const FAKE = join(import.meta.dirname, 'testdata', 'fake-acp-agent.mjs')
const dir = mkdtempSync(join(tmpdir(), 'acp-test-'))
const policy = (o: Partial<Policy> = {}): Policy => ({
  readOnly: false,
  publish: false,
  roots: [dir],
  deny: offDeny(),
  allow: [],
  ...o,
})

async function run(scenario: string, o: Partial<AcpRun> = {}, onProc?: (p: ReturnType<typeof acpProcess>) => void) {
  const log = join(dir, `${scenario}-${Math.random().toString(36).slice(2)}.log`)
  const p = acpProcess({
    provider: 'copilot',
    file: process.execPath,
    argv: [FAKE],
    cwd: dir,
    env: { PATH: process.env.PATH, FAKE_SCENARIO: scenario, FAKE_LOG: log },
    prompt: 'do it',
    json: false,
    policy: policy(),
    price: (u) => u.output * 0.001,
    ...o,
  })
  let out = '',
    err = ''
  p.stdout.on('data', (c) => (out += c))
  p.stderr.on('data', (c) => (err += c))
  onProc?.(p)
  const code = await new Promise<number | null>((res) => p.on('close', res))
  const lines = out
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
  const logged = existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
  return { code, lines, err, logged, result: lines.at(-1) }
}

test('a full prompt: init, streamed chunks as one message, a tool call and its result, a plan, one result with priced tokens', async () => {
  const r = await run('full')
  assert.equal(r.code, 0)
  const [init, text, use, res, plan, last, result, ...rest] = r.lines
  assert.deepEqual(rest, [])
  assert.equal(init.subtype, 'init')
  assert.equal(init.session_id, 'sess-1')
  assert.equal(text.message.content[0].text, 'Hello ') // "Hel" + "lo " in one message, before the tool
  assert.equal(use.message.content[0].name, 'Bash')
  assert.deepEqual(use.message.content[0].input, { command: 'ls -la' })
  assert.equal(res.message.content[0].tool_use_id, 'tc1')
  assert.equal(res.message.content[0].content, 'a.txt b.txt')
  assert.equal(res.message.content[0].is_error, false)
  assert.equal(plan.message.content[0].name, 'TodoWrite')
  assert.equal(plan.message.content[0].input.todos[1].status, 'in_progress')
  assert.equal(last.message.content[0].text, 'Done {"ok":true}')
  assert.equal(result.type, 'result')
  assert.equal(result.is_error, false)
  assert.equal(result.session_id, 'sess-1')
  assert.deepEqual(result.structured_output, { ok: true })
  assert.equal(result.usage.input_tokens, 600)
  assert.equal(result.usage.cache_read_input_tokens, 400)
  assert.equal(result.usage.output_tokens, 50)
  assert.equal(result.total_cost_usd, 0.05) // the caller's price of the tokens; the context fill (used: 1234) is not a cost
  assert.match(r.err, /permission allowed: execute "ls -la"/)
  // the agent was offered "allow always" and "allow once": only once is chosen
  assert.deepEqual(r.logged.find((l) => l.permission)?.permission, { outcome: 'selected', optionId: 'once' })
})

test('a permission request is rejected by policy: publishing, writes outside the folder, a read-only run, an unknown tool', async () => {
  const push = await run('push')
  assert.deepEqual(push.logged.find((l) => l.permission)?.permission, { outcome: 'selected', optionId: 'no' })
  assert.match(push.err, /permission rejected: execute "git push origin main" \(may not publish/)
  assert.equal(push.lines.find((l) => l.type === 'user').message.content[0].is_error, true)
  assert.equal(push.result.result, 'Blocked')
  assert.equal(push.code, 0) // the agent went on: a refusal is not a failed run

  const write = await run('write')
  assert.deepEqual(write.logged.find((l) => l.permission)?.permission, { outcome: 'selected', optionId: 'no' })
  assert.match(write.err, /outside the run's folders/)

  const ro = await run('full', { policy: policy({ readOnly: true }) })
  assert.deepEqual(ro.logged.find((l) => l.permission)?.permission, { outcome: 'selected', optionId: 'no' })
  assert.match(ro.err, /read-only run: no shell/)

  // the same push is allowed for a run that may publish
  const ok = await run('push', { policy: policy({ publish: true }) })
  assert.deepEqual(ok.logged.find((l) => l.permission)?.permission, { outcome: 'selected', optionId: 'once' })
})

test('decide: what is allowed, and the default is no', () => {
  const p = policy()
  assert.equal(decide(p, { kind: 'read', locations: [{ path: '/anywhere' }] }).allow, true)
  assert.equal(decide(p, { kind: 'execute', rawInput: { command: 'pnpm test' } }).allow, true)
  assert.equal(decide(p, { kind: 'execute', rawInput: { command: 'cd x && git  push origin' } }).allow, false)
  assert.equal(decide(p, { kind: 'execute', rawInput: { command: 'gh pr create --fill' } }).allow, false)
  assert.equal(decide(p, { kind: 'execute', rawInput: { command: 'curl http://127.0.0.1:4747/x' } }).allow, false)
  assert.equal(decide(p, { kind: 'execute', rawInput: { command: 'echo gitpush' } }).allow, true)
  assert.equal(decide(p, { kind: 'edit', locations: [{ path: join(dir, 'a.ts') }] }).allow, true)
  assert.equal(decide(p, { kind: 'edit', locations: [{ path: join(dir, '..', 'a.ts') }] }).allow, false)
  assert.equal(decide(p, { kind: 'edit' }).allow, false)
  assert.equal(decide(p, { kind: 'other', title: 'some-server/do_thing' }).allow, false)
  assert.equal(decide(p, { kind: 'switch_mode' }).allow, false)
  assert.equal(decide(p, {}).allow, false)
  assert.equal(decide(policy({ allow: ['do_thing'] }), { kind: 'other', title: 'some-server/do_thing' }).allow, true)
  assert.equal(decide(policy({ readOnly: true }), { kind: 'fetch' }).allow, false)
  // no option to pick: cancelled, never "always"
  assert.deepEqual(outcomeFor(true, [{ optionId: 'a', kind: 'allow_always' }]), { outcome: 'cancelled' })
  assert.deepEqual(outcomeFor(false, [{ optionId: 'r', kind: 'reject_always' }]), {
    outcome: 'selected',
    optionId: 'r',
  })
})

test('abort mid-turn sends session/cancel, the run ends cancelled and closes', async () => {
  const r = await run('hang', {}, (p) => setTimeout(() => p.kill(), 300))
  assert.ok(r.logged.some((l) => l.method === 'session/cancel'))
  assert.equal(r.result.type, 'result')
  assert.equal(r.result.is_error, true)
  assert.equal(r.result.result, 'Hello working'.length ? 'Hello working' : '')
  assert.notEqual(r.code, 0)
})

test('an abort signal: cancel, then an AbortError like spawn gives', async () => {
  const ac = new AbortController()
  let aborted: Error | undefined
  const r = await run('hang', { signal: ac.signal }, (p) => {
    p.on('error', (e) => (aborted = e))
    setTimeout(() => ac.abort(), 300)
  })
  assert.ok(r.logged.some((l) => l.method === 'session/cancel'))
  assert.equal(aborted?.name, 'AbortError')
})

test('resume goes through session/load, and the history it replays is not part of the run', async () => {
  const r = await run('full', { resume: 'sess-9' })
  const methods = r.logged.filter((l) => l.method).map((l) => l.method)
  assert.deepEqual(methods.slice(0, 3), ['initialize', 'session/load', 'session/prompt'])
  assert.equal(r.logged.find((l) => l.method === 'session/load').params.sessionId, 'sess-9')
  assert.ok(!methods.includes('session/new'))
  assert.equal(r.lines[0].session_id, 'sess-9')
  assert.ok(!JSON.stringify(r.lines).includes('OLD'))
  assert.equal(r.result.is_error, false)
})

test('resume on an agent that cannot load ends with an error, not a silent new session', async () => {
  const r = await run('noload', { resume: 'sess-9' })
  assert.equal(r.result.is_error, true)
  assert.match(r.result.result, /session\/load/)
  assert.notEqual(r.code, 0)
})

test('the agent dies mid-turn: the run ends with an error and closes', async () => {
  const r = await run('crash')
  assert.equal(r.result.type, 'result')
  assert.equal(r.result.is_error, true) // whatever it said before it died
  assert.match(r.result.result, /exited before it finished \(code 3\)/)
  assert.match(JSON.stringify(r.lines), /Hello wor/)
  assert.equal(r.code, 1)
})

test('the agent dies before saying anything: an error result', async () => {
  const r = await run('crash', {
    argv: [FAKE, 'x'],
    env: { PATH: process.env.PATH, FAKE_SCENARIO: 'crash', FAKE_EARLY: '1' },
  })
  assert.equal(r.result.type, 'result')
  assert.ok(r.result.result)
})

test('a missing CLI is an error result, not a hang', async () => {
  const r = await run('full', { file: join(dir, 'no-such-cli'), argv: [] }, (p) => p.on('error', () => {}))
  assert.equal(r.result.is_error, true)
  assert.notEqual(r.code, 0)
})

test('transport is ACP for Gemini and Copilot and the CLI for the rest, unless an account is pinned to the CLI', () => {
  assert.equal(config.providers?.transport, undefined)
  withAccounts(() => {
    for (const p of ['claude', 'openai', 'llama']) assert.equal(transportOf(p), 'cli')
    for (const p of ['cp', 'gm']) assert.equal(transportOf(p), 'acp')
    // the pin reaches only the account it names, and 'acp' means nothing for a CLI that has none
    config.providers = { ...config.providers, transport: { claude: 'acp', openai: 'acp', cp: 'cli' } }
    try {
      assert.equal(transportOf('claude'), 'cli')
      assert.equal(transportOf('openai'), 'cli')
      assert.equal(transportOf('cp'), 'cli')
      assert.equal(transportOf('gm'), 'acp')
    } finally {
      config.providers = { ...config.providers, transport: undefined }
    }
  })
  const args = ['-p', 'hello', '--model', 'haiku', '--resume', 'abc', '--add-dir', '/x']
  // the CLI adapters' own argv, unchanged: -p / --output-format / --resume, and no ACP flag anywhere
  assert.ok(!copilotArgs('copilot', args).args.includes('--acp'))
  assert.ok(!geminiArgs('gemini', args).args.includes('--acp'))
  assert.deepEqual(copilotArgs('copilot', args).args.slice(0, 4), ['-p', 'hello', '--output-format', 'json'])
  assert.deepEqual(geminiArgs('gemini', args).args.slice(0, 4), ['-p', ' ', '-o', 'stream-json'])
})

test('ACP argv and policy come from the same flags as the CLI path', () =>
  withAccounts(() => {
    const g = acpRun('gm', ['-p', 'hi', '--resume', 's1', '--add-dir', '/x', '--tools', 'Read'], '/work', false)
    assert.equal(g.file, 'gemini')
    assert.equal(g.argv[0], '--acp')
    assert.equal(g.resume, 's1')
    assert.deepEqual(g.policy.roots, ['/work', '/x'])
    assert.equal(g.policy.readOnly, true)
    assert.ok(g.policy.deny.length > 0)
    const c = acpRun('cp', ['-p', 'hi'], '/work', true)
    assert.deepEqual(c.argv.slice(0, 2), ['--acp', '--stdio'])
    assert.deepEqual(c.policy.deny, [])
    assert.equal(c.policy.readOnly, false)
  }))

// a stand-in `copilot` that writes down the argv and the environment it was started with
function dumpOf(transport: 'cli' | 'acp' | undefined): { argv: string[]; env: Record<string, string>; cwd: string } {
  const bin = mkdtempSync(join(tmpdir(), 'acp-bin-')),
    out = join(bin, 'dump.json')
  writeFileSync(
    join(bin, 'copilot'),
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({argv: process.argv.slice(2), env: process.env, cwd: process.cwd()})); process.exit(0)\n`,
  )
  chmodSync(join(bin, 'copilot'), 0o755)
  const prev = config.accounts,
    prevP = config.providers
  config.accounts = [{ id: 'cp', label: 'Copilot', kind: 'copilot' }]
  config.providers = { ...prevP, ...(transport && { transport: { cp: transport } }) }
  try {
    spawnAgent('cp', ['-p', 'hello', '--resume', 'abc', '--add-dir', '/x'], {
      cwd: dir,
      env: { PATH: `${bin}:${process.env.PATH}` },
      publish: false,
    })
  } finally {
    config.accounts = prev
    config.providers = prevP
  }
  const t0 = Date.now()
  while (!existsSync(out) && Date.now() - t0 < 5000) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
  return JSON.parse(readFileSync(out, 'utf8'))
}

test("pinned to 'cli' the CLI is started with exactly the argv and env it always was; unset it is ACP", () => {
  const unset = dumpOf(undefined),
    cli = dumpOf('cli')
  assert.deepEqual(unset.argv.slice(0, 2), ['--acp', '--stdio'])
  assert.deepEqual(
    cli.argv,
    [...copilotArgs('cp', ['-p', 'hello', '--resume', 'abc', '--add-dir', '/x']).args, '--disable-builtin-mcps'].filter(
      Boolean,
    ),
  )
  assert.ok(!cli.argv.includes('--acp'))
  assert.equal(cli.argv[0], '-p')
  const strip = (e: Record<string, string>) => ({ ...e, PATH: undefined, CONCIERGE_RUN: undefined })
  assert.deepEqual(strip(cli.env), strip(unset.env))
  // and on, it is the ACP mode
  const on = dumpOf('acp')
  assert.deepEqual(on.argv.slice(0, 2), ['--acp', '--stdio'])
})

// the stand-in for the CLI path: what spawnProcess would have started, one line and a clean end
function cliStandIn() {
  const out = new PassThrough(),
    err = new PassThrough()
  const p = Object.assign(new EventEmitter(), { stdout: out, stderr: err, stdin: null, pid: 1, kill: () => true })
  setImmediate(() => {
    out.write(JSON.stringify({ type: 'result', subtype: 'success', result: 'over the cli' }) + '\n')
    out.end()
    err.end()
    p.emit('close', 0, null)
  })
  return p as unknown as ReturnType<typeof acpProcess>
}

test('ACP that cannot get as far as the prompt falls back to the CLI, with a note; a crash after it does not', async () => {
  let started = 0
  const r = await run('early', {
    fallback: () => {
      started++
      return cliStandIn()
    },
  })
  assert.equal(started, 1)
  assert.equal(r.code, 0)
  assert.equal(r.result.result, 'over the cli')
  assert.match(r.err, /ACP setup failed .*running over the CLI instead/)
  // once the session is up (a line was written) the run is the agent's own: no second start
  let again = 0
  const c = await run('crash', {
    fallback: () => {
      again++
      return cliStandIn()
    },
  })
  assert.equal(again, 0)
  assert.notEqual(c.code, 0)
})
