// The Plans list: the plans in groups, one per repository their work is for, and each plan's standing in a line:
// what of it is published (in its tracker) and whether its work has started. Pure.
import type { Summary } from './shared.tsx'

export type Row = { x: Summary; under: boolean }
/** Groups in the order their first plan comes; the plans with no repository last. An initiative's projects stay under it. */
export function byRepo(rows: Row[]): { repo?: string; rows: Row[] }[] {
  const out: { repo?: string; rows: Row[] }[] = []
  let last: { repo?: string; rows: Row[] } | undefined
  for (const r of rows) {
    const g =
      r.under && last ? last : (out.find((o) => o.repo === r.x.repo) ?? out[out.push({ repo: r.x.repo, rows: [] }) - 1])
    g.rows.push(r)
    last = g
  }
  return [...out.filter((g) => g.repo), ...out.filter((g) => !g.repo)]
}

export type Stand = { text: string; tone: 'idle' | 'run' | 'ok' }
/** Published or not, then started or not. */
export function standOf(x: Summary): { published: Stand; started: Stand; draft?: number } {
  const where = x.standing?.from === 'github' ? 'on GitHub' : 'in Linear'
  const published: Stand = !x.made
    ? { text: 'Local only', tone: 'idle' }
    : x.made >= x.count
      ? { text: `Published ${where}`, tone: 'ok' }
      : { text: `${x.made} of ${x.count} ${where}`, tone: 'run' }
  const s = x.standing
  const started: Stand =
    !s || !s.total || s.state === 'draft' || s.state === 'todo'
      ? { text: 'Not started', tone: 'idle' }
      : s.state === 'done'
        ? { text: 'Done', tone: 'ok' }
        : { text: `Started · ${s.done} of ${s.total} done`, tone: 'run' }
  return { published, started, ...(x.draft && { draft: x.draft }) }
}
