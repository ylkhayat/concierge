// A review thread as a record Concierge owns (state.threads): your own turns on it, held until you send them to the
// agent together, and what the agent last concluded about it. Nothing on a page writes a thread's state: a turn of
// yours is the only input, the agent's closing block (its `threads` field) the only writer of conclusions.
import { randomBytes } from 'node:crypto'
import { sigOf } from './deps.ts'

export type Turn = { id: string; text: string; at: string; sentAt?: string }
/** What the agent concluded: how the thread stands in its words, one line of why, and the thread it follows from. */
export type Concluded = { state: ThreadWord; summary?: string; follows?: number; at: string; rests: string }
export type ThreadRec = { pr: string; thread: number; turns: Turn[]; concluded?: Concluded }
export const THREAD_WORDS = ['fixed', 'answered', 'wont-fix', 'needs-you', 'open'] as const
export type ThreadWord = (typeof THREAD_WORDS)[number]
export type Ledger = Record<string, ThreadRec>

export const keyOf = (pr: string, thread: number) => `${pr}:${thread}`
/** What a conclusion rests on: the turns as they were when it was made. A turn added since makes it old. */
const restsOf = (turns: Turn[]) => sigOf(turns.map((t) => t.id))

/** Your turn on a thread, held. Returns its record's key, or undefined when there is nothing to say. */
export function addTurn(
  ledger: Ledger,
  pr: string,
  thread: number,
  text: string,
  now = new Date(),
): string | undefined {
  const said = text.trim().slice(0, 2000)
  if (!said) return undefined
  const key = keyOf(pr, thread)
  const rec = (ledger[key] ??= { pr, thread, turns: [] })
  rec.turns.push({ id: randomBytes(6).toString('hex'), text: said, at: now.toISOString() })
  return key
}
/** A held turn taken back before it was sent. */
export function dropTurn(ledger: Ledger, pr: string, thread: number, id: string): string | undefined {
  const key = keyOf(pr, thread),
    rec = ledger[key]
  const i = rec?.turns.findIndex((t) => t.id === id && !t.sentAt) ?? -1
  if (!rec || i < 0) return undefined
  rec.turns.splice(i, 1)
  return key
}
export const heldOf = (ledger: Ledger, pr: string) =>
  Object.values(ledger)
    .filter((r) => r.pr === pr)
    .flatMap((r) => r.turns.filter((t) => !t.sentAt).map((t) => ({ thread: r.thread, ...t })))

/** The held turns of a PR as one message for its agent, by thread id; they are marked sent. `about` gives a thread's
 *  place and first words, so the agent knows which thread a number is. Undefined when none is held. */
export function sendHeld(
  ledger: Ledger,
  pr: string,
  about: (thread: number) => string | undefined = () => undefined,
  now = new Date(),
): { text: string; keys: string[]; count: number } | undefined {
  const recs = Object.values(ledger).filter((r) => r.pr === pr && r.turns.some((t) => !t.sentAt))
  if (!recs.length) return undefined
  const lines: string[] = []
  let count = 0
  for (const r of recs.sort((a, b) => a.thread - b.thread)) {
    const what = about(r.thread)
    lines.push(`- thread ${r.thread}${what ? ` (${what})` : ''}:`)
    for (const t of r.turns.filter((x) => !x.sentAt)) {
      lines.push(`  - ${t.text.replace(/\s*\n\s*/g, ' ')}`)
      t.sentAt = now.toISOString()
      count++
    }
  }
  const n = pr.split('#')[1]
  return {
    text: `My turns on the review threads of #${n}, all of them together. Read every one before you act: a turn on one thread can change what is right on another (say so there, with "follows"). Decide each thread, fix or draft what it needs, and end with a "threads" entry in your deck-next block for every thread you touched or that one of these turns moves.\n${lines.join('\n')}`,
    keys: recs.map((r) => keyOf(r.pr, r.thread)),
    count,
  }
}

