// How a piece of work stands, said once: the word, the colour, the mark and the one move that gets it further. The
// lists, the page headers, the stack, the phone and the server's sentences all read this table, so one state never has
// two names or two colours. The order of the table is the order in a list: what waits for Publish, what needs you, what
// is red, what is at work, what others have, what is finished.
// A new state is a line here (workState.test.ts asks it for all four). How a mark is drawn is the kit's
// (src/design/StateMark.tsx); which state a pull request or a ticket is in is stateOfPr and stateOfTicket below.

import { sayHeld, type Held } from './publish.ts'

/** What a colour means (src/design/tone.ts). `publish`: the work is done and one press sends it. */
export type WorkTone = 'publish' | 'wait' | 'fail' | 'run' | 'idle' | 'ok'

/** The shape in front of the words. Solid (a tile, a triangle, a disc): ready for you, failed, approved. A thin line
 *  glyph: everything else. `ring` turns while work goes on. */
export type Mark =
  | { shape: 'tile' | 'line'; glyph: string } // a lucide icon by its name (StateMark.tsx holds them)
  | { shape: 'ring' }
  | { shape: 'triangle' }
  | { shape: 'disc' }

export const GROUPS = ['Ready to publish', 'Needs you', 'Failing', 'Working', 'With reviewers', 'All clear'] as const
export type GroupName = (typeof GROUPS)[number]

type Look = { word: string; tone: WorkTone; mark: Mark }
type State = Look & { group: GroupName; action?: string }
const line = (glyph: string): Mark => ({ shape: 'line', glyph })
const tile = (glyph: string): Mark => ({ shape: 'tile', glyph })
const RING: Mark = { shape: 'ring' },
  TRIANGLE: Mark = { shape: 'triangle' },
  DISC: Mark = { shape: 'disc' }

const TABLE = {
  publish: {
    group: 'Ready to publish',
    word: 'Ready to publish',
    tone: 'publish',
    mark: tile('Upload'),
    action: 'Publish',
  },
  asks: { group: 'Needs you', word: 'Asks you', tone: 'wait', mark: line('MessageCircleQuestion'), action: 'Answer' },
  silent: { group: 'Needs you', word: 'Not responding', tone: 'wait', mark: line('ClockAlert'), action: 'Ask it' },
  threads: {
    group: 'Needs you',
    word: 'Threads to answer',
    tone: 'wait',
    mark: line('MessageSquare'),
    action: 'Revise',
  },
  reviewed: {
    group: 'Needs you',
    word: 'Ready for you',
    tone: 'wait',
    mark: tile('GitPullRequestArrow'),
    action: 'Post review',
  },
  toreview: {
    group: 'Needs you',
    word: 'To review',
    tone: 'wait',
    mark: line('GitPullRequestArrow'),
    action: 'Run review',
  },
  rebase: {
    group: 'Needs you',
    word: 'Needs a rebase',
    tone: 'wait',
    mark: line('GitMerge'),
    action: 'Update the branch',
  },
  cut: { group: 'Needs you', word: 'Interrupted', tone: 'wait', mark: line('TriangleAlert'), action: 'Try again' },
  ci: { group: 'Failing', word: 'CI failing', tone: 'fail', mark: TRIANGLE, action: 'Fix CI' },
  failed: { group: 'Failing', word: 'Failed', tone: 'fail', mark: TRIANGLE, action: 'Try again' },
  working: { group: 'Working', word: 'Working', tone: 'run', mark: RING, action: 'Stop' },
  publishing: { group: 'Working', word: 'Publishing', tone: 'run', mark: RING },
  queued: { group: 'Working', word: 'Queued', tone: 'idle', mark: line('CircleDashed'), action: 'Stop' },
  waiting: { group: 'Working', word: 'Waiting', tone: 'run', mark: line('Clock'), action: 'Stop' },
  reviewers: {
    group: 'With reviewers',
    word: 'With reviewers',
    tone: 'idle',
    mark: line('Users'),
    action: 'Ask for a review again',
  },
  approved: { group: 'All clear', word: 'Approved', tone: 'ok', mark: DISC, action: 'Merge on GitHub' },
  clear: { group: 'All clear', word: 'All clear', tone: 'ok', mark: line('Check') },
  stopped: { group: 'All clear', word: 'Stopped', tone: 'idle', mark: line('Square'), action: 'Run again' },
} satisfies Record<string, State>
export type StateId = keyof typeof TABLE
export const WORK_STATES: Record<StateId, State> = TABLE
export const STATE_IDS = Object.keys(TABLE) as StateId[]

