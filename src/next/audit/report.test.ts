import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v from 'valibot'
import { UiFaultReport } from '../../../shared/uiFaults.ts'
import { lookKey, memory, openOf, reportOf, selectorOf, stateOf, type ElLike, type Probe } from './report.ts'

// an element as the page has it: with everything a careless report could pick up (its words, its title, its id, its link)
const boxes = new Map<ElLike, number[]>()
const boxOf = (e: ElLike) => (boxes.get(e) ?? [0, 0, 0, 0]) as [number, number, number, number]
const el = (tag: string, cls: string, parent: ElLike | null = null, box = [10.4, 20.6, 300.2, 40]): ElLike => {
  const attrs: Record<string, string> = {
    class: cls,
    id: 'acme-app-12',
    title: 'Fix the login page',
    href: '/review#acme/app#12',
    'aria-label': 'Open acme/app#12',
  }
  const e = {
    tagName: tag.toUpperCase(),
    getAttribute: (n: string) => attrs[n] ?? null,
    parentElement: parent,
    textContent: 'Fix the login page for Jane Doe',
    innerText: 'Fix the login page for Jane Doe',
  }
  boxes.set(e, box)
  return e
}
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

test('a part is named by its tag and the class the design names it with, under its named ancestors', () => {
  const work = el('div', 'work page'),
    wrap = el('div', 'flex min-w-0 @mid:grid w-[380px]', work),
    lane = el('aside', 'min-h-0 work-lane flex', wrap)
  assert.equal(selectorOf(lane), 'div.work > aside.work-lane')
  assert.equal(selectorOf(el('span', 'w-[380px] @mid:flex text-small')), 'span')
  assert.equal(selectorOf(el('my-part', '')), 'my-part')
  // deep: the three nearest named ancestors, no more
  let deep: ElLike = el('div', 'shell')
  for (const c of ['shell-main', 'work', 'work-panel', 'work-check-list']) deep = el('div', c, deep)
  assert.equal(selectorOf(deep), 'div.shell-main > div.work > div.work-panel > div.work-check-list')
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
  const work = el('div', 'work page'),
    lane = el('aside', 'work-lane', work, [2100.4, 48, 420, 1100]),
    panel = el('section', 'work-panel', work, [300, 48, 2690.6, 1100])
  const state = stateOf(probe())
  const r = reportOf(
    [
      { rule: 'overlap', px: 420.3, parts: [lane, panel], say: '"Fix the login page" lies on acme/app#12' } as never,
      { rule: 'clip', parts: [el('h1', 'Acme#12 title-of-AC-7 truncate', work)] },
      { rule: 'Fix the login page', parts: [] },
    ],
    state,
    { win: [3440, 1322.4], zoom: 1.15, dpr: 2 },
    7.42,
    '812-1a2b3c4',
    boxOf,
  )!
  assert.deepEqual(r.faults[0], {
    rule: 'overlap',
    px: 420,
    parts: [
      { sel: 'div.work > aside.work-lane', box: [2100, 48, 420, 1100] },
      { sel: 'div.work > section.work-panel', box: [300, 48, 2691, 1100] },
    ],
  })
  assert.equal(r.faults[2].rule, 'x')
  assert.deepEqual(r.win, [3440, 1322])
  const sent = JSON.stringify(r)
  for (const s of SECRETS) assert.ok(!sent.includes(s), `"${s}" is in the report: ${sent}`)
  // and it is what the server takes (shared/uiFaults.ts): the shape that cannot carry a name
  assert.equal(v.safeParse(UiFaultReport, r).success, true)
  // a build named after a branch is not sent
  assert.equal(
    reportOf([{ rule: 'over', parts: [] }], state, { win: [1, 1], zoom: 1, dpr: 1 }, 0, 'feature/acme', boxOf)!.build,
    '',
  )
  assert.equal(reportOf([], state, { win: [1, 1], zoom: 1, dpr: 1 }, 0, 'preview', boxOf), undefined)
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
