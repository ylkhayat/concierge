// The companion layout's band rule: pure, so the widths the design names are held here.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { RAIL_W, SHELL_WIDE } from '../../design/bands.ts'
import { bandOf, FROM, LIST_BESIDE, PANE_MIN, paneWidth, tracksOf } from './companion.ts'

// the page's box is the window less the app's rail
const box = (window: number) => window - RAIL_W

test('the bands of the widths the design names: 1920 and 2576 wide, 1440 mid, 1100 tabbed, 820 single', () => {
  assert.equal(bandOf(box(2576)), 'wide')
  assert.equal(bandOf(box(1920)), 'wide')
  assert.equal(bandOf(box(1440)), 'mid')
  assert.equal(bandOf(box(1100)), 'tabbed')
  assert.equal(bandOf(box(820)), 'single')
  assert.equal(bandOf(0), 'single') // (not measured yet)
})

test('a band starts exactly at its width, and not a pixel earlier', () => {
  for (const b of ['wide', 'mid', 'tabbed'] as const) {
    assert.equal(bandOf(FROM[b]), b)
    assert.notEqual(bandOf(FROM[b] - 1), b)
  }
})

test('the lane is capped and the list narrows as the room does; the plan is beside the lane only in the two wide bands', () => {
  const t = (w: number) => tracksOf(box(w))
  assert.deepEqual([t(1920).list, t(1920).lane, t(1920).beside], [360, 560, true])
  assert.deepEqual([t(1440).list, t(1440).lane, t(1440).beside], [320, 480, true])
  assert.deepEqual([t(1100).list, t(1100).lane, t(1100).beside], [280, undefined, false])
  assert.deepEqual([t(820).list, t(820).lane, t(820).beside], [undefined, undefined, false])
})

test('beside the lane the pane keeps its smallest width, in every width of those bands', () => {
  for (let w = FROM.mid; w <= 3200; w += 7) assert.ok((paneWidth(w) ?? 0) >= PANE_MIN, `${w}`)
  assert.equal(paneWidth(box(1100)), undefined) // (a tab of the lane: no width of its own)
  // the free space of a wide window is the pane's: 2576 gives it far more than 1920 does
  assert.ok(paneWidth(box(2576))! > paneWidth(box(1920))!)
})

test('the list sits beside the item exactly where PageHead says it does', () => {
  const head = readFileSync(new URL('../kit/PageHead.tsx', import.meta.url), 'utf8')
  assert.match(head, /export const BESIDE = SHELL_WIDE\b/)
  assert.equal(LIST_BESIDE, SHELL_WIDE)
})
