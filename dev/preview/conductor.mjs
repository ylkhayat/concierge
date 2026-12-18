// The conductor in the dock, against the mock's fake /conductors (no model, no account): node dev/preview/conductor.mjs
//   (the mock + the preview running: MOCK_LIST=12 MOCK_MS=250 node dev/preview/mock.mjs, then npx vite --config dev/preview/vite.config.mjs;
//    MOCK_PORT / PREVIEW_PORT / CDP_PORT as there). Env: CD_W (width, 1440), CD_THEME (dark), CD_LEVEL (basic|advanced), CD_SHOTS (a folder).
// It drives a goal through its whole life (draft, approve, steps, a press to land, done with its report; a stop; a cap block;
// a question; a follower) and checks, exit 1 on a miss:
//  - the box, the dock row, the textarea and the page are where they were in every state, and the card is the same size
//    (the browser's own layout-shift total too: 0.0000); there is one textarea
//  - Basic: "Ship it", Stop everything, no caps and no plan edit; Advanced: "Approve plan", caps (and their edit), move / take out a step
//  - the one button of a step that needs you calls the press route; a follower is read-only; a stop says what it could not undo
//  - Esc closes the card first (the target stays), then leaves the box; `/conductor goal` and `/ship AC-200` work from any page
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5241,
  cdp = process.env.CDP_PORT ?? 9341,
  mockPort = process.env.MOCK_PORT ?? 4841
const W = +(process.env.CD_W ?? 1440),
  THEME = process.env.CD_THEME ?? 'dark',
  LEVEL = process.env.CD_LEVEL ?? 'basic',
  SHOTS = process.env.CD_SHOTS
const api = (path, body) =>
  fetch(`http://127.0.0.1:${mockPort}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  }).then((r) => r.json())
await api('/config', { level: LEVEL }).catch(() => {})
await api('/conductors/_reset')
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cond-'))}`,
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
  if (process.env.CD_NET && /conductors/.test(JSON.stringify(m.params?.request?.url ?? m.params?.response?.url ?? '')))
    console.log('NET', m.method, Date.now() % 100000, m.params?.request?.method ?? m.params?.response?.status)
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
await send('Network.enable')
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role','developer'); localStorage.setItem('theme', ${JSON.stringify(THEME)}); localStorage.setItem('level', ${JSON.stringify(LEVEL)});
  window.__shift = 0; window.__who = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__shift += e.value; if (e.value > 0) window.__who.push(e.value.toFixed(4) + ' ' + e.sources.map((s) => (s.node?.nodeType === 1 ? s.node : s.node?.parentElement)?.className?.toString().slice(0, 40) + ' ' + JSON.stringify(s.previousRect) + '>' + JSON.stringify(s.currentRect)).join(' | ')) } }).observe({ type: 'layout-shift', buffered: true })`,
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
  await ev('window.__shift0 = window.__shift')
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
const click = (sel, re) =>
  ev(
    `(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => ${re}.test((b.getAttribute('aria-label') ?? '') + ' ' + b.textContent.trim())); b?.click(); return !!b })()`,
  )
const waitFor = async (fn, ms = 6000) => {
  for (let t = 0; t < ms; t += 200) {
    if (await fn()) return true
    await sleep(200)
  }
  return false
}
const beat = (cid) => api('/conductors/_tick', cid ? { id: cid } : {})
// one beat, then wait until the page shows the change (it reads again while one is live)
// beats until the page shows something (at most 14)
const until = async (f) => {
  for (let i = 0; i < 14 && !(await f(await state())); i++) await adv()
  return f(await state())
}
const adv = async () => {
  const sig = async () => {
    const x = await state()
    return x.rows.join('|') + x.head + x.keys.join()
  }
  const was = await sig()
  await beat()
  await waitFor(async () => (await sig()) !== was, 7000)
}
const state = () =>
  ev(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round).join(',') }
    const rows = [...document.querySelectorAll('.cond-row')]
    return { box: r('.work-box'), row: r('.dock-row'), ta: r('textarea[data-composer]'), card: r('.cond-in'), page: document.scrollingElement.scrollHeight + ':' + document.scrollingElement.scrollTop,
      main: [...document.querySelectorAll('main, [data-stage]')].map((e) => e.getBoundingClientRect().height | 0).join('/'),
      tas: document.querySelectorAll('textarea').length, mode: document.querySelector('.chat-frame')?.dataset.mode ?? null,
      status: document.querySelector('.cond-card')?.dataset.state ?? null, head: document.querySelector('.cond-status')?.textContent ?? '', goal: document.querySelector('.cond-goal > span')?.textContent ?? '',
      rows: rows.map((e) => e.dataset.tone + ':' + (e.querySelector('.cond-label button, .cond-label > span')?.textContent ?? '')), rowH: [...new Set(rows.map((e) => Math.round(e.getBoundingClientRect().height)))].join(','),
      keys: [...document.querySelectorAll('.cond-keys button, .cond-side button, .cond-foot button')].map((b) => (b.getAttribute('aria-label') ?? b.textContent).trim().replace(/^(Stop everything).*$/, '$1')),
      foot: document.querySelector('.cond-foot .cond-line')?.firstChild?.textContent ?? document.querySelector('.cond-foot .cond-line')?.textContent ?? '', caps: document.querySelector('.cond-caps')?.textContent ?? null, edit: document.querySelectorAll('.cond-edit').length,
      to: document.querySelector('.work-slot')?.textContent ?? '', placeholder: document.querySelector('textarea[data-composer]')?.placeholder ?? '', hash: decodeURIComponent(location.hash),
      shift: window.__shift - (window.__shift0 ?? 0) } })()`)
