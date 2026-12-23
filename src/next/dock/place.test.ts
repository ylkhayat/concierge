import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENTS_ROOM, boxOf, placeOf, standOf } from './place.ts'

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

test('the box stands on its stage: the region less the gutter, at most --dock-w, centred (the .dock-col rule)', () => {
  const row = { left: 0, width: 1440 }
  const p = placeOf(row, { left: 380, width: 720 })
  // a pane stage: its gutters off each side
  assert.deepEqual(boxOf(p, { left: 380, width: 720 }, row), { x: 404, w: 672 })
  // a reading region 848 wide (a 11px scrollbar inside: its client box is 837): the box is the column's 789
  assert.deepEqual(boxOf(p, { left: 416, width: 837 }, row), { x: 440, w: 789 })
  // a column stage: no gutter, its edges
  assert.deepEqual(boxOf(p, { left: 440, width: 800 }, row, 0), { x: 440, w: 800 })
  // a wide region is capped at the box's measure and the box centred on it
  assert.deepEqual(boxOf(p, { left: 56, width: 1384 }, row), { x: 348, w: 800 })
  // no region: the served pane, with its gutters
  assert.deepEqual(boxOf(p, undefined, row), { x: 404, w: 672 })
  // a region reaching out of the row is clipped to it
  assert.deepEqual(boxOf(p, { left: 1000, width: 2000 }, row, 0, 3000), { x: 1000, w: 440 })
})

test('a side pane that belongs to the stage (data-dock-with) does not move the box: the region is the same', () => {
  // Agents at 1440: the list 56..1440; with the inspector the list is 56..1080 and the inspector 1080..1440, one region
  const row = { left: 56, width: 1384 }
  const p = placeOf(row, { left: 56, width: 1384 })
  assert.deepEqual(boxOf(p, { left: 56, width: 1384 }, row), boxOf(p, { left: 56, width: 1024 + 360 }, row))
})

test('the box has ONE place in a window: the same with a list beside the row as with none', () => {
  // 1440 wide, a 56px rail: a list page's row starts after the 360px list, a page with no list at the rail
  const listed = standOf(1440 - 56 - 360)
  const bare = standOf(1440 - 56, 360)
  assert.deepEqual(listed, { x: 112, w: 800 })
  assert.deepEqual(bare, { x: 360 + 112, w: 800 }) // (the same place on screen: 56 + 360 + 112)
  // a narrow window has no list column: centred in the row, less its gutters
  assert.deepEqual(standOf(764), { x: 24, w: 716 })
  assert.deepEqual(standOf(300, 360), { x: 360, w: 0 })
})
