// Every screen at every width, in one run and one Chrome:
//   node dev/preview/sweep.mjs <out dir> [group or screen names, comma separated; default all]
// Needs the preview running (PREVIEW_PORT, default 5199). CDP_PORT as in shot.mjs.
// SWEEP_WIDTHS=1920,1440,1100,820   SWEEP_THEMES=dark,light   SWEEP_WAIT=3500 (ms per capture)
// SWEEP_LEVEL=advanced|basic sets the mock's level for the run (localStorage does not: the mock's answer wins) and
// puts back the one it found. The page is warmed first (a cold vite takes ~12s for its first page: that capture used
// to be black). A capture that hangs (30s) or comes back blank counts as failed and the run goes on.
// Writes <name>-<width>-<theme>.png per capture and, with ImageMagick, one sheet per screen and theme:
// sheet-<name>-<theme>.png, the widths side by side. Prints the page errors per capture. Look at the sheets.
import { spawnSync } from 'node:child_process'
import { launch } from './chrome.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const pr = (n) => `/review#acme/app%23${n}`
const SCREENS = [
  // group, name, path, role
  ['shell', 'inbox', '/', 'developer'],
  ['shell', 'inbox-item', '/inbox#AC-200', 'developer'],
  ['shell', 'work', '/work', 'developer'],
  ['work', 'ticket-200', '/ship#AC-200', 'developer'],
  ['work', 'ticket-202', '/ship#AC-202', 'developer'],
  ['work', 'ticket-207', '/ship#AC-207', 'developer'],
  ['work', 'pr-100', pr(100), 'developer'],
  ['work', 'pr-102', pr(102), 'developer'],
  ['work', 'pr-107', pr(107), 'developer'],
  ['work', 'pr-110', pr(110), 'developer'],
  ['work', 'pr-111', pr(111), 'developer'],
  // the work pages' second slide and their Explain sheet, by URL (?pane= on a PR, ?tpane= on a ticket)
  ['work-more', 'ticket-200-board', '/ship?tpane=board#AC-200', 'developer'],
  ['work-more', 'ticket-200-explain', '/ship?tpane=ticket#AC-200', 'developer'],
  ['work-more', 'pr-102-board', '/review?pane=board#acme/app%23102', 'developer'],
  ['work-more', 'pr-102-explain', '/review?pane=explain#acme/app%23102', 'developer'],
  ['work-more', 'pr-107-board', '/review?pane=board#acme/app%23107', 'developer'],
  ['work-more', 'pr-110-board', '/review?pane=board#acme/app%23110', 'developer'], // a run at work: the pointer's working state
  ['work-more', 'pr-107-explain', '/review?pane=explain#acme/app%23107', 'developer'],
  ['work-more', 'pr-111-board', '/review?pane=board#acme/app%23111', 'developer'],
  ['work-more', 'pr-111-explain', '/review?pane=explain#acme/app%23111', 'developer'],
  // the chat frame in every mode (one box, same place and size; only its tint, label and controls change): the panes of the same page
  ['frame', 'pr-104-activity', '/review#acme/app%23104', 'developer'],
  ['frame', 'pr-104-check', '/review?pane=check#acme/app%23104', 'developer'],
  ['frame', 'pr-107-activity', '/review#acme/app%23107', 'developer'],
  ['frame', 'pr-107-stack', '/review?pane=stack#acme/app%23107', 'developer'],
  ['frame', 'pr-107-domain', '/review?pane=domain#acme/app%23107', 'product'],
  ['frame', 'pr-107-description', '/review?pane=description#acme/app%23107', 'developer'],
  ['frame', 'pr-104-explain', '/review?pane=explain#acme/app%23104', 'developer'],
  ['frame', 'ticket-200-ticket-pane', '/ship?tpane=ticket#AC-200', 'developer'],
  ['frame', 'ticket-200-domain', '/ship?tpane=domain#AC-200', 'product'],
  // the picture of Intent and Understanding beside the Board, in each state (Pair.tsx; the mock's cards by PR number)
  ...[
    [105, 'agent'],
    [112, 'rich'],
    [113, 'small'],
    [114, 'intent-only'],
    [115, 'understanding-only'],
    [102, 'writing'],
    [103, 'stale'],
    [104, 'failed'],
    [107, 'failed-kept'],
    [101, 'none'],
  ].map(([n, what]) => ['pair', `pair-${what}`, `/review?pane=board#acme/app%23${n}`, 'developer']),
  ['views', 'agents', '/running', 'developer'],
  ['views', 'agents-open', '/running#acme%2Fweb%236001', 'developer'],
  ['views', 'agents-many', '/running?mock=many', 'developer'], // the mock answers ~25 runs on ~20 worktrees to a page opened with ?mock=many
  ['views', 'standup', '/standup', 'developer'],
  ['views', 'skills', '/skills', 'developer'],
  ['views', 'codebase', '/codebase', 'developer'],
  ['views', 'plans', '/plans', 'product'],
  ['views', 'design', '/design', 'design'],
  // Plans, screen by screen (the mock's plans by id)
  ...['p1', 'p2', 'p3', 'i1', 'new', 'idea', 'map'].map((p) => ['plans', `plans-${p}`, `/plans?plan=${p}`, 'product']),
  // the kit's gallery, a section per capture (src/dev/NextKit.tsx)
  ...['tokens', 'button', 'choice', 'small', 'rows', 'states', 'head', 'frame'].map((s) => [
    'kit',
    `kit-${s}`,
    `/?gallery=kit&only=${s}`,
    'developer',
  ]),
]

