// Basic or Advanced (server/level.ts), on the page. The level follows you (config.json); this browser keeps a copy so
// the first paint is already the right one (nothing shows to hide a moment later), and the server's word replaces it
// when it differs (another machine switched). Only the new design reads it: with the flag off nothing changes.
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { api, designNow } from './lib.ts'

export type Level = 'basic' | 'advanced'
const KEY = 'level',
  EVENT = 'concierge:level'

const stored = (): Level => {
  try {
    return localStorage.getItem(KEY) === 'advanced' ? 'advanced' : 'basic'
  } catch {
    return 'basic'
  }
}
const mark = (l: Level) => {
  document.documentElement.dataset.level = designNow() === 'next' ? l : 'advanced'
}
mark(stored())

/** Advanced now (in this browser's copy). */
export const isAdvanced = () => stored() === 'advanced'
/** The condensed app: the new design, in Basic. The one test every gate uses. */
export const basicNow = () => designNow() === 'next' && !isAdvanced()

let booted = false
setTimeout(() => (booted = true), 1500)
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Put a level on the page: at once, controls fading in or folding away in place (a view transition) where the
 *  browser has one and motion is welcome. */
function apply(l: Level) {
  const put = () => {
    try {
      localStorage.setItem(KEY, l)
    } catch {}
    mark(l)
    flushSync(() => dispatchEvent(new CustomEvent(EVENT)))
  }
  type VT = { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> }
  const vt = (document as Document & { startViewTransition?: (f: () => void) => VT }).startViewTransition
  // only when the page is shown and settled (a boot's adopt is not a switch); a transition cut short by the next one
  // is no failure, so its promises are caught
  if (vt && !reduced() && designNow() === 'next' && document.visibilityState === 'visible' && booted) {
    const t = vt.call(document, put)
    for (const p of [t.ready, t.finished, t.updateCallbackDone]) p.catch(() => {})
  } else put()
}

/** The server's level, as the boot read has it: taken when it differs from this browser's copy. An older server
 *  sends none: Basic. */
export function adopt(l: Level | undefined) {
  const want = l === 'advanced' ? 'advanced' : 'basic'
  if (want !== stored()) apply(want)
}

/** Switch, and save it for every machine and browser; put back as it was when the save fails. */
export async function setLevel(l: Level) {
  const was = stored()
  if (l === was) return
  apply(l)
  try {
    await api('/config', { level: l })
  } catch (e) {
    apply(was)
    throw e
  }
}

export function useLevel(): Level {
  const [l, setL] = useState(stored)
  useEffect(() => {
    const on = () => setL(stored())
    addEventListener(EVENT, on)
    addEventListener('storage', on)
    return () => {
      removeEventListener(EVENT, on)
      removeEventListener('storage', on)
    }
  }, [])
  return l
}
/** The condensed app now, kept current: the new design in Basic. */
export const useBasic = () => useLevel() === 'basic' && designNow() === 'next'

/** What only Advanced shows: the items themselves, or none in Basic. For menus, places, sheets and chords. */
export const adv = <T>(basic: boolean, ...items: T[]): T[] => (basic ? [] : items)

/** A setting made in Advanced that still applies (server/level.ts customs). */
export type Custom = { id: string; label: string; page: string; sub?: string; value: string; resettable: boolean }
