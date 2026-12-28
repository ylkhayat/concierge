import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pageKeys } from '../next/dock/focus.ts'
import { PATHS } from '../next/shell/route.ts'
import {
  clashes,
  go,
  K,
  liveTogether,
  norm,
  owned,
  sheetOf,
  SHORTCUTS,
  verbsOf,
  waysOf,
  type Shortcut,
  type ShortcutId,
} from './shortcuts.ts'

const s = (keys: string, where: Shortcut['where'], verb: Shortcut['verb'], more: Partial<Shortcut> = {}): Shortcut => ({
  keys,
  does: '',
  verb,
  where,
  ...more,
})

test('a key is the same however it is written', () => {
  assert.equal(norm('Esc'), norm('escape'))
  assert.equal(norm('⌘K'), norm('mod+k'))
  assert.equal(norm('⇧⌘Z'), norm('shift+mod+z'))
  assert.equal(norm('↵'), norm('Enter'))
  assert.deepEqual(waysOf('j / k'), ['j', 'k'])
  assert.equal(norm('g 1'), 'g 1')
})

test('what can be live together', () => {
  // nested contexts are; two pages are not; a page that is a list holds no item
  assert.ok(liveTogether(s('j', 'list', 'move'), s('k', 'item', 'open')))
  assert.ok(!liveTogether(s('c', 'list', 'copy', { page: 'standup' }), s('x', 'list', 'stop', { page: 'agents' })))
  assert.ok(!liveTogether(s('c', 'list', 'copy', { page: 'standup' }), s('c', 'item', 'write')))
  assert.ok(liveTogether(s('c', 'list', 'copy', { page: 'standup' }), s('j', 'list', 'move')))
  // the chat box and a dialog hear only their own keys and those that answer while typing
  assert.ok(!liveTogether(s('/', 'chat', 'text', { typing: true }), s('/', 'list', 'find')))
  assert.ok(
    liveTogether(s('tab', 'chat', 'move', { typing: true }), s('alt+down', 'everywhere', 'move', { typing: true })),
  )
  assert.ok(!liveTogether(s('esc', 'dialog', 'out'), s('esc', 'chat', 'out', { typing: true })))
})

test('a collision is found: one context, or nested with another verb', () => {
  assert.deepEqual(
    clashes({ a: s('x', 'item', 'stop'), b: s('x / y', 'item', 'stop') }).map((c) => c.why),
    ['same context'],
  )
  assert.deepEqual(
    clashes({ a: s('[', 'list', 'sibling'), b: s('[', 'board', 'fit') }).map((c) => c.why),
    ['another verb'],
  )
  // the one allowed reuse: the same verb on the inner context's thing
  assert.deepEqual(clashes({ a: s('[', 'list', 'sibling', { page: 'standup' }), b: s('[', 'board', 'sibling') }), [])
  assert.deepEqual(clashes({ a: s('[', 'list', 'sibling'), b: s('[', 'item', 'sibling') }), [])
})

// What today's code already does against the rule. Each is a finding, kept because no existing key may change here; the
// list may only get shorter. (id pairs, sorted)
const KNOWN_CLASHES = [
  // on the Board ← → step the answer of a tour while one runs, and go to the pane beside when none does
  'boardStep paneArrows left another verb',
  'boardStep paneArrows right another verb',
  // on a PR with findings, k opens Check (WorkLayout takes it first) while j still walks the list
  'listMove paneCheck k another verb',
  // on Settings → Accounts a focused account takes Alt+↑ / ↓ to change the fallback order; everywhere else they are the agents'
  'accountOrder agentPrev alt+up another verb',
  'accountOrder agentNext alt+down another verb',
]
test('no two shortcuts that can be live together share a key', () => {
  const found = clashes().map((c) => `${[c.a, c.b].sort().join(' ')} ${c.way} ${c.why}`)
  assert.deepEqual(found.sort(), [...KNOWN_CLASHES].sort())
})

