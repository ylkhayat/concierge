// An answer on the Board read as a tour (Board.tsx): at most MAX_TOUR steps, each a place on the map and a short text the
// pointer carries there. The agent may send its own (shared/board.ts, a ```board block holding {"tour": [...]}); when it
// sent none (an old run, an old server, a plain answer) the tour is derived from the answer here: split at its paragraphs,
// bold leads and lists, each part placed where it names (a file and line, a thread, a term), merged into at most
// MAX_TOUR steps. The whole answer is in the steps: nothing is cut or faded. Pure and tested (tour.test.ts).

import { depthOf, MAX_TOUR, SAY_MAX, type TourStep } from '../../../shared/board.ts'
export { depthOf, MAX_TOUR, SAY_MAX, type TourStep }
export type Look = 'in' | 'out' | 'stay'

/** What the tour can point at: a box of the map (its key, its name, the files it is about) or a thread card. */
export type Place = { key: string; name: string; files?: string[]; line?: number; start?: number; thread?: boolean }

const base = (f: string) => f.split('/').pop()!.toLowerCase()
const FILE = /`?((?:[\w.-]+\/)*[\w-]+\.(?:tsx?|jsx?|py|go|rs|rb|java|kt|cs|sql|css|md|json|ya?ml))(?::L?(\d+))?`?/g

/** The place a piece of the answer is about: a file and line (the thread on it, else the box of that file), a thread
 *  named by its order ("the first review thread"), a term named in it (the longest name wins); none when it names none. */
export function placeOf(text: string, places: Place[]): string | undefined {
  const threads = places.filter((p) => p.thread)
  for (const m of text.matchAll(FILE)) {
    const f = base(m[1]),
      line = m[2] ? Number(m[2]) : undefined
    const on = (p: Place) => p.files?.some((x) => base(x) === f)
    if (line !== undefined) {
      const t = threads.find(
        (p) =>
          on(p) &&
          (p.line === line || (p.start !== undefined && p.line !== undefined && line >= p.start && line <= p.line)),
      )
      if (t) return t.key
    }
    const box =
      places.filter((p) => !p.thread && on(p)).sort((a, b) => b.key.length - a.key.length)[0] ?? threads.find(on)
    if (box) return box.key
  }
  const nth = /\b(first|second|third|fourth|last)\s+(?:review\s+)?(?:thread|comment)\b/i.exec(text)
  if (nth && threads.length) {
    const i = { first: 0, second: 1, third: 2, fourth: 3, last: threads.length - 1 }[nth[1].toLowerCase() as 'first']
    if (threads[i]) return threads[i].key
  }
  const low = text.toLowerCase()
  const named = places
    .filter((p) => !p.thread && p.name.length >= 5 && low.includes(p.name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0]
  return named?.key
}

type Part = { text: string; title?: string }
const sentences = (s: string) =>
  s
    .match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g)
    ?.map((x) => x.trim())
    .filter(Boolean) ?? [s]

/** The answer cut at its paragraphs and bold leads; a line ending in ":" keeps the list under it. */
export function partsOf(md: string): Part[] {
  const blocks = md
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
  const joined: string[] = []
  for (const b of blocks) {
    const prev = joined.at(-1)
    if (
      prev &&
      ((/:\s*$/.test(prev) && /^\s*([-*]|\d+\.)\s/.test(b)) ||
        (/^\s*([-*]|\d+\.)\s/.test(prev.split('\n').at(-1)!) && /^\s*([-*]|\d+\.)\s/.test(b)))
    )
      joined[joined.length - 1] = `${prev}\n${b}`
    else joined.push(b)
  }
  // a bold lead inside a paragraph starts a part of its own ("… **What's broken.** …")
  const out: Part[] = []
  for (const b of joined) {
    const bits = b
      .split(/(?=\*\*[^*\n]{2,60}[.:]\*\*)/)
      .map((x) => x.trim())
      .filter(Boolean)
    for (const x of bits) {
      const lead = /^\*\*([^*\n]{2,60}?)[.:]\*\*\s*/.exec(x)
      // (its lead becomes the step's title, said once: not again at the head of its text)
      out.push({
        text: lead && x.length > lead[0].length ? x.slice(lead[0].length) : x,
        ...(lead && { title: lead[1].trim() }),
      })
    }
  }
  return out
}

/** The tour of a plain answer: its parts placed, the first with no place at the root, the others where the one before was;
 *  neighbours on the same place merged first, then the shortest neighbours, until at most MAX_TOUR; a part over SAY_MAX
 *  split at a sentence end while there is room. */
