import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENTS_ROOM, boxOf, placeOf } from './place.ts'

test('no pane: the row is the pane, nothing beside it', () => {
  assert.deepEqual(placeOf({ left: 56, width: 764 }, undefined), {
    x: 0,
    w: 764,
    list: false,
    side: false,
    shelf: false,
    free: 24,
  })
  assert.deepEqual(placeOf({ left: 56, width: 764 }, { left: 0, width: 0 }).w, 764) // (a hidden pane has no width)
})

test('a list beside the pane: the box is centred on the pane, never under the list', () => {
  // 1440: rail 80, list 380, main 460..1440
  const p = placeOf({ left: 80, width: 1360 }, { left: 460, width: 980 })
  assert.deepEqual(p, { x: 380, w: 980, list: true, side: false, shelf: true, free: 470 })
  // the box is 800 wide and starts at 380 + (980 - 800) / 2 = 470 in the row: 550 on screen
  assert.ok(p.free >= AGENTS_ROOM)
  // 1100: main 700 wide, the box is the pane less its two gutters
  assert.deepEqual(placeOf({ left: 80, width: 1020 }, { left: 400, width: 700 }), {
    x: 320,
    w: 700,
    list: true,
    side: false,
    shelf: true,
    free: 344,
  })
})

test('a side pane after the main one is seen, and the pane never reaches past the row', () => {
  const p = placeOf({ left: 56, width: 2504 }, { left: 476, width: 1800 })
  assert.equal(p.side, true)
  assert.equal(p.x, 420)
  const q = placeOf({ left: 0, width: 1000 }, { left: 600, width: 900 })
  assert.equal(q.x + q.w, 1000)
  assert.equal(q.side, false)
})

test('the gutter is the pane’s own: a narrow page’s 16', () => {
  assert.equal(placeOf({ left: 0, width: 600 }, undefined, 16).free, 16)
  assert.equal(placeOf({ left: 0, width: 600 }, undefined, 24).free, 24)
})

test('a 44px rail beside the pane (the Board’s folded conversation at 820) is no shelf for the agents row, and leaves no room', () => {
  // 820: rail 80, the folded lane 80..124, the map 124..820
  const p = placeOf({ left: 80, width: 740 }, { left: 124, width: 696 })
  assert.equal(p.list, true) // its hairline still runs down
  assert.equal(p.shelf, false)
  assert.ok(p.free < AGENTS_ROOM)
})

test('the box stands on the reading column’s text, not on its pane', () => {
  // 1440: main pane 380..1100 in a row that starts at 0; a column's content box 400..1069 (688 wide in the pane)
  const p = placeOf({ left: 0, width: 1440 }, { left: 380, width: 720 })
  assert.deepEqual(boxOf(p, { left: 400, width: 668 }, { left: 0, width: 1440 }), { x: 400, w: 668, pad: 0 })
  // a wide column is capped at the box's measure and the box centred on it
  assert.deepEqual(boxOf(p, { left: 380, width: 720 }, { left: 0, width: 1440 }, 24, 600), { x: 440, w: 600, pad: 0 })
  // no column: the pane, with its gutters
  assert.deepEqual(boxOf(p, undefined, { left: 0, width: 1440 }), { x: 380, w: 720, pad: 24 })
  // a column reaching out of the pane is clipped to it
  assert.deepEqual(boxOf(p, { left: 300, width: 2000 }, { left: 0, width: 1440 }, 24, 3000), { x: 380, w: 720, pad: 0 })
})
