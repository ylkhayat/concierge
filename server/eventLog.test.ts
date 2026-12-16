// The live stream's memory: ids, replay after a gap, starting over (an old id, another run of the server), the age and
// size bounds, the heartbeat; and the same through a real server's /api/events (ids, ?last=, resync, ping).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, mock } from 'node:test'
import { createLog, startBeat } from './eventLog.ts'

test('every event gets the next id, tied to this run of the server', () => {
  const log = createLog({ boot: 'abc' })
  assert.equal(log.record('prs-patch', '1'), 'abc:1')
  assert.equal(log.record('exec-patch', '2'), 'abc:2')
  assert.equal(log.record('stale', '3'), 'abc:3')
  assert.equal(log.last(), 'abc:3')
})

test('a page that was never connected gets everything whole; one that is up to date gets nothing', () => {
  const log = createLog({ boot: 'abc' })
  log.record('prs-patch', '1')
  assert.deepEqual(log.since(undefined), { kind: 'fresh' })
  assert.deepEqual(log.since('abc:1'), { kind: 'replay', events: [] })
})

test('after a gap, only what was missed comes, in order', () => {
  const log = createLog({ boot: 'abc' })
  for (const d of ['1', '2', '3', '4']) log.record('prs-patch', d)
  const c = log.since('abc:2')
  assert.equal(c.kind, 'replay')
  if (c.kind === 'replay')
    assert.deepEqual(
      c.events.map((e) => e.data),
      ['3', '4'],
    )
})

test('another run of the server, an unreadable id or one from the future starts over', () => {
  const log = createLog({ boot: 'abc' })
  log.record('prs-patch', '1')
  assert.deepEqual(log.since('zzz:1'), { kind: 'resync', why: 'server restarted' })
  assert.equal(log.since('nonsense').kind, 'resync')
  assert.equal(log.since('abc:x').kind, 'resync')
  assert.deepEqual(log.since('abc:9'), { kind: 'resync', why: 'id from the future' })
})

test('an id older than what is kept starts over, by count and by age', () => {
  let t = 0
  const log = createLog({ boot: 'abc', max: 3, maxAgeMs: 1000, now: () => t })
  for (let i = 1; i <= 5; i++) log.record('prs-patch', String(i))
  assert.deepEqual(log.since('abc:1'), { kind: 'resync', why: 'too old' }) // 2 is gone
  assert.equal(log.since('abc:2').kind, 'replay') // 3, 4, 5 are kept
  t = 2000 // all of it is past its age
  assert.deepEqual(log.since('abc:2'), { kind: 'resync', why: 'too old' })
  assert.deepEqual(log.since('abc:5'), { kind: 'replay', events: [] }) // nothing was missed
})

test('a patch replayed onto the list gives what seeing it live gave', async () => {
  const { patched } = await import('../src/liveState.ts')
  const log = createLog({ boot: 'abc' })
  const patches = [
    {
      set: [
        { id: 'a', n: 1 },
        { id: 'b', n: 1 },
      ],
      del: [],
      order: ['a', 'b'],
    },
    {
      set: [
        { id: 'b', n: 2 },
        { id: 'c', n: 1 },
      ],
      del: [],
      order: ['b', 'a', 'c'],
    },
    { set: [], del: ['a'], order: ['b', 'c'] },
  ]
  for (const p of patches) log.record('prs-patch', JSON.stringify(p))
  let live: { id: string; n: number }[] = []
  for (const p of patches) live = patched(live, p)
  // a page that had seen the first only, and is sent the rest
  let back = patched([], patches[0])
  const c = log.since('abc:1')
  assert.equal(c.kind, 'replay')
  if (c.kind === 'replay') for (const e of c.events) back = patched(back, JSON.parse(e.data))
  assert.deepEqual(back, live)
})

