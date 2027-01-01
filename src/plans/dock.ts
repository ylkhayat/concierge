// What Plans tells the dock and the companion pane, kept pure (dock.test.ts): the key of a plan's draft in the one chat box, the
// answers picked to a planner's questions as the box's attachment, and the pane's "changing now" line.
import { answersText } from '../answersSaid.ts'

/** The dock target of a plan, and of a plan about to be made: its draft (src/draft.ts), its in-flight send and its words on the
 *  page (src/mine.ts) all hang on this key, so a draft typed in one plan is not in another and comes back with it. */
export const planKey = (id: string) => `plan:${id}`
export const NEW_PLAN = 'new'
export const isPlanKey = (key: string) => key.startsWith('plan:')

/** Words about a box of the plan (pressed on the board, so the chat box talks to it): the planner is told which. */
export const aboutItem = (n: { id: string; title: string }, words: string) => `About “${n.title}” (${n.id}): ${words}`

/** The questions the planner waits on, each with the answer picked (the planner's own pick stands until you change it). */
export type Ask = { q: string; options: string[]; pick?: number }
export const picksOf = (asks: Ask[] = []): Record<number, number> =>
  Object.fromEntries(asks.map((a, i) => [i, a.pick ?? -1]).filter(([, j]) => (j as number) >= 0))
export const answered = (asks: Ask[], picks: Record<number, number>) =>
  asks.flatMap((a, i) =>
    picks[i] !== undefined && a.options[picks[i]] !== undefined ? [{ q: a.q, a: a.options[picks[i]] }] : [],
  )
/** The one message of picks and words: each question with its answer, then what you added as notes (answersSaid.ts reads it back). */
export const saidWith = (asks: Ask[], picks: Record<number, number>, words: string) =>
  answersText(answered(asks, picks), words)

// ── the pane's "changing now" line ────────────────────────────────────────────────────────────────────────────────────────────
export type NowIn = {
  busy?: boolean
  creating?: boolean
  challenging?: boolean // reviewers are on its pitch (server/planChallenge.ts)
  made: number // tickets in the tracker
  total: number
  /** the planner's changes so far, in the draft, the last one drawn on the board last */
  last?: { verb: 'add' | 'remove' | 'move' | 'cut' | 'link' | 'update' | 'other'; name?: string }
  drafted: number // changes waiting in the draft
}
export type NowLine = { kind: 'creating' | 'working' | 'challenging' | 'draft' | 'idle'; text: string }

const VERB = {
  add: 'Adding',
  remove: 'Removing',
  move: 'Moving',
  cut: 'Cutting',
  link: 'Linking',
  update: 'Rewording',
} as const
const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** One line, one state: what the planner is changing right now, else the draft waiting, else that the plan is as it was. */
export function nowOf(i: NowIn): NowLine {
  if (i.creating) return { kind: 'creating', text: `Writing the tickets · ${i.made} of ${i.total}` }
  if (i.busy) {
    const v = i.last && i.last.verb !== 'other' ? VERB[i.last.verb] : undefined
    return {
      kind: 'working',
      text:
        v && i.last?.name
          ? `${v} “${clip(i.last.name)}”`
          : i.drafted
            ? `Drafting · ${i.drafted} so far`
            : 'Reading the plan…',
    }
  }
  if (i.challenging) return { kind: 'challenging', text: 'Challenging this plan' }
  if (i.drafted) return { kind: 'draft', text: `Draft of ${i.drafted} change${i.drafted === 1 ? '' : 's'}` }
  return { kind: 'idle', text: 'Nothing changing' }
}

/** An op, as the line says it: the verb and the ticket it is about. */
export function lastOf(
  op: { op: string; cut?: boolean; id?: string; title?: string; to?: string } | undefined,
  name: (id: string) => string | undefined,
): NowIn['last'] {
  if (!op) return undefined
  const id = op.id ?? op.to
  const verb: NonNullable<NowIn['last']>['verb'] =
    op.op === 'add' || op.op === 'remove' || op.op === 'link' || op.op === 'update'
      ? op.op
      : op.op === 'move'
        ? op.cut
          ? 'cut'
          : 'move'
        : 'other'
  return { verb, name: op.title ?? (id ? name(id) : undefined) }
}