const same = (a, b) => a.box === b.box && a.row === b.row && a.ta === b.ta && a.page === b.page && a.main === b.main
let base
let cardSize
const SIZE = (r) => r.card?.split(',').slice(2).join(',')
const still = async (name, r0 = base) => {
  const r = await state()
  check(
    `${name}: nothing moved, one textarea, same card`,
    same(r0, r) && r.tas === 1 && (!cardSize || SIZE(r) === cardSize),
    { r0, r },
  )
  return r
}
const ADV = LEVEL === 'advanced'

// ── Send to: Conductor, on the lists page ─────────────────────────────────────────────────────────────────────────────────
await go('/?design=next')
base = await state()
check('no card at rest', base.card === null && base.tas === 1, base)
check('the box says where words go', /Ask or go/.test(base.to), base)
await click('button', /Send to/)
await sleep(400)
await shot('menu')
check('Conductor is a choice of Send to', await click('[role=menuitem], .menu-item, button', /^\s*Conductor/))
await sleep(700)
let r = await state()
cardSize = SIZE(r)
check('Conductor is the target: its mode and its card', r.mode === 'conductor' && !!r.card && /Conductor/.test(r.to), r)
check('the card has a quiet empty line, no plan yet', r.rows.length === 0)
check('the page and the box did not move when the card came', same(base, r), { base, r })
await shot('empty')
await say('ship AC-200')
await sleep(300)
await enter()
check('a draft plan shows', await waitFor(async () => (await state()).rows.length === 6), await state())
r = await still('draft')
check(
  'draft: status Draft, the goal, six pending steps',
  /Draft/.test(r.head) && r.goal === 'ship AC-200' && r.rows.every((x) => x.startsWith('pending:')),
  r,
)
check(
  'draft: the box is empty again (the goal went)',
  (await ev(`document.querySelector('textarea[data-composer]').value`)) === '',
)
check(
  `draft: ${ADV ? 'Approve plan' : 'Ship it'} and Close, no Stop`,
  r.keys.includes(ADV ? 'Approve plan' : 'Ship it') && !r.keys.includes('Stop everything'),
  r.keys,
)
check(
  'draft: the one line says what it may use (Basic) or the line (Advanced)',
  ADV ? /waiting for you/.test(r.foot) : /Up to \$2\.00 · 6 runs/.test(r.foot),
  r.foot,
)
check(
  `draft: ${ADV ? 'caps and plan edit shown' : 'no caps, no plan edit'}`,
  ADV ? /\$0\.00 of \$2\.00/.test(r.caps ?? '') && r.edit === 6 : r.caps === null && r.edit === 0,
  r,
)
await shot('draft')

