// Who gets a message (src/next/dock/wheel.ts) and the guide as a journey (guides.ts), driven in a real browser:
//   node dev/preview/wheel.mjs <out dir> [width] [theme] [level]
// (the mock and the preview running, as for desk.mjs. Env: MOCK_PORT, PREVIEW_PORT, CDP_PORT.) On a PR whose agent waits for
// an answer it checks, exiting 1 when one fails:
//  - "guide me through…" is not sent to the agent: a guide starts, with a seat of its own beside the agent's (its step count,
//    its cursor), the box still says Answering, and nothing of the box moves
//  - Alt+↑ / ↓ walk between the agent's seat and the guide's; only the guide that has the page draws a cursor; Esc ends it
//  - "rebase PR 104 and fix the test" goes to the front desk with the open item as `here`: the receipt is the note line, the
//    page does not move, the agent of the open PR is told nothing
//  - a question is the guide's, with "Change" in the note line: its agent, one menu away
//  - words that read as an answer are the answer
import { launch } from './chrome.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [OUT, W = '1440', theme = 'dark', level = 'basic'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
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
  return { box: q('.work-box'), bar: q('.dock-bar'), slot: q('.work-slot'), to: q('.dock-to'), send: q('.work-sendslot'), strip: q('.desk-strip'), meter: q('.desk-meter'), hash: decodeURIComponent(location.hash), path: location.pathname, focused: document.activeElement === t, active: document.activeElement?.tagName + '.' + String(document.activeElement?.className).slice(0, 30), value: t?.value, on: (document.querySelector('.desk-home[data-on]') ? '(front desk)' : ([...document.querySelectorAll('.desk-seat[data-on], .desk-more-n[data-on]')].find((e) => e.offsetParent)?.textContent ?? '(none)')), seats: [...document.querySelectorAll('.desk-seat')].map((e) => e.textContent || '_').join(' '), more: [...document.querySelectorAll('.desk-more-n')].find((e) => e.offsetParent)?.textContent ?? '', note: document.querySelector('.work-slot')?.textContent ?? '', chip: document.querySelector('.dock-to')?.textContent, cursors: document.querySelectorAll('[data-cursor], .cc-cursor').length } })()`)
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

// every POST the page makes, by path: what was told to whom
const posts = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.method === 'Network.requestWillBeSent' && m.params.request.method === 'POST')
    posts.push({ url: new URL(m.params.request.url).pathname, body: m.params.request.postData ?? '' })
})
await send('Network.enable')
const told = (re) => posts.filter((p) => re.test(decodeURIComponent(p.url)))
const alt = (k) => key(k, { code: k, vk: k === 'ArrowUp' ? 38 : 40, mod: 1 })
// (the box and its parts, and the strip's meter: a seat arriving or leaving moves none of them)
const rects = (s) => [s.box, s.bar, s.slot, s.send, s.strip, s.meter].join(' | ')
const guideSeat = (s) => /Guide|\d\/\d/.test(s.seats)

await go('/review?desk=2#acme/app%23102')
const s0 = await state()
log('a PR whose agent asked', s0)
check('the box is the answer to its question', /Answering/.test(s0.chip ?? ''), s0.chip)
check('two agents are seated, the open one marked', s0.on === '#102' && !guideSeat(s0), [s0.on, s0.seats])

// 1. a guide is asked for while the agent waits
await say('guide me through this pull request')
await enter()
await sleep(3500)
await ev(`document.querySelector('textarea[data-composer]').focus()`)
let s = await state()
log('guide asked', s)
await shot('1-guide')
check(
  'it is not sent to the agent',
  told(/\/prs\/.*\/reply|\/frontdesk/).length === 0,
  posts.map((p) => p.url),
)
check(
  'the assistant is asked',
  told(/\/assistant\/ask/).length === 1,
  posts.map((p) => p.url),
)
check('the guide has a seat of its own, beside the agent', guideSeat(s) && /#102/.test(s.seats), s.seats)
check('its seat is the marked one, with its step count', /Guide|\d\/\d/.test(s.on), s.on)
check('its cursor is drawn', s.cursors === 1, s.cursors)
check('the agent still waits: the box says Answering', /Answering/.test(s.chip ?? ''), s.chip)
check('the box did not move', rects(s) === rects(s0), [rects(s), rects(s0)])
check('the page did not move', s.hash === s0.hash, s.hash)

// 2. the keys between the seats
await alt('ArrowUp')
await sleep(1200)
s = await state()
log('Alt+Up', s)
check(
  'Alt+↑ goes to the agent: its seat is marked, the guide keeps its seat and draws nothing',
  s.on === '#102' && guideSeat(s) && s.cursors === 0,
  [s.on, s.seats, s.cursors],
)
await alt('ArrowDown')
await sleep(1200)
s = await state()
log('Alt+Down', s)
await shot('2-back-to-guide')
check('Alt+↓ goes back to the guide: it has the page again', /Guide|\d\/\d/.test(s.on) && s.cursors === 1, [
  s.on,
  s.cursors,
])
check('the box did not move through the walk', rects(s) === rects(s0), [rects(s), rects(s0)])
await esc()
await sleep(600)
s = await state()
check('Esc ends the guide: its seat goes, the agent is marked', !guideSeat(s) && s.on === '#102' && s.cursors === 0, [
  s.on,
  s.seats,
])

// 3. other work, typed with the item open
posts.length = 0
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await say('rebase PR 104 and fix the test')
await enter()
await sleep(900)
s = await state()
log('other work', s)
await shot('3-routed')
const desk = told(/\/frontdesk$/)
check(
  'it goes to the front desk, with the open item as here',
  desk.length === 1 && /"here":"pr:acme\/app#102"/.test(desk[0]?.body ?? ''),
  desk,
)
check(
  'the agent of the open PR is told nothing',
  told(/\/prs\/.*\/reply/).length === 0,
  posts.map((p) => p.url),
)
check('the receipt is the note line', /PR #104/.test(s.note) && /Undo/.test(s.note) && /Change/.test(s.note), s.note)
check('the page does not move, the box neither', s.hash === s0.hash && rects(s) === rects(s0), [s.hash, rects(s)])
await sleep(4200)

// 4. a question: the guide's, and Change offers its agent
posts.length = 0
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await say('why did the check fail?')
await enter()
await sleep(3000)
s = await state()
log('a question', s)
await shot('4-asked')
check(
  'a question is the guide’s, not the agent’s',
  told(/\/assistant\/ask/).length === 1 && told(/reply|frontdesk/).length === 0,
  posts.map((p) => p.url),
)
check('the note says so, with Change', /Asked the guide/.test(s.note) && /Change/.test(s.note), s.note)
check('the box did not move', rects(s) === rects(s0), [rects(s), rects(s0)])
await ev(`[...document.querySelectorAll('.work-slot button')].find((b) => /Change/.test(b.textContent))?.click()`)
await sleep(500)
await shot('5-change')
const items = await ev(
  `[...document.querySelectorAll('[role=menuitem]')].filter((e) => e.offsetParent || e.getClientRects().length).map((e) => e.textContent)`,
)
log('Change', items)
check(
  'Change offers its agent and the front desk',
  items.some((t) => /PR #102/.test(t)) && items.some((t) => /Front desk/.test(t)),
  items,
)
await ev(`[...document.querySelectorAll('[role=menuitem]')].find((e) => /PR #102/.test(e.textContent))?.click()`)
await sleep(900)
s = await state()
log('changed', s)
const moved = told(/\/frontdesk$/)
check(
  'the words go to its agent, as the person said',
  moved.length === 1 && /"to":"pr:acme\/app#102"/.test(moved[0]?.body ?? ''),
  moved,
)
check('the guide that was the wrong door is gone', !guideSeat(s), s.seats)
await sleep(4200)

// 5. an answer
posts.length = 0
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await say('yes, keep it for one more release')
await enter()
await sleep(1200)
check(
  'words that read as an answer are the answer',
  told(/\/prs\/.*\/(reply|answer)|\/next/).length >= 1 && told(/frontdesk|assistant/).length === 0,
  posts.map((p) => p.url),
)

check('no page errors', errors.length === 0, errors)
ws.close()
chrome.kill()
console.log(bad ? `${bad} failed` : 'all ok')
process.exit(bad ? 1 : 0)
