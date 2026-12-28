// A review's findings as the review wrote them: how each is read (its severity, its headline, the rest of its words),
// and how many there are to post. One reading for the page that lists them and the server that counts them
// (server/crit.ts, server/signals.ts), so the two never part.
export type Sev = 'blocker' | 'high' | 'medium' | 'low' | 'note'

const SEV: [RegExp, Sev][] = [
  [/^(?:blocker|blocking|critical)\b/i, 'blocker'],
  [/^(?:high|major)\b/i, 'high'],
  [/^(?:medium|moderate)\b/i, 'medium'],
  [/^(?:low|minor)\b/i, 'low'],
  [/^(?:nit|note|question|info)\b/i, 'note'],
]
const sevOf = (word: string) => SEV.find(([re]) => re.test(word))?.[1]

/** A finding's severity (its first word, or a badge before it), headline and the rest of its words. */
export function readFinding(body: string): { sev: Sev; title: string; rest: string } {
  const badges: string[] = []
  const text = body
    .trim()
    .replace(/^(?:!\[[^\]]*\]\([^)]*\)\s*)+/, (m) => {
      for (const b of m.matchAll(/!\[([^\]]*)\]/g)) badges.push(b[1])
      return ''
    })
    .trim()
  const nl = text.indexOf('\n')
  const first = (nl < 0 ? text : text.slice(0, nl))
    .replace(/^#+\s*/, '')
    .replace(/^\*\*(.*)\*\*$/, '$1')
    .replace(/\*\*/g, '')
    .trim()
  const sev = badges.map(sevOf).find(Boolean) ?? sevOf(first) ?? 'note'
  const title = first
    .replace(/^[A-Za-z]+\s*(?:—|–|-|:)\s*/, (m) => (sevOf(m) ? '' : m))
    .replace(/`/g, '')
    .trim()
  return { sev, title: title || first, rest: nl < 0 ? '' : text.slice(nl + 1).trim() }
}

/** What stops the change from being merged as it is. */
export const isBlocking = (sev: Sev) => sev === 'blocker' || sev === 'high'

/** What posting the review would send: the findings you kept, how many of them block, and the ones you left out. */
export type FindingCounts = { toPost: number; blocking: number; dropped: number }
export function countFindings(list: readonly { body: string; dropped: boolean }[]): FindingCounts {
  const n: FindingCounts = { toPost: 0, blocking: 0, dropped: 0 }
  for (const f of list) {
    if (f.dropped) n.dropped++
    else {
      n.toPost++
      if (isBlocking(readFinding(f.body).sev)) n.blocking++
    }
  }
  return n
}
