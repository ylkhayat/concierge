// What is said outside the page (a desktop notification, a toast): something new waits on you, or something you started
// failed. Read from what the Inbox lists, before and now, and from the records of the runs, so nothing is told that
// has no place to be found again. Good news is never one: it is in the Activity and in the line of what happened while
// you were away (whileAway.ts). Pure (notices.test.ts); how one reaches you is the page's (src/next/shell/notify.ts).
import type { Entry } from '../shared/inbox.ts'
import type { SetupItem } from '../shared/setup.ts'
import { isYours } from '../shared/inbox.ts'
import { PUBLISH_FAILED, wordOf } from '../shared/workState.ts'
import type { RunRecord } from './runRecord.ts'

export type Notice = {
  /** what it is about: `pr:<id>`, `ticket:<id>`, `setup:<key>`, `run:<record>` (a run for no work in particular) */
  key: string
  at: string
  why: 'waits' | 'failed'
  title: string
  body: string
  repo?: string
}
type Run = Pick<RunRecord, 'id' | 'at' | 'ended' | 'endedAt' | 'error' | 'task' | 'title' | 'work' | 'repo' | 'asked'>
export type Told = { entries: readonly Entry[]; setup: readonly SetupItem[]; runs: readonly Run[] }

// The states that are news when a thing comes to wait on you in them. Not the good ones, a run that finished its work
// (Ready to publish, Ready for you), nor a conflict, which a merge into the base gives every open pull request at once.
const NEWS = new Set(['asks', 'silent', 'threads', 'toreview', 'cut', 'ci', 'failed'])
/** How many threads its state speaks of. */
const threads = (e: Entry) => Number(/\d+/.exec(e.state.note ?? '')?.[0] ?? 0)
/** What Publish tried last did not go through (workState.ts says it in the note). */
const publishFailed = (e: Entry) => e.state.state === 'publish' && e.state.note === PUBLISH_FAILED
const isHere = (e?: Entry) => !!e && !e.away && isYours(e)

/** You started it: a run of a pull request's or a ticket's that Concierge did not start by itself, a stack's pass
 *  whoever asked for it (you drive the stack, Concierge only says what is left), or any run you asked for. A side quest
 *  is its agent's: the agent is told how it ended. */
export const yours = (r: Pick<Run, 'id' | 'task' | 'asked'>) =>
  r.task !== 'Side quest' &&
  (r.id.startsWith('exec:STACK-') || (/^(job|exec):/.test(r.id) ? r.asked?.by !== 'concierge' : r.asked?.by === 'you'))

/** What to say, from what was there at the last look and what is there now. One for each piece of work, a stack being
 *  one; when both fit, it is told as failed. */
export function noticesOf(was: Told, now: Told, at = new Date().toISOString()): Notice[] {
  const out = new Map<string, Notice>()
  const add = (group: string, n: Omit<Notice, 'at'>) => {
    if (!out.has(group) || (n.why === 'failed' && out.get(group)!.why === 'waits')) out.set(group, { ...n, at })
  }
  const before = new Map(was.entries.map((e) => [e.key, e])),
    entry = new Map(now.entries.map((e) => [e.key, e]))
  const groupOf = (e: Entry) => e.stack?.key ?? e.key
  const ended = new Set(was.runs.filter((r) => r.ended).map((r) => `${r.id} ${r.endedAt}`))
  for (const r of now.runs) {
    if ((r.ended !== 'failed' && r.ended !== 'interrupted') || !yours(r) || ended.has(`${r.id} ${r.endedAt}`)) continue
    const e = r.work ? entry.get(r.work) : undefined
    add(e ? groupOf(e) : (r.work ?? `run:${r.id}`), {
      key: r.work ?? `run:${r.id}`,
      why: 'failed',
      title: `${e ? `${e.ref}: ` : ''}${r.task} ${r.ended === 'failed' ? 'failed' : 'was interrupted'}`,
      body: [e?.title ?? r.title, r.error].filter(Boolean).join('\n'),
      repo: r.repo,
    })
  }
  // a run that failed is told by its record, which says who started it
  const lastRun = new Map<string, Run>()
  for (const r of now.runs) if (r.work && !(lastRun.get(r.work)?.at! > r.at)) lastRun.set(r.work, r)
  for (const e of now.entries) {
    if (!isHere(e)) continue
    const b = before.get(e.key)
    const say = (why: Notice['why'], title: string) =>
      add(groupOf(e), { key: e.key, why, title: `${e.ref}: ${title}`, body: [e.title, e.detail].filter(Boolean).join('\n'), repo: e.repo }) // prettier-ignore
    if (publishFailed(e)) {
      if (!b || !publishFailed(b)) say('failed', 'Publish failed')
      continue
    }
    if (!NEWS.has(e.state.state)) continue
    const fresh = !isHere(b) || b!.state.state !== e.state.state
    if (e.state.state === 'failed') {
      const r = lastRun.get(e.key)
      if (fresh && !(r && yours(r))) say('waits', wordOf(e.state))
    } else if (fresh) say('waits', wordOf(e.state))
    else if (threads(e) > threads(b!)) say('waits', 'New threads')
  }
  const had = new Set(was.setup.map((x) => x.key))
  for (const x of now.setup)
    if (!had.has(x.key)) add(`setup:${x.key}`, { key: `setup:${x.key}`, why: 'waits', title: x.title, body: x.text })
  return [...out.values()]
}

const KEEP = 20
/** How long what is wrong with Concierge itself is not told again: a laptop that wakes and sleeps ends it and starts it
 *  each time, and it is in Setup meanwhile. */
const QUIET_MS = 12 * 3_600_000
/** The looks one after another: what each brought, the newest last. The first only sees what is there. A page that
 *  lost its stream for a moment is given the last ones again and says those it has not said. */
export function noticesKept() {
  let was: Told | undefined
  let kept: Notice[] = []
  const toldAt = new Map<string, number>()
  const again = (n: Notice) => {
    if (!n.key.startsWith('setup:') || n.key.startsWith('setup:join:')) return false
    const at = Date.parse(n.at)
    if (at - (toldAt.get(n.key) ?? -Infinity) < QUIET_MS) return true
    toldAt.set(n.key, at)
    return false
  }
  return {
    /** Whether it brought any. */
    look(now: Told, at?: string): boolean {
      const fresh = was ? noticesOf(was, now, at).filter((n) => !again(n)) : []
      was = now
      kept = [...kept, ...fresh].slice(-KEEP)
      return fresh.length > 0
    },
    list: () => kept,
  }
}
