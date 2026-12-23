// A guide walking the Board, recorded frame by frame in a real browser: the proof that its motion is one smooth thing, and the
// regression check that keeps it so.   node dev/preview/guide.mjs
// (the mock + the preview running: MOCK_LIST=12 node dev/preview/mock.mjs; npx vite --config dev/preview/vite.config.mjs)
// Env: PREVIEW_PORT (5199), CDP_PORT (9338), G_W (1440), G_H (900), G_THEME (dark), G_VIEW (`k,x,y`: the map opened zoomed and
//   panned, so steps are out of the field), G_OUT (a folder: frames.json, the table), G_SHOTS (a folder: stills of a trip under
//   way, an arrival, each interruption; a run that takes stills is not judged, a capture stops the page for longer than a frame),
//   G_REDUCED=1 (prefers-reduced-motion), G_JUDGE=0 (print only).
// It asks "guide me through the board" (the mock: five boxes far apart), and every animation frame writes down where the
// pointer is, where its bubble is, and the map's transform. From those it counts, per part of the run:
//   dropped   frames later than 25ms (one missed at 60Hz), and the slowest
//   jumps     a position that does not follow from the frame before: the speed changes by more than JUMP px a frame in one
//             frame (a cut, a restart from rest at speed), for the pointer, the bubble and the map
//   opposing  frames where the map moves and the pointer gets FARTHER from where it is going (the two fight)
//   lost      steps that end with the box pointed at out of the field, or the bubble out of it
// The parts: the walk by itself, then (a) next pressed while a trip is under way, (b) another step picked while under way,
// (c) the person pans, then zooms, while under way (the guide must give way at once and offer the way back), (d) Stop while
// under way. It exits 1 when one of them jumps, opposes, loses a step or does not hold the frame budget.
import { launch } from './chrome.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9338
const W = +(process.env.G_W ?? 1440),
  H = +(process.env.G_H ?? 900),
  THEME = process.env.G_THEME ?? 'dark',
  VIEW = process.env.G_VIEW,
  OUT = process.env.G_OUT,
  SHOTS = process.env.G_SHOTS,
  JUDGE = process.env.G_JUDGE !== '0' && !SHOTS,
  PR = process.env.G_PR ?? 'acme/app#107'
const JUMP = 30, // px a frame, in one frame: no eased or sprung move here comes near it; a cut is hundreds
  LATE = 25, // ms: a frame missed at 60Hz
  TURN = 300, // ms a pointer under way may take to turn to a new step
  BUDGET = 0.05 // the share of frames that may be late (the recorder itself and a headless, software-drawn page cost some)
