// The settings reach every machine, on or off: each change made here goes into the fleet's log (fleet.ts `carry`, the
// mailbox), and what the other machines decided is applied here in the log's order. Without a carrier nothing here
// runs, and the settings are one machine's file as before.
//
//   a change here     kept on disk at once (`pending`), with the number of the last entry seen for its key.
//   this machine writes (it runs Concierge)
//                     it reads the log to its end, takes the lease, and puts its pending changes and the other
//                     machines' asks into the log, each through resolve (settingsLog.ts): what cannot go in is kept as
//                     a conflict, itself an entry, so every machine shows it.
//   it does not       its changes go to the writer as asks, and come back as entries.
//
// A machine that woke still thinking it writes is refused by the carrier until it has read everything; what it had
// not sent goes through the same resolve as anyone's change. Nothing is decided by a file's date.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { onSave, replaceUser, userConfig, type UserConfig } from './config.ts'
import { fleet, type Carry } from './fleet.ts'
import { STATE_DIR } from './paths.ts'
import {
  apply,
  chosen,
  diff,
  parts,
  resolve,
  type Conflict,
  type Item,
  type Json,
  type Settings,
  type Shape,
} from './settingsLog.ts'

type Saved = {
  cursor?: number // the last entry applied here (none: not in step with the log yet)
  term?: number // the term this machine writes in, while it does
  floor: number // every key is at least at this entry: the last whole copy applied
  ver: Record<string, number> // key → the entry that last set it
  pending: Item[] // changes made here, not yet in the log or sent as asks
  wholeAsked?: boolean // a whole copy from the writer: false, to ask for; true, asked; none, not needed
  at?: number // when it last got through a round
  error?: string // why the last round stopped
}
type EntryData =
  { key: string; shape: Shape; value: Json; from?: string; answers?: string } | { whole: Settings; answers?: string }
type AskData = Item | { whole: true }
export type SyncDeps = {
  carry: () => Carry | undefined
  me: string
  writes: () => boolean
  user: () => Settings
  replace: (next: Settings) => void // as the log has them: no change of this machine's own
  file: string
  now?: () => number
  moved?: () => void // something a page shows changed
}

