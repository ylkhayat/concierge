// Intent and Understanding as one pair beside the Board: Intent as talking points (each a short line), Understanding as
// its sections, each point pointing to the section(s) that explain it. Pure: the pairing is found from what the two
// share (files, identifiers, the uncommon words), and a point with no clear match points nowhere (never a guess).
import type { Intent, Understanding } from '../../../server/card.ts'

export type TalkingPoint = { id: string; n: number; head: string; line: string; full: string }
export type Section = { id: string; head: string; text: string; file?: string; lines?: string; example?: string }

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

/** Understanding's sections: what changes for people, each step of how, what to check, what is not covered. */
export function sectionsOf(c: Understanding): Section[] {
  const out: Section[] = []
  c.points.forEach((p, i) => { if (p.text?.trim()) out.push({ id: `point:${i}`, head: p.label || (i === 0 ? 'For people' : 'How'), text: p.text.trim(), ...(p.file && { file: p.file }), ...(p.lines && { lines: p.lines }), ...(p.example && { example: p.example }) }) })
  if (c.before?.trim()) out.push({ id: 'before', head: 'Before', text: c.before.trim() })
  if (c.check?.trim()) out.push({ id: 'check', head: 'Check', text: c.check.trim() })
  c.edges.forEach((x, i) => { if (x.trim()) out.push({ id: `edge:${i}`, head: 'Not covered', text: x.trim() }) })
  return out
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
  const st = sections.map((s) => ({ s, t: termsOf(`${s.head} ${s.text} ${s.file ?? ''} ${s.example ?? ''}`) }))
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
