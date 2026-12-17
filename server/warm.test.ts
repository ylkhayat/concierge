// Warm agent connections (warm.ts) against the FAKE ACP agent (testdata/fake-acp-agent.mjs): no model, no network.
// The timings printed are FAKE-AGENT numbers (a node script that answers at once): the real saving is unknown.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { afterEach } from 'node:test'
import { acpProcess, openConn, type ConnSpec } from './acp.ts'
import { offDeny } from './launch.ts'
import { CHILDREN_DIR } from './proc.ts'
import { deps as sandboxDeps, resetSandboxForTest } from './sandbox.ts'
import { config } from './store.ts'
import { createPool, WARM, withoutRunEnv, type WarmSpec } from './warm.ts'

const FAKE = join(import.meta.dirname, 'testdata', 'fake-acp-agent.mjs')
const dir = mkdtempSync(join(tmpdir(), 'warm-test-'))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(f: () => boolean, ms = 5000) {
  const t = Date.now()
  while (!f()) {
    if (Date.now() - t > ms) throw new Error('timed out')
    await sleep(10)
  }
}
let n = 0
const spec = (o: Partial<WarmSpec> = {}, log = join(dir, `l${n++}.log`)): WarmSpec => ({
  account: 'gm',
  kind: 'gemini',
  file: process.execPath,
  argv: [FAKE],
  cwd: dir,
  env: { PATH: process.env.PATH, FAKE_SCENARIO: 'full', FAKE_LOG: log },
  ...o,
})
const logOf = (s: WarmSpec) => {
  const f = s.env!.FAKE_LOG!
  return existsSync(f)
    ? readFileSync(f, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : []
}
const spawns = (s: WarmSpec) => logOf(s).filter((m) => m.method === 'initialize').length
const sessions = (s: WarmSpec) => logOf(s).filter((m) => m.method === 'session/new').length

// a pool with the account present, the real fake agent, a short everything
const pools: ReturnType<typeof createPool>[] = []
afterEach(async () => {
  await Promise.all(pools.splice(0).map((p) => p.drain()))
})
const mk = (o: Partial<typeof WARM> = {}, d: Parameters<typeof createPool>[1] = {}) =>
  track(createPool({ ...WARM, heartbeatMs: 50, idleMs: 60_000, ...o }, { live: () => true, rss: async () => 10, ...d }))
function track<T extends ReturnType<typeof createPool>>(p: T) {
  pools.push(p)
  return p
}

async function runOn(s: WarmSpec, lease?: ReturnType<ReturnType<typeof mk>['acquire']>) {
  const p = acpProcess({
    provider: 'gemini',
    kind: 'gemini',
    file: s.file,
    argv: s.argv,
    cwd: s.cwd,
    env: s.env,
    prompt: 'do it',
    json: false,
    policy: { readOnly: false, publish: false, roots: [dir], deny: offDeny(), allow: [] },
    price: () => 0,
    warm: lease,
  })
  let out = ''
  p.stdout.on('data', (c) => (out += c))
  const code = await new Promise((r) => p.on('close', r))
  const last = JSON.parse(out.trim().split('\n').at(-1)!)
  return { code, last, pid: p.pid }
}
const warmCount = (pool: ReturnType<typeof mk>) => pool.stats().warm

test('the second message to the same account starts on a warm connection: no spawn on its path, a fresh session', async () => {
  const pool = mk()
  const s = spec()
  // message 1: nothing warm yet: a cold start, and the next connection starts coming
  const t0 = performance.now()
  assert.equal(pool.acquire(s), undefined)
  const first = await runOn(s)
  const cold = performance.now() - t0
  assert.equal(first.code, 0)
  await until(() => warmCount(pool) === 1)
  const spawnedBefore = spawns(s)
  // message 2: the warm one is handed out
  const t1 = performance.now()
  const lease = pool.acquire(s)
  assert.ok(lease, 'a warm connection was ready')
  assert.equal(pool.stats().hits, 1)
  const second = await runOn(s, lease)
  const warm = performance.now() - t1
  assert.equal(second.code, 0)
  assert.equal(second.pid, lease!.conn.child.pid, 'the run is on the pre-started process')
  assert.equal(second.last.subtype, 'success')
  // that run's own path started nothing: the only spawn since is the replacement acquire() set going
  assert.ok(spawns(s) <= spawnedBefore + 1) // at most the replacement, started by the acquire
  assert.equal(pool.stats().spawned, 2)
  // a fresh ACP session each time, never a reused one
  assert.equal(sessions(s), 2)
  console.log(
    `FAKE-AGENT numbers (not real CLIs): cold start-to-result ${cold.toFixed(0)} ms, warm ${warm.toFixed(0)} ms`,
  )
  await pool.drain()
})

test('a warm connection serves one run by default: it is ended after it, never reused', async () => {
  const pool = mk()
  const s = spec()
  pool.acquire(s)
  await until(() => warmCount(pool) === 1)
  const lease = pool.acquire(s)!
  const pid = lease.conn.child.pid
  await runOn(s, lease)
  await until(() => warmCount(pool) === 1) // the replacement
  const next = pool.acquire(s)!
  assert.notEqual(next.conn.child.pid, pid)
  next.release(false)
  await pool.drain()
})

test('maxSessions 2: the same process serves two runs, each with its own session, and the handlers are not shared', async () => {
  const pool = mk({ maxSessions: 2, perAccount: 1 })
  const s = spec()
  pool.acquire(s)
  await until(() => warmCount(pool) === 1)
  const l1 = pool.acquire(s)!
  const pid = l1.conn.child.pid
  const r1 = await runOn(s, l1)
  assert.equal(r1.last.result, 'Done {"ok":true}')
  const l2 = pool.acquire(s)!
  assert.ok(l2, 'handed back after a clean run')
  assert.equal(l2.conn.child.pid, pid)
  const r2 = await runOn(s, l2)
  assert.equal(r2.last.result, 'Done {"ok":true}')
  assert.equal(sessions(s), 2)
  await pool.drain()
})

test('a crashed idle connection is replaced; a crash mid-run is an error run and the connection is not reused', async () => {
  const pool = mk()
  const s = spec()
  pool.acquire(s)
  await until(() => warmCount(pool) === 1)
  const lease = pool.acquire(s)!
  lease.conn.child.kill('SIGKILL') // dies while warm
  await until(() => lease.conn.dead)
  lease.release(false)
  await until(() => warmCount(pool) === 1) // the replacement from that acquire
  // kill the idle one: the next acquire is cold, and a new one comes
  const idle = pool.acquire(s)!
  idle.release(false)
  await until(() => warmCount(pool) === 1)
  const crash = spec({ env: { ...s.env, FAKE_SCENARIO: 'crash' } })
  const p2 = createPool({ ...WARM, heartbeatMs: 50 }, { live: () => true, rss: async () => 10 })
  p2.acquire(crash)
  await until(() => p2.stats().warm === 1)
  const l = p2.acquire(crash)!
  const r = await runOn(crash, l)
  assert.equal(r.code, 1)
  assert.equal(r.last.is_error, true)
  assert.match(r.last.result, /exited before it finished/)
  await until(() => p2.stats().warm === 1) // replaced for the next one
  await pool.drain()
  await p2.drain()
})

test('a connection that died while idle is dropped by the heartbeat and never handed out', async () => {
  const pool = mk()
  const s = spec()
  let conn: ReturnType<typeof openConn> | undefined
  const p = mk({}, { open: (x: ConnSpec) => (conn = openConn(x)) })
  p.acquire(s)
  await until(() => p.stats().warm === 1)
  conn!.child.kill('SIGKILL')
  await until(() => p.stats().warm === 0)
  assert.equal(p.acquire(s), undefined)
  await p.drain()
  await pool.drain()
})

test('idle timeout: an unused connection is ended and the account holds nothing after', async () => {
  const pool = mk({ idleMs: 80 })
  const s = spec()
  let conn: ReturnType<typeof openConn> | undefined
  const p = createPool({ ...WARM, idleMs: 80 }, { open: (x: ConnSpec) => (conn = openConn(x)), live: () => true })
  p.acquire(s)
  await until(() => p.stats().warm === 1)
  await conn!.exited
  assert.equal(p.stats().warm, 0)
  assert.deepEqual(p.stats().accounts, {})
  await pool.drain()
})

test('an account change drains the pool: signed out (live false) ends it and starts nothing; drain(account) ends one', async () => {
  let live = true
  const pool = mk({}, { live: () => live })
  const s = spec()
  const other = spec({ account: 'gm2' })
  pool.acquire(s)
  pool.acquire(other)
  await until(() => pool.stats().warm === 2)
  const ended = await (async () => {
    await pool.drain('gm2')
    return pool.stats().accounts
  })()
  assert.deepEqual(ended, { gm: 1 })
  live = false
  assert.equal(pool.acquire(s), undefined, 'a signed-out account gets no warm connection')
  assert.equal(pool.stats().warm, 0, 'and nothing is started for it')
  await pool.drain()
})

test('a model, folder or env change ends the stale warm connection (it was started another way) and starts a cold run', async () => {
  const pool = mk()
  const s = spec()
  pool.acquire(s)
  await until(() => pool.stats().warm === 1)
  const other = { ...s, argv: [FAKE, '-m', 'other-model'] }
  assert.equal(pool.acquire(other), undefined)
  await until(() => pool.stats().warm === 1) // the new way of starting is warm now
  assert.equal(pool.acquire({ ...other, cwd: tmpdir() }), undefined)
  await until(() => pool.stats().warm === 1)
  const e = { ...other, cwd: tmpdir(), env: { ...other.env, GEMINI_CLI_HOME: '/someone/else' } }
  assert.equal(pool.acquire(e), undefined, 'another account home never gets the first one’s process')
  await pool.drain()
})

test('concurrent acquires never share a connection, and the per-account and global caps hold', async () => {
  const pool = mk({ perAccount: 2, global: 3 })
  const a = spec(),
    b = spec({ account: 'b' }),
    c = spec({ account: 'c' })
  pool.acquire(a) // starts two for a
  pool.acquire(b) // one for b: the global cap (3) is reached
  pool.acquire(c)
  await until(() => pool.stats().warm === 3)
  assert.equal(pool.stats().accounts.c, undefined, 'the global cap held')
  const l1 = pool.acquire(a)!,
    l2 = pool.acquire(a)!
  assert.ok(l1 && l2)
  assert.notEqual(l1.conn, l2.conn)
  assert.notEqual(l1.conn.child.pid, l2.conn.child.pid)
  assert.equal(pool.acquire({ ...a, argv: [FAKE, 'x'] }), undefined)
  l1.release(false)
  l2.release(false)
  await pool.drain()
})

test('the memory ceiling ends an idle connection that grew', async () => {
  let mb = 10
  const pool = mk({ maxRssMb: 100 }, { rss: async () => mb })
  const s = spec()
  pool.acquire(s)
  await until(() => pool.stats().warm === 1)
  mb = 500
  await pool.sweep()
  assert.equal(pool.stats().warm, 0)
  await pool.drain()
})

test('only the kinds listed are warm (Copilot is not: its tokens come from per-run OTel), and a tagged run is cold', async () => {
  const pool = mk()
  assert.equal(pool.acquire(spec({ kind: 'copilot' })), undefined)
  assert.equal(pool.stats().spawned, 0)
  assert.equal(pool.acquire(spec({ env: { PATH: process.env.PATH, CONCIERGE_RUN_FOR: 'r1' } })), undefined)
  assert.equal(pool.stats().spawned, 0)
  const off = createPool({ ...WARM, enabled: false })
  assert.equal(off.acquire(spec()), undefined)
  assert.equal(off.stats().spawned, 0)
})

test('per-run env: the run id of OTel and the launch-unique CONCIERGE_RUN do not stop a warm hit, and are not in a warm process', async () => {
  const s = spec()
  const withOtel = (id: string) =>
    ({
      ...s,
      env: {
        ...s.env,
        OTEL_RESOURCE_ATTRIBUTES: `concierge.run_id=${id}`,
        GEMINI_TELEMETRY_OTLP_ENDPOINT: `http://127.0.0.1:1/r/${id}`,
        GEMINI_TELEMETRY_ENABLED: 'true',
        CONCIERGE_RUN: `uuid-${id}`,
      },
    }) as WarmSpec
  const a = withOtel('a1')
  const stripped = withoutRunEnv(a.env!, 'gemini')
  assert.equal(stripped.OTEL_RESOURCE_ATTRIBUTES, undefined)
  assert.equal(stripped.GEMINI_TELEMETRY_OTLP_ENDPOINT, undefined)
  assert.equal(stripped.FAKE_SCENARIO, 'full') // everything else is kept
  assert.equal(withoutRunEnv(a.env!, 'copilot').COPILOT_OTEL_ENABLED, undefined)
  const pool = mk()
  pool.acquire({ ...a, env: stripped })
  await until(() => pool.stats().warm === 1)
  // the next run's env differs only by its CONCIERGE_RUN (and the OTel it is stripped of): a hit
  const b = withOtel('b2')
  const lease = pool.acquire({ ...b, env: withoutRunEnv({ ...b.env }, 'gemini') })
  assert.ok(lease)
  lease.release(false)
  await pool.drain()
})

test('the sandbox wrapper applies to every warm connection, and each is in the proc registry', async () => {
  const wrapped: string[] = []
  const real = sandboxDeps.load
  const prevMode = config.sandbox
  config.sandbox = 'enforce'
  resetSandboxForTest()
  sandboxDeps.load = async () =>
    ({
      initialize: async () => {},
      registerCommandNetworkLists: () => {},
      unregisterCommandNetworkLists: () => {},
      wrapWithSandboxArgv: async (command: string) => {
        wrapped.push(command)
        return { argv: [process.execPath, FAKE], env: process.env }
      },
    }) as any
  try {
    const pool = mk()
    const s = spec({ file: join(dir, 'no-such-gemini'), argv: ['--acp'] })
    pool.acquire(s)
    await until(() => pool.stats().warm === 1)
    assert.equal(wrapped.length, 1)
    assert.match(wrapped[0], /no-such-gemini.*--acp/)
    // a switch of the sandbox mode makes it a different start: the warm one is stale
    config.sandbox = 'log'
    assert.equal(pool.acquire(s), undefined)
    await until(() => wrapped.length === 1 || pool.stats().warm === 1)
    await pool.drain()
  } finally {
    sandboxDeps.load = real
    config.sandbox = prevMode
    resetSandboxForTest()
  }
})

test('every warm child is in the proc registry (sweepStale finds it), and is out of it when ended', async () => {
  const pool = mk()
  const s = spec()
  let conn: ReturnType<typeof openConn> | undefined
  const p = createPool({ ...WARM }, { open: (x: ConnSpec) => (conn = openConn(x)), live: () => true })
  p.acquire(s)
  await until(() => p.stats().warm === 1)
  const pid = conn!.child.pid!
  const listed = () =>
    readdirSync(CHILDREN_DIR)
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => JSON.parse(readFileSync(join(CHILDREN_DIR, f), 'utf8')).children.map((c: any) => c.pid))
  assert.ok(listed().includes(pid))
  await p.drain()
  await conn!.exited
  await until(() => !existsSync(CHILDREN_DIR) || !listed().includes(pid))
  await pool.drain()
})
