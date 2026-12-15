import { test } from 'node:test'
import assert from 'node:assert/strict'
import { badgeSpot, isHoldKey } from './hints.ts'

const win = { width: 1440, height: 900 }
const rect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
})

test('a control in view gets a badge at its bottom-right corner', () => {
  const s = badgeSpot(rect(100, 200, 80, 32), win, 'g 1')
  assert.ok(s && s.left === 182 && s.top === 230)
})
test('a control with no size, or mostly out of the window, gets none', () => {
  assert.equal(badgeSpot(rect(100, 200, 0, 0), win, 'g 1'), null)
  assert.equal(badgeSpot(rect(100, -100, 80, 32), win, 'g 1'), null)
  assert.equal(badgeSpot(rect(1400, 200, 200, 32), win, 'g 1'), null)
  assert.ok(badgeSpot(rect(1300, 200, 200, 32), win, 'g 1'))
})
test('the badge stays inside the window', () => {
  const s = badgeSpot(rect(1380, 2, 60, 24), win, 'mod+k')!
  assert.ok(s.left <= win.width - 2 && s.top >= 12 && s.top <= win.height - 12)
})
test('only the platform modifier alone holds', () => {
  const e = { key: 'Meta', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }
  assert.equal(isHoldKey(e, true), true)
  assert.equal(isHoldKey(e, false), false)
  assert.equal(isHoldKey({ ...e, shiftKey: true }, true), false)
  assert.equal(isHoldKey({ ...e, key: 'k' }, true), false)
  assert.equal(isHoldKey({ ...e, key: 'Control', metaKey: false, ctrlKey: true }, false), true)
})
