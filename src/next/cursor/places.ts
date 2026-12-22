// The page as the cursor sees it, on every screen, with nothing for a page to register: the kit's own parts (cards, rows, tabs,
// properties, headings, the menu's places), and any link or button, are places by themselves. A page adds to that where it knows better:
//   data-place="radar"        this element is a place, by that id
//   data-place-what="…"       the facts in words, for what the eye reads but text does not say (a chart)
//   data-place-kind="score"   what to call it
//   data-no-place             not this one, nor what is in it
// A place `opens` when it is a tab not on, a closed group (aria-expanded=false), a row or link to a page of the app, or a page of the menu:
// the ONLY things the cursor ever presses. It never presses any other button.
import { pick, squeeze, type Seen, type Sent } from './pick.ts'

const WHAT =
  '[data-place], .card, .row, [data-nav], [role=tab], .prop, .sk-node, .nav-item[href], .react-flow__node, [data-hunk], h1, h2, h3, h4, li, tbody tr, p, [data-node], [role=row], [role=listitem], [role=option], [role=button], a[href], button'
const OFF =
  '.dock-row, [data-cursor], [data-no-place], [inert], .sr-only, dialog:not([open]), [popover]:not(:popover-open)'

// (a link of the app's own only: never one that leaves it, downloads, or calls the server)
const DOORS = [
  '[role=tab]',
  '[data-nav]',
  '.nav-item[href]',
  'a[href^="/"]:not([href^="//"], [href^="/api"], [download])',
  '[aria-expanded=false]:not([aria-haspopup])',
]

const shown = (el: Element) => {
  const r = el.getBoundingClientRect()
  return r.width > 3 && r.height > 3 && (el as HTMLElement).checkVisibility?.({ visibilityProperty: true }) !== false
}
/** What the cursor would press to open a place, if it opens. */
export function doorOf(el: Element): HTMLElement | undefined {
  if (el.matches('[aria-current]:not([aria-current=false]), [aria-selected=true], [data-on]')) return
  const door = el.matches(DOORS.join()) ? el : el.querySelector(DOORS.map((d) => `:scope > ${d}`).join())
  if (!(door instanceof HTMLElement) || door.matches('[disabled], [aria-disabled=true], [target=_blank]')) return
  return door
}
const kindOf = (el: Element) =>
  (el as HTMLElement).dataset?.placeKind ??
  (el.matches('.nav-item')
    ? 'menu'
    : el.matches('[role=tab]')
      ? 'tab'
      : el.matches('.card')
        ? 'section'
        : el.matches('h1, h2, h3, h4')
          ? 'heading'
          : el.matches('p')
            ? 'text'
            : el.matches('[data-hunk]')
              ? 'edit'
              : el.matches('.prop')
                ? 'property'
                : el.matches('button:not([data-nav])')
                  ? 'button'
                  : 'row')
const wordsOf = (el: HTMLElement) =>
  el.dataset.placeWhat ??
  (el.matches('.nav-item, [role=tab]')
    ? (el.getAttribute('aria-label') ?? el.textContent ?? '')
    : el.innerText.trim() || (el.getAttribute('aria-label') ?? ''))

export type Places = { sent: Sent[]; find: (at: string) => HTMLElement | undefined }

/** Every place on screen now, and the way back from an id to its element: the element itself while it is there, else (the page drew
 *  it anew) the one with the same id or the same words. */
export function collect(root: ParentNode = document): Places {
  const els: HTMLElement[] = []
  const seen: Seen[] = []
  for (const el of root.querySelectorAll<HTMLElement>(WHAT)) {
    if (el.closest(OFF) || !shown(el)) continue
    const own = el.dataset.place
    if (!own) {
      // (a row's own button, a heading of a card, a line inside a row: the thing around it is the place)
      const up = el.parentElement?.closest(
        '.row, .prop, .sk-node, [data-nav], [data-node], [data-hunk], .nav-item, li, tr, p, a[href], button, [role=row], [role=listitem], [role=option], [role=button]',
      )
      if (up && !el.matches('.card')) continue
      if (el.matches('h1, h2, h3, h4') && el.matches('.card > *')) continue
    }
    // a section is said by its name when its parts are places of their own, else by its words
    const parted = !own && el.matches('.card') && !!el.querySelector('.row, li, tr, .prop, .sk-node, [data-place], p')
    const text = parted
      ? (el.querySelector<HTMLElement>('.section-label, h1, h2, h3, h4')?.innerText ??
        el.getAttribute('aria-label') ??
        '')
      : wordsOf(el)
    if (!squeeze(text)) continue
    els.push(el)
    seen.push({
      id: own,
      kind: kindOf(el),
      text,
      rank: own ? 0 : el.closest('.nav-item, nav') ? 3 : el.closest('aside, .shell-list') ? 2 : 1,
      opens: !!doorOf(el),
    })
  }
  const { sent, index } = pick(seen)
  const at = new Map(
    sent.map((s, i) => [s.at, { el: els[index[i]], what: s.what, id: seen[index[i]].id === s.at ? s.at : undefined }]),
  )
  return {
    sent,
    find(id) {
      const p = at.get(id)
      if (!p) return
      if (p.el.isConnected && shown(p.el)) return p.el
      const again = p.id
        ? [...document.querySelectorAll<HTMLElement>('[data-place]')].find((e) => e.dataset.place === p.id && shown(e))
        : [...document.querySelectorAll<HTMLElement>(WHAT)].find(
            (e) => !e.closest(OFF) && shown(e) && `${kindOf(e)}: ${squeeze(wordsOf(e))}` === p.what,
          )
      if (again) p.el = again
      return again
    },
  }
}

const loading = () =>
  [...document.querySelectorAll('.skeleton, [aria-busy=true]:not(button)')].some(
    (e) => !e.closest('.dock-row, [data-cursor]') && shown(e),
  )
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** Resolves once what is loading is in (a placeholder is not a page), at most `max` ms; `first`: time for a page just opened to begin. */
export async function ready(first = 0, max = 4000) {
  if (first) await wait(first)
  for (let t = 0; t < max && loading(); t += 100) await wait(100)
}
