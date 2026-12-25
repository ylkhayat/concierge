// What a written thing rests on. Anything Concierge or an agent writes from other things (a plan's agreement from its
// settings, its rules, the code, the other plans) keeps what each of them was when it was written. When one of them is
// no longer that, the written thing says so, names it, and offers to be written again: nothing goes stale in silence.
//
// A dependency is a reference, "kind:id" ("plan:30083129", "skill:assess-codebase", "pr-head:acme/app#12"). Each kind is
// a source, registered once by the module that owns those things (`source`): how one is read now (`sig`, compared;
// `value`, shown) and where it is changed (`where`, so the page leads there). Nothing else knows what kinds exist.
//
// The list is recorded, never written by hand: code that makes something says `uses(kind, id)` where it reads, inside
// `tracking()` (the rest of this call) or `tracked(fn)`, and what it read is the thing's dependencies. The thing keeps a
// snapshot (reference → sig). Its API response carries `restsOn(snapshot)`: each as it stands, and `stale`. The page
// draws that with one part (src/next/kit/Rests.tsx). A response that names its path is watched: when something it
// rests on moves, the open pages showing it are told at once (`watchRests`), so nobody reads what is known to be old.
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

export type Where = { settings?: string; plan?: string; properties?: true; url?: string; reread?: true }
export type Dep = {
  id: string
  kind: string // the source it is read from (below)
  label: string
  value?: string
  sig: string
  where?: Where
}
export type Stand = Dep & { state: 'same' | 'changed' | 'new' }
export type Snapshot = Record<string, string>

/** What a value is, in a few letters: the same value, the same letters. */
export const sigOf = (v: unknown): string =>
  createHash('sha1')
    .update(JSON.stringify(v ?? null))
    .digest('hex')
    .slice(0, 12)
/** What each is now, to keep with what was written from them. */
export const snapOf = (deps: Dep[]): Snapshot => Object.fromEntries(deps.map((d) => [d.id, d.sig]))
/**
 * Each dependency as it stands against what was kept: the same, changed, or new (it was not there when the thing was
 * written). No snapshot: nothing is known to have changed.
 */
export const standOf = (deps: Dep[], snap?: Snapshot): Stand[] =>
  deps.map((d) => ({
    ...d,
    state: !snap ? 'same' : !(d.id in snap) ? 'new' : snap[d.id] === d.sig ? 'same' : 'changed',
  }))
/** The ones that moved, in words for whoever writes the thing again. */
export const movedWords = (stand: Pick<Stand, 'label' | 'value' | 'state'>[]): string =>
  stand
    .filter((d) => d.state !== 'same')
    .map((d) => `${d.label}${d.value ? ` (now: ${d.value})` : ''}${d.state === 'new' ? ', new' : ''}`)
    .join('; ')

// --- the sources: one per kind of thing something can be written from
export type Read = { label: string; value?: string; sig: string; where?: Where }
type Reader = (id: string) => Read | undefined | Promise<Read | undefined>
const sources = new Map<string, Reader>()
/** Register how one kind of thing is read (by the module that owns it; again replaces). */
export const source = (kind: string, read: Reader) => void sources.set(kind, read)
const cut = (ref: string) => {
  const i = ref.indexOf(':')
  return i < 0 ? { kind: ref, id: '' } : { kind: ref.slice(0, i), id: ref.slice(i + 1) }
}
/** A reference as it is now (none: no such source, or the thing is gone). */
export async function depOf(ref: string): Promise<Dep | undefined> {
  const { kind, id } = cut(ref)
  const r = await sources.get(kind)?.(id)
  return r && { id: ref, kind, ...r }
}