export function tourFrom(md: string, places: Place[], root: string, cap = MAX_TOUR): TourStep[] {
  cap = Math.max(1, Math.min(MAX_TOUR, cap))
  let parts = partsOf(md)
  if (!parts.length) return []
  // a long part split at a sentence end, while the tour has room for it
  for (let i = 0; i < parts.length && parts.length < cap; i++) {
    const p = parts[i]
    if (p.text.length <= SAY_MAX || /\n\s*([-*]|\d+\.)\s/.test(p.text)) continue
    const ss = sentences(p.text)
    if (ss.length < 2) continue
    let a = ''
    while (ss.length > 1 && (a + ' ' + ss[0]).trim().length <= SAY_MAX) a = `${a} ${ss.shift()}`.trim()
    if (!a) a = ss.shift()!
    parts = [...parts.slice(0, i), { ...p, text: a }, { text: ss.join(' ') }, ...parts.slice(i + 1)]
  }
  let steps: TourStep[] = []
  for (const p of parts)
    steps.push({
      at: placeOf(p.text, places) ?? steps.at(-1)?.at ?? root,
      say: p.text,
      ...(p.title && { title: p.title }),
    })
  const merge = (i: number) => {
    const a = steps[i],
      b = steps[i + 1]
    steps = [
      ...steps.slice(0, i),
      { ...a, say: `${a.say}\n\n${b.title ? `**${b.title}.** ` : ''}${b.say}`, at: a.at === root ? b.at : a.at },
      ...steps.slice(i + 2),
    ]
  }
  while (steps.length > cap) {
    const same = steps.findIndex((s, i) => i < steps.length - 1 && s.at === steps[i + 1].at)
    if (same >= 0) {
      merge(same)
      continue
    }
    if (steps.length < 2) break
    let best = 0
    for (let i = 1; i < steps.length - 1; i++)
      if (steps[i].say.length + steps[i + 1].say.length < steps[best].say.length + steps[best + 1].say.length) best = i
    merge(best)
  }
  return steps
}

type Box = { x: number; y: number; w: number; h: number }
export type Side = 'br' | 'bl' | 'tr' | 'tl'
const GAP = { x: 12, y: 12 } // the bubble sits off the pointer's tip like a cursor's name tag: 12px right and 12px down
const cut = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
/** Where the tour's bubble goes, as its top-left corner from the pointer's tip, and on which side: down-right of the tip
 *  by default; never over the target (the step's box) nor what must stay clear (`avoid` with no weight: the next step's
 *  box); inside the board when a side allows; then on the freest dotted ground: what it covers counts by its `weight`
 *  (the target's own parts more than closed siblings). */
export function bubbleAt(
  tip: { x: number; y: number },
  size: { w: number; h: number },
  target: Box | undefined,
  board: Box,
  avoid: (Box & { weight?: number })[] = [],
): { x: number; y: number; side: Side } {
  const at: Record<Side, { x: number; y: number }> = {
    br: { x: GAP.x, y: GAP.y },
    bl: { x: -GAP.x - size.w, y: GAP.y },
    tr: { x: GAP.x, y: -GAP.y - size.h },
    tl: { x: -GAP.x - size.w, y: -GAP.y - size.h },
  }
  // (slid along the board's edge rather than off it: above or below the tip it still clears the pointer)
  for (const k of Object.keys(at) as Side[])
    at[k].x = Math.max(board.x - tip.x, Math.min(board.x + board.w - tip.x - size.w, at[k].x))
  const score = (s: Side) => {
    const b = { x: tip.x + at[s].x, y: tip.y + at[s].y, ...size }
    const out = size.w * size.h - cut(b, board)
    const hard =
      (target ? cut(b, target) : 0) + avoid.filter((a) => a.weight == null).reduce((n, a) => n + cut(b, a), 0)
    return (hard + out) * 1e7 + avoid.filter((a) => a.weight != null).reduce((n, a) => n + cut(b, a) * a.weight!, 0)
  }
  const side = (['br', 'bl', 'tr', 'tl'] as Side[]).reduce(
    (best, s) => (score(s) < score(best) ? s : best),
    'br' as Side,
  )
  // beside the pointer it would lie on something (the step's own box, its neighbours): then it goes to the nearest ground
  // where it covers the least, the step's box and the pointer least of all, rather than staying at the pointer's side
  const here = { x: tip.x + at[side].x, y: tip.y + at[side].y, ...size }
  const all = [
    ...(target ? [{ ...target, weight: 4 }] : []),
    ...avoid.map((a) => ({ ...a, weight: a.weight == null ? 4 : a.weight >= 10 ? 2 : 1 })),
  ]
  if (all.some((a) => cut(here, a) > 0)) {
    const ptr = { x: tip.x - 6, y: tip.y - 6, w: 34, h: 36 }
    const cost = (x: number, y: number) => {
      const b = { x, y, ...size }
      return (
        all.reduce((n, a) => n + cut(b, a) * a.weight, 0) +
        cut(b, ptr) * 8 +
        Math.hypot(Math.max(x - tip.x, tip.x - x - size.w, 0), Math.max(y - tip.y, tip.y - y - size.h, 0)) * 6
      )
    }
    let best = { x: here.x, y: here.y, c: cost(here.x, here.y) }
    const x1 = board.x + board.w - size.w,
      y1 = board.y + board.h - size.h
    for (let y = board.y; y <= y1; y += 12)
      for (let x = board.x; x <= x1; x += 12) {
        const c = cost(x, y)
        if (c < best.c - 1) best = { x, y, c }
      }
    const cx = best.x + size.w / 2,
      cy = best.y + size.h / 2
    return { x: best.x - tip.x, y: best.y - tip.y, side: `${cy < tip.y ? 't' : 'b'}${cx < tip.x ? 'l' : 'r'}` as Side }
  }
  return { ...at[side], side }
}

