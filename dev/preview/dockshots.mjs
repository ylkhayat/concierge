// Screenshots of the dock in its states (Activity, Board, Check, a ticket, the slash list, the "Moved to" note) at each width and
// theme: node dev/preview/dockshots.mjs <out dir>   (DOCK_WIDTHS=2576,1920,1440,820  DOCK_THEMES=dark,light)
// (the behaviour checks are in dock.mjs.) The dock's behaviour, driven through real key events: node dev/preview/dock.mjs   (the preview running with the mock:
// MOCK_LIST=12, PREVIEW_PORT default 5199; CDP_PORT default 9336). It checks, and exits 1 when one fails:
//  - the box is the same DOM node across pages, tabs and modes, there is one of it, and it has the focus after each move
//  - a hand-over between kept-alive pages (Open.tsx, Activity) is one step: at most one registrant at any time, and the box
//    never shows the shell's own face between two pages
//  - drafts are per target (typed on PR 104, intact after 107 and back)
//  - shortcuts win over type-to-focus (j does not type), any other key types, c focuses
//  - slash navigation ("/board", "/pr 107", "/ticket AC-200") and the router's words ("open the board", "show me PR 104")
//    move without sending anything to the agent, say "Moved to …" in the status slot and Esc/Back returns
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9336
const W = +(process.env.DOCK_W ?? 1440)
const SHOTS = process.argv[2]
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dock-'))}`,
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
const errors = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && wait4.has(m.id)) (wait4.get(m.id)(m.result), wait4.delete(m.id))
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? 'error')
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    wait4.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const ev = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))?.result?.value
await send('Runtime.enable')
await send('Page.enable')
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role','developer'); localStorage.setItem('theme', ${JSON.stringify(process.env.DOCK_THEME ?? 'dark')})`,
})
const key = async (k, o = {}) => {
  const text = k.length === 1 ? k : undefined
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: k,
    code: o.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
    text,
    windowsVirtualKeyCode: o.vk ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0),
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: k,
    code: o.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
  })
}
const type = async (s) => {
  for (const c of s) await key(c, c === ' ' ? { code: 'Space', vk: 32 } : {})
}
const enter = () => key('Enter', { code: 'Enter', vk: 13 })
const esc = () => key('Escape', { code: 'Escape', vk: 27 })
const state = () =>
  ev(`(() => { const t = document.querySelector('textarea[data-composer]'); const r = document.querySelector('.dock-row'); const d = window.__dock ?? {}
  return { value: t?.value, focused: document.activeElement === t, same: window.__ta ? window.__ta === t : null, n: document.querySelectorAll('textarea[data-composer]').length,
   owner: r?.dataset.owner, mode: r?.querySelector('.dock')?.dataset.mode, chip: r?.querySelector('.work-mode')?.textContent, note: r?.querySelector('.work-note')?.textContent ?? '',
   max: d.max, fallback: d.fallback, renders: d.renders, hash: decodeURIComponent(location.hash), replies: performance.getEntriesByType('resource').filter((e) => /\\/(reply|steer|lane)/.test(e.name)).length } })()`)
const shot = async (name) => {
  if (!SHOTS) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.data, 'base64'))
}
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const go = async (path) => {
  await send('Page.navigate', { url: `http://localhost:${port}${path}` })
  await sleep(5500)
}

const widths = (process.env.DOCK_WIDTHS ?? '2576,1920,1440,820').split(',').map(Number)
const themes = (process.env.DOCK_THEMES ?? 'dark,light').split(',')
const tab = (name) =>
  ev(
    `[...document.querySelectorAll('.work-slides [role=tab]')].find((t) => t.textContent.toLowerCase().startsWith(${JSON.stringify(name)}))?.click()`,
  )
const say = async (t) => {
  await ev(
    `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(t)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
  await sleep(250)
}
for (const theme of themes)
  for (const w of widths) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
    const name = (n) => `${n}-${w}-${theme}`
    const sid = (
      await send('Page.addScriptToEvaluateOnNewDocument', {
        source: `localStorage.setItem('theme', ${JSON.stringify(theme)})`,
      })
    ).identifier
    await go('/review?design=next#acme/app%23104')
    await shot(name('activity'))
    await tab('board')
    await sleep(900)
    await shot(name('board'))
    await tab('check')
    await sleep(900)
    await shot(name('check'))
    await tab('activity')
    await sleep(700)
    await say('/')
    await sleep(400)
    await shot(name('slash'))
    await say('')
    await say('open the board')
    await enter()
    await sleep(500)
    await shot(name('moved'))
    await esc()
    await sleep(500)
    await go('/ship?design=next#AC-200')
    await shot(name('ticket'))
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: sid })
  }
console.log(errors.length ? errors.slice(0, 3) : 'no errors')
chrome.kill()
process.exit(0)
