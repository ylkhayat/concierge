// Where a guide's bubble may be (room.ts): in the pane of its step, clear of the chat box and its card.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Rect } from '../work/tourPlayer.ts'
import { anchorIn, insetIn } from './room.ts'

const win: Rect = { x: 0, y: 0, w: 1920, h: 1000 },
  list: Rect = { x: 232, y: 0, w: 420, h: 1000 },
  main: Rect = { x: 652, y: 0, w: 1268, h: 1000 },
  box: Rect = { x: 886, y: 912, w: 800, h: 76 },
  card: Rect = { x: 886, y: 854, w: 800, h: 38 }
const size = { w: 247, h: 66 }
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inside = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
const rooms = (...panes: Rect[]) => [...panes, win].map((r) => insetIn(r, win))
const put = (node: Rect, panes: Rect[], obstacles = [box, card]) => {
  const a = anchorIn(rooms(...panes), { node, titleLen: 10, size, obstacles })
  return { x: a.bubble.x, y: a.bubble.y, ...size }
}

test('a step anywhere in the page: the bubble is in the page, never over the list, the chat box or its card', () => {
  for (const w of [60, 154, 800])
    for (let x = main.x + 24; x + w <= main.x + main.w - 12; x += 97)
      for (let y = 20; y < 840; y += 41) {
        const b = put({ x, y, w, h: 26 }, [main])
        assert.ok(inside(b, main), `in the page for a step ${w} wide at ${x},${y}: ${b.x},${b.y}`)
        assert.ok(!meets(b, box) && !meets(b, card), `clear of the chat for a step ${w} wide at ${x},${y}`)
      }
})
test('a step in the list: the bubble stays in the list', () => {
  for (let y = 60; y < 900; y += 53) assert.ok(inside(put({ x: 240, y, w: 393, h: 52 }, [list]), list), `at ${y}`)
})
test('a pane too narrow for the bubble lends it the next one out, still clear of the chat', () => {
  const side: Rect = { x: 1720, y: 100, w: 200, h: 800 }
  const b = put({ x: 1736, y: 300, w: 160, h: 30 }, [side, main])
  assert.ok(inside(b, main) && !meets(b, box))
})