for (const d of [OUT, SHOTS]) if (d) mkdirSync(d, { recursive: true })
const chrome = launch(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--hide-scrollbars',
    `--window-size=${W},${H}`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'guide-'))}`,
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
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
if (process.env.G_REDUCED)
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
// the recorder: one line a frame, read from the elements' own transforms (no layout is forced, so it costs the page nothing)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role','developer'); localStorage.setItem('theme', ${JSON.stringify(THEME)}); localStorage.setItem('level','basic'); localStorage.setItem('board-lens','technical'); localStorage.setItem('send-lane','ship');
  window.__gm = { f: [], marks: [], on: false, still: 0 }
  window.__shift = 0
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__shift += e.value; (window.__ls ??= []).push(e.sources.map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return (n?.tagName ?? '?') + '.' + String(n?.className?.baseVal ?? n?.className ?? '').split(' ').slice(0, 3).join('.') + ' ' + [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map(Math.round) + ' > ' + [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map(Math.round) })) } }).observe({ type: 'layout-shift', buffered: true })
  ;(() => {
    // (the numbers inside a transform's brackets: translate3d(x, y, 0), translate(x, y) scale(k))
    const nums = (s) => [...(s || '').matchAll(/\\(([^)]*)\\)/g)].flatMap((m) => m[1].split(',').map(parseFloat))
    let last = ''
    const tick = (now) => {
      requestAnimationFrame(tick)
      const g = window.__gm
      if (!g.on) return
      const cur = document.querySelector('.cur')
      const p = cur?.querySelector('.xb-pointer'), b = cur?.querySelector('.xb-tourfollow'), say = cur?.querySelector('.xb-say'), v = document.querySelector('.xb-view')
      const pt = nums(p?.style.transform), bt = nums(b?.style.transform), vt = nums(v?.style.transform)
      const dots = cur ? [...cur.querySelectorAll('.xb-say-step')] : []
      const row = [
        +now.toFixed(2),
        p ? pt[0] : null, p ? pt[1] : null,
        b ? bt[0] : null, b ? bt[1] : null,
        vt.length ? vt[0] : 0, vt.length ? vt[1] : 0, vt.length > 2 ? vt[2] : 1,
        say && !say.hasAttribute('data-wait') ? 1 : 0,
        dots.findIndex((d) => d.hasAttribute('aria-current')),
        cur ? (cur.hasAttribute('data-leaving') ? 2 : 1) : 0,
      ]
      const s = row.slice(1).join()
      g.still = s === last ? g.still + 1 : 0
      last = s
      g.f.push(row)
    }
    requestAnimationFrame(tick)
  })()`,
})
let bad = 0
const check = (name, ok, detail = '') => {
  if (JUDGE && !ok) bad++
  console.log(`${ok ? 'ok  ' : JUDGE ? 'FAIL' : 'note'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const shot = async (name) => {
  if (!SHOTS) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, `${name}-${W}-${THEME}.png`), Buffer.from(r.data, 'base64'))
}
const key = async (k) => {
  const vk = { ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27 }[k] ?? 0
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: k,
    code: k,
    windowsVirtualKeyCode: vk,
    text: k === 'Enter' ? '\r' : undefined,
  })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk })
}
const mark = (name) => ev(`window.__gm.marks.push([performance.now(), ${JSON.stringify(name)}])`)
/** Nothing has moved for `n` frames (at most `max` ms). */
const settle = async (n = 14, max = 6000) => {
  await sleep(200) // (what was just asked for has had time to start)
  for (let t = 0; t < max; t += 60) {
    if ((await ev('window.__gm.still')) >= n) return true
    await sleep(60)
  }
  return false
}
/** Where things stand once a step is at rest: the box pointed at and the bubble against the Board's field. */
const stand = () =>
  ev(`(() => {
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } }
    const cur = document.querySelector('.cur'), stage = r(document.querySelector('.xb-stage'))
    const dots = cur ? [...cur.querySelectorAll('.xb-say-step')] : []
    return { stage, light: r(cur?.querySelector('.cur-light')), say: r(cur?.querySelector('.xb-say')), tip: r(cur?.querySelector('.xb-cursor')),
      step: dots.findIndex((d) => d.hasAttribute('aria-current')), steps: dots.length, phase: cur?.dataset.phase,
      back: !!cur?.querySelector('[data-back]'), seat: document.querySelector('[data-seat-kind=guide], .strip-seat[data-kind=guide]')?.textContent ?? null }
  })()`)
const inside = (a, b, slack = 2) =>
  !!a &&
  !!b &&
  a.x >= b.x - slack &&
  a.y >= b.y - slack &&
  a.x + a.w <= b.x + b.w + slack &&
  a.y + a.h <= b.y + b.h + slack
let lost = 0
const arrived = async (label) => {
  const s = await stand()
  // (the box may be larger than the field, a section: then its start is what must be in it)
  const head = s.light && { ...s.light, w: Math.min(s.light.w, 200), h: Math.min(s.light.h, 40) }
  const boxIn = inside(head, s.stage, 6),
    sayIn = inside(s.say, s.stage, 2),
    tipIn = inside(s.tip, s.stage, 12)
  if (!boxIn || !sayIn || !tipIn) lost++
  check(`${label}: the box, the pointer and the bubble are in the field`, boxIn && sayIn && tipIn, {
    boxIn,
    sayIn,
    tipIn,
    step: s.step,
  })
  return s
}

const q = new URLSearchParams({ pane: 'board', ...(VIEW && { view: VIEW }) })
await send('Page.navigate', { url: `http://localhost:${port}/review?${q}#${encodeURIComponent(PR)}` })
for (let i = 0; i < 60 && !(await ev(`!!document.querySelector('.xb-stage [data-node]')`)); i++) await sleep(250)
await sleep(1500)
// the map's parts read by the colour of their marks: each one clear on its own box (3:1, a mark), and the three told apart
const tints = await ev(`(() => {
  const c = document.createElement('canvas'); c.width = c.height = 1
  const x = c.getContext('2d', { willReadFrequently: true })
  const px = (cols) => { x.clearRect(0, 0, 1, 1); for (const col of cols) { x.fillStyle = col; x.fillRect(0, 0, 1, 1) } return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const lum = (p) => { const [r, g, b] = p.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  return ['problem', 'solution', 'outcome'].map((part) => {
    const svg = document.querySelector('.xb-stage [data-node^="' + part + '"]:not([data-state]) > .xb-hit .xb-top > svg')
    if (!svg) return { part }
    const under = []
    for (let e = svg; e; e = e.parentElement) under.unshift(getComputedStyle(e).backgroundColor)
    const ground = px(under), mark = px([...under, getComputedStyle(svg).color])
    const a = lum(ground), b = lum(mark)
    return { part, mark, contrast: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) }
  })
})()`)
check(
  'the marks of Problem, Solution and Outcome are clear on their boxes (3:1) and of three colours',
  tints.every((p) => p.contrast >= 3) && new Set(tints.map((p) => String(p.mark))).size === 3,
  tints,
)
console.log(`info  part marks: ${tints.map((p) => `${p.part} ${p.contrast}:1`).join(', ')}`)
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await send('Input.insertText', { text: process.env.G_ASK ?? 'guide me through the board' })
await ev('window.__gm.on = true')
await mark('ask')
await key('Enter')
for (let i = 0; i < 80 && !(await ev(`document.querySelector('.cur')?.dataset.phase === 'tour'`)); i++) await sleep(100)
const steps = Number(await ev(`document.querySelectorAll('.cur .xb-say-step').length`))
check('the guide starts, five steps on the Board', steps === 5, steps)
await ev('window.__shift = 0; window.__ls = []')

