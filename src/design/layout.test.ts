// A component fits wherever it is put when it measures its own box and takes its sizes from the tokens. What still
// goes around that is counted here, in the stylesheets and the components, and each count only goes down: lower it
// when you clean some. (The same rules, asserted in a browser on every screen: pnpm verify:ui.)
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
const parts = all.filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => [f, read(f)] as const)
const count = (texts: readonly (readonly [string, string])[], rx: RegExp) =>
  texts.reduce((n, [, t]) => n + (t.match(rx) ?? []).length, 0)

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

// the files whose box is the window itself, so they keep the window's classes: each with why
const OF_THE_WINDOW: Record<string, string> = {
  'components/Tour.tsx': "the phone app's guided tour (mobile/parts.tsx), full screen",
  'thread/Vitals.tsx': "the phone app's PR and ticket pages (mobile/PrPage.tsx, mobile/TicketPage.tsx)",
  'components/Onboarding.tsx': 'a layer over the whole window (fixed inset-0)',
  'components/Settings.tsx': 'only in its layer over the whole window (not embedded); the page in the shell has none',
}

for (const [what, n, most, use] of [
  [
    'spacing written as a number in a stylesheet (padding, margin, gap, inset)',
    count(sheets, /^\s*(?:padding|margin|gap|row-gap|column-gap|inset)(?:-[a-z-]+)?:[^;]*\b\d*\.?\d+(?:px|rem)/gm),
    236,
    'var(--s-05) … var(--s-8), --page-pad (src/design/tokens.css; node scripts/tokenize.mjs --write <file> places the exact matches). A size the scale lacks is a new token, named for its role',
  ],
  [
    'layers written as a number (z-index)',
    count(sheets, /^\s*z-index:\s*-?\d+/gm),
    14,
    'var(--z-under) … var(--z-film), the one ordered list of src/design/tokens.css, so what covers what is decided in one place',
  ],
  [
    'durations written as a number',
    count(sheets, /\b\d+ms\b/g),
    84,
    'var(--dur-fast), var(--dur) or var(--dur-slow) (src/design/tokens.css)',
  ],
  [
    'widths a layout changes at, other than 700 / 1100 / 1700',
    sheets.reduce((k, [, t]) => k + turns(t).length, 0),
    11,
    '@container with --container-mid / -wide / -ultra (700, 1100, 1700): a fourth number is a fourth layout to check on every page',
  ],
  [
    'rules that ask how wide the window is (@media width)',
    count(sheets, /@media[^{]*\b(?:min-|max-)?width\b/g),
    2,
    "@container: a component measures the box it is in, so it fits in a pane as it does on a page (the phone's own layout is the exception)",
  ],
  [
    'classes that ask how wide the window is (sm: md: lg: xl:)',
    count(
      parts.filter(([f]) => !(f in OF_THE_WINDOW)),
      /(?<![\w@-])(?:max-)?(?:sm|md|lg|xl|2xl):[a-z-]/g,
    ),
    11,
    '@mid: @wide: @ultra: (the box the component is in), never the window',
  ],
  [
    'places measured by script (ResizeObserver, getBoundingClientRect)',
    count(parts, /\bnew ResizeObserver\(|\.getBoundingClientRect\(\)/g),
    66,
    'the layout itself: a grid area, a container query, position: sticky, anchor positioning. A script that measures runs a frame late, and is what moved the chat box from page to page',
  ],
  [
    'heights held by hand (min-h-N)',
    count(parts, /(?<![\w-])min-h-\d[\d.]*(?![\w-])/g),
    178,
    '<Skeleton> or the row heights of tokens.css, so a part keeps its place while it loads without a number of its own',
  ],
] as const)
  test(`${what}: no more than there are`, () => {
    assert.ok(n <= most, `${n} × ${what} (at most ${most}). Use ${use}.`)
  })
