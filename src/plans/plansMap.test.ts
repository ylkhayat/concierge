import { test } from 'node:test'
import assert from 'node:assert/strict'
import { columnsOf, edgesOf, layoutPlans, MPAD, type MapPlan } from './plansMap.ts'

const plans: MapPlan[] = [
  { id: 'id', title: 'Identity' },
  {
    id: 'bill',
    title: 'Billing',
    ties: [
      { to: 'id', kind: 'needs' },
      { to: 'rep', kind: 'feeds' },
    ],
  },
  { id: 'rep', title: 'Reports' },
  { id: 'ui', title: 'New UI', ties: [{ to: 'bill', kind: 'parallel' }] },
  {
    id: 'v2',
    title: 'Billing v2',
    ties: [
      { to: 'bill', kind: 'supersedes' },
      { to: 'gone', kind: 'needs' },
    ],
  },
]

test('an ordering tie runs from the plan that comes first; ties to plans that are gone are dropped', () => {
  assert.deepEqual(
    edgesOf(plans).map((e) => `${e.from}>${e.to}:${e.kind}`),
    ['id>bill:needs', 'bill>rep:feeds', 'ui>bill:parallel', 'v2>bill:supersedes'],
  )
})

test('a plan sits one column past the furthest plan it waits for; parallel and superseding plans order nothing', () => {
  const c = columnsOf(plans)
  assert.deepEqual([c.get('id'), c.get('bill'), c.get('rep'), c.get('ui'), c.get('v2')], [0, 1, 2, 0, 0])
  // a loop is cut, not followed for ever
  const loop = columnsOf([
    { id: 'a', title: 'A', ties: [{ to: 'b', kind: 'needs' }] },
    { id: 'b', title: 'B', ties: [{ to: 'a', kind: 'needs' }] },
  ])
  assert.equal(loop.size, 2)
})

test('the map keeps every plan inside the room and apart, and draws the ties that order work', () => {
  for (const area of [
    { w: 1200, h: 700 },
    { w: 700, h: 420 },
  ]) {
    const l = layoutPlans(plans, area)
    assert.equal(l.boxes.length, plans.length)
    assert.equal(l.wires.length, 2) // the two that order work; the others are said on the box
    for (const b of l.boxes) {
      assert.ok(b.x >= MPAD - 12 && b.x + b.w <= area.w - MPAD + 1 && b.y >= 0 && b.y + b.h <= area.h)
      for (const o of l.boxes)
        if (o !== b) assert.ok(b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + b.h <= o.y || o.y + o.h <= b.y)
    }
  }
  const many = Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, title: `P${i}` }))
  for (const b of layoutPlans(many, { w: 600, h: 400 }).boxes) assert.ok(b.y >= 0 && b.y + b.h <= 400)
})
