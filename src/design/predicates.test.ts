// The parts of the rules that need no browser: what counts as Markdown nobody drew, a field with no room to write in,
// a thing that moved; and `gap` on a page laid out by hand (laidOut). (What needs a page's layout is asked of every screen: pnpm verify:ui, pnpm verify:sweep.)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as predicates from './audit/predicates.ts'
import { FIELD_MIN, gap, isMarkdown, movedOf, sameCount, SCREEN_RULES, signal, tooNarrow } from './audit/predicates.ts'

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

// --- gap: a page of boxes at the places given, a later box drawn over an earlier one
type At = [left: number, right: number, top?: number, bottom?: number]
type Laid = { inert?: boolean; max?: number; ground?: string; words?: At }
class FakeText {
  nodeType = 3
  nodeValue = 'words'
  parentElement: FakeBox | null = null
  at: At
  constructor(at: At) {
    this.at = at
  }
}
const rectOf = ([left, right, top = 100, bottom = 430]: At) => {
  return { left, right, top, bottom, x: left, y: top, width: right - left, height: bottom - top }
}
class FakeBox {
  nodeType = 1
  tagName = 'DIV'
  parentElement: FakeBox | null = null
  ownerDocument: FakePage | null = null
  style = { cssText: '' }
  name: string
  at: At
  is: Laid
  children: FakeBox[]
  words?: FakeText
  constructor(name: string, at: At, is: Laid = {}, children: FakeBox[] = []) {
    this.name = name
    this.at = at
    this.is = is
    this.children = children
    for (const c of children) c.parentElement = this
    if (is.words) {
      this.words = new FakeText(is.words)
      this.words.parentElement = this
    }
  }
  getAttribute(a: string) {
    return a === 'class' ? this.name : null
  }
  hasAttribute(a: string) {
    return a === 'inert' && !!this.is.inert
  }
  matches() {
    return false
  }
  getBoundingClientRect() {
    return rectOf(this.at)
  }
  contains(o: unknown): boolean {
    for (let p = o as FakeBox | FakeText | null; p; p = p.parentElement) if (p === this) return true
    return false
  }
  append(c: FakeBox) {
    c.parentElement = this
  }
  remove() {
    this.parentElement = null
  }
  /** itself and all in it, in the order they are drawn */
  all(): FakeBox[] {
    return [this, ...this.children.flatMap((c) => c.all())]
  }
}
const ZOOM = 1.15
const TOKENS: Record<string, number> = { '--page-pad': 24, '--s-3': 12, '--dock-w': 800 }
class FakePage {
  documentElement = new FakeBox('html', [0, 3777])
  body: FakeBox
  defaultView = {
    innerWidth: 3777,
    innerHeight: 603,
    getComputedStyle: (e: FakeBox) => ({
      zoom: String(ZOOM),
      width: `${TOKENS[/var\((--[\w-]+)/.exec(e.style.cssText)?.[1] ?? ''] ?? 0}px`,
      maxWidth: e.is.max ? `${e.is.max}px` : 'none',
      backgroundColor: e.is.ground ?? 'rgba(0, 0, 0, 0)',
      opacity: '1',
      overflowX: 'visible',
      overflowY: 'visible',
    }),
  }
  constructor(body: FakeBox) {
    this.body = body
    for (const e of body.all()) e.ownerDocument = this
  }
  createElement() {
    return new FakeBox('probe', [0, 0])
  }
  createRange() {
    let on: FakeText
    return { selectNodeContents: (n: FakeText) => void (on = n), getBoundingClientRect: () => rectOf(on.at) }
  }
  createTreeWalker(from: FakeBox) {
    const nodes = from
      .all()
      .flatMap((e) => (e.words ? [e, e.words] : [e]))
      .slice(1)
    return { nextNode: () => nodes.shift() ?? null }
  }
  /** (as the browser's: what is drawn last first, and nothing that is inert) */
  elementsFromPoint(x: number, y: number) {
    const inert = (e: FakeBox | null): boolean => !!e && (!!e.is.inert || inert(e.parentElement))
    return this.body
      .all()
      .filter((e) => {
        const r = rectOf(e.at)
        return !inert(e) && x >= r.left && x < r.right && y >= r.top && y < r.bottom
      })
      .reverse()
  }
}
/** The faults of `gap` on a page whose body holds these boxes, by the boxes each is about. */
function gapsOf(...boxes: FakeBox[]) {
  Object.assign(globalThis, { Document: FakePage, Element: FakeBox })
  try {
    const page = new FakePage(new FakeBox('body', [0, 3777, 0, 603], {}, boxes))
    return gap(page as unknown as ParentNode).map((f) => f.at.map((p) => p.split('.').at(-1)))
  } finally {
    Reflect.deleteProperty(globalThis, 'Document')
    Reflect.deleteProperty(globalThis, 'Element')
  }
}
const OPAQUE = 'oklch(0.185 0.006 265)'
const details = () => new FakeBox('details', [3041, 3777], { words: [3060, 3700] })
/** The conversation's region with one column in it, 920 wide (--dock-w at this zoom), and its words. */
const region = (col: At, words: At, is: Laid = {}) =>
  new FakeBox('read', [1486, 3041], is, [new FakeBox('col', col, { words })])
