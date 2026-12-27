// What a save writes: the entries that changed since the last one, found without reading the whole state each time.
//
// The state is plain objects changed in place all over the server, so the only way to know an entry changed is to turn
// it into JSON and compare with what was last written. Doing that for every entry on every save held the server's one
// thread for a second or two (83 MB of JSON; 53 MB of it in fixes that had long landed). So, three ways in:
//
//   named    a writer says what it changed (store.ts save('prs/o/r#1'), touch): only those entries are read. A save
//            where every caller named its entries reads nothing else.
//   busy     a save that doesn't say (most still don't) reads every entry that may still be changing: all but the
//            quiet ones below. This is what a save always did, minus the fixes that have ended.
//   quiet    entries that have stopped changing (a run that ended a while ago, a closed PR, a fix that landed: most of
//            the state by size) are read a slice at a time, a fifteenth of them on each pass, so a change made to one
//            late is still written within about thirty seconds, and no pass reads them all at once.
//
// The first save after a start and the last before a stop read everything (`whole`). And while writers move to naming
// what they change, the busy pass also runs by the clock (SAFETY_EVERY) though nobody asked: what it then finds was
// changed by a writer that named something else, and is said, so it can be put right.
//
// A pass only lists what changed. An entry counts as written once the writer says it is (commit), after its write
// landed: one whose write failed is still changed, and the next pass, of any kind, lists it again.
import { entriesOf, settled, valueOf } from './merge.ts'

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
export type Written = { key: string; value: string | null } // null: the entry was deleted

const SLICES = 15 // passes a round over the quiet entries takes (a pass a second: a quarter of a minute)
export const SAFETY_EVERY = 5 * 60_000

const ENDED = new Set(['landed', 'spent', 'superseded'])
/** An entry that has stopped changing: merge.ts's (ended runs, closed PRs), and a fix that ended a while ago, which nothing writes again. */
export function quiet(key: string, v: unknown, now = Date.now()): boolean {
  if (settled(key, v, now)) return true
  if (!key.startsWith('fixes/') || !v || typeof v !== 'object') return false
  const f = v as { state?: unknown; endedAt?: unknown }
  return (
    typeof f.state === 'string' &&
    ENDED.has(f.state) &&
    typeof f.endedAt === 'string' &&
    now - Date.parse(f.endedAt) > 15 * 60_000
  )
}

export class Saver {
  private state: Record<string, unknown>
  /** Each entry's JSON as last written (or loaded): shared with whoever applies another machine's changes. */
  readonly last: Map<string, string>
  private named = new Set<string>()
  private unsaid = false // a save came that didn't name what it changed
  private first = true
  private busyAt = 0 // when the busy pass last ran
  private round: string[] | undefined // the quiet entries still to read in this round
  private quota = 0 // how much of them (JSON characters) one pass reads
  private roundOwed = false // something was saved unnamed since this round began: another follows it
  private anySince = false // a save of any kind since the busy pass last ran
  private unwritten = new Set<string>() // what the last pass listed and nobody said was written: the next reads it again
  /** How many entries the last pass turned into JSON, and how many characters (for the slow log and the tests). */
  read = { entries: 0, chars: 0 }
  /** Entries the safety pass found changed though every save since had named something else. */
  missed: string[] = []

  constructor(state: Record<string, unknown>, last: Map<string, string>) {
    this.state = state
    this.last = last
  }

  /** This entry changed ("prs/owner/repo#12", "settings"). */
  touch(key: string) {
    this.named.add(key)
    this.anySince = true
  }
  /** Something changed, and the caller didn't say what. */
  unnamed() {
    this.unsaid = true
    this.roundOwed = true
    this.anySince = true
  }
  /** More passes are owed though nobody saves: a round over the quiet entries is under way or due. */
  owes(): boolean {
    return !!this.round?.length || this.roundOwed
  }

  /** These are written: `last` holds them from here on. What a pass listed and is not said here stays to be written. */
  commit(written: Written[]) {
    for (const c of written) {
      if (c.value === null) this.last.delete(c.key)
      else this.last.set(c.key, c.value)
      this.unwritten.delete(c.key)
    }
  }

