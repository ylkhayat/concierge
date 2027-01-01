// A Work: everything linked together, the tickets and the pull requests (and so the stacks) that ship one piece of
// work. Linked when a PR names a ticket (title, branch, description), when PRs share a stack, and when you link them
// yourself (@ in the chat). Many to many: a ticket with several PRs, a PR for several tickets, a stack of both.
//
// A Work shares one memory, not one conversation: what you said and decided on any of its members, in order. Every
// run on any member reads it (with what each member's agent last reported), so a decision made on the ticket holds
// for its PRs and their stack, and nothing is decided twice. Each run stays short and cheap; a conversation that
// grows with every turn of every member would cost more each time, and let only one member work at a time.
//
// A member is a key: `pr:owner/repo#12` or `ticket:AI-1418`. The Work's id is stable: when two Works become linked
// they merge into the older one, memories together; one that comes apart keeps the memory with each part.
import { randomUUID } from 'node:crypto'
import type { Pick } from './modelChoice.ts'

export type Said = { text: string; at: string; on: string } // your words, and the member you said them on
/** `account`: the one you picked for this Work, in place of the app's choice (ownPick.ts) */
export type WorkMemory = { id: string; at: string; said: Said[]; links: [string, string][]; account?: Pick }
export type WorkStore = { works: Record<string, WorkMemory>; workOf: Record<string, string> }

/** Every member linked to `start`, itself first. */
export function component(start: string, edges: (k: string) => string[]): string[] {
  const seen = new Set([start]),
    todo = [start]
  while (todo.length)
    for (const n of edges(todo.pop()!))
      if (!seen.has(n)) {
        seen.add(n)
        todo.push(n)
      }
  return [...seen]
}

/**
 * The Work these members form: theirs if they have one, the oldest when they had several (the others merge into it).
 * `guest`: one that is no member and stays with this Work all the same (a closed PR, app/works.ts).
 */
export function workFor(
  s: WorkStore,
  members: string[],
  now = new Date().toISOString(),
  guest: (k: string) => boolean = () => false,
): WorkMemory {
  const ids = [...new Set(members.map((m) => s.workOf[m]).filter((x): x is string => !!x && !!s.works[x]))]
  const all = ids.map((id) => s.works[id]).sort((a, b) => a.at.localeCompare(b.at))
  let w = all[0]
  if (!w) {
    const id = randomUUID().slice(0, 8)
    w = s.works[id] = { id, at: now, said: [], links: [] }
  }
  for (const o of all.slice(1)) {
    w.said = [...w.said, ...o.said].sort((a, b) => a.at.localeCompare(b.at)).slice(-200)
    w.links = [...w.links, ...o.links]
    w.account ??= o.account
    delete s.works[o.id]
  }
  for (const m of members) s.workOf[m] = w.id
  // the parts still on this Work but no longer linked to these members (a link undone): a Work of their own, with what
  // was said on them. Left here, two unrelated groups shared one id, and a card on one read the other's diffs
  // (a desktop PR's Understanding came out about fifty monorepo PRs). Several groups among them split again when read.
  const gone = Object.keys(s.workOf).filter((k) => s.workOf[k] === w.id && !members.includes(k) && !guest(k))
  if (gone.length) {
    const out = new Set(gone),
      id = randomUUID().slice(0, 8)
    s.works[id] = {
      id,
      at: w.at,
      said: w.said.filter((x) => out.has(x.on)),
      links: w.links.filter(([a, b]) => out.has(a) || out.has(b)),
      ...(w.account && { account: w.account }),
    }
    for (const k of gone) s.workOf[k] = id
    w.said = w.said.filter((x) => !out.has(x.on))
    w.links = w.links.filter(([a, b]) => !out.has(a) && !out.has(b))
  }
  return w
}

/** Your words on a member, kept in its Work's memory (the last 200). */
export function remember(w: WorkMemory, on: string, text: string, now = new Date().toISOString()) {
  const t = text.trim()
  if (!t) return
  w.said = [...w.said, { text: t.slice(0, 2000), at: now, on }].slice(-200)
}

