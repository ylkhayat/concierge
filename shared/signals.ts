// The signals: every count and cue a screen shows about the work, by name. A signal has one name, one meaning and one
// owner: the server works it out from the records (server/signals.ts), pushes it on the event stream when it changes,
// and a page only draws it (src/signals.ts useSignal, src/design/Count.tsx). A new cue is a line here and its rule
// there, never a number worked out in a component.
import type { GroupName } from './workState.ts'

type Said = { counts: string; one: string; many: string }
/** `counts`: what it counts, in one sentence. `one` and `many`: its words after the number. */
export const SIGNALS = {
  'ready-to-publish': {
    counts: 'Pull requests with fixes or replies held for one press of Publish.',
    one: 'ready to publish',
    many: 'ready to publish',
  },
  'needs-you': {
    counts: 'Pieces of work under the heading Needs you: a question, threads, a review, a rebase, a run that was cut.',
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
  'agents-working': {
    counts: 'Agents running now, one for each thing they work on.',
    one: 'working',
    many: 'working',
  },
  'agents-waiting': {
    counts: 'Agents whose run ended while a job or a watch they set goes on: they are woken when it ends.',
    one: 'waiting',
    many: 'waiting',
  },
  'agents-queued': {
    counts: 'Agents that start when a machine is free.',
    one: 'queued',
    many: 'queued',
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
  'shipped-today': {
    counts: 'Pull requests of yours merged and tickets done since midnight.',
    one: 'shipped today',
    many: 'shipped today',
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

/** Which part of the work a place shows: one repository, one list (every pull request, yours, the ones you review, the
 *  tickets), both, or everything. A page picks its scope; it never works a number out again. */
export type Scope = { repo?: string; list?: 'pr' | 'mine' | 'review' | 'ticket' }
export const scopeKey = (s: Scope = {}) => [s.repo, s.list].filter(Boolean).join(' ') || 'all'

/** What is likely to need you next, though nothing about it does now: which piece of work, and why it is the one. */
export type Next = { key: string; kind: 'pr' | 'ticket'; id: string; ref: string; title: string; why: string }

/** The signals as they are sent: by scope (scopeKey), a count that is 0 left out. */
export type Signals = {
  counts: Record<string, Partial<Record<SignalName, number>>>
  next: Record<string, Next>
}

/** A signal in words: "1 needs you", "3 working". */
export const saySignal = (name: SignalName, n: number) => `${n} ${SIGNALS[name][n === 1 ? 'one' : 'many']}`
