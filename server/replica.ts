// Two machines, one state, no file sync. The machine holding the lease (fleet.ts) is the only one that changes the state;
// every other one follows it over the machines' own link (worker.ts: tailnet only, the machine key):
//
//   the state  a follower asks the holder for its change log since the last change it has (db.ts), every 2s, and
//              applies it (store.ts applyRemote). A run's update is one entry, a few kilobytes. A follower too far
//              behind (or new) takes every entry once, in pages, and is what it was until it has them all. A holder that started from an older copy of its state sends
//              nothing of it: it first takes the newest state back from the machines that followed it (leaveCopy). One
//              that worked on before they could be asked never replaces theirs by its own, nor its own by theirs.
//   files      what agents and the app write beside the state and that the other machine needs to go on where this
//              one stopped: run logs, explanations, drafts, the skills' notes, the settings, and Concierge's Claude
//              sessions (so a run continues in the same conversation there). Each machine keeps an index of those
//              (size, time) and pulls from every other what is newer there, every 20s; a log that only grew comes
//              over from where it was. Worktrees, scratch folders, caches and sign-ins never do: those stay per machine.
//
// What replaced Syncthing, which re-walked ~100k files every minute and re-sent a 7 MB state file on every change.
import { randomUUID } from 'node:crypto'
import {
  appendFile,
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { CLAUDE_HOME, sessionDir } from './agentHome.ts'
import { condition, happened, putRight } from './conditions.ts'
import { reloadConfig } from './config.ts'
import { signInFile } from './signinRules.ts'
import { settingsSync } from './settingsSync.ts'
import { fleet } from './fleet.ts'
import { token } from './machines.ts'
import { CONFIG_DIR, STATE_DIR } from './paths.ts'
import { CLONES } from './config.ts'
import {
  applyRemote,
  changedAt,
  conductors,
  db,
  goOnFromCopy,
  heldOnCopy,
  jobs,
  keepBeforeReplace,
  keepBeforeReplaceAside,
  leftCopy,
  lostAndWentOn,
  lostChanges,
  saveFirst,
  saveNow,
  startedFromCopy,
  timed,
  tookBack,
} from './store.ts'
import { against, newestFirst, replaced, rewritten, sameDatabase, takenBack, sameLine, untold } from './lineage.ts'
import type { Conductor } from './conductors.ts'
import type { Job } from './jobs.ts'
import { call, staleSource } from './worker.ts'
import { Incoming } from './db.ts'
import { digestOfWhole, PATCHES, together } from './patches.ts'
import { every } from './every.ts'
import { expired } from './retention.ts'

// --- where the other machines answer: their heartbeats (hosts/<name>.json, bin/standby) say ------------------------
type Peer = { name: string; base: string; active?: boolean }
export const peers = async () => (await heartbeats()).peers
/** The other machines, and the names of those whose file can't be read now: there, with no address until their next beat. */
async function heartbeats() {
  const dir = join(STATE_DIR, 'hosts'),
    out: Peer[] = [],
    unread: string[] = []
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    if (!f.endsWith('.json') || f.startsWith('.') || f.slice(0, -5) === fleet.machine) continue
    let b: { worker?: string; active?: boolean }
    try {
      b = JSON.parse(await readFile(join(dir, f), 'utf8'))
    } catch {
      unread.push(f.slice(0, -5)) // cut by a crash: its next beat writes it again
      continue
    }
    if (b.worker && /^https?:\/\/[\w.:[\]-]+$/.test(b.worker))
      out.push({ name: f.slice(0, -5), base: b.worker, active: b.active })
  }
  return { peers: out, unread }
}

// --- the state: follow the holder's change log -----------------------------------------------------------------------
/** This database's identity (lineage.ts): a follower that has another one's numbers starts over (it was recreated). */
const epoch = () => db.getKv('epoch') ?? (db.setKv('epoch', randomUUID()), db.getKv('epoch')!)
/**
 * What this version knows of the exchange, said by both sides (a machine on a version before that says nothing: 0), so
 * two versions can follow each other while an update goes round:
 *   1  a fix's patch text is an entry of its own (patches.ts). One that doesn't know is sent whole fixes
 *   2  a whole state is said by its size, and asked for in pages (pageAfter). One that doesn't know is sent it in one answer
 *   3  what a machine says it took of a log is exact: it lets go of what it has no more (sameAs). One that doesn't goes
 *      on saying it took changes that another machine's state has replaced since. So it is judged by the numbers and the
 *      digest alone, as the version before did it: never by a mark, nor by a log's move to another line (sameAs)
 */
const SPEAKS = 3
/**
 * What this machine says it speaks when it asks: 3 only while what it took is exact. It is from the first time in step
 * with a machine that says what it took itself, until a version from before runs here again: that one writes what it took
 * and not that it is exact (the numbers are kept beside, to see it).
 */
const exact = () => db.getKv('exact') === allTaken()
const allTaken = () => JSON.stringify(db.kvOf('applied'))
const setExact = (is: boolean) => {
  const v = is ? allTaken() : ''
  if ((db.getKv('exact') ?? '') !== v) db.setKv('exact', v)
}
/** All of `from`'s state is asked for next, whatever was taken of its log. */
const fromTheStart = (from: string) => {
  const sure = exact()
  db.setKv(`applied:${from}`, '0')
  if (sure) setExact(true)
}
/** This log's identity as one that speaks less than 3 knows it: the one it had before sameAs moved it. */
const before = () => {
  const m = JSON.parse(db.getKv('moved') || 'null') as { now: string; was: string } | null
  return m && m.now === epoch() ? m.was : epoch()
}
/** What the entries here hold, as one that speaks this counts them. */
const digestFor = (speaks: number) => (speaks >= 1 ? db.digest() : digestOfWhole(db))
const epochFor = (speaks: number) => (speaks >= 3 ? epoch() : before())
/** What a machine's state holds of another one's change log: up to change `seq`, as that one said it (`mark`). */
type Claim = { epoch: string; seq: number; mark?: string }
type Changes = {
  speaks?: number
  epoch: string
  identity?: string // the log's own, where `epoch` is the one a machine that speaks less than 3 knows
  head: number
  upto: number
  term?: number
  more?: boolean
  changes?: { key: string; value: string | null }[]
  full?: [string, string][] // every entry, for a machine on a version before the pages
  count?: number // every entry is to be taken: how many there are, to ask for in pages
  proc?: string // the start of that machine that answers, as in each page
  mark?: string // the change `upto`, in one value (db.ts markOf): sent back with the next question
  digest?: string // what the entries there hold (db.ts digest), to compare once a follower is at `head`
  heard?: number // how many of the notices sent with the question are kept there now
  taken?: Record<string, Claim> // what is in the state there of every other machine's log
  jobs?: Job[] // the holder's job rows changed after the follower's `jobsSince` (jobs.ts: not in the change log)
  jobsMore?: boolean
  conductors?: Conductor[] // the holder's conductor rows changed after the follower's `conductorsSince` (conductors.ts: not in the change log)
  conductorsMore?: boolean
}

const refusedTo = new Set<string>() // the machines (and what each had taken) this one said it won't send its state to
/**
 * A machine asked for this one's changes and has some this one lost. Sending it this state would replace those, and
 * taking its state would replace what was done here since: neither is done, each keeps what it has, and you are told.
 */
