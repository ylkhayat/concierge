// Intent and Understanding as one picture beside the Board (Pair.tsx): the decision (why, the way chosen, the ways set
// aside, the questions still open) leading into the path (before, the steps with their files, after, the one check,
// what it does not cover), with the limits at the foot. Each node is an icon and a few words at rest; its whole text is
// read on hover. Pure: the picture from the two cards (a missing field is simply not drawn), the few words of a
// sentence, and the layout from the counts and the column's size, so it fits with no scroll.
import type { Intent, Understanding } from '../../../server/card.ts'

export type Kind = 'why' | 'chosen' | 'aside' | 'asides' | 'open' | 'opens' | 'before' | 'step' | 'after' | 'check' | 'edge' | 'edges' | 'within' | 'watch' | 'watches' | 'gap' | 'stepdots' | 'case'
export type Topic = 'intent' | 'understanding'
/** One node: `id` is also its line's id in the card (server/card.ts linesOf), so a remark on it lands on that line. */
export type DNode = {
  id: string; kind: Kind; topic: Topic
  label: string // at rest: a few words
  short?: string // fewer still, for a narrow foot (a limit: "Within", "2 to watch")
  text: string // the whole of it
  why?: string; example?: string; file?: string; lines?: string; n?: number; changed?: boolean
  value?: string // what the case is after this step: its example, in a few characters ("count = 5,001" -> "5,001")
  cover?: 'tested' | 'open' // the check names this step, or the card says it is not covered
  of?: DNode[] // a node standing for several (the ways set aside, folded to "✕ 5")
}
export type Diagram = {
  why?: DNode; chosen?: DNode; aside: DNode[]; open: DNode[]
  before?: DNode; steps: DNode[]; after?: DNode; check?: DNode; edges: DNode[]
  limits: DNode[]; sources: string[]
  has: Record<Topic, boolean>
  /** The one case drawn through the steps: what enters (`subject`), the step where Before and Now part (`fork`, an index
   *  into `steps`), and what the check and the not-covered say that no step is named by (they go to the foot). */
  trail: { subject?: string; fork?: number; loose: DNode[] }
}

const SMALL = /^(the|a|an|of|on|in|into|to|for|with|and|or|but|at|by|from|as|is|are|was|were|be|its|their|his|her|that|which|whose|who|when|if|than|then|so|not|no|it|this|these|those|can|will|would|should|has|have|had|every|each|whether)$/i
const LEAD = /^(the|a|an|now|then|so|and|but)$/i
const words = (s: string) => s.split(' ').filter(Boolean)

/** A sentence in a few words (at most `most`): its first clause, cut at a word, never mid-word, without the small words
 *  a cut leaves dangling ("…to", "…the") and without a leading article; a short question keeps its "?". */
