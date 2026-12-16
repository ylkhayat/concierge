// The agent sandbox against FAKE children and a FAKE sandbox-runtime: no bubblewrap, no network, no model.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { config } from './store.ts'
import { startChild } from './proc.ts'
import {
  allowedHosts,
  deps,
  HOSTS,
  launch,
  resetSandboxForTest,
  sandboxMode,
  validHost,
  writablePaths,
  deniedReads,
} from './sandbox.ts'

const dir = mkdtempSync(join(tmpdir(), 'sandbox-test-'))
// a "CLI" that reports what it was started with, and what arrived on stdin
const CLI = join(dir, 'cli.mjs')
writeFileSync(
  CLI,
  `let i='';process.stdin.on('data',c=>i+=c);process.stdin.on('end',()=>console.log(JSON.stringify({argv:process.argv.slice(2),tag:process.env.TAG,i})));process.stdin.resume()`,
)
const done = (c: import('node:child_process').ChildProcess) =>
  new Promise<{ out: string; err: string; code: number | null }>((res) => {
    let out = '',
      err = ''
    c.stdout!.on('data', (d) => (out += d))
    c.stderr!.on('data', (d) => (err += d))
    c.stdin?.end('in')
    c.on('close', (code) => res({ out, err, code }))
  })
const set = (sandbox?: 'log' | 'enforce', hosts?: string[]) => {
  config.sandbox = sandbox
  config.sandboxHosts = hosts
  resetSandboxForTest()
}

type Call = { command: string; custom: any; id?: string }
function fakeManager(calls: Call[], lists: Map<string, string[]>, asks: string[] = []) {
  let ask: any
  return {
    async initialize(_cfg: unknown, a: any) {
      ask = a
    },
    registerCommandNetworkLists: (id: string, l: { allowedDomains?: string[] }) =>
      lists.set(id, l.allowedDomains ?? []),
    unregisterCommandNetworkLists: (id: string) => lists.delete(id),
    async wrapWithSandboxArgv(
      command: string,
      _sh: unknown,
      custom: unknown,
      _a: unknown,
      _cwd: unknown,
      o?: { commandId?: string },
    ) {
      calls.push({ command, custom, id: o?.commandId })
      // the wrapper runs the real command "inside", marked
      return {
        argv: [
          process.execPath,
          '-e',
          `process.env.WRAPPED='1';require('child_process').execFileSync(process.execPath,['${CLI}','wrapped'],{stdio:'inherit',input:'in'})`,
        ],
        env: process.env,
      }
    },
    asked: async (h: string) => (asks.push(h), ask({ host: h, port: 443 })),
  }
}

test('the default is log mode, and it always goes through the sandbox: launch never skips the wrapper', async () => {
  set(undefined)
  assert.equal(sandboxMode(), 'log')
  const calls: Call[] = []
  deps.load = async () => fakeManager(calls, new Map()) as any
  const r = await done(launch('claude', process.execPath, [CLI, 'x'], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] }))
  assert.equal(calls.length, 1)
  assert.match(r.err, /\[sandbox\] log mode/)
})