function refuseApart(name: string | undefined, seq: number, theirEpoch?: string) {
  const by = name ?? 'the other machine' // (one on the version before doesn't say)
  const key = `${by}|${theirEpoch}`
  if (refusedTo.has(key)) return
  refusedTo.add(key)
  const me = fleet.machine,
    from = startedFromCopy()
  const since = from
    ? `${me} ${from.lost ? 'lost its last changes' : 'started from an older copy of its state'} (${from.copy ? `${from.copy}, ` : ''}${from.at}) and worked on from there`
    : `${me} runs on a state that lost changes ${by} had taken`
  const text = `${since}. What was done before that and is not in it is still on ${by} (it took ${me}'s changes up to ${seq}). Nothing is replaced: ${me} keeps its state, ${by} keeps its own and no longer follows. You choose which to go on with. For ${by}'s: stop Concierge on ${me}, let ${by} take over, then start ${me} again: it takes ${by}'s, and keeps what it had in its snapshots folder (before-replace). For ${me}'s: stop Concierge on ${by}, move its ${name ? `state.${name}.db` : 'state database'} (and the -wal and -shm files beside it) to another folder, and start it again: it takes ${me}'s.`
  console.warn(`replica: ${text}`)
  condition('state-apart', { title: `${me} and ${by} each have work the other lacks`, text }, by)
}

/**
 * Whether a machine took, as change `since`, another one than this log has there: this machine lost its last changes and
 * worked on past them, so its number alone says nothing. What was refused is kept: a while later that change is trimmed
 * from the log, and that machine would look like one that is only far behind.
 */
function wentPast(since: number, theirEpoch: string | undefined, mark: string | undefined): boolean {
  if (!mark) return false
  const refused = JSON.parse(db.getKv('refused') || '[]') as string[],
    known = refused.includes(mark)
  if (!rewritten({ epoch: epoch(), mark: known ? 'another' : db.markOf(since) }, { epoch: theirEpoch, mark }))
    return false
  if (!known) db.setKv('refused', JSON.stringify([...refused, mark].slice(-50)))
  lostAndWentOn()
  return true
}

/** The holder's side: what changed after `since` (or every entry, when the follower is new or too far behind). */
export function changesSince(
  since: number,
  theirEpoch?: string,
  jobsSince = 0,
  conductorsSince = 0,
  by?: string,
  speaks = 0,
  mark?: string,
): Changes {
  // (each error here is read by the machine that asked, beside this one's name)
  const held = 'its state is an older one of its own: it asks for the newest before it sends its own'
  if (heldOnCopy() && fleet.mayWrite()) throw new Error(held) // (before epoch(): a copy that has no identity gets none here)
  const head = db.head(),
    mine = epochFor(speaks),
    log = { epoch: mine, head },
    taken = { epoch: theirEpoch, seq: since }
  // This log moved to another line, and this machine may not know what it still has of the one before. Under that one's
  // numbers it is further on: nothing lost, and nothing to choose. Once this log has as many, the digests settle it
  if (mine !== epoch() && since > head && against(log, taken) !== 'in')
    throw new Error(`its change log is at ${head}, and this machine has ${since} of it: asked again as it goes on`)
  // Marked whoever holds the lease, or before that is known: the first save may take the log past what this follower has.
  // (the number of a log no further than that, under an older identity: what was lost had the newer one in it. One that
  // is further on has worked since, so that is for you to choose)
  const said = against(log, taken)
  if (untold(log, taken) || (!startedFromCopy() && said === 'ahead' && head <= since)) {
    lostChanges(head)
    throw new Error(held)
  }
  // (worked on from a copy that has no identity: a follower took changes under an identity the copy never had)
  const unknown = !!startedFromCopy()?.went && !!since && !!theirEpoch && !sameDatabase(mine, theirEpoch)
  if (unknown || said !== 'in' || (speaks >= 3 && wentPast(since, theirEpoch, mark))) {
    if (fleet.mayWrite()) refuseApart(by, since, theirEpoch)
    throw new Error(
      `its state lost changes this machine took from it, or went another way since (its change log is at ${head}, this machine has ${since} of it): not taken. Each keeps its own`,
    )
  }
  // (it follows again: what was apart is settled, whichever way you chose)
  if (by && fleet.mayWrite()) {
    condition('state-apart', undefined, by)
    for (const k of refusedTo) if (k.startsWith(`${by}|`)) refusedTo.delete(k)
  }
  const rows = jobs.changedSince(jobsSince, 501),
    more = rows.length > 500,
    extra = {
      speaks: SPEAKS,
      proc,
      ...(mine !== epoch() && { identity: epoch() }),
      jobs: rows.slice(0, 500),
      ...(more && { jobsMore: true }),
    }
  const crows = conductors.changedSince(conductorsSince, 501)
  Object.assign(extra, { conductors: crows.slice(0, 500), ...(crows.length > 500 && { conductorsMore: true }) })
  // (one that is sent whole fixes holds other entries than these: it compares those)
  const asIs = speaks >= 1
  Object.assign(extra, { digest: digestFor(speaks) })
  if (!since || theirEpoch !== mine || since < (db.oldest() || head + 1) - 1)
    return {
      epoch: mine,
      head,
      upto: head,
      mark: db.markOf(head),
      taken: claims(),
      ...(speaks >= 2 && { count: db.count() }),
      full:
        speaks >= 2
          ? undefined
          : asIs
            ? [...db.all()]
            : together(
                [...db.all(PATCHES)].map(([key, value]) => ({ key, value })),
                (k) => db.get(k),
              ).map((c) => [c.key, c.value!]),
      ...extra,
    }
  const got = db.since(since)
  const upto = got.at(-1)?.seq ?? since
  return {
    epoch: mine,
    head,
    upto,
    mark: db.markOf(upto),
    more: upto < head,
    taken: claims(),
    changes: asIs
      ? got.map(({ key, value }) => ({ key, value }))
      : together(
          got.map(({ key, value }) => ({ key, value })),
          (k) => db.get(k),
        ),
    ...extra,
  }
}

type Page = { epoch: string; head: number; proc: string; part: [string, string][]; term?: number }
/**
 * The holder's whole state, a page at a time, in the order of the keys: what comes after the entry `after`. It goes on
 * changing meanwhile, so the pages are of different moments. What evens them out is the change log, read to its end from
 * the head said with the count before any of it is used (pages): it holds every change made while the pages were read,
 * and an entry set again to what it is changes nothing.
 */
export function pageAfter(after: string, speaks = SPEAKS): Page {
  if (heldOnCopy() && fleet.mayWrite())
    throw new Error('its state is an older one of its own: it asks for the newest before it sends its own')
  return { epoch: epochFor(speaks), head: db.head(), proc, part: db.page(after) }
}

/**
 * A whole copy that would empty this machine: the other side has nothing, or a small fraction of what is here. That is
 * what a machine with a new, empty state looks like (renamed, reinstalled, its file lost), not the fleet's state: taking
 * it would delete everything here to match. Refused and said; a state this small (a new install) takes anything.
 */
export const wouldEmpty = (ours: number, theirs: number) => ours >= 50 && theirs < ours / 10

const unlikes = new Set<string>() // machines whose whole state, taken, was still not what they said they hold
const follow = {
  from: undefined as string | undefined,
  head: 0,
  applied: 0,
  at: 0,
  error: undefined as string | undefined,
}
/**
 * Another machine's whole state, asked for in pages, and as it was at one moment: if it changed while they were read,
 * its log from the first page's head on is read to its end too, before any of it is used. Else this machine would hold
 * a state nobody ever had, and keep it if the other one were gone by the next question. `log`: that question, asked of
 * the same start of that machine. With it, the last answer: the moment the state is of.
 */
