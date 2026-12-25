// What a written thing rests on. Anything Concierge or an agent writes from other things (a plan's agreement from its
// settings, its rules, the code, the other plans) keeps what each of them was when it was written. When one of them is
// no longer that, the written thing says so, names it, and offers to be written again: nothing goes stale in silence.
//
// Pure: a dependency is a name, what it is now (`sig`, compared; `value`, shown) and where it is changed (`where`, so
// the page leads there). The thing itself keeps a snapshot (id → sig) from when it was written.
import { createHash } from 'node:crypto'

export type Where = { settings?: string; plan?: string; properties?: true; url?: string; reread?: true }
export type Dep = {
  id: string
  kind: 'code' | 'setting' | 'rules' | 'skill' | 'plan' | 'text' | 'project'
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
export const movedWords = (stand: Stand[]): string =>
  stand
    .filter((d) => d.state !== 'same')
    .map((d) => `${d.label}${d.value ? ` (now: ${d.value})` : ''}${d.state === 'new' ? ', new' : ''}`)
    .join('; ')
