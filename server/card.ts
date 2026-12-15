// One card, one shape. A card was read from three places, by fallback: what an agent wrote (Brief.card), the card's
// picture (Brief.diagram), and the bold labels of its markdown (Brief.long). Here they become one structured card,
// once, where the card is read (routes/discussions.ts), so a page shows `card` and nothing else. What is stored keeps
// its shape: a machine still on the older code reads the same briefs as before.
// Pure, and without Node: the pages import it too (the lines' ids).
import type { Msg, Picture } from './sequence.ts'
import type { IntentCard, UnderstandingCard } from './next.ts'

type Why = { label: string; why: string }
type Fork = { kind: 'fork'; problem: string; chosen: Why; setAside: Why[]; open: string[] }
type Path = { kind: 'path'; before: string; after: string; steps: { label: string; file: string; detail: string }[] }

/** Intent, as a page reads it: an agent's card, and what only the quick card knows (decisions still open, the limits it was decided within). */
export type Intent = IntentCard & { open?: string[]; within?: string }
/** Understanding, as a page reads it: each point may name its step (`label`); how it was before, and the one thing to check. */
export type Understanding = Omit<UnderstandingCard, 'points'> & {
  points: (UnderstandingCard['points'][number] & { label?: string })[]
  before?: string
  check?: string
  flow?: Picture
}
export type Card = Intent | Understanding

/** What a stored brief may hold, as far as a card is made from it. */
export type BriefParts = {
  status: string
  long: string
  diagram?: Fork | Path
  card?: IntentCard | UnderstandingCard
  check?: string
  edges?: string[]
  within?: string
  flow?: Picture
}

/** A card's bold-labelled parts ("**Problem** …"): how the cards from before the structured fields said it. */
export const partsOf = (long: string) =>
  [...long.matchAll(/(?:^|\n)\s*(?:[-*]\s*)?\*\*([^*\n]+?)\*\*:?\s*([\s\S]*?)(?=\n\s*(?:[-*]\s*)?\*\*[^*\n]+\*\*|$)/g)]
    .map((m) => ({ label: m[1].replace(/:$/, '').trim().toLowerCase(), text: m[2].trim() }))
    .filter((p) => p.text && p.text !== '…' && p.label !== 'asked')
const words = (x?: string) => x?.replace(/\*\*|`/g, '').trim() || undefined

/** The quick card counts its steps from 0; the card's points start with the end, so a step is one point later. */
const shifted = (f: Picture): Picture => {
  const by = (m: Msg) => (m.step === undefined ? m : { ...m, step: m.step + 1 })
  return { ...f, ...(f.before && { before: f.before.map(by) }), now: f.now.map(by) }
}

/** The one structured card of a brief: an agent's as it wrote it; else from the picture and the fields; else from the labels of `long`. */
export function cardOf(topic: 'intent', b: BriefParts): Intent
export function cardOf(topic: 'understanding', b: BriefParts): Understanding
export function cardOf(topic: 'intent' | 'understanding', b: BriefParts): Card
export function cardOf(topic: 'intent' | 'understanding', b: BriefParts): Card {
  const part = (...names: string[]) => words(partsOf(b.long ?? '').find((p) => names.includes(p.label))?.text)
  if (topic === 'intent') {
    if (b.card && 'problem' in b.card) return b.card
    const f = b.diagram?.kind === 'fork' ? b.diagram : undefined
    const said = part('open')
    const within = b.within?.trim() || part('constraints')
    return {
      status: b.status,
      problem: f?.problem || part('problem') || '',
      chosen: f?.chosen.label
        ? { label: f.chosen.label, why: f.chosen.why }
        : { label: '', why: part('decision') ?? '' },
      setAside: (f?.setAside ?? []).map((x) => ({ label: x.label, why: x.why })),
      open: f ? f.open : said && !/^none\b/i.test(said) ? [said] : [],
      ...(within && { within }),
      watch: [],
      sources: [],
    }
  }
  if (b.card && 'points' in b.card) return b.flow && !b.card.flow ? { ...b.card, flow: b.flow } : b.card
  const p = b.diagram?.kind === 'path' ? b.diagram : undefined
  const first = p?.after || part('before → after', 'before -> after') || '',
    path = part('the path')
  const check = b.check?.trim() || part('check this'),
    edges = b.edges?.length ? b.edges : [part('edges')].filter((x): x is string => !!x)
  return {
    status: b.status,
    points: [
      { text: first },
      ...(p
        ? p.steps.map((s) => ({ label: s.label, text: s.detail, ...(s.file && { file: s.file }) }))
        : path
          ? [{ text: path }]
          : []),
    ],
    edges,
    ...(p?.before && { before: p.before }),
    ...(check && { check }),
    ...(b.flow && { flow: shifted(b.flow) }),
  }
}

/** A line of a card that takes a remark: its id is its place in the card (the problem, the second point), so a card
 *  written again keeps its remarks where they were said. `text` is what the line says now. */
export type CardLine = { id: string; text: string }
export function linesOf(card: Card): CardLine[] {
  const out: CardLine[] = []
  const add = (id: string, text?: string) => {
    if (text?.trim()) out.push({ id, text: text.replace(/\s+/g, ' ').trim() })
  }
  if ('points' in card) {
    card.points.forEach((p, i) => add(`point:${i}`, p.label ? `${p.label}. ${p.text}` : p.text))
    add('before', card.before)
    add('check', card.check)
    card.edges.forEach((x, i) => add(`edge:${i}`, x))
    return out
  }
  add('problem', card.problem)
  add('chosen', [card.chosen.label, card.chosen.why].filter(Boolean).join('. '))
  card.setAside.forEach((x, i) => add(`aside:${i}`, `${x.label}: ${x.why}`))
  add('within', card.within)
  card.open?.forEach((x, i) => add(`open:${i}`, x))
  card.watch.forEach((x, i) => add(`watch:${i}`, x))
  return out
}

/** A remark the reader left on a line: what they said, the line as it read then, and when it went to the agent. */
export type RemarkTurn = { by: 'you' | 'agent'; text: string; at: string }
/** said: the short exchange on the line (yours, the answer, yours again); steer: the step an answer put into the plan. */
export type Remark = {
  text: string
  on: string
  at: string
  sentAt?: string
  said?: RemarkTurn[]
  busy?: boolean
  steer?: { text: string; at: string }
}
const flat = (x: string) => x.replace(/\s+/g, ' ').trim().toLowerCase()
/**
 * Remarks from before they had ids (kept in the browser, by the line's own words) onto the lines of the card as it is:
 * each goes to the line that says those words; one whose line is gone keeps its words under an id of its own
 * (`old:…`), so nothing a reader wrote is dropped. A line that already has a remark keeps it.
 */
export function placeOld(
  lines: CardLine[],
  had: Record<string, Remark>,
  old: Record<string, string>,
  now: string,
): Record<string, Remark> {
  const out = { ...had }
  let n = Object.keys(out).filter((k) => k.startsWith('old:')).length
  for (const [on, text] of Object.entries(old)) {
    if (typeof text !== 'string' || !text.trim()) continue
    if (Object.values(out).some((r) => r.text === text.trim() && flat(r.on) === flat(on))) continue // taken before: asked twice, kept once
    const a = flat(on)
    const hit = lines.find(
      (l) =>
        !out[l.id] && (flat(l.text) === a || (a.length > 12 && (flat(l.text).includes(a) || a.includes(flat(l.text))))),
    )
    out[hit?.id ?? `old:${n++}`] = { text: text.trim().slice(0, 2000), on: on.slice(0, 400), at: now }
  }
  return out
}
