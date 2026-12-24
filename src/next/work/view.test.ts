import assert from 'node:assert/strict'
import test from 'node:test'
import { wantsFocus } from './paneFocus.ts'
import {
  between,
  boundsOf,
  camOf,
  clampView,
  fitOf,
  frameMargin,
  frameOf,
  HOME,
  inView,
  isHome,
  K_MAX,
  K_MIN,
  KEEP,
  minScale,
  rectToMap,
  revealOf,
  toField,
  toMap,
  viewOfParam,
  zoomAt,
  tripScale,
  viewOfCam,
  zoomPoint,
} from './view.ts'

const field = { x: 0, y: 36, w: 1000, h: 564 } // a stage of 1000 × 600 under a 36px head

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
  assert.ok(inView(v, b, field))
  // a small map in a large field is not blown up
  assert.equal(fitOf({ x: 100, y: 100, w: 50, h: 50 }, field).k, 1)
  // one that only sticks out is scaled as far as needed, its padding kept
  const w = fitOf({ x: 0, y: 36, w: 1200, h: 300 }, field, 20)
  assert.equal(w.k, 0.8)
  assert.ok(inView(w, { x: 0, y: 36, w: 1200, h: 300 }, field, 19))
  assert.equal(minScale(w), K_MIN)
  assert.equal(minScale({ x: 0, y: 0, k: 0.3 }), 0.3)
})

test('a scale keeps what is under the pointer under it', () => {
  const p = { x: 640, y: 300 }
  for (const from of [HOME, { x: -120, y: 40, k: 0.8 }]) {
    const before = toMap(from, p)
    const v = zoomAt(from, from.k * 1.25, p)
    const after = toMap(v, p)
    assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9)
    assert.deepEqual(toField(v, after), p)
  }
  // the scale is held between its ends
  assert.equal(zoomAt(HOME, 9, p).k, K_MAX)
  assert.equal(zoomAt(HOME, 0.01, p).k, K_MIN)
  assert.equal(zoomAt(HOME, 0.01, p, 0.3).k, 0.3)
})

test('the map cannot be lost: a part of it stays in the field whatever the pan', () => {
  const b = { x: 14, y: 50, w: 972, h: 500 }
  for (const k of [0.5, 1, 2])
    for (const [x, y] of [
      [1e6, 1e6],
      [-1e6, -1e6],
      [1e6, -1e6],
      [0, 0],
    ]) {
      const v = clampView({ x, y, k }, b, field)
      const left = b.x * v.k + v.x,
        top = b.y * v.k + v.y,
        right = left + b.w * v.k,
        bottom = top + b.h * v.k
      // at least KEEP px of it inside on each axis
      assert.ok(Math.min(right, field.x + field.w) - Math.max(left, field.x) >= KEEP - 0.001, `x at ${k}`)
      assert.ok(Math.min(bottom, field.y + field.h) - Math.max(top, field.y) >= KEEP - 0.001, `y at ${k}`)
    }
  // a view inside its limits is left alone
  assert.deepEqual(clampView({ x: 30, y: -20, k: 1.5 }, b, field), { x: 30, y: -20, k: 1.5 })
  assert.deepEqual(clampView(HOME, b, field), HOME)
  // a map smaller than what is kept stays whole in the field
  const small = { x: 0, y: 0, w: 40, h: 40 }
  const v = clampView({ x: 5000, y: 5000, k: 1 }, small, field)
  assert.ok(inView(v, small, field))
  assert.equal(clampView({ x: 0, y: 0, k: 7 }, b, field).k, K_MAX)
  assert.equal(clampView({ x: 0, y: 0, k: 0.01 }, b, field, 0.4).k, 0.4)
})

test('a box out of view is brought in by the least move, at the same scale', () => {
  const v = { x: 0, y: 0, k: 1 }
  // in view: nothing moves
  assert.deepEqual(revealOf(v, { x: 100, y: 100, w: 200, h: 60 }, field), v)
  // under the field's foot: up by what is hidden and the margin, not sideways
  const r = { x: 100, y: 580, w: 200, h: 60 }
  const up = revealOf(v, r, field, 16)
  assert.deepEqual(up, { x: 0, y: -(580 + 60 - (600 - 16)), k: 1 })
  assert.ok(inView(up, r, field, 16))
  // left of it, zoomed: right by what is hidden
  const z = { x: -400, y: 0, k: 2 }
  const lr = { x: 50, y: 100, w: 100, h: 40 }
  const right = revealOf(z, lr, field, 16)
  assert.equal(right.k, 2)
  assert.equal(right.y, 0)
  assert.ok(inView(right, lr, field, 16))
  // larger than the field: its top left is shown
  const big = revealOf(v, { x: -300, y: -300, w: 3000, h: 3000 }, field, 16)
  assert.deepEqual(toField(big, { x: -300, y: -300 }), { x: 16, y: 36 + 16 })
})