export function gist(s: string, most = 6): string {
  const t = s.replace(/\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_]+/g, '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  const clauses = t.split(/(?<=[.;!?])\s+|\s[—–-]\s|:\s/).map((c) => c.trim()).filter(Boolean)
  let c = clauses.find((x) => words(x).length >= 2) ?? clauses[0] ?? t
  if (words(c).length > most) { const first = c.split(/,\s/)[0]; if (words(first).length >= 2) c = first }
  const ask = /\?$/.test(c)
  let w = words(c.replace(/[.;:,!?]+$/, ''))
  while (w.length > 2 && LEAD.test(w[0])) w = w.slice(1)
  const cut = w.length > most
  w = w.slice(0, most)
  if (cut) while (w.length > 1 && SMALL.test(w[w.length - 1].replace(/[^\w']/g, ''))) w = w.slice(0, -1)
  const out = w.join(' ').replace(/[,;:]+$/, '')
  return `${out.charAt(0).toUpperCase()}${out.slice(1)}${ask && !cut ? '?' : ''}`
}

const STOP = new Set('about above after again against their there these those which while would could should still being other every where when what with without from into only than that this they them then have has had were was will your yours also just more most some such very each over under between because before'.split(' '))
/** What a text says that another could share: identifiers and file names (weight 3), uncommon words by their stem (1). */
export function termsOf(s: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const id of s.match(/[A-Za-z_][\w]*(?:[./][\w-]+)+|\b\w*_\w+\b|\b[a-z]+[A-Z]\w*\b/g) ?? []) {
    const k = id.toLowerCase(); m.set(k, 3)
    const base = k.split('/').pop()!.replace(/\.\w+$/, ''); if (base.length >= 4) m.set(base, 3)
  }
  for (const w of s.toLowerCase().match(/[a-z]{5,}/g) ?? []) { if (STOP.has(w)) continue; const st = w.slice(0, 6); if (!m.has(st)) m.set(st, 1) }
  return m
}
const shared = (a: Map<string, number>, b: Map<string, number>) => [...a].reduce((n, [k, w]) => n + (b.has(k) ? Math.min(w, b.get(k)!) : 0), 0)
const clean = (s?: string) => s?.replace(/\s+/g, ' ').trim() || undefined

const VALUE = 11 // the characters a value chip has
/** What an example leaves the case at, in a few characters: what follows the last "=", "→", "becomes", "makes it" or colon
 *  of its first sentence ("Adding Mira makes it 5,001" -> "5,001", "Paused on day 3: counted. …" -> "counted"), else its
 *  first words; cut at a word to fit. */
export function valueOf(example: string, most = VALUE): string {
  const t = example.replace(/[`*_]+/g, '').replace(/\s+/g, ' ').trim()
  const sentence = t.split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/, '')
  const parts = sentence.split(/\s*(?:=>|->|→|=|\bmakes it\b|\bbecomes\b|\bis now\b|:)\s*/i).map((x) => x.trim()).filter(Boolean)
  const v = parts.length > 1 ? parts.at(-1)! : sentence
  const w = words(v.replace(/^(?:the|a|an)\s+/i, ''))
  let out = w.slice(0, 3).join(' ')
  while (out.length > most && out.includes(' ')) out = out.slice(0, out.lastIndexOf(' '))
  if (out.length > most) out = `${out.slice(0, most - 1)}…`
  return out.replace(/[,;:]+$/, '')
}
/** The case as it enters: the example's words before its colon ("Mira goes on leave on the 3rd: she is billed…" -> "Mira goes on leave"). */
export const subjectOf = (example: string) => gist(example.split(/:\s|\s[—–-]\s/)[0], 4)

/** The step where the old way and the new part: the one whose words (and example) share the most with the card's "before"
 *  (two terms at least); with a "before" and no such step, the first. Without a "before" there is one track and no fork. */
function forkOf(d: Diagram): number | undefined {
  if (!d.before || !d.steps.length) return undefined
  const bt = termsOf(d.before.text)
  let best = -1, top = 1
  d.steps.forEach((s, k) => { const n = shared(termsOf(`${s.text} ${s.example ?? ''}`), bt); if (n > top) { top = n; best = k } })
  return best >= 0 ? best : 0
}

/** The picture from the two cards, either of which may be missing (or old: a field it lacks is not drawn). */
export function diagramOf(i?: Intent, u?: Understanding): Diagram {
  const d: Diagram = { aside: [], open: [], steps: [], edges: [], limits: [], sources: [], has: { intent: !!i, understanding: !!u }, trail: { loose: [] } }
  if (i) {
    const problem = clean(i.problem)
    if (problem) d.why = { id: 'problem', kind: 'why', topic: 'intent', label: gist(problem, 6), text: problem }
    const label = clean(i.chosen?.label), why = clean(i.chosen?.why)
    if (label || why) d.chosen = { id: 'chosen', kind: 'chosen', topic: 'intent', label: gist((label ?? why)!, 6), text: (label ?? why)!, ...(label && why && { why }) }
    ;(i.setAside ?? []).forEach((x, n) => { const l = clean(x.label), y = clean(x.why); if (l) d.aside.push({ id: `aside:${n}`, kind: 'aside', topic: 'intent', label: gist(l, 4), text: l, ...(y && { why: y }) }) })
    ;(i.open ?? []).forEach((x, n) => { const q = clean(x); if (q) d.open.push({ id: `open:${n}`, kind: 'open', topic: 'intent', label: gist(q, 5), text: q }) })
    const within = clean(i.within)
    if (within) d.limits.push({ id: 'within', kind: 'within', topic: 'intent', label: gist(within, 3), short: 'Within', text: within })
    const watch = (i.watch ?? []).map((x) => clean(x)).filter((x): x is string => !!x)
    const w = watch.map((x, n): DNode => ({ id: `watch:${n}`, kind: 'watch', topic: 'intent', label: gist(x, 3), short: 'To watch', text: x }))
    if (w.length && w.length <= 3 - d.limits.length) d.limits.push(...w)
    else if (w.length) d.limits.push({ id: 'watch:all', kind: 'watches', topic: 'intent', label: `${w.length} to watch`, short: `${w.length} to watch`, text: watch.join(' '), of: w })
    d.sources = (i.sources ?? []).map((x) => clean(x)).filter((x): x is string => !!x)
  }
  if (u) {
    const pts = (u.points ?? []).map((p, n) => ({ p, n })).filter(({ p }) => clean(p.text) || clean(p.label))
    // the first point without a name of its own is what changes for people: where the path ends ("after")
    const head = pts[0] && !clean(pts[0].p.label) && pts.length > 1 ? pts[0] : undefined
    const node = ({ p, n }: (typeof pts)[number], kind: 'step' | 'after', k?: number): DNode => {
      const text = (clean(p.text) ?? clean(p.label))!, label = clean(p.label)
      return { id: `point:${n}`, kind, topic: 'understanding', label: gist(label ?? text, kind === 'after' ? 6 : 4), text: label && clean(p.text) ? `${label}. ${text}` : text,
        ...(k && { n: k }), ...(clean(p.example) && { example: clean(p.example) }), ...(clean(p.file) && { file: clean(p.file) }), ...(clean(p.lines) && { lines: clean(p.lines) }) }
    }
    const before = clean(u.before)
    if (before) d.before = { id: 'before', kind: 'before', topic: 'understanding', label: gist(before, 5), text: before }
    d.steps = pts.filter((x) => x !== head).map((x, k) => node(x, 'step', k + 1))
    if (head) d.after = node(head, 'after')
    // what moved since you last looked: the steps it speaks of get a dot
    const changed = clean(u.changed)
    if (changed) {
      const ct = termsOf(changed)
      for (const s of d.steps) if ((s.file && changed.includes(s.file.split('/').pop()!)) || shared(termsOf(`${s.text} ${s.file ?? ''}`), ct) >= 2) s.changed = true
    }
    for (const s of d.steps) if (s.example) s.value = valueOf(s.example)
    const first = d.steps.find((s) => s.example)
    d.trail.subject = first ? subjectOf(first.example!) : d.why ? gist(d.why.text, 4) : undefined
    d.trail.fork = forkOf(d)
    const check = clean(u.check)
    if (check) d.check = { id: 'check', kind: 'check', topic: 'understanding', label: gist(check, 5), text: check }
    ;(u.edges ?? []).forEach((x, n) => { const e = clean(x); if (e) d.edges.push({ id: `edge:${n}`, kind: 'edge', topic: 'understanding', label: gist(e, 4), text: e }) })
    const cover = coverOf(d)
    for (const s of d.steps) if (cover[s.id]) s.cover = cover[s.id]
    // what no step is named by stays at the foot: the check, and the not-covered gathered in one chip
    if (d.check && !d.steps.some((s) => s.cover === 'tested')) d.trail.loose.push({ ...d.check, short: 'Check' })
    const loose = d.edges.filter((e) => !d.steps.some((s) => s.cover === 'open' && namesStep(e.text, s)))
    if (loose.length === 1) d.trail.loose.push({ ...loose[0], short: 'Not covered' })
    else if (loose.length) d.trail.loose.push({ id: 'edge:all', kind: 'edges', topic: 'understanding', label: `${loose.length} not covered`, short: `${loose.length} not covered`, text: loose.map((x) => x.text).join(' '), of: loose })
  }
  return d
}

// --- the layout: rows down one spine, at the column's size -----------------------------------------------------------

export type Mode = 'comfortable' | 'compact' | 'dense'
/** `wrap`: its words on two lines; `short`: its few words cut to one or two (a narrow foot) */
export type Box = { id: string; kind: Kind; x: number; y: number; w: number; h: number; node?: DNode; wrap?: boolean; short?: boolean; bare?: boolean /* a step without its value chip: no room */; two?: boolean /* its value under its name: there is height to spare */ }
export type Wire = { id: string; d: string; strong?: boolean; faint?: boolean }
/** `spineX`: where the Now track runs (shifted right of the Before track's lane when the two fork) */
export type Layout = { mode: Mode; folded: boolean; boxes: Box[]; wires: Wire[]; height: number; order: string[]; spineX: number }

const SIZE: Record<Mode, { node: number; step: number; small: number; gap: number; row: number }> = {
  comfortable: { node: 34, step: 40, small: 24, gap: 12, row: 4 },
  compact: { node: 30, step: 28, small: 22, gap: 8, row: 3 },
  dense: { node: 26, step: 22, small: 20, gap: 6, row: 2 },
}
export const SPINE = 11 // the spine's x: the middle of the badges
export const IN = 28 // where a node's words start, right of its badge
export const DOT = 22
const DOT_GAP = 5, FOOT = 22, GAP_H = 64, DOTS_LINE = 18, TIGHT = 22
export const LANE = 16 // the Before track's lane, left of the Now track, when the two part
const CHIP = 26, BROKE = 20 // the case's chip row; the row where the old way stops
const CHV = 5.9 // an average character of the value chip (mono, small)
const CH = 6.7 // an average character of the small text, in px: whether a few words fit on one line (an estimate)
const SIDE_MIN = 124 // narrower than this, the ways set aside go under the way chosen instead of beside it

type Opts = { mode: Mode; fold: boolean; tight: boolean; extra: number; squeeze?: boolean }
/** Where every node goes, from the counts and the column's size. Tries comfortable (words and file chip on two lines),
 *  compact (one line each), compact with the ways set aside folded ("5 set aside"), the same with the steps closer, then
 *  dense (the steps as numbered dots); the first that fits is it. With room to spare the gaps grow, within a limit, so
 *  a small picture stands at a comfortable size (the panel centres it) rather than as a thin list at the top of a void. */
export function layoutOf(d: Diagram, size: { w: number; h: number }): Layout {
  const tries: Opts[] = [
    { mode: 'comfortable', fold: false, tight: false, extra: 0 }, { mode: 'compact', fold: false, tight: false, extra: 0 },
    { mode: 'compact', fold: true, tight: false, extra: 0 }, { mode: 'compact', fold: true, tight: true, extra: 0 },
    { mode: 'compact', fold: true, tight: true, extra: 0, squeeze: true }, // still a line per step: smaller gaps, the open questions folded
    { mode: 'dense', fold: true, tight: false, extra: 0 },
    { mode: 'dense', fold: true, tight: true, extra: 0 }, // the last resort (a peek): without before and the limits, which are in the cards
  ]
  let at = tries[0], out = place(d, size.w, at)
  for (const t of tries) { at = t; out = place(d, size.w, t); if (out.height <= size.h) break }
  if (out.height < size.h) {
    const more = Math.min(at.mode === 'comfortable' ? 20 : 8, Math.floor((size.h - out.height) / (out.wires.length + 3)))
    if (more > 0) { const grown = place(d, size.w, { ...at, extra: more }); if (grown.height <= size.h) out = grown }
  }
  return out
}

const one = (mode: Mode, S: { node: number; step: number }) => (mode === 'comfortable' ? S.node : S.step)

function place(d: Diagram, w: number, { mode, fold, tight, extra, squeeze }: Opts): Layout {
  const S = squeeze ? { ...SIZE.compact, node: 26, gap: 4, row: 2 } : SIZE[mode], gap = S.gap + extra
  const boxes: Box[] = [], wires: Wire[] = []
  // the spine's stops (a badge's middle), each saying how the segment into it is drawn
  const stops: { y: number; x?: number; look?: 'strong' | 'faint' }[] = []
  let y = 0
  const two = (n: DNode, bw: number) => mode !== 'dense' && !squeeze && n.label.length * CH > bw - 22
  const onSpine = (n: DNode, h: number, look?: 'strong' | 'faint', after = gap) => {
    const wrap = (n.kind === 'why' || n.kind === 'chosen' || n.kind === 'after') && two(n, w - IN)
    const hh = wrap ? h + 15 : h
    boxes.push({ id: n.id, kind: n.kind, x: 0, y, w, h: hh, node: n, ...(wrap && { wrap }) }); stops.push({ y: y + hh / 2, look }); y += hh + after
  }
  const fan = (side: Box[], fromX: number, fromY: number, tx: number) => {
    if (!side.length) return
    const mids = side.map((b) => b.y + b.h / 2), last = mids.at(-1)!, r = Math.min(4, Math.max(0, last - fromY))
    wires.push({ id: 'branch', faint: true, d: `M${fromX} ${fromY} H${tx - r} Q${tx} ${fromY} ${tx} ${fromY + r} V${last}` + mids.map((m, k) => ` M${tx} ${m} H${side[k].x - 1}`).join('') })
  }

  // the decision: why, then the way chosen, the ways set aside and the questions open beside it (or under it, when narrow)
  if (!d.has.intent) { boxes.push({ id: 'gap:intent', kind: 'gap', x: 0, y, w, h: GAP_H }); stops.push({ y: y + GAP_H / 2 }); y += GAP_H + gap }
  else {
    if (d.why) onSpine(d.why, S.node)
    const asides: DNode[] = fold && d.aside.length > 1 ? [{ id: 'aside:all', kind: 'asides', topic: 'intent', label: `${d.aside.length} set aside`, text: d.aside.map((x) => x.text).join(' · '), of: d.aside }] : d.aside
    const opens: DNode[] = (mode === 'dense' || squeeze) && d.open.length > 1 ? [{ id: 'open:all', kind: 'opens', topic: 'intent', label: `${d.open.length} open`, text: d.open.map((x) => x.text).join(' '), of: d.open }] : d.open
    const side = [...asides, ...opens]
    const sideW = Math.floor((w - IN) * 0.46)
    const beside = !!d.chosen && side.length > 0 && sideW >= SIDE_MIN
    const top = y
    if (beside) {
      const sideX = w - sideW, cw = sideX - 14
      const sideH = side.length * S.small + (side.length - 1) * S.row
      const wrap = two(d.chosen!, cw - IN)
      const ch = Math.max(wrap ? S.node + 15 : S.node, mode === 'comfortable' ? S.node + 8 : S.node)
      boxes.push({ id: 'chosen', kind: 'chosen', x: 0, y, w: cw, h: ch, node: d.chosen, ...(wrap && { wrap }) }); stops.push({ y: y + ch / 2, look: 'strong' })
      const placed = side.map((n, k): Box => ({ id: n.id, kind: n.kind, x: sideX, y: top + k * (S.small + S.row), w: sideW, h: S.small, node: n }))
      boxes.push(...placed)
      // the faint branch: off the spine just above the way chosen, down beside the others, a tick into each
      fan(placed, SPINE, d.why ? top - gap / 2 : top + Math.min(ch, S.small) / 2, sideX - 7)
      y = top + Math.max(ch, sideH) + gap
    } else {
      if (d.chosen) onSpine(d.chosen, mode === 'comfortable' ? S.node + 8 : S.node, 'strong', side.length ? S.row + 3 : gap)
      if (side.length) {
        const x = IN + 16, from = d.chosen ? y - S.row - 3 : y
        const placed = side.map((n, k): Box => ({ id: n.id, kind: n.kind, x, y: y + k * (S.small + S.row), w: w - x, h: S.small, node: n }))
        boxes.push(...placed)
        fan(placed, IN + 6, from, IN + 6)
        y += side.length * S.small + (side.length - 1) * S.row + gap
      }
    }
  }

  // the path, hanging from the way chosen: the case's chip (with Play), the steps on the Now track, where the old way stops (a
  // fork off to the left, in its own lane), the end
  const into: 'strong' | undefined = d.chosen ? 'strong' : undefined
  const first = stops.length
  const look = () => (stops.length === first ? into : undefined)
  const forked = d.trail.fork !== undefined && d.steps.length > 0
  const gx = forked ? LANE : 0, nowX = SPINE + gx, pw = w - gx
  const stepH = mode === 'comfortable' ? 32 : S.step
  const values = mode !== 'dense' && !tight && !squeeze // the values go first when the room does
  const row = (n: DNode, h: number, after = gap, extra: Partial<Box> = {}) => {
    boxes.push({ id: n.id, kind: n.kind, x: gx, y, w: pw, h, node: n, ...extra }); stops.push({ y: y + h / 2, x: nowX, look: look() }); y += h + after
  }
  let forkY: number | undefined, brokeY: number | undefined
  if (!d.has.understanding) { boxes.push({ id: 'gap:understanding', kind: 'gap', x: 0, y, w, h: GAP_H }); stops.push({ y: y + GAP_H / 2, look: 'faint' }); y += GAP_H + gap }
  else {
    const broke = () => {
      if (!forked || !d.before || (mode === 'dense' && tight)) return
      boxes.push({ id: d.before.id, kind: 'before', x: 0, y, w, h: BROKE, node: d.before }); brokeY = y + BROKE / 2; y += BROKE + gap
    }
    if (d.steps.length) {
      boxes.push({ id: 'case', kind: 'case', x: gx, y, w: pw, h: CHIP }); stops.push({ y: y + CHIP / 2, x: nowX, look: look() }); y += CHIP + gap
      if (mode === 'dense') {
        // as many rows as it takes, balanced (12 on two rows: 6 and 6, never 11 and 1), the dots evenly spaced
        const x0 = IN + gx, most = Math.max(1, Math.floor((w - x0 + DOT_GAP) / (DOT + DOT_GAP))), rows = Math.ceil(d.steps.length / most), per = Math.ceil(d.steps.length / rows)
        const step = per > 1 ? Math.min(DOT + 12, (w - x0 - DOT) / (per - 1)) : 0
        d.steps.forEach((s, k) => boxes.push({ id: s.id, kind: 'step', x: Math.round(x0 + (k % per) * step), y: y + Math.floor(k / per) * (DOT + DOT_GAP), w: DOT, h: DOT, node: s }))
        stops.push({ y: y + DOT / 2, x: nowX })
        forkY = y + DOT / 2
        y += rows * DOT + (rows - 1) * DOT_GAP + 3
        boxes.push({ id: 'dots:line', kind: 'stepdots', x: x0, y, w: w - x0, h: DOTS_LINE })
        y += DOTS_LINE + gap
        broke()
      } else d.steps.forEach((s, k) => {
        const room = pw - IN - 22 - (s.cover ? 16 : 0) - 8, fits = !!s.value && Math.min(s.label.length, 16) * CH + s.value.length * CHV + 6 <= room
        const stack = values && !fits && mode === 'comfortable' && !!s.value // (a value that does not fit beside its name goes under it, where there is height)
        row(s, stack ? 44 : tight ? TIGHT : stepH, tight && k < d.steps.length - 1 ? 2 : gap, values && fits ? {} : stack ? { two: true } : { bare: true })
        if (k === d.trail.fork) { forkY = y - (tight && k < d.steps.length - 1 ? 2 : gap) - (stack ? 44 : tight ? TIGHT : stepH) / 2; broke() }
      })
    }
    if (d.after) row(d.after, one(mode, S))
  }
  // the foot: what no step is named by (the check, the not-covered), with the limits, quietly
  const foot = [...d.limits, ...[...d.trail.loose].reverse()].slice(0, 3) // (the not-covered before the check, when there is no room for both)
  for (let k = 1; k < stops.length; k++) {
    const l = stops[k].look, a = stops[k - 1], z = stops[k], ax = a.x ?? SPINE, zx = z.x ?? SPINE
    const dd = ax === zx ? `M${ax} ${a.y} V${z.y}` : `M${ax} ${a.y} V${z.y - 6} Q${ax} ${z.y} ${ax + 6} ${z.y} H${zx}` // (into the path's lane: an elbow)
    wires.push({ id: `spine:${k}`, d: dd, ...(l === 'strong' && { strong: true }), ...(l === 'faint' && { faint: true }) })
  }
  // where the old way parts from the new: a dashed branch off the Now track into the Before lane, down to its ✕
  if (forkY !== undefined && brokeY !== undefined) wires.push({ id: 'before', faint: true, d: `M${nowX} ${forkY} H${SPINE + 5} Q${SPINE} ${forkY} ${SPINE} ${forkY + 5} V${brokeY - 11}` })
  // the foot, a row of chips, cut to a word or a count when the row is narrow
  if (foot.length && !(mode === 'dense' && tight)) {
    const lw = (w - (foot.length - 1) * 6) / foot.length, short = lw < 130
    foot.forEach((l, k) => boxes.push({ id: l.id, kind: l.kind, x: Math.round(k * (lw + 6)), y: y + 4, w: Math.floor(lw), h: FOOT, node: l, ...(short && { short }) }))
    y += 4 + FOOT + gap
  }
  return { mode, folded: fold, boxes, wires, height: Math.max(0, y - gap), spineX: nowX, order: boxes.filter((b) => b.node || b.kind === 'gap').map((b) => b.id) }
}

/** The next node in reading order (top to bottom, left to right), for the arrows. */
export function stepIn(order: string[], at: string | undefined, by: 1 | -1): string | undefined {
  if (!order.length) return undefined
  const i = at ? order.indexOf(at) : -1
  if (i < 0) return order[by > 0 ? 0 : order.length - 1]
  return order[Math.max(0, Math.min(order.length - 1, i + by))]
}

/** The steps a box on the Board stands for: every one at that file, or at a file under that folder. */
export function stepsAt(d: Diagram, path?: string): string[] {
  if (!path) return []
  return [...d.steps, ...(d.after ? [d.after] : [])].filter((s) => s.file === path || s.file?.startsWith(`${path}/`)).map((s) => s.id)
}

// --- play it: one case riding the Now track ----------------------------------------------------------------------------
/** A stop of the walk: `at` is the id of the case's chip ('case'), a step, or the end; `words` what the case is there. */
export type Beat = { at: string; mark: 'start' | 'pass' | 'end'; words: string }
export function beatsOf(d: Diagram): Beat[] {
  if (!d.steps.length) return []
  return [
    { at: 'case', mark: 'start', words: d.trail.subject ?? '' },
    ...d.steps.map((s): Beat => ({ at: s.id, mark: 'pass', words: s.value ?? s.label })),
    ...(d.after ? [{ at: d.after.id, mark: 'end' as const, words: d.after.label }] : []),
  ]
}

const namesStep = (text: string, s: DNode) => {
  const t = text.toLowerCase(), f = s.file?.split('/').pop()?.toLowerCase()
  return (!!f && t.includes(f)) || (s.label.length >= 10 && t.includes(s.label.toLowerCase()))
}
/** Which steps the check covers and which the card says it does not: only where the text names the step's file or its words. */
export function coverOf(d: Diagram): Record<string, 'tested' | 'open'> {
  const out: Record<string, 'tested' | 'open'> = {}
  const check = d.check?.text ?? '', edges = d.edges.map((e) => e.text)
  for (const s of d.steps) {
    if (edges.some((e) => namesStep(e, s))) out[s.id] = 'open'
    else if (check && namesStep(check, s)) out[s.id] = 'tested'
  }
  return out
}