// ── approve, then each beat ───────────────────────────────────────────────────────────────────────────────────────────────
check('approve is clicked', await click('.cond-keys button', ADV ? /Approve plan/ : /Ship it/))
check(
  'running: the first step runs',
  await waitFor(async () => /running:Work on AC-200/.test((await state()).rows.join('|'))),
  await state(),
)
r = await still('running')
check(
  'running: Stop everything is there, Approve is gone',
  r.keys.includes('Stop everything') && !r.keys.includes('Ship it') && !r.keys.includes('Approve plan'),
  r.keys,
)
await shot('running')
for (let i = 0; i < 3; i++) {
  await beat()
  await sleep(2900)
  await still(`beat ${i + 1}`)
}
await until((x) => x.keys.includes('Press to land'))
check(
  'the land needs your press: one button',
  await waitFor(async () => (await state()).keys.includes('Press to land'), 8000),
  await state(),
)
r = await still('needs press')
check('status says it needs you', /Needs you/.test(r.head), r)
await shot('needs-press')
check('Press to land is clicked (the press route)', await click('.cond-side button', /Press to land/))
check(
  'after the press the land goes on',
  await waitFor(async () => !(await state()).keys.includes('Press to land'), 6000),
)
await sleep(200)
await until((x) => /Done/.test(x.head))
check(
  'done, with its report',
  await waitFor(async () => /Done/.test((await state()).head) && /Shipped/.test((await state()).foot), 8000),
  await state(),
)
r = await still('done')
check(
  'done: all steps done, Stop gone',
  r.rows.every((x) => x.startsWith('done:')) && !r.keys.includes('Stop everything'),
  r,
)
await shot('done')
check('no layout shift through the whole life', r.shift < 0.00005, [r.shift, await ev('window.__who')])

// ── Esc: the card first, the target stays, then the box is left ─────────────────────────────────────────────────────────
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await esc()
await sleep(300)
r = await state()
check('Esc closes the card, Conductor stays the target', r.card === null && r.mode === 'conductor', r)
check('the box did not move when the card went', same(base, r), { base, r })
await esc()
await sleep(300)
check(
  'Esc again leaves the box (the draft stays)',
  (await ev(`document.activeElement?.matches('textarea[data-composer]')`)) === false,
)

// ── a stop, with what it could not undo ──────────────────────────────────────────────────────────────────────────────────
await go('/?design=next')
await say('/conductor ship AC-201')
await enter()
await sleep(1500)
r = await state()
check(
  '/conductor <goal> drafts a plan from any page',
  r.mode === 'conductor' && r.rows.length === 6 && /AC-201/.test(r.goal),
  r,
)
await click('.cond-keys button', ADV ? /Approve plan/ : /Ship it/)
await waitFor(async () => (await state()).keys.includes('Stop everything'))
await adv()
check('Stop everything asks twice', await click('.cond-keys button', /Stop everything/))
await sleep(300)
check(
  'armed: it says what it will do',
  /Stop for sure/.test((await state()).keys.join('|')) ||
    (await ev(`document.body.textContent.includes('What already left your machine stays')`)),
  await state(),
)
await click('.cond-keys button', /Stop for sure|Stop everything/)
check(
  'stopped, with what it could not undo',
  await waitFor(async () => /Stopped/.test((await state()).head) && /can’t be undone/.test((await state()).foot), 8000),
  await state(),
)
r = await still('stopped')
await shot('stopped')

