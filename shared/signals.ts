// The signals: every count and cue a screen shows about the work, by name. A signal has one name, one meaning and one
// owner: the server works it out from the records (server/signals.ts), pushes it on the event stream when it changes,
// and a page only draws it (src/signals.ts useSignal, src/design/Count.tsx). A new cue is a line here and its rule
// there, never a number worked out in a component.
import type { AgentSection } from './agents.ts'
import type { Item } from './inbox.ts'
import type { GroupName } from './workState.ts'

type Said = { counts: string; one: string; many: string }
/** `counts`: what it counts, in one sentence. `one` and `many`: its words after the number. */
export const SIGNALS = {
  'waiting-on-you': {
    counts:
      'Things whose move is yours: ready to publish, needs you, failing and setup, together. The Inbox lists them.',
    one: 'waiting on you',
    many: 'waiting on you',
  },
  setup: {
    counts: 'Things of Concierge itself that stop work or wait for you: a machine that asks to join, a broken sign-in.',
    one: 'setup',
    many: 'setup',
  },
  moving: {
    counts: 'Pieces of work that ask nothing of you: working, with reviewers and all clear, together.',
    one: 'is moving without you',
    many: 'are moving without you',
  },
  'ready-to-publish': {
    counts: 'Pull requests with fixes or replies held for one press of Publish.',
    one: 'ready to publish',
    many: 'ready to publish',
  },
  'needs-you': {
    counts:
      'Pieces of work under the heading Needs you: a question, threads, a review, a rebase, a run that was cut or stopped responding.',
    one: 'needs you',
    many: 'need you',
  },
  failing: {
    counts: 'Pieces of work whose CI is red or whose last run failed.',
    one: 'failing',
    many: 'failing',
  },
  working: {
    counts: 'Pieces of work an agent or Concierge is at work on, queued ones and ones that wait for a job too.',
    one: 'working',
    many: 'working',
  },
  'with-reviewers': {
    counts: 'Pieces of work whose next move is a reviewer’s.',
    one: 'with reviewers',
    many: 'with reviewers',
  },
  'all-clear': {
    counts: 'Pieces of work with nothing left to do here: approved, clear, or stopped by you.',
    one: 'all clear',
    many: 'all clear',
  },
  'agents-now': {
    counts: 'Agents there are now: stuck, running, waiting and queued, together.',
    one: 'now',
    many: 'now',
  },
  'agents-stuck': {
    counts:
      'Agents that can not go on by themselves: they asked you something, they or their job failed, or they say nothing.',
    one: 'agent stuck',
    many: 'agents stuck',
  },
  'agents-working': {
    counts: 'Agents running now; what a run started to help it is not one more.',
    one: 'agent running',
    many: 'agents running',
  },
  'agents-waiting': {
    counts: 'Agents whose run ended while a job or a watch they set goes on: they are woken when it ends.',
    one: 'agent waiting',
    many: 'agents waiting',
  },
  'agents-queued': {
    counts: 'Agents that start when a machine is free.',
    one: 'agent queued',
    many: 'agents queued',
  },
  held: {
    counts: 'Messages of yours the front desk keeps until you say where they go.',
    one: 'held',
    many: 'held',
  },
  'to-read': {
    counts: 'Pull requests under Needs you whose explanation is there to read.',
    one: 'to read',
    many: 'to read',
  },
  alerts: {
    counts: 'Things with an alert you have not seen that asks something of you.',
    one: 'alert to look at',
    many: 'alerts to look at',
  },
  'alerts-unseen': {
    counts: 'Things with an alert you have not seen that asks nothing of you.',
    one: 'other alert unseen',
    many: 'other alerts unseen',
  },
  'shipped-today': {
    counts: 'Pull requests of yours merged and tickets done since midnight.',
    one: 'shipped today',
    many: 'shipped today',
  },
  'away-finished': {
    counts: 'Runs that finished their work while you were away (server/whileAway.ts).',
    one: 'run finished',
    many: 'runs finished',
  },
  'away-merged': { counts: 'Pull requests of yours merged while you were away.', one: 'merged', many: 'merged' },
  'away-approved': { counts: 'Pull requests of yours approved while you were away.', one: 'approved', many: 'approved' }, // prettier-ignore
  'away-failed': { counts: 'Runs that failed while you were away.', one: 'failed', many: 'failed' },
  'findings-to-post': {
    counts: 'Findings of the review of one pull request that go out when you post it: the ones you did not drop.',
    one: 'finding to post',
    many: 'findings to post',
  },
  'findings-blocking': {
    counts: 'Those of them that block the change: graded blocker or high.',
    one: 'blocking',
    many: 'blocking',
  },
  'findings-dropped': {
    counts: 'Findings of that review you left out of what is posted.',
    one: 'dropped',
    many: 'dropped',
  },
} as const satisfies Record<string, Said>
export type SignalName = keyof typeof SIGNALS
export const SIGNAL_NAMES = Object.keys(SIGNALS) as SignalName[]

