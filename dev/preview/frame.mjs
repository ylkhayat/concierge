// The dock's measures: node dev/preview/frame.mjs [out.json]   (the preview running, PREVIEW_PORT default 5199)
// The dock is the app's one chat box (src/next/dock): ONE row of the shell's grid under the page, ONE box in it, --dock-w wide
// at most, centred in the shell's `dock` area: the room right of the list column, which is there from wide on every page
// (src/next/dock/place.ts `standOf` is the rule; nothing is measured by the app). For each width, on a PR (each of its
// modes), a stack, a ticket, the places with no page box (the lists with nothing open, Agents, Standup) and Plans (a plan,
// a new plan, the list), it takes the dock row's and the box's rects and says: whether the box is the same (x, y, w, h) in
// every state; whether it stands where `standOf` says for the row and its list column; whether the header controls keep
// their rects; whether the agents' row, wherever it is drawn, is one rect clear of the box. CDP_PORT: the port Chrome is
// driven through (default 9335). The exit code is 1 when any of it fails.
import { launch } from './chrome.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { standOf } from '../../src/next/dock/place.ts'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9335
const WIDTHS = (process.env.FRAME_WIDTHS ?? '2576,1920,1440,1100,820,768').split(',').map(Number)
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'frame-'))}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let tabs
for (let i = 0; i < 40 && !tabs; i++) {
  await sleep(250)
  tabs = await fetch(`http://127.0.0.1:${cdp}/json`)
    .then((r) => r.json())
    .catch(() => undefined)
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const wait4 = new Map()
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && wait4.has(m.id)) (wait4.get(m.id)(m.result), wait4.delete(m.id))
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    wait4.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value
await send('Runtime.enable')
await send('Page.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('role','design')` })
const PAGES = [
  ['pr-104', '/review#acme/app%23104', ['activity', 'board', 'explain', 'check']],
  ['pr-107', '/review#acme/app%23107', ['activity', 'board', 'stack']],
  ['ticket-200', '/ship#AC-200', ['activity', 'board', 'ticket']],
  // no page box: the shell's own (it only goes places)
  ['work-list', '/work', [null]],
  ['inbox', '/inbox', [null]],
  ['agents', '/running', [null]],
  ['standup', '/standup', [null]],
  // Plans is a page of the dock like the rest: a plan (the planner's box), a new plan, and the list on its own (the shell's face)
  ['plan-p1', '/plans?plan=p1', [null]],
  ['plan-p2', '/plans?plan=p2', [null]],
  ['plan-new', '/plans?plan=new', [null]],
  ['plans-list', '/plans', [null]],
  // Design: a PR's captures, a map, the components, the tokens: the designer's box, the same box
  ['design-pr', '/design', [null]],
  ['design-map', '/design#repo%3Aacme%2Fweb', [null]],
  ['design-components', '/design/components', [null]],
  ['design-tokens', '/design/tokens', [null]],
]
const measure = `(() => {
  const box = (el) => { const r = el?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10) : null }
  const row = document.querySelector('.dock-row[data-dock]')
  const f = row?.querySelector('.work-box')
  // the row takes the shell's list and main columns (subgrid, whose computed value names no size): the list column's
  // width is read off the shell's own grid, 0 where there is none
  const lead = parseFloat(/list-start\\]\\s*(-?[\\d.]+)px/.exec(getComputedStyle(document.querySelector('.shell')).gridTemplateColumns)?.[1] ?? '0')
  const wt = row?.querySelector('.dock-watch')
  return { frame: box(f), watch: wt && getComputedStyle(wt).display !== 'none' ? box(wt) : null, row: box(row), lead,
    mode: row?.querySelector('.dock')?.dataset.mode, chip: row?.querySelector('.work-mode')?.textContent, owner: row?.dataset.owner,
    nodes: document.querySelectorAll('textarea[data-composer]').length, focused: document.activeElement?.matches('textarea[data-composer]'),
    ctl: Object.fromEntries([...row.querySelectorAll('[data-control]')].filter((e) => e.checkVisibility()).map((e) => [e.dataset.control, box(e)?.slice(0, 3)])) }
})()`
const out = []
let bad = 0
for (const w of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
  const rects = []
  for (const [name, path, modes] of PAGES) {
    await send('Page.navigate', { url: `http://localhost:${port}${path}` })
    await sleep(4500)
    for (const m of modes) {
      if (m)
        await ev(
          `(() => { const t = [...document.querySelectorAll('.work-tabs [role=tab]')].find((t) => t.dataset.pane === ${JSON.stringify(m)} || t.textContent.toLowerCase().startsWith(${JSON.stringify(m)})); t?.click() })()`,
        )
      await sleep(600)
      const r = await ev(measure)
      out.push({ w, name, want: m, ...r })
      rects.push({ name, ...r })
    }
  }
  if (rects.some((r) => !r.frame)) {
    console.log(`${w}px  NO FRAME in ${rects.filter((r) => !r.frame).length} states`)
    bad++
    continue
  }
  const f0 = rects[0].frame
  // (a list with a pane beside it has a wider list column, and the box one place of its own under the pane: shell.css)
  const first = new Map()
  for (const r of rects) if (!first.has(r.lead)) first.set(r.lead, r.frame.join())
  const same = rects.every((r) => r.frame.join() === first.get(r.lead))
  // where place.ts says: centred in the room right of the list column, a gutter off each side, at most --dock-w wide
  const stands = rects.every((r) => {
    const at = standOf(r.row[2], r.lead)
    return Math.abs(r.frame[0] - (r.row[0] + at.x)) <= 0.5 && Math.abs(r.frame[2] - at.w) <= 0.5
  })
  const one = rects.every((r) => r.nodes === 1)
  // a control a mode does not light is hidden, never moved: wherever one shows, it is at the same place
  const seen = {}
  for (const r of rects) for (const [k, v] of Object.entries(r.ctl)) (seen[k] ??= new Set()).add(v.join())
  const ctlSame = Object.values(seen).every((v) => v.size === 1)
  if (!ctlSame)
    console.log(
      '  controls that move:',
      JSON.stringify(
        Object.fromEntries(
          Object.entries(seen)
            .filter(([, v]) => v.size > 1)
            .map(([k, v]) => [k, [...v]]),
        ),
      ),
    )
  const rowSame = rects.every((r) => r.row.join() === rects[0].row.join())
  // the agents' row at the list column's foot: wherever it is drawn it has one left edge and one width, and ends left of
  // the box (over a list that fills the column it is a taller band of the page's ground: its height is the page's)
  const wtRects = rects.map((r) => r.watch).filter(Boolean)
  const watchOk = wtRects.every(
    (r) => r[0] === wtRects[0][0] && r[2] === wtRects[0][2] && r[0] + r[2] <= rects[0].frame[0] + 0.5,
  )
  if (!same || !stands || !one || !ctlSame || !rowSame || !watchOk) bad++
  console.log(
    `${w}px  box ${f0.join(',')}  same in ${rects.length} states: ${same}  row same: ${rowSame}  where place.ts says: ${stands}  one textarea: ${one}  header controls same: ${ctlSame}  agents' row (drawn in ${wtRects.length}) one edge and width, left of the box: ${watchOk}`,
  )
  if (!same) for (const r of rects) console.log('   ', r.name, r.mode, r.frame.join())
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1))
chrome.kill()
process.exit(bad ? 1 : 0)
