// ACP (the only way Gemini and Copilot run) against a FAKE agent (testdata/fake-acp-agent.mjs): no model, no login, no network.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { acpProcess, decide, outcomeFor, type AcpRun, type Policy } from './acp.ts'
import { chmodSync, writeFileSync } from 'node:fs'
import { spawnAgent, acpRun } from './providers.ts'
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

test('a model picked by hand for one run is the one Copilot and Gemini are started with', () =>
  withAccounts(() => {
    const c = acpRun('cp', ['-p', 'hi'], '/work', true, 'gpt-5')
    assert.equal(c.argv[c.argv.indexOf('--model') + 1], 'gpt-5')
    assert.equal(c.model, 'gpt-5')
    const g = acpRun('gm', ['-p', 'hi'], '/work', true, 'gemini-2.5-pro')
    assert.equal(g.argv[g.argv.indexOf('-m') + 1], 'gemini-2.5-pro')
    assert.equal(acpRun('cp', ['-p', 'hi'], '/work', true).model, 'auto') // not picked: as configured
  }))

test('acpRun reads the same flags the CLI adapters did: model tier, schema in words, folders, resume, built-in servers', () =>
  withAccounts(() => {
    const flags = ['-p', 'Decide', '--model', 'haiku', '--json-schema', '{"type":"object"}', '--output-format', 'json']
    const c = acpRun('cp', [...flags, '--resume', 'abc', '--add-dir', '/x'], '/work', false)
    assert.deepEqual(c.argv.slice(0, 3), ['--acp', '--stdio', '--no-ask-user'])
    assert.match(c.prompt, /matching this JSON schema/)
    assert.equal(c.json, true)
    assert.equal(c.resume, 'abc')
    assert.ok(c.argv.includes('--disable-builtin-mcps') && c.argv.includes('--no-custom-instructions')) // a small call
    assert.deepEqual(c.argv.slice(c.argv.indexOf('--add-dir')), ['--add-dir', '/x'])
    assert.equal(c.model, 'auto')
    assert.ok(!c.argv.includes('-p') && !c.argv.includes('--output-format')) // nothing of the CLI's headless mode
    // a big run that may publish keeps Copilot's built-in servers; one that may not loses them
    assert.ok(!acpRun('cp', ['-p', 'go'], '/work', true).argv.includes('--disable-builtin-mcps'))
    assert.ok(acpRun('cp', ['-p', 'go'], '/work', false).argv.includes('--disable-builtin-mcps'))
    const g = acpRun('gm', ['-p', 'go', '--add-dir', '/x', '--add-dir', '/y'], '/work', true)
    assert.deepEqual(g.argv.slice(0, 2), ['--acp', '--skip-trust'])
    assert.deepEqual(g.argv.slice(-2), ['--include-directories', '/x,/y'])
    assert.ok(!g.argv.includes('-p') && !g.argv.includes('-o'))
  }))

// a stand-in `copilot` that writes down the argv and the environment it was started with
async function dump(): Promise<{ argv: string[]; env: Record<string, string>; cwd: string }> {
  const bin = mkdtempSync(join(tmpdir(), 'acp-bin-')),
    out = join(bin, 'dump.json')
  writeFileSync(
    join(bin, 'copilot'),
    `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({argv: process.argv.slice(2), env: process.env, cwd: process.cwd()})); process.exit(0)\n`,
  )
  chmodSync(join(bin, 'copilot'), 0o755)
  const prev = config.accounts
  config.accounts = [{ id: 'cp', label: 'Copilot', kind: 'copilot' }]
  try {
    const p = spawnAgent('cp', ['-p', 'hello', '--resume', 'abc', '--add-dir', '/x'], {
      cwd: dir,
      env: { PATH: `${bin}:${process.env.PATH}` },
      publish: false,
    })
    p.on('error', () => {})
  } finally {
    config.accounts = prev
  }
  const t0 = Date.now()
  while (!existsSync(out) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 20))
  return JSON.parse(readFileSync(out, 'utf8'))
}

test('a Copilot account is started in its ACP mode, never its headless one', async () => {
  const d = await dump()
  assert.deepEqual(d.argv.slice(0, 2), ['--acp', '--stdio'])
  assert.ok(!d.argv.includes('-p') && !d.argv.includes('--output-format'))
})

test('ACP that cannot get as far as the prompt ends the run with an error result, not a hang and not a second start', async () => {
  const r = await run('early')
  assert.equal(r.result.type, 'result')
  assert.equal(r.result.is_error, true)
  assert.ok(r.result.result)
  assert.notEqual(r.code, 0)
  assert.doesNotMatch(r.err, /running over the CLI/)
})