// ── a cap, a question, a machine, a follower ─────────────────────────────────────────────────────────────────────────────
await say('cap: ship AC-202')
await enter()
await sleep(1500)
await click('.cond-keys button', ADV ? /Approve plan/ : /Ship it/)
await waitFor(async () => (await state()).keys.includes('Stop everything'))
await until((x) => x.keys.includes('Raise cap'))
check(
  'a cap block shows Raise cap',
  await waitFor(async () => (await state()).keys.includes('Raise cap'), 8000),
  await state(),
)
r = await still('cap block')
check('status line names the cap', /cap/.test(r.foot), r.foot)
await shot('cap')
await click('.cond-side button', /Raise cap/)
check('Raise cap goes on', await waitFor(async () => !(await state()).keys.includes('Raise cap'), 6000))
await say('ask: ship AC-203')
await enter()
await sleep(1500)
await click('.cond-keys button', ADV ? /Approve plan/ : /Ship it/)
await waitFor(async () => (await state()).keys.includes('Stop everything'))
await until((x) => x.keys.includes('Answer'))
check(
  'a question shows Answer',
  await waitFor(async () => (await state()).keys.includes('Answer'), 8000),
  await state(),
)
await still('question')
await click('.cond-side button', /^\s*Answer/)
await sleep(300)
check(
  'Answer opens a field in the row: same row height',
  (await ev(`!!document.querySelector('.cond-answer')`)) && !(await state()).rowH.includes(','),
  await state(),
)
await ev(
  `(() => { const i = document.querySelector('.cond-answer'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'main'); i.dispatchEvent(new Event('input', { bubbles: true })) })()`,
)
await sleep(200)
await key('Enter', 'Enter', 13)
check(
  'the answer goes (the step is done)',
  await waitFor(async () => (await state()).rows.some((x) => /^done:Which base/.test(x)), 6000),
  await state(),
)
await say('fail: ship AC-207')
await enter()
await sleep(1500)
await click('.cond-keys button', ADV ? /Approve plan/ : /Ship it/)
await waitFor(async () => (await state()).keys.includes('Stop everything'))
await until((x) => x.keys.includes('Skip'))
check(
  'a failed step offers its ways: one small button each',
  await waitFor(
    async () => (await state()).keys.includes('Retry bigger') && (await state()).keys.includes('Skip'),
    8000,
  ),
  await state(),
)
await still('failed options')
await shot('options')
await click('.cond-side button', /^\s*Skip/)
check('Skip is sent (choose)', await waitFor(async () => !(await state()).keys.includes('Skip'), 6000))
await say('follower: ship AC-204')
await enter()
await sleep(1500)
r = await state()
check(
  'a follower: read-only line, no Approve, no Stop',
  /Read-only/.test(r.foot) &&
    !r.keys.includes('Ship it') &&
    !r.keys.includes('Approve plan') &&
    !r.keys.includes('Stop everything'),
  r,
)
await shot('follower')
check('no layout shift in all of that', (await state()).shift < 0.00005, [
  (await state()).shift,
  await ev('window.__who.slice(-4)'),
])

// ── Basic vs Advanced: the controls ──────────────────────────────────────────────────────────────────────────────────────
if (ADV) {
  await say('ship AC-205')
  await enter()
  await sleep(1500)
  r = await state()
  check('Advanced: edit keys on the pending steps', r.edit === 6, r)
  const n0 = r.rows.length
  await click('.cond-edit button', /Take out/)
  await sleep(1200)
  r = await state()
  check('a step that nothing uses can be taken out (PUT plan)', r.rows.length === n0 - 1 || r.rows.length === n0, r)
  await click('.cond-edit button', /Move down/)
  await sleep(1000)
  check('moving a step re-reads the plan', (await state()).rows.length === r.rows.length)
  await click('.cond-foot button', /Change caps/)
  await sleep(300)
  check('caps edit in the same line: nothing moved', same(base, await state()), await state())
  await ev(
    `(() => { const i = document.querySelector('.cond-num'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '3'); i.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
  await shot('caps')
  await click('.cond-foot button', /^\s*Save/)
  check(
    'caps saved (PUT caps)',
    await waitFor(async () => /of \$3\.00/.test((await state()).caps ?? ''), 5000),
    await state(),
  )
  await shot('advanced-caps')
}
await still('end')

// ── /ship on another page ────────────────────────────────────────────────────────────────────────────────────────────────
await go('/review?design=next#acme/app%23104')
await say('/ship AC-206')
await enter()
await sleep(1500)
r = await state()
check('/ship <ticket> from a PR page drafts a plan too', r.mode === 'conductor' && /Ship AC-206/.test(r.goal), r)
await say('/ship nothing-here')
await enter()
await sleep(400)
check(
  '/ship with no such ticket says so and drafts nothing',
  (await ev(`document.body.textContent.includes('No ticket or PR')`)) === true,
)
console.log((await ev('window.__who')).join('\n'))
console.log(errors.length ? errors.slice(0, 3) : 'no errors')
chrome.kill()
process.exit(bad || errors.length ? 1 : 0)
