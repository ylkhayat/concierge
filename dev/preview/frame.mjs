// The chat frame's measures: node dev/preview/frame.mjs [out.json]   (the preview running, PREVIEW_PORT default 5199)
// For each width, on a PR and a ticket, in each mode, the frame's box (x, y, w, h) and the edges it shares with the page's
// header: the title (the header's content edge) and the tab strip at its left, the header's last control ("More") at its right. It prints one
// line per width and says whether the box is the same in every mode and every page, and whether its left and right edges
// are the header's. CDP_PORT: the port Chrome is driven through (default 9335).
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9335
const WIDTHS = (process.env.FRAME_WIDTHS ?? '1920,1440,1100,820,768').split(',').map(Number)
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'frame-'))}`,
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
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && wait4.has(m.id)) (wait4.get(m.id)(m.result), wait4.delete(m.id))
})
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id
    wait4.set(i, r)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value
await send('Runtime.enable')
await send('Page.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('role','developer')` })
const PAGES = [
  ['pr-104', '/review?design=next#acme/app%23104', ['activity', 'board', 'explain', 'check']],
  ['pr-107', '/review?design=next#acme/app%23107', ['activity', 'board', 'stack']],
  ['ticket-200', '/ship?design=next#AC-200', ['activity', 'board', 'ticket']],
]
const measure = `(() => {
  const box = (el) => { const r = el?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10) : null }
  const vis = (s) => [...document.querySelectorAll(s)].find((e) => e.checkVisibility())
  const f = vis('.work-foot .work-box')
  return { frame: box(f), mode: vis('.work-foot')?.dataset.mode, chip: vis('.work-mode')?.textContent,
    crumb: (() => { const h = vis('.work-head'); return h && Math.round((h.getBoundingClientRect().x + parseFloat(getComputedStyle(h).paddingLeft)) * 10) / 10 })(), strip: box(vis('.work-slides'))?.[0], more: (() => { const b = box(vis('.work-row1 [aria-label="More actions"]')); return b && b[0] + b[2] })(),
    stage: box(vis('.work-stage')),
    ctl: Object.fromEntries([...document.querySelectorAll('.work-foot [data-control]')].filter((e) => e.checkVisibility()).map((e) => [e.dataset.control, box(e)?.slice(0, 3)])) }
})()`
const out = []
let bad = 0
for (const w of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
  const rects = []
  for (const [name, path, modes] of PAGES) {
    await send('Page.navigate', { url: `http://localhost:${port}${path}` })
    await sleep(4500)
    for (const m of modes) {
      await ev(
        `(() => { const t = [...document.querySelectorAll('.work-slides [role=tab]')].find((t) => t.dataset.pane === ${JSON.stringify(m)} || t.textContent.toLowerCase().startsWith(${JSON.stringify(m)})); t?.click() })()`,
      )
      await sleep(600)
      const r = await ev(measure)
      out.push({ w, name, want: m, ...r })
      rects.push(r)
    }
  }
  if (rects.some((r) => !r.frame)) {
    console.log(`${w}px  NO FRAME in ${rects.filter((r) => !r.frame).length} states`)
    bad++
    continue
  }
  const same = rects.every((r) => r.frame.join() === rects[0].frame.join())
  const left = rects.every((r) => Math.abs(r.frame[0] - r.crumb) <= 0.5 && Math.abs(r.frame[0] - r.strip) <= 0.5)
  const right = rects.every((r) => r.more == null || Math.abs(r.frame[0] + r.frame[2] - r.more) <= 12) // (More is an icon button: its box ends a hair inside the padding)
  const sameLR = rects.every(
    (r) => r.frame[0] === rects[0].frame[0] && r.frame[0] + r.frame[2] === rects[0].frame[0] + rects[0].frame[2],
  )
  const ctlSame = rects.every((r) => JSON.stringify(r.ctl) === JSON.stringify(rects[0].ctl))
  if (!same || !left || !sameLR || !ctlSame) bad++
  console.log(
    `${w}px  frame ${rects[0].frame?.join(',')}  same in ${rects.length} states: ${same}  left = title = tabs: ${left}  right ~ More: ${right}  header controls same: ${ctlSame} ${JSON.stringify(rects[0].ctl)}`,
  )
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1))
chrome.kill()
process.exit(bad ? 1 : 0)
