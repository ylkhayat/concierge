// The live worker's logic: it opens the stream again saying the last id, keeps its lists right across a replay, passes
// 'resync' on, reopens a stream that went quiet, and the page's Offline waits to see whether the stream comes back.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { CLOSED, createLive, offlineGate, SILENT_MS, type Msg, type Source } from './liveCore.ts'

class Fake implements Source {
  readyState = 0
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  on = new Map<string, (e: MessageEvent<string>) => void>()
  url: string
  constructor(url: string) {
    this.url = url
  }
  addEventListener(name: string, fn: (e: MessageEvent<string>) => void) {
    this.on.set(name, fn)
  }
  close() {
    this.closed = true
  }
  say(name: string, data: unknown = '', id = '') {
    this.on.get(name)?.({ data: typeof data === 'string' ? data : JSON.stringify(data), lastEventId: id } as never)
  }
}
function rig(t: TestContext, scope?: string) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sources: Fake[] = [],
    sent: Msg[] = []
  const live = createLive({
    scope,
    open: (u) => sources[sources.push(new Fake(u)) - 1] as never,
    send: (m) => sent.push(m),
  })
  live.start()
  return { live, sources, sent, now: () => sources[sources.length - 1] }
}

test('a stream opened again says the last id it got, with its scope', (t) => {
  const { sources, now } = rig(t, 'fleet')
  assert.equal(sources[0].url, '/api/events?scope=fleet')
  now().say('prs', [{ id: 'a' }], 'x:4')
  now().say('prs-patch', { set: [], del: [], order: ['a'] }, 'x:5')
  now().say('health', {}) // no id: the last one stays
  now().readyState = CLOSED
  now().onerror?.()
  t.mock.timers.tick(1000)
  assert.equal(sources.length, 2)
  assert.equal(sources[1].url, '/api/events?scope=fleet&last=x%3A5')
})

test('without a scope or an id the url is plain', (t) => {
  const { sources } = rig(t)
  assert.equal(sources[0].url, '/api/events')
})

test('a replay lands on the cached list as seeing it live would: a new tab gets the list as it is', (t) => {
  const { sources, live } = rig(t)
  const s = sources[0]
  s.say(
    'prs',
    [
      { id: 'a', n: 1 },
      { id: 'b', n: 1 },
    ],
    'x:1',
  )
  // the drop, then the replay of what was missed, on the same cached list
  s.onerror?.()
  s.say(
    'prs-patch',
    {
      set: [
        { id: 'b', n: 2 },
        { id: 'c', n: 1 },
      ],
      del: ['a'],
      order: ['b', 'c'],
    },
    'x:2',
  )
  const prs = live.current().find((m) => m.type === 'prs')
  assert.deepEqual(JSON.parse(prs!.data!), [
    { id: 'b', n: 2 },
    { id: 'c', n: 1 },
  ])
  assert.equal(live.lastId(), 'x:2')
})

test('a board patch keeps the rest of the board (meta) and the tickets right', (t) => {
  const { sources, live } = rig(t)
  const s = sources[0]
  s.say('exec', { polling: false, tickets: [{ id: 't1' }] }, 'x:1')
  s.say('exec-patch', { set: [{ id: 't2' }], del: [], order: ['t1', 't2'], meta: { polling: true } }, 'x:2')
  const exec = JSON.parse(live.current().find((m) => m.type === 'exec')!.data!)
  assert.deepEqual(exec, { polling: true, tickets: [{ id: 't1' }, { id: 't2' }] })
})

test('the signals go to every tab as they come, and a tab that opens later gets the last ones', (t) => {
  const { sources, sent, live } = rig(t)
  const said = (n: number) => ({ counts: { all: { working: n } }, next: {} })
  sources[0].say('signals', said(1))
  sources[0].say('signals', said(2))
  assert.equal(sent.filter((m) => m.type === 'signals').length, 2)
  assert.deepEqual(JSON.parse(live.current().find((m) => m.type === 'signals')!.data!), said(2))
})

test('resync is passed on to the tabs and drops the lists it can not patch; the lists after it replace them', (t) => {
  const { sources, sent, live } = rig(t)
  const s = sources[0]
  s.say('prs', [{ id: 'a' }], 'x:1')
  s.say('resync', 'server restarted')
  assert.ok(sent.some((m) => m.type === 'resync'))
  assert.equal(
    live.current().find((m) => m.type === 'prs'),
    undefined,
  )
  s.say('prs-patch', { set: [{ id: 'z' }], del: [], order: ['z'] }, 'y:1') // a patch before the whole list: nothing to land on
  assert.equal(
    live.current().find((m) => m.type === 'prs'),
    undefined,
  )
  s.say('prs', [{ id: 'z' }], 'y:1')
  assert.deepEqual(JSON.parse(live.current().find((m) => m.type === 'prs')!.data!), [{ id: 'z' }])
})

test('a stream that goes quiet is opened again after a minute, saying the last id; a ping keeps it', (t) => {
  const { sources, sent, now } = rig(t)
  now().onopen?.()
  now().say('prs', [{ id: 'a' }], 'x:3')
  t.mock.timers.tick(SILENT_MS - 1000)
  now().say('ping')
  t.mock.timers.tick(SILENT_MS - 1000)
  assert.equal(sources.length, 1, 'a ping was heard: not dropped')
  t.mock.timers.tick(1000)
  assert.equal(sources.length, 2)
  assert.equal(sources[0].closed, true)
  assert.match(sources[1].url, /last=x%3A3$/)
  assert.deepEqual(
    sent.filter((m) => m.type === 'error' || m.type === 'open').map((m) => m.type),
    ['open', 'error'],
  )
  sources[1].onopen?.()
  assert.equal(sent.at(-1)?.type, 'open')
})

test('events of a stream already left are ignored', (t) => {
  const { sources, sent } = rig(t)
  t.mock.timers.tick(SILENT_MS)
  sources[0].say('signals', [], 'x:9')
  assert.ok(!sent.some((m) => m.type === 'signals'))
})

test('a stream the browser gave up on is opened again, waiting longer each time up to 15 s', (t) => {
  const { sources, now } = rig(t)
  for (const wait of [1000, 2000, 4000, 8000, 15000, 15000]) {
    now().readyState = CLOSED
    now().onerror?.()
    const n = sources.length
    t.mock.timers.tick(wait - 1)
    assert.equal(sources.length, n)
    t.mock.timers.tick(1)
    assert.equal(sources.length, n + 1)
  }
})

test('Offline waits: a quick reconnect never shows it, a real drop shows it after 2 s, and coming back is at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const shown: boolean[] = []
  const gate = offlineGate((c) => shown.push(c))
  gate.up()
  gate.down()
  t.mock.timers.tick(1500)
  gate.up() // back in time
  t.mock.timers.tick(5000)
  assert.deepEqual(shown, [true, true])
  gate.down()
  gate.down() // a second error does not push it later
  t.mock.timers.tick(1999)
  assert.deepEqual(shown, [true, true])
  t.mock.timers.tick(1)
  assert.deepEqual(shown, [true, true, false])
  gate.up()
  assert.deepEqual(shown, [true, true, false, true])
})
