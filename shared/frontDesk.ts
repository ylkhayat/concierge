// The front desk: what the chat box with no agent focused sends its words to, and what the server answers
// (dev/overhaul/front-desk.md is the contract). One place for the shapes, read by the server (server/frontDesk.ts) and
// by the page. The bodies of the two POSTs are in shared/api.ts (DeskSay, DeskMove), like every other write route's.

/** How long a routed message waits before the server sends it: time to see where it goes, and to change it. */
export const GRACE_MS = 3000
/** How long a settled message (sent, cancelled) stays listed, so its receipt can say so. */
export const SETTLED_MS = 60_000

export const INTENTS = ['review', 'revise', 'implement', 'explain', 'ship', 'plan', 'other'] as const
export type Intent = (typeof INTENTS)[number]

/** One agent's work on one target. One journey per PR + ticket + worktree. */
export type Journey = {
  key: string // pr:… | ticket:… | stack:… | plan:…
  // plan: a planner at work; task: any other model run (both listed and counted; neither is where words are sent)
  kind: 'pr' | 'ticket' | 'stack' | 'plan' | 'task'
  id: string // the PR id, ticket id or stack key (its bottom PR's id)
  label: string // "PR #102", "AC-200", "Stack app#103"
  title?: string
  domain?: string // the part of the product it works in ("Billing"); none until a source gives one
  run?: string // the live run's key (none: nothing runs, the journey is only a known target)
  state: 'running' | 'queued' | 'asks' | 'idle'
  intent?: string // review | revise | implement | explain | ship | plan | other
  doing?: string // the run's own words
  since?: string // ISO
  members?: string[] // a stack's PR ids; a ticket's PR ids
  worktree?: string
  machine?: string
  costUsd?: number
  tokensPerMin?: number // over the last minute; 0 when idle; absent when not known
}
/** Where words go. `new`: work nobody has yet, in a repository (`id`): a ticket is made for it and an agent starts. */
export type Target = { key: string; kind: Journey['kind'] | 'new'; id: string; label: string; part?: string } // part: one PR of a stack
/** What sending does: the agent that has the work goes on with your words (`continues`), a fresh one begins (`starts`), or
 *  they wait here because that agent is in the middle of its run, and it gets them when the run stops (`held`). */
export type Effect = 'continues' | 'starts' | 'held'
/** Somebody your words can go to: the task, its work, how it stands and what sending there does. */
export type Choice = Target & {
  task: string // "Revise", "Review", "Ship", "Stack", "New agent"
  name: string // the work's short name, never cut: "#118", "AC-200", "app#103"; new work: "in app"
  title?: string // the work in words
  state: Journey['state']
  effect: Effect
  ended?: string // ISO: when its last run ended
}
/** GET /frontdesk/to: who gets these words if they are sent now. `why`: one whole sentence, shown as it is. No `to`: nobody
 *  yet, and `why` says what is missing. */
export type Address = { to?: Choice; why: string }
/** GET /frontdesk/choices: whom the person can pick. `more`: the other open work, for the list's search. */
export type Choices = { now: Choice[]; earlier: Choice[]; fresh: Choice[]; more: Choice[] }
export type Routed = {
  id: string
  text: string
  at: string // ISO
  // held: nobody is sure where it goes, the person says; waits: it has its agent, which gets it when its run stops
  verdict: 'steer' | 'start' | 'held' | 'waits' | 'sent' | 'cancelled' | 'failed'
  target?: Target
  run?: string // steer: the run it goes to
  effect?: Effect // what sending it does (none: it has nowhere to go yet)
  intent?: string
  by: 'rule' | 'model' | 'you'
  why: string // a few plain words: "PR #102 is named", "its agent is running"
  sendAt?: string // steer/start: when the server sends it unless changed (now + GRACE_MS)
  options?: Target[] // held: where it could go, best first (at most 4)
  error?: string // failed
  continues?: true // start: the work had an agent before, and that one goes on (its session), no blank one starts
  made?: true // sent: the target is what was made for these words (new work's ticket)
}
export type FrontDesk = {
  ledger: Journey[]
  routed: Routed[]
  rate: { tokensPerMin: number; usdPerHour?: number }
  /** the repositories new work can start in (none from an older server) */
  repos?: string[]
}
