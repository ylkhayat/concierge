// The ways forward, kept calm at any count (Next.tsx). A way's steps are said by kind, each kind once with how many
// ("agent ×3 · job ×2 · publish"): nine steps read as four chips, never as nine. The ways are one row: the one in
// front (the one running, else the one you brought forward, else the recommended one) first, the rest in the order
// they were offered; what the row has no room for is one menu away, and choosing one there brings it to the front.
import type { Go, Move } from '../../../server/moves.ts'

type Act = Move['act']
type State = Go['steps'][number]['state']
export type StepGroup = {
  act: Act
  /** the steps of this kind, by their place in the way */
  at: number[]
  /** while a go runs: how many of them are done, and the group's state (failed over running over done) */
  done: number
  state?: 'failed' | 'running' | 'done'
}

const RUNNING = new Set<State | undefined>(['running', 'started', 'sent'])
/** The steps by kind, in the order each kind first appears. A decision stays its own chip: it is a question to open. */
export function stepGroups(steps: Pick<Move, 'act'>[], go?: Pick<Go, 'steps'>): StepGroup[] {
  const out: StepGroup[] = []
  steps.forEach((m, i) => {
    const st = go?.steps.find((x) => x.i === i)?.state
    let g = m.act === 'decide' ? undefined : out.find((x) => x.act === m.act)
    if (!g) out.push((g = { act: m.act, at: [], done: 0 }))
    g.at.push(i)
    if (st === 'done') g.done++
    if (st === 'failed') g.state = 'failed'
    else if (RUNNING.has(st) && g.state !== 'failed') g.state = 'running'
  })
  for (const g of out) if (!g.state && go && g.done === g.at.length) g.state = 'done'
  return out
}

/** A way's steps in a few words, for a menu's second line: "agent ×3 · job ×2 · publish". */
export const stepsSay = (steps: Pick<Move, 'act'>[], label: (a: Act) => string) =>
  stepGroups(steps)
    .map((g) => `${label(g.act)}${g.at.length > 1 ? ` ×${g.at.length}` : ''}`)
    .join(' · ')

/** The ways in the order the row shows them: the one in front first, the others as they were offered. */
export function waysOrder<T extends { title: string; recommended?: boolean }>(
  ways: T[],
  front?: string,
  running?: string,
): T[] {
  const first =
    ways.find((w) => w.title === running) ??
    ways.find((w) => w.title === front) ??
    ways.find((w) => w.recommended) ??
    ways[0]
  return first ? [first, ...ways.filter((w) => w !== first)] : []
}
