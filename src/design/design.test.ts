// The design system stays in one place: components use the tokens (tokens.css), not Tailwind's raw palette or their own
// colours. What is left of the old markup is counted here, and the count only goes down: lower LEFT when you clean some.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const LEFT = 82
const src = new URL('..', import.meta.url).pathname
const files = (readdirSync(src, { recursive: true }) as string[]).filter(
  (f) => /\.tsx$/.test(f) && !f.startsWith('dev/'),
)
const RAW =
  /\b(?:bg|text|ring|border|divide|from|to|via|fill|stroke|outline|decoration)-(?:zinc|gray|slate|neutral|stone|violet|indigo|purple|amber|orange|yellow|emerald|green|teal|sky|blue|cyan|red|rose|pink|fuchsia|lime)-\d+/g

test('components colour themselves with the design tokens, not the raw palette', () => {
  const found = files.flatMap((f) => (readFileSync(join(src, f), 'utf8').match(RAW) ?? []).map((c) => `${f}: ${c}`))
  assert.ok(
    found.length <= LEFT,
    `${found.length} raw palette classes (at most ${LEFT}). Use a token from src/design/tokens.css instead, e.g. text-fg-3, bg-fill, text-ok-text, bg-accent/10. New ones:\n${found.slice(0, 12).join('\n')}`,
  )
})

test('a screen takes its buttons from the recipes (btn-*), not from a look of its own', () => {
  // a named button look (const primary / quiet / ghost / secondary / mini = '…') is a recipe plus layout, nothing else
  const own = files.flatMap((f) =>
    [
      ...readFileSync(join(src, f), 'utf8').matchAll(
        /const (primary|quiet|ghost|secondary|mini|primaryBtn) = '([^']*)'/g,
      ),
    ]
      .filter((m) => !/\bbtn-(primary|quiet|outline|ghost)\b/.test(m[2]))
      .map((m) => `${f}: ${m[1]}`),
  )
  assert.deepEqual(own, [], 'Use btn-primary, btn-quiet, btn-outline or btn-ghost from src/design/recipes.css')
})

test('no React hook after an early return in the stack card (it crashes the page when the number of waiting PRs changes)', async () => {
  const { readFileSync } = await import('node:fs')
  const s = readFileSync(new URL('../thread/StackNext.tsx', import.meta.url), 'utf8')
  const after = s.slice(s.indexOf('if (waiting.length < 2) return'), s.indexOf('function Flags('))
  assert.deepEqual(after.match(/\buse(?:State|Effect|Query|Queries|Memo|Callback|Ref|Arm|Api)\(/g) ?? [], [])
})

test('a page of Settings is named through copy.ts (inSettings), so a renamed page leaves no old words behind', () => {
  const all = (readdirSync(src, { recursive: true }) as string[]).filter(
    (f) => /\.tsx?$/.test(f) && !f.startsWith('dev/') && !/\.test\.ts$/.test(f) && f !== 'copy.ts',
  )
  const said = all.flatMap((f) =>
    readFileSync(join(src, f), 'utf8')
      .split('\n')
      .filter(
        (l) =>
          /(?<!Developer |→ )Settings (→|›) /.test(l.replace(/\/\/.*$/, '').replace(/\/\*.*$/, '')) &&
          !/^\s*(\/\/|\*|\/\*)/.test(l),
      )
      .map((l) => `${f}: ${l.trim().slice(0, 90)}`),
  )
  assert.deepEqual(said, [], "Write inSettings('repos') (src/copy.ts) instead of the page's name")
})

// What still goes around the tokens, counted: each number only goes down (lower it when you clean some), so the scale
// of sizes, corners and shadows in tokens.css stays the whole scale, and buttons come from the recipes.
const count = (rx: RegExp) => files.reduce((n, f) => n + (readFileSync(join(src, f), 'utf8').match(rx) ?? []).length, 0)
for (const [what, rx, most, use] of [
  [
    'text sizes off the scale',
    /(?<![\w-])text-(?:\[\d[\d.]*px\]|xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/g,
    1,
    'text-micro, -meta, -small, -body, -reading, -title or -display',
  ],
  [
    'corners off the scale',
    /(?<![\w-])rounded(?:-(?:[trbl]|tl|tr|bl|br))?-(?:sm|md|lg|xl|2xl|3xl|\[[^\]]+\])(?![\w-])/g,
    7,
    'rounded-chip, -ctl, -card or -panel',
  ],
  ['shadows off the scale', /(?<![\w-])shadow-(?:sm|md|lg|xl|2xl|\[[^\]]+\])(?![\w-])/g, 57, 'shadow-e1, -e2 or -e3'],
  // a value written into a class (w-[380px], animate-[rise-in_360ms…], ring-[color-mix(…)]): each is a size, a curve or
  // a colour the scale doesn't know about. A layout's own measure is sometimes right; a colour or a duration never is
  [
    'values written into a class (-[…])',
    /-\[[^\]\s]+\]/g,
    383,
    'a token (a size of the scale, dur-fast / dur / dur-slow, ease-out, a colour of tokens.css); a new shape goes in recipes.css',
  ],
  // a title= is a tooltip only a mouse at rest ever sees: not a keyboard, not a finger, not a screen reader (reliably).
  // Still right for one thing: the full text of a line that is cut short (truncate), saying the same words
  [
    'title= tooltips',
    /\btitle=/g,
    497,
    '<Tip> or <Button label> (src/design/Tip.tsx, Button.tsx): shown on focus too. title= only repeats a truncated line in full',
  ],
  // a kit button that brings its own look (variant="bare") slips past the button count below: counted here
  [
    'kit buttons with a look of their own (variant="bare")',
    /\bvariant="bare"/g,
    274,
    'variant primary, outline, quiet or ghost (src/design/Button.tsx)',
  ],
  ['confirm() dialogs', /(?<![\w.])confirm\(/g, 5, '<Confirm> (src/design/Confirm.tsx): asks on the control itself'],
] as const) {
  test(`${what}: no more than there are`, () => {
    const n = count(rx)
    assert.ok(n <= most, `${n} ${what} (at most ${most}). Use ${use} (src/design/tokens.css).`)
  })
}

