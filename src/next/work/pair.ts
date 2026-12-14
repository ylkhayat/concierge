// Intent and Understanding as one pair beside the Board: Intent as talking points (each a short line), Understanding as
// its sections, each point pointing to the section(s) that explain it. Pure: the pairing is found from what the two
// share (files, identifiers, the uncommon words), and a point with no clear match points nowhere (never a guess).
import type { Intent, Understanding } from '../../../server/card.ts'

export type TalkingPoint = { id: string; n: number; head: string; line: string; full: string }
export type Section = { id: string; head: string; kind: string; subject: string; text: string; file?: string; lines?: string; example?: string }

/** A sentence's first clause, at most ~90 characters, cut at a word. */
export function clauseOf(s: string, most = 90): string {
  const t = s.replace(/\s+/g, ' ').trim()
  const c = t.split(/(?<=[.;!?])\s|\s[—–]\s|:\s/)[0].replace(/[.;:]$/, '')
  return c.length <= most ? c : `${c.slice(0, most).replace(/\s+\S*$/, '')}…`
}

/** Intent's talking points: what was wrong, what was decided, what was set aside, within what, what is open. */
export function talkingPoints(c: Intent): TalkingPoint[] {
  const out: Omit<TalkingPoint, 'n'>[] = []
  const add = (id: string, head: string, full: string | undefined, line?: string) => { if (full?.trim()) out.push({ id, head, line: clauseOf(line?.trim() || full), full: full.trim() }) }
  add('problem', 'Wrong', c.problem)
  add('chosen', 'Decided', [c.chosen.label, c.chosen.why].filter(Boolean).join('. '), c.chosen.label || c.chosen.why)
  c.setAside.forEach((x, i) => add(`aside:${i}`, 'Not', `${x.label}: ${x.why}`, x.label))
  add('within', 'Within', c.within)
  c.open?.forEach((x, i) => add(`open:${i}`, 'Open', x))
  c.watch.forEach((x, i) => add(`watch:${i}`, 'Watch', x))
  return out.map((p, i) => ({ ...p, n: i + 1 }))
}

const VERB = /^(is|are|was|were|be|been|has|have|had|does|do|did|can|could|will|would|should|must|may|now|still|no|not|gets?|reads?|skips?|keeps?|stops?|checks?|calls?|runs?|uses?|adds?|sets?|returns?|shows?|sends?|saves?|takes?|makes?|moves?|goes|writes?|counts?|pauses?|refuses?|bills?|marks?|lets?|stays?|holds?|loads?|answers?|tells?|asks?|says?|only|clicks?|opens?|closes?|pays?|joins?|leaves|signs?|logs?|sees|finds?|turns?|changes|starts?|ends?|waits?|fails?|passes|links?|picks?|removes?|deletes?|creates?|updates?|renders?|fetches|handles?|applies|emails?|notifies|becomes?|needs?|wants?)$/i
/** What a section is about, in two to four words: its step's own name, else the file or identifier it names first, else its
 *  first noun phrase (the words before its verb). Never the kind ("How"), which says nothing. */
export function subjectOf(text: string, file?: string, label?: string): string {
  if (label && !/^(how|for people|before|check|not covered)$/i.test(label.trim())) {
    if (label.trim().split(/\s+/).length <= 4) return label.trim()
    return subjectOf(label, undefined) // a step named in a sentence ("Admin clicks Pause on a member"): its subject
  }
  const named = text.match(/`([^`]+)`/)?.[1] ?? text.match(/\b[\w-]+\.(?:py|ts|tsx|js|jsx|rb|go|rs|java|json|sql|css|md)\b/)?.[0]
  if (named) return named.split('/').pop()!.replace(/\(\)$/, '')
  if (file) return file.split('/').pop()!
  const words = clauseOf(text.replace(/[`*_]/g, ''), 200).replace(/^(the|a|an|this|that|it|its|now|when|if)\s+/i, '').split(/\s+/)
  const cut = words.findIndex((w, i) => i > 0 && VERB.test(w.replace(/[^\w]/g, '')))
  let n = cut > 0 ? cut : words.length
  if (n > 4) { const pre = words.findIndex((w, i) => i > 0 && /^(on|of|in|for|to|with|at|from|by|when|if)$/i.test(w)); n = pre > 0 && pre <= 4 ? pre : 4 } // too long: up to its first preposition
  const out = words.slice(0, n).join(' ').replace(/[,.;:]+$/, '')
  return out ? out[0].toUpperCase() + out.slice(1) : ''
}