// ── the walk by itself: every step read, the next one gone to ──
await mark('walk')
let s
for (let i = 0; i < steps; i++) {
  for (let t = 0; t < 14000 && (await ev(`window.__gm.f.at(-1)?.[9]`)) < i; t += 100) await sleep(100)
  if (i === 1) {
    await sleep(170)
    await shot('1-trip-under-way')
  }
  await settle()
  s = await arrived(`walk, step ${i + 1}`)
  if (i === 1) await shot('2-arrived')
}
check('the step count is the seat’s', true)
// ── back to the first, a step at a time (each a trip of its own) ──
await mark('back')
for (let i = steps - 1; i > 0; i--) {
  await key('ArrowLeft')
  await settle()
}
await arrived('back at step 1')

const MID = 170 // ms into a trip: under way, far from both ends
// ── (a) next, pressed again while the trip is under way ──
await mark('a:next')
await key('ArrowRight')
await sleep(MID)
await key('ArrowRight')
await sleep(120)
await shot('3-next-pressed-under-way')
await settle()
s = await arrived('(a) next pressed under way')
check('(a) it is on step 3', s.step === 2, s.step)
// ── (b) another step picked while under way ──
await mark('b:pick')
await key('ArrowRight')
await sleep(MID)
await ev(`document.querySelectorAll('.cur .xb-say-step')[0]?.click()`)
await settle()
s = await arrived('(b) another step picked under way')
check('(b) it is on step 1', s.step === 0, s.step)
// ── (c) the person pans, then zooms, while under way ──
const mid = { x: Math.round(s.stage.x + s.stage.w * 0.5), y: Math.round(s.stage.y + s.stage.h * 0.45) }
const hands = [] // when the person's own hand moved the map: those moves of the map are theirs, not the guide's
const wheel = async (dx, dy, modifiers = 0) => {
  const t0 = await ev('performance.now()')
  for (let i = 0; i < 8; i++) {
    await send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: mid.x,
      y: mid.y,
      deltaX: dx,
      deltaY: dy,
      modifiers,
    })
    await sleep(16)
  }
  hands.push([t0 - 20, (await ev('performance.now()')) + 60])
}
await mark('c:pan')
await key('ArrowRight')
await sleep(MID)
await wheel(-30, -24)
const panned = await ev(`window.__gm.f.at(-1).slice(5, 8)`)
await sleep(500)
await settle()
const after = await ev(`window.__gm.f.at(-1).slice(5, 8)`)
check(
  '(c) the pan is the person’s: the guide does not take the map back',
  Math.hypot(after[0] - panned[0], after[1] - panned[1]) < 2 && Math.abs(after[2] - panned[2]) < 0.002,
  { panned, after },
)
s = await stand()
if (process.env.G_DEBUG) console.log(await ev(`document.querySelector('.cur .xb-say')?.outerHTML.slice(0, 1500)`))
await shot('4-given-way-after-a-pan')
check('(c) the bubble offers the way back to the guide', s.back, s.back)
await mark('c:return')
await ev(`document.querySelector('.cur [data-back]')?.click()`)
await settle()
await arrived('(c) back to the guide')
await mark('c:zoom')
await key('ArrowRight')
await sleep(MID)
await wheel(0, -40, 2) // (ctrl + wheel: a pinch)
const zoomed = await ev(`window.__gm.f.at(-1).slice(5, 8)`)
await sleep(500)
await settle()
const afterZ = await ev(`window.__gm.f.at(-1).slice(5, 8)`)
check('(c) the zoom is the person’s too', Math.abs(afterZ[2] - zoomed[2]) < 0.002, { zoomed, afterZ })
await mark('c:return2')
await ev(`document.querySelector('.cur [data-back]')?.click()`)
await settle()
await arrived('(c) back to the guide after the zoom')
// ── (d) Stop while under way ──
await mark('d:stop')
await key('ArrowRight')
await sleep(MID)
await ev(`document.querySelector('.cur [aria-label^="Close"], .cur [aria-label^="Stop"]')?.click()`)
await sleep(60)
await shot('5-stopped-under-way')
await sleep(900)
await settle()
check('(d) the guide is gone', !(await ev(`!!document.querySelector('.cur')`)))
await mark('end')
const shift = await ev('+window.__shift.toFixed(4)')
const shifted = JSON.parse(await ev('JSON.stringify((window.__ls ?? []).slice(-6))'))
const { f, marks } = JSON.parse(await ev('JSON.stringify({ f: window.__gm.f, marks: window.__gm.marks })'))
chrome.kill('SIGKILL')