/** The step's words as the agent writes them: its first few (up to the first pause, at most four) lead in medium weight;
 *  `code` kept as code. Each a word the writing shows one after another. */
export function wordsOf(say: string): { text: string; code?: boolean; lead?: boolean }[] {
  const out: { text: string; code?: boolean; lead?: boolean }[] = []
  for (const m of say
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/[*_>#]+/g, '')
    .matchAll(/`([^`]+)`|\S+/g))
    out.push(m[1] ? { text: m[1], code: true } : { text: m[0] })
  for (let i = 0; i < Math.min(4, out.length); i++) {
    out[i].lead = true
    if (/[.,:;!?]$/.test(out[i].text)) break
  }
  return out
}
/** How long each word takes to appear: quick but readable as writing, 30–70ms a word, the whole about a second. */
export const wordMs = (n: number) => Math.max(30, Math.min(70, Math.floor(1100 / Math.max(1, n))))
/** How long the pointer takes over a way of `d` px: one glide the eye can follow, longer for a longer way, 280 to 700ms
 *  (research §7.4: 180ms + 0.35ms a px). The tour's trips and the choreography's glides both use it. */
export const travelMs = (d: number) => Math.round(Math.max(280, Math.min(700, 180 + d * 0.35)))

/** A step change as the agent's clicks on the map: from what is open to what the next step needs. Back: each open section
 *  that must close, deepest first, clicked on its title (it closes with all inside it); forward: each box to open, the
 *  outermost first (each click shows the next). The map after each click is in `open`; the last is exactly `to`. */
export function beatsOf(
  from: readonly string[],
  to: readonly string[],
  parentOf: (k: string) => string | undefined,
): { click: string; open: string[] }[] {
  const depth = (k: string) => {
    let d = 0
    for (let p = parentOf(k); p; p = parentOf(p)) d++
    return d
  }
  const under = (k: string, a: string) => {
    for (let p = parentOf(k); p; p = parentOf(p)) if (p === a) return true
    return false
  }
  const want = new Set(to),
    shut = from.filter((k) => !want.has(k))
  const tops = shut.filter((k) => !shut.some((a) => a !== k && under(k, a))).sort((a, b) => depth(b) - depth(a))
  const out: { click: string; open: string[] }[] = []
  let now = [...from]
  for (const k of tops) {
    now = now.filter((x) => x !== k && !under(x, k))
    out.push({ click: k, open: now })
  }
  for (const k of to.filter((k) => !now.includes(k)).sort((a, b) => depth(a) - depth(b))) {
    now = [...now, k]
    out.push({ click: k, open: now })
  }
  return out
}

/** The beats that change what you see: a click whose map is the one before it (the box is open already, a leaf with
 *  nothing to open, a section that was not shown) is dropped, so the pointer only arrives and the box lights: no click
 *  without an effect. `look` says what a map looks like for what is open and zoomed (any string that differs when the
 *  drawing does). */
export function seenBeats<B extends { click: string; open: string[]; out?: boolean }>(
  beats: B[],
  from: { open: readonly string[]; focus?: string },
  look: (open: readonly string[], focus?: string) => string,
): B[] {
  const out: B[] = []
  let focus = from.focus,
    was = look(from.open, focus)
  for (const b of beats) {
    if (b.out) focus = undefined
    const now = look(b.open, focus)
    if (now !== was) out.push(b)
    was = now
  }
  return out
}