/** What every run on a member is given: the Work's members, and what you said across them, newest last. */
export function brief(w: WorkMemory, members: { key: string; label: string; title: string }[], here: string): string {
  // only what was said on its parts as they are now: a Work merged with another while they were linked keeps that
  // memory after the link goes, and #2108's cards came out about fifty other PRs (kept, not deleted: a new link brings it back)
  const now = new Set([here, ...members.map((m) => m.key)])
  const mine = w.said.filter((x) => now.has(x.on))
  if (members.length < 2 && !mine.some((x) => x.on !== here)) return ''
  const label = (k: string) => members.find((m) => m.key === k)?.label ?? k.replace(/^\w+:/, '')
  const lines = [
    `\n\nThis is one piece of work with ${members.length} parts, sharing one memory: ${members.map((m) => `${m.label} "${m.title}"`).join('; ')}. You are on ${label(here)}.`,
    'What the developer said and decided across all of them holds for every part, here too: follow it, and never ask again what it already settles.',
  ]
  const said = mine.slice(-25)
  if (said.length)
    lines.push(
      'What the developer said, oldest first:',
      ...said.map(
        (x) =>
          `- on ${label(x.on)} (${x.at.slice(0, 16).replace('T', ' ')}): ${x.text.replace(/\s+/g, ' ').slice(0, 500)}`,
      ),
    )
  return lines.join('\n')
}

/**
 * A Work's members in the order the work goes: the tickets (what was asked), the ADR PRs (what was decided), then the
 * builds; PRs from the bottom of their stack up (a PR based on another member's head branch comes after it), ties by
 * number. Every page that lists a Work's parts reads this, so no two list them differently.
 */
