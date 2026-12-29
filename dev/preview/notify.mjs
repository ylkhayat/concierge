// What the page would notify, for a notice pushed live by the mock (/mock/notice), with the browser's Notification stubbed:
//   node dev/preview/notify.mjs <out file>
// Away (the window is not in front: headless without focus), and in front (focus emulated) on another page, on that very
// item and in the Inbox; with one switch off. Prints title / body / tag, or the toast's words, or nothing.
import { launch } from './chrome.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const out = process.argv[2]
const base = `http://localhost:${process.env.PREVIEW_PORT ?? 5292}`,
  mock = `http://localhost:${process.env.MOCK_PORT ?? 4892}/api`,
  cdp = process.env.CDP_PORT ?? 9392
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'notify-'))}`,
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
  if (m.id && wait4.has(m.id)) {
    wait4.get(m.id)(m.result)
    wait4.delete(m.id)
  }
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    wait4.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const run = async (js) => (await send('Runtime.evaluate', { expression: js, returnByValue: true })).result?.value
await send('Runtime.enable')
await send('Page.enable')
const stub = `(() => { window.__shown = []; class N { static permission = 'granted'; static async requestPermission() { return 'granted' } constructor(t, o) { window.__shown.push({ title: t, body: o?.body, tag: o?.tag, icon: o?.icon ? 'tone icon' : undefined }) } close() {} } window.Notification = N })()`
const lines = []
async function scene(name, { focus, path = '/', prefs = { on: true }, push }) {
  await send('Emulation.setFocusEmulationEnabled', { enabled: !!focus })
  await fetch(`${mock}/health`)
  const s = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('role','developer'); localStorage.setItem('design','next'); localStorage.setItem('notify:prefs', ${JSON.stringify(JSON.stringify(prefs))});\n${stub}`,
  })
  await send('Page.navigate', { url: base + path })
  await sleep(3500)
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier })
  for (const q of push) {
    await fetch(`${mock}/mock/notice?${q}`)
    await sleep(700)
  }
  const shown = JSON.parse(await run('JSON.stringify(window.__shown)')),
    toasts = JSON.parse(
      await run(
        `JSON.stringify([...document.querySelectorAll('[data-sonner-toast]')].map((t) => t.innerText.replace(/\\n+/g, ' | ')))`,
      ),
    )
  const state = JSON.parse(await run('JSON.stringify({ hidden: document.hidden, focused: document.hasFocus() })'))
  lines.push(
    `## ${name}  (tab hidden: ${state.hidden}, window focused: ${state.focused})`,
    ...push.map((q) => `push: ${q}`),
    shown.length ? shown.map((n) => `desktop notification: ${JSON.stringify(n)}`) : 'desktop notification: none',
    toasts.length ? toasts.map((t) => `toast: ${t}`) : 'toast: none',
    '',
  )
}
const waits = 'why=waits&key=pr:acme/app%23102&title=%23102:%20Asks%20you',
  failed = 'why=failed&key=pr:acme/app%23102&title=%23102:%20Revise%20failed'
await scene('window not in front: one waits, one failed', { focus: false, push: [waits, failed] })
await scene('window not in front, only failures', { focus: false, prefs: { waits: false, failed: true }, push: [waits, failed] }) // prettier-ignore
await scene('window not in front, the one switch of before, off', {
  focus: false,
  prefs: { on: false },
  push: [failed],
})
await scene('in front, on Work', { focus: true, path: '/work', push: [waits, failed] })
await scene('in front, on that very item', { focus: true, path: '/review#acme/app%23102', push: [waits, failed] })
await scene('in front, in the Inbox', { focus: true, path: '/inbox', push: [waits, failed] })
await scene('in front, in the Inbox: a run of no work failed', { focus: true, path: '/inbox', push: ['why=failed&key=run:1&title=Plan%20failed'] }) // prettier-ignore
writeFileSync(out, lines.join('\n') + '\n')
chrome.kill()
process.exit(0)
