// The rules of "who gets a message" (wheel.ts), one plain sentence each: this file is that decision's spec, and
// wheel.rules.test.ts checks every rule over generated messages and page states (fast-check; `pnpm prove desk`).
// A rule takes what was said (and what it IS, known from how it was made, never from reading it back with the rules
// under test), the page it was said on and what was decided, and answers with what is wrong, or nothing.
import type { Door, Open, Step, Wheel } from './wheel.ts'

/** What a message is, by how it was put together. */
export type Is = 'guide' | 'question' | 'order' | 'answer' | 'remark' | 'noise'
export type Said = {
  text: string
  is: Is
  /** the PRs and tickets the words name that are not the open item's */
  others: readonly string[]
}
export type Page = {
  /** the server has a front desk (an older one has none) */
  desk: boolean
  open?: Open
  /** the box is the answer to the question the open item's agent asked */
  answering: boolean
}
export type Rule = (said: Said, page: Page, w: Wheel) => string | undefined

const DOORS: readonly Door[] = ['guide', 'agent', 'answer', 'desk']
const agents = (d: Door) => d === 'agent' || d === 'answer'
/** A PR, a ticket or a stack: an item whose agent the front desk knows (a plan's planner and Design's designer talk for themselves). */
const item = (p: Page) => !!p.open && p.open.kind !== 'other'

/** The doors a message can go through on a page: the guide always; the open item's agent, as an instruction or (while it
 *  waits for one) as the answer, never both; the front desk where the server has one. */
export const legal = (p: Page): Door[] =>
  DOORS.filter((d) =>
    d === 'guide' ? true : d === 'desk' ? p.desk : d === 'answer' ? !!p.open && p.answering : !!p.open && !p.answering,
  )

/** The decision is total: every message on every page gets one of the four doors, a legal one, with a reason. */
export const total: Rule = (_s, p, w) =>
  !DOORS.includes(w.to)
    ? `no such door: ${String(w.to)}`
    : !legal(p).includes(w.to)
      ? `${w.to} is not a door of this page`
      : !w.why
        ? 'no reason given'
        : undefined

/** A guide asked for never reaches an agent: it is the guide's, whatever is open and whoever waits for an answer. */
export const guideIsTheGuides: Rule = (s, _p, w) =>
  s.is === 'guide' && w.to !== 'guide' ? `a guide was asked for, and it went to ${w.to}` : undefined

/** A question never reaches an agent (a plan's or Design's own conversation keeps its questions, and so does an item
 *  on an older server, which has nobody else to ask). */
export const questionIsNotAnAgents: Rule = (s, p, w) =>
  s.is === 'question' && agents(w.to) && (!p.open || (item(p) && p.desk)) ? `a question went to ${w.to}` : undefined

/** Words that tell an agent to do something and name other work never reach the open item's agent: the front desk has them. */
export const otherWorkIsTheDesks: Rule = (s, p, w) =>
  s.is === 'order' && s.others.length && p.desk && w.to !== 'desk'
    ? `an order that names ${s.others[0]} went to ${w.to}`
    : undefined

/** While an agent waits for an answer, words that read as an answer are the answer. */
export const anAnswerIsTheAnswer: Rule = (s, p, w) =>
  p.answering && item(p) && s.is === 'answer' && w.to !== 'answer' ? `an answer went to ${w.to}` : undefined

/** Only words that read as an answer are the answer: never a guide asked for, a question, or an order for other work. */
export const onlyAnAnswerIsTheAnswer: Rule = (s, p, w) =>
  w.to === 'answer' &&
  (s.is === 'guide' || (s.is === 'question' && item(p) && p.desk) || (s.is === 'order' && s.others.length && p.desk))
    ? `${s.is === 'order' ? 'an order for other work' : `a ${s.is}`} was sent as the answer`
    : undefined

/** "Change" never offers a door the page does not have, nor the one the words already took, nor one twice; and where
 *  the rules guessed (the only time Change is shown) it offers every other door there is. */
export const changeOffersTheLegalDoors: Rule = (_s, p, w) => {
  const others = legal(p).filter((d) => d !== w.to)
  const bad = w.or.find((d) => !others.includes(d))
  if (bad) return `Change offers ${bad}, which is ${bad === w.to ? 'where it went' : 'no door of this page'}`
  if (new Set(w.or).size !== w.or.length) return 'Change offers a door twice'
  const missing = others.find((d) => !w.or.includes(d))
  return !w.sure && missing ? `the rules guessed, and Change does not offer ${missing}` : undefined
}

export const RULES: Record<string, Rule> = {
  total,
  guideIsTheGuides,
  questionIsNotAnAgents,
  otherWorkIsTheDesks,
  anAnswerIsTheAnswer,
  onlyAnAnswerIsTheAnswer,
  changeOffersTheLegalDoors,
}

// ── the step: the door and the dock's router together (wheel.ts stepOf) ──
export type StepRule = (
  said: Said,
  page: Page,
  w: Wheel,
  step: Step,
  action: 'send' | 'navigate' | 'both',
) => string | undefined

/** The page never moves for a routed instruction: what the front desk gets leaves the page where it is. */
export const routedDoesNotMove: StepRule = (_s, _p, _w, step) =>
  step.words === 'desk' && step.page === 'moves' ? 'the page moved for words the front desk routes' : undefined

/** A move never undoes a rule above: a guide asked for after a move is still the guide's, an order for other work still the front desk's. */
export const aMoveKeepsTheDoor: StepRule = (s, p, _w, step, action) =>
  action === 'navigate'
    ? undefined // (all of the words were the move: nobody is told anything)
    : s.is === 'guide' && step.words !== 'guide'
      ? `a guide was asked for after a move, and the words went to ${step.words}`
      : s.is === 'order' && s.others.length && p.desk && step.words !== 'desk'
        ? `an order for ${s.others[0]} after a move went to ${step.words}`
        : undefined

/** Words never go through a door the page does not have, moved or not. */
export const aStepIsLegal: StepRule = (_s, p, _w, step) =>
  step.words !== 'none' && !legal(p).includes(step.words) ? `${step.words} is not a door of this page` : undefined

export const STEP_RULES: Record<string, StepRule> = { routedDoesNotMove, aMoveKeepsTheDoor, aStepIsLegal }
