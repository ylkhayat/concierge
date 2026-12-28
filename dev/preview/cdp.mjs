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

// What a page looks like, in one line: how many elements, how wide, where the chat box is; where the Board's boxes are, and
// how many finite animations run (a box measured while the map lays itself out lies on its neighbour for a moment).
// It is read in a frame the browser has drawn, never between two: the app arranges itself for its width (the shell's
// `data-arr`, a pane's band) in a ResizeObserver, which is heard only as a frame is drawn, while measuring lays the page
// out at once. With no frame between, a window just made 1440 wide is measured with the columns of 1920, and holds as
// still as you like: that was the chat box "at another place" once in a while. `null`: no frame came for STALL_MS.
const STALL_MS = 10_000
const SHAPE = `new Promise((done) => {
  const late = setTimeout(() => done(null), ${STALL_MS})
  requestAnimationFrame(() => setTimeout(() => {
    clearTimeout(late)
    const b = document.querySelector('.work-box')?.getBoundingClientRect()
    done(document.getElementById('root')?.childElementCount ? [
      document.querySelectorAll('*').length, document.documentElement.scrollWidth, b ? Math.round(b.x) : -1,
      [...document.querySelectorAll('.xb-region')].reduce((s, e) => { const r = e.getBoundingClientRect(); return s + Math.round(r.x) + Math.round(r.y) * 7 }, 0),
      document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)).length,
    ].join() : '')
  }))
})`

/** `port`: the debugging port; none: one the browser picks for itself (several browsers side by side). */
export async function open({ port = 0, width = 1920, height = 1000 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rd-cdp-'))
  const chrome = launch(
    CHROME,
    [
      '--headless=new',
      // (a page kept for Back holds its live stream: six of them take every connection, and the next page gets no list)
      '--disable-features=BackForwardCache',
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
  /** Waits until the page has drawn and its shape holds. `steady`: how many looks in a row, 100ms apart, each in a frame
   *  of its own, must find the same shape. A browser that draws no frame (its window is hidden, the display went to
   *  sleep) is said in `logs`, and the answer is false: what is measured then is no window anyone could see. */
  const settle = async (least, most, steady = 5) => {
    await sleep(least)
    let last = '',
      same = 0
    for (let t = least; t < most && same < steady; t += 100) {
      const now = await js(SHAPE)
      if (now === null) {
        page.logs.push(`the browser drew no frame for ${STALL_MS / 1000}s: nothing here was measured as it looks`)
        return false
      }
      same = now && now === last ? same + 1 : 0
      last = now
      await sleep(100)
    }
    return true
  }
  const size = (w, h = height) =>
    send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await send('Runtime.enable')
  await send('Page.enable')
  return Object.assign(page, { send, js, settle, size, close: () => chrome.kill() })
}
