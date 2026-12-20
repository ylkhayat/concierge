import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { atLeast, bandOf, BANDS } from './bands.ts'

test('a box is narrow under 700, mid under 1100, wide under 1700, ultra from there', () => {
  assert.deepEqual([0, 699, 700, 1099, 1100, 1699, 1700, 2560].map(bandOf), [
    'narrow',
    'narrow',
    'mid',
    'mid',
    'wide',
    'wide',
    'ultra',
    'ultra',
  ])
})
test('a band is at least another', () => {
  assert.ok(atLeast('ultra', 'wide') && atLeast('wide', 'wide') && !atLeast('mid', 'wide'))
})
test('the bands are the same numbers in JS, in the theme (@mid: @wide: @ultra:) and in the frame recipes', () => {
  const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
  for (const [name, px] of Object.entries(BANDS))
    assert.match(tokens, new RegExp(`--container-${name}: ${px}px;`), `--container-${name} is ${px}px`)
  const frame = readFileSync(new URL('./frame.css', import.meta.url), 'utf8')
  const asked = [...frame.matchAll(/@container stage \((min|max)-width: ([\d.]+)px\)/g)].map((m) =>
    m[1] === 'min' ? Number(m[2]) : Number(m[2]) + 0.02,
  )
  assert.ok(asked.length > 0)
  for (const px of asked) assert.ok((Object.values(BANDS) as number[]).includes(px), `${px}px is not a band`)
})

// A named size in the theme (--spacing-list-w) makes a utility of every prefix (w-list-w, pb-list-w…). A short name
// once turned a class the app already had into one: `pb-bar` (the plan board's progress bar) became 40px of padding.
test('no class of the app is turned into a utility by a named size of the theme', async () => {
  const { readdirSync } = await import('node:fs')
  const src = new URL('..', import.meta.url).pathname
  const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
  const names = [...tokens.matchAll(/--(?:spacing|container)-([a-z0-9-]+):/g)].map((m) => m[1])
  assert.ok(names.includes('page-head') && names.includes('wide'))
  const PREFIX =
    '(?:p[xytrblse]?|m[xytrblse]?|w|h|min-w|max-w|min-h|max-h|gap|gap-x|gap-y|inset|inset-x|inset-y|top|left|right|bottom|size|basis|space-x|space-y)'
  const rx = new RegExp(`\\.-?${PREFIX}-(?:${names.join('|')})(?![\\w-])`, 'g')
  const hit = (readdirSync(src, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.css'))
    .flatMap((f) => (readFileSync(src + f, 'utf8').match(rx) ?? []).map((c) => `${f}: ${c}`))
  assert.deepEqual(hit, [], 'Rename the named size in tokens.css (@theme inline, --spacing-*): it shadows a class')
})
