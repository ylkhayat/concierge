// One headless Chrome and its first tab, for the preview's checks: `open()` answers what a script needs to drive a
// page (send a CDP method, evaluate in the page, wait until it has settled, set the window's size, read its errors).
// Closed however the script ends (chrome.mjs).
import { launch } from './chrome.mjs'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const CHROME =
  process.env.CHROME ??
  (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome')

// settled: the page has drawn, and its shape (how many elements, how wide, where the chat box is) held for half a second
const SHAPE = `(() => { const b = document.querySelector('.work-box')?.getBoundingClientRect(); return document.getElementById('root')?.childElementCount ? [document.querySelectorAll('*').length, document.documentElement.scrollWidth, b ? Math.round(b.x) : -1].join() : '' })()`

/** `port`: the debugging port; none: one the browser picks for itself (several browsers side by side). */
export async function open({ port = 0, width = 1920, height = 1000 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rd-cdp-'))
  const chrome = launch(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${dir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  let tabs
  for (let i = 0; i < 80 && !tabs; i++) {
    await sleep(250)
    if (!port)
      try {
        port = +readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]
      } catch {
        continue // (not written yet)
      }
    tabs = await fetch(`http://127.0.0.1:${port}/json`)
      .then((r) => r.json())
      .catch(() => undefined)
  }
  if (!tabs) throw new Error('Chrome did not start (CHROME=path to it)')
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const page = { logs: [] }
  const wait4 = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && wait4.has(m.id)) {
      wait4.get(m.id)(m.result)
      wait4.delete(m.id)
    } else if (m.method === 'Runtime.exceptionThrown')
      page.logs.push(
        String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 160),
      )
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      page.logs.push(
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
  /** The value of an expression in the page (a promise is awaited); undefined when it threw or did not answer. */
  const js = async (expression) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).catch(() => undefined))
      ?.result?.value
  /** `steady`: how many looks in a row, 100ms apart, must find the same shape. */
  const settle = async (least, most, steady = 5) => {
    await sleep(least)
    let last = '',
      same = 0
    for (let t = least; t < most && same < steady; t += 100) {
      const now = await js(SHAPE)
      same = now && now === last ? same + 1 : 0
      last = now
      await sleep(100)
    }
  }
  const size = (w, h = height) =>
    send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await send('Runtime.enable')
  await send('Page.enable')
  return Object.assign(page, { send, js, settle, size, close: () => chrome.kill() })
}