const pushed = (is?: Laid) => region([1486, 2406], [1486, 2400], is)
/** An open pane over the whole main region, its own words across it. */
const over = (is: Laid, at: At = [750, 3041]) => new FakeBox('panel', at, { words: [770, 3020], ...is })

test('gap: a column pushed to the far side of its pane leaves a band of nothing', () => {
  assert.deepEqual(gapsOf(pushed(), details()), [['col', 'read', 'details']])
  assert.deepEqual(gapsOf(region([1486, 3041], [1486, 3000]), details()), []) // it fills its pane
})
test('gap: a pane nobody can see is not measured', () => {
  assert.deepEqual(gapsOf(pushed({ inert: true }), over({ ground: OPAQUE }), details()), [])
  assert.deepEqual(gapsOf(pushed({ inert: true }), details()), [])
  assert.deepEqual(gapsOf(pushed(), over({ ground: OPAQUE }), details()), []) // covered, and not said to be inert
})
test('gap: a pane that is seen is measured, whatever stands over a part of it', () => {
  const seen = [['col', 'read', 'details']]
  assert.deepEqual(gapsOf(pushed(), over({}), details()), seen) // seen through
  for (const ground of ['rgba(9, 9, 9, 0.5)', 'oklch(0.2 0 0 / 0.6)', 'transparent'])
    assert.deepEqual(gapsOf(pushed(), over({ ground }), details()), seen, ground)
  assert.deepEqual(gapsOf(pushed(), over({ ground: OPAQUE }, [750, 2900]), details()), seen) // a part of it shows
  assert.deepEqual(gapsOf(over({ ground: OPAQUE }), pushed(), details()), seen) // the opaque one is under it
})
test('gap: with a covered pane left out, the pane over it is measured in its place', () => {
  const open = new FakeBox('panel', [750, 3041], { ground: OPAQUE }, [
    new FakeBox('narrow', [750, 1670], { words: [750, 1600] }),
  ])
  assert.deepEqual(gapsOf(pushed({ inert: true }), open, details()), [['narrow', 'panel', 'details']])
})
test('gap: a column with the same room on both sides is centred, however short its lines are', () => {
  const col: At = [1803, 2723]
  assert.deepEqual(gapsOf(region(col, [1803, 2422]), details()), [])
  assert.deepEqual(gapsOf(region(col, [1803, 1900]), details()), [])
  assert.deepEqual(gapsOf(region(col, [2600, 2723]), details()), [])
})
test('gap: the same column off the middle is not centred, whatever its words are', () => {
  const said = [['col', 'read', 'details']]
  assert.deepEqual(gapsOf(region([1486, 2406], [1486, 2105]), details()), said)
  // (the share of the room the other side must have is the one there was: six tenths)
  assert.deepEqual(gapsOf(region([1700, 2620], [1700, 2319]), details()), said)
  assert.deepEqual(gapsOf(region([1725, 2645], [1725, 2344]), details()), [])
})
test('gap: two panes that stand apart are said, though each is centred in what is in it', () => {
  const a = new FakeBox('narrow', [750, 1670], { words: [1000, 1400] })
  assert.deepEqual(gapsOf(a, details()), [['narrow', 'details']])
})
