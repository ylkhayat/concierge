// The "To" line of the chat box, as data: who gets the words being typed, and what sending them does. For work and its
// agents the server says both, and why (GET /frontdesk/to, shared/frontDesk.ts Address); the box only shows it. What
// the server has no part in (the guide, a place to go, a page's own listener) is said here in the same shape, so the
// line is there for every message. Pure (to.test.ts); ToLine.tsx draws it.
import type { Address, Choice, Effect, Routed } from '../../../shared/frontDesk.ts'

/** What the box asks the server: for the item of the page (`open`), or for whoever the words are for. */
export type AskTo = { here?: string; open?: boolean }
/** Someone who is no agent on a piece of work. `why`: one sentence, as the server's own reasons are. */
export type Said = { who: 'guide' | 'place' | 'page' | 'conductor' | 'talk'; name: string; does: string; why: string }
export type Peek = { ask: AskTo } | { said: Said }

export const said: Record<'guide' | 'command' | 'conductor', Said> = {
  guide: {
    who: 'guide',
    name: 'Guide',
    does: 'answers here',
    why: 'Chosen for you: it is a question. No agent is told.',
  },
  command: {
    who: 'place',
    name: 'Concierge',
    does: 'runs a command',
    why: 'Chosen for you: it starts with a slash. No agent is told.',
  },
  conductor: { who: 'conductor', name: 'Conductor', does: 'drafts a plan you approve', why: 'You chose it.' },
}
export const placeSaid = (to: string): Said => ({
  who: 'place',
  name: 'Concierge',
  does: `opens ${to}`,
  why: 'Chosen for you: it names a place. No agent is told.',
})
export const pageSaid = (name: string): Said => ({
  who: 'page',
  name,
  does: 'gets your words',
  why: 'Chosen for you: you are on its page.',
})
/** A read-only discussion beside the work: only ever chosen by the person. */
export const talkSaid = (name: string): Said => ({
  who: 'talk',
  name,
  does: 'answers beside the work',
  why: 'You chose it: read-only, the work is not changed.',
})

/** Your answer to a question on a card of the Board, where the work has no agent of yours: it stays on the card. */
export const keptSaid: Said = {
  who: 'page',
  name: 'A note on the card',
  does: 'kept as a note',
  why: 'It is not your pull request: your answer is kept here, and nobody is told.',
}
/** Where it has one: that agent, which gets it at once. At work, it reads it between two steps: nothing is held. */
export const answerTo = (at: Address | undefined): Address | undefined =>
  at && {
    ...at,
    ...(at.to?.effect === 'held' && { to: { ...at.to, effect: 'continues' as const } }),
    why: 'Your answer goes with its question, and stays on the card.',
  }

/** What sending does, in the line's own words. */
export const EFFECT: Record<Effect, string> = {
  continues: 'continues its run',
  starts: 'starts a new agent',
  held: 'held: it is working, it gets them when it stops',
}
/** The same in the list, where each row says it before you pick. */
export const DOES: Record<Effect, string> = {
  continues: 'continues its run',
  starts: 'starts a new agent',
  held: 'held until it stops',
}
/** "Revise · #118": the task and its number, which are never cut. */
export const nameOf = (c: Pick<Choice, 'task' | 'name'>) => `${c.task} · ${c.name}`

/** The question the box asks the server, as its path. The words count only while they decide it. */
export function toPath(ask: AskTo, text: string, pick?: string): string {
  const q = new URLSearchParams()
  if (pick) q.set('to', pick)
  else {
    if (ask.open) q.set('open', '1')
    // (a thousand characters name whoever is named; the message itself is read whole when it is sent)
    else if (text.trim()) q.set('text', text.trim().slice(0, 1000))
    if (ask.here) q.set('here', ask.here)
  }
  const s = q.toString()
  return `/frontdesk/to${s ? `?${s}` : ''}`
}

/** The messages that wait for an agent's run to stop, oldest first: the ones for the open item, or all with none open.
 *  One still in its first seconds is shown there already: where it goes is settled, only not yet by the server's clock. */
export const waitingOf = (routed: readonly Routed[], here?: string): Routed[] =>
  routed
    .filter(
      (r) =>
        (r.verdict === 'waits' || ((r.verdict === 'steer' || r.verdict === 'start') && r.effect === 'held')) &&
        (!here || r.target?.key === here || `pr:${r.target?.part}` === here),
    )
    .sort((a, b) => a.at.localeCompare(b.at))

/** Why a message did not go, as one line that ends by saying the words are safe. */
export const notSent = (why: string) => `Not sent: ${why.trim().replace(/[.!]+$/, '')}. Your words are kept.`
