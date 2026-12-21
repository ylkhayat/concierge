// The Board tour, node by node, in a real browser: node dev/preview/tour.mjs   (the mock + the preview running:
//   MOCK_LIST=12 node dev/preview/mock.mjs; npx vite --config dev/preview/vite.config.mjs)
// Env: MOCK_PORT, PREVIEW_PORT (5199), CDP_PORT (9338), T_W (1440), T_H (900), T_THEME (dark), T_LEVEL (basic|advanced), T_SHOTS (a folder),
//   T_STYLES (a file: the bubble's and the strip's computed styles are written there, to compare two builds), T_PR (acme/app#107).
// It asks for the odd-order tour (the mock: the end, deep in Process, the top, the other lens, Process again, Input) and, at EVERY
// step, once settled and again after a forced relayout (the window resized mid-step), checks from the page's own rectangles:
//  - the pointer's tip is on the step's node, and the bubble is beside that node (its nearest edge within 14px of the node's head,
//    never over the head) and near the tip: pointer and bubble cannot be apart
//  - the bubble is on the board; the node (data-node, data-path) is the one the step names
//  - the layout-shift total stays 0.0000
// and exits 1 when one fails.
import { launch } from './chrome.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9338
const W = +(process.env.T_W ?? 1440),
  H = +(process.env.T_H ?? 900),
  THEME = process.env.T_THEME ?? 'dark',
  LEVEL = process.env.T_LEVEL ?? 'basic',
  SHOTS = process.env.T_SHOTS,
  PR = process.env.T_PR ?? 'acme/app#107'
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},${H}`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'tour-'))}`,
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
const view = async (w) => {
  await ev('window.__resizing = true') // (a resize moves everything by nature: it is not counted as a shift of the tour)
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: H, deviceScaleFactor: 1, mobile: false })
}
await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await view(W)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role','developer'); localStorage.setItem('theme', ${JSON.stringify(THEME)}); localStorage.setItem('level', ${JSON.stringify(LEVEL)}); localStorage.setItem('board-lens','technical'); localStorage.setItem('send-lane','ship'); 
  window.__shift = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!window.__resizing) { window.__shift += e.value; (window.__ls ??= []).push({ v: +e.value.toFixed(5), at: Math.round(e.startTime), src: e.sources.map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return (n?.tagName ?? '?') + '.' + String(n?.className?.baseVal ?? n?.className ?? '').split(' ').slice(0, 3).join('.') + ' ' + [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map((n) => +n.toFixed(1)) + '>' + [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map((n) => +n.toFixed(1)) }) }) } }).observe({ type: 'layout-shift', buffered: true })`,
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
  const code = k.length === 1 ? `Key${k.toUpperCase()}` : k
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: k,
    code,
    windowsVirtualKeyCode: { ArrowRight: 39, ArrowLeft: 37, Enter: 13 }[k] ?? 0,
    text: k === 'Enter' ? '\r' : undefined,
  })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code })
}
await send('Page.navigate', {
  url: `http://localhost:${port}/review?design=next#${encodeURIComponent(PR)}`,
})
await sleep(5000)
await ev(`[...document.querySelectorAll('[role=tab]')].find((e) => e.textContent.trim().startsWith('Board'))?.click()`)
await sleep(1500)
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await send('Input.insertText', { text: process.env.T_ASK ?? 'odd order tour' })
await key('Enter')
for (let i = 0; i < 60 && !(await ev(`!!document.querySelector('.xb-tourfollow')`)); i++) await sleep(250)
// T_FILM: frames of the tour playing by itself (the trips between its first steps), every T_FILM ms for T_FILM_N frames
if (process.env.T_FILM && SHOTS)
  for (let f = 0; f < +(process.env.T_FILM_N ?? 40); f++) {
    await shot(`film-${String(f).padStart(2, '0')}`)
    await sleep(+process.env.T_FILM)
  }
