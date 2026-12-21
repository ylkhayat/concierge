// The Explain board's arithmetic (ExplainBoard.tsx): which drawn block a path lands on, where the answer box goes beside
// a block, what a block answers from what is already loaded, which paths an answer names, and the tour's stops. Pure:
// no React, no DOM, so each is tested on its own (board.test.ts).

import type { BoardOp, TourStep } from '../../../shared/board.ts'
export type Block = { id: string; paths: string[] } // a block on the board and the paths it stands for
export type Rect = { x: number; y: number; w: number; h: number }
export type Side = 'right' | 'left' | 'below' | 'above' | 'centre'

const under = (p: string, root: string) => root === '' || p === root || p.startsWith(root + '/')

/** The block a path is drawn as: the block that is it, else the nearest drawn ancestor (the deepest block whose path
 *  holds it). None when nothing drawn holds it. */
export function blockFor(path: string, blocks: Block[]): string | undefined {
  let best: { id: string; depth: number } | undefined
  for (const b of blocks)
    for (const p of b.paths) {
      if (!under(path, p)) continue
      const depth = p === '' ? 0 : p.length + 1
      if (!best || depth > best.depth) best = { id: b.id, depth }
    }
  return best?.id
}

/** The blocks of several paths, each once, in the order of the paths. */
export const blocksFor = (paths: string[], blocks: Block[]) => [
  ...new Set(paths.map((p) => blockFor(p, blocks)).filter((x): x is string => !!x)),
]

/** Where the box goes beside a block, in the board's own pixels: at its right, else its left, else below, else above,
 *  wherever it fits whole without covering the block; never off the board (`pad` from every edge). With no room on any
 *  side, the side with the most room, as far from the block as the board allows. */
export function placeBox(
  block: Rect,
  area: { w: number; h: number },
  box: { w: number; h: number },
  gap = 16,
  pad = 12,
): { x: number; y: number; side: Side } {
  const w = Math.min(box.w, area.w - 2 * pad),
    h = Math.min(box.h, area.h - 2 * pad)
  const clampX = (x: number) => Math.max(pad, Math.min(area.w - pad - w, x))
  const clampY = (y: number) => Math.max(pad, Math.min(area.h - pad - h, y))
  const room = {
    right: area.w - pad - (block.x + block.w + gap),
    left: block.x - gap - pad,
    below: area.h - pad - (block.y + block.h + gap),
    above: block.y - gap - pad,
  }
  const at = {
    right: { x: block.x + block.w + gap, y: clampY(block.y - 8) },
    left: { x: block.x - gap - w, y: clampY(block.y - 8) },
    below: { x: clampX(block.x + block.w / 2 - w / 2), y: block.y + block.h + gap },
    above: { x: clampX(block.x + block.w / 2 - w / 2), y: block.y - gap - h },
  }
  for (const s of ['right', 'left'] as const) if (room[s] >= w) return { ...at[s], side: s }
  for (const s of ['below', 'above'] as const) if (room[s] >= h) return { ...at[s], side: s }
  const s = (['right', 'left', 'below', 'above'] as const).reduce((a, b) =>
    room[b] / (b === 'right' || b === 'left' ? w : h) > room[a] / (a === 'right' || a === 'left' ? w : h) ? b : a,
  )
  return { x: clampX(at[s].x), y: clampY(at[s].y), side: s }
}

/** Where the agent's pointer rests on a block: inside it, near the side the box is on (its tip is the point). */
export function pointerAt(block: Rect, side: Side): { x: number; y: number } {
  const inset = Math.min(22, block.w / 4, block.h / 3)
  if (side === 'left') return { x: block.x + inset, y: block.y + block.h * 0.55 }
  if (side === 'below') return { x: block.x + block.w * 0.55, y: block.y + block.h - inset }
  if (side === 'above') return { x: block.x + block.w * 0.55, y: block.y + inset }
  return { x: block.x + block.w - inset, y: block.y + block.h * 0.55 }
}

// --- what a block answers, from what is loaded --------------------------------------------------------------------------