async function pages(
  from: string,
  base: string,
  first: Changes,
  speaks: number,
  log: (since: Changes) => Promise<Changes>,
) {
  const anew = () =>
    new Error(`${from} started again, or gave way to another, while its state was read: asked for anew`)
  // (a machine that may save writes nothing before it has all of it: its own log would run on for a state it has not taken)
  const all = new Incoming(db, fleet.mayWrite() ? undefined : PATCHES)
  let moved = false
  for (let after = ''; ;) {
    const p = await call<Page>(base, token(), 'POST', '/x/replica-page', { after, speaks }, 60_000)
    if (staleSource(p.term) || p.proc !== first.proc || p.epoch !== first.epoch) throw anew()
    moved ||= p.head !== first.head
    const last = p.part.at(-1)
    if (!last) break
    all.add(p.part)
    after = last[0]
  }
  let at = first
  while (moved) {
    const r = await log(at)
    // (no changes: that part of its log is trimmed already)
    if (staleSource(r.term) || r.proc !== first.proc || r.epoch !== first.epoch || !r.changes) throw anew()
    all.log(r.changes)
    at = r
    moved = !!r.more
  }
  return { all, at }
}
/** The change `seq` of `from`'s log as it was taken here (undefined: none said, or it is of another number: a stop between the two writes). */
const markTaken = (from: string, seq: number): string | undefined => {
  const [at, mark] = (db.getKv(`mark:${from}`) ?? '').split(' ')
  return Number(at) === seq ? mark : undefined
}
const claims = (): Record<string, Claim> =>
  Object.fromEntries(
    db.kvOf('applied').flatMap(([of, applied]) => {
      const epoch = db.getKv(`epoch:${of}`),
        seq = Number(applied)
      return epoch && seq ? [[of, { epoch, seq, mark: markTaken(of, seq) }]] : []
    }),
  )
/** Whether another machine took, under one number, another change than this machine's log has there. */
const rewrittenHere = (c: Claim) => rewritten({ epoch: epoch(), mark: c.mark && db.markOf(c.seq) }, c)
/** Whether this machine's log lacks what another one took of it. */
const lostSince = (c: Claim) => against({ epoch: epoch(), head: db.head() }, c) !== 'in' || rewrittenHere(c)
/**
 * This machine holds `from`'s state, entry for entry: so it holds of every machine's log what `from` does, no more and
 * no less, whatever it had taken of them itself. That goes for its own log too. If it had lost changes that `from` took
 * (it stopped with the power, and `from` went on), they are back, though under other numbers: its log goes on as the
 * same database one time on, from the last change `from` took. Else, once it runs Concierge again, its followers would
 * hold changes its log no longer tells of, and be refused for having what it has too. One that took more of the lost
 * changes than `from` did is still known by that.
 */
function sameAs(from: string, taken: Record<string, Claim>) {
  for (const [of, c] of Object.entries(taken)) {
    if (of === fleet.machine) {
      if (lostSince(c)) {
        const was = before(),
          now = takenBack(c.epoch, c.seq, epoch())
        db.setKv('moved', JSON.stringify({ now, was }))
        db.setKv('epoch', now)
      }
      continue
    }
    if (of === from || !NAME.test(of)) continue
    const mark = c.mark ? `${c.seq} ${c.mark}` : ''
    // (the number last: a stop between two of these leaves the one it had, or a mark of another number, which says nothing)
    if ((db.getKv(`mark:${of}`) ?? '') !== mark) db.setKv(`mark:${of}`, mark)
    if (db.getKv(`epoch:${of}`) !== c.epoch) db.setKv(`epoch:${of}`, c.epoch)
    if (db.getKv(`applied:${of}`) !== String(c.seq)) db.setKv(`applied:${of}`, String(c.seq))
  }
  // one `from` holds nothing of, this machine holds nothing of either: compared whole, should it run Concierge next
  for (const [of, applied] of db.kvOf('applied'))
    if (of !== from && of !== fleet.machine && !taken[of] && applied !== '0') db.setKv(`applied:${of}`, '0')
}
/** Whether this machine holds work of its own that isn't in the state of one that took this much of its log. */
function unseen(c?: Claim): boolean {
  const own = db.ownWork
  if (!own) return false
  // (what it took is of another line of this log: from before that work, which began after)
  if (!c || c.seq < own || !sameLine(c.epoch, epoch())) return true
  // (it may have more than this log, which lost its last changes: all that is left here is in what it took)
  return against({ epoch: epoch(), head: db.head() }, c) === 'apart' || rewrittenHere(c)
}
/**
 * Whose work is here that `from`, whose state holds what it says in `taken`, never took: this machine's own, done as
 * the last one to run Concierge when the one that runs it now was off by then, or that of another it followed.
 */
function unseenBy(from: string, taken: Record<string, Claim>): string[] {
  const others = exact()
    ? Object.entries(claims()).filter(
        ([of, c]) =>
          of !== from && against({ epoch: taken[of]?.epoch ?? c.epoch, head: taken[of]?.seq ?? 0 }, c) !== 'in',
      )
    : [] // (it may have let go of that work since)
  return [
    ...(unseen(fleet.machine ? taken[fleet.machine] : undefined) ? ['its own'] : []),
    ...others.map(([of]) => `${of}'s`),
  ]
}
/** Where what a machine held is, for you to find: under its state folder. */
const heldIn = (copy?: string) =>
  copy ? `What it held is kept in its snapshots folder: ${basename(copy)}.` : 'No copy of what it held could be kept.'
/**
 * What to say when this machine's state is replaced by `from`'s, and `n` of its entries differ. Said where that may
 * cost something: this machine had worked on from an older copy, or `from` never took work that is here. Not said of one
 * that is only new, or far behind; nor of one whose state was said to be the same and was not (`again`), with no work of
 * its own in it: it has put that right itself and nothing is lost, so it is for the log (pullState), not for you.
 */
function whatReplaced(from: string, n: number, again: boolean, taken?: Record<string, Claim>): string | undefined {
  const me = fleet.machine,
    went = startedFromCopy()?.went,
    lacks = taken ? unseenBy(from, taken).join(', ') : ''
  if (went)
    return `${me} had worked on from an older copy of its state since ${went}, and ${from} runs Concierge now, so ${me} took ${from}'s state whole: ${n} of its entries differed.`
  if (!n) return // (nothing differs: only in what that machine counts and this one keeps elsewhere)
  if (again && taken && !lacks) return
  if (again)
    return `${me} was at the same change as ${from} without holding the state ${from} has, so it took ${from}'s whole state again: ${n} of its entries differed.${lacks && ` It held work ${from} had never taken (${lacks}).`}`
  if (lacks)
    return `${me} held work ${from} had never taken (${lacks}), and ${from} runs Concierge now, so ${me} took ${from}'s state whole: ${n} of its entries differed.`
}
/**
 * What was replaced on a machine is said where you look: on the one that runs Concierge, whose state every machine has.
 * A follower saves nothing in the state, so it keeps the notice beside it, through a restart, shows it itself, and sends
 * it with its question until the machine it follows says it has it (or until it runs Concierge itself).
 */
type Notice = { machine: string; from: string; text: string }
const notices = () => JSON.parse(db.getKv('notices') || '[]') as Notice[]
const keepNotices = (l: Notice[]) => db.setKv('notices', JSON.stringify(l.slice(-10)))
/** Said here, once: sent again (an answer that never came), it is the same one. */
function show({ machine, from, text }: Notice) {
  if (putRight(text)) return // (kept by a version before, which said it)
  if (happened('state-differed', `${machine} and ${from} held different states`, text)) console.warn(`replica: ${text}`)
}
/** Notices of a follower, or this machine's own: how many are in the state from here on (none: it may not save now). */
function hear(l: unknown): number {
  if (!Array.isArray(l) || !l.length || !fleet.mayWrite() || heldOnCopy()) return 0
  for (const n of l.slice(0, 10) as Partial<Notice>[])
    if (NAME.test(String(n?.machine)) && NAME.test(String(n?.from)) && typeof n.text === 'string')
      show({ machine: n.machine!, from: n.from!, text: n.text.slice(0, 2000) })
  return saveFirst('conditions') ? l.length : 0
}
/** What this machine holds is `from`'s state, as of the answer `r`: nothing here is only its own any more. */
function inStep(from: string, r: Changes) {
  db.noOwnWork()
  if (r.identity) db.setKv(`epoch:${from}`, r.identity)
  if (r.taken) sameAs(from, r.taken)
  setExact(!!r.taken) // (one on the version before doesn't say what it took: this machine can't tell what it has)
}
/**
 * One answer from `from`'s change log, taken here: what changed there after the last change this machine has of it, or
 * every entry (this machine is new to it, or too far behind). `still`: whether its state is the one to have, asked
 * again before this machine's own is replaced whole (reading all of it takes a while, and the lease may move). `why`:
 * what to say of a whole state that replaces so many entries; kept before it does, so that a stop leaves none unsaid.
 */
