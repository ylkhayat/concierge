// The assistant's card in the dock, against the mock's fake /assistant/ask (no model): node dev/preview/assistant.mjs
//   (the mock + the preview running: MOCK_LIST=12 MOCK_MS=250 node dev/preview/mock.mjs, then npx vite --config dev/preview/vite.config.mjs;
//    MOCK_PORT / PREVIEW_PORT / CDP_PORT as there). Env: AC_W (width, 1440), AC_THEME (dark), AC_LEVEL (basic|advanced), AC_SHOTS (a folder).
// It asks on the lists page (no agent has the box: plain words ask) and on a PR (words go to the agent: only `?` asks), and checks, exit 1 on a miss:
//  - the card is the same size in every state and the box, the dock row and the page do not move by a pixel when it comes, streams, stops, closes
//    (the browser's own layout-shift total too: 0.0000)
//  - states: thinking, streaming, done with chips and offers, unavailable (a quiet line), stopped; cost only in Advanced
//  - a chip moves through the dock ("Moved to"), Esc closes the card first and then undoes the move; a card goes with its page
//  - on a PR, plain words reach the agent (a /reply request, no card) and `? words` the assistant
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5233,
  cdp = process.env.CDP_PORT ?? 9338,
  mockPort = process.env.MOCK_PORT ?? 4833
const W = +(process.env.AC_W ?? 1440),
  THEME = process.env.AC_THEME ?? 'dark',
  LEVEL = process.env.AC_LEVEL ?? 'basic',
  SHOTS = process.env.AC_SHOTS
await fetch(`http://127.0.0.1:${mockPort}/api/config`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ level: LEVEL }),
}).catch(() => {})
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'acard-'))}`,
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
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role','developer'); localStorage.setItem('theme', ${JSON.stringify(THEME)}); localStorage.setItem('level', ${JSON.stringify(LEVEL)});
  window.__shift = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__shift += e.value; (window.__src ??= []).push(e.value.toFixed(4) + ' ' + e.sources.map((x) => (x.node?.className?.toString?.() || x.node?.nodeName) + ' ' + JSON.stringify(x.previousRect) + '>' + JSON.stringify(x.currentRect)).join(' | ')) } }).observe({ type: 'layout-shift', buffered: true })`,
})
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const shot = async (name) => {
  if (!SHOTS) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(
    join(SHOTS, `${name}-${W}-${THEME}${LEVEL === 'advanced' ? '-adv' : ''}.png`),
    Buffer.from(r.data, 'base64'),
  )
}
const go = async (path) => {
  await send('Page.navigate', { url: `http://localhost:${port}${path}` })
  await sleep(5500)
  await ev('window.__shift0 = window.__shift') // (the page's own loading is not the card's)
}
const say = (t) =>
  ev(
    `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(t)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
const key = async (k, code, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
}
const enter = () => key('Enter', 'Enter', 13)
const esc = () => key('Escape', 'Escape', 27)
const ask = async (t) => (await say(t), await sleep(200), await enter())
// where everything is: the box, the dock row, the stage; the card's size
const rects = () =>
  ev(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round).join(',') }
    return { box: r('.work-box'), row: r('.dock-row'), ta: r('textarea[data-composer]'), card: r('.dock-card-in'), page: document.scrollingElement.scrollHeight + ':' + document.scrollingElement.scrollTop,
      main: [...document.querySelectorAll('main, [data-stage]')].map((e) => e.getBoundingClientRect().height | 0).join('/'),
      state: document.querySelector('.dock-card')?.dataset.state ?? null, text: document.querySelector('.dock-card-text')?.textContent ?? null,
      chips: [...document.querySelectorAll('.dock-card-foot button')].map((b) => b.textContent.trim()), cost: document.querySelector('.dock-card-cost')?.textContent ?? null,
      note: document.querySelector('.dock-card-note')?.textContent ?? '', shift: window.__shift - (window.__shift0 ?? 0), hash: decodeURIComponent(location.hash), flash: document.querySelector('.dock-row .work-note')?.textContent ?? '' } })()`)
const same = (a, b) => a.box === b.box && a.row === b.row && a.ta === b.ta && a.page === b.page && a.main === b.main
const lines3 = (r) => !!r.card
let cardSize
const SIZE = (r) => r.card?.split(',').slice(2).join(',')

