// The design system stays in one place: components use the tokens (tokens.css) and the recipes, not a look of their
// own. A rule that can be said of one line is a lint rule, with the repair as its message (pnpm lint, eslint.config.mjs):
// the raw palette, sizes, corners and shadows off the scale, a value written into a class, title=, variant="bare",
// confirm(), refetchInterval, setInterval(. What needs more than a line to tell is here: asserted, or counted with a
// count that only goes down (lower it when you clean some).
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const src = new URL('..', import.meta.url).pathname
const files = (readdirSync(src, { recursive: true }) as string[]).filter(
  (f) => /\.tsx$/.test(f) && !f.startsWith('dev/'),
)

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

test('buttons with a look of their own: no more than there are', () => {
  const MOST = 117 // a button's opening tag, its arrow functions included (=> is not the tag's end)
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
  const MOST = 106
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

// A number about the work is a signal (shared/signals.ts): the server works it out, Count draws it. What still works one
// out in a component is counted here: the length of a filtered list, there and then or by the list's name, unless it is
// only compared. The count only goes down.
const workedOut = (text: string): string[] => {
  const out: string[] = []
  const add = (i: number) =>
    out.push(
      text
        .slice(text.lastIndexOf('\n', i) + 1)
        .split('\n', 1)[0]
        .trim(),
    )
  const lists = new Set<string>()
  for (const m of text.matchAll(/\.filter\(/g)) {
    let i = m.index + m[0].length
    for (let open = 1; open && i < text.length; i++) open += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0
    if (/^\s*\.length\b(?!\s*([<>=?]|&&))/.test(text.slice(i))) add(m.index)
    const named = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index).match(/^\s*(?:const )?(\w+) = /)?.[1]
    if (named && !/^\s*\./.test(text.slice(i))) lists.add(named)
  }
  for (const m of text.matchAll(/\{\s*(\w+)\.length\s*\}/g)) if (lists.has(m[1])) add(m.index)
  return out
}
test('what counts as a number worked out in a component', () => {
  const n = (s: string) => workedOut(s).length
  assert.equal(n('const n = prs.filter((p) => waits(p)).length\n'), 1)
  assert.equal(n('const mine = prs.filter((p) => waits(p))\n<b>{mine.length}</b> `${mine.length} waiting`'), 2)
  assert.equal(n('if (prs.filter((p) => waits(p)).length > 2) return'), 0)
  assert.equal(n('<b>{files.length} files</b>'), 0, 'the size of a list as it came')
  assert.equal(n('<Count name="needs-you" />'), 0)
})
test('numbers worked out in a component: no more than there are', () => {
  const MOST = 163
  const found = files.flatMap((f) =>
    workedOut(readFileSync(join(src, f), 'utf8')).map((l) => `${f}: ${l.slice(0, 100)}`),
  )
  assert.ok(
    found.length <= MOST,
    `${found.length} numbers worked out in a component (at most ${MOST}). A count about the work is a signal: name it in shared/signals.ts, work it out in server/signals.ts, draw it with Count (src/design/Count.tsx). Among them:\n${found.slice(-8).join('\n')}`,
  )
})

// A section of a list and a slot of the dock keep their place when they have nothing to show (a quiet line, a
// skeleton): one that returns null makes everything under it jump when it comes back. Counted in the files that
// draw them; the count only goes down.
test('a list section or a dock slot that returns null: no more than there are', () => {
  const MOST = 4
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

test('Publish is one button: nothing else wears its tone, and the act has no other name', () => {
  const at = (re: RegExp, but: string[] = []) =>
    code.filter((f) => !but.includes(f) && re.test(readFileSync(join(src, f), 'utf8').replace(/\/\/.*$/gm, '')))
  assert.deepEqual(
    at(/btn-publish|variant="publish"/, ['design/Button.tsx', 'design/PublishButton.tsx']),
    [],
    'Use PublishButton (src/design/PublishButton.tsx), with usePublishPr or usePublishStack (src/publishing.ts)',
  )
  // (NextSteps takes the older words when you type them)
  assert.deepEqual(at(/Push & reply|smart publish/i, ['components/NextSteps.tsx']), [], 'It is called Publish')
})
