import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scheduler, type Clock } from './schedule.ts'

// a clock moved by hand: timers fire in order as time passes; idle moments come when `idle()` is called
function fake() {
  let t = 0
  const timers: { at: number; f: () => void }[] = []
  const idles: (() => void)[] = []
  const clock: Clock = {
    now: () => t,
    later: (f, ms) => void timers.push({ at: t + ms, f }),
    idle: (f) => void idles.push(f),
  }
  return {
    clock,
    timers,
    idles,
    pass(ms: number) {
      const end = t + ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        if (!timers.length || timers[0].at > end) break
        const next = timers.shift()!
        t = next.at
        next.f()
      }
      t = end
    },
    /** The browser is idle once: the next waiting callback runs. */
    idle: () => idles.shift()?.(),
    idleAll() {
      while (idles.length) idles.shift()!()
    },
  }
}
const setup = (o: { busy?: () => boolean } = {}) => {
  const f = fake()
  const ran: string[] = []
  const ends: boolean[] = []
  const s = scheduler({
    clock: f.clock,
    busy: o.busy ?? (() => false),
    steps: () => ['over', 'overlap', 'clip'].map((n) => () => void ran.push(n)),
    done: (whole) => void ends.push(whole),
  })
  return { ...f, s, ran, ends }
}

test('it looks two seconds after the page was last touched, when the browser is idle', () => {
  const x = setup()
  x.s.poke()
  x.pass(1999)
  x.idleAll()
  assert.deepEqual(x.ran, [])
  x.pass(1)
  assert.deepEqual(x.ran, [], 'not before the browser is idle')
  x.idleAll()
  assert.deepEqual(x.ran, ['over', 'overlap', 'clip'])
  assert.deepEqual(x.ends, [true])
  // and not again by itself
  x.pass(60_000)
  x.idleAll()
  assert.equal(x.ran.length, 3)
  assert.equal(x.timers.length, 0, 'no timer is left running')
})

test('it does not look while a person types', () => {
  const x = setup()
  x.s.poke() // the page opened
  // a key every 300 ms for a minute
  for (let i = 0; i < 200; i++) {
    x.pass(300)
    x.s.poke()
    x.idleAll()
  }
  assert.deepEqual(x.ran, [])
  assert.ok(x.timers.length <= 1, 'one timer, however many keys')
  // the typing stops: two seconds later it looks, once
  x.pass(2000)
  x.idleAll()
  assert.deepEqual(x.ran, ['over', 'overlap', 'clip'])
})

test('a key during a look ends it before its next step, and the look is made again later', () => {
  const x = setup()
  x.s.poke()
  x.pass(2000)
  x.idle() // over
  assert.deepEqual(x.ran, ['over'])
  x.s.poke() // a key
  x.idleAll()
  assert.deepEqual(x.ran, ['over'], 'no step after the key')
  assert.deepEqual(x.ends, [false])
  x.pass(2000)
  x.idleAll()
  assert.deepEqual(x.ran, ['over', 'over', 'overlap', 'clip'])
  assert.deepEqual(x.ends, [false, true])
})

test('it waits while the page moves or loads, and gives up on one that never stops', () => {
  let busy = true
  const x = setup({ busy: () => busy })
  x.s.poke()
  x.pass(2000 + 5 * 1000)
  x.idleAll()
  assert.deepEqual(x.ran, [])
  busy = false
  x.pass(1000)
  x.idleAll()
  assert.equal(x.ran.length, 3)
  // never stops: a bounded number of asks, then no timer until the page is touched again
  busy = true
  x.s.poke()
  x.pass(10 * 60_000)
  assert.equal(x.timers.length, 0)
  busy = false
  x.pass(60_000)
  x.idleAll()
  assert.equal(x.ran.length, 3)
  x.s.poke()
  x.pass(2000)
  x.idleAll()
  assert.equal(x.ran.length, 6)
})
