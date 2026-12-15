// What the page would notify, for an alert pushed live by the mock (/mock/alert), with the browser's Notification stubbed:
//   node dev/preview/notify.mjs <out file>
// Away (the window is not in front: headless without focus) and in front (focus emulated) on another item, and in front
// on that very item; with a category off; with a bookmarked update. Prints title / body / tag, or the toast's words, or nothing.
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const out = process.argv[2]
const base = `http://localhost:${process.env.PREVIEW_PORT ?? 5292}`,
  mock = `http://localhost:${process.env.MOCK_PORT ?? 4892}/api`,
  cdp = process.env.CDP_PORT ?? 9392
const chrome = spawn(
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
  await fetch(`${mock}/mock/reset-alerts`)
  const s = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('role','developer'); localStorage.setItem('design','next'); localStorage.setItem('notify:prefs', ${JSON.stringify(JSON.stringify(prefs))});\n${stub}`,
  })
  await send('Page.navigate', { url: base + path })
  await sleep(3500)
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier })
  for (const q of push) {
    await fetch(`${mock}/mock/alert?${q}`)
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
const red = 'pr=6100&action=ci-red&tone=warn&kind=ci&who=CI&detail=unit,%20e2e&needs=1'
await scene('window not in front: CI turns red', { focus: false, push: [red] })
await scene('window not in front: a run starts (not an end)', {
  focus: false,
  push: ['pr=6101&action=run-started&who=Review'],
})
await scene('window not in front: a job fails, an agent asks you', {
  focus: false,
  push: [
    'pr=6102&action=job-failed&tone=warn&kind=job&who=pnpm%20test:e2e&detail=exit%20code%201&needs=1',
    'pr=6103&action=asks-you&tone=you&who=Revise&detail=keep%20the%20paused%20seat%3F&needs=1',
  ],
})
await scene('in front, on another item: a review arrives', {
  focus: true,
  path: '/',
  push: [
    'pr=6104&action=review-posted&tone=info&kind=person&who=martin&detail=asked%20for%20changes&title=fix(billing):%20paused%20seat',
  ],
})
await scene('in front, on that very item (#102): its run finishes', {
  focus: true,
  path: '/review#acme/app%23102',
  push: ['pr=102&action=run-finished&tone=ok&who=Review'],
})
const green = 'pr=6100&action=ci-green&tone=ok&kind=ci&who=CI',
  noCi = { on: true, cats: { needs: true, reviews: true, runs: true, ci: false, machines: true } }
await scene('window not in front, "CI" category off: CI turns green', { focus: false, prefs: noCi, push: [green] })
await scene('window not in front, "CI" off: CI turns red (it needs you, "Needs me" is on)', {
  focus: false,
  prefs: noCi,
  push: [red],
})
await scene('window not in front, "CI" off, but the item is bookmarked: CI turns green', {
  focus: false,
  prefs: noCi,
  push: [green + '&pin=1'],
})
await scene('window not in front, switch off', { focus: false, prefs: { on: false }, push: [red] })
writeFileSync(out, lines.join('\n') + '\n')
chrome.kill()
process.exit(0)
