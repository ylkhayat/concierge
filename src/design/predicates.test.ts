// The parts of the rules that need no browser: what counts as Markdown nobody drew, a field with no room to write in,
// a thing that moved. (What needs a page's layout is asked of every screen: pnpm verify:ui, pnpm verify:sweep.)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as predicates from './audit/predicates.ts'
import { FIELD_MIN, isMarkdown, movedOf, SCREEN_RULES, tooNarrow } from './audit/predicates.ts'

test('markdown: a heading or bold shown as it was written', () => {
  for (const s of [
    '## What I did',
    'Done.\n### Next\nNothing',
    'It is **not** done',
    '**Done.** The rest waits',
    'one (**two words**), three',
    '**What `proration` reads**: it',
    '__Note__: read this',
  ])
    assert.ok(isMarkdown(s), s)
})
test('markdown: what only looks like it is not', () => {
  for (const s of [
    '#104 fix(billing): a paused seat',
    '# of seats',
    'PR ## 12',
    'src/**/*.ts and lib/**',
    'src/**/mock/**',
    '**/*.test.ts, **/*.spec.ts',
    '2 ** 3 ** 2',
    'a * b * c',
    '****',
    '__init__.py',
    'server/__tests__/x.ts',
  ])
    assert.ok(!isMarkdown(s), s)
})

test('field: a field to write in keeps its least width; one meant to be short may be short', () => {
  assert.ok(tooNarrow({ type: 'text' }, 24))
  assert.ok(tooNarrow({ type: 'textarea' }, FIELD_MIN - 1))
  assert.ok(tooNarrow({ type: 'search', maxLength: -1 }, 0))
  assert.ok(!tooNarrow({ type: 'text' }, FIELD_MIN))
  for (const type of ['checkbox', 'radio', 'hidden', 'range', 'number']) assert.ok(!tooNarrow({ type }, 16), type)
  assert.ok(!tooNarrow({ type: 'text', inputMode: 'numeric' }, 40))
  assert.ok(!tooNarrow({ type: 'text', maxLength: 4 }, 40))
})

test('push: what stands elsewhere has moved; what came, went or shook by a pixel has not', () => {
  const at = (left: number, top: number) => ({ left, top })
  const before = new Map([
    ['title', at(10, 10)],
    ['row under it', at(10, 50)],
    ['gone', at(10, 90)],
    ['shaken', at(10, 130)],
  ])
  const after = new Map([
    ['title', at(10, 10)],
    ['row under it', at(10, 306)],
    ['came', at(10, 60)],
    ['shaken', at(11, 131)],
  ])
  assert.deepEqual(movedOf(before, after), ['row under it'])
  assert.deepEqual(movedOf(before, before), [])
})

test('every rule a screen is asked is a function here, and both checks ask the same list', () => {
  for (const r of SCREEN_RULES) assert.equal(typeof predicates[r], 'function', r)
  for (const f of ['invariants.mjs', 'sizes.mjs'])
    assert.match(readFileSync(new URL(`../../dev/preview/${f}`, import.meta.url), 'utf8'), /m\.SCREEN_RULES/, f)
})
