// No state can be forgotten: the states `pnpm verify:sweep` shows are the cross product of the app's registries
// (matrix.mjs REG, read from the app's source), so a new value is covered the day it is written. What is held here:
// each registry is still read from where the app defines it and is not empty, every value of every axis is in the
// states (a registry that gains a value the states lack fails, by name), the parameters the states are built with are
// still read by the app, and every state has an address of its own.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PATHS } from '../../src/next/shell/route.ts'
import { SLIDES } from '../../src/next/work/slides.ts'
// @ts-expect-error a plain module of the preview's scripts, with no types of its own
import { LEVELS, REG, STATES, THEMES } from './matrix.mjs'
// @ts-expect-error a plain module of the preview's scripts, with no types of its own
import { CASES, caseOf } from './sweep-cases.mjs'

type State = { name: string; path: string; role: string; steps?: object[]; axes: Record<string, string | null> }
const states = STATES as State[]
const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const work = states.filter((s) => s.axes.kind)
const places = states.filter((s) => s.axes.place)

test('every registry is read from the app and holds something', () => {
  for (const [name, v] of Object.entries(REG as Record<string, unknown>)) {
    const values = Array.isArray(v) ? v : Object.values(v as Record<string, string[]>).flat()
    assert.ok(values.length >= 2 || name === 'slides', `the registry ${name} is read (${values.length} values)`)
  }
  assert.deepEqual(REG.places, Object.values(PATHS))
  assert.deepEqual(REG.slides, [...SLIDES])
  assert.deepEqual(LEVELS, ['basic', 'advanced'])
  assert.deepEqual([...THEMES].sort(), ['dark', 'light'])
})

test('the parameters the states are built with are still read by the app', () => {
  for (const [file, param] of [
    ['src/next/work/PrPage.tsx', 'under'],
    ['src/next/work/TicketPage.tsx', 'under'],
    ['src/next/work/PrPage.tsx', 'pane'],
    ['src/next/work/TicketPage.tsx', 'tpane'],
    ['src/next/work/Board.tsx', 'lane'],
    ['src/next/work/useBoardPage.ts', 'page'],
    ['src/next/work/paneFocus.ts', 'panefocus'],
  ])
    assert.match(
      read(file),
      new RegExp(`param\\('${param}'\\)`),
      `${file} no longer reads ?${param}=: the states built with it show nothing`,
    )
  assert.match(
    read('src/next/dock/ChatDock.tsx'),
    /param\('switch'\) === 'open'/,
    'ChatDock.tsx no longer reads ?switch=open',
  )
  assert.match(read('src/next/NextApp.tsx'), /param\('settings'\)/, 'NextApp.tsx no longer reads ?settings=')
})

test('a work page is shown in every combination of what its registries allow', () => {
  for (const kind of ['pr', 'ticket'] as const) {
    const mine = work.filter((s) => s.axes.kind === kind)
    const on = [...REG.slides, ...REG.panes[kind]] as string[]
    for (const what of on) {
      const pane = !(REG.slides as string[]).includes(what)
      for (const under of pane ? (REG.under as string[]) : [what]) {
        const board = under === 'board'
        const pages = !pane && board ? (REG.pages as string[]) : [null]
        for (const [lane, page] of (board ? (REG.lane as string[]) : [null]).flatMap((l) => pages.map((p) => [l, p])))
          for (const focus of REG.focus as string[])
            for (const agents of REG.agents as string[]) {
              const hit = mine.filter(
                (s) =>
                  s.axes.on === what &&
                  s.axes.page === page &&
                  (pane ? s.axes.under === under : true) &&
                  s.axes.lane === lane &&
                  s.axes.focus === focus &&
                  s.axes.agents === agents &&
                  s.axes.findings === 'none',
              )
              assert.equal(
                hit.length,
                1,
                `${kind}: ${what} over ${under}, lane ${lane}, focus ${focus}, agents ${agents}`,
              )
            }
      }
    }
  }
  // (the count, said once so a change of it is seen: 2 slides, 3 pages of the Board, the panes of each kind of page)
  const n = (kind: 'pr' | 'ticket') => {
    const p = REG.panes[kind].length
    return (1 + 2 * REG.pages.length + p + 2 * p) * 4 // activity, each page of the Board with its lane closed and open, a pane over each (the lane too)
  }
  // (and the map of a pull request with the findings of its review under it, its lane closed and open)
  const found = work.filter((s) => s.axes.findings === 'many')
  assert.equal(found.length, 2 * 4)
  assert.ok(found.every((s) => s.axes.kind === 'pr' && s.axes.page === 'map'))
  assert.equal(work.length, n('pr') + n('ticket') + found.length)
})

test('every place, view of Design and page of Settings is shown, with the agents panel closed and open', () => {
  const want = [
    '/',
    ...(REG.places as string[]),
    ...(REG.designViews as string[]).map((v) => (v === 'map' ? '/design' : `/design/${v}`)),
    ...(REG.settings as string[]).map((s) => `/?settings=${s}`),
  ]
  for (const p of want)
    for (const agents of REG.agents as string[])
      assert.ok(
        places.some((s) => s.axes.place === p && s.axes.agents === agents),
        `no state shows ${p} with the agents panel ${agents}`,
      )
})

test('a state has a name and an address of its own, and a role the app knows', () => {
  const twice = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i)
  assert.deepEqual(twice(states.map((s) => s.name)), [])
  assert.deepEqual(twice(states.map((s) => `${s.role} ${s.path} ${JSON.stringify(s.steps ?? '')}`)), [])
  for (const s of states) assert.ok((REG.roles as string[]).includes(s.role), `${s.name}: the role ${s.role}`)
})

test('every kept case of the sweep names a state, a level and a theme that are there (sweep-cases.mjs)', () => {
  assert.ok(CASES.length > 0)
  for (const c of CASES as string[]) assert.equal(c.split(' ').length, 4, `${c}: a state, its sizes, a level, a theme`)
  for (const c of CASES as string[]) assert.doesNotThrow(() => caseOf(c.split(' ')), c)
  assert.throws(() => caseOf(['no.such.state', '1440x900@1']), /no state named no\.such\.state/)
  assert.throws(() => caseOf([states[0].name, 'wide']), /wide is no size/)
})
