// Who gets a message: ONE decision for every message typed in the chat box, on every page, with an item open or not,
// while an agent waits for an answer or not. Pure and synchronous (wheel.test.ts has the table): the words are read by the
// rules the front desk already has (shared/deskWords.ts: the kind of work, an order, the names in it; desk.ts isQuestion),
// never by a model on Enter. The server's front desk still decides WHICH agent a routed message is for (and asks its
// small model where its rules are unsure); this only says which of four doors the words go through:
//   guide    the assistant walks you through it, as a journey of its own (guides.ts): no agent is told anything
//   agent    the agent of the item that is open, by the page's own path
//   answer   the same agent, as the answer to the question it asked
//   desk     the server's front desk, with the open item as `here`: it steers the agent that has that work or starts one
// `sure: false` is where the rules guessed: the note line then offers the other doors (`or`) under "Change".
import { fits, imperative, intentOf, namesIn, opensWithWork, type Names } from '../../../shared/deskWords.ts'
import { normalise } from '../../../shared/words.ts'
import { instructs } from '../cursor/pick.ts'
import { isQuestion } from './desk.ts'

export type Door = 'guide' | 'agent' | 'answer' | 'desk'
export type Wheel = { to: Door; sure: boolean; why: string; or: Door[] }
/** The item the box is bound to. `other`: a page with a listener of its own that is no PR, ticket or stack (a plan's
 *  planner, Design's designer). `ids`: what it is by name (its PR or ticket, and the PRs of its journey); `work`: what its
 *  agent does (a journey's intent), none when nobody works on it. */
export type Open = { kind: 'pr' | 'ticket' | 'stack' | 'other'; ids: readonly string[]; work?: string }

// "guide me through…", "walk me through…", "show me around", "führ mich durch…": asked of the guide, whatever is open
const GUIDE =
  /^(?:guide me|walk me through|take me through|show me around|show me (?:how|where|what|why)|give me (?:a|the) (?:tour|walk ?through)|tour (?:me|of|through)\b|führe? mich|zeige? mir (?:wie|wo|was|warum)|erkläre? mir)/
/** Words that ask to be walked through something. */
export const guides = (text: string): boolean =>
  GUIDE.test(normalise(text).replace(/^(?:hey|ok|okay|so|now)[\s,]+/, ''))
/** Words that tell an agent to do something: an order by its first word, "can you…" and "let's…" too. */
export const tells = (text: string): boolean =>
  !/\?\s*$/.test(text) && (imperative(text) || instructs(text) || opensWithWork(text))

/** The PRs and tickets the words name that are not the open item's. */
export function othersIn(text: string, names: Names, open: Open | undefined): string[] {
  const mine = new Set(open?.ids ?? [])
  const n = namesIn(text, names)
  return [...n.prs.filter((hits) => !hits.some((id) => mine.has(id))).map((hits) => hits[0]), ...n.tickets].filter(
    (id) => !mine.has(id),
  )
}

export function wheelOf(o: {
  text: string
  /** the server has a front desk (an older one: its door is the open item's agent, or the guide where nothing is open) */
  desk: boolean
  open?: Open
  /** the box is the answer to the question the open item's agent asked */
  answering: boolean
  names: Names
}): Wheel {
  const { text, open } = o
  const mine: Door = o.answering ? 'answer' : 'agent'
  const or = (...ds: (Door | false | undefined)[]) => ds.filter((d): d is Door => !!d && (d !== 'desk' || o.desk))
  // nothing is open: a question or a guide is the assistant's, an instruction is routed
  if (!open) {
    if (!o.desk || guides(text) || isQuestion(text))
      return { to: 'guide', sure: true, why: guides(text) ? 'a guide is asked for' : 'a question', or: [] }
    return { to: 'desk', sure: true, why: 'an instruction, nothing is open', or: [] }
  }
  if (guides(text)) return { to: 'guide', sure: true, why: 'a guide is asked for', or: or(mine, 'desk') }
  const order = tells(text)
  const others = othersIn(text, o.names, open)
  // other work, by name: the front desk has it (the agent of the open item is not told, and keeps waiting)
  if (o.desk && order && others.length)
    return { to: 'desk', sure: true, why: `it names other work (${others[0].split('/').pop()})`, or: or(mine) }
  // a plan's planner, Design's designer: a conversation of its own, questions included
  if (open.kind === 'other') return { to: 'agent', sure: true, why: 'said to this page', or: [] }
  // a question is the guide's, never the agent's; the rules cannot tell one meant for the agent, so Change offers it
  // (an older server has no way to send it on afterwards: there a question on an item stays its agent's, as it was)
  if (isQuestion(text))
    return o.desk
      ? { to: 'guide', sure: false, why: 'a question', or: or(mine, 'desk') }
      : { to: mine, sure: true, why: 'said to its agent', or: [] }
  if (o.answering) return { to: 'answer', sure: true, why: 'the answer to its question', or: [] }
  // an order the open agent's task does not fit (a reviewer told to implement): the front desk finds or starts who does it
  const said = intentOf(text)
  if (o.desk && order && open.work && !fits(said, open.work))
    return { to: 'desk', sure: true, why: `its agent does other work (${open.work})`, or: or('agent') }
  return { to: 'agent', sure: true, why: order ? 'an instruction for its agent' : 'said to its agent', or: [] }
}

/** A door as the note line names it: what was done ("Asked the guide"), and the way to it under Change. */
export const SAID: Record<Door, string> = {
  guide: 'Asked the guide',
  agent: 'Sent to its agent',
  answer: 'Sent as the answer',
  desk: 'Routed',
}
export const DOOR: Record<Door, { label: string; hint: string }> = {
  guide: { label: 'The guide', hint: 'Walks you through it' },
  agent: { label: 'Its agent', hint: 'An instruction it acts on' },
  answer: { label: 'Its agent', hint: 'As the answer to its question' },
  desk: { label: 'Front desk', hint: 'Finds the agent it is for' },
}