// What a list or a header also has to say that is no state of the work itself: it is over, nobody took it up, it is
// someone else's now. The same shape, so it is drawn by the same part; no group and no action of its own.
const REST = {
  replanning: { word: 'Re-planning', tone: 'run', mark: RING },
  quiet: { word: 'Gone quiet', tone: 'wait', mark: line('Moon') },
  progress: { word: 'In progress', tone: 'idle', mark: line('CircleDot') },
  notstarted: { word: 'Not started', tone: 'idle', mark: line('Circle') },
  later: { word: 'Not planned yet', tone: 'idle', mark: line('CircleEllipsis') },
  handed: { word: 'Handed over', tone: 'idle', mark: line('CornerUpRight') },
  away: { word: 'Not on this machine', tone: 'idle', mark: line('MonitorOff') },
  seen: { word: 'You reviewed it', tone: 'idle', mark: line('CheckCheck') },
  merged: { word: 'Merged', tone: 'ok', mark: line('Check') },
  closed: { word: 'Closed', tone: 'idle', mark: line('CircleSlash') },
  done: { word: 'Done', tone: 'idle', mark: line('Check') },
  // of Concierge itself, no piece of work (setup.ts): its rows under Setup
  joining: { word: 'Asks to join', tone: 'wait', mark: line('KeyRound') },
  signin: { word: 'Sign-in broke', tone: 'fail', mark: TRIANGLE },
  halted: { word: 'Stops work', tone: 'fail', mark: TRIANGLE },
  decide: { word: 'Needs a decision', tone: 'wait', mark: line('TriangleAlert') },
} satisfies Record<string, Look>
export type RestId = keyof typeof REST
export type AnyState = StateId | RestId
export const REST_IDS = Object.keys(REST) as RestId[]

export const lookOf = (s: AnyState): Look => (s in TABLE ? TABLE[s as StateId] : REST[s as RestId])
export const groupOfState = (s: AnyState): GroupName | undefined =>
  s in TABLE ? TABLE[s as StateId].group : s === 'replanning' ? 'Working' : s === 'seen' ? 'All clear' : undefined
export const actionOf = (s: AnyState): string | undefined => (s in TABLE ? WORK_STATES[s as StateId].action : undefined)
/** Where a state sorts: the table's own order, then the rest. */
export const orderOf = (s: AnyState) => {
  const i = STATE_IDS.indexOf(s as StateId)
  return i >= 0 ? i : STATE_IDS.length + REST_IDS.indexOf(s as RestId)
}
/** The most pressing of several (a stack's one state). */
export const mostPressing = (all: AnyState[]): AnyState | undefined =>
  all.length ? all.reduce((a, b) => (orderOf(b) < orderOf(a) ? b : a)) : undefined

const TALLY: Record<GroupName, (n: number) => string> = {
  'Ready to publish': (n) => `${n} ready to publish`,
  'Needs you': (n) => `${n} ${n === 1 ? 'needs' : 'need'} you`,
  Failing: (n) => `${n} failing`,
  Working: (n) => `${n} working`,
  'With reviewers': (n) => `${n} with reviewers`,
  'All clear': (n) => `${n} all clear`,
}
/** How many stand under each heading, in words and in the headings' order: "2 need you", "1 failing". */
export const tallyOf = (all: AnyState[]): string[] =>
  GROUPS.map((g) => [g, all.filter((s) => groupOfState(s) === g).length] as const)
    .filter(([, n]) => n)
    .map(([g, n]) => TALLY[g](n))

/** A piece of work's state, and what belongs beside its word: what it waits for ("a job"), how many threads, why it queues. */
export type Standing = { state: AnyState; what?: string; note?: string }
/** The state's word, as every place says it. Only "Waiting" has more to it: what for. */
export const wordOf = (s: AnyState | Standing): string => {
  const { state, what } = typeof s === 'string' ? { state: s, what: undefined } : s
  return state === 'waiting' && what ? `Waiting for ${what}` : lookOf(state).word
}
/** The word, then its note after a dot: "CI failing · 2 threads to answer". */
export const sayStanding = (s: Standing) => (s.note ? `${wordOf(s)} · ${s.note}` : wordOf(s))

const threads = (n: number) => `${n} ${n === 1 ? 'thread' : 'threads'} to answer`

/** Its agent said nothing for a while in the middle of its turn, with nothing running under it (launches.ts quietOf):
 *  which run, since when, and what it did last. */
export type Silent = { key: string; since: string; did?: string }

/** What a pull request's state is read from: fields the server sends with it (PrView has them all). */
export type PrFacts = {
  status: string
  mine?: boolean
  closed?: unknown
  merged?: boolean
  awaiting?: number
  unresolved?: number
  lane?: string
  headSha?: string
  replanning?: unknown
  flow: { state: string; of?: string; waits?: string }
  job?: { state?: string; headSha?: string }
  held?: Held // what Publish would send (publish.ts)
  op?: { action: string; state: string }
  silent?: Silent
  stackEnded?: 'failed' | 'cut' // its stack's pass broke, and nothing ran on it since
}

