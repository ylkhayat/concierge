import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publishMachine, publishStore, type Sent } from './publishing.ts'

const rig = () => {
  const all: Sent[] = [],
    due: (() => void)[] = []
  const m = publishMachine((s) => all.push(s), {
    set: (f) => due.push(f),
    clear: (t) => void (typeof t === 'number' && (due[t - 1] = () => {})),
  })
  return { m, at: () => all.at(-1), tick: () => due.splice(0).forEach((f) => f()) }
}
const held = { did: '2 fixes pushed' }

test('a press is published only when the land is seen to end, not when the server took it', () => {
  const { m, at, tick } = rig()
  m.server(held)
  m.sent()
  m.answered()
  assert.equal(at()!.phase, 'sent')
  m.server({ ...held, running: true })
  assert.equal(at()!.phase, 'running')
  m.server({ did: 'Published', running: true }) // (what is held goes down as it lands: what was pressed is what is said)
  m.server(undefined)
  assert.deepEqual(at(), { phase: 'published', did: '2 fixes pushed' })
  tick()
  assert.equal(at()!.phase, 'rest')
})

test('a land that fails, or is refused, is back at rest', () => {
  const { m, at } = rig()
  m.server(held)
  m.sent()
  m.refused('an agent run is already in progress')
  assert.deepEqual(at(), { phase: 'rest', error: 'an agent run is already in progress' })
  m.sent()
  assert.equal(at()!.error, undefined)
  m.answered()
  m.server({ ...held, running: true })
  m.server({ ...held, failed: 'the branch moved' })
  assert.equal(at()!.phase, 'rest')
})

test('one that was over before the page heard of it is published; an older failure is not taken for this press', () => {
  const a = rig()
  a.m.server({ ...held, failed: 'the last one' })
  a.m.sent()
  a.m.server({ ...held, failed: 'the last one' })
  assert.equal(a.at()!.phase, 'sent')
  a.m.answered()
  a.m.server(undefined)
  assert.equal(a.at()!.phase, 'published')
  const b = rig()
  b.m.server(held)
  b.m.sent()
  b.m.answered()
  b.tick()
  assert.equal(b.at()!.phase, 'published')
})

test('a land started elsewhere shows here too', () => {
  const { m, at } = rig()
  m.server(held)
  m.server({ ...held, running: true })
  m.server(undefined)
  assert.deepEqual(at(), { phase: 'published', did: '2 fixes pushed' })
})

test('every button of one Publish shows the one press, and what one sent another does not send again', () => {
  let t = 0
  const due: (() => void)[] = []
  const s = publishStore({ set: (f) => due.push(f), clear: () => {}, now: () => t })
  const seen: string[] = []
  const leave = s.hear(() => seen.push(`row ${s.get().armed}`))
  s.hear(() => seen.push(`pane ${s.get().armed}`))
  s.server(held)
  assert.equal(s.press('Publish'), false)
  assert.deepEqual(seen.slice(-2), ['row true', 'pane true'])
  t = 100
  assert.equal(s.press('Publish'), false) // (a double-click is one press)
  t = 1000
  assert.equal(s.press('Publish'), true)
  assert.equal(s.press('Publish'), false)
  assert.equal(s.go('Publish'), false)
  assert.equal(s.get().sent.phase, 'sent')
  leave()
})

test('a Publish nobody shows any more is not left armed', () => {
  const s = publishStore({ set: () => 0, clear: () => {}, now: () => 0 })
  const a = s.hear(() => {}),
    b = s.hear(() => {})
  s.press('Publish', true)
  a()
  assert.equal(s.get().armed, true)
  b()
  assert.equal(s.get().armed, false)
})
