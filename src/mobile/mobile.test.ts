// The phone app's gestures and its history: where a dragged sheet rests, how a swiped row gives way, which way a swipe
// goes, and which popstate closes which layer.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { waitsOnYou } from './counts.ts'
import { direction, rubber, settle } from './gesture.ts'
import { addressOf, depthOf, openedBy } from './nav.ts'

const H = 800,
  half = 400

test('a sheet let go slowly rests at the nearest stop', () => {
  assert.equal(settle(30, 0, { half, full: 0 }, H), 'full')
  assert.equal(settle(350, 0, { half, full: 0 }, H), 'half')
  assert.equal(settle(700, 0, { half, full: 0 }, H), 'close')
  // with no half, the middle goes to whichever end is nearer
  assert.equal(settle(380, 0, { full: 0 }, H), 'full')
  assert.equal(settle(420, 0, { full: 0 }, H), 'close')
})

test('a sheet flung moves one stop that way: down from half closes, up from half opens it full', () => {
  assert.equal(settle(120, 1.5, { half, full: 0 }, H), 'half')
  assert.equal(settle(430, 1.5, { half, full: 0 }, H), 'close')
  assert.equal(settle(380, -1.5, { half, full: 0 }, H), 'full')
  assert.equal(settle(600, -1.5, { half, full: 0 }, H), 'half')
  assert.equal(settle(100, 1.5, { full: 0 }, H), 'close')
})

test('a swiped row never goes right, and past its actions gives way slowly', () => {
  assert.equal(rubber(40, 152), 0)
  assert.equal(rubber(-100, 152), -100)
  assert.equal(rubber(-152, 152), -152)
  assert.ok(rubber(-252, 152) > -252 && rubber(-252, 152) < -152)
})

test('a swipe is sideways only once it clearly is', () => {
  assert.equal(direction(4, 2), undefined)
  assert.equal(direction(20, 6), 'x')
  assert.equal(direction(-20, 6), 'x')
  assert.equal(direction(6, 20), 'y')
  assert.equal(direction(12, 14), 'y')
})

test("Back lands on an entry: ours say how many layers stay open, a kit sheet's are its own", () => {
  assert.equal(depthOf({ iosDepth: 2 }), 2)
  assert.equal(depthOf(null), 0)
  assert.equal(depthOf({}), 0)
  assert.equal(depthOf({ sheet: 'dlg1' }), undefined)
})

test('a link opens what it names, and what is open has an address that opens it again', () => {
  const link = (url: string) => {
    const u = new URL(url, 'http://localhost')
    return openedBy(u.pathname, u.hash)
  }
  const pr = { kind: 'pr', id: 'acme/app#107' } as const,
    ticket = { kind: 'ticket', id: 'AC-200' } as const
  assert.deepEqual(link('/review#acme/app#107'), { tab: 'prs', at: pr })
  assert.deepEqual(link('/inbox#acme%2Fapp%23107'), { tab: 'prs', at: pr })
  assert.deepEqual(link('/review#stack:acme/app#107'), { tab: 'prs', at: pr })
  assert.deepEqual(link('/ship#AC-200'), { tab: 'tickets', at: ticket })
  assert.deepEqual(link('/work#stack:ticket:AC-200'), { tab: 'tickets', at: ticket })
  for (const at of [pr, ticket, { kind: 'read', id: 'acme/app#3' } as const])
    assert.deepEqual(link(addressOf(at)).at, at)
  for (const tab of ['tickets', 'prs', 'read', 'standup', 'agents'] as const)
    assert.deepEqual(link(addressOf(tab)), { tab })
  // the plain address and a place with no page here leave the tab you were on
  for (const url of ['/', '/work', '/plans', '/?settings=limits']) assert.deepEqual(link(url), {})
})

test('what waits on you is what the list has under your headings, never what is set aside or at work', () => {
  const pr = (status: string, more: object = {}) => ({ status, mine: true, flow: { state: 'idle' }, ...more })
  assert.ok(waitsOnYou(pr('to-publish')))
  assert.ok(waitsOnYou(pr('ci-failed')))
  assert.ok(waitsOnYou(pr('new', { mine: false }))) // to review
  assert.ok(waitsOnYou(pr('clear', { flow: { state: 'asks' } })))
  assert.ok(!waitsOnYou(pr('preparing')))
  assert.ok(!waitsOnYou(pr('approved'))) // under All clear, folded
  assert.ok(!waitsOnYou(pr('to-publish', { aside: true })))
  assert.ok(!waitsOnYou(pr('to-publish', { closed: true })))
})
