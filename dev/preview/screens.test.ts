// No page can be forgotten: every place the app can show has a line in screens.mjs, so the sweep captures it and
// `pnpm verify:ui` asserts on it. The places are read from where the app defines them (the route table, the work
// pages' panes, the Settings pages' list, the Skills page's links, the kit gallery's sections): a new one with no
// screen fails here, by name. A screen is a line of screens.mjs: [group, name, path, role].
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { STATE_IDS, stateOfPr, type PrFacts } from '../../shared/workState.ts'
import { PATHS } from '../../src/next/shell/route.ts'
import { SLIDES } from '../../src/next/work/slides.ts'
// @ts-expect-error a plain module of the preview's scripts, with no types of its own
import { SCREENS } from './screens.mjs'
// @ts-expect-error a plain module of the preview's scripts, with no types of its own
import { REG } from './matrix.mjs'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const paths = (SCREENS as [string, string, string, string][]).map(([, , path]) => path)
const names = (SCREENS as [string, string, string, string][]).map(([, name]) => name)
/** The path of an address, without what it opens (`?…`, `#…`). */
const place = (p: string) => p.replace(/[?#].*$/, '')
const has = (p: string, key: string, value: string) => new RegExp(`[?&]${key}=${value}(?:[&#]|$)`).test(p)
/** Every quoted name in a piece of source: 'a' | 'b', ['a', 'b']. */
const quoted = (s: string) => [...s.matchAll(/'([\w-]+)'/g)].map((m) => m[1])
const found = (src: string, rx: RegExp, what: string) => {
  const m = src.match(rx)
  assert.ok(m, `${what} is no longer where this test reads it: point the test at where it is defined now`)
  return m[1]
}
const missing = (what: string, want: string[], ok: (w: string) => boolean, line: (w: string) => string) => {
  const none = want.filter((w) => !ok(w))
  assert.deepEqual(
    none,
    [],
    `${what} with no screen: ${none.join(', ')}. Add to dev/preview/screens.mjs, e.g. ${none.map(line).join(' ')}`,
  )
}

test('a screen is named once', () => {
  const twice = names.filter((n, i) => names.indexOf(n) !== i)
  assert.deepEqual(twice, [], `screens named twice in screens.mjs: ${twice.join(', ')}`)
})

test('every state of a piece of work is on a screen, its page open (shared/workState.ts)', async () => {
  process.env.MOCK_LIST = '12' // the preview's lists are made when they are read
  // @ts-expect-error a plain module of the preview's scripts, with no types of its own
  const { statePrs } = (await import('./mock/states.mjs')) as { statePrs: (PrFacts & { number: number })[] }
  const opened = (n: number) => paths.some((p) => has(p, 'mock', 'states') && p.endsWith(`%23${n}`))
  const shown = new Set(statePrs.filter((p) => opened(p.number)).map((p) => stateOfPr(p).state))
  missing(
    'states',
    [...STATE_IDS],
    (s) => shown.has(s as never),
    (s) => `a PR of mock/states.mjs that reads as ${s}`,
  )
})

test('every place of the shell has a screen (shell/route.ts PATHS)', () => {
  missing(
    'places',
    Object.values(PATHS),
    (p) => paths.some((s) => place(s) === p),
    (p) => `['views', '${p.slice(1)}', '${p}', 'developer'],`,
  )
  assert.ok(paths.includes('/'), 'the address "/" (home) has no screen')
})

test('every place has a screen with nothing in it (matrix.mjs REG, ?mock=empty)', () => {
  missing(
    'empty places',
    REG.places as string[],
    (p) => paths.some((s) => place(s) === p && has(s, 'mock', 'empty')),
    (p) => `['empty', 'empty-${p.slice(1)}', '${p}?mock=empty', 'developer'],`,
  )
})

test('both kinds of work have a screen (/review a pull request, /ship a ticket)', () => {
  for (const p of ['/review', '/ship'])
    assert.ok(
      paths.some((s) => place(s) === p && s.includes('#')),
      `no screen opens an item under ${p}`,
    )
})

test("every view of Design has a screen (modes.ts DesignView: 'map' is /design, the others /design/<view>)", () => {
  const views = quoted(found(read('src/modes.ts'), /export type DesignView = ([^\n]+)/, 'DesignView'))
  assert.ok(views.length >= 2, 'DesignView lists its views')
  missing(
    'views of Design',
    views,
    (v) => paths.some((s) => place(s) === (v === 'map' ? '/design' : `/design/${v}`)),
    (v) => `['views', 'design-${v}', '/design/${v}', 'design'],`,
  )
})

test("every slide and pane of a pull request's page has a screen (work/PrPage.tsx PANES, work/slides.ts: ?pane=)", () => {
  const panes = quoted(found(read('src/next/work/PrPage.tsx'), /const PANES: Pane\[\] = \[([^\]]*)\]/, 'PrPage PANES'))
  assert.ok(panes.length > 0, 'PrPage lists its panes')
  missing(
    "panes of a pull request's page",
    [...SLIDES.filter((s) => s !== 'activity'), ...panes],
    (v) => paths.some((s) => place(s) === '/review' && has(s, 'pane', v)),
    (v) => `['work-more', 'pr-107-${v}', '/review?pane=${v}#acme/app%23107', 'developer'],`,
  )
})

test("every slide and pane of a ticket's page has a screen (work/TicketPage.tsx PANES: ?tpane=)", () => {
  const panes = quoted(
    found(read('src/next/work/TicketPage.tsx'), /const PANES: Pane\[\] = \[([^\]]*)\]/, 'TicketPage PANES'),
  )
  assert.ok(panes.length > 0, 'TicketPage lists its panes')
  missing(
    "panes of a ticket's page",
    [...SLIDES.filter((s) => s !== 'activity'), ...panes],
    (v) => paths.some((s) => place(s) === '/ship' && has(s, 'tpane', v)),
    (v) => `['work-more', 'ticket-200-${v}', '/ship?tpane=${v}#AC-200', 'developer'],`,
  )
})

