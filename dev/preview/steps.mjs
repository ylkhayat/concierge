// What is done on a screen before it is looked at: a state that only a press opens (a list, a card's notes, a button
// that failed) has no address of its own. The fifth word of a line of screens.mjs is its steps, in order:
//   { press: '<selector>', says?: '<words>', type?: '<words>', inPlace?: true }
// `press` is a real press of the mouse in the middle of the first element the selector finds that is seen (and whose
// words or label hold `says`). What it opens lies over the page, so nothing around it may move (`push` of
// src/design/audit/predicates.ts); `inPlace` says of a press that opens a part of the page itself (a card's own
// editor) that what is under it makes room. `type`: the words written where the press put the cursor.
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

/**
 * Takes the steps of a screen in the page. `send` sends a CDP method, `js` evaluates (a promise is awaited), `settle`
 * waits until the page holds still. Answers what went wrong, a line each: a step whose control is not there, and a
 * press that moved what is around it.
 */
export async function take(steps, { send, js, settle }) {
  const wrong = []
  for (const s of steps ?? []) {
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
    await js(
      // (what moves by itself, a mark that turns while work goes on, was not moved by the press)
      `import('/src/design/audit/predicates.ts').then(async (m) => {
        const first = m.places(document)
        await new Promise((r) => setTimeout(r, 60))
        window.__rules = m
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
