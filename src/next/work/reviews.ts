// The review threads in the Board's lane (Next.tsx, "Reviews"): one row each, what the concern is in one whole sentence,
// the most urgent first when they do not all fit. And which of them a way forward settles, when its steps say. Pure and
// tested (reviews.test.ts).
import { gistOf, prose, severityOf, wrongOf, type Severity } from './brief.ts'

/** The concern in one sentence: the reviewer's first whole sentence of at most `most` words (what is wrong, said by them),
 *  else their first clause (gistOf). Never the card's cut title. */
export function summaryOf(said: string, most = 14): string {
  const gist = gistOf(said)
  const ss =
    (wrongOf(said, { gist }) || prose(severityOf(said).rest))
      .match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g)
      ?.map((x) => x.trim())
      .filter((x) => x.length > 1) ?? []
  const fit = ss.find((x) => x.split(/\s+/).length <= most)
  return fit ?? gistOf(said, most)
}

const URGENT: Record<Severity, number> = { blocker: 0, high: 1, medium: 2, low: 3, nit: 4 }
const STATE: Record<string, number> = { reopened: 0, open: 1, marked: 2 }
type Row = { key: string; sev?: string; state?: string }
/** The rows that fit in `room`, in their own order; the least urgent (severity, then state, then the latest) fold away. */
export function foldOf<T extends Row>(rows: T[], room: number): { shown: T[]; folded: number } {
  if (rows.length <= room) return { shown: rows, folded: 0 }
  const keep = new Set(
    rows
      .map((r, i) => ({ r, i, u: (URGENT[r.sev as Severity] ?? 2) * 10 + (STATE[r.state ?? ''] ?? 3) }))
      .sort((a, b) => a.u - b.u || a.i - b.i)
      .slice(0, Math.max(0, room))
      .map((x) => x.r.key),
  )
  const shown = rows.filter((r) => keep.has(r.key))
  return { shown, folded: rows.length - shown.length }
}

/** Which threads a way forward settles, when its steps say: "all/every … thread/comment/review" is all of them; else the
 *  threads whose file a step names. Undefined when it says nothing about them. */
export function settlesOf(steps: { text: string }[], threads: { key: string; path?: string }[]): string[] | undefined {
  const text = steps.map((s) => s.text).join(' ')
  if (!threads.length) return undefined
  if (
    /\b(all|every|each|the)\s+(\w+\s+)?(review\s+)?(threads?|comments?|review(er)?s?'?\s+(points|asks))\b/i.test(text)
  )
    return threads.map((t) => t.key)
  const hit = threads.filter((t) => {
    const f = t.path?.split('/').pop()
    return f && text.includes(f)
  })
  return hit.length ? hit.map((t) => t.key) : undefined
}
