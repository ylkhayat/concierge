// The shapes everything else agrees on: the environment as facts, when an action applies, the offer a page shows, and
// the one sentence that says who has the move. Types only (and two tiny pure helpers), so the server and the page can
// both import it. The rule they serve (CLAUDE.md): the environment feeds, the agent reasons, the actions follow.
//
//   facts (GitHub, Linear, git, runs) ─► epoch
//   the agent's last answer           ─► offerOf(work, facts) ─► one view ─► every page
//   Concierge's own rules             ─►
import type { Act, Direction, Go, Move } from './moves.ts'

/** A pull request as the environment has it now. Everything an offer may depend on is here, and nothing else. */
export type PrFact = {
  key: string // pr:owner/repo#12 (a Work member's key)
  repo: string
  number: number
  title: string
  mine: boolean
  state: 'open' | 'merged' | 'closed'
  draft: boolean
  head: string // the head commit
  base: string // the branch it targets
  baseIsDefault: boolean // false: stacked on another branch (its CI may not run at all)
  behind: boolean // its base moved past it
  rebased?: boolean // rebased here already, held for Publish (not pushed yet)
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  ci: 'none' | 'pending' | 'green' | 'red'
  ciSig?: string // which red this is (ci.ts sig): the same one again is not a new fact
  ciFailing?: string[]
  review: 'approved' | 'changes' | 'none'
  waiting: number // threads and comments waiting on you
  feedbackAt?: string // when the newest of them arrived
  fixes: number // fixes marked for Publish, not landed
  drafts: number // replies drafted, not posted
  stacked: boolean
  unlinked: boolean
  tree: boolean // in a stack; built on another PR GitHub doesn't list; two PRs on one base
  checkedOut: boolean // its repository is on this machine
  adr: boolean // an ADR pull request: a decision, not a build
  busy: boolean // an agent or an action of Concierge's is at work on it
}
export type TicketFact = { key: string; id: string; title: string; state: 'todo' | 'started' | 'done' | 'cancelled' }
export type Facts = { prs: PrFact[]; tickets: TicketFact[] }

/** Whether a step can be done as things are. Never a silent drop: every answer but `ok` says why. */
export type Fit =
  | { fit: 'ok' }
  | { fit: 'obsolete'; why: string } // the world moved past it: shown folded, never run
  | { fit: 'blocked'; why: string; past?: Move } // it can't happen until `past` is done: `past` is offered in its place
  | { fit: 'deferred'; after: string } // it waits on another step of the same direction (by its text)

export type OfferedStep = Move & { after?: string; id: string } // id: stable within an epoch (its hash), what Go names
export type Offered = Omit<Direction, 'steps'> & { by: 'agent' | 'concierge'; steps: OfferedStep[] }
export type Gone = { dir: string; act: Act; text: string; why: string }
export type Replan = { state: 'due' | 'running' | 'capped'; why: string; at?: string } // due: starts after a quiet spell; capped: the day's spend is used, a button offers it

/** Who has the move, in one sentence. Every place that says what is happening reads this, so no two can disagree. */
export type Now = {
  who: 'agent' | 'concierge' | 'you' | 'reviewers' | 'nobody'
  state: 'working' | 'queued' | 'running' | 'asks' | 'ready' | 'waiting' | 'replanning' | 'failed' | 'done'
  line: string // "The agent is working", "Concierge runs the eval job", "Waits on you: keep the flag?"
  detail?: string // its phase, what it waits for, what changed
  since?: string
  stop?: boolean // an agent run that Stop would end
  tone: 'run' | 'wait' | 'ok' | 'fail' | 'idle'
}

/** What a page shows for a piece of work, and what every write answers with. */
export type Offer = {
  epoch: string // changes when the facts an offer depends on change, or the agent answers again: a Go names it
  now: Now
  directions: Offered[] // Concierge's own first, then the agent's, every step runnable as things are
  gone: Gone[] // what the agent offered that no longer applies, with why
  replan?: Replan
  go?: Go // the go under way (or just ended), its steps in place
}

/** A member's key. */
export const prKey = (repo: string, number: number) => `pr:${repo}#${number}`
export const ticketKey = (id: string) => `ticket:${id}`

export type { Act, Direction, Go, Move }
