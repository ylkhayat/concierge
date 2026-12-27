import assert from 'node:assert/strict'
import { test } from 'node:test'
import { areaOf, clampHeight, flushOf, placeByHand } from './pop.ts'

const win = { width: 1000, height: 600 },
  size = { width: 200, height: 100 }
test('a floating part goes under its control, from its leading edge', () => {
  assert.deepEqual(placeByHand({ left: 100, top: 50, width: 80, height: 30 }, size, win), {
    side: 'bottom',
    left: 100,
    top: 86,
  })
  assert.equal(areaOf(), 'bottom span-right')
  assert.equal(areaOf({ side: 'top', align: 'end' }), 'top span-left')
})
test('its edge is its control’s edge: the gap is only between the two, never along them', () => {
  assert.equal(flushOf(), 'margin-inline')
  assert.equal(flushOf({ side: 'top', align: 'end' }), 'margin-inline')
  assert.equal(flushOf({ side: 'right', align: 'start' }), 'margin-block')
  assert.equal(flushOf({ side: 'bottom', align: 'center' }), undefined) // (in the middle: the same on both sides)
})
test('with no room under it, it opens above; with no room either way it stays where it was asked', () => {
  assert.equal(placeByHand({ left: 100, top: 540, width: 80, height: 30 }, size, win).side, 'top')
  assert.equal(placeByHand({ left: 100, top: 540, width: 80, height: 30 }, size, win).top, 434)
  assert.equal(
    placeByHand({ left: 100, top: 50, width: 80, height: 30 }, { width: 200, height: 900 }, win).side,
    'bottom',
  )
})
test('it never leaves the window', () => {
  const at = placeByHand({ left: 950, top: 50, width: 40, height: 30 }, size, win)
  assert.equal(at.left, 794) // pulled back in, a gap from the edge
  assert.equal(placeByHand({ left: 950, top: 50, width: 40, height: 30 }, size, win, { align: 'end' }).left, 790)
  assert.equal(placeByHand({ left: -40, top: 50, width: 80, height: 30 }, size, win, { align: 'center' }).left, 6)
})
test('beside it: to the right, or to the left when the right has no room', () => {
  assert.deepEqual(
    placeByHand({ left: 100, top: 200, width: 80, height: 30 }, size, win, { side: 'right', align: 'center' }),
    { side: 'right', left: 186, top: 165 },
  )
  assert.equal(placeByHand({ left: 850, top: 200, width: 80, height: 30 }, size, win, { side: 'right' }).side, 'left')
})

test('an open list taller than its room is given the room and no less than a few rows', () => {
  assert.equal(clampHeight({ top: 100, bottom: 500 }, 800), undefined) // it fits
  assert.equal(clampHeight({ top: 400, bottom: 1000 }, 800), 392) // runs past the bottom: ends 8px above it
  assert.equal(clampHeight({ top: -50, bottom: 400 }, 800), 392) // opened upward, runs past the top
  assert.equal(clampHeight({ top: 760, bottom: 1000 }, 800), 120) // never under a few rows
})
