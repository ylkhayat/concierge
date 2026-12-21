import assert from 'node:assert/strict'
import { test } from 'node:test'
import { folded, lineOps, pairs, pairWords, wordDiff } from './diff.ts'

test('lineOps: kept, removed and added lines with their numbers on each side', () => {
  const ops = lineOps(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e'])
  assert.deepEqual(
    ops.map((o) => `${o.kind}:${o.text}:${o.a ?? ''}:${o.b ?? ''}`),
    ['same:a:1:1', 'del:b:2:', 'add:x::2', 'same:c:3:3', 'same:d:4:4', 'add:e::5'],
  )
})

test('folded: long unchanged runs fold, three lines kept around a change; an opened fold stays open', () => {
  const a = Array.from({ length: 20 }, (_, i) => `l${i}`)
  const b = [...a]
  b[10] = 'changed'
  const rows = folded(lineOps(a, b))
  const kinds = rows.map((r) => (r.kind === 'fold' ? `fold${r.count}` : r.kind))
  assert.deepEqual(kinds, ['fold7', 'same', 'same', 'same', 'del', 'add', 'same', 'same', 'same', 'fold6'])
  const open = folded(lineOps(a, b), 3, new Set([0]))
  assert.equal(open.filter((r) => r.kind === 'fold').length, 1)
  // nothing folds when the run is short
  assert.equal(folded(lineOps(['a', 'b'], ['a', 'c'])).filter((r) => r.kind === 'fold').length, 0)
})

test('pairs: a changed block side by side, line for line; folds stay rows of their own', () => {
  const p = pairs(folded(lineOps(['a', 'b', 'c'], ['a', 'x', 'y', 'c'])))
  assert.deepEqual(
    p.map((r) => [r.left?.text ?? '', r.right?.text ?? '']),
    [
      ['a', 'a'],
      ['b', 'x'],
      ['', 'y'],
      ['c', 'c'],
    ],
  )
})

test('wordDiff: the changed words marked; a line rewritten whole gets no marks', () => {
  const w = wordDiff('Make your own worktree with git worktree add.', 'Take a worktree from the pool.')
  assert.equal(w.a.length, 1) // too little in common
  const v = wordDiff('Merge the base in when it moves.', 'Rebase onto the base when it moves.')
  assert.deepEqual(
    v.a.filter((s) => s.hot).map((s) => s.text.trim()),
    ['Merge'.trim(), 'in'],
  )
  assert.ok(v.b.some((s) => s.hot && /Rebase onto/.test(s.text)))
  assert.equal(v.a.map((s) => s.text).join(''), 'Merge the base in when it moves.')
  const p = pairWords(['one two three four', 'gone'], ['one two THREE four'])
  assert.equal(p.a.length, 2)
  assert.equal(p.b.length, 1)
  assert.ok(p.b[0].some((s) => s.hot && s.text === 'THREE'))
})
