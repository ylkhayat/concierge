// What must hold on every screen at every width, asserted (the sweep only captures):
//   node dev/preview/invariants.mjs [groups or screen names, comma separated; default all]
// Needs the preview running (PREVIEW_PORT, default 5199); `pnpm verify:ui` starts one and runs this.
// On each screen of screens.mjs, loaded once and then resized through INV_WIDTHS (default 1920,1440,1100,820,2560: the
// four bands' usual windows, then a very wide one; the first is the width a screen loads at):
//   error    the page threw or logged an error
//   over     the page is wider than its window (px)
//   shift    things moved while it loaded (the browser's layout-shift score, counted from 200ms after the app's last font file is in:
//            the swap from the fallback face re-wraps text by the machine's own fonts, so it differs from one to the next)
//   box      the chat box is not at one place at that width (how many screens have it elsewhere)
//   overlap  one pane or card lies on a part of another (how many pairs). The regions are REGIONS below; two of them
//            count when neither is inside the other, the upper one is drawn on the lower one over more than 4px each
//            way, and the lower one is still seen beside it. A region wholly under another is put away, not overlapped
//            (a pane open over the page covers the Activity and the Board). What is exempt, and why: a popover, a
//            menu, a tip, a dialog and a sheet are not regions (the top layer is over the page on purpose); the
//            Board's lane is inside the Board, so on the Board it is the Board's own, and over anything else it counts
//   clip     words in the page are cut at a side with no ellipsis to say so (how many boxes cut them): the kit's own
//            check (src/dev/stressCheck.ts `cutWords`, the same code the gallery's stress pages run), asked of the page.
//            Not counted: what a scroller cuts, a box whose edge fades (a mask), and the Board's map, which is panned
// What already fails is written in invariants.json and may only get better: a new failure, or a worse one, fails the
// run. INV_UPDATE=1 rewrites that file from this run (after a fix, or to accept one with a reason in the commit).
import { launch } from './chrome.mjs'
import { SCREENS } from './screens.mjs'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const KNOWN = new URL('./invariants.json', import.meta.url).pathname
const want = process.argv[2]?.split(',')
const screens = SCREENS.filter(([g, n]) => !want || want.includes(g) || want.includes(n))
const widths = (process.env.INV_WIDTHS ?? '1920,1440,1100,820,2560').split(',').map(Number)
const base = `http://localhost:${process.env.PREVIEW_PORT ?? 5199}`
const cdp = process.env.CDP_PORT ?? 9336
const H = 1000
const SHIFT_MIN = 0.01 // under this nothing is seen to move, and the score is not the same from one run to the next

if (
  !(await fetch(base)
    .then((r) => r.ok)
    .catch(() => false))
) {
  console.error(`no preview at ${base}: run pnpm verify:ui, or start the mock and vite first`)
  process.exit(1)
}
const chrome = launch(
  process.env.CHROME ??
    (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome'),
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    `--window-size=${widths[0]},${H}`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rd-inv-'))}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let tabs
for (let i = 0; i < 60 && !tabs; i++) {
  await sleep(250)
  tabs = await fetch(`http://127.0.0.1:${cdp}/json`)
    .then((r) => r.json())
    .catch(() => undefined)
}
if (!tabs) {
  console.error('Chrome did not start (CHROME=path to it)')
  process.exit(1)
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
    logs.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 160))
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    logs.push(
      m.params.args
        .map((a) => a.value ?? a.description)
        .join(' ')
        .slice(0, 160),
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
const js = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true }).catch(() => undefined))?.result?.value
await send('Runtime.enable')
await send('Page.enable')