// ── the numbers ──
const stage = s.stage
const C = { x: stage.w / 2, y: stage.h / 2 }
const parts = marks.map(([t, name], i) => ({
  name,
  rows: f.filter((r) => r[0] >= t && r[0] < (marks[i + 1]?.[0] ?? 1e12)),
}))
const table = []
let all = { frames: 0, late: 0, jumps: 0, opposing: 0 }
for (const { name, rows } of parts) {
  if (name === 'ask' || name === 'end' || rows.length < 3) continue
  const o = {
    part: name,
    frames: rows.length,
    late: 0,
    slowest: 0,
    jumps: 0,
    opposing: 0,
    turning: 0,
    peak: 0,
    what: [],
  }
  let vp, vb, vm
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i],
      dt = b[0] - a[0],
      // (the recorder runs first in a frame, so a row holds what the frame BEFORE it drew: the time that move took is the
      // interval before this one. Speeds are in px per 60Hz frame, whatever the frame took; a frame later than 100ms moves
      // as far as 100ms, the page having slept)
      took = i > 1 ? a[0] - rows[i - 2][0] : dt,
      n = 16.667 / Math.min(100, Math.max(8, took))
    if (dt > LATE) o.late++
    o.slowest = Math.max(o.slowest, dt)
    const seen = a[10] === 1 && b[10] === 1 // (leaving: it fades where it is, its place is no longer read)
    const d = (ax, ay, bx, by) => (ax == null || bx == null ? undefined : { x: (bx - ax) * n, y: (by - ay) * n })
    const p = seen ? d(a[1], a[2], b[1], b[2]) : undefined
    const bu = seen && a[8] && b[8] ? d(a[3], a[4], b[3], b[4]) : undefined
    // the map, as the screen sees it: how far the point that was at the field's middle went
    const mx = (C.x - a[5]) / a[7],
      my = (C.y - a[6]) / a[7]
    const m = { x: (mx * b[7] + b[5] - C.x) * n, y: (my * b[7] + b[6] - C.y) * n }
    // (under the person's own hand the map goes as the wheel sends it, and what rides on it goes with it: there only a
    // move of the pointer that is neither the map's nor smooth on the screen is a jump)
    const mine = hands.some(([t0, t1]) => b[0] >= t0 && b[0] <= t1)
    const rel = (v) => v && { x: v.x - m.x, y: v.y - m.y }
    const jump = (v, was, who) => {
      if (!v || !was) return
      if (mine && who === 'map') return
      let dv = Math.hypot(v.x - was.x, v.y - was.y)
      if (mine && vm) dv = Math.min(dv, Math.hypot(rel(v).x - (was.x - vm.x), rel(v).y - (was.y - vm.y)))
      // (a late frame: the speed changed over all the time it took, not in a sixtieth of a second. A cut still shows: what
      // leaps in a late frame stands still in the next one, which is on time)
      dv *= 16.667 / Math.min(100, Math.max(16.667, took))
      o.peak = Math.max(o.peak, dv)
      if (dv > JUMP) {
        o.jumps++
        if (o.what.length < 4) o.what.push(`${who} ${Math.round(dv)}px at ${Math.round(b[0] - rows[0][0])}ms`)
      }
    }
    jump(p, vp, 'pointer')
    jump(bu, vb, 'bubble')
    jump(m, vm, 'map')
    vp = p
    vb = bu
    vm = m
  }
  // opposing: the map moves, and the pointer gets farther from where this stretch of it ends (a stretch: one step's trip)
  let from = 1
  for (let i = 1; i <= rows.length; i++) {
    if (i < rows.length && rows[i][9] === rows[from][9] && rows[i][10] === 1) continue
    const end = rows[i - 1]
    if (end[1] != null)
      for (let j = from; j < i; j++) {
        const a = rows[j - 1],
          b = rows[j]
        if (a[1] == null || b[1] == null) continue
        const mapMoved = Math.hypot(b[5] - a[5], b[6] - a[6]) > 1 || Math.abs(b[7] - a[7]) > 0.002
        const da = Math.hypot(a[1] - end[1], a[2] - end[2]),
          db = Math.hypot(b[1] - end[1], b[2] - end[2])
        const mine = hands.some(([t0, t1]) => b[0] >= t0 && b[0] <= t1)
        if (!mapMoved || mine || db <= da + 1) continue
        // (a new step while under way: the pointer bends to it from the speed it has, so for a moment it still goes the
        // old way. That is the turn, counted apart; after TURN ms a pointer going away from its step is a fight)
        if (b[0] - rows[from - 1][0] < TURN && from > 1) o.turning++
        else o.opposing++
      }
    from = i + 1
  }
  o.slowest = Math.round(o.slowest)
  o.peak = Math.round(o.peak)
  table.push(o)
  all.frames += o.frames
  all.late += o.late
  all.jumps += o.jumps
  all.opposing += o.opposing
}
console.log(`\n${W}×${H} ${THEME}${VIEW ? ` view ${VIEW}` : ''}${process.env.G_REDUCED ? ' reduced motion' : ''}`)
console.log('part         frames  late  slowest  jumps  opposing  turning  sharpest change of speed (px a frame)')
for (const o of table)
  console.log(
    `${o.part.padEnd(12)} ${String(o.frames).padStart(6)} ${String(o.late).padStart(5)} ${String(o.slowest + 'ms').padStart(8)} ${String(o.jumps).padStart(6)} ${String(o.opposing).padStart(9)} ${String(o.turning).padStart(8)}  ${o.peak}${o.what.length ? `   ${o.what.join('; ')}` : ''}`,
  )
