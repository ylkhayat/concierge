// A review thread read as a brief (Board.tsx's thread cards and their focused view): its severity, its gist as a whole
// phrase, what is wrong in a sentence or two, and what would settle it. Only from what the page already has: the first
// comment, our drafted reply, the fix's commit subject. No model call. Pure and tested (brief.test.ts).

export type Severity = 'blocker' | 'high' | 'medium' | 'low' | 'nit'
const SEV: Record<string, Severity> = {
  blocker: 'blocker',
  critical: 'blocker',
  high: 'high',
  major: 'high',
  medium: 'medium',
  moderate: 'medium',
  low: 'low',
  minor: 'low',
  nit: 'nit',
  nitpick: 'nit',
}

/** A severity word at the very start ("MEDIUM Separate…", "**High**: …", "[nit] …", "P1 …"), and the rest without it. */
export function severityOf(said: string): { sev?: Severity; rest: string } {
  const m =
    /^\s*(?:[*_[(]{0,2})\s*(blocker|critical|high|major|medium|moderate|low|minor|nit|nitpick)\s*(?:[*_\])]{0,2})\s*(?:[:\-–—]\s*)?/i.exec(
      said,
    )
  if (m && (m[0].trim() !== m[1] || /^[A-Z]+$/.test(m[1]) || /[:\-–—\])]/.test(m[0])))
    return { sev: SEV[m[1].toLowerCase()], rest: said.slice(m[0].length) }
  const p = /^\s*\(?P([0-3])\)?\s*[:\-–—]?\s+/.exec(said)
  if (p) return { sev: (['blocker', 'high', 'medium', 'low'] as const)[+p[1]], rest: said.slice(p[0].length) }
  return { rest: said }
}

/** Prose only: no code blocks, quoted lines, inline code marks, links' targets, markdown marks. */
export function prose(s: string): string {
  return s
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/^\s*>.*$/gm, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
const sentences = (s: string) =>
  (s.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) ?? []).map((x) => x.trim()).filter((x) => x.length > 1)

/** The gist: the first clause, whole, up to about eight words, cut only at a word and never on a little word. */
export function gistOf(said: string, most = 8): string {
  const p = prose(severityOf(said).rest)
  const parts = p
    .split(/[.;?!](?=\s|$)|:\s|\s[-–—]\s/)
    .map((x) => x.trim())
    .filter(Boolean)
  // a label before a colon ("Small follow-on: name this rate…") says nothing on its own: the clause after it does
  const c = (
    parts[0]?.split(/\s+/).length < 4 && parts[1] && /^[^.;?!]{1,40}:\s/.test(p) ? parts[1] : (parts[0] ?? '')
  ).replace(/,$/, '')
  const w = c.split(/\s+/).filter(Boolean)
  const cut = w.length > most ? w.slice(0, most) : w
  while (
    cut.length > 3 &&
    /^(on|in|at|for|to|of|with|and|or|but|by|from|the|a|an|is|are|was|were|this|that|its|their|not|should|would|could|can|will|about|into|over|than|so|as|if|when)$/i.test(
      cut.at(-1)!,
    )
  )
    cut.pop()
  const g = cut.join(' ').replace(/[,(]$/, '') + (cut.length < w.length ? '…' : '')
  return g.charAt(0).toUpperCase() + g.slice(1)
}

/** What is wrong: the reviewer's point in its first one or two sentences, whole. */
export function wrongOf(said: string, o: { gist?: string; need?: string } = {}): string {
  // what the title and "What it needs" already say is not said again: a label before a colon, the sentence that asks
  const g = o.gist?.replace(/…$/, '').toLowerCase()
  let ss = sentences(prose(severityOf(said).rest)).filter((x) => x !== o.need)
  if (g && ss[0]?.toLowerCase().startsWith(g) && /^[^:]{1,60}:\s+\S/.test(ss[0].slice(g.length - 1))) {
    const r = ss[0].slice(ss[0].indexOf(':') + 1).trim()
    ss = [r.charAt(0).toUpperCase() + r.slice(1), ...ss.slice(1)]
  }
  if (!ss.length) return ''
  const two = ss.slice(0, 2).join(' ')
  return two.length > 260 ? ss[0] : two
}

/** What would settle it, from the first source that says: the reviewer's suggestion, a sentence of theirs that asks for a
 *  change, our drafted reply, the fix's commit. Undefined when none does. */
export function needsOf(
  said: string,
  o: { draft?: string; fix?: string } = {},
): { text: string; from: 'suggestion' | 'reviewer' | 'draft' | 'fix' } | undefined {
  if (/```suggestion\b/.test(said)) return { text: 'Use the suggested lines', from: 'suggestion' }
  const ask = sentences(prose(severityOf(said).rest)).find((s) =>
    /\b(should|must|instead|consider|rename|add|remove|use|move|drop|keep only|split|extract|avoid|replace)\b/i.test(s),
  )
  if (ask) return { text: ask, from: 'reviewer' }
  const d = o.draft && sentences(prose(o.draft))[0]
  if (d) return { text: d, from: 'draft' }
  if (o.fix) return { text: o.fix, from: 'fix' }
  return undefined
}

/** "3 rounds": every turn the thread took (asked, each reply either way, a fix marked or published). */
export const roundsOf = (updates: { kind: string }[]) => Math.max(1, updates.filter((u) => u.kind !== 'drafted').length)
