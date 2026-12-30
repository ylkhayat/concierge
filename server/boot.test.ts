// The server starts. No other test loads server/index.ts (they load its parts), so a mistake in how the parts are put
// together (a name used before its module ran, a route file handed the wrong thing) showed only on a real start.
// Here it is started as a process of its own, with an empty home (no keys, no config, its own state) on a free port,
// and asked a few things.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { Signals } from '../shared/signals.ts'

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => done(port))
    })
  })

/**
 * A throwaway place for a server: its home, state and config, and `bin`, all it can start by name. The server asks its
 * agents' CLIs who is signed in as it starts, and resumes a run it finds open: here `claude` is the bench's stand-in, and
 * no other agent CLI, nor gh, is there at all. (An empty HOME alone is no fence: macOS finds the real sign-in without it.)
 */
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-boot-'))
  for (const d of ['home', 'state', 'config', 'bin']) mkdirSync(join(dir, d))
  symlinkSync(resolve('dev/overhaul/bench/claude'), join(dir, 'bin', 'claude'))
  symlinkSync(process.execPath, join(dir, 'bin', 'node'))
  for (const tool of ['git', 'sh', 'ps'])
    symlinkSync(
      execFileSync('/bin/sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim(),
      join(dir, 'bin', tool),
    )
  return dir
}
/** The server as a process of its own; `also`: more for node before it (a module loaded first). */
async function boot(also: string[] = [], at?: number, dir = home()) {
  const port = at ?? (await freePort())
  const child = spawn(process.execPath, [...also, 'server/index.ts'], {
    env: {
      PATH: join(dir, 'bin'), // (nothing of this machine's own PATH)
      CONCIERGE_HOST: '127.0.0.1',
      CONCIERGE_SANDBOX_RUNTIME: 'none',
      STUB_LOG: join(dir, 'agents.jsonl'),
      STUB_WORK_MS: '600000',
      HOME: join(dir, 'home'),
      XDG_STATE_HOME: join(dir, 'state'),
      XDG_CONFIG_HOME: join(dir, 'config'),
      CONCIERGE_PORT: String(port),
      DECK_STANDBY: '0',
      // as it runs for real: it serves the built pages too (where they were built: not in CI)
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  const said = async (what: string) => {
    const until = Date.now() + 30_000
    while (!out.includes(what) && child.exitCode === null && Date.now() < until)
      await new Promise((r) => setTimeout(r, 100))
    assert.ok(out.includes(what), `it never said "${what}":\n${out.slice(-2000)}`)
  }
  return { port, child, said, out: () => out }
}

test('the server starts in an empty home and answers', async () => {
  const { port, child, said, out } = await boot()
  try {
    await said('Concierge on http')
    for (const path of ['/api/plans', '/api/setup?light=1', '/api/linear/app', '/api/shared-keys']) {
      const r = await fetch(`http://127.0.0.1:${port}${path}`)
      assert.equal(r.status, 200, `${path} answered ${r.status}: ${(await r.text()).slice(0, 300)}`)
    }
    // a page is told the signals with its first load, and again whole when it comes back (its last id said)
    for (const q of ['', '?last=gone:1']) {
      const ac = new AbortController()
      const r = await fetch(`http://127.0.0.1:${port}/api/events${q}`, { signal: ac.signal })
      let got = ''
      const slow = setTimeout(() => ac.abort(), 10_000)
      for await (const part of r.body!) {
        got += Buffer.from(part).toString()
        if (/event: signals\ndata: .*\n\n/.test(got)) break
      }
      clearTimeout(slow)
      ac.abort()
      // an empty home has no work and no agent (what is wrong with the machine itself is under Setup)
      const { counts, next } = JSON.parse(/event: signals\ndata: (.*)\n/.exec(got)![1]) as Signals
      const work = Object.keys(counts.all ?? {}).filter((name) => name !== 'setup' && name !== 'waiting-on-you')
      assert.deepEqual([work, next], [[], {}])
      assert.ok(got.indexOf('event: exec') < got.indexOf('event: signals'), 'after the lists they count')
    }
    // the pages: a path relative to the file broke when the code moved a folder down, and every page answered 404
    if (existsSync(new URL('../dist/index.html', import.meta.url))) {
      const page = await fetch(`http://127.0.0.1:${port}/plans`)
      assert.equal(page.status, 200, `the page answered ${page.status}`)
      assert.match(page.headers.get('content-type') ?? '', /html/)
    }
    // still up after answering: nothing it scheduled at start threw
    await new Promise((r) => setTimeout(r, 500))
    assert.equal(child.exitCode, null, `it stopped:\n${out().slice(-2000)}`)
  } finally {
    child.kill('SIGKILL')
  }
})

test('a rejection nobody caught is logged and the server goes on; an exception nobody caught stops it as a deploy does, with 1', async () => {
  const faults = `process.on('SIGUSR2', () => void Promise.reject(new Error('lost work')))
process.on('SIGHUP', () => setTimeout(() => { throw new Error('broken state') }))`
  const { port, child, said, out } = await boot(['--import', `data:text/javascript,${encodeURIComponent(faults)}`])
  try {
    await said('Concierge on http')
    child.kill('SIGUSR2')
    await said('the server goes on Error: lost work\n    at ') // with its stack
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/plans`)).status, 200)
    const ended = new Promise((r) => child.once('exit', (code, signal) => r(code ?? signal)))
    child.kill('SIGHUP')
    assert.equal(await ended, 1)
    assert.match(out(), /the server stops Error: broken state\n    at /)
    assert.doesNotMatch(out(), /failed on the way/)
  } finally {
    child.kill('SIGKILL')
  }
})

test('a server whose port is taken stops with 1', async () => {
  const first = await boot()
  try {
    await first.said('Concierge on http')
    const second = await boot([], first.port)
    const code = await new Promise((r) => second.child.once('exit', r))
    assert.equal(code, 1)
    assert.match(second.out(), /EADDRINUSE/)
  } finally {
    first.child.kill('SIGKILL')
  }
})

test('no real agent CLI can be reached from here: the stand-in is the only one by name', async () => {
  const dir = home(),
    env = { PATH: join(dir, 'bin') }
  const found = (cli: string) =>
    execFileSync('/bin/sh', ['-c', `command -v ${cli} || true`], { env, encoding: 'utf8' }).trim()
  assert.deepEqual(['claude', 'codex', 'gemini', 'opencode', 'copilot', 'gh'].map(found), [
    join(dir, 'bin', 'claude'),
    '',
    '',
    '',
    '',
    '',
  ])
  assert.match(execFileSync('claude', ['--version'], { env, encoding: 'utf8' }), /\(stub\)/)
})

test('a run that three crashes in a row cut is not resumed a fourth time, and says why; a deploy in between is not counted', async () => {
  const dir = home(),
    kept = join(dir, 'state', 'review-deck'),
    now = new Date().toISOString()
  mkdirSync(kept)
  const job = { kind: 'review', sessionId: 's', state: 'running', headSha: 'a', queuedAt: now, startedAt: now }
  writeFileSync(
    join(kept, 'state.json'),
    JSON.stringify({ prs: { 'a/b#1': { id: 'a/b#1', repo: 'a/b', number: 1, job } } }),
  )
  // SIGUSR2: says how the start left the run, once it is at work or waits for you; SIGHUP: a crash
  const store = JSON.stringify(new URL('./store.ts', import.meta.url).href)
  const hand = `process.on('SIGUSR2', async () => {
  const { state } = await import(${store}), { job } = state.prs['a/b#1']
  while (job.state === 'queued') await new Promise((r) => setTimeout(r, 50))
  console.log('run: ' + JSON.stringify([job.state, job.continued ?? 0, job.error ?? '']) + '.')
})
process.on('SIGHUP', () => setTimeout(() => { throw new Error('at every start') }))`
  let resumed = 0
  const starts = () =>
    existsSync(join(dir, 'agents.jsonl'))
      ? readFileSync(join(dir, 'agents.jsonl'), 'utf8')
          .split('\n')
          .filter((l) => l.includes('"what":"start"') && l.includes('"resume":true')).length
      : 0
  const agentStarted = async (n: number) => {
    for (const until = Date.now() + 20_000; starts() < n && Date.now() < until;)
      await new Promise((r) => setTimeout(r, 50))
    assert.equal(starts(), n)
  }
  /** One start: how it left the run, then its end by this signal. */
  const start = async (end: 'SIGHUP' | 'SIGTERM') => {
    const { child, said, out } = await boot(
      ['--import', `data:text/javascript,${encodeURIComponent(hand)}`],
      undefined,
      dir,
    )
    try {
      await said('Concierge on http')
      child.kill('SIGUSR2')
      await said('].')
      if (/"running"/.test(out())) await agentStarted(++resumed)
      const ended = new Promise((r) => child.once('exit', (code, signal) => r(code ?? signal)))
      child.kill(end)
      assert.equal(await ended, end === 'SIGHUP' ? 1 : 0, out().slice(-2000))
      return JSON.parse(/run: (\[.*\])\./.exec(out())![1]) as [string, number, string]
    } finally {
      child.kill('SIGKILL')
    }
  }
  assert.deepEqual(await start('SIGHUP'), ['running', 1, ''])
  assert.deepEqual(await start('SIGTERM'), ['running', 2, ''])
  assert.deepEqual(await start('SIGHUP'), ['running', 2, '']) // (after a deploy: resumed, not counted)
  assert.deepEqual(await start('SIGHUP'), ['running', 3, ''])
  const [state, , error] = await start('SIGTERM')
  assert.equal(state, 'interrupted')
  assert.match(error, /Stopped by 3 restarts in a row/)
  // the agent was started again by the four starts that resumed it, and by no other
  assert.equal(starts(), 4)
  // its feed says what stopped it, once for each crash
  const feeds = readdirSync(kept, { recursive: true, encoding: 'utf8' }).filter((f) => /a_b_1\b.*\.jsonl$/.test(f))
  const said = feeds.map((f) => readFileSync(join(kept, f), 'utf8')).join('')
  assert.equal(said.match(/stopped on an error of its own/g)?.length, 3)
})