/** The signal of each heading of the lists (workState.ts GROUPS). */
export const HEADING_SIGNAL: Record<GroupName, SignalName> = {
  'Ready to publish': 'ready-to-publish',
  'Needs you': 'needs-you',
  Failing: 'failing',
  Working: 'working',
  'With reviewers': 'with-reviewers',
  'All clear': 'all-clear',
}

/** The signal of each part of the Agents page (agents.ts); what finished is history, not a number. */
export const AGENT_SIGNAL = {
  stuck: 'agents-stuck',
  working: 'agents-working',
  waiting: 'agents-waiting',
  queued: 'agents-queued',
} as const satisfies Partial<Record<AgentSection, SignalName>>
/** The parts of the line that says what happened while you were away, in its order. */
export const AWAY_SIGNAL = {
  finished: 'away-finished',
  merged: 'away-merged',
  approved: 'away-approved',
  failed: 'away-failed',
} as const satisfies Record<string, SignalName>
/** Signals that are sums, and what they are the sum of: a screen that shows both must agree (audit/predicates.ts). */
export const SUMS: Partial<Record<SignalName, readonly SignalName[]>> = {
  'waiting-on-you': ['setup', 'ready-to-publish', 'needs-you', 'failing'],
  moving: ['working', 'with-reviewers', 'all-clear'],
  'agents-now': Object.values(AGENT_SIGNAL),
}

/** Which part of the work a place shows: one repository, one list (every pull request, yours, the ones you review, the
 *  tickets), both, or everything. A page picks its scope; it never works a number out again.
 *  A stack is one thing in every scope but its own (`stack`), where its pull requests are counted; `pr`: what one pull
 *  request holds (the findings of its review). */
export type Scope = { repo?: string; list?: 'pr' | 'mine' | 'review' | 'ticket'; stack?: string; pr?: string }
export const scopeKey = (s: Scope = {}) =>
  s.pr ? `pr ${s.pr}` : s.stack ? `stack ${s.stack}` : [s.repo, s.list].filter(Boolean).join(' ') || 'all'
/** A stack as a scope: the one a pull request is in, by its bottom one; or tickets that ship as one, with none yet. */
export const prStack = (p: { repo: string; number: number; stack?: { number: number }[] }) =>
  `${p.repo}#${p.stack?.[0]?.number ?? p.number}`
export const ticketStack = (key: string) => `ticket:${key}`

/** What is likely to need you next, though nothing about it does now: which piece of work, and why it is the one. */
export type Next = { key: string; kind: Item['kind']; id: string; ref: string; title: string; why: string }

/** The signals as they are sent: by scope (scopeKey), a count that is 0 left out. */
export type Signals = {
  counts: Record<string, Partial<Record<SignalName, number>>>
  next: Record<string, Next>
}

/** A signal in words: "1 needs you", "3 working". */
export const saySignal = (name: SignalName, n: number) => `${n} ${SIGNALS[name][n === 1 ? 'one' : 'many']}`