test('an unsandboxed run (init failed) is startChild as it is: the same argv, env and signal, the note aside', async () => {
  set('log')
  deps.load = async () => {
    throw new Error('no bubblewrap')
  }
  const seen: unknown[][] = []
  const real = deps.startChild
  deps.startChild = ((...a: Parameters<typeof startChild>) => (seen.push(a), real(...a))) as typeof startChild
  try {
    const ac = new AbortController()
    const env = { PATH: process.env.PATH, TAG: 'x' }
    const o = { cwd: dir, env, signal: ac.signal, stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'] }
    const args = [CLI, 'a b', "it's"]
    const viaLaunch = await done(launch('claude', process.execPath, args, o))
    assert.equal(seen.length, 1)
    assert.equal(seen[0][0], process.execPath)
    assert.equal(seen[0][1], args) // the very same array, untouched
    assert.equal((seen[0][2] as typeof o).env, env)
    assert.equal((seen[0][2] as typeof o).signal, ac.signal)
    assert.deepEqual(JSON.parse(viaLaunch.out), { argv: ['a b', "it's"], tag: 'x', i: 'in' })
    assert.match(viaLaunch.err, /NOT sandboxed/)
    // a signal ends it the same way
    const sl = launch('claude', process.execPath, ['-e', 'setInterval(()=>{},1000)'], o)
    const closed = new Promise((r) => sl.once('close', (c, s) => r([c, s])))
    sl.kill('SIGTERM')
    assert.deepEqual(await closed, [null, 'SIGTERM'])
  } finally {
    deps.startChild = real
  }
})

test('config `sandbox`: log unless it is enforce; junk is log', () => {
  set(undefined)
  assert.equal(sandboxMode(), 'log')
  set('enforce')
  assert.equal(sandboxMode(), 'enforce')
  set('on' as any)
  assert.equal(sandboxMode(), 'log')
  set('nonsense' as any)
  assert.equal(sandboxMode(), 'log')
})

test('enforce: the wrapped argv runs, the original does not, with the policy for this run', async () => {
  set('enforce', ['example.org'])
  const calls: Call[] = [],
    lists = new Map<string, string[]>()
  const m = fakeManager(calls, lists)
  deps.load = async () => m as any
  const missing = join(dir, 'no-such-cli') // starting this would fail: only the wrapped argv may run
  const cwd = mkdtempSync(join(tmpdir(), 'sb-cwd-'))
  const c = launch('claude', missing, ['-p', "a 'quoted' prompt", '--add-dir', '/work/other'], {
    cwd,
    env: { PATH: process.env.PATH, HOME: '/home/u' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const r = await done(c)
  assert.equal(r.code, 0)
  assert.deepEqual(JSON.parse(r.out), { argv: ['wrapped'], i: 'in' }) // the wrapper's child ran
  assert.match(r.err, /\[sandbox\] enforce:/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].command, `'${missing}' '-p' 'a '\\''quoted'\\'' prompt' '--add-dir' '/work/other'`)
  // this run's list was registered under an unguessable id, then removed at its end
  assert.ok(calls[0].id && calls[0].id.length >= 22)
  assert.equal(lists.size, 0)
  const w: string[] = calls[0].custom.filesystem.allowWrite
  for (const p of [cwd, '/work/other', '/home/u/.claude', '/tmp']) assert.ok(w.includes(p), p)
  assert.ok(calls[0].custom.filesystem.denyRead.some((p: string) => p.endsWith('secrets.json')))
  assert.ok(calls[0].custom.filesystem.denyRead.includes('/var/run/docker.sock'))
})

test('enforce: the host list of this run is registered, with config sandboxHosts added; a refused host is recorded', async () => {
  set('enforce', ['example.org'])
  const calls: Call[] = [],
    lists = new Map<string, string[]>()
  const m = fakeManager(calls, lists)
  deps.load = async () => m as any
  let during: string[] | undefined
  const orig = m.wrapWithSandboxArgv.bind(m)
  m.wrapWithSandboxArgv = async (...a: Parameters<typeof orig>) => ((during = [...lists.values()][0]), orig(...a))
  const c = launch('openai', 'codex', ['exec'], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] })
  const r = await done(c)
  assert.ok(during!.includes('api.openai.com') && during!.includes('github.com') && during!.includes('example.org'))
  assert.ok(!during!.includes('api.anthropic.com'))
  assert.equal(await m.asked('evil.test').then((x: any) => x.allow), false)
  assert.equal(r.code, 0)
})

test('failed init: the run goes on unsandboxed, and its stderr says so', async () => {
  set('enforce')
  deps.load = async () => {
    throw new Error('bwrap: no permissions to create new namespace')
  }
  const c = launch('claude', process.execPath, [CLI, 'plain'], {
    env: { PATH: process.env.PATH, TAG: 't' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const r = await done(c)
  assert.equal(r.code, 0)
  assert.deepEqual(JSON.parse(r.out), { argv: ['plain'], tag: 't', i: 'in' }) // the original argv, as is
  assert.match(r.err, /\[sandbox\] not running: bwrap: no permissions.*NOT sandboxed/)
})

test('a command that cannot be wrapped runs unsandboxed with a note', async () => {
  set('enforce')
  const m = fakeManager([], new Map())
  m.wrapWithSandboxArgv = async () => {
    throw new Error('boom')
  }
  deps.load = async () => m as any
  const r = await done(
    launch('claude', process.execPath, [CLI, 'plain'], {
      env: { PATH: process.env.PATH },
      stdio: ['pipe', 'pipe', 'pipe'],
    }),
  )
  assert.deepEqual(JSON.parse(r.out).argv, ['plain'])
  assert.match(r.err, /could not wrap the command \(boom\).*NOT sandboxed/)
})

test('log: no list is registered and no file is confined; hosts the run reached are named in its stderr', async () => {
  set('log')
  const calls: Call[] = [],
    lists = new Map<string, string[]>()
  const m = fakeManager(calls, lists)
  deps.load = async () => m as any
  const orig = m.wrapWithSandboxArgv.bind(m)
  let allowed: unknown
  m.wrapWithSandboxArgv = async (...a: Parameters<typeof orig>) => {
    allowed = await m.asked('api.some-new-host.test') // as the proxy would, for a host that is on no list
    return orig(...a)
  }
  const r = await done(launch('gemini', process.execPath, [CLI], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] }))
  assert.equal(allowed, true)
  assert.equal(lists.size, 0)
  assert.equal(calls[0].custom.filesystem.disabled, true)
  assert.match(r.err, /log mode: every host allowed and logged/)
  assert.match(r.err, /hosts contacted.*api\.some-new-host\.test:443/)
})

test('the policy: one table, never the Docker socket, secrets unreadable, hosts validated', () => {
  set(undefined, ['extra.example'])
  for (const k of ['claude', 'openai', 'copilot', 'gemini']) {
    const h = allowedHosts(k)
    assert.ok(h.includes('github.com') && h.includes('registry.npmjs.org') && h.includes('extra.example'))
    for (const x of HOSTS[k]) assert.ok(h.includes(x))
  }
  assert.ok(!allowedHosts('claude').includes('api.openai.com'))
  assert.ok(deniedReads().includes('/var/run/docker.sock'))
  assert.ok(!writablePaths('claude', [], '/w', { HOME: '/h' }, '/w/.git').some((p) => p.includes('docker.sock')))
  assert.deepEqual(
    writablePaths('openai', ['--add-dir', 'rel'], '/w', { HOME: '/h', CODEX_HOME: '/acct' }, undefined).slice(0, 2),
    ['/w', '/w/rel'],
  )
  assert.ok(writablePaths('openai', [], '/w', { CODEX_HOME: '/acct' }).includes('/acct'))
  assert.ok(
    validHost('*.example.com') && validHost('a.b:8080') && !validHost('http://x') && !validHost('a b') && !validHost(5),
  )
})

test('ACP: the agent started by acpProcess goes through the sandbox too, and its prompt still completes', async () => {
  const { acpProcess } = await import('./acp.ts')
  const { offDeny } = await import('./launch.ts')
  set('enforce')
  const calls: Call[] = []
  const m = fakeManager(calls, new Map())
  const fake = join(import.meta.dirname, 'testdata', 'fake-acp-agent.mjs')
  m.wrapWithSandboxArgv = async (command: string, _s: unknown, custom: unknown) => {
    calls.push({ command, custom })
    return { argv: [process.execPath, fake], env: process.env } // "inside the sandbox", the fake ACP agent
  }
  deps.load = async () => m as any
  const p = acpProcess({
    provider: 'copilot',
    kind: 'copilot',
    file: join(dir, 'no-such-copilot'),
    argv: ['--acp', '--stdio'],
    cwd: dir,
    env: { PATH: process.env.PATH, FAKE_SCENARIO: 'full' },
    prompt: 'do it',
    json: false,
    policy: { readOnly: false, publish: false, roots: [dir], deny: offDeny(), allow: [] },
    price: () => 0,
  })
  let out = ''
  p.stdout.on('data', (c) => (out += c))
  const code = await new Promise((r) => p.on('close', r))
  assert.equal(code, 0)
  assert.equal(calls.length, 1)
  assert.match(calls[0].command, /no-such-copilot.*--acp.*--stdio/)
  assert.equal(JSON.parse(out.trim().split('\n').at(-1)!).type, 'result')
})
