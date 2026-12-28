// Board choreography, the agent watch, the stop button and the overlay stack, driven in a real browser:
//   node dev/preview/choreo.mjs      (the mock + the preview running: MOCK_LIST=12 node dev/preview/mock.mjs; npx vite --config dev/preview/vite.config.mjs)
// Env: MOCK_PORT (4799), PREVIEW_PORT (5199), CDP_PORT (9337), CH_W (1440), CH_THEME (dark), CH_LEVEL (basic|advanced), CH_SHOTS (a folder).
// It checks, and exits 1 when one fails:
//  - an agent's edit made while you look at the Board plays one step at a time (the step trail, the pointer glides, nothing drawn
//    before its step), ends with everything applied and a replay icon; a key press skips to the end; replay plays it again
//  - a long sequence is capped (the last beat says "and N more changes")
//  - an edit made while you are on another pane never moves your view: the dock offers "Open Board?" and the chip opens it
//  - the agent watch (from 1440px): empty on the PR it is about, one line per other run, three at most, +N more; a click opens it
//  - Stop is a button of its own with its word, beside Send; the status slot says what the agent is doing; the ask strip and the assistant
//    card never overlap
//  - the browser's layout-shift total stays 0.0000 through all of it, and the dock box never moves
import { launch } from './chrome.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9337,
  mock = process.env.MOCK_PORT ?? 4799
const W = +(process.env.CH_W ?? 1440),
  THEME = process.env.CH_THEME ?? 'dark',
  LEVEL = process.env.CH_LEVEL ?? 'basic',
  SHOTS = process.env.CH_SHOTS
await fetch(`http://127.0.0.1:${mock}/api/config`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ level: LEVEL }),
}).catch(() => {})
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'choreo-'))}`,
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
  window.__shift = 0; window.__ls = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__shift += e.value; window.__ls.push({ v: +e.value.toFixed(5), at: Math.round(e.startTime), src: e.sources.map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return (n?.tagName ?? '?') + '.' + String(n?.className?.baseVal ?? n?.className ?? '').split(' ').slice(0, 3).join('.') + ' ' + [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map((n) => +n.toFixed(2)) + '>' + [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map((n) => +n.toFixed(2)) }) }) } }).observe({ type: 'layout-shift', buffered: true })`,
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
const key = async (k) => {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: k,
    text: k.length === 1 ? k : undefined,
    code: k === 'Escape' ? 'Escape' : `Key${k.toUpperCase()}`,
    windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : 27,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: k,
    code: k === 'Escape' ? 'Escape' : `Key${k.toUpperCase()}`,
  })
}
// (the pane's focus pinned off: the Board would take the list's room on the script's click, and that intended move of
// the page would be counted as a layout shift of the sequences measured here, which are about the conversation)
const go = async (path, wait = 5000) => {
  await send('Page.navigate', { url: `http://localhost:${port}${path.replace('?', '?panefocus=off&')}` })
  await sleep(wait)
}
const edit = (q) => fetch(`http://127.0.0.1:${mock}/mock/agent-edit?${q}`).then((r) => r.json())
const pane = (name) =>
  ev(
    `(() => { const t = [...document.querySelectorAll('[role=tab]')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(name)})); t?.click(); return !!t })()`,
  )
const here = () =>
  ev(`[...document.querySelectorAll('[role=tab][aria-selected=true]')].map((e) => e.textContent.trim()).join('|')`)
// what the sequence shows, read from the page
const trail = () =>
  ev(
    `(() => { const t = document.querySelector('.xb-trail'); return t ? { state: t.dataset.state, now: t.querySelector('[data-age="0"][data-on]')?.textContent ?? '', lines: [...t.querySelectorAll('.xb-trail-line[data-on]')].map((e) => e.textContent), replay: !!t.querySelector('button') } : null })()`,
  )
const drawn = (txt) => ev(`!!document.querySelector('.xb')?.textContent.includes(${JSON.stringify(txt)})`)
const rects = () =>
  ev(
    `(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round).join(',') }; return { box: r('.dock .work-box'), ta: r('textarea[data-composer]'), row: r('.dock-row'), watch: r('.dock-watch') } })()`,
  )
const shiftLog = () => ev('JSON.stringify(window.__ls)')
const shifts = () => ev(`+window.__shift.toFixed(4)`)

// ── the Board: a sequence plays for you ────────────────────────────────────────────────────────────────────────────────────
await go('/review?mock=watch1#acme/app%23104')
await pane('Board')
await sleep(1500)
const r0 = await rects()
const s0 = await shifts()
await edit('n=7')
const seen = new Set(),
  states = []
let t0 = Date.now(),
  firstDraw = -1
