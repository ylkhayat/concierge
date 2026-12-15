// How plans relate to each other: one feeds the next, one needs another first, two run side by side, one replaces
// another. Kept on the plan that says it (Plan.ties); read from both ends, so the other plan knows too. The planner is
// told about them at every turn (plans.ts talkPlan): what a plan may assume, what it must wait for, what it must not
// redo. Pure: no state of its own.
import type { Plan } from './planOps.ts'

export const TIE_KINDS = ['feeds', 'needs', 'parallel', 'supersedes'] as const
export type TieKind = (typeof TIE_KINDS)[number]
export type Tie = { to: string; kind: TieKind }

/** A tie as each end reads it: the words from this plan to the other, and from the other back. */
const SAYS: Record<TieKind, { out: string; back: string }> = {
  feeds: { out: 'feeds into', back: 'is fed by' },
  needs: { out: 'depends on', back: 'is needed by' },
  parallel: { out: 'runs in parallel with', back: 'runs in parallel with' },
  supersedes: { out: 'supersedes', back: 'is superseded by' },
}

/** The ties as given, kept only when sound: a known kind, another plan that exists, each other plan once (the last said). */
export function cleanTies(id: string, ties: unknown, known: (id: string) => boolean): Tie[] {
  const by = new Map<string, Tie>()
  for (const t of Array.isArray(ties) ? ties : []) {
    const to = (t as Tie)?.to,
      kind = (t as Tie)?.kind
    if (typeof to !== 'string' || to === id || !known(to) || !TIE_KINDS.includes(kind)) continue
    by.set(to, { to, kind })
  }
  return [...by.values()].slice(0, 20)
}

export type Tied = { id: string; title: string; says: string; kind: TieKind; mine: boolean }

/** Every plan tied to this one, from either end: its own ties first, then the ones other plans say about it. */
export function tiedTo(
  p: Pick<Plan, 'id'> & { ties?: Tie[] },
  all: (Pick<Plan, 'id' | 'title'> & { ties?: Tie[] })[],
): Tied[] {
  const title = (id: string) => all.find((x) => x.id === id)?.title
  const own = (p.ties ?? [])
    .filter((t) => title(t.to) !== undefined)
    .map((t) => ({ id: t.to, title: title(t.to)!, says: SAYS[t.kind].out, kind: t.kind, mine: true }))
  const said = new Set(own.map((t) => t.id))
  const back = all
    .filter((x) => x.id !== p.id && !said.has(x.id))
    .flatMap((x) =>
      (x.ties ?? [])
        .filter((t) => t.to === p.id)
        .map((t) => ({ id: x.id, title: x.title, says: SAYS[t.kind].back, kind: t.kind, mine: false })),
    )
  return [...own, ...back]
}

/** What the planner is told about the plans around this one: each tie in a line, with what the other plan is for. */
export function tiesText(
  p: Pick<Plan, 'id' | 'title'> & { ties?: Tie[] },
  all: (Pick<Plan, 'id' | 'title' | 'brief'> & { ties?: Tie[]; prd?: { text?: string } })[],
): string {
  const tied = tiedTo(p, all)
  if (!tied.length) return ''
  const about = (id: string) => {
    const x = all.find((y) => y.id === id)
    return (x?.prd?.text?.trim() || x?.brief || '').replace(/\s+/g, ' ').slice(0, 500)
  }
  return `Other plans this one is tied to (plan within them: don't redo what another plan covers, don't assume what a plan it depends on has not agreed, and say so when this plan's map contradicts one):\n${tied
    .map((t) => `- This plan ${t.says} "${t.title}"${about(t.id) ? `: ${about(t.id)}` : ''}`)
    .join('\n')}`
}
