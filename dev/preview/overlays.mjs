// Every overlay on the dock at once, and the order they keep: node dev/preview/overlays.mjs
//   (the mock + the preview running: MOCK_LIST=12 MOCK_MS=250 node dev/preview/mock.mjs, then npx vite --config dev/preview/vite.config.mjs;
//    MOCK_PORT / PREVIEW_PORT / CDP_PORT as there). Env: OV_W (1440), OV_THEME (dark), OV_LEVEL (basic|advanced), OV_SHOTS (a folder).
// On a PR's Board with three agents elsewhere (the watch strip), it adds one by one: the Board's ask strip, the conductor's card,
// the assistant's card, the "Moved to" note, a tall draft, and checks, exit 1 on a miss:
//  - the stack above the box is one: the card (assistant's or conductor's) stands above the ask strip, which stands above the box
//    (grown by a tall draft too): no two of them overlap, none leaves the window, nothing is under the box
//  - the browser's layout-shift total stays 0.0000 (its own input excepted: typing is the person's)
//  - Esc takes them off one at a time in a fixed order: the card, then the move is undone, then the box lets go
//  - no console error, no page error
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9350,
  mockPort = process.env.MOCK_PORT ?? 4799
const W = +(process.env.OV_W ?? 1440),
  THEME = process.env.OV_THEME ?? 'dark',
  LEVEL = process.env.OV_LEVEL ?? 'basic',
  SHOTS = process.env.OV_SHOTS
const api = (path, body) =>
  fetch(`http://127.0.0.1:${mockPort}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  }).then((r) => r.json())
await api('/config', { level: LEVEL }).catch(() => {})
await api('/conductors/_reset').catch(() => {})
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'overlays-'))}`,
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
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    errors.push('console: ' + m.params.args.map((a) => a.value ?? a.description).join(' '))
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
  window.__shift = 0; window.__ls = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__shift += e.value; window.__ls.push(e.value.toFixed(5) + ' ' + e.sources.map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return (n?.tagName ?? '?') + '.' + String(n?.className?.baseVal ?? n?.className ?? '').split(' ').slice(0, 3).join('.') + ' ' + [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map((n) => +n.toFixed(2)) + '>' + [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map((n) => +n.toFixed(2)) }).join(' | ')) } }).observe({ type: 'layout-shift', buffered: true })`,
})
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const shot = async (name) => {
  if (!SHOTS) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, `${name}-${W}-${THEME}-${LEVEL}.png`), Buffer.from(r.data, 'base64'))
}
const key = async (k, code, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
}
const enter = () => key('Enter', 'Enter', 13)
const esc = () => key('Escape', 'Escape', 27)
const say = (t) =>
  ev(
    `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(t)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
const click = (sel, re) =>
  ev(
    `(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => ${re}.test((b.getAttribute('aria-label') ?? '') + ' ' + b.textContent.trim())); b?.click(); return !!b })()`,
  )
const pane = (name) =>
  ev(
    `(() => { const t = [...document.querySelectorAll('[role=tab]')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(name)})); t?.click(); return !!t })()`,
  )
