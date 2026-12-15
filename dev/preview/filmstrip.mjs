// A Board tour, frame by frame: node dev/preview/filmstrip.mjs <url> <out-prefix> [w] [h]. Asks QUESTION on the Board (the
// mock answers it), waits for the tour, then for each step: presses →, samples the pointer's and the map's places every
// 40ms through the move (printed: pointer x,y and the transform of the box the step is on), captures three frames during
// the move and one after it. Then presses ← back to the first step and prints each settled place again, to compare.
// Also checks the keys: →, →, ←, Home, End, Esc, and that typing in the composer moves nothing. Closes its Chrome on exit.
// Env: CDP_PORT (default 9395), THEME (dark), QUESTION ("Where's the problem?"), REPLY_MS (4500).
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [url, out, w = '1440', h = '900'] = process.argv.slice(2)
const port = process.env.CDP_PORT ?? '9395'
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${w},${h}`,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'film-'))}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)
const bye = () => {
  try {
    chrome.kill('SIGKILL')
  } catch {
    /* gone */
  }
}
process.on('exit', bye)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let tabs
for (let i = 0; i < 40 && !tabs; i++) {
  await sleep(250)
  tabs = await fetch(`http://127.0.0.1:${port}/json`)
    .then((r) => r.json())
    .catch(() => undefined)
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const wait4 = new Map()
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && wait4.has(m.id)) {
    wait4.get(m.id)(m.result)
    wait4.delete(m.id)
  }
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    wait4.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value
const shot = async (name) => {
  const x = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${out}-${name}.png`, Buffer.from(x.data, 'base64'))
}
const KEY = { ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35, Escape: 27, Enter: 13 }
const key = async (k) => {
  await send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: k,
    code: k,
    windowsVirtualKeyCode: KEY[k] ?? 0,
    ...(k === 'Enter' && { text: '\r' }),
  })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: KEY[k] ?? 0 })
}

await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', {
  width: Number(w),
  height: Number(h),
  deviceScaleFactor: 1,
  mobile: false,
})
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try { localStorage.setItem('role','developer'); localStorage.setItem('send-lane','ship'); localStorage.setItem('design','next'); localStorage.setItem('theme', ${JSON.stringify(process.env.THEME ?? 'dark')}); localStorage.setItem('board-lens','technical') } catch {}`,
})
await send('Page.navigate', { url })
await sleep(4500)
// every click the agent's pointer makes (its ring) and whether the map (or the lens) was different 700ms after: a click with no effect is a bug
await ev(`(() => { window.__clicks = []; let ring = false; const sig = () => [...document.querySelectorAll('.xb-stage [data-id]')].map((e) => e.dataset.id + '@' + e.style.transform + e.style.width + e.style.height).join('|') + '#' + document.querySelector('.xb-maphead [aria-checked=true]')?.textContent
  new MutationObserver(() => { const p = document.querySelector('.xb-pointer'), on = p?.hasAttribute('data-click'); if (on && !ring) { ring = true; const before = sig(), t = Math.round(performance.now()); setTimeout(() => window.__clicks.push({ t, effect: sig() !== before, lens: document.querySelector('.xb-maphead [aria-checked=true]')?.textContent }), 700) } if (!on) ring = false }).observe(document.querySelector('.xb-stage'), { attributes: true, subtree: true, attributeFilter: ['data-click'] }) })()`)
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await send('Input.insertText', { text: process.env.QUESTION ?? "Where's the problem?" })
await key('Enter')
await sleep(Number(process.env.REPLY_MS ?? 4500))
// the pointer rests over the board (its keys work there), away from the card
const stage = await ev(
  `(() => { const r = document.querySelector('.xb-stage').getBoundingClientRect(); return [r.x + 30, r.y + r.height - 30] })()`,
)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: stage[0], y: stage[1] })
const where = `(() => { const p = document.querySelector('.xb-pointer'), c = document.querySelector('.xb-say'), lit = document.querySelector('[data-lit]'), m = (e) => e ? new DOMMatrix(getComputedStyle(e).transform) : undefined
  const pm = m(p), lm = m(lit), st = document.querySelector('.xb-stage').getBoundingClientRect()
  // the bubble's nearest corner from the pointer's tip (in the page), and what is open on the map (its signature)
  const tx = st.x + (pm?.m41 ?? 0), ty = st.y + (pm?.m42 ?? 0), r = c?.getBoundingClientRect()
  const gap = r ? Math.round(Math.hypot(Math.max(r.left - tx, 0, tx - r.right), Math.max(r.top - ty, 0, ty - r.bottom))) : null // (from the tip to the bubble's nearest edge)
  const open = [...document.querySelectorAll('.xb-stage [data-node]')].filter((e) => e.matches('.xb-region, [data-rows]') || e.querySelector('[aria-expanded=true]')).map((e) => e.dataset.node).sort().join(',')
  const f = document.querySelector('.xb-tourfollow'); return { step: f ? f.dataset.step + ' / ' + f.dataset.steps : '-', ptr: pm ? [Math.round(pm.m41), Math.round(pm.m42)] : null, box: lit ? [lit.dataset.node, Math.round(lm.m41), Math.round(lm.m42)] : null, gap, travel: !!c?.hasAttribute('data-travel'), open, size: r ? Math.round(r.width) + 'x' + Math.round(r.height) : null, wrote: f ? f.dataset.shown + '/' + f.dataset.words : null } })()`
