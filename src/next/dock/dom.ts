// The dock's contact with the page: reading the facts the focus rules need, and focusing the box. Browser only.
import { takesFocus, type FocusFacts, type Reason } from './focus.ts'

const FIELD = 'input,textarea,select,[contenteditable=""],[contenteditable="true"]'
export const composer = () => document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')

export function facts(): FocusFacts {
  const a = document.activeElement as HTMLElement | null
  const box = composer()
  return {
    active: !a || a === document.body ? 'none' : a === box ? 'dock' : a.matches(FIELD) ? 'field' : 'other',
    dialog: !!document.querySelector('dialog[open]'),
    popover: !!document.querySelector(':popover-open'),
    touring: !!document.querySelector('[data-touring]'),
    keyed: !!a?.closest('[data-keyed]'),
    coarse: matchMedia('(pointer: coarse)').matches,
  }
}

/** Takes the focus into the box when the rules say so (and says whether it did). */
export function focusDock(why: Reason): boolean {
  const el = composer()
  if (!el || el.disabled || !takesFocus(why, facts())) return false
  if (document.activeElement !== el) el.focus({ preventScroll: true })
  return true
}