export function syncer(d: SyncDeps) {
  const fresh = (): Saved => ({ floor: 0, ver: {}, pending: [] })
  let st: Saved = fresh()
  try {
    if (existsSync(d.file)) st = { ...fresh(), ...JSON.parse(readFileSync(d.file, 'utf8')) }
  } catch {
    st = fresh() // unreadable: back in step from the log (a whole copy), nothing of the settings is lost
  }
  const save = () => {
    mkdirSync(dirname(d.file), { recursive: true })
    writeFileSync(d.file + '.tmp', JSON.stringify(st))
    renameSync(d.file + '.tmp', d.file)
  }
  const now = d.now ?? Date.now
  const verOf = (key: string) => Math.max(st.ver[key] ?? 0, st.floor)
  const valueOf = (key: string): Json => parts(d.user()).get(key)?.value ?? null
  let n = 0,
    shown = '',
    applying = false,
    running: Promise<void> | undefined
  const put = (next: Settings) => {
    if (next === d.user()) return
    applying = true
    try {
      d.replace(next)
    } finally {
      applying = false
    }
  }

  /** A change to the settings made on this machine: remembered until it is in the log. */
  function changed(before: Settings, after: Settings) {
    if (applying || !d.carry()) return
    for (const c of diff(before, after)) {
      const was = st.pending.find((p) => p.key === c.key && p.shape === c.shape)
      // (changed twice before it was sent: one change, from what the log had to what it is now)
      if (was) was.value = c.value
      else st.pending.push({ ...c, id: `${d.me}-${now().toString(36)}-${n++}`, base: verOf(c.key) })
    }
    save()
  }

  function applyEntry(e: { seq: number; machine: string; data: unknown }) {
    const x = e.data as EntryData
    if ('whole' in x) {
      // a whole copy, for a machine that could not be brought up to date by the log alone. The writer has it already
      if (e.machine !== d.me) put(x.whole)
      st.floor = e.seq
      st.ver = {}
      st.wholeAsked = undefined
    } else {
      put(apply(d.user(), x))
      st.ver[x.key] = e.seq
    }
    st.cursor = e.seq
  }

  async function round() {
    const c = d.carry()
    if (!c) return
    // --- in step with the log
    let lease = (await c.read(st.cursor ?? 0)).lease
    if (st.cursor === undefined) {
      // connected just now: from the log's first entry, if it is still there (entries wait for a machine from the
      // moment it is let in). What it has of its own may differ from the log, so it also asks the writer for a whole copy
      st.cursor = 0
      st.wholeAsked = false
    }
    for (;;) {
      const r = await c.read(st.cursor)
      lease = r.lease
      if (r.missed) {
        st.cursor = lease.head // away past what is kept: a whole copy, then on from here
        st.wholeAsked = false
        await c.seen(st.cursor)
        break
      }
      if (!r.entries.length) break
      for (const e of r.entries) applyEntry(e)
      save()
      await c.seen(st.cursor)
    }

    if (!d.writes()) {
      st.term = undefined
      if (st.wholeAsked === false && lease.holder && lease.holder !== d.me) {
        await c.ask(`whole-${d.me}-${st.cursor}`, { whole: true } satisfies AskData)
        st.wholeAsked = true
      }
      for (const p of [...st.pending]) {
        await c.ask(p.id, p satisfies AskData)
        st.pending = st.pending.filter((x) => x !== p)
        save()
      }
      return
    }

    // --- this machine writes
    if (lease.holder !== d.me || st.term !== lease.term) {
      st.term = (await c.take(lease.term)).term // refused (someone took it, or more to read): the next round
      st.wholeAsked = undefined // the writer's settings are the log's: it asks nobody
      save()
    }
    const term = st.term
    const into = async (item: Item, from: string, id: string) => {
      const r = resolve(
        { ver: verOf(item.key), value: from === d.me && verOf(item.key) <= item.base ? item.was : valueOf(item.key) },
        item,
      )
      if (r.value !== undefined) {
        const data: EntryData = {
          key: item.key,
          shape: item.shape,
          value: r.value,
          from,
          ...(id !== item.id && { answers: item.id }),
        }
        applyEntry({ seq: await c.append(term, id, data), machine: d.me, data })
      }
      if (r.conflict) {
        const conflict: Conflict = { key: item.key, shape: item.shape, ...r.conflict, from, at: now() }
        const data: EntryData = { key: `syncConflicts/${item.id}`, shape: 'field', value: conflict as unknown as Json }
        applyEntry({ seq: await c.append(term, `conflict-${item.id}`, data), machine: d.me, data })
      }
    }
    // its own changes first, so what the asks are resolved against is the log as it now stands
    for (const p of [...st.pending]) {
      await into(p, d.me, p.id)
      st.pending = st.pending.filter((x) => x !== p)
      save()
    }
    const asks = await c.asks()
    for (const a of asks) {
      const x = a.data as AskData
      if ('whole' in x) {
        const data: EntryData = { whole: d.user(), answers: a.id }
        applyEntry({ seq: await c.append(term, `whole-for-${a.id}`, data), machine: d.me, data })
      } else await into(x, a.machine, `answer-${a.id}`)
      save()
    }
    if (asks.length)
      await c.done(
        term,
        asks.map((a) => a.id),
      )
    else await c.keep(term)
    await c.seen(st.cursor)
    save()
  }

  /** One round, never two at once. What stops it (the mailbox out of reach, not the writer yet) is kept for the page. */
  const tick = () =>
    (running ??= round()
      .then(
        () => void ((st.error = undefined), (st.at = now())),
        (e: Error) => void (st.error = e.message),
      )
      .finally(() => {
        running = undefined
        const sig = `${st.cursor} ${st.pending.length} ${st.error} ${st.wholeAsked} ${st.term}`
        if (sig !== shown) d.moved?.()
        shown = sig
      }))

  /** Choose a conflict's other value, or keep the log's: either way the conflict is gone, as a change like any other. */
  function choose(id: string, take: 'theirs' | 'ours', replaceTold: (next: Settings) => void) {
    const c = (d.user().syncConflicts as Record<string, Conflict> | undefined)?.[id]
    if (!c) return false
    let next = d.user()
    if (take === 'theirs') next = apply(next, { key: c.key, shape: c.shape, value: chosen(valueOf(c.key), c) })
    replaceTold(apply(next, { key: `syncConflicts/${id}`, shape: 'field', value: null }))
    return true
  }

  return {
    changed,
    tick,
    choose,
    status: () => ({
      inStep: st.cursor !== undefined && !st.wholeAsked,
      writes: d.writes() && st.term !== undefined,
      entry: st.cursor ?? 0,
      waiting: st.pending.length,
      at: st.at,
      error: st.error,
      conflicts: Object.entries((d.user().syncConflicts ?? {}) as Record<string, Conflict>).map(([id, c]) => ({
        id,
        ...c,
      })),
    }),
    /** Whether the log carries the settings here: then they no longer come as a file from the machine running Concierge. */
    carries: () => !!d.carry() && st.cursor !== undefined && !st.wholeAsked,
    /** Disconnected: the next connection starts from that mailbox's log. Changes not yet sent stay, to go to it. */
    forget: () => void ((st = { ...fresh(), pending: st.pending }), save()),
  }
}

// --- this machine's
/** Told when what the Sync page shows changed (the routes mark its read stale). */
export const onMoved = new Set<() => void>()
const mine = syncer({
  carry: () => fleet.carry?.(),
  me: fleet.machine ?? 'this machine',
  writes: () => fleet.mayWrite(),
  user: () => userConfig() as Settings,
  replace: (next) => replaceUser(next as UserConfig),
  file: join(STATE_DIR, 'settings-sync.json'),
  moved: () => onMoved.forEach((f) => f()),
})
onSave.add((before, after) => mine.changed(before as Settings, after as Settings))
export const settingsSync = {
  status: mine.status,
  carries: mine.carries,
  forget: mine.forget,
  tick: mine.tick,
  choose: (id: string, take: 'theirs' | 'ours') =>
    mine.choose(id, take, (next) => replaceUser(next as UserConfig, true)),
}
const EVERY = 15_000
/** Start carrying the settings (index.ts). Nothing happens while no mailbox is connected. */
export function startSettingsSync() {
  if (!fleet.carry) return
  void mine.tick() // at once: this machine may have been off while the others changed things
  setInterval(() => void mine.tick(), EVERY).unref()
}
