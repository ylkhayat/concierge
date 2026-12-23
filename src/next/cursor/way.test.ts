import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wayOf } from './way.ts'

const nums = (d: string) => d.match(/-?\d+(?:\.\d+)?/g)!.map(Number)

test('side by side: out of the side that faces the other, level, and in at its name row', () => {
  const d = wayOf({ x: 0, y: 0, w: 100, h: 40 }, { x: 300, y: 200, w: 120, h: 200 })
  const [x0, y0, , c1y, , c2y, x1, y1] = nums(d)
  assert.deepEqual([x0, y0], [100, 20]) // the right side of the first, at its middle
  assert.deepEqual([x1, y1], [300, 220]) // the left side of the second, at its name row (a tall box: not its middle)
  assert.deepEqual([c1y, c2y], [20, 220]) // it leaves and arrives level
})
test('the other way round it leaves by the left', () => {
  const [x0, , , , , , x1] = nums(wayOf({ x: 300, y: 0, w: 100, h: 40 }, { x: 0, y: 0, w: 100, h: 40 }))
  assert.deepEqual([x0, x1], [300, 100])
})
test('one above the other: out of the foot, in at the head, upright at both ends', () => {
  const d = wayOf({ x: 0, y: 0, w: 100, h: 40 }, { x: 20, y: 300, w: 100, h: 40 })
  const [x0, y0, c1x, , c2x, , x1, y1] = nums(d)
  assert.deepEqual([x0, y0, x1, y1], [50, 40, 70, 300])
  assert.deepEqual([c1x, c2x], [50, 70])
})