test('buttons with a look of their own: no more than there are', () => {
  const MOST = 152 // a button's opening tag, its arrow functions included (=> is not the tag's end)
  const own = files.reduce(
    (n, f) =>
      n +
      [...readFileSync(join(src, f), 'utf8').matchAll(/<button\b(?:=>|[^>])*>/g)].filter(
        (m) => !/\bbtn-(primary|quiet|outline|ghost)\b/.test(m[0]),
      ).length,
    0,
  )
  assert.ok(
    own <= MOST,
    `${own} buttons styled by hand (at most ${MOST}). Use btn-primary, btn-outline, btn-quiet or btn-ghost (src/design/recipes.css).`,
  )
})

test('no React hook after an early return, in any component (the page crashes when the early return stops being taken)', () => {
  const found: string[] = []
  for (const f of files) {
    let early = 0
    readFileSync(join(src, f), 'utf8')
      .split('\n')
      .forEach((l, i) => {
        if (/^(export )?(default )?function \w+|^(export )?const \w+ = (memo\()?(function|\()/.test(l))
          early = 0 // a new component
        else if (/^  if \(.*\) return\b/.test(l) || /^  if \(.*\) \{ .*return .*\}$/.test(l)) early ||= i + 1
        else if (early && /^  (const|let|use)/.test(l) && /(?<![\w.])use[A-Z]\w*\(/.test(l))
          found.push(`${f}:${i + 1} (returns early at ${early}): ${l.trim().slice(0, 80)}`)
      })
  }
  assert.deepEqual(found, [], 'Call every hook before the first early return')
})

// Every click answers on its control: a write goes through useAct (src/act.ts), which gives it pending, one run at a
// time, a tick and its reason when it fails. What still calls the API with a body by hand is counted here, and the
// count only goes down: lower MOST when you move one over. (A write is `api(path, body)`; the line that starts an act,
// `useAct(` or an ActBtn's `run={`, is the way in and not counted.)
const code = (readdirSync(src, { recursive: true }) as string[]).filter(
  (f) => /\.tsx?$/.test(f) && !f.startsWith('dev/') && !/\.test\.ts$/.test(f),
)
/** The `api(` calls of a text that pass a second argument, as the lines they are on. */
const writes = (text: string): string[] => {
  const lines: string[] = []
  for (const m of text.matchAll(/(?<![\w.])api\(/g)) {
    const open: string[] = [] // what is open inside the call: brackets, a string, a template and its ${ }
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const c = text[i],
        top = open.at(-1)
      if (top === "'" || top === '"') {
        if (c === '\\') i++
        else if (c === top) open.pop()
        continue
      }
      if (top === '`') {
        if (c === '\\') i++
        else if (c === '`') open.pop()
        else if (c === '$' && text[i + 1] === '{') {
          open.push('${')
          i++
        }
        continue
      }
      if (c === "'" || c === '"' || c === '`' || c === '(' || c === '[' || c === '{') open.push(c)
      else if (c === ')' || c === ']' || c === '}') {
        if (!open.length) break
        open.pop()
      } else if (c === ',' && !open.length) {
        // (the call's line with the few before it: a formatter puts `useAct(` on the line above the write it wraps)
        let from = text.lastIndexOf('\n', m.index) + 1
        const to = text.indexOf('\n', m.index)
        for (let k = 0; k < 4 && from > 0; k++) from = text.lastIndexOf('\n', from - 2) + 1
        lines.push(text.slice(from, to < 0 ? undefined : to))
        break
      }
    }
  }
  return lines
}
test('the scanner tells a write from a read', () => {
  assert.equal(writes("api('/a')\napi(`/prs/${enc(p.id)}/next`)\napi(`/x?v=${[a, b].join()}`)").length, 0)
  assert.equal(
    writes("api('/a', {})\napi(`/prs/${enc(p.id)}/run`, { ids: [1, 2] })\nfoo(api(path), 2)\napi(path, body)").length,
    3,
  )
})
test('writes outside useAct: no more than there are', () => {
  const MOST = 109
  const found = code
    .filter((f) => f !== 'act.ts' && f !== 'lib.ts')
    .flatMap((f) =>
      writes(readFileSync(join(src, f), 'utf8'))
        .filter((l) => !/\buseAct\(|<ActBtn\b|\brun=\{/.test(l))
        .map((l) => `${f}: ${l.trim().split('\n').pop()!.trim().slice(0, 100)}`),
    )
  assert.ok(
    found.length <= MOST,
    `${found.length} writes by hand (at most ${MOST}). Run it through useAct (src/act.ts) and show it with Btn or ActBtn (src/design/Btn.tsx), so the click answers on its control. Among them:\n${found.slice(-8).join('\n')}`,
  )
})

// One live channel: the page hears about changes over /api/events, it doesn't ask on a timer. The polls and timers
// left are counted, and the count only goes down.
for (const [what, rx, most, use] of [
  [
    'refetchInterval (a read on a timer)',
    /\brefetchInterval\b/g,
    14, // (+1: the conductor's list, read every 2.5s only while one is live: the stream does not name /conductors yet; src/next/conductor/data.ts)
    'the live stream marks reads stale (query.ts staleNow, useLive)',
  ],
  ['setInterval(', /\bsetInterval\(/g, 25, 'an event, or useLive (query.ts) for a read that must follow changes'],
] as const) {
  test(`${what}: no more than there are`, () => {
    const n = code.reduce((k, f) => k + (readFileSync(join(src, f), 'utf8').match(rx) ?? []).length, 0)
    assert.ok(n <= most, `${n} × ${what} (at most ${most}). Use ${use}.`)
  })
}

// A section of a list and a slot of the dock keep their place when they have nothing to show (a quiet line, a
// skeleton): one that returns null makes everything under it jump when it comes back. Counted in the files that
// draw them; the count only goes down.
test('a list section or a dock slot that returns null: no more than there are', () => {
  const MOST = 5
  const SLOTS = [
    'components/PrList.tsx',
    'components/ExecList.tsx',
    'components/Load.tsx',
    'components/Moves.tsx',
    'components/NextSteps.tsx',
    'ui/Thread.tsx',
  ]
  const n = SLOTS.reduce((k, f) => k + (readFileSync(join(src, f), 'utf8').match(/\breturn null\b/g) ?? []).length, 0)
  assert.ok(
    n <= MOST,
    `${n} × "return null" in the lists and the dock (at most ${MOST}). Keep the place: a quiet line, or <Skeleton> (src/design/Skeleton.tsx).`,
  )
})

test('a button keeps its width while it works: its words change through busyText or Swap, never a bare ternary', () => {
  // `{busy ? 'Saving…' : 'Save'}` as a button's words makes it wider or narrower when clicked, and everything beside it moves
  const rx = /\{\s*[\w.!]+\s*\?\s*'[A-Z][^'\n]*'\s*:\s*'[A-Z][^'\n]*'\s*\}\s*<\/(?:Btn|Button|button)>/g
  const hits = files.flatMap((f) =>
    (readFileSync(join(src, f), 'utf8').match(rx) ?? []).map((m) => `${f}: ${m.replace(/\s+/g, ' ')}`),
  )
  assert.deepEqual(hits, [])
})