async function take(
  from: string,
  base: string,
  still: () => boolean,
  why: (n: number, r: Changes) => string | undefined = () => undefined,
) {
  const since = Number(db.getKv(`applied:${from}`) ?? 0),
    known = db.getKv(`epoch:${from}`),
    told = notices(),
    sure = exact(),
    speaks = sure ? SPEAKS : 2
  const ask = (had: { since: number; epoch?: string; mark?: string }) =>
    call<Changes>(
      base,
      token(),
      'POST',
      '/x/replica',
      {
        ...had,
        by: fleet.machine,
        speaks,
        ...(told.length && { notices: told }),
        jobsSince: Number(db.getKv(`jobs:${from}`) ?? 0),
        conductorsSince: Number(db.getKv(`conductors:${from}`) ?? 0),
      },
      60_000,
    )
  let r = await ask({ since, epoch: known, mark: markTaken(from, since) })
  if (r.heard) keepNotices(notices().slice(r.heard))
  // an answer from a holder behind the term this machine knows (it was cut off and has not seen who took over):
  // not applied. An answer without a term (an older machine) is taken as before
  if (staleSource(r.term))
    throw new Error(`${from} answers from term ${r.term}, behind the one this machine knows: not taken`)
  // (a machine on the version before sends its state all the same)
  if (against(r, { epoch: known, seq: since }) !== 'in')
    throw new Error(
      `${from}'s state is older than what this machine took from it (its change log is at ${r.head}, this machine has ${since} of it): not taken`,
    )
  // Work that is here and `from` never took: `from`'s changes may be older values of the same entries, and written over it
  // one by one nothing would keep it, nor tell. So all of `from`'s state is taken instead: a copy first, and that is said
  if (r.changes?.length && r.taken && unseenBy(from, r.taken).length) {
    fromTheStart(from)
    r = await ask({ since: 0, epoch: known })
    if (staleSource(r.term))
      throw new Error(`${from} answers from term ${r.term}, behind the one this machine knows: not taken`)
  }
  let copy: string | undefined // of what is here, once kept
  let took: string[] = [] // of a whole state: the entries that were not here as they are there
  const keep = (text?: string) => {
    const was = notices()
    if (text) keepNotices([...was, { machine: fleet.machine!, from, text: `${text} ${heldIn(copy)}` }])
    return () => keepNotices(was)
  }
  const count = r.count ?? r.full?.length
  if (count !== undefined) {
    const ours = db.count()
    if (wouldEmpty(ours, count))
      throw new Error(
        `${from} has ${count} entries where this machine has ${ours}: not taken (its state looks newly made, and taking it would remove what is here)`,
      )
    const got = r.full
      ? undefined
      : await pages(from, base, r, speaks, (at) => ask({ since: at.upto, epoch: at.epoch, mark: at.mark }))
    if (got) r = got.at
    // replaced whole: what is here is kept aside first (the last three such copies, in snapshots/). A machine that may
    // save makes it on the spot: nothing it saves then falls between the copy and the state that takes its place
    if (ours)
      try {
        if (fleet.mayWrite()) copy = keepBeforeReplace()
        else copy = await keepBeforeReplaceAside()
      } catch (e) {
        // what a machine on an older copy holds may be nowhere else: not replaced without a copy
        if (startedFromCopy()) throw e
        console.warn(`replica: couldn't keep a copy before taking ${from}'s state: ${(e as Error).message}`)
      }
    if (!still()) throw new Error(`${from} runs Concierge no more: its state is not taken`)
    if (got) {
      const changes = timed('comparing with the state of another machine', () => got.all.changes())
      const undo = keep(why(changes.length, r))
      try {
        took = timed("another machine's whole state, taken", () => applyRemote(changes))
      } catch (e) {
        undo()
        throw e
      }
    } else {
      took = applyRemote([], new Map(r.full))
      keep(why(took.length, r)) // (a machine on the version before sends all of it at once: compared as it is applied)
    }
    for (const n of notices()) show(n)
    console.log(`replica: took all ${count} entries from ${from}`)
  } else if (r.changes?.length) applyRemote(r.changes)
  if (r.jobs?.length) {
    jobs.apply(r.jobs)
    db.setKv(`jobs:${from}`, String(r.jobs.at(-1)!.updated))
  }
  if (r.conductors?.length) {
    conductors.apply(r.conductors)
    db.setKv(`conductors:${from}`, String(r.conductors.at(-1)!.updated))
  }
  if (r.mark && r.mark !== markTaken(from, r.upto)) db.setKv(`mark:${from}`, `${r.upto} ${r.mark}`)
  db.setKv(`applied:${from}`, String(r.upto))
  db.setKv(`epoch:${from}`, r.epoch)
  if (sure) setExact(true) // (as before: only that number is new)
  return { ...r, whole: count !== undefined, took, copy }
}
async function pullState() {
  if (heldOnCopy() && fleet.mayWrite()) return leaveCopy()
  const from = fleet.elsewhere()
  if (!from) {
    follow.from = undefined
    if (hear(notices())) keepNotices([]) // (its own, from when it followed)
    return
  } // this machine holds it (or nobody does): nothing to follow
  const peer = (await peers()).find((p) => p.name === from)
  if (!peer) {
    Object.assign(follow, { from, error: `no address for ${from} yet` })
    return
  }
  try {
    // worked on from a copy, and now following: the other's state is taken whole, never change by change into this
    // one, so the copy kept of this one is what it was
    if (startedFromCopy()?.went) fromTheStart(from)
    // a long backlog in pages of 2000, then wait for the next tick
    for (let round = 0, again = false, whole = false; round < 50; round++) {
      const r = await take(
        from,
        peer.base,
        () => fleet.elsewhere() === from,
        (n, r) => whatReplaced(from, n, again, r.taken),
      )
      whole ||= r.whole
      if (again && r.took.length)
        console.warn(
          `replica: ${fleet.machine} was at the same change as ${from} without its state; put right from ${from}'s. ${r.took.length} of its entries differed: ${r.took.slice(0, 10).join(', ')}. ${heldIn(r.copy)}`,
        )
      if (r.whole && startedFromCopy()) {
        // what a copy lacked is here: this database holds that machine's state now. From this first answer on, whatever
        // comes of the pages after it: taken whole again, what this machine did would leave the few copies kept
        db.setKv('epoch', replaced(epoch()))
        leftCopy()
      }
      // (now, not once its jobs are here too: until then what this machine had would count as work here still)
      if (r.whole) inStep(from, r)
      if (r.more || r.jobsMore || r.conductorsMore) {
        Object.assign(follow, { from, head: r.head, applied: r.upto, at: Date.now(), error: undefined })
        continue
      }
      // At the same change as that machine, and not the same state: the numbers only say how much of its log was
      // taken, not that both started from the same entries (after a takeover, each may have saved what the other
      // never took). The whole state is taken again, once, what is here kept aside as for any whole copy; and said
      // (a machine on the version before the patches were apart holds the same in other entries: compared as those)
      const unlike = !!r.digest && r.digest !== digestFor(r.speaks ?? 0) && !unlikes.has(from)
      // (a loss of its own is put right by that machine's whole state, whatever comparing the two says)
      const same = !!r.digest && r.digest === digestFor(r.speaks ?? 0)
      const mine = fleet.machine ? r.taken?.[fleet.machine] : undefined
      if ((unlike || (!same && mine && lostSince(mine))) && !whole && !again) {
        fromTheStart(from)
        again = true
        continue
      }
      // (a whole copy that still differs: that machine counts entries this one keeps elsewhere. Not asked again and again.
      // With work of its own since, that is what differs: compared again when it next follows)
      if (unlike && !db.ownWork) {
        unlikes.add(from)
        console.warn(
          `replica: ${from}'s whole state, taken, is still not what it says it holds: not compared with it again`,
        )
      }
      // in step by changes alone: what a copy lacked is here too
      if (startedFromCopy()) {
        db.setKv('epoch', replaced(epoch()))
        leftCopy()
      }
      // (by what is here now, not by the whole state of an answer before: the lease may have come here since, and what was
      // saved then is this machine's own)
      if (same && !r.whole) inStep(from, r)
      Object.assign(follow, { from, head: r.head, applied: r.upto, at: Date.now(), error: undefined })
      break
    }
  } catch (e) {
    Object.assign(follow, { from, error: (e as Error).message })
  }
}

