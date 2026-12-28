// What the agent may draw on the Board slide (src/next/work/Board.tsx), one place for the server and the page.
// The page asks from the Board with `board: { keys }` on its words (POST …/reply, …/steer): the server adds BOARD_HINT
// (built by boardHint) to what the agent reads, and the agent may end its answer with one ```board block, a JSON array of
// the operations below. The server cuts the block out of the text everyone reads (withoutBoard: an old page never sees
// it) and serves the operations beside the text, on the feed line (Activity.board). Which keys exist is the page's to
// judge: an operation naming one it does not know is dropped there (src/next/work/whiteboard.ts).
import { DIAGRAM_HINT, diagramHtml, diagramOf } from './diagram.ts'
import * as v from 'valibot'
import { addressesOf, keyOfId } from './boardAddress.ts'

const key = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200))
const words = (n: number) => v.pipe(v.string(), v.trim(), v.maxLength(n))
const keep = v.optional(v.boolean())

export const BoardOp = v.variant('op', [
  v.object({ op: v.picklist(['focus', 'expand', 'collapse']), at: key }),
  v.object({
    op: v.literal('box'),
    id: key,
    in: key,
    title: v.pipe(words(80), v.minLength(1)),
    text: v.optional(words(240)),
    keep,
  }),
  v.object({ op: v.literal('note'), at: key, text: v.pipe(words(200), v.minLength(1)), keep }),
  v.object({ op: v.literal('link'), from: key, to: key, label: v.optional(words(60)), keep }),
  v.object({ op: v.literal('remove'), id: key }),
  // a spot for a visual (a small themed HTML explainer) under `in`: the agent fills it with a ```visual <id> block in the
  // same message, or Concierge's maker draws it from `title`, `brief` and the answer (server/visuals.ts)
  v.object({
    op: v.literal('visual'),
    id: key,
    in: key,
    title: v.pipe(words(80), v.minLength(1)),
    brief: v.optional(words(400)),
    // the data of a diagram Concierge draws itself (shared/diagram.ts); one that does not hold is left out, never a
    // reason to refuse the visual (the maker draws it then)
    spec: v.optional(v.unknown()), // (read with diagramOf: one that does not hold is left out)
    keep,
  }),
])
export type BoardOp = v.InferOutput<typeof BoardOp>
export const MAX_OPS = 8

/** A tour (board 2): the answer told in steps, each a place on the map and what to say there. At most MAX_TOUR steps, each
 *  `say` at most SAY_MAX characters (minimal markdown), a `title` of a few words; `look` says whether the map zooms in to the
 *  place, out to the whole, or stays; `ops` draw on the board when the step shows. */
export const MAX_TOUR = 4,
  SAY_MAX = 320,
  TOUR_CAP = 12 // (the most steps a stored tour may hold; MAX_TOUR is what a tour derived from words takes)
/** What the agent sends is `{ node: ID, text }` (an address of the Board, boardAddress.ts); an older tour is `{ at: KEY, say }`.
 *  Either is read; the page gets `at` (the key) and `say`, and `node` when the step named an address. */
export const TourStep = v.object({
  at: v.optional(key),
  node: v.optional(key),
  say: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(SAY_MAX))),
  text: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(SAY_MAX))),
  title: v.optional(
    v.pipe(
      words(60),
      v.check((t) => t.split(/\s+/).length <= 6),
    ),
  ),
  look: v.optional(v.picklist(['in', 'out', 'stay'])),
  ops: v.optional(v.array(v.unknown())),
})
export type TourStep = {
  at: string
  node?: string
  say: string
  title?: string
  look?: 'in' | 'out' | 'stay'
  ops?: BoardOp[]
}

/** How deep a question asks to go, as the most steps its answer may take: a yes/no or a short question 1, "where/what is
 *  X" 2, "why/how/explain/walk me through" 4, anything else 3. (The hint tells the agent; the page applies it to an answer
 *  it tours itself: src/next/work/tour.ts.) */
