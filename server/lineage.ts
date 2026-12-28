// Which state a machine's change log tells of (db.ts), and whether what another machine took from that log is still in
// it. A log is numbered, but a number alone says little: a machine that starts from an older copy of its state goes on
// numbering where the copy stopped, so the same numbers come to mean other changes. The log's identity (its epoch,
// kept in the database and sent with every answer: replica.ts) says where that happened:
//
//   <id>/<n>/<at>.<tag>/<at>.<tag>…
//
//   id   the database, from its first follower on
//   n    how many times its machine replaced its state by a newer one. A version from before the forks reads only these two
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
/** The identity of this database (`epoch`) once it holds the state another machine took from its log `taken`, up to change `at`. */
export function takenBack(epoch: string, taken: string, at: number): string {
  const t = parse(taken)
  return [parse(epoch).id, t.n + 1, ...t.forks, forkAt(at)].join('/')
}
/** The identity of this database once it holds all of another machine's state: its followers compare theirs whole, once. */
export function replaced(epoch: string): string {
  const { id, n } = parse(epoch)
  return `${id}/${n + 1}`
}

export type Taken = { epoch?: string; seq: number }
/**
 * What a machine took from a log, against that log as it is now:
 *   in     all of it is there (or it was another database's: that one was made anew)
 *   ahead  it has changes this log lost, and everything the log had when it lost them
 *   apart  it has changes this log lost, and the log had others by then that it never took
 */
export function against(log: { epoch?: string; head: number }, taken: Taken): 'in' | 'ahead' | 'apart' {
  if (!taken.epoch || !taken.seq) return 'in'
  if (!log.epoch) return 'ahead' // a copy from before the database's first follower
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
  return i >= a.forks.length - 1 ? 'ahead' : 'apart'
}
/** The newest first, of what machines took from one log: the later line, then the further along it. */
export function newestFirst(x: Taken, y: Taken): number {
  const a = parse(x.epoch ?? ''),
    b = parse(y.epoch ?? '')
  return b.n - a.n || b.forks.length - a.forks.length || y.seq - x.seq
}