/** Understanding's sections: what changes for people, each step of how, what to check, what is not covered. Each says its
 *  kind and its subject; no two subjects read the same (the file is added, then the place in the list). */
export function sectionsOf(c: Understanding): Section[] {
  const out: Omit<Section, 'head' | 'subject'>[] = [], subs: string[] = []
  const add = (x: Omit<Section, 'head' | 'subject'>, label?: string) => { out.push(x); subs.push(subjectOf(x.text, x.file, label)) }
  c.points.forEach((p, i) => { if (p.text?.trim()) add({ id: `point:${i}`, kind: i === 0 && !p.label ? 'For people' : 'How', text: p.text.trim(), ...(p.file && { file: p.file }), ...(p.lines && { lines: p.lines }), ...(p.example && { example: p.example }) }, p.label) })
  if (c.before?.trim()) add({ id: 'before', kind: 'Before', text: c.before.trim() })
  if (c.check?.trim()) add({ id: 'check', kind: 'Check', text: c.check.trim() })
  c.edges.forEach((x, i) => { if (x.trim()) add({ id: `edge:${i}`, kind: 'Not covered', text: x.trim() }) })
  const same = (i: number) => subs.filter((s) => s.toLowerCase() === subs[i].toLowerCase()).length > 1
  const withFile = subs.map((s, i) => (same(i) && out[i].file && !s.includes(out[i].file!.split('/').pop()!) ? `${s} · ${out[i].file!.split('/').pop()}` : s))
  return out.map((x, i) => {
    let subject = withFile[i] || x.kind
    if (withFile.filter((s) => s.toLowerCase() === subject.toLowerCase()).length > 1) subject = `${subject} ${withFile.slice(0, i + 1).filter((s) => s.toLowerCase() === subject.toLowerCase()).length}`
    return { ...x, subject, head: subject }
  })
}

const STOP = new Set('about above after again against their there these those which while would could should still being other every where when what with without from into only than that this they them then have has had were was will your yours also just more most some such very each over under between because before'.split(' '))
/** What a text says that another could share: identifiers and file names (weight 3), uncommon words by their stem (1). */
export function termsOf(s: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const id of s.match(/[A-Za-z_][\w]*(?:[./][\w-]+)+|\b\w*_\w+\b|\b[a-z]+[A-Z]\w*\b/g) ?? []) {
    const k = id.toLowerCase(); m.set(k, 3)
    const base = k.split('/').pop()!.replace(/\.\w+$/, ''); if (base.length >= 4) m.set(base, 3)
  }
  for (const w of s.toLowerCase().match(/\b[a-z]{2,}-[a-z]{2,}\b/g) ?? []) m.set(w, 2) // a compound (add-ons, sign-in) says a lot
  for (const w of s.toLowerCase().match(/[a-z]{5,}/g) ?? []) { if (STOP.has(w)) continue; const st = w.slice(0, 6); if (!m.has(st)) m.set(st, 1) }
  return m
}

/** Which sections explain each point: those sharing enough with it (2 or more, and near the best), at most two. Also the
 *  other way: which points each section answers. */
export function pairUp(points: TalkingPoint[], sections: Section[]): { to: Map<string, string[]>; from: Map<string, number[]> } {
  const st = sections.map((s) => ({ s, t: termsOf(`${s.subject} ${s.text} ${s.file ?? ''} ${s.example ?? ''}`) }))
  const to = new Map<string, string[]>(), from = new Map<string, number[]>()
  for (const p of points) {
    const pt = termsOf(p.full)
    const scored = st.map(({ s, t }) => ({ s, n: [...pt].reduce((a, [k, w]) => a + (t.has(k) ? Math.min(w, t.get(k)!) : 0), 0) })).filter((x) => x.n >= 2)
    if (!scored.length) continue
    const best = Math.max(...scored.map((x) => x.n))
    const hit = scored.filter((x) => x.n >= best * 0.6).sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.s).sort((a, b) => sections.indexOf(a) - sections.indexOf(b)).map((s) => s.id)
    to.set(p.id, hit)
    for (const id of hit) from.set(id, [...(from.get(id) ?? []), p.n])
  }
  return { to, from }
}