// every page of the app is there in Advanced (Basic sends some to the Inbox); the mock's level is put back after
const config = (body) =>
  fetch(`${base}/api/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {})
const levelWas = (
  await fetch(`${base}/api/level`)
    .then((r) => r.json())
    .catch(() => undefined)
)?.level
await config(JSON.stringify({ level: 'advanced' }))

// settled: the page has drawn, and its shape (how many elements, how wide, where the chat box is) held for half a second
const SHAPE = `(() => { const b = document.querySelector('.work-box')?.getBoundingClientRect(); return document.getElementById('root')?.childElementCount ? [document.querySelectorAll('*').length, document.documentElement.scrollWidth, b ? Math.round(b.x) : -1].join() : '' })()`
const settle = async (least, most) => {
  await sleep(least)
  let last = '',
    same = 0
  for (let t = least; t < most && same < 5; t += 100) {
    const now = await js(SHAPE)
    same = now && now === last ? same + 1 : 0
    last = now
    await sleep(100)
  }
}
const size = (w) =>
  send('Emulation.setDeviceMetricsOverride', { width: w, height: H, deviceScaleFactor: 1, mobile: false })
const PROBE = `(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.width)].join(' w') }; return { box: r('.work-box'), over: document.documentElement.scrollWidth - innerWidth, shift: +(window.__cls ?? 0).toFixed(4) } })()`

// the panes and cards of a page: what `overlap` compares (the header of this file says the rule)
const REGIONS = [
  '.shell-list', // the shell's list column
  '.pattern-area', // a page pattern's list, main and side (kit/Pattern.tsx)
  '.pane', // the older Panes of the same idea
  '.work-read', // a work page: the Activity,
  '.work-canvas', // the Board,
  '.work-lane', // the Board's conversation,
  '.work-panel', // a pane open over them,
  '.work-aside', // and the Details beside them
  '.work-check-list', // Check: the findings and the one that is open
  '.work-check-side',
  '.xb-dock[data-lane]', // the Board's lane: the next-moves panel
  '.work-box', // the chat box
].join(', ')
// (asked in the page. The order things are drawn in is read by hit-testing, so for the one measurement `inert` and
// `pointer-events: none` are lifted, and put back before it returns. A point is a region's when the first element
// under it that is in any region is in that one: a layer over everything, the cursor's, is nobody's)
const LAYOUT = `(async () => {
  const out = { overlap: [], clip: [] }
  const REGIONS = ${JSON.stringify(REGIONS)}
  try {
    const main = document.querySelector('.shell-main')
    if (main) out.clip = (await import('/src/dev/stressCheck.ts')).cutWords(main, '.xb-stage')
  } catch (e) { out.clip = ['the check did not run: ' + e] }
  const name = (e) => e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') ?? '').split(' ')[0]
  const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  const rs = [...document.querySelectorAll(REGIONS)].filter(seen).map((el) => {
    const b = el.getBoundingClientRect()
    return { el, l: Math.max(0, b.left), t: Math.max(0, b.top), r: Math.min(innerWidth, b.right), b: Math.min(innerHeight, b.bottom) }
  }).filter((x) => x.r - x.l > 8 && x.b - x.t > 8)
  const inert = [...document.querySelectorAll('[inert]')]
  const lift = document.createElement('style')
  lift.textContent = '*, *::before, *::after { pointer-events: auto !important }'
  document.head.append(lift)
  for (const e of inert) e.removeAttribute('inert')
  // the uppermost element at a point that is in a region
  const upper = (x, y) => document.elementsFromPoint(x, y).find((e) => e.closest(REGIONS))
  const is = (r, e) => !!e && r.el.contains(e)
  const grid = (l, t, r, b, n) => { const ps = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) ps.push([l + ((r - l) * (i + 0.5)) / n, t + ((b - t) * (j + 0.5)) / n]); return ps }
  const pairs = []
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    const a = rs[i], b = rs[j]
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue
    const l = Math.max(a.l, b.l), t = Math.max(a.t, b.t), r = Math.min(a.r, b.r), bt = Math.min(a.b, b.b)
    if (r - l <= 4 || bt - t <= 4) continue
    const at = grid(l, t, r, bt, 5).map(([x, y]) => upper(x, y))
    for (const [up, low] of [[a, b], [b, a]]) {
      if (!at.some((e) => is(up, e))) continue
      // the lower one is still seen beside the part that is covered: it is overlapped, not put away
      const beside = grid(low.l, low.t, low.r, low.b, 8).filter(([x, y]) => x < l || x > r || y < t || y > bt)
      if (beside.some(([x, y]) => is(low, upper(x, y)))) pairs.push({ up, low, w: Math.round(r - l), h: Math.round(bt - t) })
    }
  }
  lift.remove()
  for (const e of inert) e.setAttribute('inert', '')
  // one line per defect: the innermost region that lies on another, and the outermost it lies on
  const inner = pairs.filter((p) => !pairs.some((q) => q.up.el !== p.up.el && p.up.el.contains(q.up.el)))
  out.overlap = inner.filter((p) => !inner.some((q) => q.up.el === p.up.el && q.low.el !== p.low.el && q.low.el.contains(p.low.el)))
    .map((p) => name(p.up.el) + ' lies on ' + name(p.low.el) + ' (' + p.w + '×' + p.h + ')')
  return out
})()`

// warm the page: the first one from a cold vite compiles for seconds
await send('Page.navigate', { url: base + '/' })
await settle(500, 40000)

const found = {} // key → how bad
const boxes = {} // width → place → the screens with the chat box there
for (const [, name, path, role] of screens) {
  logs = []
  await size(widths[0])
  await send('Page.navigate', { url: 'about:blank' })
  const s = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('role', ${JSON.stringify(role)}); localStorage.setItem('theme', 'dark') } catch {}
window.__sh = []; window.__fontT = 0
try { const f = () => { window.__fontT = performance.now() }; document.fonts.addEventListener('loadingdone', f); document.fonts.ready.then(f) } catch {}
try { Object.defineProperty(window, '__cls', { get: () => window.__sh.reduce((n, e) => n + (e.t > window.__fontT + 200 ? e.v : 0), 0) }) } catch {}
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__sh.push({ t: e.startTime, v: e.value }) }).observe({ type: 'layout-shift', buffered: true }) } catch {}`,
  })
  await send('Page.navigate', { url: base + path })
  await settle(400, 8000)
  const first = await js(PROBE)
  if (first?.shift >= SHIFT_MIN) found[`shift ${name}`] = first.shift
  for (const w of widths) {
    if (w !== widths[0]) {
      await size(w)
      await settle(250, 3000)
    }
    const p = w === widths[0] ? first : await js(PROBE)
    if (!p) {
      found[`error ${name}`] = 1
      logs.push(`no answer at ${w}`)
      continue
    }
    if (p.over > 0) found[`over ${name} @${w}`] = p.over
    const lay = (
      await send('Runtime.evaluate', { expression: LAYOUT, returnByValue: true, awaitPromise: true }).catch(
        () => undefined,
      )
    )?.result?.value
    for (const k of ['overlap', 'clip']) {
      if (!lay?.[k]?.length) continue
      found[`${k} ${name} @${w}`] = lay[k].length
      console.log(`${k} ${name} @${w}: ${lay[k].slice(0, 3).join('; ')}${lay[k].length > 3 ? '; …' : ''}`)
    }
    if (p.box) ((boxes[w] ??= {})[p.box] ??= []).push(name)
  }
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier }).catch(() => {})
  if (logs.length) {
    found[`error ${name}`] = 1
    console.log(`error ${name}: ${[...new Set(logs)].slice(0, 2).join(' | ')}`)
  }
}
// the chat box stands at one place per width: the place most screens have it is the place, the others are counted
for (const [w, by] of Object.entries(boxes)) {
  const places = Object.entries(by).sort((a, b) => b[1].length - a[1].length)
  const off = places.slice(1).flatMap(([, names]) => names)
  if (!off.length) continue
  found[`box @${w}`] = off.length
  console.log(
    `box @${w}: ${places.map(([place, names]) => `x${place} on ${names.length} (${names.slice(0, 4).join(', ')}${names.length > 4 ? ', …' : ''})`).join('; ')}`,
  )
}
await config(JSON.stringify({ level: levelWas ?? 'basic' }))
chrome.kill()