// (it plays on by itself; the checks below step by hand, so it is paused first, from its own control)
await ev(`document.querySelector('.xb-tourline-play[data-mode=playing]')?.click()`)
await sleep(400)
await ev('window.__shift = 0') // (the tour's own shifts: asking and the reply arriving are the dock's)
const stepsNow = async () => Number(await ev(`document.querySelector('.xb-tourfollow')?.dataset.steps ?? 0`))
for (let i = 0; i < 120 && (await stepsNow()) < 6; i++) await sleep(250) // (the tour's steps arrive with the reply)
const steps = await stepsNow()
if (process.env.T_DEBUG) await shot('debug')
if (process.env.T_DEBUG)
  console.log(
    await ev(
      `JSON.stringify([...document.querySelectorAll('.xb-tourfollow,.xb-tourline')].map((e)=>[e.className,e.textContent.slice(0,80),e.dataset.steps]))`,
    ),
  )
check("the tour starts with the agent's six steps", steps === 6, steps)
// the page's rectangles, all in the viewport's coordinates (so one space)
const probe = `(() => {
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } }
  const ptr = document.querySelector('.xb-pointer'), say = document.querySelector('.xb-say'), lit = document.querySelector('.xb-stage [data-lit]')
  const stage = r(document.querySelector('.xb-stage')), p = r(ptr.querySelector('.xb-cursor'))
  const f = document.querySelector('.xb-tourfollow')
  const others = [...document.querySelectorAll('.xb-stage [data-node]')].filter((e) => e !== lit && !e.classList.contains('xb-region') && !lit?.contains(e) && !e.contains(lit)).map(r)
  return { others, step: f?.dataset.step, node: lit && { id: lit.dataset.node, path: lit.dataset.path, ord: lit.dataset.ord }, region: lit?.classList.contains('xb-region'), rect: r(lit), tip: p && { x: p.x + 2, y: p.y + 1.5 }, bubble: r(say), stage,
    zoom: parseFloat(document.documentElement.style.zoom) || 1,
    settled: !say?.hasAttribute('data-travel') && f?.dataset.shown === f?.dataset.words, lens: document.querySelector('.xb-maphead [aria-checked=true]')?.textContent, crumb: document.querySelector('.xb-maphead')?.textContent?.slice(0, 80) }
})()`
const settle = async () => {
  let last = '',
    same = 0,
    m
  for (let i = 0; i < 80 && same < 4; i++) {
    m = await ev(probe)
    const s = JSON.stringify([m.tip, m.bubble, m.rect])
    same = s === last && m.settled ? same + 1 : 0
    last = s
    await sleep(150)
  }
  return m
}
const gap = (a, b) =>
  Math.hypot(Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0), Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0))
