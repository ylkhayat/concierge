// The screenshots of the README and the docs page, from the preview's mock (fictional acme/app data, no account, no model):
//   MOCK_DOCS=1 MOCK_PLAN=ready MOCK_LIST=12 MOCK_MS=0 node dev/preview/mock.mjs   (MOCK_DOCS: acme names only)   and   npx vite --config dev/preview/vite.config.mjs   (MOCK_PORT, PREVIEW_PORT)
//   node dev/docs/shots.mjs <out dir> [scene names, comma separated]      CDP_PORT default 9380; SHOT_THEMES=dark,light
// The conductor card and the assistant card come from dev/preview/conductor.mjs and assistant.mjs (CD_SHOTS / AC_SHOTS).
// Writes <scene>-<theme>.png at 1440x900 (the skill scenes 1440x1240, the phone ones 390x844 at 2x). dev/docs/optimize.sh turns them into the webp files under docs/img/.
import { launch } from '../preview/chrome.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [out, pick] = process.argv.slice(2)
if (!out) throw new Error('usage: node dev/docs/shots.mjs <out dir> [scenes]')
mkdirSync(out, { recursive: true })
const port = process.env.PREVIEW_PORT ?? 5199,
  mockPort = process.env.MOCK_PORT ?? 4799,
  cdp = process.env.CDP_PORT ?? 9380
const themes = (process.env.SHOT_THEMES ?? 'dark,light').split(',')
const base = `http://localhost:${port}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'docs-shots-'))}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)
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
const waiting = new Map(),
  errors = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && waiting.has(m.id)) {
    waiting.get(m.id)(m.result)
    waiting.delete(m.id)
  } else if (m.method === 'Runtime.exceptionThrown')
    errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 200))
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    waiting.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const ev = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
const setLevel = (level) =>
  fetch(`http://127.0.0.1:${mockPort}/api/config`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ level }),
  })
const key = async (k, code, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code })
}
const say = async (t) => {
  await ev(
    `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(t)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
  await sleep(250)
}
const enter = () => key('Enter', 'Enter', 13)
const tab = (name) =>
  ev(
    `[...document.querySelectorAll('.work-chrome [role=tab], [role=tablist] [role=tab]')].find((t) => t.textContent.toLowerCase().startsWith(${JSON.stringify(name)}))?.click()`,
  )
const click = (text) =>
  ev(
    `[...document.querySelectorAll('button, [role=button], a')].find((b) => b.textContent.trim() === ${JSON.stringify(text)})?.click()`,
  )
const pr = (n) => `/review#acme/app%23${n}`
// the Inbox's line for review-pr's ready plan opens the skill on the Skills page
const reviewPr = async () => {
  await ev(`[...document.querySelectorAll('.lrow')].find((b) => /^review-pr:/.test(b.textContent.trim()))?.click()`)
  await sleep(3500)
}
const tap = async (x, y) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await sleep(60)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
const phonePrs = async () => {
  await ev(
    `[...document.querySelectorAll('nav button, [role=tab], a')].find((b) => /^PRs/.test(b.textContent.trim()))?.click()`,
  )
  await sleep(1500)
}
const SKILL = { w: 1440, h: 1240 },
  PHONE = { w: 390, h: 844, mobile: true }

// name, level, path, what to do once it is up, ms to wait first
const SCENES = [
  ['inbox', 'basic', '/inbox', async () => {}, 4500],
  ['work-activity', 'basic', pr(107), async () => {}, 5000],
  [
    'board',
    'basic',
    pr(107),
    async () => {
      await tab('board')
      await sleep(2500)
    },
    5000,
  ],
  [
    'explain',
    'basic',
    pr(111),
    async () => {
      await tab('board')
      await sleep(2000)
      await click('Business')
      await sleep(2500)
    },
    5000,
  ],
  [
    'check',
    'basic',
    pr(104),
    async () => {
      await tab('check')
      await sleep(1200)
    },
    5000,
  ],
  [
    'plans',
    'basic',
    '/plans',
    async () => {
      await sleep(500)
    },
    4500,
  ],
  ['design', 'basic', '/design', async () => {}, 5000],
  [
    'agents',
    'advanced',
    '/inbox',
    async () => {
      await ev(
        "document.querySelector('nav[aria-label=Places] [aria-label^=Agents], [aria-label=Places] [aria-label^=Agents]')?.click()",
      )
      await sleep(3500)
    },
    4500,
  ],
  ['settings', 'basic', '/inbox?settings=overview', async () => {}, 5000],
  ['machines', 'advanced', '/inbox?settings=machines', async () => {}, 5000],
  [
    'advanced-board',
    'advanced',
    pr(107) + '',
    async () => {
      await tab('board')
      await sleep(2000)
    },
    5000,
  ],
]
SCENES.push(
  ['skill', 'advanced', '/inbox', reviewPr, 4500, SKILL],
  [
    'skill-plan',
    'advanced',
    '/inbox',
    async () => {
      await reviewPr()
      await ev(
        `[...document.querySelectorAll('button, [role=button]')].filter((b) => /^Split review-pr/.test(b.textContent.trim())).pop()?.click()`,
      )
      await sleep(1200)
    },
    4500,
    SKILL,
  ],
  [
    'skill-change',
    'advanced',
    '/inbox',
    async () => {
      await reviewPr()
      await ev(
        `[...document.querySelectorAll('button, [role=button], a')].find((b) => /^Split out crit/.test(b.textContent.trim()))?.click()`,
      )
      await sleep(2500)
    },
    4500,
    SKILL,
  ],
  ['phone-prs', 'basic', '/inbox', phonePrs, 4500, PHONE],
  [
    'phone-pr',
    'basic',
    '/inbox',
    async () => {
      await phonePrs()
      await tap(180, 395) // app#100, ready for you
      await sleep(3000)
    },
    4500,
    PHONE,
  ],
)
const want = pick?.split(',')
for (const theme of themes)
  for (const [name, level, path, act, wait, size = {}] of SCENES) {
    if (want && !want.includes(name)) continue
    const { w = 1440, h = 900, mobile = false } = size
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile })
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile })
    await setLevel(level)
    const s = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('role','developer'); localStorage.setItem('design','next'); localStorage.setItem('theme', ${JSON.stringify(theme)}) } catch {}`,
    })
    await send('Page.navigate', { url: base + path })
    await sleep(wait)
    await act()
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(out, `${name}-${theme}.png`), Buffer.from(shot.data, 'base64'))
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier })
    console.log('shot', name, theme)
  }
await setLevel('basic')
console.log(errors.length ? errors.slice(0, 3) : 'no page errors')
chrome.kill()
process.exit(0)
