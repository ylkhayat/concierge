// What is not as it should be in Concierge itself, as it is now: each condition of shared/setup.ts that holds, since when
// and in which words. It is there while it lasts and gone once it is over: a present state, with no history and nothing
// to mark as read. The Inbox lists the ones that stop work under Setup, Settings → Machines the rest.
import { createHash } from 'node:crypto'
import { CONDITIONS, setupOf, type ConditionId, type Holds } from '../shared/setup.ts'
import { waiting } from './join.ts'
import { failedSaves, save, state, STATE_DIR } from './store.ts'

const WORDS = 2000 // the longest text one keeps
let changed: () => void = () => {}
/** Told when one starts, ends or says something else. */
export const whenConditions = (f: () => void) => {
  changed = f
}

const all = () => (state.conditions ??= {})
/** The ones that hold, the newest first. */
export const conditions = (): Holds[] =>
  Object.values(state.conditions ?? {})
    .filter((h) => h.id in CONDITIONS) // (an older server may know one this version does not)
    .sort((a, b) => b.at.localeCompare(a.at))

/**
 * One is on, with what it says, or over (nothing). Calling it at every check is fine: the same words change nothing,
 * and other words keep the time it started. `of`: which of several (one for each machine).
 */
export function condition(id: ConditionId, says: string | { title: string; text: string } | undefined, of?: string) {
  const key = of ? `${id}:${of}` : id,
    was = all()[key]
  if (!says) {
    if (!was) return
    delete all()[key]
  } else {
    const { title, text } = typeof says === 'string' ? { title: undefined, text: says } : says
    if (was && was.text === text.slice(0, WORDS) && was.title === title) return
    all()[key] = {
      id,
      key,
      at: was?.at ?? new Date().toISOString(),
      text: text.slice(0, WORDS),
      ...(title && { title }),
    }
  }
  save(`conditions/${key}`)
  changed()
}

const first = new Map<ConditionId, number>()
/** The words of a condition that may be a moment's trouble (one sync that failed, a machine not heard yet): nothing
 *  until it has lasted `ms`. One that is on already stays on. */
export function lasting<T>(id: ConditionId, says: T | undefined, ms: number, now = Date.now()): T | undefined {
  if (!says) {
    first.delete(id)
    return undefined
  }
  if (!first.has(id)) first.set(id, now)
  return all()[id] || now - first.get(id)! >= ms ? says : undefined
}

const KEEP = 12,
  KEEP_MS = 30 * 86_400_000
/** Something that happened once and is over (a difference between two machines that was put right): the newest few of
 *  its kind are kept for a month, and nothing ends one sooner. The same words are one. */
export function happened(id: ConditionId, title: string, text: string): boolean {
  const mine = () => conditions().filter((h) => h.id === id)
  if (mine().some((h) => h.text === text.slice(0, WORDS))) return false
  // (named by its words: a machine that shows it before the one it follows has it adds no second one)
  condition(id, { title, text }, createHash('sha256').update(text).digest('hex').slice(0, 12))
  const old = Date.now() - KEEP_MS
  for (const h of mine().filter((h, i) => i >= KEEP || Date.parse(h.at) < old)) condition(id, undefined, h.key.slice(id.length + 1)) // prettier-ignore
  return true
}

/** What a version before told you of a state that a machine put right itself, no work lost: nothing for you to do. */
export const putRight = (text: string) => / without holding the state /.test(text) && !/ had never taken /.test(text)
/** Those notices, taken back. */
export function dropPutRight() {
  for (const h of conditions())
    if (h.id === 'state-differed' && putRight(h.text)) condition(h.id, undefined, h.key.slice(h.id.length + 1))
}

/** What Setup lists now: the machines that ask to join, and the conditions that stop work or ask for a decision. */
export const setupNow = () => setupOf(conditions(), waiting())

// room on the state's disk: said under the first, and until there is the second again (a disk that stays near the
// line is one condition, not one each time it crosses it)
const GB = 1024 ** 3,
  LOW = 10 * GB,
  ROOM = 12 * GB
let low = false
/**
 * Where the state is kept, as one condition: its disk has little room left (`free`: bytes; undefined when that can't
 * be read, which says nothing), or saves keep failing (store.ts failedSaves: a save or two may be a moment's trouble).
 * Over once there is room and a save got through.
 */
export function storageCondition(free: number | undefined) {
  if (free !== undefined) low = free < (low ? ROOM : LOW)
  const failing = failedSaves()
  condition(
    'storage',
    failing && failing.n >= 3
      ? {
          title: 'The state is not being saved',
          text: `The state is not being saved (${failing.why.slice(0, 160)}): what changes now is held in memory, and written as soon as a save gets through. Look at the disk of ${STATE_DIR}.`,
        }
      : low
        ? {
            title: 'Under 10 GB left on the disk',
            text: `Under 10 GB left on the disk of ${STATE_DIR}: once it is full, nothing is saved. Make room on it.`,
          }
        : undefined,
  )
}