export type Question = 'what' | 'changed' | 'why'
export type Answer = { title: string; body?: string; points?: string[] }
type NodeInfo = { summary: string; responsibilities: string[]; businessRole?: string }
type Touched = { path: string; change: 'added' | 'modified' | 'removed'; before?: string; after: string; why: string }
export type Known = {
  nodes: Record<string, NodeInfo>
  touched: Touched[]
  changes: { path: string; status: string }[]
  impact: { path: string; reason: string }[]
  dependents?: { path: string; imports: string }[]
}
/** A block as the answers read it: its name, the paths it stands for, and the line the board shows on it. */
export type Asked = { name: string; paths: string[]; summary?: string; role?: string }

const inside = (b: Asked, p: string) => b.paths.some((r) => under(p, r))
const short = (p: string, b: Asked) => {
  const r = b.paths.find((x) => under(p, x))
  return r && p !== r ? p.slice(r ? r.length + 1 : 0) : (p.split('/').pop() ?? p)
}

/** "What is this?", "What changed here?", "Why?" of a block, answered at once from the explanation already read: the
 *  codebase map's summary and responsibilities, what this PR changed under it (before and after), and why. */
export function answerFor(q: Question, b: Asked, k: Known): Answer {
  const info = b.paths.map((p) => k.nodes[p]).find(Boolean)
  const exact = b.paths.map((p) => k.touched.find((t) => t.path === p)).find(Boolean)
  const touchedIn = k.touched.filter((t) => inside(b, t.path))
  const changesIn = k.changes.filter((c) => inside(b, c.path))
  const impactIn = k.impact.filter((i) => inside(b, i.path))
  if (q === 'what') {
    const body = info?.summary ?? b.summary
    return {
      title: `What ${b.name} is`,
      body: body
        ? `${body}${(info?.businessRole ?? b.role) && (info?.businessRole ?? b.role) !== body ? `\n\n${info?.businessRole ?? b.role}` : ''}`
        : undefined, // no summary: nothing (no sentence saying so)
      ...(info?.responsibilities.length ? { points: info.responsibilities.slice(0, 5) } : {}),
    }
  }
  if (q === 'changed') {
    if (exact)
      return {
        title: `${exact.change === 'added' ? 'Added' : exact.change === 'removed' ? 'Removed' : 'Changed'}: ${b.name}`,
        body: `${exact.before ? `**Before** ${exact.before}\n\n` : ''}**After** ${exact.after}`,
      }
    if (changesIn.length) {
      const said = (p: string) => k.touched.find((t) => t.path === p)?.after
      return {
        title: `${changesIn.length} file${changesIn.length === 1 ? '' : 's'} changed in ${b.name}`,
        points: changesIn
          .slice(0, 6)
          .map((c) => `\`${short(c.path, b)}\` ${c.status}${said(c.path) ? `: ${said(c.path)}` : ''}`),
        ...(changesIn.length > 6 ? { body: `and ${changesIn.length - 6} more` } : {}),
      }
    }
    if (impactIn.length)
      return {
        title: `${b.name} did not change`,
        body: 'It depends on what did:',
        points: impactIn.slice(0, 4).map((i) => `\`${short(i.path, b)}\` ${i.reason}`),
      }
    const dep = k.dependents?.filter((d) => inside(b, d.path)) ?? []
    if (dep.length)
      return {
        title: `${b.name} did not change`,
        body: `It imports ${[...new Set(dep.map((d) => `\`${d.imports.split('/').pop()}\``))].join(', ')}, which did.`,
      }
    return { title: `${b.name} did not change`, body: 'This PR leaves it as it was.' }
  }
  if (exact) return { title: `Why ${b.name} changed`, body: exact.why }
  const whys = [...new Set(touchedIn.map((t) => t.why).filter(Boolean))]
  if (whys.length) return { title: `Why ${b.name} changed`, points: whys.slice(0, 4) }
  if (impactIn.length) return { title: `Why ${b.name} is involved`, points: impactIn.slice(0, 4).map((i) => i.reason) }
  if (changesIn.length)
    return { title: `Why ${b.name} changed`, body: 'The explanation does not say why for these files.' }
  return { title: `${b.name} did not change`, body: 'Nothing here changed, so there is no why to give.' }
}

/** The question a click on a block answers first: what changed, where something did; else what it is. */
export const firstQuestion = (b: Asked, k: Known): Question =>
  k.changes.some((c) => inside(b, c.path)) ? 'changed' : 'what'

// --- the paths an answer names ---------------------------------------------------------------------------------------

/** The known paths a text names: written whole (`server/seats.ts`), by a file's name alone (`seats.ts`) when only one
 *  known path ends so, or as a folder (`server/billing/`). In the order they are named, each once. */
export function pathsIn(text: string, known: string[]): string[] {
  const out: string[] = []
  const add = (p?: string) => {
    if (p && !out.includes(p)) out.push(p)
  }
  for (const m of text.matchAll(/[\w@.-]+(?:\/[\w@.-]+)*\/?/g)) {
    const t = m[0].replace(/[.,:;]+$/, '').replace(/\/$/, '')
    if (!t.includes('/') && !/\.\w{1,5}$/.test(t)) continue // a word, not a path
    if (known.includes(t)) {
      add(t)
      continue
    }
    const ends = known.filter((k) => k.endsWith('/' + t))
    if (ends.length === 1) {
      add(ends[0])
      continue
    }
    if (t.includes('/') && known.some((k) => k.startsWith(t + '/'))) add(t)
  }
  return out
}

// --- the tour's stops ------------------------------------------------------------------------------------------------

type TourIn = {
  steps: {
    title: string
    kind: string
    what?: string
    why?: string
    check?: string[]
    narrative?: string
    lookFor?: string[]
    paths: string[]
  }[]
  outOfScope: { path: string; reason: string }[]
}
export type Stop =
  | { key: 'story' }
  | { key: string; kind: string; title: string; what?: string; why?: string; check: string[]; paths: string[] }

/** The story first, then each step, then what does not belong (when anything is flagged). */
export function stopsOf(t: TourIn | undefined): Stop[] {
  if (!t) return [{ key: 'story' }]
  return [
    { key: 'story' },
    ...t.steps.map((s, i) => ({
      key: `s${i}`,
      kind: s.kind,
      title: s.title,
      what: s.what ?? s.narrative,
      why: s.why,
      check: s.check ?? s.lookFor ?? [],
      paths: s.paths,
    })),
    ...(t.outOfScope.length
      ? [
          {
            key: 'scope',
            kind: 'scope',
            title: 'Out of scope',
            what: t.outOfScope.map((x) => `\`${x.path}\` ${x.reason}`).join('\n\n'),
            check: [],
            paths: t.outOfScope.map((x) => x.path),
          },
        ]
      : []),
  ]
}

