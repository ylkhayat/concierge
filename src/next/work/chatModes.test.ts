// The chat frame (ChatFrame.tsx): its modes in one table, the edges it shares with the page's header, and that it is one
// box under the whole stage, never under a pane or a slide (so no tab, mode or pane unmounts or moves it). The repo's tests
// are pure or read sources (node cannot load a .tsx), so the structure is held by reading the sources it is made of.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { MODES, modeOf, offOf, TINTS, type ModeId } from './chatModes.ts'
import { placeOf } from './slides.ts'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const css = read('./work.css'),
  tokens = read('../../design/tokens.css'),
  layout = read('./WorkLayout.tsx'),
  frame = read('./ChatFrame.tsx')
const IDS = Object.keys(MODES) as ModeId[]

test('every mode has a label, a placeholder, a tint that is a token, and a rule that sets it', () => {
  assert.deepEqual(IDS.sort(), [
    'activity',
    'app',
    'board',
    'check',
    'conductor',
    'description',
    'design',
    'domain',
    'explain',
    'plan',
    'stack',
    'ticket',
    'turns',
  ])
  for (const id of IDS) {
    const m = MODES[id]
    assert.equal(m.id, id)
    assert.ok(m.label && m.placeholder, id)
    assert.ok(TINTS.includes(m.tint), `${id}: tint ${m.tint}`)
    assert.ok(tokens.includes(`--tint-${m.tint}:`), `--tint-${m.tint} is not a token (tokens.css)`)
    assert.ok(css.includes(`.chat-frame[data-mode='${id}']`), `no rule sets the tint for data-mode='${id}' (work.css)`)
    assert.ok(
      m.controls.includes('hints') && m.controls.includes('to'),
      `${id}: the keys and where words go are always lit`,
    )
  }
  for (const t of TINTS) assert.ok(tokens.includes(`--tint-${t}:`), t)
})

test('a mode is the pane that is open, else the slide; a pane the table does not know is the stack’s', () => {
  assert.equal(modeOf('activity').id, 'activity')
  assert.equal(modeOf('board').id, 'board')
  assert.equal(modeOf('explain', undefined).id, 'explain')
  assert.equal(modeOf('board', 'check').id, 'check') // (a pane opens over the slide you are on: its mode wins)
  assert.equal(modeOf('activity', 'answer').id, 'stack') // (a stack page's own tabs)
  assert.equal(offOf(MODES.activity), '')
  assert.match(offOf(MODES.explain), /publish/)
})

test('a mode lights controls and leaves the rest dim with their room kept: nothing is display:none per mode', () => {
  const rule = css.slice(css.indexOf(".chat-frame[data-off~='ask']"))
  const body = rule.slice(0, rule.indexOf('}'))
  assert.match(body, /visibility:\s*hidden/)
  assert.doesNotMatch(body, /display:\s*none/)
  assert.match(css, /transition:\s*--tint 200ms/) // the tint moves over 200ms
  assert.match(css, /prefers-reduced-motion[^{]*\{[^]*?\.dock,[^]*?transition:\s*none/) // and not at all when motion is not welcome
})

test('the dock is one box of one width, centred in the main column: the token, never a page’s own measure', () => {
  assert.match(tokens, /--dock-w:\s*[\d.]+rem/) // one token (the box's measure), one for the row's height
  assert.match(tokens, /--dock-h:\s*[\d.]+rem/)
  const rule = (sel: string) => new RegExp(`${sel}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  assert.match(rule('\\.work-foot-in'), /width:\s*min\(100%,\s*var\(--dock-w\)\)/)
  assert.match(rule('\\.work-foot-in'), /margin-inline:\s*auto/)
  assert.match(rule('\\.dock-row'), /height:\s*var\(--dock-h\)/)
  // nothing of the page's header (--gap, --pp) reaches it
  assert.doesNotMatch(rule('\\.dock-row') + rule('\\.dock'), /--gap|--pp|--pa/)
})

test('one box in one place: no slide, mode or width moves or resizes the dock', () => {
  assert.doesNotMatch(css, /\.work\[data-slide[^\]]*\][^{]*\.dock/)
  assert.doesNotMatch(css, /\.dock[^{}]*\{[^}]*\btranslate\(\s*[^v]/) // (only the phone keyboard's lift moves it)
  assert.match(css, /\.dock-row\s*\{[^}]*position:\s*relative/) // in the flow, under the stage
  assert.doesNotMatch(css, /\.work-box\s*\{[^}]*border:[^;]*var\(--tint\)/) // the tint is on focus, not at rest
})

test('the composer is mounted once, in the shell, under the whole stage: never in a page, a slide or a pane', () => {
  assert.doesNotMatch(layout, /<ChatFrame\b/) // the page registers; it does not draw
  assert.equal(layout.match(/useRegisterDock\(/g)?.length, 1)
  assert.equal(layout.match(/\bbox,\s*place:/g)?.length, 1) // (the one place the page's composer is passed on)
  const dock = read('../dock/ChatDock.tsx')
  assert.equal(dock.match(/<ChatFrame\b/g)?.length, 1)
  assert.equal(dock.match(/<NextSteps\b/g)?.length, 1) // (the shell's own face; the pages' composers come in through the context)
  const app = read('../NextApp.tsx')
  assert.equal(app.match(/<ChatDock\b/g)?.length, 1)
  // after the stage (the Caught/Suspense block), inside the main column: never under the route switch
  assert.match(app, /<\/Caught>\s*<\/div>\s*\{\/\*[^]*?\*\/\}\s*<ChatDock\b/)
  assert.match(frame, /<footer\s+className="dock chat-frame"/)
})

test('the hanging sheet is gone for good: its component, its styles and its names', () => {
  assert.equal(existsSync(new URL('./Sheet.tsx', import.meta.url)), false)
  assert.doesNotMatch(layout, /HangSheet|work-sheet|work-scrim|data-sheet/)
  assert.doesNotMatch(css, /\.work-sheet|\.work-scrim|--sheet-top|\.work-pips/)
})

test('the model switcher has one slot, in the header row, Advanced only', () => {
  assert.equal(frame.match(/MODEL_SLOT/g)?.length, 2) // (declared once, used once)
  assert.match(frame, /basic \? null : MODEL_SLOT/)
})

test('a link to a pane (?pane=check, ?tpane=ticket, an old ?tab=) opens that pane over the first slide', () => {
  const PR = ['stack', 'check', 'domain', 'description', 'ticket', 'turns'] as const
  for (const p of PR) assert.deepEqual(placeOf(p, PR, true), { slide: 'activity', pane: p })
  assert.deepEqual(placeOf('check', ['ticket', 'domain'] as const), { slide: 'activity' }) // (a pane this page doesn't have)
  assert.deepEqual(placeOf('domain', ['ticket', 'domain'] as const), { slide: 'activity', pane: 'domain' })
  // the pages read and write them under the same names
  assert.match(read('./PrPage.tsx'), /param\('pane'\) \?\? param\('tab'\)/)
  assert.match(read('./TicketPage.tsx'), /param\('tpane'\) \?\? param\('tab'\)/)
})

test('the plan mode: its words go to the planner, in the stack tint, with the model and publishing unlit', () => {
  const m = MODES.plan
  assert.equal(m.tint, 'stack')
  assert.ok(m.controls.includes('to') && m.controls.includes('hints'))
  assert.match(offOf(m), /publish/)
  assert.match(offOf(m), /model/)
  assert.equal(modeOf('plan').id, 'plan') // (a page may name it as a slide)
})