test('the heartbeat comes every period and stops when stopped', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const beat = mock.fn()
  const stop = startBeat(beat, 20_000)
  t.mock.timers.tick(19_999)
  assert.equal(beat.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.equal(beat.mock.callCount(), 1)
  t.mock.timers.tick(40_000)
  assert.equal(beat.mock.callCount(), 3)
  stop()
  t.mock.timers.tick(60_000)
  assert.equal(beat.mock.callCount(), 3)
})

test('a beat that throws (the stream just closed) does not stop the server', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const stop = startBeat(() => {
    throw new Error('closed')
  }, 1000)
  t.mock.timers.tick(3000)
  stop()
})

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => done(port))
    })
  })

/** The first `ms` of a stream, as [event, id, data] triples. */
async function listen(url: string, ms: number, headers: Record<string, string> = {}) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), ms)
  const got: { event: string; id?: string; data: string }[] = []
  try {
    const r = await fetch(url, { headers, signal: ac.signal })
    let buf = ''
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      buf += new TextDecoder().decode(chunk)
      for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const f = (k: string) => block.match(new RegExp(`^${k}: ?(.*)$`, 'm'))?.[1]
        got.push({ event: f('event') ?? 'message', id: f('id'), data: f('data') ?? '' })
      }
    }
  } catch {
    /* aborted: that is the end of the listening */
  }
  clearTimeout(timer)
  return got
}

test('through a real server: ids, a heartbeat, ?last= and the header resume, an old or foreign id resyncs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-sse-'))
  for (const d of ['home', 'state', 'config']) mkdirSync(join(dir, d))
  const port = await freePort()
  const child = spawn(process.execPath, ['server/index.ts'], {
    env: {
      PATH: process.env.PATH,
      HOME: join(dir, 'home'),
      XDG_STATE_HOME: join(dir, 'state'),
      XDG_CONFIG_HOME: join(dir, 'config'),
      CONCIERGE_PORT: String(port),
      DECK_STANDBY: '0',
      NODE_ENV: 'production',
      CONCIERGE_HEARTBEAT_MS: '300',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  try {
    const until = Date.now() + 30_000
    while (!out.includes('Concierge on http') && child.exitCode === null && Date.now() < until)
      await new Promise((r) => setTimeout(r, 100))
    assert.ok(out.includes('Concierge on http'), `it did not start:\n${out.slice(-2000)}`)
    const url = `http://127.0.0.1:${port}/api/events`
    // first connect: hello, the whole lists with an id, and then the heartbeat
    const first = await listen(url, 1500)
    const names = first.map((e) => e.event)
    assert.equal(names[0], 'hello')
    assert.ok(names.includes('prs') && names.includes('exec'), names.join())
    assert.ok(!names.includes('resync'), 'a first connect is not a resync')
    assert.ok(names.filter((n) => n === 'ping').length >= 2, `no heartbeat: ${names.join()}`)
    const id = first.find((e) => e.event === 'prs')?.id
    assert.match(id ?? '', /^[a-z0-9]+:\d+$/)
    // back with the id (the header, as the browser does; and ?last=, as the worker does): no whole lists, no resync
    for (const again of [await listen(url, 600, { 'last-event-id': id! }), await listen(`${url}?last=${id}`, 600)]) {
      const n = again.map((e) => e.event)
      assert.ok(n.includes('hello') && n.includes('health'), n.join())
      assert.ok(!n.includes('prs') && !n.includes('exec') && !n.includes('resync'), `resumed, but: ${n.join()}`)
    }
    // another run's id, or one too far ahead: told to start over, and sent the lists whole
    for (const stale of ['other:3', `${id!.split(':')[0]}:99999`]) {
      const n = (await listen(`${url}?last=${stale}`, 600)).map((e) => e.event)
      assert.ok(n.indexOf('resync') > 0 && n.indexOf('prs') > n.indexOf('resync'), `${stale}: ${n.join()}`)
    }
  } finally {
    child.kill('SIGKILL')
  }
})
