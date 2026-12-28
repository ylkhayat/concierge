// What an alert update says, structured: who did it (source), what was done (action, from a closed list) and its gist
// (detail). One pure function turns them into the sentence, so the old `text` stays filled for old pages, and the
// page's own words (notify.ts, the panel) come from the same table. Pure: server and page both import it.
export type AlertTone = 'info' | 'ok' | 'warn' | 'you'
export type SourceKind = 'person' | 'agent' | 'job' | 'ci' | 'github' | 'linear' | 'machine' | 'concierge'
export type Source = { kind: SourceKind; name?: string; avatar?: string }
/** The groups the "…" menu of the panel switches on and off. */
export type Category = 'needs' | 'reviews' | 'runs' | 'ci' | 'machines'
export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'needs', label: 'Needs me' },
  { id: 'reviews', label: 'Reviews and comments' },
  { id: 'runs', label: 'Runs and jobs finished' },
  { id: 'ci', label: 'CI' },
  { id: 'machines', label: 'Machines and sign-in' },
]

type Meta = {
  /** two or three words, said after the source: "Review" + "finished" */
  words: string
  /** the icon's name (lucide), for the page */
  icon: string
  category: Category
  /** an end, or a need: raises a notification. Starting is not an end. */
  notifies: boolean
  tone: AlertTone
  /** it is now your move */
  needs?: boolean
}
export const ACTIONS = {
  'review-requested': {
    words: 'asks for your review',
    icon: 'Eye',
    category: 'reviews',
    notifies: true,
    tone: 'you',
    needs: true,
  },
  'review-posted': { words: 'reviewed', icon: 'MessageSquareText', category: 'reviews', notifies: true, tone: 'info' },
  comment: { words: 'commented', icon: 'MessageSquare', category: 'reviews', notifies: true, tone: 'info' },
  pushed: { words: 'pushed', icon: 'GitCommitHorizontal', category: 'reviews', notifies: false, tone: 'info' },
  'asks-you': { words: 'asks you', icon: 'Hand', category: 'needs', notifies: true, tone: 'you', needs: true },
  'run-started': { words: 'started', icon: 'Play', category: 'runs', notifies: false, tone: 'info' },
  'run-finished': { words: 'finished', icon: 'CircleCheck', category: 'runs', notifies: true, tone: 'ok' },
  'run-failed': { words: 'failed', icon: 'CircleX', category: 'runs', notifies: true, tone: 'warn' },
  'run-stuck': { words: 'may be stuck', icon: 'Hourglass', category: 'runs', notifies: true, tone: 'warn' },
  'job-finished': { words: 'job finished', icon: 'Terminal', category: 'runs', notifies: true, tone: 'ok' },
  'job-failed': { words: 'job failed', icon: 'TerminalSquare', category: 'runs', notifies: true, tone: 'warn' },
  'watch-fired': { words: 'watch fired', icon: 'Radar', category: 'runs', notifies: true, tone: 'ok' },
  'watch-failed': { words: 'watch ran out', icon: 'Radar', category: 'runs', notifies: true, tone: 'warn' },
  'ci-red': { words: 'turned red', icon: 'CircleX', category: 'ci', notifies: true, tone: 'warn' },
  'ci-green': { words: 'is green', icon: 'CircleCheck', category: 'ci', notifies: true, tone: 'ok' },
  published: { words: 'published', icon: 'Upload', category: 'runs', notifies: true, tone: 'ok' },
  'publish-failed': { words: "didn't publish", icon: 'CircleX', category: 'runs', notifies: true, tone: 'warn' },
  'handed-over': { words: 'handed over', icon: 'ArrowRightLeft', category: 'runs', notifies: false, tone: 'info' },
  merged: { words: 'merged', icon: 'GitMerge', category: 'reviews', notifies: true, tone: 'ok' },
  closed: { words: 'closed', icon: 'CircleSlash', category: 'reviews', notifies: true, tone: 'info' },
  'status-changed': { words: 'changed', icon: 'Bookmark', category: 'reviews', notifies: false, tone: 'info' },
  'stack-unlinked': { words: 'is not in its stack', icon: 'Layers', category: 'needs', notifies: false, tone: 'warn' },
  'machine-online': { words: 'is online', icon: 'Server', category: 'machines', notifies: true, tone: 'info' },
  'machine-asks': {
    words: 'asks to join',
    icon: 'KeyRound',
    category: 'machines',
    notifies: true,
    tone: 'you',
    needs: true,
  },
  'signin-broken': {
    words: 'sign-in broke',
    icon: 'LogIn',
    category: 'machines',
    notifies: true,
    tone: 'warn',
    needs: true,
  },
  degraded: { words: 'needs a look', icon: 'TriangleAlert', category: 'machines', notifies: true, tone: 'warn' },
  recovered: { words: 'is back to normal', icon: 'CircleCheck', category: 'machines', notifies: false, tone: 'ok' },
  'update-available': {
    words: 'has an update',
    icon: 'ArrowUpCircle',
    category: 'machines',
    notifies: false,
    tone: 'info',
  },
  'access-changed': { words: 'access changed', icon: 'Lock', category: 'machines', notifies: false, tone: 'info' },
  refused: { words: 'was refused', icon: 'Ban', category: 'runs', notifies: true, tone: 'warn' },
} as const satisfies Record<string, Meta>
export type Action = keyof typeof ACTIONS
export const isAction = (x: unknown): x is Action => typeof x === 'string' && x in ACTIONS
export const metaOf = (a: Action): Meta => ACTIONS[a]

