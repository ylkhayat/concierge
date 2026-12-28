// The parts of the rules that need no browser: what counts as Markdown nobody drew, a field with no room to write in,
// a thing that moved. (What needs a page's layout is asked of every screen: pnpm verify:ui, pnpm verify:sweep.)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as predicates from './audit/predicates.ts'
import { FIELD_MIN, isMarkdown, movedOf, sameCount, SCREEN_RULES, signal, tooNarrow } from './audit/predicates.ts'

test('signal: one name in one scope shows one number, and a fault names both places', () => {
  const at = (cls: string, name: string, scope: string, textContent: string, shown = true) => ({
    tagName: 'SPAN',
    textContent,
    parentElement: null,
    checkVisibility: () => shown,
    getAttribute: (a: string) => ({ class: cls, 'data-signal': name, 'data-scope': scope })[a] ?? null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 9, bottom: 9 }),
  })
  const faults = (...els: object[]) =>
    signal({ querySelectorAll: (q: string) => (q === '[data-signal]' ? els : []) } as unknown as ParentNode)
  assert.deepEqual(faults(at('a', 'needs-you', 'all', '3'), at('b', 'needs-you', 'all', '3 need you')), [])
  assert.deepEqual(faults(at('a', 'needs-you', 'all', '3'), at('b', 'needs-you', 'pr', '2')), [])
  assert.deepEqual(faults(at('a', 'needs-you', 'all', '3'), at('b', 'needs-you', 'all', '1', false)), [])
  const [f, ...more] = faults(at('a', 'needs-you', 'all', '3'), at('b', 'needs-you', 'all', '1 needs you'))
  assert.deepEqual([f.at, more], [['span.a', 'span.b'], []])
  // the Agents page: the rail and the foot said 2, the heading counted a helper too
  assert.equal(
    faults(
      at('rail', 'agents-working', 'all', '2'),
      at('foot', 'agents-working', 'all', '2 agents running'),
      at('h', 'agents-working', 'all', '3'),
    ).length,
    1,
  )
  // a sum and its parts: the rail said 13 over the headings Needs you 11 and Failing 5
  const inbox = (whole: string) => [
    at('rail', 'waiting-on-you', 'all', whole),
    at('a', 'needs-you', 'all', '11'),
    at('b', 'failing', 'all', '5'),
  ]
  assert.match(faults(...inbox('13'))[0].say ?? '', /waiting-on-you \(all\) is "13".*parts are 16/)
  assert.deepEqual([faults(...inbox('16')), faults(...inbox('99+'))], [[], []])
  assert.deepEqual(faults(at('rail', 'waiting-on-you', 'all', '13'), at('a', 'needs-you', 'acme/app mine', '40')), [])
  assert.ok(sameCount('99+', '140 working') && !sameCount('99+', '98') && !sameCount('9', '99+'))
})

test('signal: a heading a signal counts draws the signal, not a number of its own', () => {
  const page = (name: string, own: boolean, filter = '') => {
    const n = {
      tagName: 'SPAN',
      textContent: '5',
      parentElement: null,
      checkVisibility: () => true,
      getAttribute: (a: string) => (a === 'class' ? 'count' : a === 'data-signal' && !own ? 'needs-you' : null),
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 9, bottom: 9 }),
    }
    const h = { ...n, tagName: 'H3', textContent: `${name}5`, querySelector: () => n }
    return {
      querySelectorAll: (q: string) => (/section-label/.test(q) ? [h] : /input/.test(q) ? [{ value: filter }] : []),
    } as unknown as ParentNode
  }
  assert.equal(signal(page('Needs you', true)).length, 1)
  assert.deepEqual(signal(page('Needs you', false)), [])
  assert.deepEqual(signal(page('Bookmarked', true)), []) // no signal counts it
  assert.deepEqual(signal(page('Needs you', true, 'seat')), []) // filtered: the size of what is shown
})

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