// --- the Board slide's history: the exchanges drawn on the board, the checkpoints of the strip beside it ----------------

type Item = {
  at: string
  kind: string
  text: string
  lane?: string
  who?: string
  costUsd?: number
  board?: BoardOp[]
  tour?: TourStep[]
  visuals?: { id: string; ref: string }[] // shared/board.ts has this on Activity once the server branch is merged
}
export const plain = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`>#|]+/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
/** The chapter a feed line opens (the Activity's own key for it: src/chapters.ts chaptersOf), so a checkpoint goes to it. */
export const chapterKey = (a: Item) => `${a.at}|${a.text}`

// (an identifier's underscores stay: meeting_done)
const soft = (s: string) =>
  s
    .replace(/[*`>|]+|#+(?=\s|$)/g, '')
    .replace(/(^|\s)_+|_+(?=\s|$|[.,;:!?])/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
/** The first sentence a text says: its first line that is more than a heading's "Done", without markdown. */
export function firstSentence(text: string): string {
  const lines = text
    .replace(/```[\s\S]*?```/g, '\n')
    .split('\n')
    .map((l) => soft(l.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/^#+\s*/, '')))
    .filter((l) => l && !/^(done|summary|result|update|status|ok|okay|sure|alright|great|here it is)[.!:]?$/i.test(l))
  const l = lines[0] ?? ''
  return (l.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? l).trim()
}

const FILLER = new Set([
  'the',
  'a',
  'an',
  'my',
  'your',
  'our',
  'its',
  'this',
  'these',
  'those',
  'now',
  'still',
  'just',
  'already',
  'all',
  'also',
  'really',
  'current',
  'currently',
  'again',
  'here',
])
const PRONOUN = /^(i|we|i've|i'm|i'll|we've|we're|i have|i also|it)\s+/i
const FILLERS = /^(the|a|an|this|that|my|your)\s+/i
const QUESTION =
  /^(should|shall|do|does|did|can|could|would|will|is|are|was|were|how many|how much|how|what|which|why|where|when|who|i|we|you)\s+/i
const cap = (s: string) => (/^[a-z][a-z'’]*(\s|$|,)/.test(s) ? s[0].toUpperCase() + s.slice(1) : s)
const low = (s: string) => s.replace(/^([A-Z])([a-z]+)\b/, (_, a: string, b: string) => a.toLowerCase() + b) // after a "You: "
let CHARS = 30 // (the room a gist has, in characters: gist's `chars`, for the call it is in)
const tooLong = (w: string[], most: number) => w.length > most || w.join(' ').length > CHARS
const PREP = /^(in|on|at|for|to|of|with|by|from|into|onto|about|across|under|over|via|per|than|until)$/i
/** A word a phrase never ends on: a little word, a possessive, a conjunction, an article. */
const ENDS =
  /^(on|in|at|for|to|of|with|and|or|but|by|from|into|until|toward|towards|about|after|before|over|under|across|per|via|than|the|a|an|is|are|was|were|its|their|his|her|my|your|our|[\w-]+(?:'s|’s))$/i

/** What a line of the conversation is about, in two to four words that carry its content: "Rebased, pushed", "CI red",
 *  "Nothing changed", "You chose: fix test", "Meeting_done guard built". Made from its first sentence: an action's name
 *  before a colon goes, the first clause is kept, "X is Y" says "X Y", "did A and did B" says "A, B", fillers go. */
export function gist(text: string, most = 4, own: string[] = [], chars = 30): string {
  const more = itemsAfterLeadIn(text) - 1
  const was = CHARS
  CHARS = Math.max(10, chars - (more > 0 ? 3 : 0))
  try {
    const g = gist0(dropOwn(leadIn(text), own), most)
    return more > 0 ? `${g} +${more}` : g
  } finally {
    CHARS = was
  }
}
// "Go ahead with: - post the reply - mark 4980 ready": a lead-in ending in a colon says nothing; its first item does
const LEAD = /^\s*([^\n:]{0,40}):\s*(?:\n\s*)?(?:[-*•+]|\d+[.)])\s+/
const itemsOf = (text: string) =>
  text
    .replace(LEAD, '')
    .split(/\n\s*(?:[-*•+]|\d+[.)])\s+|\s+-\s+(?=[A-Z])/)
    .map((x) => x.trim())
    .filter(Boolean)
function leadIn(text: string): string {
  return LEAD.test(text) ? (itemsOf(text)[0] ?? text) : text
}
function itemsAfterLeadIn(text: string): number {
  return LEAD.test(text) ? itemsOf(text).length : 1
}
/** The page's own ticket or PR said in its own lines says nothing there: "WA-1524 stays In Progress" is "Stays in progress". */
function dropOwn(text: string, own: string[]): string {
  let t = text
  for (const id of own.filter(Boolean))
    t = t.replace(
      new RegExp(`(^|[\\s(])(?:${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[\\s.,;:!?)'’])`, 'gi'),
      '$1',
    )
  return t.replace(/[ \t]{2,}/g, ' ').trim()
}
function gist0(text: string, most: number): string {
  let s = firstSentence(text).replace(/[.!]+$/, '')
  const ask = s.endsWith('?')
  s = s.replace(/\?+$/, '')
  const pre = /^(you (?:chose|picked)|smart [a-z]+|[a-z][\w-]*(?: [\w-]+){0,3}):\s*(.+)$/i.exec(s)
  if (pre && /^you /i.test(pre[1])) return `You chose: ${core(pre[2], Math.max(1, most - 2)).toLowerCase()}`
  if (pre) s = pre[2]
  if (ask) {
    s = s.replace(QUESTION, '').replace(QUESTION, '').replace(FILLERS, '')
    s = s.split(/\s(?:should|would|could|can|will|do|does|did|is|are|was|were|has|have)\s/i)[0] // what it asks about, not how
  }
  if (s.split(/\s+/).length <= 3 && s.length <= 30) return cap(s) // short already: as it was said
  return core(s, most, ask)
}
function core(s: string, most: number, ask = false): string {
  let c = s
    .split(/[,;:—–()]|\s-\s|\s(?:then|but|so|because|which|while|since|until|after|before|though|as)\s/i)[0]
    .trim()
  c = c
    .replace(
      /(^|\s)(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}(?=$|[\s.,;:])|(^|\s)\d{6,}(?=$|[\s.,;:])|\s\d{4,5}$/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim() // shas and long numbers say nothing here (ids like WA-1524, #4980 stay whole)
  // "X is Y", "X has changed": X and Y
  const m =
    /^(.*?)\b(?:is|are|was|were|has been|have been|had been|has|have|got)\s+((?:not\s+)?)(?:(?:still|now|already|all|just|been|fully)\s+)*([a-z][\w-]*)\b/i.exec(
      c,
    )
  const subject =
    m &&
    m[1]
      .trim()
      .replace(/\s+(?:that|which|who)\b.*$/i, '')
      .replace(/\s+(?:you|i|we|they|he|she)\s+\w+$/i, '')
      .split(/\s+/)
      .filter((w) => w && !FILLER.has(w.toLowerCase()))
  if (m && subject?.length && !/^(there|it|this|that|what|which)$/i.test(subject[0])) {
    let w = [...subject.slice(-2), ...(m[2] ? ['not'] : []), m[3]]
    while (w.length > 2 && tooLong(w, most)) w = w.slice(1)
    return cap(w.join(' '))
  }
  // "did A and did B": "A, B" when each is a word, else the first
  const parts = c.split(/\s+and\s+/i)
  if (parts.length > 1)
    c = parts.every((p) => p.trim().split(/\s+/).length === 1) ? parts.map((p) => p.trim()).join(', ') : parts[0]
  c = c.replace(PRONOUN, '').replace(PRONOUN, '')
  const w = c.split(/\s+/).filter((x) => x && !FILLER.has(x.toLowerCase()))
  if (ask) {
    // a question: what it is about, its first words
    while (w.length > 1 && tooLong(w, most)) w.pop()
    while (w.length > 1 && ENDS.test(w.at(-1)!)) w.pop()
    return cap(w.join(' ').replace(/,$/, ''))
  }
  // the head (what was done to what) before its first preposition; the rest only when the whole still fits
  const pi = w.findIndex((x, i) => i > 0 && PREP.test(x))
  let head = pi > 0 ? w.slice(0, pi) : w
  const tail = pi > 0 ? w.slice(pi) : []
  if (tail.length && !tooLong(w, most + 1) && !ENDS.test(w.at(-1)!)) return cap(w.join(' ').replace(/,$/, ''))
  // too long: the words between the verb and its noun go first (modifiers), never the noun
  const soft = (x: string, i: number, all: string[]) =>
    i > 0 &&
    i < all.length - 1 &&
    (/ly$|^(only|new|old|whole|other|same|current|both)$/i.test(x) || /(?:ed|en)$/i.test(x))
  for (let i = head.findIndex(soft); head.length > 2 && tooLong(head, most) && i > 0; i = head.findIndex(soft))
    head = head.filter((_, j) => j !== i)
  while (head.length > 2 && tooLong(head, most)) head = [head[0], ...head.slice(2)]
  while (head.length > 1 && tooLong(head, most)) head = head.slice(0, -1)
  while (head.length > 1 && ENDS.test(head.at(-1)!)) head = head.slice(0, -1) // never ends waiting for its noun
  // someone the words are for ("in Martin's thread"): "to Martin"
  const who = /^([A-Z][a-z]+)(?:'s|’s)$/.exec(tail.find((x) => /^[A-Z][a-z]+(?:'s|’s)$/.test(x)) ?? '')?.[1]
  if (who && !tooLong([...head, 'to', who], most)) head = [...head, 'to', who]
  return cap(head.join(' ').replace(/,$/, ''))
}
const nothing = (t: string) => /^(nothing (?:has )?changed|no changes?\b|nothing new|nothing to (?:do|change))/i.test(t)

/** One exchange of the conversation as the board shows it: your words and the agent's latest words after them, or a run
 *  nobody asked for in words (a Smart rebase, a review) and what it ended with. `ops`: what the agent drew with it. */
export type Exchange = {
  key: string
  n: number
  kind: 'you' | 'run'
  ask: string
  at: string
  reply?: string
  index: number
  chapter?: string // the Activity's chapter it is in
  failed?: boolean
  ops?: BoardOp[]
  tour?: TourStep[]
  visuals?: { id: string; ref: string }[] // each visual its ops draw: where it is served (/api/visuals/:ref)
}
export function exchangesOf(feed: Item[]): Exchange[] {
  const out: Exchange[] = []
  let chapter: string | undefined, run: { a: Item; i: number } | undefined, cur: Exchange | undefined
  feed.forEach((a, i) => {
    if (a.kind === 'section') {
      chapter = chapterKey(a)
      run = { a, i }
      cur = undefined
      return
    }
    if (a.kind === 'you') {
      if (!plain(a.text ?? '')) return
      run = undefined
      out.push(
        (cur = { key: `${a.at}|${i}`, n: out.length + 1, kind: 'you', ask: a.text, at: a.at, index: i, chapter }),
      )
      return
    }
    const says = (a.kind === 'text' || a.kind === 'result' || a.kind === 'error') && plain(a.text ?? '')
    if (!says) return
    if (run) {
      out.push(
        (cur = {
          key: `${run.a.at}|${run.i}`,
          n: out.length + 1,
          kind: 'run',
          ask: run.a.text,
          at: run.a.at,
          index: run.i,
          chapter,
        }),
      )
      run = undefined
    }
    if (!cur) return
    if (a.kind === 'error') cur.failed = true
    else if (a.kind === 'text' || !cur.reply) cur.reply = a.text
    if (a.tour?.length) cur.tour = a.tour // (the agent's own tour: Board.tsx shows it as it is)
    if (a.board?.length) cur.ops = a.board // (the result repeats the last message's block: the last one stands)
    if (a.visuals?.length)
      cur.visuals = [...(cur.visuals ?? []).filter((v) => !a.visuals!.some((w) => w.id === v.id)), ...a.visuals]
  })
  return out
}

/** A line of the strip beside the board: one thing that happened, in a few words that say what. */
export type CheckIcon =
  | 'done'
  | 'failed'
  | 'you'
  | 'asked'
  | 'replied'
  | 'push'
  | 'rebase'
  | 'publish'
  | 'ci-red'
  | 'ci-green'
  | 'comments'
  | 'approved'
  | 'merged'
  | 'working'
  | 'nothing'
  | 'intent'
  | 'understanding'
export type Checkpoint = {
  key: string
  icon: CheckIcon
  label: string
  at: string
  index: number
  full: string // its first sentence, whole (the row's tip)
  chapter?: string // the Activity's chapter it goes to
  exchange?: string // the exchange it is part of (its pin on the board)
  times?: number // the same thing, so many times in a row
  live?: boolean // the run at work now (a spinner)
  byYou?: boolean // what you asked for and what came of it, as one line (its outcome, marked as asked by you)
}
const runIcon = (label: string, text: string): CheckIcon =>
  /rebase/i.test(label + ' ' + text.slice(0, 80)) ? 'rebase' : /publish|push/i.test(label) ? 'publish' : 'done'

/** The conversation's history as the strip says it, oldest first: a run as one line (its outcome; a spinner while it
 *  works), your words, what the agent answered or asked, and what happened outside (a push, the checks, comments).
 *  The same line again just after is counted ("×3"), not repeated. */
export function checkpointsOf(
  feed: Item[],
  working?: { since?: string },
  own: string[] = [],
  chars = 30,
): Checkpoint[] {
  // (`chars`: the room a line has; what goes before a gist ("You: ") takes from it)
  const G = (t: string, most?: number, pre = 0) => gist(t, most, own, chars - pre)
  const out: Checkpoint[] = []
  const xs = new Map(exchangesOf(feed).map((x) => [x.index, x]))
  let chapter: string | undefined, run: { a: Item; i: number; x?: Exchange } | undefined, you: Exchange | undefined
  let reply: { a: Item; i: number } | undefined, mid: { a: Item; i: number } | undefined // (mid: what a run said last before your words)
  const add = (c: Omit<Checkpoint, 'key'>) => {
    const prev = out.at(-1)
    if (prev && prev.label === c.label && prev.icon === c.icon) {
      prev.times = (prev.times ?? 1) + 1
      prev.at = c.at
      prev.index = c.index
      return
    }
    // "Anything new?" "Nothing changed", again and again: the asking folds into the count too
    const before = out.at(-2)
    if (c.icon === 'nothing' && prev?.icon === 'you' && before?.icon === 'nothing') {
      out.pop()
      before.times = (before.times ?? 1) + 1
      before.at = c.at
      before.index = c.index
      before.exchange = c.exchange
      return
    }
    out.push({ key: `${c.at}|${c.index}`, ...c })
  }
  const said = (a: Item, i: number, x: Exchange | undefined) => {
    const full = firstSentence(a.text)
    const asked = /\?\s*$/.test(plain(a.text)) && !a.lane
    const g = asked
      ? G(
          plain(a.text)
            .split(/(?<=[.!])\s+/)
            .findLast((s) => s.endsWith('?')) ?? a.text,
          2,
          11,
        )
      : G(a.text)
    // (a lane's note: its icon says which, the words keep the room; the tip says it whole)
    const lane = a.lane === 'intent' ? 'Intent: ' : a.lane === 'understanding' ? 'Understanding: ' : ''
    // you asked for some work and it was done: one line, what came of it (your words stay their own line when they were a
    // choice: an answer to its question, "You chose …")
    const prev = out.at(-1),
      before = out.at(-2)
    if (
      !asked &&
      !lane &&
      x &&
      prev?.icon === 'you' &&
      prev.exchange === x.key &&
      !/^you chose/i.test(prev.label) &&
      before?.icon !== 'asked' &&
      g &&
      !nothing(g)
    ) {
      Object.assign(prev, {
        icon: 'done' as const,
        label: g,
        full: `${prev.full} → ${full}`,
        at: a.at,
        index: i,
        byYou: true,
      })
      return
    }
    add(
      nothing(g)
        ? { icon: 'nothing', label: 'Nothing changed', full, at: a.at, index: i, chapter, exchange: x?.key }
        : {
            icon: asked ? 'asked' : a.lane === 'intent' || a.lane === 'understanding' ? a.lane : 'replied',
            label: asked ? `Asked you: ${low(g)}` : g,
            full: lane ? `${lane}${full}` : full,
            at: a.at,
            index: i,
            chapter,
            exchange: x?.key,
          },
    )
  }
  const flush = () => {
    if (reply && you) said(reply.a, reply.i, you)
    reply = undefined
  }
  feed.forEach((a, i) => {
    const t = plain(a.text ?? '')
    if (a.kind === 'section') {
      flush()
      chapter = chapterKey(a)
      you = undefined
      mid = undefined
      run = { a, i }
      return
    }
    if (a.kind === 'you') {
      if (!t) return
      flush()
      if (mid && /\?\s*$/.test(plain(mid.a.text)))
        said(
          mid.a,
          mid.i,
          [...xs.values()].find((e) => e.index === run?.i),
        ) // it asked you mid-run
      run = undefined
      mid = undefined
      you = xs.get(i)
      const q = /\?\s*$/.test(t),
        g = G(a.text, 3, 6)
      add({
        icon: 'you',
        label: /^you chose/i.test(g) ? g : `You: ${low(g)}${q ? '?' : ''}`,
        full: firstSentence(a.text),
        at: a.at,
        index: i,
        chapter,
        exchange: you?.key,
      })
      return
    }
    if (a.kind === 'text' && you) {
      if (t) reply = { a, i }
      return
    }
    if (a.kind === 'text' && run) {
      if (t) mid = { a, i }
      return
    }
    if ((a.kind === 'result' || a.kind === 'error') && you) {
      if (a.kind === 'error') {
        flush()
        add({
          icon: 'failed',
          label: `Failed: ${G(a.text, 3, 8)}`,
          full: firstSentence(a.text),
          at: a.at,
          index: i,
          chapter,
          exchange: you.key,
        })
      } else {
        if (firstSentence(a.text)) reply = { a, i }
        flush()
      }
      you = undefined
      return
    }
    if ((a.kind === 'result' || a.kind === 'error') && run) {
      const x = [...xs.values()].find((e) => e.index === run!.i),
        label = run.a.text
      const g = G(a.text) || `${label} done`
      add(
        a.kind === 'error'
          ? {
              icon: 'failed',
              label: `${G(label, 2)} failed`,
              full: firstSentence(a.text),
              at: a.at,
              index: i,
              chapter,
              exchange: x?.key,
            }
          : nothing(g)
            ? {
                icon: 'nothing',
                label: 'Nothing changed',
                full: firstSentence(a.text),
                at: a.at,
                index: i,
                chapter,
                exchange: x?.key,
              }
            : {
                icon: runIcon(label, a.text),
                label: g,
                full: firstSentence(a.text),
                at: a.at,
                index: i,
                chapter,
                exchange: x?.key,
              },
      )
      run = undefined
      return
    }
    if (a.kind === 'event') {
      const n = (re: RegExp) => re.exec(t)?.[1]
      const ev = (icon: CheckIcon, label: string) =>
        add({ icon, label, full: firstSentence(a.text), at: a.at, index: i, chapter })
      const c = n(/(\d+)\s+commits?/i),
        f = n(/(\d+)\s+(?:tests?|checks?|jobs?)\b/i),
        k = n(/(\d+)\s+(?:new\s+)?(?:comments?|threads?)/i)
      if (/\bpush(ed)?\b/i.test(t)) ev('push', c ? `Pushed ${c} commit${c === '1' ? '' : 's'}` : 'Pushed')
      else if (/\b(ci|checks?|tests?)\b/i.test(t) && /fail|red|broke/i.test(t))
        ev('ci-red', f ? `CI red: ${f} ${/check/i.test(t) ? 'check' : 'test'}${f === '1' ? '' : 's'}` : 'CI red')
      else if (/\b(ci|checks?)\b/i.test(t) && /pass|green/i.test(t)) ev('ci-green', 'CI green')
      else if (/\bmerged\b/i.test(t)) ev('merged', 'Merged')
      else if (/\bapproved\b/i.test(t)) ev('approved', 'Approved')
      else if (/\bcomments?\b|\breview(ed)?\b|\bthreads?\b/i.test(t))
        ev(
          'comments',
          k
            ? `Review: ${k} ${/thread/i.test(t) ? 'threads' : 'comments'}`
            : /\breview/i.test(t) && !/comment/i.test(t)
              ? 'Reviewed'
              : 'New comments',
        )
    }
  })
  // what is still open: your words being answered, or a run at work
  if (working) {
    if (reply && you) said(reply.a, reply.i, you)
    const x = run && [...xs.values()].find((e) => e.index === run!.i)
    out.push({
      key: 'live',
      icon: 'working',
      label: run ? `${G(run.a.text, 3)}…` : 'Working…',
      full: run ? run.a.text : 'The agent is at work',
      at: working.since ?? run?.a.at ?? '',
      index: feed.length - 1,
      chapter,
      live: true,
      exchange: x?.key ?? you?.key,
    })
  } else flush()
  return out
}

/** The history's totals, for the calm line over a short strip: since when, how many exchanges, what it cost (each
 *  run's result says the session's total so far: a run costs its total minus the one before). */
export function totalsOf(feed: Item[]): { since?: string; exchanges: number; cost: number } {
  // each chapter's last total, in order; a total lower than the one before started a new session
  const totals: number[] = []
  let open = false
  for (const a of feed) {
    if (a.kind === 'section') {
      open = false
      continue
    }
    if (a.costUsd == null) continue
    if (open) totals[totals.length - 1] = a.costUsd
    else {
      totals.push(a.costUsd)
      open = true
    }
  }
  const cost = totals.reduce((sum, t, i) => sum + (i && t >= totals[i - 1] ? t - totals[i - 1] : t), 0)
  return {
    since: feed.find((a) => a.at)?.at,
    exchanges: exchangesOf(feed).filter((x) => x.kind === 'you').length,
    cost: Math.round(cost * 100) / 100,
  }
}

/** What a box of the board says when you click it: an area of the change answers from the explanation; the others say
 *  what they hold. */
export function nodeAnswer(
  n: { title: string; sub?: string; body?: string; points?: string[]; paths?: string[]; kind: string },
  q: Question,
  k?: Known,
): Answer {
  if ((n.kind === 'folder' || n.kind === 'file') && n.paths?.length && k)
    return answerFor(q, { name: n.title, paths: n.paths }, k)
  // (each thing once: a sentence the body says already is not said again in the title)
  return {
    title: n.sub && !(n.body ?? '').includes(n.sub) ? `${n.title}: ${n.sub}` : n.title,
    ...(n.body ? { body: n.body } : {}),
    ...(n.points?.length ? { points: n.points } : {}),
  }
}