// One verb per key, over the whole app: the keys that already mean two things on two different pages or contexts.
const KNOWN_VERBS: Record<string, string[]> = {
  enter: ['open', 'send'], // opens the row or presses the main button; in the chat box it sends
  '/': ['find', 'text'], // filters a list; in the chat box it starts an action
  '?': ['help', 'text'], // the sheet; in the chat box it asks the assistant
  space: ['pin', 'play'], // Standup pins a row; the Board plays a case
  c: ['copy', 'write'], // Standup copies; an item writes in the box
  x: ['drop', 'stop'], // Check drops a finding; Agents stops a run
  t: ['go', 'lens'], // Standup's today; the Board's technical lens
  k: ['move', 'open'], // the list's "up"; a PR's Check
  left: ['move', 'sibling'], // a column, a step of a tour; on an item the pane beside
  right: ['move', 'sibling'],
  h: ['drop', 'move'], // the Inbox snoozes; Standup's column to the left
  z: ['toggle', 'undo'], // the Inbox brings back what was put away; an item gives a pane the room
  'alt+up': ['move', 'reorder'], // the agents; an account's place in Settings
  'alt+down': ['move', 'reorder'],
}
test('one verb per key', () => {
  const many = Object.fromEntries(
    [...verbsOf()].filter(([, v]) => v.size > 1).map(([k, v]) => [k, [...v].sort()] as const),
  )
  assert.deepEqual(many, KNOWN_VERBS)
})

test('no shortcut uses a combination the browser or the system owns', () => {
  for (const [id, sc] of Object.entries(SHORTCUTS)) assert.deepEqual(owned(sc.keys), [], `${id}: ${sc.keys}`)
  for (const k of [
    'mod+t',
    '⌘W',
    'ctrl+tab',
    'mod+1',
    'mod+]',
    'alt+left',
    'f5',
    'F12',
    'mod+shift+c',
    'ctrl+r',
    'mod+`',
  ])
    assert.equal(owned(k).length, 1, k)
  for (const k of ['alt+down', 'alt+shift+up', 'mod+k', 'tab', '[', 'g ,']) assert.deepEqual(owned(k), [], k)
})

test('a letter alone never answers while typing', () => {
  for (const [id, sc] of Object.entries(SHORTCUTS))
    if (sc.typing && sc.where !== 'chat' && sc.where !== 'dialog')
      for (const w of waysOf(sc.keys)) assert.match(w, /alt|command|control/, `${id}: ${w} would be typed`)
})

test('every place with a g key is in the registry', () => {
  const ways = new Set(Object.values(SHORTCUTS).flatMap((x) => waysOf(x.keys)))
  // (read as text: views.ts needs a document)
  const chords = [...readFileSync(new URL('../views.ts', import.meta.url), 'utf8').matchAll(/chord: '(.)'/g)]
  assert.ok(chords.length > 5)
  for (const [, c] of chords) assert.ok(ways.has(norm(go(c))), `g ${c}`)
})

// ── the source: a key written anywhere in src/ is one of the registry's ───────────────────────────────────────────────
const ROOT = new URL('..', import.meta.url).pathname
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : []
  })