// what failed, was refused or broke; every other `warn` is something to look at
const FAILURES: ReadonlySet<Action> = new Set<Action>([
  'run-failed',
  'job-failed',
  'watch-failed',
  'ci-red',
  'publish-failed',
  'signin-broken',
  'refused',
])
/** What an update means, in the design's tones: a warning is amber, and red is for what failed. */
export const statusTone = (u: { tone: AlertTone; action?: string }): 'wait' | 'fail' | 'ok' | 'idle' =>
  u.tone === 'warn'
    ? isAction(u.action) && FAILURES.has(u.action)
      ? 'fail'
      : 'wait'
    : ({ you: 'wait', ok: 'ok', info: 'idle' } as const)[u.tone]

/** Who did it, in a word or two: a login, a run's kind, a machine, or the kind itself. */
export const sourceName = (s?: Source): string =>
  s?.name ||
  (s
    ? {
        person: 'Someone',
        agent: 'An agent',
        job: 'A job',
        ci: 'CI',
        github: 'GitHub',
        linear: 'Linear',
        machine: 'A machine',
        concierge: 'Concierge',
      }[s.kind]
    : 'Concierge')

/** The sentence an old page shows: source, action, then the gist after a colon. */
export function sentence(action: Action, source?: Source, detail?: string): string {
  const who = sourceName(source),
    d = detail?.trim()
  switch (action) {
    case 'review-requested':
      return `${who} asked for your review${d ? `: ${d}` : ''}`
    case 'review-posted':
      return `${who} ${d || 'reviewed'}`
    case 'comment':
      return `${who} commented${d ? `: ${d}` : ''}`
    case 'pushed':
      return `${who} pushed${d ? ` ${d}` : ''}`
    case 'asks-you':
      return `${who} asks you${d ? `: ${d}` : ''}`
    case 'job-finished':
    case 'job-failed':
      return `${action === 'job-failed' ? 'Job failed' : 'Job finished'}${d ? `: ${d}` : ''}`
    case 'watch-fired':
    case 'watch-failed':
      return `${action === 'watch-failed' ? 'Watch ran out of time' : 'Watch fired'}${d ? `: ${d}` : ''}`
    case 'ci-red':
      return `CI turned red${d ? `: ${d}` : ''}`
    case 'ci-green':
      return `CI is green${d ? `: ${d}` : ''}`
    case 'published':
      return `Published${d ? `: ${d}` : ''}`
    case 'publish-failed':
      return `Publishing failed${d ? `: ${d}` : ''}`
    case 'handed-over':
      return `Handed over${d ? ` ${d}` : ''}`
    case 'merged':
      return `${who} merged it${d ? `: ${d}` : ''}`
    case 'closed':
      return `${who} closed it${d ? `: ${d}` : ''}`
    case 'refused':
      return `${who}: ${d ?? 'refused'}`
    case 'machine-online':
      return `${who} is online again and takes runs`
    case 'machine-asks':
      return `${who} asks ${d ?? 'to join'}`
    case 'signin-broken':
      return `${who} sign-in stopped working${d ? `: ${d}` : ''}`
    case 'update-available':
      return d ?? `${who} has an update`
    case 'status-changed':
      return d ?? `${who} changed`
    default:
      return `${who} ${ACTIONS[action].words}${d ? `: ${d}` : ''}`
  }
}

