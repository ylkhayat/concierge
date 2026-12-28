// The states of the app, generated: every value of every registry the app keeps, crossed. Nobody lists a state here,
// so none can be forgotten (the fault this answers: "Check opened from the Board" was a state nobody had written in
// screens.mjs). `pnpm verify:sweep` (sizes.mjs) loads them; matrix.test.ts holds the registries to the app's source.
//   a work page   kind (pull request, ticket) × what is on screen (a slide, a page of the Board, or a pane of the page's PANES) × where the
//                 pane was opened from (over the Activity, over the Board) × the Board's lane (closed, open: only with
//                 the Board on screen or under the pane) × the pane in focus or not × the agents panel closed or open
//   a place       every other screen: the shell's places, Design's views, the pages of Settings, and the pages a
//                 named capture opens by an id of the mock's (a skill, a plan), each with the agents panel closed and open
//   a press       every named capture with steps (steps.mjs): what a list, a card's notes or a failed button looks like
//   each of them  × Basic and Advanced × dark and light (LEVELS, THEMES: the run crosses or draws them)
// The Details panel is not an axis: it stands from a width (ultra) and the sizes are swept. The item a pane is opened
// on, and what the mock needs to show it, are read off the named capture of that pane in screens.mjs (the hand list
// stays, for captures by name); the kit's gallery is not here: its parts stand in boxes of their own widths.
import { readFileSync } from 'node:fs'
import { PATHS } from '../../src/next/shell/route.ts'
import { PAGE_KINDS } from '../../src/next/work/boardPages.ts'
import { SLIDES } from '../../src/next/work/slides.ts'
import { SCREENS } from './screens.mjs'

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const quoted = (s) => [...s.matchAll(/'([\w-]+)'/g)].map((m) => m[1])
const found = (src, rx, what) => {
  const m = src.match(rx)
  if (!m)
    throw new Error(`${what} is no longer where dev/preview/matrix.mjs reads it: point it at where it is defined now`)
  return m[1]
}
const panesOf = (file) => quoted(found(read(file), /const PANES: Pane\[\] = \[([^\]]*)\]/, `${file} PANES`))

/** The app's registries, each read from where the app defines it. */
export const REG = {
  places: Object.values(PATHS), // shell/route.ts
  slides: [...SLIDES], // work/slides.ts
  pages: [...PAGE_KINDS], // work/boardPages.ts: the pages of the Board
  panes: { pr: panesOf('src/next/work/PrPage.tsx'), ticket: panesOf('src/next/work/TicketPage.tsx') },
  designViews: quoted(found(read('src/modes.ts'), /export type DesignView = ([^\n]+)/, 'DesignView')),
  settings: [
    ...found(read('src/components/Settings.tsx'), /const NAV:[^=]*=\s*\[([\s\S]*?)\n\]\n/, 'Settings NAV').matchAll(
      /\bid: '([\w-]+)'/g,
    ),
  ].map((m) => m[1]),
  levels: quoted(found(read('server/level.ts'), /export type Level = ([^\n]+)/, 'Level')),
  roles: quoted(found(read('src/role.ts'), /export type Role = ([^\n]+)/, 'Role')),
  themes: quoted(found(read('src/lib.ts'), /export type Theme = ([^\n]+)/, 'Theme')).filter((t) => t !== 'system'),
  // what a link can say of a work page (PrPage.tsx / TicketPage.tsx ?under=, Board.tsx ?lane=, paneFocus.ts
  // ?panefocus=, dock/ChatDock.tsx ?switch=): matrix.test.ts fails when one of them is no longer read there
  under: ['activity', 'board'],
  lane: ['closed', 'open'],
  focus: ['on', 'off'],
  agents: ['closed', 'open'],
  findings: ['none', 'many'], // the list under the map of a review (Findings.tsx), on the pull request that has one
}

const KINDS = {
  pr: { path: '/review', param: 'pane' },
  ticket: { path: '/ship', param: 'tpane' },
}
const paramOf = (path, key) => path.match(new RegExp(`[?&]${key}=([^&#]*)`))?.[1]
/** The named capture that opens `what` (a pane or a slide) on a page of this kind: its item, its role and what the
 *  mock is asked for. */
function captureOf(kind, what) {
  const { path, param } = KINDS[kind]
  const line =
    SCREENS.find(([, , p]) => p.startsWith(path) && paramOf(p, param) === what && !paramOf(p, 'under')) ??
    SCREENS.find(
      ([, , p]) => p.startsWith(path) && p.includes('#') && (what === 'activity' ? !paramOf(p, param) : false),
    )
  if (!line) throw new Error(`no named capture opens ${what} on ${path}: add one to dev/preview/screens.mjs`)
  const [, , p, role] = line
  return { item: p.slice(p.indexOf('#')), role, mock: paramOf(p, 'mock') }
}

