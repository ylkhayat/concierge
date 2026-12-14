// An answer on the Board read as a tour (Board.tsx): at most MAX_TOUR steps, each a place on the map and a short text the
// pointer carries there. The agent may send its own (shared/board.ts, a ```board block holding {"tour": [...]}); when it
// sent none (an old run, an old server, a plain answer) the tour is derived from the answer here: split at its paragraphs,
// bold leads and lists, each part placed where it names (a file and line, a thread, a term), merged into at most
// MAX_TOUR steps. The whole answer is in the steps: nothing is cut or faded. Pure and tested (tour.test.ts).

export const MAX_TOUR = 4
export const SAY_MAX = 320
export type Look = 'in' | 'out' | 'stay'
export type TourStep = { at: string; say: string; title?: string; look?: Look; ops?: import('../../../shared/board.ts').BoardOp[] }

/** What the tour can point at: a box of the map (its key, its name, the files it is about) or a thread card. */
export type Place = { key: string; name: string; files?: string[]; line?: number; start?: number; thread?: boolean }

const base = (f: string) => f.split('/').pop()!.toLowerCase()
const FILE = /`?((?:[\w.-]+\/)*[\w-]+\.(?:tsx?|jsx?|py|go|rs|rb|java|kt|cs|sql|css|md|json|ya?ml))(?::L?(\d+))?`?/g

/** The place a piece of the answer is about: a file and line (the thread on it, else the box of that file), a thread
 *  named by its order ("the first review thread"), a term named in it (the longest name wins); none when it names none. */
export function placeOf(text: string, places: Place[]): string | undefined {
  const threads = places.filter((p) => p.thread)
  for (const m of text.matchAll(FILE)) {
    const f = base(m[1]), line = m[2] ? Number(m[2]) : undefined
    const on = (p: Place) => p.files?.some((x) => base(x) === f)
    if (line !== undefined) {
      const t = threads.find((p) => on(p) && (p.line === line || (p.start !== undefined && p.line !== undefined && line >= p.start && line <= p.line)))
      if (t) return t.key
    }
    const box = places.filter((p) => !p.thread && on(p)).sort((a, b) => b.key.length - a.key.length)[0] ?? threads.find(on)
    if (box) return box.key
  }
  const nth = /\b(first|second|third|fourth|last)\s+(?:review\s+)?(?:thread|comment)\b/i.exec(text)
  if (nth && threads.length) { const i = { first: 0, second: 1, third: 2, fourth: 3, last: threads.length - 1 }[nth[1].toLowerCase() as 'first']; if (threads[i]) return threads[i].key }
  const low = text.toLowerCase()
  const named = places.filter((p) => !p.thread && p.name.length >= 5 && low.includes(p.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0]
  return named?.key
}

type Part = { text: string; title?: string }
const sentences = (s: string) => s.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g)?.map((x) => x.trim()).filter(Boolean) ?? [s]

/** The answer cut at its paragraphs and bold leads; a line ending in ":" keeps the list under it. */
export function partsOf(md: string): Part[] {
  const blocks = md.replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  const joined: string[] = []
  for (const b of blocks) {
    const prev = joined.at(-1)
    if (prev && (/:\s*$/.test(prev) && /^\s*([-*]|\d+\.)\s/.test(b) || /^\s*([-*]|\d+\.)\s/.test(prev.split('\n').at(-1)!) && /^\s*([-*]|\d+\.)\s/.test(b))) joined[joined.length - 1] = `${prev}\n${b}`
    else joined.push(b)
  }
  // a bold lead inside a paragraph starts a part of its own ("… **What's broken.** …")
  const out: Part[] = []
  for (const b of joined) {
    const bits = b.split(/(?=\*\*[^*\n]{2,60}[.:]\*\*)/).map((x) => x.trim()).filter(Boolean)
    for (const x of bits) {
      const lead = /^\*\*([^*\n]{2,60}?)[.:]\*\*\s*/.exec(x)
      // (its lead becomes the step's title, said once: not again at the head of its text)
      out.push({ text: lead && x.length > lead[0].length ? x.slice(lead[0].length) : x, ...(lead && { title: lead[1].trim() }) })
    }
  }
  return out
}

/** The tour of a plain answer: its parts placed, the first with no place at the root, the others where the one before was;
 *  neighbours on the same place merged first, then the shortest neighbours, until at most MAX_TOUR; a part over SAY_MAX
 *  split at a sentence end while there is room. */
/** How many steps a question deserves: a yes/no or a short one 1, "where / what is X" 2, "why / how / explain / walk me
 *  through" (or what is wrong) 4, anything else 3. A cap, never a target: an answer with one point is one step. */
export function depthOf(question: string): number {
  const q = question.trim().toLowerCase()
  if (/\b(why|how|explain|walk me through|walk through|describe|what'?s wrong|problem|broken|in depth|deep dive)\b/.test(q)) return 4
  if (/^(is|are|does|do|did|can|could|should|will|would|has|have|was|were|any)\b/.test(q)) return 1
  if (/\b(where|what is|what's|what are|which|who)\b/.test(q)) return 2
  if (q.split(/\s+/).length <= 4) return 1
  return 3
}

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
  for (const p of parts) steps.push({ at: placeOf(p.text, places) ?? steps.at(-1)?.at ?? root, say: p.text, ...(p.title && { title: p.title }) })
  const merge = (i: number) => {
    const a = steps[i], b = steps[i + 1]
    steps = [...steps.slice(0, i), { ...a, say: `${a.say}\n\n${b.title ? `**${b.title}.** ` : ''}${b.say}`, at: a.at === root ? b.at : a.at }, ...steps.slice(i + 2)]
  }
  while (steps.length > cap) {
    const same = steps.findIndex((s, i) => i < steps.length - 1 && s.at === steps[i + 1].at)
    if (same >= 0) { merge(same); continue }
    if (steps.length < 2) break
    let best = 0
    for (let i = 1; i < steps.length - 1; i++) if (steps[i].say.length + steps[i + 1].say.length < steps[best].say.length + steps[best + 1].say.length) best = i
    merge(best)
  }
  return steps
}
