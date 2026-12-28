// The front desk (src/next/dock/desk.ts), driven in a real browser: node dev/preview/desk.mjs <out dir> [width] [theme] [level]
// (the mock and the preview running: MOCK_LIST=12 node dev/preview/mock.mjs; npx vite --config dev/preview/vite.config.mjs)
// Env: MOCK_PORT (4799), PREVIEW_PORT (5199), CDP_PORT (9338). It writes a screenshot of each state into <out dir> and checks,
// exiting 1 when one fails:
//  - Tab in the chat box walks the agents in the order of their seats and ends at the front desk; Shift+Tab goes back; Esc is
//    the front desk; the box keeps the focus throughout; Tab in another field is the browser's
//  - words at the front desk are routed: the receipt is the note line ("→ PR #104 · continues its run", Undo, Change), then
//    "Sent"; Undo puts the words back; a message the server holds stays in the note line until it is placed
//  - a press on a seat focuses that agent and opens its item
//  - the box, its bar, its status slot and Send are the same rectangles through all of it
import { launch } from './chrome.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [OUT, W = '1440', theme = 'dark', level = 'basic'] = process.argv.slice(2)
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9338,
  mock = process.env.MOCK_PORT ?? 4799
const post = (p, b = {}) =>
  fetch(`http://127.0.0.1:${mock}/api${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(b),
  }).catch(() => {})
await post('/config', { level })
await post('/frontdesk/_reset')
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'desk-'))}`,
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
const wait4 = new Map(),
  errors = []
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
await send('Emulation.setDeviceMetricsOverride', { width: +W, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role','developer'); localStorage.setItem('theme', ${JSON.stringify(theme)})`,
})
const key = async (k, o = {}) => {
  const text = k.length === 1 ? k : undefined
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: k,
    code: o.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
    text,
    windowsVirtualKeyCode: o.vk ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0),
    modifiers: o.mod ?? 0,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: k,
    code: o.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
    modifiers: o.mod ?? 0,
  })
}
const tab = (back) => key('Tab', { code: 'Tab', vk: 9, mod: back ? 8 : 0 })
const enter = () => key('Enter', { code: 'Enter', vk: 13 })
const esc = () => key('Escape', { code: 'Escape', vk: 27 })
const say = async (t) => {
  await ev(
    `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(t)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
  await sleep(250)
}
const state = () =>
  ev(`(() => { const q = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(',') }; const t = document.querySelector('textarea[data-composer]')
  return { box: q('.work-box'), bar: q('.dock-bar'), slot: q('.work-slot'), to: q('.to-chip, .dock-to'), send: q('.work-sendslot'), strip: q('.agent-pulse'), hash: decodeURIComponent(location.hash), path: location.pathname, focused: document.activeElement === t, active: document.activeElement?.tagName + '.' + String(document.activeElement?.className).slice(0, 30), value: t?.value, on: (document.querySelector('.desk-home[data-on]') ? '(front desk)' : ([...document.querySelectorAll('.desk-seat[data-on], .desk-more-n[data-on]')].find((e) => e.offsetParent)?.textContent ?? '(none)')), seats: [...document.querySelectorAll('.desk-seat')].map((e) => e.textContent || '_').join(' '), more: [...document.querySelectorAll('.desk-more-n')].find((e) => e.offsetParent)?.textContent ?? '', note: document.querySelector('.work-slot')?.textContent ?? '', chip: document.querySelector('.dock-to')?.textContent, cursors: document.querySelectorAll('[data-cursor], .cc-cursor').length } })()`)
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, `${name}-${W}-${theme}.png`), Buffer.from(r.data, 'base64'))
}
const go = async (path) => {
  await send('Page.navigate', { url: `http://localhost:${port}${path}` })
  await sleep(4500)
}
const log = (name, s) => console.log(`${name}: ${JSON.stringify(s)}`)
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}