/** How a page of the Board is opened by its link: a picture is one the mock's agent drew. */
const PAGE_LINK = { map: [], domain: ['page=domain'], picture: ['page=pause-way', 'mock=pictures'] }

// the pull request whose Domain page is written (the others' are being written, a screen of its own)
const PAGE_ITEM = { pr: { domain: '#acme/app%23107' } }
// the pull request whose review left findings, twenty of them: the list and the map share the page
const FOUND_ITEM = { q: 'mock=findings20', item: '#acme/app%23104' }

/** Every state of a work page: { name, path, role, axes }. */
function workStates() {
  const out = []
  for (const kind of Object.keys(KINDS)) {
    const { path, param } = KINDS[kind]
    const onScreen = [
      ...REG.slides.map((s) => ({ what: s, under: [s], pages: s === 'board' ? REG.pages : [null] })),
      ...REG.panes[kind].map((p) => ({ what: p, under: REG.under, pages: [null] })),
    ]
    for (const { what, under, pages } of onScreen)
      for (const [u, page] of under.flatMap((u) => pages.map((p) => [u, p]))) {
        const board = u === 'board'
        for (const lane of board ? REG.lane : ['closed'])
          for (const focus of REG.focus)
            for (const agents of REG.agents) {
              const c = captureOf(kind, what)
              const pane = REG.slides.includes(what) ? null : what
              for (const findings of kind === 'pr' && page === 'map' ? REG.findings : ['none']) {
                const many = findings === 'many'
                const q = [
                  what !== 'activity' && `${param}=${what}`,
                  pane && board && 'under=board',
                  ...(page ? PAGE_LINK[page] : []),
                  lane === 'open' && 'lane=open',
                  `panefocus=${focus}`,
                  agents === 'open' && 'switch=open',
                  many ? FOUND_ITEM.q : c.mock && `mock=${c.mock}`,
                ].filter(Boolean)
                out.push({
                  name: [
                    kind,
                    what,
                    pane ? `on-${u}` : '',
                    page && page !== 'map' ? page : '',
                    many ? 'findings' : '',
                    lane === 'open' ? 'lane' : '',
                    `focus-${focus}`,
                    agents === 'open' ? 'agents' : '',
                  ]
                    .filter(Boolean)
                    .join('.'),
                  path: `${path}?${q.join('&')}${many ? FOUND_ITEM.item : (PAGE_ITEM[kind]?.[page] ?? c.item)}`,
                  role: c.role,
                  axes: {
                    kind,
                    on: what,
                    page,
                    under: pane ? u : null,
                    lane: board ? lane : null,
                    focus,
                    agents,
                    findings,
                  },
                })
              }
            }
      }
  }
  return out
}

/** Every other screen: the places, Design's views, Settings' pages, and what a named capture opens by an id. */
function placeStates() {
  const paths = new Map() // path → role
  paths.set('/', 'developer')
  for (const p of REG.places) paths.set(p, p === PATHS.plans ? 'product' : p === PATHS.design ? 'design' : 'developer')
  for (const v of REG.designViews) paths.set(v === 'map' ? '/design' : `/design/${v}`, 'design')
  for (const s of REG.settings) paths.set(`/?settings=${s}`, 'developer')
  for (const [g, , p, role, steps] of SCREENS)
    if (
      g !== 'kit' &&
      !steps &&
      !Object.values(KINDS).some((k) => p.startsWith(k.path)) &&
      !paramOf(p, 'switch') &&
      !paths.has(p)
    )
      paths.set(p, role)
  const out = []
  for (const [p, role] of paths)
    for (const agents of REG.agents)
      out.push({
        name: ['place', p.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'home', agents === 'open' ? 'agents' : '']
          .filter(Boolean)
          .join('.'),
        path: agents === 'open' ? p.replace(/(#|$)/, `${p.includes('?') ? '&' : '?'}switch=open$1`) : p,
        role,
        axes: { place: p, agents },
      })
  return out
}

/** What only a press opens: a named capture that has steps (steps.mjs), at the sweep's sizes too. */
const pressedStates = () =>
  SCREENS.filter(([, , , , steps]) => steps).map(([, name, path, role, steps]) => ({
    name: `pressed.${name}`,
    path,
    role,
    steps,
    axes: { pressed: name },
  }))

/** The states, each to be shown in every level and theme (LEVELS × THEMES). */
export const STATES = [...workStates(), ...placeStates(), ...pressedStates()]
export const LEVELS = REG.levels
export const THEMES = REG.themes
