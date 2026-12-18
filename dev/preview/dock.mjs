// The dock's behaviour, driven through real key events: node dev/preview/dock.mjs   (the preview running with the mock:
// MOCK_LIST=12, PREVIEW_PORT default 5199; CDP_PORT default 9336). It checks, and exits 1 when one fails:
//  - the box is the same DOM node across pages, tabs and modes, there is one of it, and it has the focus after each move
//  - a hand-over between kept-alive pages (Open.tsx, Activity) is one step: at most one registrant at any time, and the box
//    never shows the shell's own face between two pages
//  - drafts are per target (typed on PR 104, intact after 107 and back)
//  - shortcuts win over type-to-focus (j does not type), any other key types, c focuses
//  - Plans is a page of the dock: "/plans" goes there in the same box (same DOM node as on Work and Inbox), the box is the planner's
//    (mode Plan, owner plans:<id>), a draft is per plan (typed in one, back after the other), words go to the plan's say and
//    nothing else, "?" asks the assistant instead, and the box is still the one node after "/inbox" and "/work" and back
//  - Design is a page of the dock (role design, the default here): "/design", "/tokens" and "/components" open its views in the same box (one
//    textarea node across Work, Plans, Design and Inbox), the box is the designer's (mode Design, owner design:<what is open>), a draft is
//    per thing open (typed on the PR, not on tokens, back with the PR), words go to the design route (one say each) and nowhere else, "?" asks the
//    assistant, and the box is the same node after "/inbox" and back
//  - slash navigation ("/board", "/pr 107", "/ticket AC-200") and the router's words ("open the board", "show me PR 104")
//    move without sending anything to the agent, say "Moved to …" in the status slot and Esc/Back returns
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const port = process.env.PREVIEW_PORT ?? 5199,
  cdp = process.env.CDP_PORT ?? 9336
const W = +(process.env.DOCK_W ?? 1440)
const SHOTS = process.env.DOCK_SHOTS // a folder: the screenshots of the states, as the checks go
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},900`,
    `--remote-debugging-port=${cdp}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dock-'))}`,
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
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `localStorage.setItem('role', ${JSON.stringify(process.env.DOCK_ROLE ?? 'design')}); localStorage.setItem('level', ${JSON.stringify(process.env.DOCK_LEVEL ?? 'advanced')}); localStorage.setItem('theme', ${JSON.stringify(process.env.DOCK_THEME ?? 'dark')})`,
})
const key = async (k, o = {}) => {
  const text = k.length === 1 ? k : undefined
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: k,
    code: o.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
    text,
    windowsVirtualKeyCode: o.vk ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0),
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: k,
    code: o.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
  })
}
const type = async (s) => {
  for (const c of s) await key(c, c === ' ' ? { code: 'Space', vk: 32 } : {})
}
const enter = () => key('Enter', { code: 'Enter', vk: 13 })
const esc = () => key('Escape', { code: 'Escape', vk: 27 })
const state = () =>
  ev(`(() => { const t = document.querySelector('textarea[data-composer]'); const r = document.querySelector('.dock-row'); const d = window.__dock ?? {}
  return { value: t?.value, focused: document.activeElement === t, same: window.__ta ? window.__ta === t : null, n: document.querySelectorAll('textarea[data-composer]').length,
   owner: r?.dataset.owner, mode: r?.querySelector('.dock')?.dataset.mode, chip: r?.querySelector('.work-mode')?.textContent, note: r?.querySelector('.work-note')?.textContent ?? '',
   max: d.max, fallback: d.fallback, renders: d.renders, hash: decodeURIComponent(location.hash), replies: performance.getEntriesByType('resource').filter((e) => /\\/(reply|steer|lane)/.test(e.name)).length } })()`)
const shot = async (name) => {
  if (!SHOTS) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.data, 'base64'))
}
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
}
const go = async (path) => {
  await send('Page.navigate', { url: `http://localhost:${port}${path}` })
  await sleep(5500)
}