const known = existsSync(KNOWN) ? JSON.parse(readFileSync(KNOWN, 'utf8')) : {}
const worse = (k, v) => !(k in known) || v > known[k] + (k.startsWith('shift') ? SHIFT_MIN : 0)
const bad = Object.entries(found).filter(([k, v]) => worse(k, v))
// a part of the screens was asked for: only their lines of the file are this run's to judge
const mine = (k) => !want || screens.some(([, n]) => k.split(' ')[1] === n) // (a part of the screens can't judge `box`)
const fixed = Object.keys(known).filter((k) => mine(k) && !(k in found))
if (process.env.INV_UPDATE) {
  const keep = Object.fromEntries(Object.entries(known).filter(([k]) => !mine(k)))
  const next = Object.fromEntries(Object.entries({ ...keep, ...found }).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(KNOWN, JSON.stringify(next, null, 2) + '\n')
  console.log(`invariants.json rewritten: ${Object.keys(next).length} known failures`)
  process.exit(0)
}
for (const k of fixed) console.log(`fixed ${k}: take it out of dev/preview/invariants.json (INV_UPDATE=1)`)
for (const [k, v] of bad) console.log(`FAIL ${k}: ${v}${k in known ? ` (was ${known[k]})` : ''}`)
console.log(
  `${screens.length} screens × ${widths.length} widths: ${bad.length} new or worse, ${Object.keys(found).length - bad.length} known, ${fixed.length} fixed`,
)
if (bad.length)
  console.log(
    'over: something is wider than its pane (min-w-0, truncate, or a container query). shift: reserve the place while it loads (Skeleton, a fixed height). box: the page must not place the chat box. overlap: a pane or card lies on a part of another: give each its own grid area, or let the upper one cover the lower one whole. clip: words are cut with no ellipsis: let them wrap, or cut them with `truncate`. error: read the line above.',
  )
process.exit(bad.length ? 1 : 0)
