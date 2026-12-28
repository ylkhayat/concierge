// How a piece of work stands, as it is drawn everywhere: a mark (a shape in the state's colour) and the state's word,
// both from the one table (shared/workState.ts). `StateMark` is the mark alone: at the front of a row, whose own words
// say the state (alone, give it `label`). `StateChip` is the mark and the word on a pill: a page's header, a table's
// cell. The shape says as much as the colour, so the two are told apart in grey too. All marks share one 18px box, so
// a state that changes moves nothing.
// A state is said by these two and by nothing else: never by the edge of a card or a row.
import {
  Check,
  CheckCheck,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleEllipsis,
  CircleSlash,
  Clock,
  ClockAlert,
  CornerUpRight,
  GitMerge,
  GitPullRequestArrow,
  KeyRound,
  LoaderCircle,
  MessageCircleQuestionMark,
  MessageSquare,
  MonitorOff,
  Moon,
  Square,
  TriangleAlert,
  Upload,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { lookOf, wordOf, type AnyState, type Standing } from '../../shared/workState.ts'
import { GIVES, GIVES_WORDS, isLong } from './layout/give.ts'
import { TONE } from './tone.ts'

const GLYPH: Record<string, LucideIcon> = {
  ClockAlert,
  Check,
  CheckCheck,
  Circle,
  CircleDashed,
  CircleDot,
  CircleEllipsis,
  CircleSlash,
  Clock,
  CornerUpRight,
  GitMerge,
  GitPullRequestArrow,
  KeyRound,
  MessageCircleQuestion: MessageCircleQuestionMark,
  MessageSquare,
  MonitorOff,
  Moon,
  Square,
  TriangleAlert,
  Upload,
  Users,
}

/** A state's mark as an icon component, for the older parts that take one. */
export const stateIcon = (s: AnyState): LucideIcon => {
  const { mark } = lookOf(s)
  return mark.shape === 'ring'
    ? LoaderCircle
    : mark.shape === 'triangle'
      ? TriangleAlert
      : mark.shape === 'disc'
        ? CircleCheck
        : GLYPH[mark.glyph]
}

/** The colour of a state's words. */
export const stateText = (s: AnyState) => {
  const { tone } = lookOf(s)
  return tone === 'idle' ? 'text-fg-2' : TONE[tone].text
}

function Shape({ state }: { state: AnyState }) {
  const { mark } = lookOf(state)
  if (mark.shape === 'ring')
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="8" cy="8" r="6" strokeOpacity=".28" />
        <path d="M8 2a6 6 0 0 1 6 6" />
      </svg>
    )
  if (mark.shape === 'triangle')
    return (
      <svg viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M10.3 4 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path className="mark-cut" d="M12 9.5v4M12 17.2h.01" strokeWidth="2.4" />
      </svg>
    )
  if (mark.shape === 'disc')
    return (
      <svg viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" fill="currentColor" />
        <path className="mark-cut" d="m7.5 12.5 3 3 6-6.5" strokeWidth="2.6" />
      </svg>
    )
  const Glyph = GLYPH[mark.glyph]
  return <Glyph strokeWidth={mark.shape === 'tile' ? 2.6 : 2} />
}

export function StateMark({
  state,
  label,
  n,
  className = '',
}: {
  state: AnyState
  label?: string
  n?: number // a number in the shape's place, on a tile of the state's colour (the worktree it is worked in)
  className?: string
}) {
  const { mark, tone } = lookOf(state)
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-shape={n === undefined ? mark.shape : 'tile'}
      data-tone={tone}
      data-state={state}
      className={`mark ${className}`}
    >
      {n === undefined ? <Shape state={state} /> : <b className="mark-n">{n}</b>}
    </span>
  )
}

/** The state on a pill. `at` carries what "Waiting" waits for (its note, a count or a reason, is a row's to say). */
export function StateChip({ at, className = '' }: { at: AnyState | Standing; className?: string }) {
  const s: Standing = typeof at === 'string' ? { state: at } : at,
    word = wordOf(s),
    long = isLong(word)
  return (
    <span data-tone={lookOf(s.state).tone} className={`state-chip ${long ? GIVES : ''} ${className}`}>
      <StateMark state={s.state} />
      <span className={`state-chip-word ${long ? GIVES_WORDS : ''}`}>{word}</span>
    </span>
  )
}
