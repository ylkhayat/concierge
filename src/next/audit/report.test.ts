import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v from 'valibot'
import { UiFaultReport } from '../../../shared/uiFaults.ts'
import { lookKey, memory, openOf, reportOf, selectorOf, stateOf, type Probe } from './report.ts'

const SECRETS = ['acme', 'login', 'Jane', 'Doe', 'Fix', '#12', 'AC-7']

const probe = (over: Partial<Record<string, string>> = {}, seen: string[] = []): Probe => {
  const attrs: Record<string, string | undefined> = {
    '.work data-slide': 'board',
    '.work data-pane': 'check',
    '.work data-chat': '',
    '.work data-work': 'acme/app#12', // the item's name: never read
    '.shell data-arr': 'ultra',
    '.shell data-focus': 'main',
    'html data-level': 'advanced',
    ...over,
  }
  return {
    pathname: '/review',
    hash: '#' + encodeURIComponent('acme/app#12'),
    attr: (sel, name) => attrs[`${sel} ${name}`],
    has: (sel) => seen.includes(sel),
  }
}

test('a part keeps its tag and the class the design names it with, and nothing else of its path', () => {
  assert.equal(selectorOf('div.work > aside.work-lane'), 'div.work > aside.work-lane')
  // a utility with a value or a variant is not a name: the tag alone
  assert.equal(selectorOf('div.w-[380px] > span.@mid:flex'), 'div > span')
  assert.equal(selectorOf('div.pattern-area[main] > p'), 'div.pattern-area > p')
  // the last four of a long path
  assert.equal(
    selectorOf('div.shell > div.shell-main > div.work > div.work-panel > div.work-check-list'),
    'div.shell-main > div.work > div.work-panel > div.work-check-list',
  )
  // what is not a path of tags and classes carries nothing over
  assert.equal(selectorOf('"Fix the login page" is cut by h1.title'), 'x')
  assert.equal(selectorOf('a[href="/review#acme/app#12"]'), 'a')
  assert.equal(selectorOf('div#acme-app-12'), 'x')
  assert.equal(selectorOf('div.Acme > h1.AC-7'), 'div > h1')
  assert.equal(selectorOf(''), 'x')
})

test('the state is the kind of thing open and the app’s own words, never the thing', () => {
  const s = stateOf(probe({}, ['html.dark']))
  assert.deepEqual(s, {
    route: 'work',
    view: '',
    open: 'pr',
    slide: 'board',
    pane: 'check',
    layer: '',
    arr: 'ultra',
    level: 'advanced',
    theme: 'dark',
    focus: true,
    chat: true,
    aside: false,
  })
  assert.equal(openOf('work', 'AC-7'), 'ticket')
  assert.equal(openOf('work', 'stack:acme/app#12'), 'stack')
  assert.equal(openOf('codebase', 'acme/app'), 'repo')
  assert.equal(openOf('inbox'), '')
  // an attribute that held something else than one of the app's words is not passed on
  assert.equal(stateOf(probe({ '.work data-pane': 'acme/app#12' })).pane, 'x')
  assert.equal(stateOf(probe({ '.work data-pane': 'AC-7' })).pane, 'x')
  assert.equal(stateOf(probe({}, ['dialog[open]'])).layer, 'dialog')
})

test('a report holds rules, sizes, selectors and boxes, and no word of the page', () => {
  const state = stateOf(probe())
  const r = reportOf(
    [
      {
        rule: 'overlap',
        say: '"Fix the login page" lies on acme/app#12',
        at: ['div.work > aside.work-lane', 'div.work > section.work-panel'],
        box: [2100.4, 48, 420.3, 1100],
      },
      // a predicate that named a box by a class made of the page's words, or by anything else it should not
      {
        rule: 'clip',
        at: ['div.work > h1.Acme#12', 'h1.title-of-AC-7', 'span[title="Fix the login page"]'],
        box: [0, 0, 60, 20],
      },
      {
        rule: 'Fix the login page',
        say: 'Jane Doe',
        at: ['Fix the login page for Jane Doe'],
        box: [NaN, 0, Infinity, 1],
      },
    ],
    state,
    { win: [3440, 1322.4], zoom: 1.15, dpr: 2 },
    7.42,
    '812-1a2b3c4',
  )!
  assert.deepEqual(r.faults[0], {
    rule: 'overlap',
    at: ['div.work > aside.work-lane', 'div.work > section.work-panel'],
    box: [2100, 48, 420, 1100],
  })
  assert.deepEqual(r.faults[1].at, ['div.work > h1', 'h1', 'span'])
  assert.deepEqual(r.faults[2], { rule: 'x', at: ['x'], box: [0, 0, 0, 1] })
  assert.deepEqual(r.win, [3440, 1322])
  const sent = JSON.stringify(r)
  for (const s of SECRETS) assert.ok(!sent.includes(s), `"${s}" is in the report: ${sent}`)
  // and it is what the server takes (shared/uiFaults.ts): the shape that cannot carry a name
  assert.equal(v.safeParse(UiFaultReport, r).success, true)
  // a build named after a branch is not sent
  const none = { win: [1, 1] as [number, number], zoom: 1, dpr: 1 }
  assert.equal(reportOf([{ rule: 'over', at: ['html'], box: [0, 0, 1, 0] }], state, none, 0, 'feature/acme')!.build, '')
  assert.equal(reportOf([], state, none, 0, 'preview'), undefined)
})

test('a state at a size is looked at once: another size, zoom or pane is another look', () => {
  const seen = memory(3)
  const a = stateOf(probe()),
    b = stateOf(probe({ '.work data-pane': 'domain' }))
  const k = lookKey(a, { win: [3440, 1322], zoom: 1.15, dpr: 2 })
  assert.equal(k, 'work/-/pr/board/check/-/ultra/advanced/light+focus+chat @3440x1322 z1.15')
  seen.add(k)
  assert.equal(seen.has(lookKey(stateOf(probe()), { win: [3440, 1322], zoom: 1.15, dpr: 1 })), true)
  assert.equal(seen.has(lookKey(a, { win: [3441, 1322], zoom: 1.15, dpr: 2 })), false)
  assert.equal(seen.has(lookKey(a, { win: [3440, 1322], zoom: 1, dpr: 2 })), false)
  assert.equal(seen.has(lookKey(b, { win: [3440, 1322], zoom: 1.15, dpr: 2 })), false)
  // bounded: the oldest is forgotten
  for (const w of [1, 2, 3]) seen.add(lookKey(a, { win: [w, 1], zoom: 1, dpr: 1 }))
  assert.equal(seen.size, 3)
  assert.equal(seen.has(k), false)
})