const lines = [],
  settled = []
const n = Number(await ev(`document.querySelector('.xb-tourfollow')?.dataset.steps ?? 0`))
settled.push(await ev(where))
await shot('step1')
lines.push(`steps: ${n}`, `step 1 settled: ${JSON.stringify(settled[0])}`)
for (let s = 2; s <= n; s++) {
  await key('ArrowRight')
  const t0 = Date.now(),
    frames = []
  for (let f = 0; f < 60; f++) {
    frames.push({ t: Date.now() - t0, ...(await ev(where)) })
    if (f % 4 === 1 && f < 40) await shot(`move${s}-${String(f).padStart(2, '0')}`)
    if (
      f > 3 &&
      !frames.at(-1).travel &&
      frames.at(-1).wrote?.split('/')[0] === frames.at(-1).wrote?.split('/')[1] &&
      frames.at(-1).wrote !== '0/0'
    )
      break
    if (!frames.at(-1).travel && frames.filter((x) => !x.travel).length <= 4)
      await shot(`write${s}-${frames.filter((x) => !x.travel).length}`)
    await sleep(40)
  }
  await sleep(200)
  settled.push(await ev(where))
  await shot(`step${s}`)
  lines.push(
    `→ step ${s}: ${frames.map((x) => `${x.t}ms ptr ${x.ptr?.join(',')}${x.travel ? ' …' : ` gap ${x.gap} ${x.size} wrote ${x.wrote}`} open[${x.open}]`).join(' | ')}`,
  )
  lines.push(`step ${s} settled: ${JSON.stringify(settled.at(-1))}`)
}
await sleep(900)
lines.push('clicks: ' + JSON.stringify(await ev('window.__clicks')))
// back: each step's place again, the same as going forward
for (let s = n - 1; s >= 1; s--) {
  await key('ArrowLeft')
  await sleep(2200)
  const back = await ev(where),
    fwd = settled[s - 1]
  lines.push(
    `← step ${s}: ${JSON.stringify(back)} ${JSON.stringify(back.ptr) === JSON.stringify(fwd.ptr) && JSON.stringify(back.box) === JSON.stringify(fwd.box) && back.open === fwd.open ? 'SAME as forward' : `DIFFERS from forward ${JSON.stringify(fwd)}`}`,
  )
}
// the keys, and typing in the composer
const idx = async () =>
  await ev(
    `(() => { const f = document.querySelector('.xb-tourfollow'); return f ? f.dataset.step + ' / ' + f.dataset.steps : 'no tour' })()`,
  )
const seq = []
for (const k of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'Home', 'End']) {
  await key(k)
  await sleep(700)
  seq.push(`${k} → ${await idx()}`)
}
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await send('Input.insertText', { text: 'typing' })
await key('ArrowLeft')
await key('ArrowLeft')
await sleep(700)
seq.push(`typed "typing", ← ← in the composer → ${await idx()}`)
await ev(`(() => { const t = document.querySelector('textarea[data-composer]'); t.blur() })()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: stage[0], y: stage[1] + 1 })
await key('Escape')
await sleep(700)
seq.push(`Escape → ${await idx()}`)
lines.push('keys: ' + seq.join(' ; '))
// rapid presses: → → → ← with no wait between them end on step 3, the map as step 3 had it going forward
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: stage[0], y: stage[1] })
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await send('Input.insertText', { text: process.env.QUESTION ?? "Where's the problem?" })
await key('Enter')
await sleep(Number(process.env.REPLY_MS ?? 4500) + 1500)
for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
  await key(k)
  await sleep(60)
}
await sleep(2600)
const fast = await ev(where),
  slow = settled[2]
lines.push(
  `rapid → → → ←: ${JSON.stringify(fast)} ${fast.step === slow?.step && fast.open === slow?.open && JSON.stringify(fast.ptr) === JSON.stringify(slow?.ptr) ? 'SAME as step 3 going forward' : `DIFFERS from ${JSON.stringify(slow)}`}`,
)
console.log(lines.join('\n'))
process.exit(0)