// how long a machine that started from a copy waits for one that is off, or on the version before and can't say, before
// it works on without its word (the variable is for tests)
const COPY_WAIT_MS = Number(process.env.DECK_COPY_WAIT_MS) || 30_000
let askingSince = 0
/**
 * This machine runs Concierge on an older state of its own, and starts nothing on it (store.ts OnCopy). Every other
 * machine is asked how much of this one's change log it has. One that has what the copy lacks: its state is taken back.
 * All answered and none has: nothing more is to be had, and this one works on. One that didn't answer is asked again
 * at the next tick, for COPY_WAIT_MS.
 */
async function leaveCopy() {
  askingSince ||= Date.now()
  // (whatever goes wrong, it goes wrong for COPY_WAIT_MS at most: nothing starts here meanwhile)
  const r = await askForNewest().catch((e: Error) => ({ why: e.message, sure: false }))
  if (heldOnCopy() && fleet.mayWrite()) {
    if (!r.sure && Date.now() - askingSince < COPY_WAIT_MS) return
    goOnFromCopy()
    console.warn(`replica: ${fleet.machine} works on from the older state it has (${r.why})`)
  }
  askingSince = 0
}
/** One round of asking, and the newest state taken back if there is one. Else why not; `sure`: asking again won't help. */
async function askForNewest(): Promise<{ why: string; sure: boolean }> {
  const log = { epoch: db.getKv('epoch'), head: db.head() },
    { peers, unread } = await heartbeats()
  const asked = await Promise.all(
    peers.map((p) =>
      call<{ epoch?: string; applied: number }>(p.base, token(), 'POST', '/x/replica-of', { of: fleet.machine }).then(
        (r) => ({ ...p, epoch: r.epoch, seq: r.applied }),
        () => p.name,
      ),
    ),
  )
  const silent = [...unread, ...asked.filter((a) => typeof a === 'string')],
    [newest] = asked
      .filter((a) => typeof a !== 'string')
      .filter((a) => against(log, a) === 'ahead')
      .sort(newestFirst)
  if (newest && fleet.mayWrite())
    // (else the lease moved meanwhile: this machine follows)
    await takeBack(newest).catch((e: Error) => {
      throw new Error(`couldn't take ${newest.name}'s: ${e.message}`)
    })
  return silent.length
    ? { why: `${silent.join(', ')} didn't say what it has`, sure: false }
    : { why: 'no other machine has a newer one', sure: true }
}
/**
 * The state of `newest` taken whole, as a follower takes one (what is here is kept aside first). The change log then
 * goes on as the same database one time on: every follower compares its whole state with this once, one that has more
 * of the lost changes than `newest` had is known, and so is a copy from before, should this machine start from one again.
 */
async function takeBack(newest: { name: string; base: string; epoch?: string; seq: number }) {
  const me = fleet.machine,
    lost = startedFromCopy()?.lost
  saveNow() // what changed here and is not written yet is part of what is replaced (and kept), not a change to what comes
  // all of it, whatever this copy has of that machine's own change log
  fromTheStart(newest.name)
  for (const k of ['jobs', 'conductors']) db.setKv(`${k}:${newest.name}`, '0')
  const still = () => fleet.mayWrite()
  let r = await take(newest.name, newest.base, still)
  db.setKv('epoch', takenBack(newest.epoch!, newest.seq))
  inStep(newest.name, r)
  tookBack(r.took)
  const text = `${me} ${lost ? 'had lost the last changes of its state (it stopped before they were on its disk)' : 'started from an older copy of its state'}, so it took ${newest.name}'s back: the newest among the machines. What only ${me} had (its last changes before it stopped, and what it did since it started) is not in it; what it started from is kept: ${r.copy ? `${basename(r.copy)}, in its snapshots folder` : 'nowhere, no copy could be made'}.`
  console.log(`replica: ${text}`)
  happened('state-taken-back', `${me} started from an older state`, text)
  // (the state is whole from the first answer: a page of these that doesn't come is said, and undoes nothing)
  try {
    while (r.more || r.jobsMore || r.conductorsMore) r = await take(newest.name, newest.base, still)
  } catch (e) {
    console.warn(`replica: not all of ${newest.name}'s jobs came with its state: ${(e as Error).message}`)
  }
}

// --- files: an index of what may travel, and a pull of what is newer elsewhere --------------------------------------
type Root = { id: string; dir: string; walk: string[]; keep?: (rel: string) => boolean } // walk: the top-level files and folders that travel ('' : all); keep: which of what is under them
// the session folders of runs Concierge started: Claude names one after the run's working directory, every other character a dash
const SESSION_DIRS = [process.env.DECK_CODE || process.env.CODE_DIR, STATE_DIR, CLONES]
  .filter((x): x is string => !!x)
  .map(sessionDir)
const ROOTS: Root[] = [
  {
    id: 'state',
    dir: STATE_DIR,
    walk: [
      'logs',
      'explain',
      'domain',
      'drafts',
      'devlogs',
      'atlas',
      'crit',
      'evals',
      'review-records',
      'review-pr-records',
      'review-pr',
      'revise',
      'norms.json',
      'events.jsonl',
      // your organization's skills, as every machine shares them (orgSkills.ts): a machine claude.ai never synced them to runs them from here
      'org-skills',
      // Design's screenshots, per PR and commit (visuals.ts): captured on the machine that has the checkout, shown anywhere
      'visuals',
      // the Board's visuals (boardVisuals.ts): made on the machine that read the message, shown anywhere
      'board-visuals',
    ],
  },
  { id: 'config', dir: CONFIG_DIR, walk: [''] },
  // Claude files a session under its working directory with every other character a dash: Concierge's agents all work
  // under the clones folder, the same path on every machine. Your own sessions elsewhere stay where they are
  // Only those sessions travel, by the folder each run worked in: your clones (and their worktrees) and Concierge's own
  // worktrees in its state folder. Your Claude settings never do: they are yours, and each machine's own
  {
    id: 'claude',
    dir: CLAUDE_HOME,
    walk: ['projects'],
    keep: (rel: string) => {
      const d = rel.split('/')[1]
      return !d || SESSION_DIRS.some((p) => d.startsWith(p))
    },
  },
]
// never: checkouts and what they rebuild, scratch, conflict copies, and the sign-ins (each machine signs in itself)
const SKIP_DIR = new Set([
  'node_modules',
  '.venv',
  'venv',
  '.pnpm-store',
  'uv-cache',
  '__pycache__',
  '.git',
  '.nx',
  '.turbo',
  '.next',
  'coverage',
  'worktrees',
])
// in an account's folder: what is a link on each machine (to your files and to this machine's plugins), never a copy from another
const LINKED =
  /^accounts\/[^/]+\/(claude|codex)\/(settings\.json|CLAUDE\.md|config\.toml|skills|commands|agents|plugins)(\/|$)/