test('every page of Settings has a screen (components/Settings.tsx NAV: ?settings=)', () => {
  const nav = found(read('src/components/Settings.tsx'), /const NAV:[^=]*=\s*\[([\s\S]*?)\n\]\n/, 'Settings NAV')
  const pages = [...nav.matchAll(/\bid: '([\w-]+)'/g)].map((m) => m[1])
  assert.ok(pages.length > 0, 'Settings lists its pages')
  missing(
    'pages of Settings',
    pages,
    (v) => paths.some((s) => has(s, 'settings', v)),
    (v) => `['settings', 'set-${v}', '/?settings=${v}', 'developer'],`,
  )
})

test('every page Skills opens by its link has a screen (components/SkillsWorkspace.tsx: ?skill=, ?change=)', () => {
  const links = [
    ...new Set([...read('src/components/SkillsWorkspace.tsx').matchAll(/\bparam\('([\w-]+)'\)/g)].map((m) => m[1])),
  ]
  missing(
    'pages of Skills',
    links,
    (k) => paths.some((s) => place(s) === PATHS.skills && new RegExp(`[?&]${k}=`).test(s)),
    (k) => `['views', 'skills-${k}', '/skills?${k}=<one of the mock's>', 'developer'],`,
  )
})

test("every section of the kit's gallery has a screen (dev/NextKit.tsx, dev/KitStress.tsx: ?gallery=kit&only=)", () => {
  const kit = read('src/dev/NextKit.tsx')
  const sections = [
    ...[...kit.matchAll(/<Part\s+id="([\w-]+)"/g)].map((m) => m[1]),
    ...[...kit.matchAll(/<section id="([\w-]+)"/g)].map((m) => m[1]),
    ...[...read('src/dev/KitStress.tsx').matchAll(/\bid: '(stress-[\w-]+)'/g)].map((m) => m[1]),
  ]
  assert.ok(sections.length > 14, "the gallery's sections are read")
  missing(
    "sections of the kit's gallery",
    sections,
    (v) => paths.some((s) => has(s, 'gallery', 'kit') && has(s, 'only', v)),
    (v) => `'${v}', (in the list of kit sections)`,
  )
  // and no screen asks for a section that is not there (it would capture an empty page and assert on nothing)
  const asked = paths.filter((s) => has(s, 'gallery', 'kit')).map((s) => s.match(/[?&]only=([\w-]+)/)?.[1] ?? '')
  const gone = asked.filter((a) => !sections.includes(a))
  assert.deepEqual(gone, [], `screens of kit sections that do not exist: ${gone.join(', ')}`)
})

test('every group of screens is checked by exactly one job of CI (check.yml, the matrix of `ui`)', () => {
  const list = found(read('.github/workflows/check.yml'), /\n +groups:\n((?: +- [\w,-]+\n)+)/, 'the matrix of `ui`')
  const jobs = [...list.matchAll(/- ([\w,-]+)/g)].map((m) => m[1].split(','))
  const groups = (SCREENS as [string][]).map(([group]) => group)
  assert.deepEqual(jobs.flat().sort(), [...new Set(groups)].sort(), 'the groups of the matrix are those of screens.mjs')
  // a screen takes up to ten seconds there: 60 of them are half of the job's 20 minutes
  for (const job of jobs) {
    const screens = groups.filter((g) => job.includes(g)).length
    assert.ok(
      screens <= 60,
      `${job.join(',')} has ${screens} screens, more than one job's 60: give the matrix an entry`,
    )
  }
})
