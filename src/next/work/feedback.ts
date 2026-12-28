// A PR's review feedback as the Board shows it (Board.tsx through PrPage.tsx): each concern (a review thread, or a
// comment waiting on the PR) with its state, read only from what the page already has: the threads (resolved,
// outdated, who spoke when), the drafted and posted replies, a fix waiting for Publish or landed. Pure and tested
// (feedback.test.ts). When the data cannot tell, a concern is Open: never "settled" on a guess.
import type { PrView } from '../../lib.ts'
import type { Tone, WNode } from './whiteboard.ts'

export type ConcernState = 'open' | 'reopened' | 'marked' | 'published' | 'answered' | 'resolved' | 'outdated'
export type Update = {
  kind: 'asked' | 'replied' | 'drafted' | 'marked' | 'published' | 'resolved' | 'reviewer'
  at?: string
  said?: string // a reply's own words, whole (the thread pane reads them)
  gist?: string // …and in one sentence, when it is a peer's long one (server/gists.ts)
  by?: string
}
export type Concern = {
  key: string
  thread?: number
  path?: string
  line?: number
  start?: number
  by?: string
  avatar?: string
  said: string
  full?: string // the first comment whole
  gist?: string // …and in one sentence, when it is long
  words: string
  hunk?: string
  url?: string
  at?: string
  state: ConcernState
  updates: Update[]
  draft?: string // the reply drafted for it, not posted yet
  turns?: NonNullable<PrView['turns']>[string] // your turns on it and what the agent concluded (server/threads.ts)
  endorse?: { login: string; avatar?: string }[] // who raised it and who stood behind it (spoke there, not you)
}

/** Settled: nothing more is asked of you on it (it may still be resolved by the reviewer). */
export const settled = (s: ConcernState) =>
  s === 'resolved' || s === 'answered' || s === 'published' || s === 'outdated'
/** The order the board lists them in: what asks for something first, settled last. */
export const ORDER: ConcernState[] = ['reopened', 'open', 'marked', 'published', 'answered', 'outdated', 'resolved']
export const WORD: Record<ConcernState, string> = {
  open: 'Open',
  reopened: 'Reopened',
  marked: 'Fix marked',
  published: 'Published',
  answered: 'Answered',
  resolved: 'Resolved',
  outdated: 'Outdated',
}
export const UPDATE_WORD: Record<Update['kind'], string> = {
  asked: 'asked',
  replied: 'you replied',
  drafted: 'reply drafted',
  marked: 'fix marked',
  published: 'published',
  resolved: 'resolved',
  reviewer: 'reviewer replied',
}
/** The same beside who did it ("You", or the reviewer's face), so it names no one itself: "You" + "replied". */
export const ROUND_WORD: Record<Update['kind'], string> = {
  asked: 'asked',
  replied: 'replied',
  drafted: 'reply drafted',
  marked: 'fix marked',
  published: 'published',
  resolved: 'resolved',
  reviewer: 'replied',
}

type Thread = NonNullable<PrView['threads']>[number]
type Src = Pick<PrView, 'threads' | 'waitingRefs' | 'replied' | 'fixWaiting' | 'fixLandedAt' | 'avatars' | 'turns'>

/** One thread's state and what happened to it, newest last. */
export function concernOf(t: Thread, pr: Omit<Src, 'threads' | 'waitingRefs'>): Pick<Concern, 'state' | 'updates'> {
  const updates: Update[] = [{ kind: 'asked', at: t.at }]
  const talk = t.talk ?? []
  let ours = -1
  talk.forEach((c, i) => {
    if (i === 0 && c.at === t.at && !c.mine) return
    if (c.mine) ours = i
    updates.push({
      kind: c.mine ? 'replied' : 'reviewer',
      at: c.at,
      ...(c.said && { said: c.said }),
      ...(c.gist && { gist: c.gist }),
      by: c.by,
    })
  })
  const reply = t.thread ? pr.replied?.[String(t.thread)] : undefined
  const lastAt = talk.at(-1)?.at
  // a reply drafted after the last word there: it waits for Publish (with the fix, when one waits)
  const drafted = reply?.state === 'draft' && (!lastAt || reply.at >= lastAt)
  if (drafted) updates.push({ kind: pr.fixWaiting ? 'marked' : 'drafted', at: reply.at })
  const posted = reply?.state === 'posted' && (!lastAt || reply.at >= lastAt)
  const landed = !!pr.fixLandedAt && !!t.at && pr.fixLandedAt > t.at
  if (posted || (ours >= 0 && landed)) updates.push({ kind: 'published', at: posted ? reply!.at : pr.fixLandedAt })
  if (t.resolved) updates.push({ kind: 'resolved' })
  const state: ConcernState = t.resolved
    ? 'resolved'
    : ours >= 0 && ours < talk.length - 1
      ? 'reopened' // the reviewer spoke again after your answer
      : posted || (ours >= 0 && ours === talk.length - 1)
        ? landed
          ? 'published'
          : posted
            ? 'published'
            : 'answered'
        : t.outdated
          ? 'outdated'
          : drafted && pr.fixWaiting
            ? 'marked'
            : 'open'
  return { state, updates: updates.sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : 0)) }
}

/** A reviewer's comment in a few words: its first clause, cut at a word, never ending on a little word ("Round after
 *  summing", "Paused seats should still count"). */