export function ordered(
  members: {
    key: string
    adr: boolean
    base?: string
    head?: string
    number?: number
    state?: 'open' | 'merged' | 'closed'
  }[],
): string[] {
  const num = (m: (typeof members)[number]) => m.number ?? +(/#(\d+)$/.exec(m.key)?.[1] ?? 0)
  const byHead = new Map(members.filter((m) => m.head).map((m) => [m.head!, m]))
  // how many members sit under it. `seen` ends a loop of bases (two PRs each based on the other can't be, a stale record can say so)
  const depth = (m: (typeof members)[number]) => {
    let d = 0
    const seen = new Set([m])
    for (let b = m.base && byHead.get(m.base); b && !seen.has(b); b = b.base && byHead.get(b.base)) {
      seen.add(b)
      d++
    }
    return d
  }
  const rank = (m: (typeof members)[number]) => (m.key.startsWith('ticket:') ? 0 : m.adr ? 1 : 2)
  return members
    .map((m) => ({ m, r: rank(m), d: depth(m), n: num(m) }))
    .sort((a, b) => a.r - b.r || a.d - b.d || a.n - b.n || a.m.key.localeCompare(b.m.key, undefined, { numeric: true }))
    .map((x) => x.m.key)
}

export type WorkRun = {
  key: string
  member: string
  state: 'running' | 'queued' | 'done' | 'failed' | 'cancelled'
  session?: string
  at: string
  stack?: boolean
}
const live = (r: WorkRun) => r.state === 'running' || r.state === 'queued'
const newest = (l: WorkRun[]) => l.reduce<WorkRun | undefined>((a, r) => (!a || r.at > a.at ? r : a), undefined)

/**
 * The ONE run that owns "what's next" for a Work, never two: a ticket and its PR each showed their own agent's next
 * steps, and the two disagreed. A live run drives (the stack run first: it speaks for every PR; else the newest).
 * With none live, the newest ended run that still has a session to resume, a stack run before the others; between a
 * ticket's run and a PR's that is the later one, so the work that moved to the PR is driven from the PR. With no
 * session anywhere, the newest: its answer is still the last word.
 */
export function driverOf(runs: WorkRun[]): { key: string; member: string; session?: string } | undefined {
  const pick = (l: WorkRun[]) => newest(l.filter((r) => r.stack)) ?? newest(l)
  const going = runs.filter(live),
    held = runs.filter((r) => r.session)
  const r = going.length ? pick(going) : held.length ? pick(held) : newest(runs)
  return r && { key: r.key, member: r.member, ...(r.session && { session: r.session }) }
}

/** For the audit rule "a Work with two live sessions": the member of every live run when there are two or more (helpers already left out by the caller), else none. One member twice is two runs on it. */
export const twoDrivers = (runs: WorkRun[]): string[] => {
  const l = runs.filter(live)
  return l.length > 1 ? l.map((r) => r.member) : []
}

/** A ticket's run or a PR's job as `driverOf` reads it. An interrupted one counts as stopped: its session, when it has one, is still there to resume. */
export const asRun = (
  key: string,
  member: string,
  r: { state: string; sessionId?: string; queuedAt?: string; startedAt?: string },
  stack = false,
): WorkRun => ({
  key,
  member,
  at: r.startedAt ?? r.queuedAt ?? '',
  ...(r.sessionId && { session: r.sessionId }),
  ...(stack && { stack }),
  state:
    r.state === 'running' || r.state === 'queued' || r.state === 'done' || r.state === 'failed' ? r.state : 'cancelled',
})

/**
 * The run of this Work that is at work now, when it is not `self`: words and wakes meant for `self` are told to it
 * instead of starting or resuming `self` beside it (a reply on the ticket resumed the ticket's session on the PR's
 * branch while the PR's agent worked there). The same pick as `driverOf` among the live ones.
 */
export const liveOther = (runs: WorkRun[], self: string) => {
  const d = driverOf(runs.filter(live))
  return d && d.key !== self ? d : undefined
}

/**
 * Status follows the Work: every pull request of a ticket merged means the ticket shipped, whatever its last run still
 * listed as next (written before the merge). Closed-unmerged ones are attempts given up: they count neither way. Not
 * while a run works the ticket, nor when one took it up after the last merge: that is new work, read as itself.
 */
export function shippedByMerge(
  prs: { state: 'open' | 'merged' | 'closed'; at?: string }[],
  run?: { state: string; queuedAt: string },
): boolean {
  const kept = prs.filter((p) => p.state !== 'closed')
  if (!kept.length || kept.some((p) => p.state !== 'merged')) return false
  if (!run) return true
  if (run.state === 'running' || run.state === 'queued') return false
  const last = kept
    .map((p) => p.at ?? '')
    .sort()
    .at(-1)!
  return !last || run.queuedAt <= last // (a merge whose time isn't known: the run is taken as the one that shipped it)
}

/** The runs at work on a Work now (working or waiting to), the oldest first: one works alone, two or more work together. */
export const teamOf = (runs: WorkRun[]): WorkRun[] => runs.filter(live).sort((a, b) => a.at.localeCompare(b.at))

/**
 * What an agent at work is told the moment another starts on the same piece of work, so both know they work together:
 * who it is, on which part, and what that asks of it. `others`: every part with an agent at work, the newcomer first.
 */
export function teamNote(self: string, others: { label: string; title?: string }[]): string {
  if (!others.length) return ''
  const name = (o: { label: string; title?: string }) => (o.title ? `${o.label} "${o.title}"` : o.label)
  const [first, ...rest] = others
  return [
    `Concierge: another agent just started on ${name(first)}, a part of the same piece of work as yours (${self}). You are working together now.`,
    ...(rest.length ? [`Also at work on it: ${rest.map(name).join('; ')}.`] : []),
    'Each of you keeps to its own part and its own branch: never push to its branch, never reply on its threads, never redo what it is doing.',
    'What the developer decides on any part holds for all of you. If your work needs something of its part, say so in your closing block (a handover) instead of doing it yourself.',
    'Carry on with what you were doing.',
  ].join('\n')
}