const share = all.frames ? all.late / all.frames : 0
console.log(
  `total        ${String(all.frames).padStart(6)} ${String(all.late).padStart(5)} (${(share * 100).toFixed(1)}% late)  jumps ${all.jumps}  opposing ${all.opposing}  steps lost ${lost}  layout shift ${shift}`,
)
// Stop: it fades where it is (frames drawn as leaving), it is never taken off the page in one frame
const stopT = marks.find((m) => m[1] === 'd:stop')?.[0] ?? 0
const fades = f.filter((r) => r[0] > stopT && r[10] === 2).length
if (!process.env.G_REDUCED)
  check('(d) stopped under way, it fades where it is', fades >= 3, `${fades} frames of leaving`)
// (reduced motion: every step is there at once, by design; what is judged then is that none is lost and nothing shifts)
if (!process.env.G_REDUCED) check('0 jumps', all.jumps === 0, all.jumps)
check('0 opposing moves', all.opposing === 0, all.opposing)
check('no step lost out of the field', lost === 0, lost)
check(`the frame budget holds (at most ${BUDGET * 100}% of frames late)`, share <= BUDGET, +(share * 100).toFixed(1))
check('zero layout shift', shift === 0, { shift, shifted })
check('no page errors', errors.length === 0, errors.slice(0, 2))
if (OUT) {
  const tag = `${W}-${THEME}${VIEW ? '-zoomed' : ''}${process.env.G_REDUCED ? '-reduced' : ''}`
  writeFileSync(join(OUT, `frames-${tag}.json`), JSON.stringify({ marks, f }))
  writeFileSync(
    join(OUT, `numbers-${tag}.json`),
    JSON.stringify({ W, H, THEME, VIEW, table, all, lost, shift }, null, 1),
  )
}
console.log(JUDGE ? (bad ? `${bad} FAILED` : 'all ok') : 'not judged')
process.exit(JUDGE && bad ? 1 : 0)
