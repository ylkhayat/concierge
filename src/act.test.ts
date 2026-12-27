import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { actMachine, DONE_MS, type ActState } from './act.ts'

// a clock the test turns by hand
const fake = () => {
  const due: { f: () => void; ms: number; id: number }[] = []
  let n = 0
  return {
    timers: {
      set: (f: () => void, ms: number) => {
        due.push({ f, ms, id: ++n })
        return n
      },
      clear: (t: unknown) => {
        const i = due.findIndex((d) => d.id === t)
        if (i >= 0) due.splice(i, 1)
      },
    },
    due,
    fire: () => {
      for (const d of due.splice(0)) d.f()
    },
  }
}
const gate = <T>() => {
  let ok!: (v: T) => void, no!: (e: unknown) => void
  const p = new Promise<T>((a, b) => {
    ok = a
    no = b
  })
  return { p, ok, no }
}

test('pending from the call until the answer, then a tick for 900 ms, then idle', async () => {
  const seen: ActState[] = [],
    c = fake(),
    g = gate<{ n: number }>()
  const m = actMachine(
    () => g.p,
    () => undefined,
    (s) => seen.push(s),
    () => {},
    c.timers,
  )
  const r = m.run()
  assert.deepEqual(m.state(), { pending: true, done: false })
  g.ok({ n: 1 })
  assert.deepEqual(await r, { n: 1 })
  assert.deepEqual(m.state(), { pending: false, done: true })
  assert.equal(c.due[0].ms, DONE_MS)
  c.fire()
  assert.deepEqual(m.state(), { pending: false, done: false })
  assert.deepEqual(
    seen.map((s) => `${+s.pending}${+s.done}`),
    ['10', '01', '00'],
  )
})

test('a second run while one is under way is ignored (a click and Enter, a shortcut held down)', async () => {
  let calls = 0
  const g = gate<string>()
  const m = actMachine(
    () => {
      calls++
      return g.p
    },
    () => undefined,
    () => {},
  )
  const a = m.run(),
    b = m.run()
  assert.equal(await b, undefined)
  g.ok('x')
  assert.equal(await a, 'x')
  assert.equal(calls, 1)
})

test('a failure is kept as its reason until the next run or a reset, and nothing is thrown', async () => {
  const errs: string[] = [],
    c = fake()
  let fail = true
  const m = actMachine(
    async () => {
      if (fail) throw new Error('No session any more')
      return 1
    },
    () => ({ onError: (e) => errs.push(e.message) }),
    () => {},
    () => {},
    c.timers,
  )
  assert.equal(await m.run(), undefined)
  assert.deepEqual(m.state(), { pending: false, done: false, error: 'No session any more' })
  assert.deepEqual(errs, ['No session any more'])
  m.reset()
  assert.equal(m.state().error, undefined)
  await m.run()
  assert.equal(m.state().error, 'No session any more')
  fail = false
  const r = m.run()
  assert.equal(m.state().error, undefined) // cleared as the next run starts
  assert.equal(await r, 1)
})

test('what is thrown that is not an Error still reads as a reason', async () => {
  const m = actMachine(
    async () => {
      throw 'refused'
    },
    () => undefined,
    () => {},
  ) // eslint-disable-line @typescript-eslint/only-throw-error
  await m.run()
  assert.equal(m.state().error, 'refused')
})

test("the answer's view goes to the cache before apply and onDone, in that order", async () => {
  const order: string[] = []
  const m = actMachine(
    async (id: string) => ({ ok: true, id, view: [{ path: '/prs/o%2Fr%2312/next', data: { steps: [] } }] }),
    () => ({ apply: (v) => order.push(`apply ${v.id}`), onDone: () => order.push('done') }),
    () => {},
    (v) => order.push(`view ${v[0].path}`),
    fake().timers,
  )
  await m.run('o/r#12')
  assert.deepEqual(order, ['view /prs/o%2Fr%2312/next', 'apply o/r#12', 'done'])
})

test('an answer with no view, or none at all, is fine', async () => {
  let views = 0
  const m = actMachine(
    async () => undefined,
    () => undefined,
    () => {},
    () => {
      views++
    },
    fake().timers,
  )
  await m.run()
  assert.equal(views, 0)
  assert.equal(m.state().done, true)
})

test('a run right after the tick started keeps its own state: the old tick never clears the new run', async () => {
  const c = fake(),
    g = gate<number>()
  let first = true
  const m = actMachine(
    () => (first ? Promise.resolve(1) : g.p),
    () => undefined,
    () => {},
    () => {},
    c.timers,
  )
  await m.run()
  first = false
  const stale = [...c.due]
  const r = m.run()
  for (const d of stale) d.f() // the first tick's timer, had it not been cleared
  assert.deepEqual(m.state(), { pending: true, done: false })
  g.ok(2)
  await r
})

test('a reset while under way leaves the control idle when the answer comes, and still applies it', async () => {
  const g = gate<number>()
  let applied = 0
  const m = actMachine(
    () => g.p,
    () => ({
      apply: () => {
        applied++
      },
    }),
    () => {},
  )
  const r = m.run()
  m.reset()
  g.ok(1)
  await r
  assert.deepEqual(m.state(), { pending: false, done: false })
  assert.equal(applied, 1)
})

test('run from elsewhere (a command, a shortcut), its result is also said; one run at a time with the button', async () => {
  const told: string[] = [],
    g = gate<number>()
  let fail = false
  const m = actMachine(
    () => (fail ? Promise.reject(new Error('Refused')) : g.p),
    () => undefined,
    () => {},
    () => {},
    fake().timers,
  )
  const say = (x: string, tone = 'ok') => told.push(`${tone}: ${x}`)
  const a = m.elsewhere(say, 'Started')(),
    b = m.run() // the button pressed while the command's run is under way
  assert.equal(await b, undefined)
  g.ok(1)
  await a
  fail = true
  await m.elsewhere(say, 'Started')()
  assert.deepEqual(told, ['ok: Started', 'error: Refused'])
  assert.equal(m.state().error, 'Refused')
})

test('a write under way when its page is hidden settles there, and the control says so when the page is back', async () => {
  const seen: ActState[] = [],
    done: number[] = [],
    c = fake()
  let g = gate<number>(),
    calls = 0
  const m = actMachine(
    () => {
      calls++
      return g.p
    },
    () => ({ onDone: (n) => done.push(n) }),
    (s) => seen.push(s),
    () => {},
    c.timers,
  )
  const r = m.run()
  m.drawn(false)
  const before = seen.length
  g.ok(1)
  await r
  c.fire()
  assert.equal(seen.length, before) // nothing is drawn meanwhile
  assert.deepEqual(done, [1])
  m.drawn(true)
  assert.deepEqual(seen.at(-1), { pending: false, done: false })

  // and it answers the next press; a failure met while hidden waits on the control
  g = gate()
  const again = m.run()
  assert.equal(calls, 2)
  m.drawn(false)
  g.no(new Error('Refused'))
  await again
  m.drawn(true)
  assert.deepEqual(seen.at(-1), { pending: false, done: false, error: 'Refused' })
})

test('no field says why its write failed in its placeholder: the words it failed to save hide it', () => {
  const said = globSync('src/**/*.tsx').filter((f) => /placeholder=\{[^}]*\berror\b/.test(readFileSync(f, 'utf8')))
  assert.deepEqual(said, [])
})
