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
import { PHONE, SCREENS } from './screens.mjs'
import { take } from './steps.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
  for (const [, name, path, role, steps, only] of screens) {
    const files = []
    for (const w of only === 'phone' ? [PHONE[0]] : (only ?? widths)) {
      logs = []
      await send('Emulation.setDeviceMetricsOverride', {
        width: w,
        height: only === 'phone' ? PHONE[1] : H,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await send('Page.navigate', { url: 'about:blank' })
      await sleep(100)
      const s = await send('Page.addScriptToEvaluateOnNewDocument', {
        source: `try { localStorage.setItem('role', ${JSON.stringify(role)}); localStorage.setItem('theme', ${JSON.stringify(theme)}) } catch {}`,
      })
      await send('Page.navigate', { url: base + path })
      await sleep(wait)
      const js = async (expression) =>
        (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).catch(() => undefined))
          ?.result?.value
      for (const f of await take(steps, { send, js, settle: () => sleep(1200) })) logs.push(f.say)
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
