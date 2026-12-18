import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byRepo, standOf } from './listRows.ts'
import type { Summary } from './shared.tsx'

const s = (id: string, more: Partial<Summary> = {}): Summary => ({
  id,
  title: id,
  method: 'agile',
  count: 0,
  made: 0,
  at: '',
  ...more,
})
test('plans are grouped by repository, the ones with none last, an initiative with its projects', () => {
  const g = byRepo([
    { x: s('a'), under: false },
    { x: s('b', { repo: 'o/agent' }), under: false },
    { x: s('i', { repo: 'o/client', kind: 'initiative' }), under: false },
    { x: s('p', { repo: 'o/agent' }), under: true },
    { x: s('c', { repo: 'o/agent' }), under: false },
  ])
  assert.deepEqual(
    g.map((x) => [x.repo, x.rows.map((r) => r.x.id)]),
    [
      ['o/agent', ['b', 'c']],
      ['o/client', ['i', 'p']],
      [undefined, ['a']],
    ],
  )
})
test('a plan says what is published and whether it has started', () => {
  assert.deepEqual(standOf(s('a', { count: 4, draft: 43 })), {
    published: { text: 'Local only', tone: 'idle' },
    started: { text: 'Not started', tone: 'idle' },
    draft: 43,
  })
  const b = standOf(
    s('b', { count: 46, made: 25, standing: { total: 21, done: 1, started: 12, state: 'doing', from: 'linear' } }),
  )
  assert.equal(b.published.text, '25 of 46 in Linear')
  assert.equal(b.started.text, 'Started · 1 of 21 done')
  assert.equal(
    standOf(
      s('c', { count: 19, made: 19, standing: { total: 14, done: 14, started: 0, state: 'done', from: 'github' } }),
    ).published.text,
    'Published on GitHub',
  )
})
