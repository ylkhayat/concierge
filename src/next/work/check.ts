// What to check first on a pull request you review: the review's findings, the gravest first, each cut to one line with
// where it is. No new reading by an agent: the findings are the ones the review already wrote (each starts with its
// severity, "**MEDIUM — the headline**"); a finding with no severity counts as a note.
export type Found = { id: string; path?: string; line?: number; end?: number; body: string; dropped: boolean }
export type Sev = 'blocker' | 'high' | 'medium' | 'low' | 'note'
export type CheckItem = Found & { sev: Sev; title: string; rest: string; where: string }

const RANK: Record<Sev, number> = { blocker: 0, high: 1, medium: 2, low: 3, note: 4 }
const SEV: [RegExp, Sev][] = [
  [/^(?:blocker|blocking|critical)\b/i, 'blocker'],
  [/^(?:high|major)\b/i, 'high'],
  [/^(?:medium|moderate)\b/i, 'medium'],
  [/^(?:low|minor)\b/i, 'low'],
  [/^(?:nit|note|question|info)\b/i, 'note'],
]

/** A finding's severity, headline and the rest of its words. */
export function readFinding(body: string): { sev: Sev; title: string; rest: string } {
  const text = body.trim(),
    nl = text.indexOf('\n')
  const first = (nl < 0 ? text : text.slice(0, nl))
    .replace(/^#+\s*/, '')
    .replace(/^\*\*(.*)\*\*$/, '$1')
    .replace(/\*\*/g, '')
    .trim()
  const sev = SEV.find(([re]) => re.test(first))?.[1] ?? 'note'
  const title = first
    .replace(/^[A-Za-z]+\s*(?:—|–|-|:)\s*/, (m) => (SEV.some(([re]) => re.test(m)) ? '' : m))
    .replace(/`/g, '')
    .trim()
  return { sev, title: title || first, rest: nl < 0 ? '' : text.slice(nl + 1).trim() }
}
const whereOf = (f: Found) => (f.path ? `${f.path.split('/').pop()}${f.line ? `:${f.line}` : ''}` : 'The whole PR')

/** The findings to check, the gravest first (kept ones before dropped ones; the review's own order within a severity). */
export function toCheck(findings: Found[]): CheckItem[] {
  return findings
    .map((f, i) => ({ ...f, ...readFinding(f.body), where: whereOf(f), i }))
    .sort((a, b) => Number(a.dropped) - Number(b.dropped) || RANK[a.sev] - RANK[b.sev] || a.i - b.i)
    .map(({ i: _i, ...f }) => f)
}

/** The finding the detail pane shows: the one chosen while it is still listed, else the first kept one, else the first. */
export const pickFinding = (list: CheckItem[], chosen?: string): CheckItem | undefined =>
  list.find((f) => f.id === chosen) ?? list.find((f) => !f.dropped) ?? list[0]