for (let i = 0; i < 160; i++) {
  const t = await trail()
  if (t) {
    states.push(t.state)
    if (t.now) seen.add(t.now)
    if (i === 12) await shot('seq-mid')
    if (firstDraw < 0 && (await drawn('Proration rule'))) firstDraw = Date.now() - t0
    if (t.state === 'done') break
  } else if (i === 12) await shot('seq-missing')
  await sleep(100)
}
const took = Date.now() - t0
check('a sequence of 7 plays as steps (at least 5 distinct, newest at the foot)', seen.size >= 5, [...seen])
check('it takes a followable while: 3 to 12 s', took > 3000 && took < 12000, took)
check(
  'a change is not drawn before its step: the pinned rule appears after the first steps',
  firstDraw > 1000,
  firstDraw,
)
const end1 = await trail()
check(
  'it ends with everything on the board, a replay icon, the trail still showing',
  end1?.state === 'done' && end1.replay && (await drawn('Proration rule')),
  end1,
)
await shot('seq-done')
check('the dock box did not move while it played', JSON.stringify(await rects()) === JSON.stringify(r0), [
  r0,
  await rects(),
])
check('zero layout shift through the sequence', (await shifts()) === s0, [s0, await shifts()])

if (process.env.CH_ONLY === 'skip') {
  await edit('n=8')
  await sleep(1600)
  console.log(JSON.stringify(await trail()))
  await key('x')
  await sleep(250)
  console.log(JSON.stringify(await trail()), await ev(`document.querySelector('textarea[data-composer]').value`))
  await sleep(1500)
  console.log(JSON.stringify(await trail()))
  chrome.kill()
  process.exit(0)
}
// skip: any key
await edit('n=8')
await sleep(1600)
const mid = await trail()
await key('x')
await sleep(250)
const after = await trail()
check(
  'a key press skips to the end (done, all drawn)',
  mid?.state === 'playing' && after?.state === 'done' && (await drawn('Proration rule')),
  [mid?.state, after?.state],
)
// replay
await ev(`document.querySelector('.xb-trail button')?.click()`)
await sleep(700)
const rp = await trail()
check('the replay icon plays it again', rp?.state === 'playing', rp)
await sleep(9000)
check('…and it ends again', (await trail())?.state === 'done')

// cap
await edit('n=9')
let lastLines = []
for (let i = 0; i < 150; i++) {
  const t = await trail()
  if (t?.lines.length) lastLines = t.lines
  if (t?.state === 'done' && i > 5) break
  await sleep(100)
}
check(
  'nine changes are capped: the last step is "and 4 more changes"',
  lastLines.at(-1) === 'and 4 more changes',
  lastLines,
)

// ── not looking: nothing moves, the dock offers ───────────────────────────────────────────────────────────────────────────────
await pane('Activity')
await sleep(800)
await edit('n=4&ago=300')
await sleep(1500)
const chip = await ev(`[...document.querySelectorAll('.work-note button')].map((e) => e.textContent.trim()).join('|')`)
check('on another pane: the dock offers "Open Board?"', /Open Board\?/.test(chip), chip)
check('…and your view did not move', /Activity/.test(await here()), await here())
await shot('open-board-chip')
await ev(`[...document.querySelectorAll('.work-note button')].find((e) => /Open Board/.test(e.textContent))?.click()`)
await sleep(1200)
check('the chip opens the Board', /Board/.test(await here()), await here())
check('an edit sent long ago is not played at you (no trail)', !(await trail()))

// ── the agent watch ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const watchState = () =>
  ev(
    `(() => { const w = document.querySelector('.dock-watch'); const c = getComputedStyle(w); return { shown: c.display !== 'none', rows: [...w.querySelectorAll('.dock-watch-row')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')), lines: [...w.querySelectorAll('.dock-watch-line')].map((e) => e.textContent.trim()).filter(Boolean), h: Math.round(w.getBoundingClientRect().height) } })()`,
  )
