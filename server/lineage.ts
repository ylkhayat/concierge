// Which state a machine's change log tells of (db.ts), and whether what another machine took from that log is still in
// it. A log is numbered, but a number alone says little: a machine that starts from an older copy of its state goes on
// numbering where the copy stopped, so the same numbers come to mean other changes. The log's identity (its epoch,
// kept in the database and sent with every answer: replica.ts) says where that happened:
//
//   <id>/<n>/<at>.<tag>/<at>.<tag>…
//
//   id   the database, from its first start on (in the version before: from its first follower on, so a copy may have none)
//   n    grows each time its machine replaced its state by a newer one. A version from before the forks reads only these two
//   at   a fork: up to change <at> this log is the one the forks before it tell of, and after it another one. `tag` tells
//        two forks at the same change apart
import { randomUUID } from 'node:crypto'

const parse = (epoch: string) => {
  const [id, n = '0', ...forks] = epoch.split('/')
  return { id, n: Number(n), forks }
}
const forkAt = (at: number) => `${at}.${randomUUID().slice(0, 8)}`

/** The identity of a log that goes on from a copy whose last change was `at`: what came after it is not in it. */
export function forked(epoch: string, at: number): string {
  const { id, n, forks } = parse(epoch)
  return [id, n, ...forks, forkAt(at)].join('/')
}
/**
 * The identity of a database once it holds the state another machine took from its log `taken`, up to change `at`.
 * `mine`: the one it had, when that may be a later one.
 */
export function takenBack(taken: string, at: number, mine = taken): string {
  const { id, n, forks } = parse(taken)
  return [id, Math.max(n, parse(mine).n) + 1, ...forks, forkAt(at)].join('/')
}
/**
 * The identity of this database once it holds all of another machine's state: its followers compare theirs whole, once.
 * By the clock, not one more: done again from the same old copy, one more would be the identity of the first time.
 */
export function replaced(epoch: string): string {
  const { id, n } = parse(epoch)
  replacedAt = Math.max(n + 1, replacedAt + 1, Date.now())
  return `${id}/${replacedAt}`
}
let replacedAt = 0
/** Whether two identities are of one line: one database, not replaced by another state in between. Its numbers go on. */
export const sameLine = (a: string, b: string) => sameDatabase(a, b) && parse(a).n === parse(b).n
export const sameDatabase = (a: string, b: string) => parse(a).id === parse(b).id

export type Taken = { epoch?: string; seq: number }
/**
 * What a machine took from a log, against that log as it is now:
 *   in     all of it is there (or it was another database's: that one was made anew)
 *   ahead  it has changes this log lost, and everything the log had when it lost them
 *   apart  it has changes this log lost, and the log had others by then that it never took
 */
export function against(log: { epoch?: string; head: number }, taken: Taken): 'in' | 'ahead' | 'apart' {
  if (!taken.epoch || !taken.seq) return 'in'
  if (!log.epoch) return 'ahead' // a copy from before the log had an identity
  const a = parse(log.epoch),
    b = parse(taken.epoch)
  if (a.id !== b.id) return 'in'
  if (a.n < b.n) return 'ahead'
  let i = 0
  while (i < a.forks.length && a.forks[i] === b.forks[i]) i++
  // the last change both tell of. (numbers of one `n` go on from each other; after a replacement they start over)
  const shared = Math.min(
    ...[a.forks[i], b.forks[i]].filter((f) => f !== undefined).map((f) => parseInt(f)),
    ...(a.n === b.n ? [log.head] : []),
  )
  if (taken.seq <= shared) return 'in'
  // several forks at one change are starts from one copy with nothing written between them: nothing of this log's own
  // that the other never took. (after a replacement the numbers are another line's: they can't tell)
  return a.n === b.n && a.forks.slice(i + 1).every((f) => parseInt(f) === parseInt(a.forks[i])) ? 'ahead' : 'apart'
}
/**
 * Whether a machine took changes this log lost and only the log's number tells so: no copy was started from, the last
 * changes never reached the disk (a power loss). Once the log has grown past what was taken, nothing would tell.
 */
export const untold = (log: { epoch: string; head: number }, taken: Taken) =>
  against(log, taken) !== 'in' && against({ ...log, head: Infinity }, taken) === 'in'
/**
 * The same loss, once the log has worked on past what was taken: its change of that number is another one than was
 * taken then. `mark`: what that change says, in one value (db.ts markOf), as the log has it now and as it was taken.
 * One of the two missing (a version that sends none, a change no longer kept) says nothing.
 */
export const rewritten = (log: { epoch: string; mark?: string }, taken: { epoch?: string; mark?: string }) => {
  if (!log.mark || !taken.mark || !taken.epoch) return false
  const a = parse(log.epoch),
    b = parse(taken.epoch)
  return a.id === b.id && a.n === b.n && log.mark !== taken.mark // (another `n`: the numbers are another line's)
}
/** The newest first, of what machines took from one log: the later line, then the further along it. */
export function newestFirst(x: Taken, y: Taken): number {
  const a = parse(x.epoch ?? ''),
    b = parse(y.epoch ?? '')
  return b.n - a.n || b.forks.length - a.forks.length || y.seq - x.seq
}