const [out, pick] = process.argv.slice(2)
if (!out) {
  console.error('usage: node dev/preview/sweep.mjs <out dir> [groups or names]')
  process.exit(1)
}
mkdirSync(out, { recursive: true })
const want = pick ? pick.split(',') : undefined
const screens = SCREENS.filter(([g, n]) => !want || want.includes(g) || want.includes(n))
const widths = (process.env.SWEEP_WIDTHS ?? '1920,1440,1100,820').split(',').map(Number)
const themes = (process.env.SWEEP_THEMES ?? 'dark').split(',')
const wait = Number(process.env.SWEEP_WAIT) || 3500
const base = `http://localhost:${process.env.PREVIEW_PORT ?? 5199}`
const cdp = process.env.CDP_PORT ?? 9333
const H = 1000

if (
  !(await fetch(base)
    .then((r) => r.ok)
    .catch(() => false))
) {
  console.error(`no preview at ${base}: start the mock and vite first`)
  process.exit(1)
}
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=1920,${H}`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rd-sweep-'))}`,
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
let id = 0,
  logs = []
const wait4 = new Map()
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && wait4.has(m.id)) {
    wait4.get(m.id)(m.result)
    wait4.delete(m.id)
  } else if (m.method === 'Runtime.exceptionThrown')
    logs.push('EXC ' + m.params.exceptionDetails.exception?.description?.slice(0, 200))
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    logs.push(
      'ERR ' +
        m.params.args
          .map((a) => a.value ?? a.description)
          .join(' ')
          .slice(0, 200),
    )
})
const send = (method, params = {}) =>
  new Promise((r, no) => {
    const i = ++id
    const t = setTimeout(() => {
      wait4.delete(i)
      no(new Error(`${method} did not answer in 30s`))
    }, 30000)
    wait4.set(i, (v) => {
      clearTimeout(t)
      r(v)
    })
    ws.send(JSON.stringify({ id: i, method, params }))
  })
await send('Runtime.enable')
await send('Page.enable')

// the mock's level for this run, and the one to put back
const level = process.env.SWEEP_LEVEL
const config = (body) =>
  fetch(`${base}/api/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    .then((r) => r.json())
    .catch(() => undefined)
const levelWas = level
  ? (
      await fetch(`${base}/api/level`)
        .then((r) => r.json())
        .catch(() => undefined)
    )?.level
  : undefined
if (level) await config(JSON.stringify({ level }))
// warm the page: the first one from a cold vite compiles for seconds, and its capture came out black
await send('Page.navigate', { url: base + '/' })
for (let i = 0; i < 60; i++) {
  await sleep(500)
  const r = await send('Runtime.evaluate', {
    expression: 'document.getElementById("root")?.childElementCount > 0',
    returnByValue: true,
  }).catch(() => undefined)
  if (r?.result?.value) break
}

const probes = []
let bad = 0,
  broken = 0 // captures that hung or came back blank: the run fails on these
for (const theme of themes)
  for (const [, name, path, role] of screens) {
    const files = []
    for (const w of widths) {
      logs = []
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: H, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: 'about:blank' })
      await sleep(100)
      const s = await send('Page.addScriptToEvaluateOnNewDocument', {
        source: `try { localStorage.setItem('role', ${JSON.stringify(role)}); localStorage.setItem('theme', ${JSON.stringify(theme)}) } catch {}`,
      })
      await send('Page.navigate', { url: base + path })
      await sleep(wait)
      const shot = await send('Page.captureScreenshot', { format: 'png' }).catch((e) => {
        logs.push('HUNG ' + e.message)
      })
      // SWEEP_PROBE: where the chat box is on every screen, and whether the page is wider than its window (boxes.json)
      if (process.env.SWEEP_PROBE) {
        const pr = await send('Runtime.evaluate', {
          returnByValue: true,
          expression: `(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }; return { box: r('.work-box'), strip: r('.desk-strip'), over: document.documentElement.scrollWidth - innerWidth, scrollY: document.documentElement.scrollHeight - innerHeight } })()`,
        }).catch(() => undefined)
        probes.push({ name, w, theme, ...(pr?.result?.value ?? {}) })
      }
      const f = join(out, `${name}-${w}-${theme}.png`)
      const png = Buffer.from(shot?.data ?? '', 'base64')
      // a real screen is hundreds of KB; a blank frame a few
      if (png.length < 8000) logs.push(`BLANK capture (${png.length} bytes)`)
      if (png.length) {
        writeFileSync(f, png)
        files.push(f)
      }
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier }).catch(() => {})
      if (logs.some((l) => /^(HUNG|BLANK)/.test(l))) broken++
      if (logs.length) {
        bad++
        console.log(`${name} ${w} ${theme}: ${[...new Set(logs)].slice(0, 3).join(' | ')}`)
      }
    }
    // the widths side by side at one height, a gap between them
    const sheet = join(out, `sheet-${name}-${theme}.png`)
    const r = spawnSync('magick', [
      ...files.flatMap((f) => ['(', f, '-resize', 'x640', '-bordercolor', '#444', '-border', '4', ')']),
      '+append',
      sheet,
    ])
    console.log(r.status === 0 ? `sheet ${sheet}` : `captured ${name} ${theme} (no sheet: ImageMagick missing)`)
  }
if (level && levelWas) await config(JSON.stringify({ level: levelWas }))
console.log(bad ? `${bad} captures had page errors` : 'no page errors')
chrome.kill()
if (process.env.SWEEP_PROBE) writeFileSync(join(out, 'boxes.json'), JSON.stringify(probes))
process.exit(broken ? 1 : 0)
