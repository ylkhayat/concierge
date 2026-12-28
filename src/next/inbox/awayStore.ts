// Putting a row away, and back. Set aside: out of the list until you bring it back. Snoozed: until it changes, or
// until a time. Both are records on the server (POST /aside, POST /snooze), so every device shows the same list; here
// is what the click shows at once: the row becomes a line in its own place that says what was done, with Undo, before
// the server has answered. If it can't be done the row is back with the reason on it.
import { useSyncExternalStore } from 'react'
import { setAside } from '../../aside.ts'
import { failed, send } from './acts.ts'
import { untilSays, type Choice, type Left } from './away.ts'
import type { Item } from './waiting.ts'

type Undo = { item: Item; how: 'aside' | 'snoozed' }

let left: ReadonlyMap<string, Left> = new Map()
let undos: Undo[] = [] // what Z takes back, the last first; of this visit
let back: string | undefined // the row that was brought back last: the list lets it in at once
const heard = new Set<() => void>()
const put = (key: string, l: Left | undefined) => {
  const next = new Map(left)
  if (l) next.set(key, l)
  else next.delete(key)
  left = next
  heard.forEach((f) => f())
}
const hear = (f: () => void) => {
  heard.add(f)
  return () => void heard.delete(f)
}
export const useLeft = () => useSyncExternalStore(hear, () => left)
/** The key of the row Z brings back now; none when nothing was put away. */
export const nextUndo = () => undos.at(-1)?.item.key
/** The row that was brought back and the list may not draw yet (`done`: it does). */
export const broughtBack = (done?: boolean) => {
  const k = back
  if (done) back = undefined
  return k
}
/** The lines of rows the list no longer draws. */
export const forget = (drawn: Set<string>) => {
  const gone = [...left].filter(([k, l]) => l.done && !drawn.has(k))
  if (gone.length) {
    left = new Map([...left].filter(([k]) => !gone.some(([g]) => g === k)))
    heard.forEach((f) => f())
  }
}
const word = (e: unknown) => (e instanceof Error && e.message) || 'It could not be reached'

export async function putAway(item: Item, choice: Choice | 'aside'): Promise<void> {
  const aside = choice === 'aside'
  const l: Left = {
    says: aside ? 'Set aside' : `Snoozed ${untilSays(choice.until)}`,
    title: item.title,
    ref: item.ref,
  }
  const undo: Undo = { item, how: aside ? 'aside' : 'snoozed' }
  undos.push(undo)
  put(item.key, l)
  try {
    await (aside
      ? setAside([item.key], true)
      : send({ path: '/snooze', body: { key: item.key, on: true, ...(choice.until && { until: choice.until }) } }))
    if (left.get(item.key) === l) put(item.key, { ...l, done: Date.now() })
  } catch (e) {
    undos = undos.filter((u) => u !== undo)
    put(item.key, undefined)
    failed(item.key, `Not ${aside ? 'set aside' : 'snoozed'}: ${word(e)}`, item.state.state)
  }
}

/** Back in the list, however it was put away. Throws when the server could not. */
export async function bringBack(item: Item, how: 'aside' | 'snoozed'): Promise<void> {
  undos = undos.filter((u) => u.item.key !== item.key)
  const was = left.get(item.key)
  put(item.key, undefined)
  try {
    // (put away from here by one key; from another page a part of it may have been by its own)
    const keys = item.away ? item.puts : [item.key]
    await (how === 'aside'
      ? setAside(keys, false)
      : item.away?.how === 'snoozed' && item.away.dim
        ? send({ path: `/exec/tickets/${encodeURIComponent(item.id)}/dim`, body: { on: false } })
        : Promise.all(keys.map((key) => send({ path: '/snooze', body: { key, on: false } }))))
    back = item.key
    heard.forEach((f) => f())
  } catch (e) {
    if (was) put(item.key, { ...was, says: `Still ${how === 'aside' ? 'set aside' : 'snoozed'}: ${word(e)}` })
    undos.push({ item, how })
    throw e
  }
}
/** Z: the last one put away is back; it, or nothing when there is none to take back. */
export function undoLast(): Item | undefined {
  const u = undos.at(-1)
  if (!u) return undefined
  void bringBack(u.item, u.how).catch(() => {})
  return u.item
}