// --- what was read while something was made
const reads = new AsyncLocalStorage<Set<string>>()
/** From here to the end of this call, what is read (`uses`) is recorded in the set returned. */
export const tracking = (): Set<string> => {
  const s = new Set<string>()
  reads.enterWith(s)
  return s
}
/** Run `fn` and return what it read. */
export async function tracked<T>(fn: () => T | Promise<T>): Promise<{ value: T; refs: string[] }> {
  const s = new Set<string>()
  const value = await reads.run(s, fn)
  return { value, refs: [...s] }
}
/** Say that this is being read: recorded when something is being made from it. Returns the reference. */
export const uses = (kind: string, id = ''): string => {
  const ref = `${kind}:${id}`
  reads.getStore()?.add(ref)
  return ref
}
/** What each reference is now, to keep with what was just written from them. */
export async function snapshotOf(refs: Iterable<string>): Promise<Snapshot> {
  const out: Snapshot = {}
  for (const ref of new Set(refs)) {
    const d = await depOf(ref)
    if (d) out[ref] = d.sig
  }
  return out
}

export type Rest = Omit<Stand, 'sig'>
/**
 * For any response about a written thing: what it rests on, each as it stands against its snapshot, and whether any
 * moved. `also`: what would be read if it were written now, so a new one shows as new. One that is gone has changed.
 * A reference of no known source is left out. No snapshot: nothing is known, nothing is stale.
 */
export async function restsOn(
  snap?: Snapshot,
  also: string[] = [],
  path?: string,
): Promise<{ rests: Rest[]; stale: boolean }> {
  if (!snap) return { rests: [], stale: false }
  const rests: Rest[] = [],
    seen = new Map<string, string>()
  for (const ref of new Set([...Object.keys(snap), ...also])) {
    const { kind } = cut(ref)
    if (!sources.has(kind)) continue
    const d = await depOf(ref)
    seen.set(ref, d?.sig ?? '')
    if (!d) {
      if (ref in snap) rests.push({ id: ref, kind, label: ref, value: 'gone', state: 'changed' })
      continue
    }
    const { sig, ...shown } = d
    rests.push({ ...shown, state: !(ref in snap) ? 'new' : snap[ref] === sig ? 'same' : 'changed' })
  }
  // (the page that asked is told when one of these moves next: below)
  if (path) shown.set(path, { seen, at: Date.now() })
  return { rests, stale: rests.some((r) => r.state !== 'same') }
}

// --- told at once: a page showing a written thing reads it again when something it rests on moves
// What each response rested on when it was last served (path → reference → sig then). Kept while pages may still show
// it; a path not asked for in a while is forgotten.
const shown = new Map<string, { seen: Map<string, string>; at: number }>()
const SHOWN_FOR = 30 * 60_000
/**
 * Look at everything pages were shown: each reference is read once (whatever number of things rest on it), and the
 * paths whose content rests on one that moved are returned, to be said stale. Their next read says what moved.
 */
export async function movedPaths(now = Date.now()): Promise<string[]> {
  const byRef = new Map<string, string[]>() // the reverse index: a reference → the paths that rest on it
  for (const [path, s] of shown) {
    if (now - s.at > SHOWN_FOR) shown.delete(path)
    else for (const ref of s.seen.keys()) byRef.set(ref, [...(byRef.get(ref) ?? []), path])
  }
  const moved = new Set<string>()
  for (const [ref, paths] of byRef) {
    const sig = (await depOf(ref).catch(() => undefined))?.sig ?? ''
    for (const path of paths) {
      const s = shown.get(path)
      if (s && s.seen.get(ref) !== sig) {
        s.seen.set(ref, sig) // said once: the page reads it again and is shown as it stands
        moved.add(path)
      }
    }
  }
  return [...moved]
}
/**
 * Watch for the server: after each change it hears of (`onChange`, a little later, once for a burst) and now and then
 * for what changes with no word (a file on disk), the pages whose content rests on something that moved are told.
 */
export function watchRests(tell: (...paths: string[]) => void, onChange: (f: () => void) => void, every = 20_000) {
  let soon: NodeJS.Timeout | undefined,
    busy = false
  const look = async () => {
    if (busy || !shown.size) return
    busy = true
    try {
      const paths = await movedPaths()
      if (paths.length) tell(...paths)
    } finally {
      busy = false
    }
  }
  onChange(() => {
    clearTimeout(soon)
    soon = setTimeout(() => void look(), 400)
    soon.unref?.()
  })
  setInterval(() => void look(), every).unref()
}