const BLOCK = /```deck-next[^\n]*\n([\s\S]*?)\n```(?:\s*<?https?:\/\/\S+>?)*\s*$/
export type Said = { pr?: number; id: number; state: ThreadWord; summary?: string; follows?: number }
/** The `threads` field of a final message's deck-next block: how each thread stands, by its id. */
export function threadsIn(message: string): Said[] {
  const m = message.match(BLOCK)
  if (!m) return []
  try {
    const list = (JSON.parse(m[1]) as { threads?: unknown }).threads
    if (!Array.isArray(list)) return []
    return list.flatMap((x): Said[] => {
      const id = Number(x?.id ?? x?.thread),
        state = String(x?.state ?? '')
          .toLowerCase()
          .replace(/[\s_]+/g, '-') as ThreadWord
      if (!Number.isInteger(id) || id <= 0 || !THREAD_WORDS.includes(state)) return []
      const pr = Number(x.pr),
        follows = Number(x.follows)
      return [
        {
          id,
          state,
          ...(Number.isInteger(pr) && pr > 0 && { pr }),
          ...(typeof x.summary === 'string' && x.summary.trim() && { summary: x.summary.trim().slice(0, 240) }),
          ...(Number.isInteger(follows) && follows > 0 && follows !== id && { follows }),
        },
      ]
    })
  } catch {
    return []
  }
}
/** Writes what the agent concluded into the ledger. `only`: the PR number a single PR's run may speak for; a stack's
 *  run names each entry's `pr`. Returns the keys written. */
export function conclude(ledger: Ledger, repo: string, list: Said[], o: { only?: number } = {}, now = new Date()) {
  const keys: string[] = []
  for (const s of list) {
    const n = o.only ?? s.pr
    if (!n || (o.only && s.pr && s.pr !== o.only)) continue
    const pr = `${repo}#${n}`,
      key = keyOf(pr, s.id)
    const rec = (ledger[key] ??= { pr, thread: s.id, turns: [] })
    rec.concluded = {
      state: s.state,
      ...(s.summary && { summary: s.summary }),
      ...(s.follows && { follows: s.follows }),
      at: now.toISOString(),
      rests: restsOf(rec.turns),
    }
    keys.push(key)
  }
  return keys
}
export type ThreadView = {
  turns: { id: string; text: string; at: string; held?: true }[]
  concluded?: { state: ThreadWord; summary?: string; follows?: number; at: string; stale?: true }
}
/** What a page reads of a PR's thread records, by thread id. A conclusion made before your last turn is stale. */
export function viewOf(ledger: Ledger, pr: string): Record<string, ThreadView> | undefined {
  const out: Record<string, ThreadView> = {}
  for (const r of Object.values(ledger)) {
    if (r.pr !== pr || (!r.turns.length && !r.concluded)) continue
    const c = r.concluded
    out[String(r.thread)] = {
      turns: r.turns.map((t) => ({ id: t.id, text: t.text, at: t.at, ...(!t.sentAt && { held: true as const }) })),
      ...(c && {
        concluded: {
          state: c.state,
          ...(c.summary && { summary: c.summary }),
          ...(c.follows && { follows: c.follows }),
          at: c.at,
          ...(c.rests !== restsOf(r.turns) && { stale: true as const }),
        },
      }),
    }
  }
  return Object.keys(out).length ? out : undefined
}
/** What the agent is told about its closing block's `threads` field. */
export const THREADS_NOTE = `threads: how each review thread you worked on stands, by its id (the number of the thread's first comment): [{"id":8701,"state":"fixed","summary":"Reads the pause window now"},{"id":8704,"state":"wont-fix","summary":"Follows from the won't fix on 8701","follows":8701}]. In a stack, add "pr": the PR's number. state is one of fixed (a fix is marked for Publish), answered (a reply is drafted, no code change), wont-fix (with the reason drafted as its reply), needs-you (only the person can decide: say what in summary), open (not done yet). summary: one plain sentence, at most 20 words. The person's turns on a thread are instructions for that thread; one turn can change another thread: conclude that one too, with "follows". Two threads that ask for opposite things are one decide step with an option for each, never two fixes.`