test('a rectangle of the field is read in the map’s coordinates, and back', () => {
  const v = { x: 100, y: -50, k: 2 }
  assert.deepEqual(rectToMap(v, { x: 300, y: 150, w: 80, h: 40 }), { x: 100, y: 100, w: 40, h: 20 })
  assert.deepEqual(rectToMap(HOME, { x: 3, y: 4, w: 5, h: 6 }), { x: 3, y: 4, w: 5, h: 6 })
})

test('a view in a link is three numbers, or nothing', () => {
  assert.deepEqual(viewOfParam('1.5,-240,-120'), { k: 1.5, x: -240, y: -120 })
  assert.equal(viewOfParam(undefined), undefined)
  assert.equal(viewOfParam('big'), undefined)
  assert.equal(viewOfParam('0,1,2'), undefined)
  assert.equal(viewOfParam('1,2'), undefined)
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

// --- the camera a guide moves ------------------------------------------------------------------------------------------

test('frameOf: a step comfortably in sight moves nothing', () => {
  const field = { x: 0, y: 40, w: 1200, h: 700 }
  const v = { x: 0, y: 0, k: 1 }
  assert.deepEqual(frameOf(v, { x: 400, y: 300, w: 240, h: 48 }, field), v)
})
test('frameOf: a step out of the field comes inside its margin, by the least move, at your scale', () => {
  const field = { x: 0, y: 40, w: 1200, h: 700 },
    m = frameMargin(field)
  const v = { x: -300, y: -200, k: 1.6 }
  const r = { x: 1100, y: 500, w: 240, h: 48 }
  const to = frameOf(v, r, field)
  assert.equal(to.k, 1.6)
  // its right and bottom edges stand exactly on the margin
  assert.equal(Math.round((r.x + r.w) * to.k + to.x), field.x + field.w - m.x)
  assert.equal(Math.round((r.y + r.h) * to.k + to.y), field.y + field.h - m.y)
  // one that is out to the left and above: its start on the margin
  const to2 = frameOf(v, { x: 0, y: 0, w: 240, h: 48 }, field)
  assert.deepEqual([to2.x, to2.y], [m.x, field.y + m.y])
})
test('frameOf: a section larger than the field shows its start, where its name is', () => {
  const field = { x: 0, y: 0, w: 900, h: 600 },
    m = frameMargin(field)
  const to = frameOf({ x: -2000, y: -900, k: 1 }, { x: 100, y: 100, w: 3000, h: 2000 }, field)
  assert.deepEqual([100 + to.x, 100 + to.y], [m.x, m.y])
})
test('a view and its camera are the same thing, both ways', () => {
  const field = { x: 0, y: 40, w: 1200, h: 700 }
  const v = { x: -340, y: 120, k: 1.5 }
  const back = viewOfCam(camOf(v, field), field)
  assert.ok(Math.abs(back.x - v.x) < 1e-9 && Math.abs(back.y - v.y) < 1e-9 && back.k === v.k)
  // a zoom about the middle changes only k
  const c = camOf(v, field)
  assert.deepEqual(
    [camOf(zoomAt(v, 2, { x: 600, y: 390 }), field).cx, c.cy].map(Math.round),
    [c.cx, c.cy].map(Math.round),
  )
})
test('tripScale: near, the end’s scale; far, smaller the farther, never unreadable, and without a step', () => {
  const field = { x: 0, y: 0, w: 1200, h: 800 }
  const to = { cx: 4000, cy: 0, k: 1 }
  assert.equal(tripScale({ cx: 3500, cy: 0, k: 1 }, to, field), 1)
  const far = tripScale({ cx: 2500, cy: 0, k: 1 }, to, field)
  assert.ok(far < 1 && far > 0.45)
  assert.ok(tripScale({ cx: 0, cy: 0, k: 1 }, to, field) >= 0.45)
  let was = tripScale({ cx: 0, cy: 0, k: 1 }, to, field)
  for (let x = 0; x <= 4000; x += 10) {
    const k = tripScale({ cx: x, cy: 0, k: 1 }, to, field)
    assert.ok(k >= was - 1e-9 && k - was < 0.02, 'it only grows as the camera nears, a little at a time')
    was = k
  }
})

test('the zoom buttons zoom about the part of the map on screen, not about an empty middle', () => {
  const field = { x: 0, y: 0, w: 1000, h: 800 }
  // a small map at the top of a tall field: its own middle
  assert.deepEqual(zoomPoint({ k: 1, x: 0, y: 0 }, { x: 300, y: 20, w: 400, h: 100 }, field), { x: 500, y: 70 })
  // a map larger than the field: the field's middle
  assert.deepEqual(zoomPoint({ k: 2, x: -500, y: -500 }, { x: 0, y: 0, w: 2000, h: 2000 }, field), { x: 500, y: 400 })
  // nothing of it on screen, or no map: the field's middle
  assert.deepEqual(zoomPoint({ k: 1, x: 5000, y: 0 }, { x: 0, y: 0, w: 100, h: 100 }, field), { x: 500, y: 400 })
  assert.deepEqual(zoomPoint({ k: 1, x: 0, y: 0 }, undefined, field), { x: 500, y: 400 })
})
