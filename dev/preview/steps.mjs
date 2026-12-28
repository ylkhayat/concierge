// What is done on a screen before it is looked at: a state that only a press opens (a list, a card's notes, a button
// that failed) has no address of its own. The fifth word of a line of screens.mjs is its steps, in order:
//   { press: '<selector>', says?: '<words>', type?: '<words>', inPlace?: true }
// `press` is a real press of the mouse in the middle of the first element the selector finds that is seen (and whose
// words or label hold `says`). What it opens lies over the page, so nothing around it may move (`push` of
// src/design/audit/predicates.ts); `inPlace` says of a press that opens a part of the page itself (a card's own
// editor) that what is under it makes room. `type`: the words written where the press put the cursor.
//   { wait: '<selector>', still: ['<selector>', …], starts?: ['<selector>', …] }
// `wait`: nothing is pressed; what is still being read arrives (the first element the selector finds). What `still`
// names was there before it and is where it was, and as wide: a page says while it loads only what the answer keeps.
// `starts`: the same for what is as wide as its words (a count): where it starts, and not its width.
//   { key: 'ArrowRight', still: '<selector>' }
// `key` is a real key with the focus on the page itself; `still` names what may not move because of it, while it runs
// and after (a page of the Board slides: the head, the tabs and the chat box stand).
//   { key: 'x', stay: true }
// `stay`: the focus stays where the last key left it (a list walked by its keys); nothing is held still.
//   { there: '<selector>', says?: '<words>' }
// `there`: nothing is done; what the steps before it led to is on the page.
import { sleep } from './cdp.mjs'

const FIND = (s) => `(() => {
  const says = ${JSON.stringify(s.says ?? '')}
  const el = [...document.querySelectorAll(${JSON.stringify(s.press)})].find((e) =>
    e.checkVisibility({ visibilityProperty: true }) && (!says || ((e.getAttribute('aria-label') ?? '') + ' ' + e.textContent).includes(says)))
  if (!el) return null
  const at = el.getBoundingClientRect()
  if (at.top < 0 || at.bottom > innerHeight) el.scrollIntoView({ block: 'center' })
  const r = el.getBoundingClientRect()
  window.__step = el
  return [r.left + r.width / 2, r.top + r.height / 2]
})()`

const STAND = ({ still, starts = [] }) => `${JSON.stringify([...still, ...starts])}.map((sel, i) => {
  const e = document.querySelector(sel)
  if (!e) return null
  const r = e.getBoundingClientRect()
  return [r.x, r.y, ...(i < ${still.length} ? [r.width] : [])].map(Math.round).join()
})`
async function arrive(s, { js, settle }) {
  const all = [...s.still, ...(s.starts ?? [])],
    here = `!!document.querySelector(${JSON.stringify(s.wait)})`
  const early = [{ rule: 'error', say: `${s.wait} was there before what it must not move: nothing was seen to arrive` }]
  // (the page itself is still starting: what is held to its place is all there first)
  let before
  for (let i = 0; i < 80; i++) {
    if (await js(here)) return early
    before = await js(STAND(s))
    if (before?.every(Boolean)) break
    await sleep(100)
  }
  const none = all.filter((_, i) => !before?.[i])
  if (none.length) return [{ rule: 'error', say: `not on the page while it loads: ${none.join(', ')}` }]
  await sleep(300)
  before = await js(STAND(s))
  if (await js(here)) return early
  await js(`fetch('/api/arrive', { method: 'POST', body: '{}' }).then((r) => r.ok)`) // (the mock holds the lists until now)
  for (let i = 0; i < 100 && !(await js(here)); i++) await sleep(150)
  if (!(await js(here))) return [{ rule: 'error', say: `${s.wait} did not arrive` }]
  await settle(300, 4000)
  const after = await js(STAND(s))
  return all.flatMap((sel, i) =>
    after[i] === before[i]
      ? []
      : [
          {
            rule: 'shift',
            say: `${sel} stood at ${before[i]} (x, y, and its width), and at ${after[i]} once ${s.wait} came`,
          },
        ],
  )
}

const CODE = { ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, Enter: 13, Escape: 27 }
const BOXES = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => {
  const r = e.getBoundingClientRect()
  return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(' ')
})`
/** A key, and what stands still under it: looked at half way through and once it is over. */
async function keyed(s, { send, js, settle }) {
  if (!s.stay) await js('document.activeElement?.blur()')
  const before = s.still && (await js(BOXES(s.still)))
  if (s.still && !before?.length)
    return [{ rule: 'error', say: `no step: nothing at ${s.still} to hold still under ${s.key}` }]
  const key = { key: s.key, code: s.key, windowsVirtualKeyCode: CODE[s.key] ?? s.key.toUpperCase().charCodeAt(0) }
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
  const wrong = []
  if (!before) {
    await settle(300, 4000)
    return wrong
  }
  for (const [when, wait] of [
    ['half way', () => sleep(120)],
    ['after', () => settle(300, 4000)],
  ]) {
    await wait()
    const now = await js(BOXES(s.still))
    if (now.join() !== before.join())
      wrong.push({
        rule: 'push',
        say: `${s.key} moved what stands still, ${when}: ${before.join(', ')} → ${now.join(', ')}`,
      })
  }
  return wrong
}

/**
 * Takes the steps of a screen in the page. `send` sends a CDP method, `js` evaluates (a promise is awaited), `settle`
 * waits until the page holds still. Answers what went wrong, a line each: a step whose control is not there, and a
 * press that moved what is around it.
 */
export async function take(steps, { send, js, settle }) {
  const wrong = []
  for (const s of steps ?? []) {
    if (s.wait) {
      wrong.push(...(await arrive(s, { js, settle })))
      continue
    }
    if (s.key) {
      wrong.push(...(await keyed(s, { send, js, settle })))
      continue
    }
    if (s.there) {
      let seen
      for (let i = 0; i < 40 && !(seen = await js(FIND({ press: s.there, says: s.says }))); i++) await sleep(150)
      if (!seen)
        wrong.push({ rule: 'error', say: `not there after its steps: ${s.there}${s.says ? ` "${s.says}"` : ''}` })
      continue
    }
    let at
    for (let i = 0; i < 40 && !at; i++) {
      at = await js(FIND(s))
      if (!at) await sleep(150)
    }
    if (!at) {
      wrong.push({ rule: 'error', say: `no step: nothing to press at ${s.press}${s.says ? ` "${s.says}"` : ''}` })
      break
    }
    const [x, y] = at
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await sleep(200) // (what a resting pointer shows is there before the press, not because of it)
    // (what moves by itself, the turning mark of an agent at work, is not moved by the press)
    await js(
      `import('/src/design/audit/predicates.ts').then(async (m) => {
        window.__rules = m
        const first = m.places(document)
        await new Promise((r) => setTimeout(r, 100))
        window.__before = m.places(document)
        window.__still = new Set(m.movedOf(first, window.__before, 0.1))
      })`,
    )
    const press = { x, y, button: 'left', clickCount: 1 }
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...press })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press })
    if (s.type) await send('Input.insertText', { text: s.type })
    await settle(s.type ? 600 : 300, 4000) // (what reads the words waits for a pause in them)
    if (s.inPlace) continue
    const moved = await js(
      `window.__rules.pushed(window.__step, window.__before, document, window.__still).map((f) => f.say)`,
    )
    for (const say of moved ?? ['the check of what moved did not run']) wrong.push({ rule: 'push', say })
  }
  // (the pointer leaves, so what is looked at is the state and not a hover)
  if (steps?.length) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
  return wrong
}
