import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apart, badgeSpot, badgeWidth, boxOf, isHoldKey } from './hints.ts'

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
  assert.ok(s && s.left === 180 && s.top === 230)
})
test('a control with no size, or mostly out of the window, gets none', () => {
  assert.equal(badgeSpot(rect(100, 200, 0, 0), win, 'g 1'), null)
  assert.equal(badgeSpot(rect(100, -100, 80, 32), win, 'g 1'), null)
  assert.equal(badgeSpot(rect(1400, 200, 200, 32), win, 'g 1'), null)
  assert.ok(badgeSpot(rect(1300, 200, 200, 32), win, 'g 1'))
})
test('the badge stays inside the window', () => {
  const s = badgeSpot(rect(1380, 2, 60, 24), win, 'mod+k')!
  assert.ok(s.left <= win.width - 2 && s.top >= 10 && s.top <= win.height - 10)
})
test('only the platform modifier alone holds', () => {
  const e = { key: 'Meta', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }
  assert.equal(isHoldKey(e, true), true)
  assert.equal(isHoldKey(e, false), false)
  assert.equal(isHoldKey({ ...e, shiftKey: true }, true), false)
  assert.equal(isHoldKey({ ...e, key: 'k' }, true), false)
  assert.equal(isHoldKey({ ...e, key: 'Control', metaKey: false, ctrlKey: true }, false), true)
})

test('an icon button keeps its icon: the badge is centred on its bottom edge', () => {
  const s = badgeSpot(rect(1390, 10, 28, 28), win, '.')!
  assert.ok(s.centred && s.left === 1404 && s.top === 36)
})
test('a row has its badge inside, at its right end', () => {
  const s = badgeSpot(rect(8, 100, 216, 28), win, 'g i')!
  assert.ok(!s.centred && s.left === 218 && s.top === 114)
})
test('a badge is never wider than a rail', () => {
  assert.ok(badgeWidth('g i') <= 40)
  assert.ok(badgeWidth('mod+k') <= 40)
})
test('badges are kept off each other, and inside the window', () => {
  const a = badgeSpot(rect(100, 200, 80, 32), win, '1')!,
    b = badgeSpot(rect(100, 204, 80, 32), win, '2')!
  const [x, y] = apart([a, b]).map(boxOf)
  assert.ok(y.bottom <= x.top || y.top >= x.bottom)
  for (const edge of [rect(0, 0, 20, 20), rect(1420, 880, 20, 20)]) {
    const o = boxOf(badgeSpot(edge, win, 'g i')!)
    assert.ok(o.left >= 0 && o.right <= win.width && o.top >= 0 && o.bottom <= win.height)
  }
})
