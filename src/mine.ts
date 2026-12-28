// Your words, in the conversation the moment you send them. A message used to show only once the server had it in the
// feed (a second or more, longer when a small model first reads where it goes), so the box emptied and nothing said
// your words had gone anywhere. Here a turn of yours is kept per thread from the click: the thread's feed shows it at
// its end until the server's own entry with the same words arrives, and it is taken back when the send fails (the box
// gets the words again). No clocks are compared: a turn has arrived when the feed holds one more "you" entry with its
// words than it did when you sent it.
import { useEffect, useReducer } from 'react'

export type Mine = {
  id: number
  text: string
  at: string
  lane?: 'intent' | 'understanding'
  tag?: string
  had: number
}
type Turn = { kind: string; text: string; at: string; lane?: string }

// ponytail: a turn the server took but files elsewhere (words routed to another PR's agent) never arrives in this
// feed, so it goes after HOLD_MS; a feed that takes longer than that to show it has a gap of that length
export const HOLD_MS = 20_000
const all = new Map<string, Mine[]>(),
  seen = new Map<string, Turn[]>()
let seq = 0
const changed = () => {
  if (typeof dispatchEvent === 'function') dispatchEvent(new Event('mine'))
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
/** How many of your turns in `feed` carry these words (the server may send them on with more around them). */
export const saidIn = (feed: Turn[], text: string) => {
  const t = norm(text)
  return t ? feed.filter((a) => a.kind === 'you' && norm(a.text).includes(t)).length : 0
}
/** The turns of yours the feed doesn't hold yet. */
export const waiting = (feed: Turn[], mine: Mine[]) => mine.filter((m) => saidIn(feed, m.text) <= m.had)
/** The feed with those at its end, each no earlier than the line before it (your clock may run behind the server's). */
export function withMine<A extends Turn>(feed: A[], mine: Mine[]): A[] {
  const left = waiting(feed, mine)
  if (!left.length) return feed
  let last = feed.at(-1)?.at ?? ''
  return [
    ...feed,
    ...left.map((m) => {
      last = m.at > last ? m.at : last
      return { at: last, kind: 'you', text: m.text, ...(m.lane && { lane: m.lane }) } as A
    }),
  ]
}

/** How often `thread` already holds these words: read before a send whose turn is shown only once it went (`had`). */
export const heardOf = (thread: string, text: string) => saidIn(seen.get(thread) ?? [], text)
/** Say it now: shown at once in `thread`. Returns its id, to settle it with. `tag`: the caller's own note on it. */
export function sayNow(
  thread: string,
  text: string,
  o: { lane?: Mine['lane']; tag?: string; had?: number } = {},
): number {
  const m: Mine = { id: ++seq, text, at: new Date().toISOString(), had: saidIn(seen.get(thread) ?? [], text), ...o }
  all.set(thread, [...(all.get(thread) ?? []), m])
  changed()
  return m.id
}
const drop = (thread: string, id: number) => {
  all.set(
    thread,
    (all.get(thread) ?? []).filter((m) => m.id !== id),
  )
  changed()
}
/** Where it turned out to go (a discussion beside the work): shown as that lane's turn. */
export function laned(thread: string, id: number, lane: Mine['lane']) {
  all.set(
    thread,
    (all.get(thread) ?? []).map((m) => (m.id === id ? { ...m, lane } : m)),
  )
  changed()
}
/**
 * The send ended. Failed: taken back at once. Went through: it stays until the feed has it, and at most `hold` ms
 * (0: gone now, its real turn is already on the page; Infinity: until the caller's own page stops showing it).
 */
export function settle(thread: string, id: number, ok: boolean, hold = HOLD_MS) {
  if (!ok || hold <= 0) return drop(thread, id)
  if (Number.isFinite(hold)) setTimeout(() => drop(thread, id), hold)
}

/** A thread's turns of yours still on their way (the stack page draws them itself). */
export function useMineList(thread: string): Mine[] {
  const [, again] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    addEventListener('mine', again)
    return () => removeEventListener('mine', again)
  }, [])
  return all.get(thread) ?? []
}
/** A thread's feed with your turns that are still on their way; one that arrived is forgotten. */
export function useMine<A extends Turn>(thread: string, feed: A[]): A[] {
  const mine = useMineList(thread)
  seen.set(thread, feed) // what a turn sent now is counted against
  // read from the store as it is then, not as this render saw it: a turn sent in between is not one to forget
  useEffect(() => {
    const now = all.get(thread) ?? [],
      keep = waiting(seen.get(thread) ?? [], now)
    if (keep.length !== now.length) {
      all.set(thread, keep)
      changed()
    }
  })
  return withMine(feed, mine)
}
