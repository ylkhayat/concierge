// A component fits wherever it is put when it measures its own box and takes its sizes from the tokens. What goes
// around that is refused on its line by pnpm lint: in a stylesheet a spacing, a layer or a duration written as a
// number and @media width (stylelint.config.mjs); in a component a class that asks the window, a height held by hand,
// a place measured by script (eslint.config.mjs). What is left here is what a line alone cannot tell: counted, and
// the count only goes down. (The same rules, asserted in a browser on every screen: pnpm verify:ui.)
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const src = new URL('..', import.meta.url).pathname
const all = (readdirSync(src, { recursive: true }) as string[]).filter((f) => !f.startsWith('dev/'))
const read = (f: string) => readFileSync(join(src, f), 'utf8')
// a stylesheet without its comments, and without the tokens file's own definitions
const sheets = all
  .filter((f) => /\.css$/.test(f) && f !== 'design/tokens.css')
  .map((f) => [f, read(f).replace(/\/\*[\s\S]*?\*\//g, '')] as const)
// the widths a layout may change at: the three of tokens.css (--container-mid / -wide / -ultra)
const BANDS = new Set(['700', '1100', '1700', '699', '1099', '1699'])
// a component's own small threshold, on a container it names itself, is not a page arrangement:
//   planpane  the plan pane's strip drops its date under 900px (plans/planboard.css)
const OWN = new Set(['planpane'])
const turns = (t: string) =>
  [
    ...t.matchAll(
      /@(?:media|container)\s*([\w-]*)[^{]*?\(\s*(?:min-|max-)?(?:inline-size|width)\s*[:<>=]+\s*(\d+)(?:\.\d+)?px/g,
    ),
  ]
    .filter((m) => !OWN.has(m[1]))
    .map((m) => m[2])
    .filter((n) => !BANDS.has(n))

test('widths a layout changes at, other than 700 / 1100 / 1700: no more than there are', () => {
  const MOST = 11
  const n = sheets.reduce((k, [, t]) => k + turns(t).length, 0)
  assert.ok(
    n <= MOST,
    `${n} × widths a layout changes at, other than 700 / 1100 / 1700 (at most ${MOST}). Use @container with --container-mid / -wide / -ultra (700, 1100, 1700): a fourth number is a fourth layout to check on every page.`,
  )
})
