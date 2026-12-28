import assert from 'node:assert/strict'
import { test } from 'node:test'
import { iconOf, prefsOf, reach, shownBy, type Env } from './notify.ts'

const env = (over: Partial<Env> = {}): Env => ({
  away: false,
  shown: false,
  permission: 'granted',
  prefs: { waits: true, failed: true },
  ...over,
})
const waits = { why: 'waits' } as const,
  failed = { why: 'failed' } as const

test('away it is a notification, in front of another page a toast, where it shows nothing', () => {
  assert.equal(reach(waits, env({ away: true })), 'desktop')
  assert.equal(reach(waits, env()), 'toast')
  assert.equal(reach(waits, env({ shown: true })), 'none')
  assert.equal(reach(waits, env({ away: true, shown: true })), 'desktop') // the page is open there, but you are not
  assert.equal(reach(waits, env({ away: true, permission: 'default' })), 'none') // never asks by itself
  assert.equal(reach(waits, env({ away: true, permission: 'denied' })), 'none')
  assert.equal(reach(failed, env({ held: true })), 'none') // a focus block
})
test('each switch is for its own reason', () => {
  const only = env({ away: true, prefs: { waits: false, failed: true } })
  assert.equal(reach(waits, only), 'none')
  assert.equal(reach(failed, only), 'desktop')
})
test('the page in front shows its own item, the Inbox all but a run of no work there', () => {
  assert.equal(shownBy({ key: 'pr:a/b#1' }, { item: 'pr:a/b#1', inbox: false }), true)
  assert.equal(shownBy({ key: 'pr:a/b#1' }, { item: 'pr:a/b#2', inbox: false }), false)
  assert.equal(shownBy({ key: 'setup:github' }, { inbox: true }), true)
  assert.equal(shownBy({ key: 'run:1' }, { inbox: true }), false)
})
test('the one switch of before carries over: on is both on, off stays off', () => {
  assert.deepEqual(prefsOf('{"on":true,"cats":{"ci":false}}'), { waits: true, failed: true })
  assert.deepEqual(prefsOf('{"on":false,"cats":{}}'), { waits: false, failed: false })
  assert.deepEqual(prefsOf(null), { waits: false, failed: false })
  assert.deepEqual(prefsOf('no'), { waits: false, failed: false })
  assert.deepEqual(prefsOf('{"waits":false,"failed":true}'), { waits: false, failed: true })
  assert.ok(iconOf('failed').startsWith('data:image/svg+xml'))
})
