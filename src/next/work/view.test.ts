import assert from 'node:assert/strict'
import test from 'node:test'
import { wantsFocus } from './paneFocus.ts'
import { between, boundsOf, fitOf, HOME, isHome, rectToMap, toField, type View } from './view.ts'

const field = { x: 0, y: 36, w: 1000, h: 564 } // a stage of 1000 × 600 under a 36px head
/** Every corner of `r` is in the field, `pad` inside it. */
const inside = (v: View, r: typeof field, pad = 0) => {
  const a = toField(v, r),
    b = toField(v, { x: r.x + r.w, y: r.y + r.h })
  const in_ = (p: { x: number; y: number }) =>
    p.x >= field.x + pad - 0.5 &&
    p.y >= field.y + pad - 0.5 &&
    p.x <= field.x + field.w - pad + 0.5 &&
    p.y <= field.y + field.h - pad + 0.5
  return in_(a) && in_(b)
}

test('the bounds are the box round everything drawn', () => {
  assert.equal(boundsOf([]), undefined)
  assert.deepEqual(
    boundsOf([
      { x: 20, y: 50, w: 100, h: 30 },
      { x: 400, y: 10, w: 50, h: 500 },
    ]),
    { x: 20, y: 10, w: 430, h: 500 },
  )
})

test('a map that lies in the field opens as it is laid out: 100%, nothing moved', () => {
  assert.deepEqual(fitOf({ x: 14, y: 50, w: 972, h: 500 }, field, 14), HOME)
  assert.deepEqual(fitOf(undefined, field), HOME)
  assert.ok(isHome(fitOf({ x: 0, y: 36, w: 1000, h: 564 }, field, 14))) // (edge to edge still lies in it)
})

test('a map larger than the field opens fitted and centred, never enlarged', () => {
  // twice as tall as the room: half the scale, centred across
  const v = fitOf({ x: 0, y: 36, w: 1000, h: 1128 }, field)
  assert.equal(v.k, 0.5)
  assert.equal(v.x, 250) // (1000 − 500) / 2
  assert.equal(v.y, 36 + 0 - 36 * 0.5) // its top on the field's top
  // every corner is inside the field
  const b = { x: 0, y: 36, w: 1000, h: 1128 }
  assert.ok(inside(v, b))
  // a small map in a large field is not blown up
  assert.equal(fitOf({ x: 100, y: 100, w: 50, h: 50 }, field).k, 1)
  // one that only sticks out is scaled as far as needed, its padding kept
  const w = fitOf({ x: 0, y: 36, w: 1200, h: 300 }, field, 20)
  assert.equal(w.k, 0.8)
  assert.ok(inside(w, { x: 0, y: 36, w: 1200, h: 300 }, 19))
})

test('a rectangle of the field is read in the map’s coordinates, and back', () => {
  const v = { x: 100, y: -50, k: 2 }
  assert.deepEqual(rectToMap(v, { x: 300, y: 150, w: 80, h: 40 }), { x: 100, y: 100, w: 40, h: 20 })
  assert.deepEqual(rectToMap(HOME, { x: 3, y: 4, w: 5, h: 6 }), { x: 3, y: 4, w: 5, h: 6 })
})

test('the travel’s frames run from one view to the other', () => {
  const a = HOME,
    b = { x: -200, y: 100, k: 2 }
  assert.deepEqual(between(a, b, 0), a)
  assert.deepEqual(between(a, b, 1), b)
  assert.deepEqual(between(a, b, 0.5), { x: -100, y: 50, k: 1.5 })
})

test('focus is one choice for the work page: off until you turn it on, whatever pane is on screen', () => {
  assert.equal(wantsFocus(), false)
  assert.equal(wantsFocus(null), false)
  assert.equal(wantsFocus('on'), true)
  assert.equal(wantsFocus('off'), false)
  assert.equal(wantsFocus('off', 'on'), true) // (a link says it for the visit)
  assert.equal(wantsFocus('on', 'off'), false)
})