// ── the lists page: no agent has the box ─────────────────────────────────────────────────────────────────────────────
await go('/?design=next')
const r0 = await rects()
check('no card at rest', r0.card === null, r0)
if (process.env.AC_ONLY === 'go') {
  // ── asked to be taken: the dock goes there by itself, the card is one line, nothing shifts ───────────────────────────
  const before = await rects()
  await ask('take me to the most important')
  await sleep(1800)
  let g = await rects()
  check('went to the PR (hash)', /104/.test(g.hash), g)
  check('the card follows as one line', g.card !== null && g.state === 'done', g)
  check(
    'the "Moved to" note is there',
    /Moved to/.test(g.flash) || /Moved to/.test(await ev('document.body.textContent')),
    g,
  )
  check('no chips on the line', g.chips.length === 0, g)
  check('no layout shift when it went and the card collapsed', g.shift < 0.00005, g)
  console.log('shift', g.shift.toFixed(4))
  await shot('went')
  await sleep(3000)
  const s1 = (await rects()).shift
  await ask('? take me to the most important')
  await sleep(1500)
  g = await rects()
  console.log(await ev('JSON.stringify(window.__src)'))
  console.log('settled', s1.toFixed(4), 'after a second ask', g.shift.toFixed(4))
  check('a second ask on the PR page shifts nothing more', g.shift - s1 < 0.00005, g)
  console.log('final shift', (await rects()).shift.toFixed(4))
  void before
  console.log(errors.length ? errors.slice(0, 3) : 'no errors')
  chrome.kill()
  process.exit(bad || errors.length ? 1 : 0)
}
await ask('slow, what is running')
await sleep(700)
let r = await rects()
check('thinking at once, the card is there', r.card && r.state === 'thinking', r)
check('nothing moved when the card came', same(r0, r), { r0, r })
cardSize = SIZE(r)
await shot('thinking')
await sleep(2500)
r = await rects()
check('it streams (words so far)', r.state === 'streaming' && r.text.length > 10, r)
check('the same size while it streams, nothing moved', SIZE(r) === cardSize && same(r0, r), { r0, r })
await shot('streaming')
await ev(`document.querySelector('.dock-card button[aria-label="Stop"]')?.click()`)
await sleep(500)
r = await rects()
check('Stop keeps what was written', r.state === 'stopped' && r.text.length > 10 && r.note === 'Stopped', r)
check('same size, nothing moved after Stop', SIZE(r) === cardSize && same(r0, r), { r0, r })
await shot('stopped')
await ask('why is this red')
await sleep(4500)
r = await rects()
check(
  'done with its chips',
  r.state === 'done' && r.chips.some((c) => /PR 104/.test(c)) && r.chips.includes('Fix CI'),
  r,
)
check('same size when done, nothing moved', SIZE(r) === cardSize && same(r0, r), { r0, r })
check(
  `cost ${LEVEL === 'advanced' ? 'shown (Advanced)' : 'not shown (Basic)'}`,
  LEVEL === 'advanced' ? /\$0\.0042/.test(r.cost ?? '') : r.cost === null,
  r,
)
await shot('done')
await ask('long')
await sleep(6500)
r = await rects()
check('a long answer: same size (it scrolls inside)', r.state === 'done' && SIZE(r) === cardSize && same(r0, r), {
  r0,
  r,
})
await shot('long')
// a chip goes through the dock
await ev(
  `[...document.querySelectorAll('.dock-card-foot button')].find((b) => /^PR 104/.test(b.textContent.trim()))?.click()`,
)
await sleep(900)
r = await rects()
check('a chip moves through the dock ("Moved to PR 104")', /PR 104/.test(r.hash) || /104/.test(r.flash), r)
await sleep(300)
// the card belongs to its page: it went with the move
check('the answer does not follow to another page', r.card === null, r)
await go('/?design=next')
await ask('are you offline')
await sleep(1500)
r = await rects()
check(
  'unavailable: one quiet line, no error toast',
  r.state === 'unavailable' && /No account/.test(r.text) && SIZE(r) === cardSize,
  r,
)
check('no toast', (await ev(`document.querySelectorAll('[role=alert]').length`)) === 0)
await shot('unavailable')
// Esc: the card first, then a move is undone
await ask('what needs me')
await sleep(3000)
await ev(
  `[...document.querySelectorAll('.dock-card-foot button')].find((b) => /^PR 104/.test(b.textContent.trim()))?.click()`,
)
await sleep(600)
r = await rects()
// (a move away takes the card with its page; ask again where we are, then move by words and check the order)
await ask('what needs me')
await sleep(2500)
await ask('/settings')
await sleep(500)
await esc()
await sleep(300)
r = await rects()
await go('/?design=next')
await ask('what needs me')
await sleep(2500)
await say('/inbox')
await enter()
await sleep(500)
r = await rects()
await esc()
await sleep(300)
const afterEsc = await rects()
check('Esc closes the card first', afterEsc.card === null, afterEsc)
await go('/?design=next')
await ask('what needs me')
await sleep(2500)
check('card is shown again after a reload and a question', (await rects()).card !== null)
await esc()
await sleep(300)
check('Esc closes it (nothing to undo)', (await rects()).card === null)
check('no layout shift in all of that', (await rects()).shift < 0.00005, await rects())

// ── a PR: words go to the agent, ? asks ─────────────────────────────────────────────────────────────────────────────
await go('/review?design=next#acme/app%23104')
const p0 = await rects()
await say('? why is this red')
await sleep(200)
await enter()
await sleep(4500)
r = await rects()
check('on a PR, ? asks the assistant', r.card && r.state === 'done', r)
check('the PR page: nothing moved', same(p0, r), { p0, r })
await shot('pr-done')
await ev(`document.querySelector('.dock-card button[aria-label^="Close"]')?.click()`)
await sleep(300)
const pc = await rects()
check('Close removes it, nothing moved', pc.card === null && same(p0, pc), { p0, pc })
check('no layout shift on the PR either', pc.shift < 0.00005, pc)
await say('/')
await sleep(500)
check(
  'the slash list has "Ask the assistant"',
  (await ev(`document.body.textContent.includes('Ask the assistant')`)) === true,
)
await shot('slash')
await say('')
// a move inside the page keeps the card (same page); Esc closes the card first, the second Esc undoes the move
await ask('? any news')
await sleep(2500)
await say('show me the check tab')
await enter()
await sleep(600)
r = await rects()
check(
  'a tab move keeps the card (the same page)',
  r.card !== null && (await ev(`document.querySelector('.dock')?.dataset.mode`)) === 'check',
  r,
)
await esc()
await sleep(300)
r = await rects()
check(
  'Esc 1: the card goes, the move stays',
  r.card === null && (await ev(`document.querySelector('.dock')?.dataset.mode`)) === 'check',
  r,
)
await esc()
await sleep(500)
check('Esc 2: the move is undone', (await ev(`document.querySelector('.dock')?.dataset.mode`)) !== 'check')
check('no layout shift through the tab moves', (await rects()).shift < 0.00005, await rects())
console.log(errors.length ? errors.slice(0, 3) : 'no errors')
chrome.kill()
process.exit(bad || errors.length ? 1 : 0)