await go('/review')
let s0 = await state()
log('strip 4, front desk', s0)
await shot('1-strip4')
await ev(`document.querySelector('textarea[data-composer]').focus()`)
const walk = []
for (let i = 0; i < 5; i++) {
  await tab()
  await sleep(1300)
  const s = await state()
  walk.push(s.on)
  if (i === 0) {
    log('agent focused', s)
    await shot('2-focused')
    check(
      'with an agent focused the box is as tall and on the same line',
      s.box
        .split(',')
        .filter((_, k) => k % 2)
        .join() ===
        s0.box
          .split(',')
          .filter((_, k) => k % 2)
          .join(),
      [s.box, s0.box],
    )
  }
  check(`Tab ${i + 1}: the box keeps the focus`, s.focused, s.active)
}
log('Tab walk', walk)
check(
  'Tab walks the four agents then the front desk',
  JSON.stringify(walk) === JSON.stringify(['#110', '#102', 'AC-200', '+1', '(front desk)']),
  walk,
)
await tab(true)
await sleep(1300)
check('Shift+Tab from the front desk: the last agent', (await state()).on === '+1', await state())
await esc()
await sleep(1300)
let s = await state()
check('Esc: the front desk, the box still focused', s.on === '(front desk)' && s.focused, s)
check('the box is where it was at the front desk', s.box === s0.box, [s.box, s0.box])
// Tab elsewhere is the browser's
await ev(`document.querySelector('input[data-filter], .shell-list input')?.focus()`)
const before = await ev(`document.activeElement?.tagName + '|' + decodeURIComponent(location.hash)`)
await tab()
await sleep(600)
const after = await ev(`document.activeElement?.tagName + '|' + decodeURIComponent(location.hash)`)
check(
  'Tab in another field moves the focus, not the agents',
  before.split('|')[1] === after.split('|')[1] && (await state()).on === '(front desk)',
  [before, after],
)
// a message at the front desk
await say('rebase PR 104 on main')
await enter()
await sleep(700)
s = await state()
log('receipt', s)
await shot('3-receipt')
check(
  'receipt in the note line',
  /→ PR #104 · continues its run/.test(s.note) && /Undo/.test(s.note) && /Change/.test(s.note),
  s.note,
)
check(
  'the box did not move for the receipt',
  s.box === s0.box && s.bar === s0.bar && s.slot === s0.slot && s.send === s0.send,
  s,
)
check('the words left the box', s.value === '', s.value)
await sleep(3600)
s = await state()
log('after the grace', s)
check('then it says Sent', /Sent → PR #104/.test(s.note), s.note)
// undo
await sleep(4200)
await say('review PR 104 again')
await enter()
await sleep(600)
await ev(`[...document.querySelectorAll('.work-slot button')].find((b) => b.textContent.startsWith('Undo'))?.click()`)
await sleep(900)
s = await state()
check('Undo: not sent, the words are back in the box', s.value === 'review PR 104 again' && !/→/.test(s.note), s)
await say('')
// held
await say('unsure which one should take this')
await enter()
await sleep(900)
s = await state()
log('held', s)
await shot('4-held')
check('a held message stays in the note line', /Who gets “/.test(s.note) && /Send to/.test(s.note), s.note)
check('the box did not move for it', s.box === s0.box && s.slot === s0.slot, s)
await sleep(5000)
check('and is still there 5 s later', /Who gets “/.test((await state()).note), (await state()).note)
// the look over the agents
// (a real pointer: the line at the foot of the list opens it, and the held words are in it)
const mt = await ev(
  `(() => { const r = document.querySelector('.agent-pulse').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height - 4] })()`,
)
for (const type of ['mousePressed', 'mouseReleased'])
  await send('Input.dispatchMouseEvent', { type, x: mt[0], y: mt[1], button: 'left', clickCount: 1 })
await sleep(700)
check(
  "a press on the agents' line opens the look over them, with the held words",
  await ev(`!!document.querySelector('dialog[open] .asw') && !!document.querySelector('dialog[open] .asw-held-row')`),
)
await shot('5-switch')
await esc()
await sleep(400)
// pick a place for the held one from the note line's menu
await ev(
  `[...document.querySelectorAll('.work-slot button')].find((b) => b.textContent.startsWith('Send to'))?.click()`,
)
await sleep(600)
await shot('6-held-menu')
await ev(`[...document.querySelectorAll('[role=menuitem]')].find((b) => /PR #102/.test(b.textContent))?.click()`)
await sleep(900)
s = await state()
check('picked: sent there, nothing held', /Sent → PR #102/.test(s.note), s.note)
// the switcher focuses: its row, then Go to it
await ev(`document.querySelector('.agent-pulse').click()`)
await sleep(600)
await ev(
  `[...document.querySelectorAll('dialog[open] .asw-list .row [data-nav], dialog[open] .asw-list button')].find((b) => /AC-200/.test(b.getAttribute('aria-label') ?? b.textContent))?.click()`,
)
await sleep(300)
await ev(
  `[...document.querySelectorAll('dialog[open] footer button')].find((b) => b.textContent.includes('Go to it'))?.click()`,
)
await sleep(1500)
s = await state()
check('the switcher goes to an agent and opens its item', s.on === 'AC-200' && /AC-200/.test(s.hash + s.path), s)
log('ticket focused', s)
await shot('7-ticket-focused')
// with an agent focused words are not routed
await esc()
await sleep(1000)
for (const n of [1, 12]) {
  await go(`/review?desk=${n}`)
  s = await state()
  log(`line ${n}`, { strip: s.strip, box: s.box })
  await shot(`8-strip${n}`)
}
await ev(`document.querySelector('.agent-pulse').click()`)
await sleep(700)
await shot('9-switch12')
console.log(errors.length ? errors.slice(0, 3) : 'no page errors')
console.log(bad ? `${bad} FAILED` : 'all ok')
chrome.kill()
process.exit(bad ? 1 : 0)
