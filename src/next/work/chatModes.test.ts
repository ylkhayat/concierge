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
    'board',
    'check',
    'description',
    'domain',
    'explain',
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
  assert.match(css, /prefers-reduced-motion[^{]*\{[^]*?\.work-foot,[^]*?transition:\s*none/) // and not at all when motion is not welcome
})

test('the frame stands at the header’s edges: the title, the tabs and the box share --gap at the left and --work-pad at the right', () => {
  assert.match(css, /\.work-head,\s*\.work-switch,\s*\.work-stage,\s*\.work-foot\s*\{\s*--gap:/)
  const padding = (sel: string) => new RegExp(`${sel}\\s*\\{[^}]*padding:\\s*([^;]+);`).exec(css)?.[1]?.trim()
  assert.match(padding('\\.work-head') ?? '', /var\(--work-pad\) 0 var\(--gap\)$/)
  assert.match(padding('\\.work-switch') ?? '', /0 var\(--work-pad\) 0 var\(--gap\)$/)
  assert.match(padding('\\.work-foot') ?? '', /var\(--work-pad\) [^ ]+ var\(--gap\)$/)
})

test('one box in one place: no slide, mode or width moves or resizes the foot', () => {
  assert.doesNotMatch(css, /\.work\[data-slide[^\]]*\][^{]*\.work-foot/)
  assert.doesNotMatch(css, /\.work-foot[^{}]*\{[^}]*translate/)
  assert.doesNotMatch(css, /\.work-foot[^{}]*\{[^}]*\bwidth:/)
  assert.match(css, /\.work-foot\s*\{[^}]*position:\s*relative/) // in the flow, under the stage
})

test('the composer is mounted once, under the whole stage: never inside a slide, a pane or what a pane switch replaces', () => {
  assert.equal(layout.match(/<ChatFrame\b/g)?.length, 1)
  assert.equal(layout.match(/\bbox=\{box\}/g)?.length, 1) // (the one place the page's composer is passed on)
  // the pane layer is the stage's last child, the stage closes, and then comes the frame: it is a sibling of the stage
  assert.match(layout, /<\/section>\s*<\/div>\s*<ChatFrame\b/)
  assert.match(frame, /<footer className="work-foot chat-frame"/)
  assert.doesNotMatch(layout, /pane\s*\?[^:]*box|open\s*&&\s*<ChatFrame/) // not behind a condition on the pane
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