// a sign-in travels or stays as its kind says (signinRules.ts): today every kind's stays
// mcp.env: your values for the bank's connections, on this machine alone (localEnv.ts)
const skipFile = (root: string, rel: string) =>
  (root === 'config' && rel === 'mcp.env') ||
  /\.tmp$|\.sync-conflict-|\.bak-|(^|\/)\.st(folder|ignore|versions)/.test(rel) ||
  (root === 'config' && (signInFile(rel) === 'machine' || LINKED.test(rel)))
const MAX = 512 * 1024 * 1024 // a file bigger than this is someone's mistake, not state
/** The mode a pulled file is written with: the settings folder holds keys and sign-ins, so only you read it. */
const privateOf = (k: string) => (k.startsWith('config:') ? 0o600 : 0o644)

type Entry = { size: number; mtimeMs: number; v: number }
const index = new Map<string, Entry>() // "<root>:<rel>"
const proc = randomUUID() // this index's identity: a pull with another one's numbers asks for all of it again
let ver = 0,
  scanned: Promise<void> | undefined,
  scanning = false

/** Whether `<root>:<rel>` is one that travels (the same rules as the scan: a request for anything else is refused). */
function travels(rootId: string, rel: string): Root | undefined {
  const root = ROOTS.find((r) => r.id === rootId)
  if (
    !root ||
    !rel ||
    rel.includes('\0') ||
    rel.split('/').some((p) => p === '..' || p === '' || SKIP_DIR.has(p)) ||
    skipFile(rootId, rel)
  )
    return undefined
  const top = root.walk.some(
    (w) =>
      w === '' ||
      rel === w ||
      rel.startsWith(w + '/') ||
      (w === 'events.jsonl' && /^events(\.[\w-]+)?\.jsonl$/.test(rel)),
  )
  return top && (!root.keep || root.keep(rel)) ? root : undefined
}

async function walk(root: Root, rel: string, depth = 0): Promise<void> {
  if (root.keep && rel && !root.keep(rel)) return
  const abs = join(root.dir, rel)
  const st = await lstat(abs).catch(() => undefined)
  if (!st || st.isSymbolicLink()) return // a link points somewhere of that machine's own (a skills folder, a cache): never followed
  if (st.isFile()) {
    if (st.size > MAX || skipFile(root.id, rel)) return
    const key = `${root.id}:${rel}`,
      was = index.get(key)
    if (!was || was.size !== st.size || was.mtimeMs !== Math.floor(st.mtimeMs))
      index.set(key, { size: st.size, mtimeMs: Math.floor(st.mtimeMs), v: ++ver })
    return
  }
  if (!st.isDirectory() || depth > 8) return
  const kids = await readdir(abs, { withFileTypes: true }).catch(() => [])
  if (kids.some((k) => k.name === '.git')) return // a checkout (a skill's worktree): git rebuilds it from the branch
  for (const k of kids)
    if (!SKIP_DIR.has(k.name) && !(k.isDirectory() && /^wt/.test(k.name)))
      await walk(root, rel ? `${rel}/${k.name}` : k.name, depth + 1)
}
async function scan() {
  if (scanning) return
  scanning = true
  try {
    for (const root of ROOTS)
      for (const w of root.walk) {
        if (w === 'events.jsonl') {
          for (const f of await readdir(root.dir).catch(() => [] as string[]))
            if (/^events(\.[\w-]+)?\.jsonl$/.test(f)) await walk(root, f, 1)
        } else await walk(root, w, w ? 1 : 0)
      }
  } finally {
    scanning = false
  }
}

/** The index, or what changed in it after `since` (any machine's side). */
export async function filesSince(since: number, theirProc?: string) {
  await (scanned ??= scan())
  const all = !since || theirProc !== proc
  const entries = [...index].filter(([, e]) => all || e.v > since).map(([k, e]) => [k, e.size, e.mtimeMs] as const)
  return { proc, ver, entries }
}
/** A piece of a file that travels (8 MB at most), for another machine. */
export async function readPiece(key: string, from = 0, len = 8 * 1024 * 1024) {
  const i = key.indexOf(':'),
    rootId = key.slice(0, i),
    rel = key.slice(i + 1)
  const root = travels(rootId, rel)
  if (!root) throw new Error('not a file that travels')
  const fh = await open(join(root.dir, rel), 'r')
  try {
    const { size, mtimeMs } = await fh.stat()
    const n = Math.max(0, Math.min(len, size - from)),
      buf = Buffer.alloc(n)
    if (n) await fh.read(buf, 0, n, from)
    return { size, mtimeMs: Math.floor(mtimeMs), data: buf.toString('base64') }
  } finally {
    await fh.close()
  }
}

const pulled = new Map<
  string,
  { proc: string; ver: number; at: number; pending: number; skipped?: number; error?: string }
>()
/**
 * The same time, as far as both sides keep one. A file taken from another machine is given the time it has there; a
 * disk that keeps whole seconds (a folder mounted into a container) drops the rest, and setting a time can round its
 * last millisecond away. Compared exactly, such a file never looked like the one it came from, and was taken again
 * every time it was looked at.
 */
const sameTime = (a: number, b: number) =>
  Math.abs(a - b) <= 1 || ((a % 1000 === 0 || b % 1000 === 0) && Math.floor(a / 1000) === Math.floor(b / 1000))
/** Whether a file there is newer than ours. */
export const newer = (there: { size: number; mtimeMs: number }, here?: { size: number; mtimeMs: number }) =>
  !here || (there.mtimeMs > here.mtimeMs && (there.size !== here.size || !sameTime(there.mtimeMs, here.mtimeMs)))
/** Whether two files hold the same bytes (the second may not be there yet). For the settings: small files. */
const sameBytes = async (a: string, b: string) => {
  const [x, y] = await Promise.all([readFile(a), readFile(b).catch(() => undefined)])
  return !!y && x.equals(y)
}

/** Whether to take that file from that machine. The settings come only from the machine running Concierge (the lease),
 *  as it has them: a machine that just joined has newer ones of its own (its onboarding), and newest-wins would hand
 *  those (no repositories) to every machine. Everything else: whichever copy is newer. */
export function takes(
  k: string,
  peer: { active?: boolean },
  there: { size: number; mtimeMs: number },
  here: { size: number; mtimeMs: number } | undefined,
  holder = fleet.mayWrite(),
) {
  if (!k.startsWith('config:')) return newer(there, here)
  // the settings themselves come as a log of changes once this machine is in step with one (settingsSync.ts): a
  // whole file from the machine running Concierge would put back what an entry already changed here
  if (k === 'config:config.json' && settingsSync.carries()) return false
  return !holder && !!peer.active && (!here || here.size !== there.size || !sameTime(here.mtimeMs, there.mtimeMs))
}

