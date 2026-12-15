// What the live stream says, onto what the page holds (live.ts): pure, so it is tested without a browser.
import type { Activity } from '../server/runner.ts'

/** A change to a list as the server sends it: the items that changed, the ones that went, and the order now. */
export type Patch<T> = { set: T[]; del: string[]; order: string[] }

/**
 * A patch onto the list it patches. An item the patch doesn't name is the same object as before, so only the rows it
 * names draw again; a patch that changes nothing gives back the list itself.
 */
export function patched<T extends { id: string }>(list: T[], p: Patch<T>): T[] {
  const byId = new Map(list.map((x) => [x.id, x]))
  for (const id of p.del) byId.delete(id)
  for (const x of p.set) byId.set(x.id, x)
  const next = p.order.map((id) => byId.get(id)).filter((x): x is T => !!x)
  return next.length === list.length && next.every((x, i) => x === list[i]) ? list : next
}

/** A feed keeps its newest lines: a long run doesn't grow the page without end. */
export const KEEP = 3000
/** Lines that came over the stream, after the feed they belong to. */
export const grown = (feed: Activity[], add: Activity[]): Activity[] =>
  add.length ? [...feed, ...add].slice(-KEEP) : feed

const lineKey = (a: Activity) => `${a.at}|${a.kind}|${(a.text ?? '').slice(0, 80)}`
/**
 * A feed as it was read, with the lines that came over the stream while it was being read put back after it (the
 * answer was made before them) unless the answer already has them. Its first line, when it says how many came before,
 * learns which feed it is of, for the click that asks for them.
 */
export function merged(id: string, got: Activity[], since: Activity[]): Activity[] {
  const f = got[0]?.earlier ? [{ ...got[0], feedId: id }, ...got.slice(1)] : got
  const has = new Set(f.slice(-400).map(lineKey))
  return [...f, ...since.filter((a) => !has.has(lineKey(a)))].slice(-KEEP)
}

/** The lines of a burst, by the feed each belongs to, in the order they came. */
export function byFeed(lines: { id: string; a: Activity }[]): Map<string, Activity[]> {
  const by = new Map<string, Activity[]>()
  for (const { id, a } of lines) {
    const had = by.get(id)
    if (had) had.push(a)
    else by.set(id, [a])
  }
  return by
}

// ── what a change names ──────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Whether a read (its path, with its query if it has one) is one that `said` names. `/x` names /x, /x?… and everything
 * under /x/; `=/x` names the read of /x alone, whatever its query. A name ends where a part of the path ends: /load
 * doesn't name /loads.
 */
export const names = (said: string, path: string): boolean => {
  if (said.startsWith('=')) return path === said.slice(1) || path.split('?')[0] === said.slice(1)
  if (!path.startsWith(said)) return false
  return (
    said.includes('?') ||
    said.endsWith('/') ||
    path.length === said.length ||
    path[said.length] === '/' ||
    path[said.length] === '?'
  )
}
/** Whether what was said changed touches a reader that follows `mine` (paths it reads, and everything under them). */
export const touches = (said: string[], mine: string[]): boolean =>
  said.some((s) => {
    const exact = s.startsWith('='),
      p = exact ? s.slice(1) : s
    return mine.some((q) => (exact ? q === p : names(p, q) || q.startsWith(p)) || p.startsWith(q))
  })