/** What a Publish that did not go through leaves beside the word: the notice reads it (server/notices.ts). */
export const PUBLISH_FAILED = 'the last try failed'

/** Where a pull request stands. The server decided it (flow.ts); this gives its status the table's name. */
export function stateOfPr(p: PrFacts): Standing {
  const { flow } = p,
    n = p.awaiting || 0
  if (p.closed || p.status === 'closed') return { state: p.merged ? 'merged' : 'closed' }
  if (p.silent) return { state: 'silent' } // (it reads as at work everywhere else, and would for ever)
  // at work: with an agent, or landing
  if (p.lane === 'landing' || p.status === 'posting' || (p.op?.action === 'publish' && p.op.state === 'running'))
    return { state: 'publishing' }
  if (p.status === 'queued') return { state: 'queued' }
  if (flow.waits) return { state: 'waiting', what: flow.waits }
  if (p.status === 'preparing' || flow.state === 'tool-running') return { state: 'working' }
  // the ledger, what the agent asks, what broke
  if (p.status === 'to-publish' || flow.state === 'fixed')
    // (read from the tool itself: with fixes held, the flow speaks of them and not of what failed)
    return flow.state === 'tool-failed' || p.op?.state === 'failed'
      ? { state: 'publish', note: p.op?.action === 'publish' ? PUBLISH_FAILED : 'a tool run on it failed' }
      : { state: 'publish', ...(sayHeld(p.held) && { note: sayHeld(p.held) }) }
  if (flow.state === 'asks') return { state: 'asks' }
  if (p.status === 'interrupted') return { state: 'cut' }
  if (p.status === 'failed' || flow.state === 'failed' || flow.state === 'tool-failed') return { state: 'failed' }
  if (p.status === 'ci-failed' || (p.mine && flow.state === 'ci-failed'))
    return { state: 'ci', ...(n && { note: threads(n) }) }
  // (one that is approved waits on nothing the pass had left to do)
  if (p.stackEnded && p.status !== 'approved') return { state: p.stackEnded }
  // (changes can be asked for in the review itself, with no thread to count)
  const open: Standing = { state: 'threads', note: n ? String(n) : 'in the review itself' }
  switch (p.status) {
    case 'conflict':
      return { state: 'rebase', ...(n && { note: threads(n) }) }
    case 'approved':
      return { state: 'approved', ...(n && { note: threads(n) }) }
    case 'answered':
      return { state: 'reviewers' }
    case 'clear':
      return { state: 'clear' }
    case 'reviewed':
      return { state: 'seen' }
    case 'no-checkout':
      return { state: 'away' }
    case 'new':
      if (p.mine) return open
      // you stopped its review and nothing came since: it is not asked of you as if it were new
      return { state: p.job?.state === 'cancelled' && p.job.headSha === p.headSha ? 'stopped' : 'toreview' }
    default: // ready, in-review: a review to post; on your own, work its agent left
      if (!p.mine) return { state: 'reviewed', ...(p.status === 'in-review' && { note: 'partway through' }) }
      return flow.state === 'waiting' ? { state: 'reviewers' } : n ? open : { state: 'reviewed' }
  }
}

/** What a ticket's state is read from (TicketView has them all). */
export type TicketFacts = {
  bucket: string
  busy?: boolean
  queued?: { why: string }
  state?: string
  run?: { state?: string }
  pr?: { ci?: string | null; openThreads?: number; merged?: boolean }
  silent?: Silent
}

/** Where a ticket stands: `group` is the list's own rule for it (ExecList.tsx groupOf). */
export function stateOfTicket(t: TicketFacts, group: string): Standing {
  if (t.silent) return { state: 'silent' }
  if (t.busy) return { state: 'working' }
  if (t.queued) return { state: 'queued', note: t.queued.why }
  const n = t.pr?.openThreads ?? 0,
    red = t.pr?.ci === 'failure'
  if (group === 'closed' || t.bucket === 'closed') return { state: 'done' }
  if (group === 'needs-you') return { state: 'asks' }
  if (group === 'failed') return { state: t.run?.state === 'interrupted' ? 'cut' : 'failed' }
  if ((group === 'tend' || group === 'shipped') && red) return { state: 'ci', ...(n && { note: threads(n) }) }
  if (group === 'tend') return { state: 'threads', ...(n && { note: String(n) }) }
  if (group === 'shipped') return { state: 'reviewers' }
  if (group === 'handed') return { state: 'handed' }
  if (t.run?.state === 'cancelled') return { state: 'stopped' }
  if (group === 'stalled') return { state: 'quiet' }
  if (group === 'triage' || group === 'backlog') return { state: 'later' }
  return { state: group === 'todo' ? 'notstarted' : 'progress' }
}