/** The action an outside event of the sync (github.ts changesOf, its words) is, with who did it and its gist. */
export function outsideAction(text: string, who?: string): { action: Action; detail?: string } {
  if (/^pushed /.test(text)) return { action: 'pushed', detail: text.slice(7) }
  if (/^left \d+ new comments? waiting on you/.test(text))
    return { action: 'comment', detail: text.replace(/^left /, '').replace(' waiting on you', '') }
  if (text === 'approved') return { action: 'review-posted', detail: 'approved' }
  if (text === 'requested changes') return { action: 'review-posted', detail: 'asked for changes' }
  if (text === 'reviewed with comments') return { action: 'review-posted', detail: 'reviewed with comments' }
  if (text === 'asked for your review again') return { action: 'review-requested', detail: 'again' }
  if (/^merged or closed/.test(text)) return { action: 'closed' }
  return { action: 'comment', detail: text.replace(/^[^:]*: /, '') }
}

/** The few words a long text comes down to: its first clause, cut at a word. */
export function gistOf(text: string | undefined, max = 48): string | undefined {
  const t = text?.replace(/\s+/g, ' ').trim()
  if (!t) return undefined
  const first = t.split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?]$/, '')
  if (first.length <= max) return first
  const cut = first.slice(0, max - 1),
    at = cut.lastIndexOf(' ')
  return `${cut.slice(0, at > max / 2 ? at : max - 1)}…`
}

/** How a job or watch ending reads as an alert: a job by its short command, a watch by its own name; the detail is how it ended (or what it was for). */
export function watchEndOf(
  w: { job?: { cmd: string }; then: string },
  ok: boolean,
  how: string,
): { action: Action; tone: AlertTone; source: Source; detail?: string } {
  const source: Source = w.job
    ? { kind: 'job', name: w.job.cmd.trim().split(/\s+/).slice(0, 3).join(' ').slice(0, 28) }
    : { kind: 'concierge', name: 'Watch' }
  return {
    action: w.job ? (ok ? 'job-finished' : 'job-failed') : ok ? 'watch-fired' : 'watch-failed',
    tone: ok ? 'ok' : 'warn',
    source,
    detail: ok ? gistOf(w.then, 60) : how,
  }
}

/** CI on a PR's head, as the last sync saw it and now: the alert that moved it, none for the first sight or a run still going. */
export function ciChange(
  was: string | undefined,
  now: 'failure' | 'success' | 'other',
): 'ci-red' | 'ci-green' | undefined {
  if (was === undefined || was === now || now === 'other') return undefined
  return now === 'failure' ? 'ci-red' : 'ci-green'
}

/** What says whether an alert was seen: the thing it is about, when you last looked, and its updates. */
export type AlertSeen = { seen?: string; updates: { at: string; needs?: boolean; tone: AlertTone }[] }
/** An update you have not seen (the item was not looked at since it). */
export const isFresh = (a: Pick<AlertSeen, 'seen'>, u: { at: string }) => !a.seen || u.at > a.seen
/** The update is your move. */
export const needsMe = (u: { needs?: boolean; tone: AlertTone }) => u.needs ?? u.tone === 'you'
/** How many things have an unseen update that is your move, and how many others something unseen. */
export function countsOf(alerts: readonly AlertSeen[]): { needs: number; other: number } {
  let needs = 0,
    other = 0
  for (const a of alerts) {
    const fresh = a.updates.filter((u) => isFresh(a, u))
    if (!fresh.length) continue
    if (fresh.some(needsMe)) needs++
    else other++
  }
  return { needs, other }
}