async function pullFiles() {
  await (scanned ??= scan())
  for (const peer of await peers()) {
    const was = pulled.get(peer.name)
    try {
      const r = await call<Awaited<ReturnType<typeof filesSince>>>(
        peer.base,
        token(),
        'POST',
        '/x/replica-files',
        { since: was?.ver ?? 0, proc: was?.proc },
        60_000,
      )
      // never one past its keeping (retention.ts): this machine removed it, and a machine that hasn't yet would hand it back
      const todo = r.entries.filter(
        ([k, size, mtimeMs]) =>
          travels(k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)) &&
          !expired(k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1), mtimeMs) &&
          takes(k, peer, { size, mtimeMs }, index.get(k)),
      )
      // the settings first: a machine that just joined has thousands of files to take, and shows its onboarding until
      // these come. config.json and the other files at the top of the settings before the accounts' homes beside them
      // (each a whole agent home, sessions and all: a hundred megabytes and more)
      const first = (k: string) =>
        k === 'config:config.json'
          ? 0
          : k.startsWith('config:') && !k.slice(7).includes('/')
            ? 1
            : k.startsWith('config:')
              ? 2
              : 3
      todo.sort((a, b) => first(a[0]) - first(b[0]))
      let left = todo.length
      const failed: string[] = []
      // how far it is, while it goes (a first pull takes a while): Settings → Machines and bin/standby read it
      const progress = () =>
        pulled.set(peer.name, {
          proc: was?.proc ?? '',
          ver: was?.ver ?? 0,
          at: was?.at ?? 0,
          pending: left,
          ...(failed.length && { skipped: failed.length }),
        })
      if (todo.length) progress()
      const made = new Map<string, string>() // the temporary file each is written under, to take away if it fails
      for (const [k, size, mtimeMs] of todo)
        try {
          const i = k.indexOf(':'),
            root = travels(k.slice(0, i), k.slice(i + 1))!,
            abs = join(root.dir, k.slice(i + 1))
          const here = index.get(k)
          // a log that only grew (it is only ever added to): the new part; anything else: all of it. Notes and other
          // text are edited, so one that got longer is not its old text with more after it
          let from = here && size > here.size && /\.(jsonl|log)$/.test(k) ? here.size : 0
          const append = from > 0,
            tmp = `${abs}.${proc.slice(0, 8)}.tmp`
          if (!append) made.set(k, tmp)
          await mkdir(dirname(abs), { recursive: true })
          // a whole file lands under a temporary name, then takes its place; what comes from the settings folder (keys,
          // sign-ins) is readable by you alone, here as where it came from
          if (!append) await writeFile(tmp, '', { mode: privateOf(k) })
          while (from < size) {
            const p = await call<{ data: string }>(
              peer.base,
              token(),
              'POST',
              '/x/replica-file',
              { key: k, from },
              120_000,
            )
            const buf = Buffer.from(p.data, 'base64')
            if (!buf.length) break
            await appendFile(append ? abs : tmp, buf)
            from += buf.length
          }
          // the settings saved again there as they were (a later date, the same bytes): nothing to apply here
          const applies = k === 'config:config.json' && !(await sameBytes(tmp, abs))
          if (!append) {
            await rename(tmp, abs)
            await chmod(abs, privateOf(k)).catch(() => {})
          }
          // the main server's settings apply at once, not at the next 5-minute check, and the clones follow them
          if (applies)
            void reloadConfig()
              .then(() => import('./setup.ts'))
              .then((m) => m.ensureClones())
          // their time on our copy: the other side then sees the same file, and never pulls it back
          await utimes(abs, new Date(), new Date(mtimeMs)).catch(() => {})
          const st = await stat(abs).catch(() => undefined)
          if (st) index.set(k, { size: st.size, mtimeMs: Math.floor(st.mtimeMs), v: ++ver })
          left--
          if (left % 50 === 0) progress()
        } catch (e) {
          // this one can't be written here (a folder that is a link on this machine, a path it can't have): skipped and
          // said, so the rest still come over and the machines still count as in step
          left--
          failed.push(k)
          {
            const t = made.get(k)
            if (t) await rm(t, { force: true }).catch(() => {})
          } // a pull that failed leaves nothing half-written behind
          if (failed.length <= 3) console.warn(`replica: can't take ${k} from ${peer.name}: ${(e as Error).message}`)
        }
      pulled.set(peer.name, {
        proc: r.proc,
        ver: r.ver,
        at: Date.now(),
        pending: left,
        ...(failed.length && { skipped: failed.length }),
      })
      if (todo.length) console.log(`replica: ${todo.length} file${todo.length === 1 ? '' : 's'} from ${peer.name}`)
    } catch (e) {
      pulled.set(peer.name, { ...(was ?? { proc: '', ver: 0, at: 0, pending: 0 }), error: (e as Error).message })
    }
  }
}

// --- the settings first: right after a start, before the full scan ------------------------------------------------------
// The full pull above waits for this machine's first scan of every file that travels, which takes minutes after each
// restart (an update restarts it). Meanwhile the machine acted on settings that may have changed while it was down: a
// repository unticked and ticked again elsewhere looked still unticked here, and was taken off. So the settings at the
// top of the folder (config.json, secrets.json, …) come over at once, compared with the files themselves rather than
// the index, every few seconds until the full pull has caught up with the machine running Concierge.
let settingsAt = 0,
  warnedOld = false // when this machine last had the running machine's settings (0: not since it started)
/** The settings at the top of the folder, as this machine has them now: what another one takes first after its start. */
async function settingsHere(): Promise<[string, number, number][]> {
  const out: [string, number, number][] = []
  for (const f of await readdir(CONFIG_DIR).catch(() => [] as string[])) {
    if (!travels('config', f)) continue
    const st = await stat(join(CONFIG_DIR, f)).catch(() => undefined)
    if (st?.isFile() && st.size <= MAX) out.push([`config:${f}`, st.size, Math.floor(st.mtimeMs)])
  }
  return out
}
/** Whether this machine has the settings of the machine running Concierge since it started (or runs it itself). */
export const settingsFresh = () => !fleet.machine || fleet.mayWrite() || settingsAt > 0
async function pullSettings() {
  if (!fleet.machine || fleet.mayWrite()) return
  const peer = (await peers()).find((p) => p.active)
  if (!peer) return
  // only the few files at the top of the settings, read from disk there (not its whole index, nor its scan)
  const list = await call<[string, number, number][]>(
    peer.base,
    token(),
    'POST',
    '/x/replica-settings',
    {},
    15_000,
  ).catch((e: Error) => {
    if (!warnedOld) {
      warnedOld = true
      console.warn(
        `replica: ${peer.name} can't send its settings alone yet (${e.message}): they come with the full pull`,
      )
    }
    return undefined
  })
  if (!list) return
  for (const [k, size, mtimeMs] of list) {
    if (!k.startsWith('config:') || k.slice(7).includes('/') || !travels('config', k.slice(7))) continue
    const abs = join(CONFIG_DIR, k.slice(7))
    const st = await stat(abs).catch(() => undefined)
    const here = st && { size: st.size, mtimeMs: Math.floor(st.mtimeMs) }
    if (!takes(k, peer, { size, mtimeMs }, here, false)) continue
    const tmp = `${abs}.${proc.slice(0, 8)}.tmp`
    await writeFile(tmp, '', { mode: 0o600 })
    for (let from = 0; from < size;) {
      const p = await call<{ data: string }>(peer.base, token(), 'POST', '/x/replica-file', { key: k, from }, 120_000)
      const buf = Buffer.from(p.data, 'base64')
      if (!buf.length) break
      await appendFile(tmp, buf)
      from += buf.length
    }
    // saved again there as it was (a later date, the same bytes): only the date is taken, and nothing is read again
    const same = await sameBytes(tmp, abs)
    if (same) await rm(tmp, { force: true })
    else {
      await rename(tmp, abs)
      await chmod(abs, 0o600).catch(() => {})
    }
    await utimes(abs, new Date(), new Date(mtimeMs)).catch(() => {})
    if (same) continue
    if (k === 'config:config.json') {
      await reloadConfig()
      void import('./setup.ts').then((m) => m.ensureClones())
    }
    console.log(`replica: took the settings' ${k.slice(7)} from ${peer.name} first`)
  }
  settingsAt = Date.now()
}

