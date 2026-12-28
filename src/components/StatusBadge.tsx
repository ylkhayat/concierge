// Where a pull request stands, for the parts that take a label, an icon or a colour of their own (a header's pill, a
// stack's rows, the phone's cells). All of it is the table's (shared/workState.ts, drawn by design/StateMark.tsx).
import type { LucideIcon } from 'lucide-react'
import { lookOf, stateOfPr, wordOf, type AnyState, type PrFacts, type WorkTone } from '../../shared/workState.ts'
import { StateChip, stateIcon, StateMark, stateText } from '../design/StateMark.tsx'
import { Tip } from '../design/Tip.tsx'
import { TONE } from '../design/tone.ts'

type Meta = {
  state: AnyState
  label: string
  icon: LucideIcon
  kind: WorkTone
  tone: string // its words' colour, as a class
  dot: string // its colour as a fill, as a class
  spin: boolean
}

export const statusMeta = (p: PrFacts): Meta => {
  const at = stateOfPr(p),
    { tone, mark } = lookOf(at.state)
  return {
    state: at.state,
    label: wordOf(at),
    icon: stateIcon(at.state),
    kind: tone,
    tone: stateText(at.state),
    dot: TONE[tone].dot,
    spin: mark.shape === 'ring',
  }
}

/** The state on a chip; `compact`: the mark alone, in a row that already says the rest. Its word is its name to a
 *  screen reader and shows on hover (not a stop for the keyboard: a list would have one per row). */
export function StatusBadge({ pr, compact }: { pr: PrFacts; compact?: boolean }) {
  const at = stateOfPr(pr),
    label = wordOf(at)
  return compact ? (
    <Tip text={label} labels>
      <StateMark state={at.state} label={label} />
    </Tip>
  ) : (
    <StateChip at={at} />
  )
}
