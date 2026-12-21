import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blocks, folded, foldAt, lineOps, marks, mdKinds, pairs, pairWords, sections, wordDiff } from './diff.ts'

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

test('foldAt: the fold that hides a line, by its place among the ops; none for a line in view', () => {
  const a = Array.from({ length: 20 }, (_, i) => `l${i}`)
  const b = [...a]
  b[10] = 'changed'
  const ops = lineOps(a, b)
  const rows = folded(ops)
  assert.equal(foldAt(rows, 2), 0) // in the first run's fold, opened by its start
  assert.equal(foldAt(rows, 9), undefined) // context around the change
  assert.equal(foldAt(rows, 19), 12) // the last run starts after the change (del and add are ops 10 and 11)
  assert.equal(foldAt(folded(ops, 3, new Set([0])), 2), undefined)
})

test('blocks and marks: each changed run, its old and new lines, and where it sits in the file', () => {
  const ops = lineOps(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e'])
  assert.deepEqual(
    blocks(ops).map((b) => [b.kind, b.from, b.to, b.a, b.b]),
    [
      ['mod', 1, 2, [2, 2], [2, 2]],
      ['add', 5, 5, undefined, [5, 5]],
    ],
  )
  const m = marks(ops)
  assert.equal(m.length, 2)
  assert.equal(m[0].top, 1 / 6)
  assert.equal(m[0].height, 2 / 6)
  assert.equal(m[1].top + m[1].height, 1) // the last line ends the map
  assert.deepEqual(marks([]), [])
})

test('mdKinds: headings, lists, quotes, code fences and the front matter, read in order', () => {
  const k = mdKinds([
    '---',
    'name: x',
    '---',
    '# Title',
    '## Phase 3',
    '- one',
    '1. two',
    '> said',
    '```sh',
    '# not a heading',
    '```',
    'plain',
  ])
  assert.deepEqual(k, [
    'front',
    'front',
    'front',
    'h1',
    'h2',
    'list',
    'list',
    'quote',
    'fence',
    'code',
    'fence',
    'text',
  ])
})

test("sections: the newer text's headings with their place, none from code or from removed lines", () => {
  const ops = lineOps(
    ['# Skill', '## Old', 'x', '```', '## code', '```'],
    ['# Skill', '## Phase 3', 'x', '```', '## code', '```'],
  )
  const s = sections(ops)
  assert.deepEqual(
    s.map((x) => [x.level, x.text]),
    [
      [1, 'Skill'],
      [2, 'Phase 3'],
    ],
  )
  assert.equal(ops[s[1].i].text, '## Phase 3')
})
