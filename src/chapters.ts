import type { Activity } from './lib.ts'

export type Chapter = { key: string; head?: Activity; items: Activity[]; end?: string; outcome?: Activity }
/** Runs as chapters: each 'section' entry opens one; anything before the first belongs to an untitled one. */
export function chaptersOf(feed: Activity[]): Chapter[] {
  const out: Chapter[] = []
  for (const a of feed) {
    // entries before the first heading (logs older than chapters) become an "Earlier" chapter
    if (a.kind === 'section' || !out.length)
      out.push({
        key: a.kind === 'section' ? `${a.at}|${a.text}` : 'start',
        head: a.kind === 'section' ? a : { at: a.at, kind: 'section', text: 'Earlier' },
        items: [],
      })
    const ch = out.at(-1)!
    if (a.kind === 'section') continue
    // the agent's last message, shortened, then its result in full: show it once, in full
    const prev = ch.items.at(-1)
    if (
      a.kind === 'result' &&
      prev?.kind === 'text' &&
      a.text.replace(/\s+/g, ' ').startsWith(prev.text.replace(/\s+/g, ' ').replace(/…$/, '').slice(0, 120))
    )
      ch.items.pop()
    ch.items.push(a)
    ch.end = a.at
    if (a.kind === 'result' || a.kind === 'error') ch.outcome = a
  }
  return out
}

/**
 * A run's last message comes twice: as what it says, then as its result (same words, with the cost). The result stays;
 * the copy before it goes.
 */
export function once(feed: Activity[]): Activity[] {
  const results = new Set(feed.filter((a) => a.kind === 'result').map((a) => a.text.trim()))
  // the same hand-over said again (feeds written before the server said it once): shown the first time
  const handed = new Set<string>()
  const again = (a: Activity) => {
    if (a.kind !== 'event' || !a.text.startsWith('Handed over to ')) return false
    if (handed.has(a.text)) return true
    handed.add(a.text)
    return false
  }
  return feed.filter((a) => !again(a) && (a.kind !== 'text' || !results.has(a.text.trim())))
}
/** How long the agent worked across these lines: the time between them, without the stretches nothing happened in.
 *  A step may run long (two hours at most is believed); a note is followed by more within minutes or the work had
 *  stopped. Notes days apart once read "Worked 324h 53m". `until`: when the next thing was said, or now. */
export function workedMs(items: Pick<Activity, 'at' | 'kind'>[], until?: number): number {
  let ms = 0
  for (let i = 0; i < items.length; i++) {
    const next = i + 1 < items.length ? Date.parse(items[i + 1].at) : until
    if (next === undefined) break
    const gap = next - Date.parse(items[i].at)
    if (gap > 0 && gap <= (items[i].kind === 'tool' ? 2 * 3_600_000 : 5 * 60_000)) ms += gap
  }
  return ms
}
/** A handover the server sent an agent on another's behalf: not your words, though it travels the same way. */
export const HANDOVER = /^Hand(?:ed )?over from (?:the agent on )?(.+?)(?::|\s\(|$)/
/** An agent's message cut at its HANDOVER lines (server exec.ts handoversIn: the brief runs until a blank line), so
 *  each hand-over shows as its card and the prose around it as prose. */
export function handoverSplit(text: string): ({ prose: string } | { id: string; brief: string })[] {
  const out: ({ prose: string } | { id: string; brief: string })[] = [],
    lines = text.split('\n')
  let prose: string[] = []
  const flush = () => {
    const t = prose.join('\n').trim()
    if (t) out.push({ prose: t })
    prose = []
  }
  for (let i = 0; i < lines.length; i++) {
    const m = /^[\s>*`-]*HANDOVER ([A-Z][A-Z0-9]*-\d+):\s*(.*)$/.exec(lines[i])
    if (!m) {
      prose.push(lines[i])
      continue
    }
    flush()
    const brief = [m[2].replace(/^[`*\s]+|[`*\s]+$/g, '')]
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^\W*HANDOVER /.test(lines[i + 1])) brief.push(lines[++i])
    out.push({ id: m[1], brief: brief.join('\n').trim() })
  }
  flush()
  return out
}

/** A turn that only says it is still waiting on its helpers ("Waiting on 3 agents.", "Still waiting."): Claude answers
 *  every helper's report with one, and a stack run's feed filled with them. */
const WAIT = /^(still )?waiting\b[^\n]{0,100}$|^nothing (new )?to report\b[^\n]{0,80}$/i
/** Consecutive waiting turns fold into one: only the newest stays, and the steps between them join one "Worked" line. */
export function quietWaits(feed: Activity[]): Activity[] {
  const drop = new Set<number>()
  let last = -1 // the previous waiting turn, while nothing that matters came after it
  feed.forEach((a, i) => {
    if (a.kind === 'text' && WAIT.test(a.text.trim())) {
      if (last >= 0) drop.add(last)
      last = i
    } else if (
      a.kind === 'text' ||
      a.kind === 'result' ||
      a.kind === 'you' ||
      a.kind === 'error' ||
      a.kind === 'section'
    )
      last = -1
  })
  return drop.size ? feed.filter((_, i) => !drop.has(i)) : feed
}
