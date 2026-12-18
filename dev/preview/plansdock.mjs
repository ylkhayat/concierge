// Plans on the dock, at each width: node dev/preview/plansdock.mjs   (the mock with MOCK_LIST=12 MOCK_MS=250, the preview; PREVIEW_PORT
// default 5199; CDP_PORT default 9345; PLANS_WIDTHS, PLANS_LEVELS=basic,advanced, PLANS_SHOTS=a folder). Exit 1 when one fails.
// For each width and level it opens a plan and checks:
//  - the band's layout (src/next/dock/companion.ts): wide 2576/1920: lane 560 and the pane beside it; 1440: lane 480, pane beside;
//    1100: no pane beside, the plan is a tab of the lane; 820: the list is a pane of its own, the plan one column with the same tab
//  - the dock box is where Work puts it (x, width) and is the one textarea, whatever the plan
//  - nothing moves when the planner works (the mock's run: busy, its draft growing a change at a time, its reply landing):
//    the lane, the pane, the strip and the box keep their rects and the browser records no layout shift (0.0000)
//  - switching plan A -> B -> new -> A: the box keeps its rect and its node
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = +(process.env.CDP_PORT ?? 9345)
const WIDTHS = (process.env.PLANS_WIDTHS ?? '2576,1920,1440,1100,820').split(',').map(Number)
const LEVELS = (process.env.PLANS_LEVELS ?? 'basic,advanced').split(',')
const SHOTS = process.env.PLANS_SHOTS
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const WANT = {
  // [lane width, pane beside]
  wide: [560, true],
  mid: [480, true],
  tabbed: [undefined, false],
  single: [undefined, false],
}
const bandFor = (w) => {
  const box = w - 80
  return box >= 1700 ? 'wide' : box >= 1320 ? 'mid' : box >= 1020 ? 'tabbed' : 'single'
}
for (const w of WIDTHS)
  for (const level of LEVELS) {
    const chrome = spawn(
      process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        `--window-size=${w},900`,
        `--remote-debugging-port=${cdp}`,
        `--user-data-dir=${mkdtempSync(join(tmpdir(), 'pd-'))}`,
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
    const wait4 = new Map()
    const errors = []
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data)
      if (m.id && wait4.has(m.id)) (wait4.get(m.id)(m.result), wait4.delete(m.id))
      if (m.method === 'Runtime.exceptionThrown')
        errors.push(m.params.exceptionDetails?.exception?.description ?? 'error')
    })
    const send = (method, params = {}) =>
      new Promise((r) => {
        const i = ++id
        wait4.set(i, r)
        ws.send(JSON.stringify({ id: i, method, params }))
      })
    const ev = async (x) =>
      (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }))?.result?.value
    await send('Runtime.enable')
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('role','developer'); localStorage.setItem('theme','${process.env.PLANS_THEME ?? 'dark'}'); localStorage.setItem('level','${level === 'advanced' ? 'advanced' : 'basic'}')
      // layout shifts, the conversation's own feed apart: its lines moving up as a reply comes in (it is pinned to the newest line)
      // is what a conversation does, and the plan's own nodes (the board's boxes) are what the planner is drawing; what is counted is
      // everything else (the tabs, the pane, the strip, the board's bar, the box)
      window.__shift = 0; window.__feed = 0
      new PerformanceObserver((l) => { for (const e of l.getEntries()) {
        const inFeed = e.sources.length > 0 && e.sources.every((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return !!n?.closest('.companion-lane .overflow-y-auto, .pb-box, .pb-stream') })
        if (inFeed) window.__feed += e.value; else window.__shift += e.value } }).observe({ type: 'layout-shift', buffered: true })`,
    })
    const go = async (path) => {
      await send('Page.navigate', { url: `http://localhost:${port}${path}` })
      await sleep(4500)
      await ev(
        'window.__shift = 0; window.__feed = 0; window.__ta = document.querySelector("textarea[data-composer]"); 0',
      )
    }
    const shot = async (name) => {
      if (!SHOTS) return
      const r = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(
        join(SHOTS, `${name}-${w}-${process.env.PLANS_THEME ?? 'dark'}${level === 'advanced' ? '-adv' : ''}.png`),
        Buffer.from(r.data, 'base64'),
      )
    }
    const rects = () =>
      ev(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10).join(',') }
        return { box: r('.work-box'), row: r('.dock-row'), lane: r('.companion-lane'), pane: r('.companion-pane'), strip: r('[data-strip]'), tabs: r('.companion-lane [role=tablist]'),
          n: document.querySelectorAll('textarea[data-composer]').length, same: window.__ta === document.querySelector('textarea[data-composer]'),
          mode: document.querySelector('.chat-frame')?.dataset.mode, owner: document.querySelector('.dock-row')?.dataset.owner, shift: window.__shift,
          band: document.querySelector('.companion')?.dataset.band, beside: document.querySelector('.companion')?.hasAttribute('data-beside'),
          planTab: [...document.querySelectorAll('.companion-lane [role=tab]')].some((t) => t.textContent.trim() === 'Plan'), kind: document.querySelector('[data-strip]')?.dataset.strip } })()`)
    const tag = `${w} ${level}`
    const band = bandFor(w)
    // ── a plan, at this width ──
    await go('/plans?design=next&plan=p1')
    let r = await rects()
    // the dock box where Work puts it: the main column's centre, --dock-w (or the column less its padding)
    const work = await (async () => {
      await go('/review?design=next#acme/app%23104')
      return (await rects()).box
    })()
    await go('/plans?design=next&plan=p1')
    r = await rects()
    check(`${tag}: the dock box is where Work puts it`, r.box === work, { plans: r.box, work })
    check(
      `${tag}: one textarea, the planner's (mode plan, owner plans:p1)`,
      r.n === 1 && r.mode === 'plan' && r.owner === 'plans:p1',
      r,
    )
    check(`${tag}: band ${band}`, r.band === band, r)
    const [laneW, beside] = WANT[band]
    const zoom = await ev('Number(document.documentElement.style.zoom) || 1') // (a very wide window is drawn larger: main.tsx)
    check(
      `${tag}: lane ${laneW ?? 'fills'}, the plan ${beside ? 'beside it' : 'a tab of it'}`,
      !!r.beside === beside &&
        (laneW === undefined || Math.abs(+r.lane.split(',')[2] - laneW * zoom) < 1) &&
        !!r.planTab === !beside,
      r,
    )
    check(`${tag}: no layout shift once drawn`, r.shift < 0.00005, r.shift)
    await shot('plan')
    if (!beside) {
      await ev(
        `[...document.querySelectorAll('.companion-lane [role=tab]')].find((t) => t.textContent.trim() === 'Plan')?.click()`,
      )
      await sleep(700)
      const t = await rects()
      check(
        `${tag}: the Plan tab shows the plan (strip there), the tabs and the box did not move`,
        !!t.strip && t.tabs === r.tabs && t.box === r.box,
        t,
      )
      await shot('plan-tab')
    }
    // ── the planner works: nothing moves ──
    const before = await rects()
    await ev(
      `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'add a spike for the billing provider'); t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })()`,
    )
    const seen = []
    for (let i = 0; i < 9; i++) {
      await sleep(450)
      seen.push(await rects())
      if (i === 3) await shot('plan-working')
    }
    const stripOk = !beside && !before.strip ? true : seen.every((s) => s.strip === seen[0].strip)
    check(
      `${tag}: while the planner works the box, the lane and the pane keep their rects`,
      seen.every((s) => s.box === before.box && s.lane === before.lane && (!beside || s.pane === before.pane)),
      { before, seen: seen.map((s) => [s.box, s.lane, s.pane]) },
    )
    check(
      `${tag}: the strip is one place in every state of the run`,
      stripOk,
      seen.map((s) => [s.kind, s.strip]),
    )
    check(`${tag}: no layout shift through the run`, seen.at(-1).shift < 0.00005, seen.at(-1).shift)
    // ── plan A -> B -> new -> A ──
    // (an in-app switch: the list's rows, where the list is beside; else by the url, which is a page load)
    if (beside || band === 'tabbed') {
      await ev(`window.__ta = document.querySelector('textarea[data-composer]'); 0`)
      const sw = []
      for (const k of [2, 1]) {
        await ev(`document.querySelector('nav[aria-label=Plans]')?.querySelectorAll('[data-nav]')[${k}]?.click()`)
        await sleep(1800)
        sw.push(await rects())
      }
      await ev(
        `[...document.querySelectorAll('nav[aria-label=Plans] button')].find((b) => b.getAttribute('aria-label') === 'New plan')?.click()`,
      )
      await sleep(1800)
      sw.push(await rects())
      check(
        `${tag}: switching plan, plan, new plan: the box keeps its rect and its node`,
        sw.every((s) => s.box === before.box && s.same && s.n === 1),
        sw,
      )
      check(
        `${tag}: the new plan is the planner's box too (owner plans:new)`,
        sw.at(-1).owner === 'plans:new' && sw.at(-1).mode === 'plan',
        sw.at(-1),
      )
      check(`${tag}: no layout shift in the switches`, sw.at(-1).shift < 0.00005, sw.at(-1).shift)
      await shot('plan-new')
    }
    check(`${tag}: no errors`, errors.length === 0, errors.slice(0, 2))
    chrome.kill()
    await sleep(300)
  }
process.exit(bad ? 1 : 0)