// --- where it stands (Settings → Machines, and bin/standby before a hand-over) ----------------------------------------
export function replicaStatus() {
  const now = Date.now()
  const files = Object.fromEntries(
    [...pulled].map(([n, p]) => [n, { at: p.at, pending: p.pending, skipped: p.skipped, error: p.error }]),
  )
  // Whom it is to follow, from before its first look there has ended (just started, or the lease has just moved): until
  // then it can't say it has caught up, and the numbers it has are of nobody, or of another machine's log
  const from = fleet.elsewhere() ?? follow.from,
    looked = follow.from === from,
    itsFiles = from ? pulled.get(from) : undefined
  const stateOk = !from || (looked && !follow.error && now - follow.at < 15_000 && follow.applied >= follow.head)
  const filesOk = !from || (!!itsFiles && now - itsFiles.at < 90_000 && !itsFiles.pending)
  return {
    me: fleet.machine,
    head: db.head(),
    following: from,
    applied: looked ? follow.applied : 0,
    sourceHead: looked ? follow.head : 0,
    stateAt: looked ? follow.at : 0,
    stateError: looked ? follow.error : undefined,
    files,
    caughtUp: stateOk && filesOk,
  }
}

// --- what used to be files in the synced hosts folder: heartbeats, a restart asked, a new machine key -----------------
const NAME = /^[\w.-]{1,64}$/
async function writeAtomic(file: string, data: string, mode?: number) {
  await mkdir(dirname(file), { recursive: true })
  // a tmp of its own: two writes of one file at once (two beats) must not interleave into one broken file
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await writeFile(tmp, data, mode ? { mode } : undefined)
  await rename(tmp, file)
}

/** The worker's named calls for the other machines: the change log, the file index, a file's piece, the status, and
 * the few things each machine's bin/standby and Settings → Machines send each other. */
export const replicaExtras = {
  // another machine's heartbeat (its bin/standby sends it every 10s): kept where this one's bin/standby reads it
  beat: async (b: { name?: string; beat?: Record<string, unknown> }) => {
    if (!b.name || !NAME.test(b.name) || b.name === fleet.machine || !b.beat || typeof b.beat !== 'object')
      throw new Error('bad beat')
    await writeAtomic(join(STATE_DIR, 'hosts', `${b.name}.json`), JSON.stringify(b.beat))
  },
  // Settings → Machines asked this machine to restart its Concierge: a note its bin/standby acts on (only that)
  'ask-restart': async (b: { by?: string }) => {
    await writeAtomic(
      join(STATE_DIR, 'hosts', `${fleet.machine}.ask`),
      JSON.stringify({ restart: Date.now(), by: typeof b.by === 'string' ? b.by.slice(0, 64) : undefined }),
    )
  },
  // a new machine key, sent with the old one before it changes there (the old one still works 10 minutes)
  token: async (b: { token?: string }) => {
    if (!b.token || !/^[0-9a-f]{64}$/.test(b.token)) throw new Error('bad key')
    await writeAtomic(join(STATE_DIR, 'worker-token'), b.token + '\n', 0o600)
  },
  replica: async (b: {
    since?: number
    epoch?: string
    by?: string
    speaks?: number
    mark?: string
    notices?: unknown
    jobsSince?: number
    conductorsSince?: number
  }) => {
    const heard = hear(b.notices) // (first: they are kept whatever is said of the state)
    return {
      ...changesSince(
        Number(b.since) || 0,
        b.epoch,
        Number(b.jobsSince) || 0,
        Number(b.conductorsSince) || 0,
        b.by && NAME.test(b.by) ? b.by : undefined, // (a machine on the version before doesn't say)
        Number(b.speaks) || 0,
        typeof b.mark === 'string' ? b.mark : undefined,
      ),
      ...(heard && { heard }),
      term: fleet.term?.(),
    }
  },
  'replica-page': async (b: { after?: string; speaks?: number }) => ({
    ...pageAfter(String(b.after ?? ''), Number(b.speaks) || SPEAKS),
    term: fleet.term?.(),
  }),
  // how much of another machine's change log this one has taken, and under which identity: what a machine that
  // started from an older copy of its state asks every other one, to take the newest back (leaveCopy)
  'replica-of': async (b: { of?: string }) => {
    if (!b.of || !NAME.test(b.of)) throw new Error('bad name')
    return { epoch: db.getKv(`epoch:${b.of}`), applied: Number(db.getKv(`applied:${b.of}`) ?? 0) }
  },
  'replica-files': async (b: { since?: number; proc?: string }) => filesSince(Number(b.since) || 0, b.proc),
  'replica-file': async (b: { key: string; from?: number }) => readPiece(String(b.key), Number(b.from) || 0),
  'replica-status': async () => replicaStatus(),
  'replica-settings': async () => settingsHere(),
}

/**
 * At start: what holds keys or sign-ins in the settings folder is made readable by you alone (pulls before this fix
 * left them readable by every user and every agent on the machine), and temporary files a failed pull left are removed.
 */
export async function tidy(config = CONFIG_DIR, state = STATE_DIR) {
  const priv = async (p: string) => {
    await chmod(p, 0o600).catch(() => {})
  }
  await priv(join(config, 'secrets.json'))
  for (const dir of ['secrets', 'azure'])
    for (const f of await readdir(join(config, dir)).catch(() => [] as string[])) {
      const p = join(config, dir, f)
      if ((await lstat(p).catch(() => undefined))?.isFile()) await priv(p)
    }
  const old = Date.now() - 3600_000 // not one a pull is writing now
  for (const dir of [config, join(state, 'logs')])
    for (const f of await readdir(dir).catch(() => [] as string[])) {
      if (!/\.[0-9a-f]{8}\.tmp$/.test(f)) continue
      const p = join(dir, f),
        st = await stat(p).catch(() => undefined)
      if (st?.isFile() && st.mtimeMs < old) await rm(p, { force: true }).catch(() => {})
    }
}
void tidy()

if (fleet.machine) {
  // how often: the state every 2s, files every 20s (a test sets them shorter)
  const stateMs = Number(process.env.DECK_REPLICA_MS) || 2_000,
    filesEvery = Number(process.env.DECK_REPLICA_FILES_MS) || 20_000
  // this log's identity, from the first start on: a disk that lost the first work done here still has it, and isn't taken
  // for another database. (a copy that has none says so by that: lineage.ts against)
  if (!startedFromCopy()) epoch()
  for (const n of notices()) show(n) // (what no machine that runs Concierge has yet)
  every('replica state', pullState, stateMs)
  // what the other machines have that is newer is asked for every tick (a small question). Walking this machine's own
  // files to see what changed here (about fifteen thousand of them) is done every tick only while something is going
  // on (the state changed in the last two minutes: a run, a poll that found something); in a quiet hour, every five minutes
  let walkedAt = 0
  const walkDue = () => Date.now() - changedAt() < 2 * 60_000 || Date.now() - walkedAt > 5 * 60_000
  every(
    'replica files',
    () =>
      (walkDue()
        ? scan().then(() => {
            walkedAt = Date.now()
          })
        : Promise.resolve()
      ).then(pullFiles),
    filesEvery,
  )
  // the settings first, every 5s, until the full pull has caught up from the running machine (then it carries them)
  const settingsTick = every(
    'replica settings',
    () => {
      const from = fleet.elsewhere()
      if (from && pulled.get(from)?.at && !pulled.get(from)?.pending) {
        clearInterval(settingsTick)
        return
      }
      return pullSettings().catch((e: Error) => console.warn(`replica: settings: ${e.message}`))
    },
    Number(process.env.DECK_REPLICA_SETTINGS_MS) || 5_000,
  )
  void (scanned ??= scan())
}
