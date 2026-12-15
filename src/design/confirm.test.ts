import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ARM_MS, armMachine } from './confirm.ts'

const fake = () => {
  let now = 0
  const due: { at: number; f: () => void }[] = []
  return {
    timers: {
      set: (f: () => void, ms: number) => {
        const x = { at: now + ms, f }
        due.push(x)
        return x
      },
      clear: (x: unknown) => {
        const i = due.indexOf(x as (typeof due)[0])
        if (i >= 0) due.splice(i, 1)
      },
      now: () => now,
    },
    pass: (ms: number) => {
      now += ms
      for (const x of [...due])
        if (x.at <= now) {
          due.splice(due.indexOf(x), 1)
          x.f()
        }
    },
  }
}

test('the first press arms, the second goes', () => {
  const said: boolean[] = [],
    c = fake(),
    m = armMachine((a) => said.push(a), ARM_MS, c.timers)
  assert.equal(m.press(), false)
  assert.equal(m.armed(), true)
  c.pass(800)
  assert.equal(m.press(), true)
  assert.equal(m.armed(), false)
  assert.deepEqual(said, [true, false])
})
test('left alone it disarms, and the next press arms again', () => {
  const c = fake(),
    m = armMachine(() => {}, ARM_MS, c.timers)
  m.press()
  c.pass(ARM_MS)
  assert.equal(m.armed(), false)
  assert.equal(m.press(), false)
})
test('a double-click is one press, not an answer', () => {
  const c = fake(),
    m = armMachine(() => {}, ARM_MS, c.timers)
  m.press()
  c.pass(120)
  assert.equal(m.press(), false)
  assert.equal(m.armed(), true)
  c.pass(400)
  assert.equal(m.press(), true)
})
test('armed from the keyboard it waits until pressed again or left', () => {
  const c = fake(),
    m = armMachine(() => {}, ARM_MS, c.timers)
  m.press(true)
  c.pass(60_000)
  assert.equal(m.armed(), true)
  m.disarm()
  assert.equal(m.armed(), false)
  assert.equal(m.press(true), false)
  c.pass(1000)
  assert.equal(m.press(true), true)
})