await go('/review?design=next#acme/app%23104')
let s = await state()
check('the box has the focus when the page opens', s.focused, s)
check('one textarea, owned by the PR page', s.n === 1 && s.owner === 'work:acme/app#104', s)
await ev(`(window.__ta = document.querySelector('textarea[data-composer]'), 0)`)
const base = (await state()).replies // (the page's own reads at load: what the checks count against)

// type anywhere: shortcuts win. (A Board tour showing holds the keys, by design: the mock keeps the answers earlier runs asked for,
// and a PR with an answer opens on its tour, so end it first; the rule itself is in dock.test.ts 'never over ... a tour'.)
if (await ev(`!!document.querySelector('[data-touring]')`)) {
  await esc()
  await sleep(300)
  check('a tour that opened with the page ends on Esc', !(await ev(`!!document.querySelector('[data-touring]')`)))
}
await ev(`document.activeElement.blur()`)
await key('j')
s = await state()
check('j keeps its meaning (not typed, box not focused)', !s.focused && s.value === '', s)
await key('x')
s = await state()
check('another letter focuses the box and types', s.focused && s.value === 'x', s)
await ev(`document.activeElement.blur()`)
await key('c')
s = await state()
check('c focuses the box without typing', s.focused && s.value === 'x', s)
await type('yz')

