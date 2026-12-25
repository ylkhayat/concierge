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
// draws that with one part (src/design/RestsOn.tsx).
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
export async function restsOn(snap?: Snapshot, also: string[] = []): Promise<{ rests: Rest[]; stale: boolean }> {
  if (!snap) return { rests: [], stale: false }
  const rests: Rest[] = []
  for (const ref of new Set([...Object.keys(snap), ...also])) {
    const { kind } = cut(ref)
    if (!sources.has(kind)) continue
    const d = await depOf(ref)
    if (!d) {
      if (ref in snap) rests.push({ id: ref, kind, label: ref, value: 'gone', state: 'changed' })
      continue
    }
    const { sig, ...shown } = d
    rests.push({ ...shown, state: !(ref in snap) ? 'new' : snap[ref] === sig ? 'same' : 'changed' })
  }
  return { rests, stale: rests.some((r) => r.state !== 'same') }
}
