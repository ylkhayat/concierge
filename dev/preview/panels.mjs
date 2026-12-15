// The rail's two panels, in the states worth looking at, at the widths and themes given, one Chrome:
//   node dev/preview/panels.mjs <out dir>
// Needs the mock (MOCK_ALERTS=1 MOCK_STATUS=good, ports MOCK_PORT) and the preview (PREVIEW_PORT, CDP_PORT as in shot.mjs).
// PANELS_WIDTHS=1440,820  PANELS_THEMES=dark,light. Writes <state>-<width>-<theme>.png; prints the page errors and, for each
// panel, its box, whether it scrolls and (Notification stubbed) what would be shown.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const out = process.argv[2]
mkdirSync(out, { recursive: true })
const widths = (process.env.PANELS_WIDTHS ?? '1440,820').split(',').map(Number),
  themes = (process.env.PANELS_THEMES ?? 'dark,light').split(',')
const base = `http://localhost:${process.env.PREVIEW_PORT ?? 5292}`,
  mock = `http://localhost:${process.env.MOCK_PORT ?? 4892}/api`,
  cdp = process.env.CDP_PORT ?? 9392,
  H = 900
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=1920,${H}`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'panels-'))}`,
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
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    wait4.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
await send('Runtime.enable')
await send('Page.enable')
const run = async (js) =>
  (await send('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true })).result?.value
// a stub of the browser's Notification, with the permission it should have; what is shown lands in window.__shown
const stub = (perm) =>
  `(() => { const shown = (window.__shown = []); class N { static permission = ${JSON.stringify(perm)}; static async requestPermission() { N.permission = 'granted'; return 'granted' } constructor(t, o) { shown.push({ title: t, body: o?.body, tag: o?.tag }) } close() {} } window.Notification = N })()`
const click = (sel, text) =>
  run(
    `(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => !${JSON.stringify(text ?? '')} || x.textContent.trim().startsWith(${JSON.stringify(text ?? '')})); if (!e) return 'no ' + ${JSON.stringify(sel + ' ' + (text ?? ''))}; e.click(); return 'ok' })()`,
  )
const shot = async (name, w, theme) => {
  const s = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(out, `${name}-${w}-${theme}.png`), Buffer.from(s.data, 'base64'))
}
const box = (sel) =>
  run(
    `(() => { const p = document.querySelector(${JSON.stringify(sel)}); if (!p || !p.matches(':popover-open')) return 'closed'; const r = p.getBoundingClientRect(); const l = p.querySelector('.overflow-y-auto'); return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), listScrolls: l ? l.scrollHeight > l.clientHeight + 1 : null, panelScrolls: p.scrollHeight > p.clientHeight + 1 }) })()`,
  )
const ALERTS = '[role=dialog][aria-label=Alerts]',
  STATUS = '[role=dialog][aria-label=Status]'
const open = async (label) => {
  await click(`button[aria-label=${label}]`)
  await sleep(500)
}
async function load(w, theme, perm = 'default', prefs) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: H, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: 'about:blank' })
  await sleep(100)
  const s = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('role', 'developer'); localStorage.setItem('design', 'next'); localStorage.setItem('theme', ${JSON.stringify(theme)}); ${prefs ? `localStorage.setItem('notify:prefs', ${JSON.stringify(JSON.stringify(prefs))});` : ''} } catch {}\n${stub(perm)}`,
  })
  await send('Page.navigate', { url: base + '/' })
  await sleep(3500)
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier })
}
for (const theme of themes)
  for (const w of widths) {
    logs = []
    await fetch(`${mock}/mock/status?state=good`)
    await fetch(`${mock}/mock/reset-alerts`)
    // inbox, for the comparison
    await load(w, theme)
    await shot('inbox', w, theme)
    await open('Alerts')
    await shot('alerts-needs', w, theme)
    console.log(`alerts-needs ${w} ${theme}`, await box(ALERTS))
    await click(`${ALERTS} [role=tab]`, 'All')
    await sleep(300)
    await shot('alerts-all', w, theme)
    await click(`${ALERTS} [role=group] button[aria-expanded]`)
    await sleep(300)
    await shot('alerts-group', w, theme)
    await click('button[aria-label="Alert settings"]')
    await sleep(400)
    await shot('alerts-menu', w, theme)
    await run(`document.querySelector('.menu-pop:popover-open')?.hidePopover()`)
    await click(`${ALERTS} button`, 'Notify me')
    await sleep(500)
    await shot('alerts-switch-on', w, theme) // the stub grants it
    await click('button[aria-label="Alert settings"]')
    await sleep(300)
    await click('button[role=menuitem]', 'Mark all seen')
    await sleep(600)
    await run(`document.querySelectorAll('.menu-pop:popover-open').forEach((m) => m.hidePopover())`)
    await click(`${ALERTS} [role=tab]`, 'Needs you')
    await sleep(300)
    await shot('alerts-empty', w, theme)
    // the switch in its other states: off (default), blocked
    await fetch(`${mock}/mock/reset-alerts`)
    await load(w, theme, 'denied')
    await open('Alerts')
    await shot('alerts-switch-blocked', w, theme)
    await load(w, theme, 'default')
    await open('Alerts')
    await shot('alerts-switch-off', w, theme)
    // status: all good, then degraded (a machine down, the budget near its cap)
    await load(w, theme)
    await open('Status')
    await shot('status-good', w, theme)
    console.log(`status-good ${w} ${theme}`, await box(STATUS))
    await fetch(`${mock}/mock/status?state=degraded`)
    await load(w, theme)
    await open('Status')
    await shot('status-degraded', w, theme)
    console.log(`status-degraded ${w} ${theme}`, await box(STATUS))
    console.log(logs.length ? `errors: ${[...new Set(logs)].join(' | ')}` : 'no page errors')
  }
await fetch(`${mock}/mock/status?state=good`)
chrome.kill()
process.exit(0)
