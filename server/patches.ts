// A fix's patch text (fixes.ts), apart from what else the fix says. A text can be megabytes and is written once; the fix
// around it is a few hundred bytes and changes state (pending, landed, …), is compared at each save and is read by every
// view. So the text is an entry of its own, `patches/<fix id>`: in the database and in its change log like any other (a
// machine that follows this one gets it once), and read from there when a fix is landed or repaired, never held in memory.
//
// The version before kept it inside the fix (`patch`). Such a fix is taken apart wherever it comes in: from this
// machine's own database at its first start (store.ts), from a machine on that version, and from a run's end, whose
// harvest carries it. A machine on that version that follows this one is sent whole fixes (replica.ts).
import type { StateDb } from './db.ts'

export type Entry = { key: string; value: string | null } // null: deleted
const FIX = 'fixes/'
export const PATCHES = 'patches'
export const patchKey = (fix: string) => `${PATCHES}/${fix}`

/** The same changes with each fix's text as its own entry, before the fix: whoever has the fix has its text. */
export const apart = (changes: Entry[]): Entry[] =>
  changes.flatMap((c) => {
    if (!c.key.startsWith(FIX)) return [c]
    const key = patchKey(c.key.slice(FIX.length))
    if (c.value === null) return [c, { key, value: null }]
    const { patch, ...fix } = JSON.parse(c.value) as { patch?: string }
    if (patch === undefined) return [c]
    return [
      { key, value: JSON.stringify(patch) },
      { key: c.key, value: JSON.stringify(fix) },
    ]
  })

/**
 * The same changes for a machine that knows no text apart: each fix with its text in it, as they are now (`read`: an
 * entry's value). A text that changed is its fix changed.
 */
export const together = (changes: Entry[], read: (key: string) => string | undefined): Entry[] =>
  changes.flatMap((c) => {
    const text = c.key.startsWith(`${PATCHES}/`)
    if (!text && (!c.key.startsWith(FIX) || c.value === null)) return [c]
    const id = c.key.slice(c.key.indexOf('/') + 1),
      fix = text ? (c.value === null ? undefined : read(FIX + id)) : c.value!
    if (!fix) return []
    const patch = read(patchKey(id))
    return [
      {
        key: FIX + id,
        value: patch === undefined ? fix : JSON.stringify({ ...JSON.parse(fix), patch: JSON.parse(patch) }),
      },
    ]
  })

/** What the entries hold (db.ts digest), as a machine counts it that has each text in its fix (together). */
export const digestOfWhole = (db: StateDb): string =>
  db.digestWithin(
    PATCHES,
    (key) => FIX + key.slice(PATCHES.length + 1),
    (key) => together([{ key, value: db.get(key)! }], (k) => db.get(k))[0].value!,
  )