  // An entry of a pass, read (check) or no longer in the state (gone): listed if it isn't as last written, and once
  // only, whichever ways the pass comes to it (`done`: what it has been to)
  private check(key: string, v: unknown, out: Written[], done: Set<string>) {
    if (done.has(key)) return
    done.add(key)
    const j = JSON.stringify(v)
    if (j === undefined) return
    this.read.entries++
    this.read.chars += j.length
    if (this.last.get(key) !== j) out.push({ key, value: j })
  }
  private gone(key: string, out: Written[], done: Set<string>) {
    if (done.has(key) || !this.last.has(key)) return
    done.add(key)
    out.push({ key, value: null })
  }

  /**
   * What changed since it was last written, entry by entry. `whole`: every entry is read. Nothing is marked here:
   * the caller writes what is listed and says so (commit); until then the next pass lists it again.
   */
  changes(now = Date.now(), whole = false): Written[] {
    const out: Written[] = [],
      done = new Set<string>()
    this.read = { entries: 0, chars: 0 }
    if (this.first || whole) {
      const cur = entriesOf(this.state)
      for (const [k, v] of cur) this.check(k, v, out, done)
      for (const k of this.last.keys()) if (!cur.has(k)) this.gone(k, out, done)
      this.named.clear()
      this.unsaid = false
      this.anySince = false
      this.roundOwed = false
      this.round = undefined
      this.busyAt = now
      this.first = false
      this.unwritten = new Set(out.map((c) => c.key))
      return out
    }
    // named: only what the writers said they changed, and what the pass before listed that was not written
    for (const k of this.unwritten) this.named.add(k)
    for (const k of this.named) {
      const v = valueOf(this.state, k)
      // a whole map named by its name ("settings", "spend"): each of its entries, and the ones it no longer has
      if (!k.includes('/')) {
        const map = isMap(v) ? v : undefined
        if (map) for (const [id, x] of Object.entries(map)) if (x !== undefined) this.check(`${k}/${id}`, x, out, done)
        for (const was of this.last.keys())
          if (was.startsWith(`${k}/`) && (!map || map[was.slice(k.length + 1)] === undefined)) this.gone(was, out, done)
        if (map) {
          this.gone(k, out, done)
          continue
        }
      }
      if (v === undefined) this.gone(k, out, done)
      else this.check(k, v, out, done)
    }
    this.named.clear()
    // busy: every entry that may still be changing, when a save didn't say what it changed, or by the clock
    const safety = !this.unsaid && this.anySince && now - this.busyAt >= SAFETY_EVERY
    let cur: Map<string, unknown> | undefined
    if (this.unsaid || safety) {
      cur = entriesOf(this.state)
      const before = out.length
      for (const [k, v] of cur) {
        if (done.has(k) || (this.last.has(k) && quiet(k, v, now))) continue
        this.check(k, v, out, done)
      }
      for (const k of this.last.keys()) if (!cur.has(k)) this.gone(k, out, done)
      if (safety && out.length > before) {
        this.missed = out.slice(before).map((c) => c.key)
        console.warn(
          `state: ${this.missed.length} entr${this.missed.length === 1 ? 'y' : 'ies'} changed without being named in a save (${this.missed.slice(0, 3).join(', ')}${this.missed.length > 3 ? '…' : ''}): written by the periodic pass`,
        )
        this.roundOwed = true // and the quiet ones are looked at too
      }
      this.unsaid = false
      this.anySince = false
      this.busyAt = now
    }
    // quiet: a slice of the round under way; a new round when one is owed and none is
    if (!this.round?.length && this.roundOwed) {
      cur ??= entriesOf(this.state)
      let chars = 0
      this.round = []
      for (const [k, v] of cur)
        if (this.last.has(k) && quiet(k, v, now)) {
          this.round.push(k)
          chars += this.last.get(k)!.length
        }
      this.quota = Math.ceil(chars / SLICES)
      this.roundOwed = false
    }
    if (this.round?.length) {
      let chars = 0
      while (this.round.length && chars < this.quota) {
        const k = this.round.pop()!,
          v = valueOf(this.state, k)
        if (v === undefined || done.has(k)) continue // gone: the next busy pass writes that
        const was = this.read.chars
        this.check(k, v, out, done)
        chars += this.read.chars - was
      }
    }
    this.unwritten = new Set(out.map((c) => c.key))
    return out
  }
}