let w1 = await watchState()
if (W >= 1440) {
  check(
    'watch, one other run: one header row (PR 105, working) and its words',
    w1.shown && w1.rows.length === 1 && /PR 105.*working/.test(w1.rows[0]) && w1.lines.length >= 1,
    w1,
  )
  check("the page's own agent (PR 104) is not in the strip", !w1.rows.some((r) => /104/.test(r)), w1)
  check(
    'Basic shows no model; Advanced shows it',
    LEVEL === 'advanced' ? /sonnet/.test(w1.rows[0]) : !/sonnet/.test(w1.rows[0]),
    w1.rows,
  )
  await shot('watch-1')
} else check('watch hidden below 1440', !w1.shown, w1)
await go('/review?mock=watch3#acme/app%23104')
await pane('Board')
await sleep(1500)
const wr = await rects()
const sw0 = await shifts()
let w3 = await watchState()
if (W >= 1440) {
  check(
    'watch, three other runs: one line each (PR 105, PR 107, AC-200)',
    w3.rows.length === 3 && /105/.test(w3.rows[0]) && /107/.test(w3.rows[1]) && /AC-200/.test(w3.rows[2]),
    w3,
  )
  check('the strip keeps its height whatever it holds', w3.h === w1.h, [w1.h, w3.h])
  await shot('watch-3')
  await sleep(9000)
  const w3b = await watchState()
  check('the words change as the runs go on', JSON.stringify(w3b.rows) !== JSON.stringify(w3.rows), [w3.rows, w3b.rows])
  check(
    'the dock box did not move while the strip changed',
    JSON.stringify(await rects()) === JSON.stringify(wr).replace(/"/g, '"') || (await rects()).box === wr.box,
    [wr, await rects()],
  )
  check('layout shift stays 0.0000 while the strip changes its words', (await shifts()) === sw0, [sw0, await shifts()])
  await ev(`document.querySelector('.dock-watch-row')?.click()`)
  await sleep(1500)
  check(
    "a click opens that run's page",
    /105/.test(await ev(`decodeURIComponent(location.hash)`)),
    await ev(`decodeURIComponent(location.hash)`),
  )
}

// ── the status slot, Stop, the stack ──────────────────────────────────────────────────────────────────────────────────────────
await go('/review?mock=stop#acme/app%23110', 7000)
await pane('Board')
await sleep(2000)
const box = () =>
  ev(
    `(() => { const s = document.querySelector('.work-sendslot'); const b = s?.querySelector('button'), stop = document.querySelector('.work-stop button'); const box = document.querySelector('.dock .work-box'); const r = b?.getBoundingClientRect(), sr = s?.getBoundingClientRect(), br = box?.getBoundingClientRect(); return { w: r && Math.round(r.width), h: r && Math.round(r.height), x: r && Math.round(r.x), slot: sr && Math.round(sr.width), inside: !!(r && br && r.right <= br.right + 0.5 && r.left >= br.left), text: b?.textContent.trim(), label: b?.getAttribute('aria-label'), stop: stop?.firstChild && stop.innerText.trim(), note: document.querySelector('.work-working')?.textContent ?? '' } })()`,
  )
const idle = await box()
check(
  'while the agent works Stop is there with its word, and Send keeps its own place inside the box',
  idle.stop === 'Stop' && idle.label !== 'Stop' && idle.w <= idle.slot && idle.inside,
  idle,
)
check(
  'the status slot says what the agent is doing ("Working · words · clock")',
  /Working · .+\d+:\d\d/.test(idle.note),
  idle,
)
await ev(`document.querySelector('textarea[data-composer]').focus()`)
for (const c of 'tell me more') await key(c)
const typed = await ev(`document.querySelector('textarea[data-composer]').value`)
check('the box stays typeable while it works', typed.length > 4, typed)
const withText = await box()
check(
  'with words typed Stop stays and Send has not moved',
  withText.stop === 'Stop' && withText.x === idle.x && withText.w === idle.w && withText.h === idle.h,
  [idle, withText],
)
await ev(
  `(() => { const t = document.querySelector('textarea[data-composer]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
)
await sleep(300)
await shot('working-activity-stop')
await go('/review?mock=watch1#acme/app%23104')
await pane('Board')
await sleep(1500)
const ss0 = await shifts()
await ev(`document.querySelector('textarea[data-composer]').focus()`)
for (const c of 'help me understand the problem in details') await key(c === ' ' ? ' ' : c)
await key('Enter')
await sleep(900)
const ptrNow = await ev(
  `(() => { const tag = document.querySelector('.xb-tag')?.getBoundingClientRect(); const say = document.querySelector('.xb-say-mine')?.getBoundingClientRect(); const node = document.querySelector('.xb-pointer')?.getBoundingClientRect(); return { tag: tag && [tag.x, tag.y, tag.width, tag.height].map(Math.round), say: say && [say.x, say.y, say.width, say.height].map(Math.round) } })()`,
)
const overlap = (a, b) => a && b && a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
if (ptrNow.say)
  check("your question bubble does not cover the pointer's status tag", !overlap(ptrNow.tag, ptrNow.say), ptrNow)
await shot('after-send-board')
const gap = await ev(
  `(() => { const a = document.querySelector('.xb-dock[data-lane]')?.getBoundingClientRect(); const f = document.querySelector('.dock-row .work-foot-in')?.getBoundingClientRect(); return a && f ? { w: Math.round(a.width), box: Math.round(f.width) } : null })()`,
)
check('the ask strip is never wider than the dock box', !gap || gap.w <= gap.box + 1, gap)
// the assistant card over the strip: never overlapping
await ev(`document.querySelector('textarea[data-composer]').focus()`)
for (const c of '? what needs me') await key(c)
await key('Enter')
await sleep(2500)
const ov = await ev(
  `(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height] }; return { card: r('.dock-card-in'), strip: r('.xb-dock[data-lane]'), line: document.querySelector('.dock-card')?.dataset.line !== undefined, stripH: document.querySelector('.xb-dock[data-lane]')?.getBoundingClientRect().height } })()`,
)
if (ov.card && ov.strip) check('the assistant card and the ask strip never overlap', !overlap(ov.card, ov.strip), ov)
await shot('card-and-strip')
check('layout shift stays 0.0000 through send, the ask strip and the assistant card', (await shifts()) === ss0, [
  ss0,
  await shifts(),
  await shiftLog(),
])
console.log(errors.length ? `errors: ${errors.join(' | ')}` : 'no errors')
if (bad) console.log(`${bad} failed`)
chrome.kill()
process.exit(bad ? 1 : 0)
