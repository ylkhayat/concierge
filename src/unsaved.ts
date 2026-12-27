// Words typed on the page and kept nowhere else: what a reload would lose. A draft (draft.ts) is kept, so it holds
// nothing back; neither does a filter, nor what a field already said when you came to it. React writes a field's value
// back as its default, so the value a field began with is noted here, the first time it takes the focus.

export type Written = {
  /** what is in the field now */
  value: string
  /** what was in it when it first took the focus; undefined: nobody went to it */
  began: string | undefined
  /** a search or filter field */
  filter: boolean
}

/** Whether a reload would lose words, given the page's fields and the drafts that are kept. Pure. */
export const loses = (fields: Written[], drafts: ReadonlySet<string>): boolean =>
  fields.some(
    (f) => !f.filter && f.began !== undefined && !!f.value.trim() && f.value !== f.began && !drafts.has(f.value),
  )

/** What a tab does about the build the server serves. A build is left once: reloaded and still on it (a cache in
 *  between), it is told instead, so it never reloads in a loop. Pure. */
export function moveOn(f: {
  loaded: string
  served?: string
  left?: string
  may: boolean
  unsaved: boolean
}): 'stay' | 'tell' | 'reload' {
  if (!f.served || f.served === f.loaded) return 'stay'
  return f.may && !f.unsaved && f.left !== f.loaded ? 'reload' : 'tell'
}

type Field = HTMLInputElement | HTMLTextAreaElement
const FIELD = 'input, textarea'
const began = new WeakMap<Element, string>()
if (typeof document !== 'undefined')
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target as Element
      if (el.matches(FIELD) && !began.has(el)) began.set(el, (el as Field).value)
    },
    true,
  )

/** What sessionStorage really holds: in a private window that refuses it, a draft does not outlive a reload. */
const drafts = (): Set<string> => {
  try {
    const keys = Object.keys(sessionStorage).filter((k) => k.startsWith('draft:'))
    return new Set(keys.map((k) => sessionStorage.getItem(k) ?? ''))
  } catch {
    return new Set()
  }
}

/** Whether the page as it is now (its hidden parts too) holds something a reload would lose: words, or an open dialog. */
export const unsaved = (): boolean =>
  !!document.querySelector('dialog[open]') ||
  loses(
    [...document.querySelectorAll<Field>(FIELD)].map((el) => ({
      value: el.value,
      began: began.get(el),
      filter: el.type === 'search' || el.getAttribute('role') === 'searchbox',
    })),
    drafts(),
  )