export function concernWords(said: string, most = 34): string {
  let c = said
    .replace(/^\s*(nit|minor|question|suggestion|q)\s*[:-]\s*/i, '')
    .split(/[.:;?!(](?=\s|$)|\s[-–—]\s/)[0]
    .replace(/[`*_]/g, '')
    .replace(/,$/, '')
    .trim()
  if (c.length > most) {
    c = c.slice(0, most + 1)
    c = c.slice(0, c.lastIndexOf(' ') > 8 ? c.lastIndexOf(' ') : most)
  }
  const w = c.split(/\s+/)
  while (
    w.length > 2 &&
    /^(on|in|at|for|to|of|with|and|or|but|by|from|the|a|an|is|are|was|were|this|that|its|their|not|should|would|could|can|will|about|into|over|than)$/i.test(
      w.at(-1)!,
    )
  )
    w.pop()
  return w.join(' ').replace(/,$/, '')
}

/** Every concern of a PR, in the board's order. With no threads sent (an older server): the ones waiting on you, Open. */
export function concernsOf(pr: Src): Concern[] {
  const words = (s?: string) => (s ? concernWords(s) : 'A comment on the PR')
  const out: Concern[] = pr.threads
    ? pr.threads.map((t, i) => ({
        key: `thread:${t.thread ?? `t${i}`}`,
        thread: t.thread,
        path: t.path,
        line: t.line,
        start: t.start,
        by: t.by,
        avatar: t.by ? pr.avatars?.[t.by] : undefined,
        said: t.said ?? '',
        ...(t.full && { full: t.full }),
        ...(t.gist && { gist: t.gist }),
        words: words(t.said),
        hunk: t.hunk,
        url: t.url,
        at: t.at,
        ...concernOf(t, pr),
        ...(t.thread &&
          pr.replied?.[String(t.thread)]?.state === 'draft' && { draft: pr.replied[String(t.thread)].body }),
        ...(t.thread && pr.turns?.[String(t.thread)] && { turns: pr.turns[String(t.thread)] }),
        endorse: [
          ...new Set(
            [t.by, ...(t.plus ?? []), ...(t.talk ?? []).filter((x) => !x.mine).map((x) => x.by)].filter(
              (w): w is string => !!w,
            ),
          ),
        ].map((login) => ({ login, avatar: pr.avatars?.[login] })),
      }))
    : []
  // comments on the PR itself (no thread) that wait on you, and with no threads sent, every waiting one
  for (const r of pr.waitingRefs ?? []) {
    if (pr.threads && r.thread) continue
    out.push({
      key: `thread:${r.thread ?? r.db ?? r.id}`,
      thread: r.thread,
      path: r.path,
      line: r.line,
      said: r.said ?? '',
      words: words(r.said),
      state: 'open',
      updates: [{ kind: 'asked' }],
    })
  }
  return out.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
}

/** The head's progress: one segment per concern, in the board's order, and how many are settled. */
export function progressOf(cs: Concern[]): { done: number; all: number; segs: ConcernState[] } {
  return { done: cs.filter((c) => settled(c.state)).length, all: cs.length, segs: cs.map((c) => c.state) }
}

/** The lines a concern is about, as the file box marks them: "L42–48", "L42". */
export const linesOf = (c: Pick<Concern, 'line' | 'start'>) =>
  c.line ? (c.start ? `L${c.start}–${c.line}` : `L${c.line}`) : undefined

/** The Review component's boxes: each concern its own box (what is asked first, settled last; many settled ones folded
 *  into one "N settled" box), its last three updates inside it, and the file box of the change it points at (`files`:
 *  the change's boxes by path; the deepest that holds its file). */
export function feedbackNodes(
  cs: Concern[],
  files: string[],
  clock: (iso: string) => string = (s) => s.slice(11, 16),
  parent = 'review',
): WNode[] {
  // (the box shows the last three updates; its whole story is the node's `log`, read when it is focused)
  const out: WNode[] = []
  const fold = cs.length > 8 && cs.some((c) => settled(c.state)) && cs.some((c) => !settled(c.state))
  const tone = (s: ConcernState): Tone =>
    s === 'reopened' ? 'fail' : s === 'open' ? 'wait' : s === 'marked' ? 'run' : 'ok'
  const add = (c: Concern, under: string) => {
    const at = c.path
      ? files.filter((f) => f === c.path || c.path!.startsWith(`${f}/`)).sort((a, b) => b.length - a.length)[0]
      : undefined
    const lines = linesOf(c)
    out.push({
      key: c.key,
      parent: under,
      kind: 'thread',
      title: c.words,
      sub: [c.path ? c.path.split('/').pop() : 'On the PR', lines].filter(Boolean).join(' '),
      tone: tone(c.state),
      state: c.state,
      ...(c.by && { who: { login: c.by, avatar: c.avatar } }),
      ...(at && { pointsAt: at }),
      ...(c.path && { paths: [c.path] }),
      said: c.said,
      ...(c.full && { full: c.full }),
      ...(c.gist && { gist: c.gist }),
      hunk: c.hunk,
      url: c.url,
      thread: c.thread,
      lines,
      log: c.updates,
      ...(c.draft && { draft: c.draft }),
      ...(c.turns && { turns: c.turns }),
    })
    c.updates.slice(-3).forEach((u, i) =>
      out.push({
        key: `${c.key}:u${i}`,
        parent: c.key,
        kind: 'item',
        upd: u.kind,
        title: UPDATE_WORD[u.kind],
        ...(u.at && { sub: clock(u.at) }),
      }),
    )
  }
  for (const c of cs) if (!fold || !settled(c.state)) add(c, parent)
  if (fold) {
    const done = cs.filter((c) => settled(c.state))
    out.push({ key: `${parent}:settled`, parent, kind: 'item', title: `${done.length} settled`, quiet: true })
    for (const c of done) add(c, `${parent}:settled`)
  }
  return out
}