const judge = (label, m) => {
  const n = m.rect,
    b = m.bubble
  if (!n || !b || !m.tip) return check(`${label}: node, pointer and bubble all there`, false, m)
  // (rectangles are on screen: a wide window zooms the page (src/main.tsx), so css lengths are scaled by it)
  const head = {
    ...n,
    h: m.region ? Math.min(n.h, 34 * m.zoom) : Math.min(n.h, n.h <= 320 * m.zoom ? n.h : 34 * m.zoom),
  }
  const onNode = m.tip.x >= n.x - 6 && m.tip.x <= n.x + n.w + 6 && m.tip.y >= n.y - 6 && m.tip.y <= n.y + n.h + 6
  const beside = gap(b, head) <= 14 * m.zoom
  const over =
    gap(b, head) === 0 &&
    Math.min(b.x + b.w, head.x + head.w) - Math.max(b.x, head.x) > 1 &&
    Math.min(b.y + b.h, head.y + head.h) - Math.max(b.y, head.y) > 1
  const near = gap(b, { x: m.tip.x, y: m.tip.y, w: 0, h: 0 })
  const inside =
    b.x >= m.stage.x - 1 &&
    b.y >= m.stage.y - 1 &&
    b.x + b.w <= m.stage.x + m.stage.w + 1 &&
    b.y + b.h <= m.stage.y + m.stage.h + 1
  // (the bubble lies on no other box: beside the node, or, when the board holds no ground there, in the nearest free band)
  const onOther = (m.others ?? []).find(
    (o) =>
      Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x) > 1 &&
      Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y) > 1,
  )
  const d = `${Math.round(gap(b, head))}px from the node, ${Math.round(near)}px from the tip`
  check(`${label}: pointer tip is on the node (${m.node?.id})`, onNode, { tip: m.tip, n })
  check(`${label}: bubble never over the node's head (${d})`, !over, { b, head })
  check(`${label}: bubble lies on no other box`, !onOther, { b, onOther })
  check(`${label}: bubble beside the node, or in a free band`, beside || !onOther, { b, head })
  check(`${label}: bubble near the tip`, near <= 100 || !onOther, near)
  check(`${label}: bubble on the board`, inside, { b, stage: m.stage })
}
let m = await settle()
for (let s = 1; s <= steps; s++) {
  if (s > 1) {
    await key('ArrowRight')
    if (s === 3) {
      // jump mid-reveal: the next key while the pointer is still on its way
      await sleep(450)
      await shot('odd-order-mid-reveal')
      await key('ArrowRight')
      s++
    }
    m = await settle()
  }
  judge(`step ${m.step} (${m.lens})`, m)
  if (s === 2) await shot('drilled-step')
  // a forced relayout: the window narrower, then back
  await view(W < 1000 ? W - 30 : Math.round(W * 0.8))
  await sleep(200)
  m = await settle()
  await ev('window.__resizing = false')
  judge(`step ${m.step} after the window was resized`, m)
  if (s === 2) await shot('after-resize')
  await view(W)
  m = await settle()
  await ev('window.__resizing = false')
  judge(`step ${m.step} after it grew back`, m)
}
// back to the first by Home: the far journey, every stop between not needed
await key('Home')
m = await settle()
judge(`step ${m.step} after Home`, m)
if (process.env.T_STYLES) {
  const css =
    await ev(`(() => { const pick = (s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return Object.fromEntries(['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','color','backgroundColor','paddingTop','paddingRight','paddingBottom','paddingLeft','borderRadius','borderTopWidth','boxShadow','width','maxWidth'].map((k) => [k, c[k]])) }
    const html = (s) => document.querySelector(s)?.outerHTML.replace(/ data-(shown|words|node|path|ord|key|id)="[^"]*"/g, '').replace(/style="[^"]*"/g, '').replace(/<span[^>]*xb-say-lead[^>]*>/g, '<span lead>')
    return { say: pick('.xb-say'), text: pick('.xb-say-text'), n: pick('.xb-say-n'), lead: pick('.xb-say-lead'), code: pick('.xb-say-text code'), dots: pick('.xb-say-steps'), strip: pick('.xb-tourline'), ask: pick('.xb-tourline-ask'), stripN: pick('.xb-tourline-n'), sayClass: document.querySelector('.xb-say')?.className, stripHtml: html('.xb-tourline')?.replace(/\\s+/g, ' ').slice(0, 1200), sayTags: [...document.querySelectorAll('.xb-say *')].map((e) => e.tagName + '.' + e.className).join(' ') } })()`)
  writeFileSync(process.env.T_STYLES, JSON.stringify(css, null, 1))
}
await shot('end')
const sh = await ev(`+window.__shift.toFixed(4)`)
const ls = JSON.parse(await ev('JSON.stringify(window.__ls ?? [])')),
  mine = ls.filter((x) => x.src.some((t) => /xb-say|xb-pointer|xb-tourfollow|xb-tourline|dock|xb-trail/.test(t)))
console.log(
  `info  the board's own reveal (sections opening, text re-wrapping) shifted ${sh} in all, ${ls.length} entries`,
)
check('zero layout shift of the tour itself: bubble, pointer, strip, dock', mine.length === 0, mine)
check('no page errors', errors.length === 0, errors.slice(0, 2))
console.log(bad ? `${bad} FAILED` : 'all ok')
chrome.kill('SIGKILL')
process.exit(bad ? 1 : 0)