// drafts per target, the same node across targets, hand-over in one step
const d0 = await state()
await ev(`document.querySelector('textarea[data-composer]').select()`)
await type('hello ')
await key('Escape', { code: 'Escape' })
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await ev(
  `(() => { const t = document.querySelector('textarea[data-composer]'); t.setSelectionRange(t.value.length, t.value.length) })()`,
)
s = await state()
check('draft typed on PR 104', s.value.includes('hello'), s)
const draft104 = s.value
// draft per target: another PR opened from the list has its own, and the first is intact on return
await ev(`document.querySelector('[data-inbox-row="acme/app#105"]')?.click()`)
await sleep(1200)
s = await state()
check(
  'PR 105 opened from its row: the same node, focused, its own empty draft, one registrant',
  s.hash.includes('#105') && s.same && s.focused && s.value === '' && s.max === 1,
  s,
)
check('no empty frame between two kept-alive pages', s.fallback === d0.fallback, {
  before: d0.fallback,
  after: s.fallback,
})
await type('other words')
await ev(`document.querySelector('[data-inbox-row="acme/app#104"]')?.click()`)
await sleep(1200)
s = await state()
check('back on PR 104 its draft is intact', s.value === draft104 && s.same && s.focused, s)
await ev(`document.querySelector('[data-inbox-row="acme/app#105"]')?.click()`)
await sleep(900)
s = await state()
check('and PR 105 still has its own', s.value === 'other words', s)
await ev(`document.querySelector('[data-inbox-row="acme/app#104"]')?.click()`)
await sleep(900)
// slash: /pr
await ev(
  `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, '/pr 107'); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
)
await sleep(300)
await shot('slash-pr')
await enter()
await sleep(1200)
s = await state()
check(
  '/pr 107: opened, same node, focused, "Moved to PR 107", nothing sent',
  s.hash.includes('#107') && s.same && s.focused && /Moved to PR 107/.test(s.note) && s.replies === base,
  s,
)
await shot('moved-pr')
await esc()
await sleep(1000)
s = await state()
check('Esc goes Back to PR 104', s.hash.includes('#104') && s.same, s)
await ev(
  `(() => { const t = document.querySelector('textarea[data-composer]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
)

// the router and slash navigation inside the page
const say = async (t) => {
  await ev(
    `(() => { const t = document.querySelector('textarea[data-composer]'); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(t)}); t.dispatchEvent(new Event('input', { bubbles: true })) })()`,
  )
  await sleep(150)
}
await say('open the board')
await enter()
await sleep(900)
s = await state()
check(
  '"open the board" moves to Board, sends nothing, clears the words',
  s.mode === 'board' && s.replies === base && s.value === '' && /Moved to Board/.test(s.note) && s.focused,
  s,
)
await shot('moved-board')
await esc()
await sleep(700)
s = await state()
check('Esc undoes the move', s.mode === 'activity' && s.focused, s)
await say('/check')
await enter()
await sleep(900)
s = await state()
check('/check goes to Check', s.mode === 'check' && s.replies === base, s)
await say('/')
await sleep(300)
await shot('slash-list')
await say('')
await say('show me PR 107')
await enter()
await sleep(1200)
s = await state()
check('"show me PR 107" opens it', s.hash.includes('#107') && s.replies === base, s)
await say('/ticket AC-200')
await enter()
await sleep(1500)
s = await state()
check('/ticket AC-200 opens the ticket; the box is the same node', /AC-200/.test(s.hash) && s.same && s.focused, s)
await say('/pr 9999')
await enter()
await sleep(500)
s = await state()
check(
  '/pr 9999 says so and sends nothing (words kept)',
  /No PR/.test(s.note) && s.replies === base && s.value === '/pr 9999',
  s,
)
await say('')
await say('why is the board empty?')
s = await state()
check('a question about the board is not a move', s.value.startsWith('why') && s.hash.includes('AC-200'), s)
await say('')
// Plans: the same box, the planner's, a draft per plan, words to its say
// (counted by wrapping fetch: the browser's resource timing keeps 250 entries, and a long session has used them)
await ev(
  `window.__says = 0; const f = window.fetch; window.fetch = (u, i) => { if (i?.method === 'POST' && /\\/plans\\/[^/]+\\/say/.test(String(u))) window.__says++; return f(u, i) }; 0`,
)
const sayCount = () => ev(`window.__says`)
const planNav = (i) =>
  ev(`document.querySelector('nav[aria-label=Plans]')?.querySelectorAll('[data-nav]')[${i}]?.click()`)
const path = () => ev(`location.pathname`)
await say('/plans')
await enter()
await sleep(2500)
s = await state()
check(
  '/plans: Plans opens, the box is the same node, focused, in Plan mode, owned by the plan',
  (await path()).includes('plans') && s.same && s.focused && s.mode === 'plan' && /^plans:/.test(s.owner) && s.n === 1,
  { ...s, path: await path() },
)
await shot('plans')
await planNav(1) // Seat pausing (p1)
await sleep(2500)
s = await state()
check(
  'a plan opened from the list: same node, owner plans:p1, empty draft',
  s.same && s.owner === 'plans:p1' && s.value === '' && s.n === 1,
  s,
)
await ev(`document.querySelector('textarea[data-composer]').focus()`)
await type('words for plan one')
await planNav(2) // another plan
await sleep(2500)
s = await state()
check(
  'another plan: the same node, its own (empty) draft, one registrant',
  s.same && s.owner === 'plans:p2' && s.value === '' && s.max === 1,
  s,
)
await type('words for plan two')
await planNav(1)
await sleep(2500)
s = await state()
check(
  'back on the first plan its draft is intact, in the box',
  s.same && s.owner === 'plans:p1' && s.value === 'words for plan one',
  s,
)
const says0 = await sayCount()
await say('?')
await say('? what needs me here')
await enter()
await sleep(1500)
check(
  '"?" asks the assistant: the planner is not told',
  (await sayCount()) === says0 && (await ev(`!!document.querySelector('[data-assistant]')`)),
  {
    says: await sayCount(),
    before: says0,
  },
)
await esc()
await say('')
await say('add a spike for the billing provider')
await enter()
await sleep(1200)
s = await state()
check(
  'plain words on a plan go to the planner (one say), the box empties and keeps the focus',
  (await sayCount()) === says0 + 1 && s.value === '' && s.focused && s.same,
  { says: await sayCount(), before: says0, s },
)
await sleep(3500)
await say('/inbox')
await enter()
await sleep(2000)
s = await state()
check('/inbox: the same node', s.same && s.n === 1 && s.focused, s)
await say('/work')
await enter()
await sleep(2000)
s = await state()
check('/work: the same node', s.same && s.n === 1, s)
await say('/plans')
await enter()
await sleep(2500)
s = await state()
check('and /plans again: the same node, Plan mode', s.same && s.mode === 'plan' && s.n === 1 && s.focused, s)
await say('')
// Design: the same box, the designer's, a draft per thing open, words to the design routes (counted by wrapping fetch)
await ev(
  `window.__dsays = []; const f2 = window.fetch; window.fetch = (u, i) => { if (i?.method === 'POST' && /\\/(visuals\\/(repos|chat|tokens)|prs\\/[^/]+\\/visuals)/.test(String(u)) && /"say"/.test(String(i.body ?? ''))) window.__dsays.push(decodeURIComponent(String(u))); return f2(u, i) }; 0`,
)
const dsays = () => ev(`window.__dsays.length`)
await say('/design')
await enter()
await sleep(2500)
s = await state()
check(
  '/design: Design opens, the box is the same node, focused, in Design mode, owned by what is open',
  (await path()).includes('design') &&
    s.same &&
    s.focused &&
    s.mode === 'design' &&
    /^design:/.test(s.owner) &&
    s.n === 1,
  { ...s, path: await path() },
)
check(
  'the box says where words go: The designer',
  await ev(`document.querySelector('.dock-row[data-dock]').textContent.includes('The designer')`),
)
await shot('design')
const d1 = s.owner
await say('only on the PR')
// a draft per thing open: the map's row, then back to the PR's
const row = (t) =>
  ev(
    `[...document.querySelectorAll('nav[aria-label=Design] button, nav[aria-label=Design] a')].find((e) => e.textContent.includes(${JSON.stringify(t)}))?.click()`,
  )
await row('9 screens')
await sleep(1500)
s = await state()
check(
  'the map opened from the list: the same node, its own target and an empty draft',
  s.same && /^design:map:/.test(s.owner) && s.owner !== d1 && s.value === '' && s.n === 1,
  s,
)
await row('Captured for its latest')
await sleep(1500)
s = await state()
check('back on the PR its draft is intact', s.same && s.owner === d1 && s.value === 'only on the PR', s)
await say('/tokens')
await enter()
await sleep(2500)
s = await state()
check(
  '/tokens: the tokens view, same node, a target of its own with an empty draft',
  (await path()).includes('/design/tokens') &&
    s.same &&
    s.mode === 'design' &&
    /^design:tokens:/.test(s.owner) &&
    s.owner !== d1 &&
    s.value === '' &&
    s.n === 1,
  { ...s, path: await path() },
)
await say('/components')
await enter()
await sleep(2500)
s = await state()
check(
  '/components: the components view, same node, its own target',
  s.same && /^design:components:/.test(s.owner) && s.n === 1,
  s,
)
await say('/design')
await enter()
await sleep(2500)
s = await state()
check(
  '/design again: the map view, Design mode, the same node',
  s.same && s.mode === 'design' && s.n === 1 && !(await path()).includes('/design/'),
  { ...s, path: await path() },
)
await say('')
await say('?what is open')
await enter()
await sleep(1500)
check(
  '"?" asks the assistant: the designer is not told',
  (await dsays()) === 0 && (await ev(`!!document.querySelector('[data-assistant]')`)),
  { says: await dsays() },
)
await esc()
await say('')
await say('also at phone width')
await enter()
await sleep(1500)
s = await state()
check(
  'plain words on a PR in Design go to its design route (one say), the box empties and keeps the focus',
  (await dsays()) === 1 && s.value === '' && s.focused && s.same,
  { says: await ev(`window.__dsays`), s },
)
await sleep(2500)
await say('/inbox')
await enter()
await sleep(2000)
s = await state()
check('/inbox from Design: the same node', s.same && s.n === 1 && s.focused, s)
await say('/design')
await enter()
await sleep(2500)
s = await state()
check('and /design again: the same node, Design mode', s.same && s.mode === 'design' && s.n === 1 && s.focused, s)
await say('')
// pages with no composer: the shell's own face
await ev(`document.querySelector('textarea[data-composer]').blur()`)
await go('/running?design=next')
s = await state()
check('Agents: the box is there, the shell’s own, and focused', s.owner === '' && s.mode === 'app' && s.n === 1, s)
check('no errors', errors.length === 0, errors.slice(0, 3))
await shot('agents')
chrome.kill()
process.exit(bad ? 1 : 0)
