// Settings as a log of changes, so they can reach a machine that was off (pure: no disk, no network).
//
// The settings file is cut into the things that change by themselves: an account, a repository, one field of a
// group. A change to one of them is an entry; machines apply entries in the order the writer gave them
// (settingsSync.ts carries them). Two changes to the same thing, each made without having seen the other, are
// resolved here by rule, the same on every machine; only the same field set to two different values is yours to decide.
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
/** How a key is held in the settings: `whole` (the value at a top-level key), `field` (one key of a group, like
 *  repos/owner/name) or `item` (one element of a list of things with an id, like accounts/claude-2). */
export type Shape = 'whole' | 'field' | 'item'
export type Change = { key: string; shape: Shape; value: Json; was: Json } // null: not there
export type Settings = Record<string, unknown>
/** A change not yet in the log, as its machine made it: `base` is the number of the last entry it had seen for the key. */
export type Item = Change & { id: string; base: number }
/** Two values for the same thing: the log's stands (`ours`), the other is kept here until someone chooses. */
export type Conflict = {
  key: string
  shape: Shape
  ours: Json
  theirs: Json
  fields?: string[] // only these fields of the thing differ
  from: string // the machine whose change did not go in
  at: number
}

const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === 'object' && !Array.isArray(v)
const withIds = (v: unknown): v is ({ id: string } & Record<string, Json>)[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string')
/** Equal as JSON, whatever order the keys were written in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined),
      kb = Object.keys(b).filter((k) => b[k] !== undefined)
    return ka.length === kb.length && ka.every((k) => same(a[k], b[k]))
  }
  return false
}

/** The settings as the things that change by themselves: key → its shape and value. */
export function parts(u: Settings): Map<string, { shape: Shape; value: Json }> {
  const out = new Map<string, { shape: Shape; value: Json }>()
  for (const [k, v] of Object.entries(u)) {
    if (v === undefined) continue
    if (withIds(v)) for (const x of v) out.set(`${k}/${x.id}`, { shape: 'item', value: x })
    else if (isObj(v) && Object.keys(v).length)
      for (const [f, x] of Object.entries(v)) x !== undefined && out.set(`${k}/${f}`, { shape: 'field', value: x })
    else out.set(k, { shape: 'whole', value: v as Json })
  }
  return out
}

/** What differs between two versions of the settings, one change per thing. Whole values first: a list that was
 *  empty and now has things in it is taken away as a whole before its things are added. */
export function diff(before: Settings, after: Settings): Change[] {
  const a = parts(before),
    b = parts(after),
    out: Change[] = []
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const was = a.get(key),
      now = b.get(key)
    if (was && now && was.shape === now.shape && same(was.value, now.value)) continue
    if (was && now && was.shape !== now.shape) out.push({ key, shape: was.shape, value: null, was: was.value })
    out.push({
      key,
      shape: (now ?? was)!.shape,
      value: now?.value ?? null,
      was: was && was.shape === (now ?? was)!.shape ? was.value : null,
    })
  }
  return out.sort(
    (x, y) => Number(y.shape === 'whole' && y.value === null) - Number(x.shape === 'whole' && x.value === null),
  )
}

/** The settings with one change applied (a new object; the same one when nothing changes). A thing new to a list
 *  goes to its end: the order of a list is not carried, only what is in it. */
export function apply<T extends Settings>(u: T, c: Pick<Change, 'key' | 'shape' | 'value'>): T {
  const at = c.key.indexOf('/'),
    top = c.shape === 'whole' || at < 0 ? c.key : c.key.slice(0, at),
    sub = c.key.slice(top.length + 1)
  const out: Settings = { ...u },
    cur = out[top]
  if (c.shape === 'whole' || at < 0) {
    if (c.value === null) delete out[top]
    else out[top] = c.value
  } else if (c.shape === 'field') {
    const o: Record<string, unknown> = isObj(cur) ? { ...cur } : {}
    if (c.value === null) delete o[sub]
    else o[sub] = c.value
    // (the last one taken away: the group is not there, as before its first; an empty one kept is a change of its own)
    if (Object.keys(o).length) out[top] = o
    else delete out[top]
  } else {
    const l = (Array.isArray(cur) ? cur : []) as { id?: string }[],
      i = l.findIndex((x) => x?.id === sub)
    const next =
      c.value === null
        ? l.filter((x) => x?.id !== sub)
        : i < 0
          ? [...l, c.value]
          : l.map((x, j) => (j === i ? c.value : x))
    if (next.length) out[top] = next
    else delete out[top]
  }
  return (same(out[top], cur) && top in u === top in out ? u : out) as T
}

/**
 * A change made without having seen the log's latest for its key, against the log. `value`: what goes in the log
 * (absent: nothing does). `conflict`: what did not go in and waits for a choice; the log's value stands meanwhile.
 *
 *   nothing changed the thing since the change saw it      it goes in
 *   both made the same change                              nothing
 *   one took the thing away, the other edited it           the removal stands; the edit is kept as a conflict
 *   they changed different fields of the thing             both are kept
 *   the same field, two values                             the log's stands; the other is kept as a conflict
 */
export function resolve(
  log: { ver: number; value: Json },
  c: Pick<Item, 'base' | 'value' | 'was'>,
): { value?: Json; conflict?: Pick<Conflict, 'ours' | 'theirs' | 'fields'> } {
  if (same(log.value, c.value)) return {}
  if (log.ver <= c.base || same(log.value, c.was)) return { value: c.value }
  if (c.value === null) return { value: null, conflict: { ours: null, theirs: log.value } }
  if (log.value === null) return { conflict: { ours: null, theirs: c.value } }
  if (isObj(log.value) && isObj(c.value) && (c.was === null || isObj(c.was))) {
    const was = (c.was ?? {}) as Record<string, Json>,
      merged: Record<string, Json> = { ...log.value },
      fields: string[] = []
    for (const f of new Set([...Object.keys(c.value), ...Object.keys(was)])) {
      const mine = c.value[f] ?? null,
        theirs = log.value[f] ?? null
      if (same(mine, was[f] ?? null) || same(mine, theirs)) continue // not changed here, or the same change
      if (!same(theirs, was[f] ?? null))
        fields.push(f) // changed there too, to something else
      else if (mine === null) delete merged[f]
      else merged[f] = mine
    }
    const pick = (o: Record<string, Json>) => Object.fromEntries(fields.map((f) => [f, o[f] ?? null]))
    return {
      ...(!same(merged, log.value) && { value: merged }),
      ...(fields.length && { conflict: { ours: pick(log.value), theirs: pick(c.value), fields } }),
    }
  }
  return { conflict: { ours: log.value, theirs: c.value } }
}

/** A conflict's other value, put where the log's is: the change that choosing it makes. */
export function chosen(now: Json, c: Pick<Conflict, 'theirs' | 'fields'>): Json {
  if (!c.fields || !isObj(now) || !isObj(c.theirs)) return c.theirs
  const out: Record<string, Json> = { ...now }
  for (const f of c.fields) {
    if (c.theirs[f] === null || c.theirs[f] === undefined) delete out[f]
    else out[f] = c.theirs[f]
  }
  return out
}