export function depthOf(question: string): number {
  const q = question.toLowerCase().replace(/[`*_]/g, '').trim()
  if (
    /\b(why|how|explain|walk me through|walk through|describe|what'?s wrong|problem|broken|in depth|deep dive)\b/.test(
      q,
    )
  )
    return 4
  if (/^(is|are|does|do|did|can|could|should|will|would|has|have|was|were|any)\b/.test(q)) return 1
  if (/\b(where|what is|what's|what are|which|who)\b/.test(q)) return 2
  return q.split(/\s+/).filter(Boolean).length <= 4 ? 1 : 3
}

/** What the page sends beside its words when they are said on the Board: the keys of what is drawn now, and `tour: true`
 *  from a page that shows tours (it sends it only to a server that says `board: 2`). Anything else there is ignored (never
 *  refused: a page newer than this server must still be heard, and an older page's `{ keys }` still is). */
const Ask = v.object({
  keys: v.pipe(v.array(v.pipe(v.string(), v.maxLength(200))), v.maxLength(400)),
  tour: v.optional(v.boolean()),
  // a box's title is cut to fit, never a reason to refuse: one long title (a pull request's own, on the root) took the
  // whole note away, and the agent then never drew or toured at all
  nodes: v.optional(
    v.pipe(
      v.array(
        v.object({
          k: v.pipe(v.string(), v.maxLength(200)),
          t: v.optional(
            v.pipe(
              v.string(),
              v.transform((t) => t.trim().slice(0, 60)),
            ),
          ),
        }),
      ),
      v.maxLength(400),
    ),
  ),
})

// the block: a fence named board, anywhere in the message (before or after the deck-next block)
const BLOCK = /\n?```board[ \t]*\n([\s\S]*?)\n```[ \t]*(?=\n|$)/g
// a visual's own block: ```visual <id>, an HTML fragment, ```
const VISUAL = /\n?```visual[ \t]+([^\s`]+)[ \t]*\n([\s\S]*?)\n```[ \t]*(?=\n|$)/g
/** The most visuals one message may allocate, and the longest fragment the agent may write for one. */
export const MAX_VISUALS = 3,
  VISUAL_MAX = 40_000

/** The message without its board and visual blocks: what every reader shows. */
export const withoutBoard = (text: string) =>
  text.includes('```board') || text.includes('```visual') ? text.replace(BLOCK, '').replace(VISUAL, '') : text

/** The visuals a message allocates (its board block's `visual` ops, in the array or in a tour's steps), at most
 *  MAX_VISUALS, each with the fragment the agent wrote for it in a ```visual <id> block (none: the maker draws it; one
 *  over VISUAL_MAX is dropped, a cut fragment would not parse). A visual block no op allocates is ignored. */
export function boardVisuals(text: string): { id: string; html?: string; title: string; brief?: string }[] {
  if (!text.includes('```board')) return []
  const ops: Extract<BoardOp, { op: 'visual' }>[] = []
  for (const m of text.matchAll(BLOCK)) {
    let raw: unknown
    try {
      raw = JSON.parse(m[1])
    } catch {
      continue
    }
    const xs = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as { tour?: unknown })?.tour)
        ? (raw as { tour: { ops?: unknown }[] }).tour.flatMap((t) => (Array.isArray(t?.ops) ? t.ops : []))
        : []
    for (const x of xs) {
      const r = v.safeParse(BoardOp, x)
      const o = r.success ? r.output : undefined
      if (o?.op === 'visual' && !ops.some((x) => x.id === o.id)) ops.push(o)
    }
  }
  const html = new Map<string, string>()
  for (const m of text.matchAll(VISUAL)) {
    const h = m[2].trim()
    if (h && h.length <= VISUAL_MAX && !html.has(m[1])) html.set(m[1], h)
  }
  return ops.slice(0, MAX_VISUALS).map((o) => ({
    id: o.id,
    title: o.title,
    ...(o.brief && { brief: o.brief }),
    ...(diagramOf(o.spec) ? { html: diagramHtml(diagramOf(o.spec)!) } : html.has(o.id) && { html: html.get(o.id) }),
  }))
}

/** The operations a message's board block holds, each checked: what is malformed is dropped, the rest kept in order (at
 *  most MAX_OPS). None when there is no block or it does not parse. */
export function boardOps(text: string): BoardOp[] | undefined {
  if (!text.includes('```board')) return undefined
  const out: BoardOp[] = []
  for (const m of text.matchAll(BLOCK)) {
    let raw: unknown
    try {
      raw = JSON.parse(m[1])
    } catch {
      continue
    }
    const xs = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as { tour?: unknown })?.tour)
        ? (raw as { tour: { ops?: unknown }[] }).tour.flatMap((t) => (Array.isArray(t?.ops) ? t.ops : []))
        : []
    for (const x of xs) {
      const r = v.safeParse(BoardOp, x)
      if (r.success && out.length < MAX_OPS) out.push(r.output)
    }
  }
  return out.length ? out : undefined
}

/** The tour a message's board block holds (`{ "tour": [...] }`), each step checked: a step whose place is not a key the page
 *  sent (or under one: the longest key that starts its path) is dropped, as is one malformed; its ops are checked as above.
 *  At most MAX_TOUR steps; none when no step stands. `keys` absent: the places are kept as written (the page judges them). */
export function boardTour(text: string, keys?: readonly string[]): TourStep[] | undefined {
  if (!text.includes('```board')) return undefined
  const known = keys && new Set(keys)
  const byId = keys && keyOfId(addressesOf(keys.map((key) => ({ key }))))
  const place = (k: string) => {
    if (!known || known.has(k)) return k
    for (let p = k; p.includes('/');) {
      p = p.slice(0, p.lastIndexOf('/'))
      if (known.has(p)) return p
    }
    return undefined
  }
  const out: TourStep[] = []
  for (const m of text.matchAll(BLOCK)) {
    let raw: unknown
    try {
      raw = JSON.parse(m[1])
    } catch {
      continue
    }
    const steps = (raw as { tour?: unknown })?.tour
    for (const x of Array.isArray(steps) ? steps : []) {
      const r = v.safeParse(TourStep, x)
      const say = r.success ? (r.output.text ?? r.output.say) : undefined
      // a step names its place by address (`node`, never invented: one the page sent, else the step is dropped) or, as an
      // older agent wrote it, by key (`at`: the longest key of its path)
      const node = r.success && r.output.node ? r.output.node : undefined
      // (no keys given, as when a run's message is read: the place is kept as written and the page judges it. A box or a
      // visual made in this same answer is a place too, by its id)
      const made = new Set(
        (Array.isArray(steps) ? steps : []).flatMap((t: { ops?: unknown }) =>
          (Array.isArray(t?.ops) ? t.ops : []).flatMap((o: { op?: unknown; id?: unknown }) =>
            (o?.op === 'box' || o?.op === 'visual') && typeof o.id === 'string' ? [o.id] : [],
          ),
        ),
      )
      const nodeKey = node ? (made.has(node) ? node : byId ? byId.get(node) : node) : undefined
      const at = !r.success || !say ? undefined : node ? nodeKey : r.output.at ? place(r.output.at) : undefined
      if (!r.success || !say || !at || out.length >= (node ? TOUR_CAP : MAX_TOUR)) continue
      const ops = (r.output.ops ?? [])
        .flatMap((o) => {
          const q = v.safeParse(BoardOp, o)
          return q.success ? [q.output] : []
        })
        .slice(0, MAX_OPS)
      out.push({
        at,
        ...(node && { node }),
        say,
        ...(r.output.title && { title: r.output.title }),
        ...(r.output.look && { look: r.output.look }),
        ...(ops.length && { ops }),
      })
    }
  }
  return out.length ? withVisualSteps(out) : undefined
}

/** A picture gets its own step: right after the step that makes it, the tour goes to the visual itself and looks in (it
 *  takes the board at its large size), so a picture is never left as a small tile beside what the guide points at. A step
 *  the agent already put on the visual looks in too. */
function withVisualSteps(steps: TourStep[]): TourStep[] {
  const made = new Set(steps.flatMap((s) => (s.ops ?? []).flatMap((o) => (o.op === 'visual' ? [o.id] : []))))
  const visited = new Set(steps.map((s) => s.at))
  return steps
    .flatMap((s): TourStep[] => [
      made.has(s.at) ? { ...s, look: 'in' } : s,
      ...(s.ops ?? []).flatMap((o): TourStep[] =>
        o.op === 'visual' && !visited.has(o.id)
          ? [{ at: o.id, node: o.id, say: (o.brief || o.title).slice(0, SAY_MAX), title: o.title, look: 'in' }]
          : [],
      ),
    ])
    .slice(0, TOUR_CAP)
}

// how the agent may allocate a visual and fill it (the rules the maker follows too: server/visuals.ts), and how it writes
// the board's words: the board has little room, so short plain sentences are part of the contract
export const VISUAL_RULES = `an HTML fragment: inline CSS and JS only, no network, no external files. Be inventive: an interactive explanation (click, drag, a slider that changes what happens), an animated walk through the code path, a chart, a small simulation or a game that teaches the point; choose what makes this one idea obvious and a little delightful. It must look designed: colours and fonts only from var(--bg) var(--fg-1) var(--fg-2) var(--fg-3) var(--line) var(--accent) var(--ok) var(--warn) var(--bad) var(--font) var(--mono); transparent background; no gradients, no shadows, 2px lines, corners of 6 to 8px, one accent, generous space. It must be responsive: it fills a wide frame (16:10, from 480 to 1200px wide) with width 100%, flex or grid, an svg with a viewBox, and nothing scrolls inside. It replaces words, it never adds them: at most 20 words in the whole picture besides the names of things, said on the marks themselves; no legend list, no numbered captions, no paragraph, no title (the board shows the title). Everything is readable at rest; controls are plain <button> and <input type="range"> (they are already styled); text is at least 12px and never a mark's colour; honours prefers-reduced-motion`
const VISUAL_HINT =
  `When a picture explains better than words, add {"op":"visual","id":NEW,"in":K,"title":…} and give it life one of three ways (at most ${MAX_VISUALS} visuals; a picture replaces words: do not also list in text what it shows). ` +
  `(1) Add "spec":SPEC to the op: Concierge draws and plays it in its own design. SPEC is ${DIAGRAM_HINT}. ` +
  `(2) Write it yourself, after the board block, in a fenced block \`\`\`visual NEW holding ${VISUAL_RULES} (at most ${VISUAL_MAX} characters). ` +
  `(3) Or add "brief" (what it must show) and Concierge's maker makes it while you go on. ` +
  `One picture for one thing: to redraw or improve a picture, give the SAME id as the old one and the new one takes its place. When a new picture makes an older one needless, also give {"op":"remove","id":OLD}. Never leave two pictures of the same thing on the board. ` +
  `The board has pages: the map, the Domain page (the work in the words of the business; its cards are the ids that start with "domain"), and one page for each picture. A step on a domain card turns to the Domain page. A step whose node is that NEW id turns to the picture's page: the board shows it alone and large while you say what to see or try in it, in one short sentence; a step on a map node turns back. `
const STE_HINT =
  'Write the board text in ASD-STE100 Simplified Technical English: one fact per sentence, at most 20 words, active voice, present tense, the same word for the same thing. '

// the most places told: a full map and the Domain page's cards after it
const KEYS_TOLD = 240
// the note's first and last words, so a reader of your words (the feed) can take it off again (dropBoardHint)
const HEAD = "(Asked from Concierge's Board.",
  TAIL = 'End of the Board note.)'
/** The note added to your words when they are said on the Board: how the agent may draw, and with which keys. Empty
 *  when the body carries no (valid) board field: the words go as they always did. */
export function boardHint(board: unknown, words = ''): string {
  const r = v.safeParse(Ask, board)
  if (!r.success) return ''
  const keys = [...new Set(r.output.keys.map((k) => k.trim()).filter(Boolean))].slice(0, KEYS_TOLD)
  if (r.output.tour) {
    const n = depthOf(words)
    // the addresses it may name (boardAddress.ts), each with the box's title: data to choose from, never to invent
    const titles = new Map((r.output.nodes ?? []).map((x) => [x.k, x.t]))
    const list = addressesOf(keys.map((k) => ({ key: k })))
      .map((a) => (titles.get(a.key) ? `${a.id} (${titles.get(a.key)})` : a.id))
      .join(', ')
    return (
      `\n\n${HEAD} Answer as you would anyway, in full. Then add one fenced block \`\`\`board holding {"tour":[…]}: your answer told again as a tour over the board, from the big picture to the exact spot, ` +
      (n === 1
        ? 'in 1 step (the question is short: one place, one short text). '
        : `in ${n === 2 ? '1 or 2' : `2 to ${n}`} steps (at most ${n}: fewer when the answer has fewer points; never pad). `) +
      `Each step is {"node":ID,"text":TEXT,"title":TITLE,"look":"in"|"out"|"stay"}: ID the node it is about, TEXT what to say there (at most ${SAY_MAX} characters, plain words, \`code\` and **bold** only), TITLE at most 6 words, look "in" to zoom to the place, "out" to show the whole map. ` +
      `The steps go in the order you visit the nodes, any order. A step may add "ops", the drawing operations: {"op":"note","at":K,"text":…} {"op":"box","id":NEW,"in":K,"title":…} {"op":"link","from":K,"to":K,"label":…} {"op":"visual","id":NEW,"in":K,"title":…,"brief":…}, K a key below. ` +
      VISUAL_HINT +
      STE_HINT +
      'ID is one of these node ids (never another): ' +
      (list || '(none)') +
      '. K is one of these keys: ' +
      (keys.length ? keys.join(', ') : '(none)') +
      '. ' +
      'Put the block before any deck-next block. ' +
      TAIL
    )
  }
  return (
    `\n\n${HEAD} Answer as you would anyway. After your answer you may add one fenced block \`\`\`board holding a JSON array of at most ${MAX_OPS} operations that show on the board what your answer is about: ` +
    '{"op":"focus","at":K} {"op":"expand","at":K} {"op":"collapse","at":K} {"op":"box","id":NEW,"in":K,"title":…,"text":…,"keep":bool} {"op":"note","at":K,"text":…,"keep":bool} {"op":"link","from":K,"to":K,"label":…,"keep":bool} {"op":"visual","id":NEW,"in":K,"title":…,"brief":…,"keep":bool} {"op":"remove","id":ID}. ' +
    VISUAL_HINT +
    STE_HINT +
    'K is one of these keys (or an id you made earlier): ' +
    (keys.length ? keys.join(', ') : '(none)') +
    '. ' +
    'Draw a box or a link only where it explains the answer, inside the part it belongs to; keep:true only for what stays true. Put the block before any deck-next block. ' +
    TAIL
  )
}
/** Your words as you wrote them: without the Board note (it is for the agent, not for the feed). */
export const dropBoardHint = (text: string) => {
  const i = text.indexOf(`\n\n${HEAD}`)
  if (i < 0) return text
  const j = text.indexOf(TAIL, i)
  return j < 0 ? text : text.slice(0, i) + text.slice(j + TAIL.length)
}