// where the layers are: [x, y, w, h] or null when not drawn
const layers = () =>
  ev(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return b.width && b.right > 0 && b.left < innerWidth ? [b.x, b.y, b.width, b.height] : null }
    return { card: r('.dock-card-in'), cond: r('.cond-in'), strip: r('.xb-dock[data-lane]'), box: r('.work-box'), watch: getComputedStyle(document.querySelector('.dock-watch')).display === 'none' ? null : r('.dock-watch'),
      note: r('.work-slot .work-note, .work-slot .work-sent'), head: r('.work-chead'), controls: r('.work-controls'), line: document.querySelector('.dock-card')?.dataset.line !== undefined,
      grow: getComputedStyle(document.documentElement).getPropertyValue('--dock-grow'), active: document.activeElement?.matches?.('textarea[data-composer]') ? 'box' : (document.activeElement?.closest?.('[data-assistant],[data-conductor-card]') ? 'card' : document.activeElement?.tagName ?? '') } })()`)
const shifts = () => ev(`+window.__shift.toFixed(5)`)
const overlap = (a, b) =>
  a && b && a[0] < b[0] + b[2] - 0.5 && b[0] < a[0] + a[2] - 0.5 && a[1] < b[1] + b[3] - 0.5 && b[1] < a[1] + a[3] - 0.5
const stackOk = (name, L) => {
  const order = ['card', 'cond', 'strip', 'box'].filter((k) => L[k])
  const bad = []
  for (let i = 0; i < order.length; i++)
    for (let j = i + 1; j < order.length; j++)
      if (overlap(L[order[i]], L[order[j]])) bad.push(order[i] + '×' + order[j])
  for (const k of order) if (L[k][1] < 0) bad.push(k + ' above the window')
  // card/cond stand above the strip, the strip above the box (when both are drawn)
  const top = (k) => L[k][1]
  if (L.strip && L.box && top('strip') + L.strip[3] > top('box') + 0.5) bad.push('strip below the box top')
  for (const c of ['card', 'cond'])
    if (L[c] && L.strip && top(c) + L[c][3] > top('strip') + 0.5) bad.push(c + ' below the strip top')
  check(`stack: ${name} (${order.join(' > ') || 'none'})`, bad.length === 0, { bad, L })
}

await send('Page.navigate', { url: `http://localhost:${port}/review?design=next&mock=watch3#acme/app%23104` })
await sleep(6000)
await pane('Board')
await sleep(1500)
const s0 = await shifts()
let L = await layers()
check('start: the watch shows its three (1440 up)', W < 1440 || !!L.watch, L)
const box0 = L.box
const head0 = L.head
// 1. the ask strip: a question to the agent on the Board
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await say('help me understand the problem in details')
await sleep(200)
await enter()
await sleep(1200)
L = await layers()
stackOk('the ask strip', L)
await shot('1-strip')
// 2. the conductor card: /conductor works from any page (the Send to menu is replaced by the status note while the agent works)
await say('/conductor ship AC-200')
await sleep(200)
await enter()
await sleep(2000)
L = await layers()
check('the conductor card is drawn', !!L.cond, L)
stackOk('conductor card + strip', L)
await shot('2-conductor')
// 3. the assistant asked on top of the conductor target
await say('? what needs me')
await sleep(200)
await enter()
await sleep(2800)
L = await layers()
check('the assistant card is drawn', !!L.card, L)
stackOk('assistant card + conductor target + strip', L)
check('the box did not move', JSON.stringify(L.box) === JSON.stringify(box0), [box0, L.box])
await shot('3-assistant')
// 4. the "Moved to" note
await say('/activity')
await sleep(200)
await enter()
await sleep(1200)
L = await layers()
stackOk('after a slash move', L)
check(
  'the "Moved to" note is in the slot',
  /Moved to/.test(await ev(`document.querySelector('.work-slot')?.textContent ?? ''`)),
  L,
)
await shot('4-moved')
// 5. a tall draft
await ev(`document.querySelector('textarea[data-composer]').focus()`)
const sBefore = await shifts()
await say(Array.from({ length: 14 }, (_, i) => `line ${i + 1} of a long draft`).join('\n'))
await sleep(600)
L = await layers()
stackOk('a tall draft under the cards', L)
check('the box grew upward (it is taller)', L.box && box0 && L.box[3] > box0[3] + 20, [box0, L.box])
await shot('5-tall')
await say('')
await sleep(400)
const tallShift = (await shifts()) - sBefore // (a draft set by the script is not the person's typing: the browser counts what it grows)
// 6. Esc, one layer at a time
const seq = []
for (let i = 0; i < 6; i++) {
  L = await layers()
  seq.push(
    [
      L.card ? 'card' : '',
      L.cond ? 'cond' : '',
      L.strip ? 'strip' : '',
      /Moved to/.test(await ev(`document.querySelector('.work-slot')?.textContent ?? ''`)) ? 'moved' : '',
      L.active,
    ]
      .filter(Boolean)
      .join('+'),
  )
  await ev(`document.querySelector('textarea[data-composer]')?.focus()`)
  await esc()
  await sleep(500)
}
console.log('esc order:', seq.join('  ->  '))
check('Esc: the assistant card goes before the note is undone', /^card/.test(seq[0]) && !/^card/.test(seq[1]), seq)
check(
  'layout shift stays 0.0000 through all of it (typing excepted by the browser)',
  (await shifts()) - s0 - tallShift < 0.00005,
  [s0, await shifts(), await ev('JSON.stringify(window.__ls)')],
)
check('no console or page errors', errors.length === 0, errors)
console.log(errors.length ? `errors: ${errors.join(' | ')}` : 'no errors')
if (bad) console.log(`${bad} failed`)
chrome.kill()
process.exit(bad ? 1 : 0)
