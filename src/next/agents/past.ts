// Earlier, by piece of work: a pull request or a ticket that was run ten times is one row (its latest run), which
// says how many runs it had and what they cost together. A guide's answers stay one row each: each is its own question.
import type { Past } from '../../../server/agentHistory.ts'

export type PastWork = { latest: Past; runs: Past[]; costUsd?: number }

/** The runs (newest first, as the server lists them) as one entry per piece of work, in the order of each one's latest. */
export function byWork(list: readonly Past[]): PastWork[] {
  const at = new Map<string, PastWork>()
  for (const p of list) {
    const k = p.kind === 'guide' ? p.key : `${p.kind}:${p.id}`
    const w = at.get(k)
    if (!w) at.set(k, { latest: p, runs: [p], costUsd: p.costUsd })
    else {
      w.runs.push(p)
      if (p.costUsd != null) w.costUsd = (w.costUsd ?? 0) + p.costUsd
    }
  }
  return [...at.values()]
}