// the kit's sheets show made-up keys on made-up controls (src/dev), except the shortcuts' own section which reads K
const SKIP = [/\/dev\//, /design\/shortcuts\.ts$/, /design\/keys\.ts$/]
// words in a help table's key column that are not keys
const NOT_KEYS = new Set(['drag', 'Marks', 'point'])

/** The key strings a file writes: `keys="x"`, `keys: 'x'`, `keys={'x'}`, and the first string of each pair in a table
 *  that follows `keys: [`, `keys: [string, string][] =` or `rows: [`. */
export function written(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\bkeys(?:=|:\s*|=\{)\s*(['"])((?:(?!\1).)+)\1/g)) out.push(m[2])
  for (const m of text.matchAll(/\b(?:keys|rows)(?::\s*\[string, string\]\[\]\s*=|:)\s*(?=[\s\S]{0,40}?\[)/g)) {
    // from here to the end of the statement's brackets (a `? [...] : [...]` has two tables)
    let i = m.index + m[0].length,
      depth = 0,
      seen = false
    const from = i
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '[' || ch === '(' || ch === '{') (depth++, (seen = true))
      else if (ch === ']' || ch === ')' || ch === '}') {
        if (--depth < 0) break
      } else if (
        seen &&
        depth === 0 &&
        (ch === ',' || ch === ';' || (ch === '\n' && !/^\s*[:?]/.test(text.slice(i + 1))))
      )
        break
    }
    for (const t of text.slice(from, i).matchAll(/\[\s*(['"])((?:(?!\1).)+)\1\s*,\s*['"`]/g)) out.push(t[2])
  }
  return out
}

test('the scan reads the ways a key is written', () => {
  assert.deepEqual(written(`<Button keys="x" /> { keys: 'g h' } keys={'Esc'}`), ['x', 'g h', 'Esc'])
  assert.deepEqual(written(`help={{ what: 'a', keys: [['j / k', 'walk'], ['⌘Z', 'undo']] }}`), ['j / k', '⌘Z'])
  assert.deepEqual(
    written(`const keys: [string, string][] = graph\n  ? [['o', 'open']]\n  : [['x', 'stop']]\nconst b = 1`),
    ['o', 'x'],
  )
  assert.deepEqual(written(`keys={K.paneNext} keys: K.help, keys: string[]`), [])
})

test('every key written in src/ is in the registry', () => {
  const ways = new Set(Object.values(SHORTCUTS).flatMap((x) => waysOf(x.keys)))
  const missing: string[] = []
  let seen = 0
  for (const f of files(ROOT)) {
    if (SKIP.some((r) => r.test(f))) continue
    for (const k of written(readFileSync(f, 'utf8'))) {
      if (NOT_KEYS.has(k)) continue
      seen++
      // "1 / 2, ← / →" lists several: each of them is checked
      for (const part of k.split(', '))
        for (const w of waysOf(part)) if (!ways.has(w)) missing.push(`${f.slice(ROOT.length)}: "${k}" (${w})`)
    }
  }
  assert.deepEqual(missing, [])
  assert.ok(seen > 30, `the scan found only ${seen} keys: it no longer reads the source`)
})

const PLACES = new Set(['i', 'w', 'u', '0', '1', '2', '3'])
const sheet = (page: string, pr?: boolean, without: ShortcutId[] = []) =>
  Object.fromEntries(
    sheetOf({ page, places: PLACES, ...(pr !== undefined && { item: { pr, without: new Set(without) } }) }).map((g) => [
      g.title,
      g.rows.map(([keys, does]) => `${keys}: ${does}`),
    ]),
  )

test('the ? sheet lists the keys of the page it is opened on, and of no other', () => {
  const agents = sheet('agents')
  assert.ok(agents['This page'].includes('x: Stop the selection (twice)'))
  assert.ok(agents['This page'].includes('/: Filter the list'))
  assert.ok(!agents['This page'].includes('n: New plan'))
  assert.equal(agents['Open item'], undefined)
  assert.ok(sheet('plans')['This page'].includes('n: New plan'))
  // (Standup has no filter, and its arrows are its columns')
  const standup = sheet('standup')['This page']
  assert.ok(standup.includes('j / k: Walk the list') && standup.includes('h / l / left / right: The column beside'))
  assert.ok(!standup.some((r) => r.startsWith('/')))
  // the letters and the arrows that do the same are one row
  assert.ok(sheet('inbox')['This page'].includes('j / k / down / up: Walk the list'))
})

test('the ? sheet lists every key of an open item, but for what the item does not have', () => {
  const pr = sheet('work', true)
  for (const id of ['itemPrimary', 'itemPublish', 'itemFocus', 'paneCheck', 'checkDrop', 'itemCrit'] as const)
    assert.ok(pr['Open item'].includes(`${K[id]}: ${SHORTCUTS[id].does}`), id)
  assert.ok(pr['The Board'].includes(`${K.boardFit}: ${SHORTCUTS.boardFit.does}`))
  assert.ok(!sheet('work', true, ['itemCrit'])['Open item'].some((r) => r.startsWith('o:')))
  // a ticket has none of the keys of a pull request
  assert.ok(!sheet('work', false)['Open item'].some((r) => /crit|findings|GitHub/.test(r)))
})

test('the ? sheet names the places there are, and the agents from anywhere', () => {
  const at = sheet('inbox')
  assert.deepEqual(at['Go to'], [
    'g i: Inbox',
    'g w: Work',
    'g u: Agents',
    'g 0: Every repository',
    'g 1 / g 3: The first … ninth repository',
  ])
  assert.ok(at.Everywhere.includes('alt+down: The next agent'))
})

test('K gives each shortcut its keys', () => {
  assert.equal(K.paneNext, ']')
  assert.equal(K.agentNext, 'alt+down')
})

test('the chat box leaves every single key of the places, the lists and the items to the page that has it', () => {
  // (the alerts are a popover: nothing is typed anywhere while one is open)
  const pages = [...Object.keys(PATHS), 'pr', 'alerts']
  for (const [id, x] of Object.entries(SHORTCUTS)) {
    if (!['everywhere', 'list', 'item'].includes(x.where)) continue
    assert.ok(!x.page || pages.includes(x.page), `${id} is of the page "${x.page}", which is no place of the app`)
    if (x.typing || x.verb === 'write' || x.page === 'alerts') continue
    const kept = pageKeys({ page: x.page ?? 'work', item: x.where === 'item', pr: x.page === 'pr' })
    for (const w of waysOf(x.keys)) {
      const first = w.split(' ')[0]
      if (first.length === 1) assert.ok(kept.has(first), `"${first}" (${id}) would be typed in the chat box`)
    }
  }
})
