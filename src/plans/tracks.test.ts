import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boardBeside, boardWidth, HEAD_FULL, listBeside, tracksOf } from './tracks.ts'

test('the bands start at 700, 1100 and 1700', () => {
  assert.equal(tracksOf(699).band, 'narrow')
  assert.equal(tracksOf(700).band, 'mid')
  assert.equal(tracksOf(1099).band, 'mid')
  assert.equal(tracksOf(1100).band, 'wide')
  assert.equal(tracksOf(1699).band, 'wide')
  assert.equal(tracksOf(1700).band, 'ultra')
})

test('under wide the list is a pane of its own and the board a segment', () => {
  for (const w of [400, 699, 700, 1099]) {
    const t = tracksOf(w)
    assert.equal(listBeside(t), false)
    assert.equal(boardBeside(t), false)
    assert.equal(boardWidth(w), undefined)
  }
})

test('the laptop widths keep a board of at least 500 beside the lane', () => {
  // a 1280 window is a 1200 box, a 1440 window 1360
  assert.equal(boardWidth(1200), 1200 - 240 - 360)
  assert.equal(boardWidth(1360), 760)
  for (let w = 1100; w < 1700; w += 20) assert.ok(boardWidth(w)! >= 500, `at ${w}`)
})

test('the head is tight until the box less the list has room for all its words', () => {
  // under wide there is no list beside the plan: the head has the whole box
  assert.equal(tracksOf(700).tight, true)
  assert.equal(tracksOf(1099).tight, 1099 < HEAD_FULL)
  // from wide the list takes 240 of it: a 1280 window (a 1224 box) is tight, a 1440 one (1384) is not
  assert.equal(tracksOf(1100).tight, true)
  assert.equal(tracksOf(1224).tight, true)
  assert.equal(tracksOf(HEAD_FULL + 240 - 1).tight, true)
  assert.equal(tracksOf(HEAD_FULL + 240).tight, false)
  assert.equal(tracksOf(1384).tight, false)
  assert.equal(tracksOf(1384).short, true) // (its Apply is one word there, so the verdict's chip is whole)
  assert.equal(tracksOf(2480).short, false)
  assert.equal(tracksOf(2480).tight, false)
})

test('ultra adds the context pane and the board takes the rest', () => {
  assert.equal(tracksOf(2480).context, 300)
  assert.equal(boardWidth(2480), 2480 - 240 - 384 - 300)
  for (let w = 1700; w <= 2576; w += 40) assert.ok(boardWidth(w)! >= 500, `at ${w}`)
})
