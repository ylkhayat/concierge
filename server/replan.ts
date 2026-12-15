// When the environment changes, does the agent need to think again? Pure: the caller reads the facts, the offer and
// the runs, and does what this answers (replan.test.ts holds every rule).
//
//   a rule of Concierge's covers the change   the offer already shows the answer: no run, no spend
//   it needs thought, a run is going          the live run is told what changed: no new run
//   it needs thought, nothing is going        a re-plan after a quiet spell, within the day's spend for this Work
//   the day's spend is used                   nothing starts: the offer shows Re-plan as a button and says why
import type { Facts } from './contract.ts'
import { sigOf, type Change } from './facts.ts'

export type ReplanState = { day: string; spent: number; runs: number; dueAt?: string; why?: string; lastSig?: string }

/** A rule answers these, whatever the agent said: Smart rebase for a conflict, Update for behind, the build once an ADR is approved, nothing for what is merged. */
const COVERED = new Set<Change['kind']>([
  'conflict',
  'conflict-gone',
  'behind',
  'ci-green',
  'merged',
  'closed',
  'fixes',
  'drafts',
  'ticket-done',
  'ticket-cancelled',
  'approved',
])

/**
 * Does this change need the agent? Comments, a change request and a head someone else moved always do: only the agent
 * can say what they mean for its plan. A red CI does only when the PR holds fixes: with none, Fix CI is offered by
 * rule; with fixes held, the red may be about them, and which to keep is not a rule's to say.
 * An approval never does: on an ADR the build is offered by rule, on a build the merge is yours.
 */
function thought(c: Change, f: Facts): boolean {
  if (c.kind === 'ci-red') return (f.prs.find((p) => p.key === c.key)?.fixes ?? 0) > 0
  return !COVERED.has(c.kind)
}

const day = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` // your day, not UTC's: the cap is "a day" as you live it
const usd = (n: number) => `$${+n.toFixed(2)}`
const cents = (n: number) => Math.round(n * 100) // 0.1 + 0.2 must not be over a cap of 0.3

/** The state as of today: yesterday's spend is yesterday's. What is scheduled stays scheduled across midnight. */
function today(st: ReplanState | undefined, now: Date): ReplanState {
  const d = day(now)
  return st?.day === d ? st : { ...st, day: d, spent: 0, runs: 0 }
}

/** Reasons kept in the order they happened, each once. ponytail: the last 8; a busier quiet spell loses its oldest reasons, the run reads the facts anyway. */
const merge = (why: string | undefined, texts: string[]) =>
  [...new Set([...(why ? why.split('; ') : []), ...texts])].slice(-8).join('; ')

export function decide(input: {
  changes: Change[] // facts.ts changed(before, after)
  facts: Facts // after
  pr?: string // the member the answer is about: what changed on it is said first
  answered: boolean // the agent has an answer on record (nothing to re-plan otherwise)
  directions: number // agent directions still offered after offerOf
  gone: number // agent steps that no longer apply
  running: boolean // an agent run of this Work is going
  mine: boolean
  st: ReplanState | undefined
  cap: number // dollars a day for this Work; 0 = never automatically
  cost: number // what one re-plan run costs on average (the caller's estimate)
  now: Date
  quietMs?: number // default 90_000
}): { action: 'none' | 'tell' | 'schedule' | 'capped'; why: string; dueAt?: string; st: ReplanState } {
  const { changes, facts, now } = input,
    st = today(input.st, now)
  const none = (why: string) => ({ action: 'none' as const, why, st })
  if (!input.answered) return none('the agent has not answered yet')
  if (!input.mine) return none('not your work')
  if (!changes.length) return none('nothing changed')
  // every step it offered is gone and none is left: the plan it gave is dead, whatever kind of change killed it
  // (not when its own PR is merged or closed: there is nothing left to plan)
  const over = facts.prs.find((p) => p.key === input.pr)?.state
  const dead = input.directions === 0 && input.gone > 0 && (over ?? 'open') === 'open'
  if (!dead && !changes.some((c) => thought(c, facts))) return none('a rule covers it')

  const own = changes.filter((c) => c.key === input.pr),
    why = merge(
      st.why,
      [...own, ...changes.filter((c) => c.key !== input.pr)].map((c) => c.text),
    )
  const sig = sigOf(facts),
    { dueAt: was, why: _, ...rest } = st
  // the live run is told, so what was scheduled is answered by it too
  if (input.running) return { action: 'tell', why, st: { ...rest, lastSig: sig } }
  // capped keeps the reasons: the Re-plan button tells the run the same thing the automatic one would have
  if (input.cap <= 0)
    return { action: 'capped', why: 'automatic re-planning is off', st: { ...rest, why, lastSig: sig } }
  if (cents(st.spent + input.cost) > cents(input.cap))
    return {
      action: 'capped',
      why: `today's ${usd(input.cap)} of re-planning for this work is used (${usd(st.spent)})`,
      st: { ...rest, why, lastSig: sig },
    }
  // a further change pushes it later: five comments in a minute are one re-plan. The same reading decided twice is not a further change
  const dueAt = was && st.lastSig === sig ? was : new Date(now.getTime() + (input.quietMs ?? 90_000)).toISOString()
  return { action: 'schedule', why, dueAt, st: { ...rest, dueAt, why, lastSig: sig } }
}

/** The quiet spell is over: the caller starts the run. */
export const due = (st: ReplanState | undefined, now: Date): boolean =>
  !!st?.dueAt && Date.parse(st.dueAt) <= now.getTime()

/** The run started: nothing is scheduled any more (a change from here on is told to it). Its reasons stay until it ends. */
export function started(st: ReplanState): ReplanState {
  const { dueAt: _, ...rest } = st
  return rest
}

/** A re-plan run ended: what it really cost, on the day it ended. */
export function spend(st: ReplanState | undefined, dollars: number, now: Date): ReplanState {
  const { dueAt: _, why: __, ...t } = today(st, now)
  return { ...t, spent: t.spent + Math.max(0, dollars), runs: t.runs + 1 }
}

/** What the re-run is told. It plans, it does not act: a re-plan that pushed would be work nobody asked for. */
export function replanPrompt(changes: Change[], goneTexts: string[]): string {
  return [
    'Things changed since your last answer:',
    ...(changes.length
      ? [changes.map((c) => `- ${c.text}`).join('\n')]
      : ['- nothing Concierge can name; read the state as it is']),
    ...(goneTexts.length
      ? ['These steps you offered no longer apply:', goneTexts.map((t) => `- ${t}`).join('\n')]
      : []),
    'Read things as they are now and answer with a fresh closing block: the directions that make sense from here, none that the above made pointless.',
    'Plan only. Do no work the developer has not asked for: no edits, no commits, no pushes, no replies.',
  ].join('\n')
}
