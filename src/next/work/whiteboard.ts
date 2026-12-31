// The Board slide's structure (Board.tsx), pure and tested (whiteboard.test.ts). The board always holds the same few
// components (the change, its checks, its review, the open questions; a ticket and its agent), each a tree of boxes:
// folders and files, checks, threads, questions. What the agent draws (shared/board.ts: boxes, notes, links, focus,
// expand, collapse, remove) is a fold over the conversation's exchanges in order, with your own keeps and removals on top:
// no storage of its own. The layout places every visible box from which ones are open and which one is focused, so the
// whole always fits the board without a scroll.
import type { BoardOp } from '../../../shared/board.ts'
import { pathsIn, type Rect } from './board.ts'

export type Tone = 'ok' | 'wait' | 'fail' | 'run' | 'idle'
export type Kind = 'component' | 'folder' | 'file' | 'check' | 'thread' | 'question' | 'item' | 'drawn' | 'visual'
/** What the agent may draw: the shared ops, and a visual (a spot under `in` for a small themed HTML explainer, made by the
 *  agent or by Concierge's maker and served at /api/visuals/:ref). */
// shared/board.ts has this op once the server branch is merged
export type VisualOp = { op: 'visual'; id: string; in: string; title: string; brief?: string; keep?: boolean }
export type Op = BoardOp | VisualOp
/** A visual's ref, by its id: fixed when the message was parsed (the feed line's `visuals`). */
export type VisualRef = { id: string; ref: string }
/** What the agent drew itself (a box or a visual): kept on the board as the talk goes, never folded into "+N more". */
export const isDrawn = (n?: { kind: Kind }) => n?.kind === 'drawn' || n?.kind === 'visual'
/** A box of the board. `parent`: the component or box it is inside (none: a component). `paths`: what it stands for in
 *  the code; `body`, `points`: what it says when clicked. */
export type WNode = {
  key: string
  parent?: string
  kind: Kind
  title: string
  sub?: string
  tone?: Tone
  body?: string
  points?: string[]
  paths?: string[]
  keep?: boolean
  text?: string
  open?: { label: string; go: () => void; icon?: 'open' | 'run' } // where it leads (a ticket's PR: its page; none yet: the run that opens one)
  quiet?: boolean // a place for what is not there yet (dashed, faint)
  // review feedback (feedback.ts): a concern's state and who asked, the file box it points at, what happened to it
  state?: import('./feedback.ts').ConcernState
  who?: { login: string; avatar?: string }
  pointsAt?: string
  upd?: import('./feedback.ts').Update['kind']
  said?: string
  full?: string // a review thread's first comment, whole
  gist?: string // …and in one sentence, when it is long
  hunk?: string
  url?: string
  thread?: number
  lines?: string
  draft?: string
  turns?: import('./feedback.ts').Concern['turns'] // your turns on the thread, and the agent's conclusion
  log?: import('./feedback.ts').Update[]
  finding?: { sev: import('../../../shared/findings.ts').Sev; dropped: boolean } // a finding of the review (check.ts): its card says its mark, place and headline
  sev?: string
  rounds?: number // a review thread's severity word and how many rounds it took
  term?: import('./mindmap.ts').Term
  red?: number
  endorse?: { login: string; avatar?: string }[] // the map (mindmap.ts): the Term it is; who stands behind a concern
  bar?: import('./feedback.ts').ConcernState[]
  people?: { login: string; avatar?: string; state: string }[] // the Review's head: one segment per concern, who reviews
  prs?: import('./stackRoles.ts').Pinned[] // a whole stack's page: the PRs that serve this part, coloured by what they do
  visual?: { brief?: string; ref?: string } // a visual: what it must show, and where it is served (none: a server too old to make it)
}

// --- the components' boxes -------------------------------------------------------------------------------------------

/** A change's files as nested boxes inside `parent`: folders, then their files; a folder holding only one folder is
 *  one box ("server/billing"). Keys are the paths. */
export function changeNodes(changes: { path: string; status: string }[], parent = 'change'): WNode[] {
  type T = { kids: Map<string, T>; files: { path: string; status: string }[] }
  const root: T = { kids: new Map(), files: [] }
  for (const c of changes) {
    const parts = c.path.split('/'),
      dirs = parts.slice(0, -1)
    let t = root
    for (const d of dirs) {
      if (!t.kids.has(d)) t.kids.set(d, { kids: new Map(), files: [] })
      t = t.kids.get(d)!
    }
    t.files.push(c)
  }
  const count = (t: T): number => t.files.length + [...t.kids.values()].reduce((n, k) => n + count(k), 0)
  const out: WNode[] = []
  const walk = (t: T, at: string, under: string) => {
    for (const [name, k0] of [...t.kids].sort((a, b) => count(b[1]) - count(a[1]))) {
      let k = k0,
        title = name,
        path = at ? `${at}/${name}` : name
      while (!k.files.length && k.kids.size === 1) {
        const [n, kk] = [...k.kids][0]
        title += `/${n}`
        path += `/${n}`
        k = kk
      }
      const n = count(k)
      out.push({
        key: path,
        parent: under,
        kind: 'folder',
        title,
        sub: `${n} file${n === 1 ? '' : 's'}`,
        paths: [path],
        tone: 'run',
      })
      walk(k, path, path)
    }
    for (const f of t.files)
      out.push({
        key: f.path,
        parent: under,
        kind: 'file',
        title: f.path.split('/').pop()!,
        sub: f.status,
        paths: [f.path],
        tone: f.status === 'added' ? 'ok' : f.status === 'removed' ? 'fail' : 'run',
      })
  }
  walk(root, '', parent)
  return out
}

/** The tree: every box by its key, each one's children in order, the components (roots) in order. */
export type Tree = { nodes: Map<string, WNode>; kids: Map<string, string[]>; roots: string[] }
export function treeOf(nodes: WNode[]): Tree {
  const map = new Map<string, WNode>(),
    kids = new Map<string, string[]>(),
    roots: string[] = []
  for (const n of nodes) {
    if (map.has(n.key) || (n.parent && !map.has(n.parent))) continue // a box whose parent is not drawn yet (or twice): not drawn
    map.set(n.key, n)
    if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n.key])
    else roots.push(n.key)
  }
  return { nodes: map, kids, roots }
}
export const pathTo = (t: Tree, key: string): string[] => {
  const out: string[] = []
  for (let k: string | undefined = key; k && t.nodes.has(k); k = t.nodes.get(k)!.parent) out.unshift(k)
  return out
}
export const rootOf = (t: Tree, key: string) => pathTo(t, key)[0]

// --- what an exchange is about, read from its words (always on: no agent needed) ------------------------------------

type Talk = { kind: 'you' | 'run'; ask: string; reply?: string; failed?: boolean }
/** What the board does for an exchange without the agent's own drawing: the boxes its words name (paths, check names,
 *  thread numbers): the first focused, the others opened; what it did (rebased, published, the checks' state): a
 *  passing note on the component it touched. */
export function autoOps(x: Talk, t: Tree): BoardOp[] {
  const text = `${x.reply ?? ''}`
  const out: BoardOp[] = []
  const paths = [...t.nodes.values()].filter((n) => n.kind === 'folder' || n.kind === 'file').map((n) => n.key)
  const named: string[] = []
  const add = (k?: string) => {
    if (k && !named.includes(k)) named.push(k)
  }
  for (const p of pathsIn(text, paths)) add(p)
  // a file named in full that is not a box: the folder box that holds it
  for (const m of text.matchAll(/[\w@.-]+(?:\/[\w@.-]+)+\.\w{1,5}/g))
    if (!paths.includes(m[0])) add(paths.filter((p) => m[0].startsWith(p + '/')).sort((a, b) => b.length - a.length)[0])
  for (const n of t.nodes.values()) {
    if (
      n.kind === 'check' &&
      n.title.length >= 3 &&
      new RegExp(`(^|[^\\w])${n.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`, 'i').test(text)
    )
      add(n.key)
    if (n.kind === 'thread') {
      if (n.finding) continue
      const id = n.key.replace(/^thread:/, '')
      if (new RegExp(`(thread|comment|#)\\s*#?${id}\\b`, 'i').test(text)) add(n.key)
    }
  }
  if (named.length) {
    out.push({ op: 'focus', at: named[0] })
    for (const k of named.slice(1, 6)) out.push({ op: 'expand', at: k })
  }
  // a thread named: the file it is on, in the change, opened and joined to it
  for (const k of named) {
    const n = t.nodes.get(k),
      file = n?.kind === 'thread' ? n.paths?.find((p) => t.nodes.has(p)) : undefined
    if (file) out.push({ op: 'expand', at: file }, { op: 'link', from: k, to: file, label: 'on' })
  }
  // what it did, in a few words, on the component it did it to: only outcomes worth reading (never tool output, timings)
  const did = x.reply
    ? outcomeOf(
        `${x.kind === 'run' ? x.ask : ''}. ${x.reply}`,
        [...t.nodes.values()].filter((n) => n.kind === 'check').map((n) => n.title),
      )
    : undefined
  if (did && t.nodes.has(did.at)) {
    out.push({ op: 'note', at: did.at, text: did.text })
    if (!named.length) out.push({ op: 'focus', at: did.at })
  }
  if (!out.length && x.kind === 'you' && t.nodes.has('change')) out.push({ op: 'focus', at: 'change' })
  return out
}

/** What a reply says was done, in a few words, and on which part: pushed N commits, rebased, CI red (on which check) or
 *  green, N replies posted. Anything else (tool output, timings, "Pushed 1 branch(es) in 2.1s") is no note. */
export function outcomeOf(text: string, checks: string[] = []): { at: string; text: string } | undefined {
  const s = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`>#|]+/g, '')
    .replace(/\s+/g, ' ')
  const num = (w: string) =>
    /^\d+$/.test(w)
      ? +w
      : ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 } as Record<string, number>)[w.toLowerCase()]
  const red = /\b(ci|checks?|build)\b[^.]{0,30}\b(red|fail\w*)\b|\b(red|fail\w*)\b[^.]{0,12}\b(ci|checks?)\b/i.test(s)
  if (red) {
    const c = checks.find((c) =>
      new RegExp(`(^|[^\\w])${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`, 'i').test(s),
    )
    return { at: 'checks', text: c ? `CI red on ${c}` : 'CI red' }
  }
  if (/\b(ci|checks?|build)\b[^.]{0,30}\b(green|pass\w*)\b/i.test(s)) return { at: 'checks', text: 'CI green' }
  const rebased = /\brebased\b/i.test(s),
    pushed = s.match(/\bpushed (\d+|an?|one|two|three|four|five|six) (fix(?:es)?|commits?)\b/i)
  if (rebased) return { at: 'change', text: /\bpushed\b/i.test(s) ? 'Rebased and pushed' : 'Rebased' }
  if (pushed) {
    const n = num(pushed[1])
    if (n)
      return {
        at: 'change',
        text: `Pushed ${n} ${/^fix/i.test(pushed[2]) ? (n === 1 ? 'fix' : 'fixes') : n === 1 ? 'commit' : 'commits'}`,
      }
  }
  const posted = s.match(/\bposted (\d+|an?|one|two|three|four|five|six) repl(?:y|ies)\b/i)
  if (posted) {
    const n = num(posted[1])
    if (n) return { at: 'review', text: `Posted ${n} repl${n === 1 ? 'y' : 'ies'}` }
  }
  return undefined
}

/** The review's threads: by file when the server says where each is (file, then its threads), else one list; each by
 *  its first words (and line), never by an id. */
export function threadNodes(
  refs: { id: string; db?: number; thread?: number; path?: string; line?: number; said?: string }[],
  parent = 'review',
): WNode[] {
  const keyOf = (r: (typeof refs)[number]) => `thread:${r.thread ?? r.db ?? r.id}`
  const words = (r: (typeof refs)[number]) => r.said || (r.thread ? 'A review thread' : 'A comment on the PR')
  const xs = refs.slice(0, 40)
  if (!xs.some((r) => r.path))
    return xs.map((r) => ({
      key: keyOf(r),
      parent,
      kind: 'thread',
      title: words(r),
      sub: 'waits on you',
      tone: 'wait',
      text: r.said,
    }))
  const out: WNode[] = [],
    files = new Map<string, typeof xs>()
  for (const r of xs) {
    const k = r.path ?? ''
    files.set(k, [...(files.get(k) ?? []), r])
  }
  for (const [path, rs] of files) {
    const fk = path ? `${parent}:${path}` : `${parent}:on-the-pr`
    out.push({
      key: fk,
      parent,
      kind: path ? 'file' : 'item',
      title: path ? path.split('/').pop()! : 'On the PR',
      sub: `${rs.length} thread${rs.length === 1 ? '' : 's'} on you`,
      tone: 'wait',
      ...(path && { paths: [path] }),
    })
    for (const r of rs)
      out.push({
        key: keyOf(r),
        parent: fk,
        kind: 'thread',
        title: words(r),
        sub: r.line ? `line ${r.line}` : 'waits on you',
        tone: 'wait',
        text: r.said,
        ...(r.path && { paths: [r.path] }),
      })
  }
  return out
}

// --- the fold: the board after each exchange -------------------------------------------------------------------------

export type Note = { id: string; at: string; text: string; keep: boolean; touched: number }
export type Link = { id: string; from: string; to: string; label?: string; keep: boolean; touched: number }
type Drawn = WNode & { touched: number }
/** The board as one exchange leaves it: what it was about (`at`: the pointer and its pin go there), the box it focuses,
 *  the boxes it opens and closes. */
export type Step = { key: string; at?: string; focus?: string; open: string[]; closed: string[] }
export type Folded = { drawn: WNode[]; notes: Note[]; links: Link[]; steps: Step[]; pins: Map<string, string[]> }
/** Yours, kept per item in the page (localStorage): temporary things you keep, things you took off. */
export type Local = { kept: string[]; removed: string[] }
export type Event = { key: string; ops: Op[]; visuals?: VisualRef[] }

/** The board after every exchange, in order: each exchange's operations applied, those naming what the board does not
 *  have dropped (never guessed). A temporary box, note or link goes once two later exchanges did not touch it (unless
 *  you kept it); `remove` takes away what was drawn, with what is inside it, its notes and its links. */
export function foldBoard(base: Tree, events: Event[], local: Local = { kept: [], removed: [] }): Folded {
  const drawn = new Map<string, Drawn>(),
    notes = new Map<string, Note>(),
    links = new Map<string, Link>()
  const steps: Step[] = [],
    pins = new Map<string, string[]>()
  const kept = new Set(local.kept),
    gone = new Set(local.removed)
  const has = (k: string) => base.nodes.has(k) || drawn.has(k)
  const touch = (k: string, i: number) => {
    const d = drawn.get(k)
    if (d) d.touched = i
  }
  const drop = (id: string) => {
    if (drawn.delete(id)) for (const d of [...drawn.values()]) if (d.parent === id) drop(d.key)
    notes.delete(id)
    links.delete(id)
    for (const n of [...notes.values()]) if (n.at === id) notes.delete(n.id)
    for (const l of [...links.values()]) if (l.from === id || l.to === id) links.delete(l.id)
  }
  events.forEach((ev, i) => {
    const step: Step = { key: ev.key, open: [], closed: [] }
    let notesHere = 0
    for (const o of ev.ops) {
      if (o.op === 'focus' || o.op === 'expand' || o.op === 'collapse') {
        if (!has(o.at)) continue
        touch(o.at, i)
        if (o.op === 'focus') {
          step.focus ??= o.at
          step.at ??= o.at
        } // the first focus wins: the agent's own drawing comes before the words' guesses
        else if (o.op === 'expand') {
          step.open.push(o.at)
          step.closed = step.closed.filter((k) => k !== o.at)
        } else {
          step.closed.push(o.at)
          step.open = step.open.filter((k) => k !== o.at)
        }
      } else if (o.op === 'box') {
        if (!has(o.in) || base.nodes.has(o.id) || o.id === o.in) continue
        const was = drawn.get(o.id)
        drawn.set(o.id, {
          key: o.id,
          parent: was?.parent ?? o.in,
          kind: 'drawn',
          title: o.title,
          text: o.text ?? was?.text,
          keep: !!o.keep || !!was?.keep,
          touched: i,
        })
        touch(o.in, i)
        step.at ??= o.id
      } else if (o.op === 'visual') {
        // (a box like the others, its spot for a picture: the ref comes with the feed line, by the visual's id)
        if (!has(o.in) || base.nodes.has(o.id) || o.id === o.in) continue
        const was = drawn.get(o.id)
        drawn.set(o.id, {
          key: o.id,
          parent: was?.parent ?? o.in,
          kind: 'visual',
          title: o.title,
          visual: {
            brief: o.brief ?? was?.visual?.brief,
            ref: ev.visuals?.find((v) => v.id === o.id)?.ref ?? was?.visual?.ref,
          },
          keep: !!o.keep || !!was?.keep,
          touched: i,
        })
        touch(o.in, i)
        step.at ??= o.id
      } else if (o.op === 'note') {
        if (!has(o.at)) continue
        const id = `note:${ev.key}:${notesHere++}`
        notes.set(id, { id, at: o.at, text: o.text, keep: !!o.keep, touched: i })
        touch(o.at, i)
      } else if (o.op === 'link') {
        if (!has(o.from) || !has(o.to) || o.from === o.to) continue
        const id = `link:${o.from}>${o.to}`
        links.set(id, {
          id,
          from: o.from,
          to: o.to,
          label: o.label,
          keep: !!o.keep || !!links.get(id)?.keep,
          touched: i,
        })
        touch(o.from, i)
        touch(o.to, i)
      } else if (o.op === 'remove') drop(o.id)
    }
    // what is temporary and was not touched by this exchange nor the one before goes
    const stale = (x: { touched: number; keep?: boolean }, id: string) => !x.keep && !kept.has(id) && x.touched <= i - 2
    for (const d of [...drawn.values()]) if (drawn.has(d.key) && stale(d, d.key)) drop(d.key)
    for (const n of [...notes.values()]) if (stale(n, n.id)) notes.delete(n.id)
    for (const l of [...links.values()]) if (stale(l, l.id)) links.delete(l.id)
    step.at ??= step.open[0]
    if (step.at) pins.set(step.at, [...(pins.get(step.at) ?? []), ev.key])
    steps.push(step)
  })
  for (const id of gone) drop(id)
  const keepOf = (x: { keep?: boolean }, id: string) => !!x.keep || kept.has(id)
  return {
    drawn: [...drawn.values()].map(({ touched: _t, ...d }) => ({ ...d, keep: keepOf(d, d.key) })),
    notes: [...notes.values()].map((n) => ({ ...n, keep: keepOf(n, n.id) })),
    links: [...links.values()].map((l) => ({ ...l, keep: keepOf(l, l.id) })),
    steps,
    pins,
  }
}

// --- the layout ------------------------------------------------------------------------------------------------------

/** What is open: a step's (and its focus's path), and yours on top. */
export type View = { focus?: string; at?: string; open: Set<string>; closed: Set<string> }
export type PlacedType = 'region' | 'line' | 'card' | 'row' | 'note' | 'more' | 'text'
export type Placed = Rect & {
  id: string
  node?: string
  type: PlacedType
  depth: number
  open?: boolean
  count?: number
  text?: string
  big?: boolean
  dim?: boolean
  tile?: { n?: number; whole?: true; refs?: true; notes?: number } // notes: its notes are open in it, this many px; whole: the board has room, the card says all it knows; refs: its files, under it
}
/** A structural line: the item's head to each component, a focused box's head to each of its boxes (rows inside a box have none). */
export type Wire = { id: string; d: string; kind?: 'arrow' | 'red'; dim?: boolean }
export type Laid = { items: Placed[]; rectOf: (key: string) => Rect | undefined; zoom?: string; wires: Wire[] }

export const PAD = 14
const GAP = 12,
  HEAD = 34,
  ROW = 28,
  DROW = 60,
  DGAP = 8,
  NOTE = 24,
  WG = 14,
  MORE = 22,
  LINE = 32,
  CARD = 46,
  CARDC = 32,
  IN = 8,
  BIG = 92,
  BIG_W = 380
/** A visual's tile at zoom 1 (its picture fills it under a head row), and focused (it takes the board, up to VIS_FOCUS). */
export const VIS_W = 600,
  VIS_H = 360,
  VIS_FOCUS = { w: 1280, h: 800 }
/** A visual's height down the board's ladder: whole while every row fits, smaller as boxes give up rows, its head alone last. */
export const visualH = (most: number) =>
  most === Infinity ? VIS_H : most >= 10 ? 220 : most >= 5 ? 150 : most >= 2 ? 96 : ROW + 6

/** The most air above a board that does not fill its pane: it hangs from the top (a tall pane is not a void above it). */
export const REST_TOP = 48
/** Every visible box of the board at its place, in `area`: with nothing focused, every component as a region (open:
 *  its boxes as rows, nested; closed: its one line); with a box focused, that box takes the board (its boxes as cards,
 *  theirs as rows inside them) and the other components are their one line along the top. What does not fit is a
 *  "+N more" row; nothing is over anything, nothing is off the board. */
export function layoutBoard(t: Tree, notes: Note[], view: View, area: { w: number; h: number }): Laid {
  const W = Math.max(0, area.w - 2 * PAD),
    H = Math.max(0, area.h - 2 * PAD)
  const items: Placed[] = []
  const notesOf = new Map<string, Note[]>()
  for (const n of notes) notesOf.set(n.at, [...(notesOf.get(n.at) ?? []), n])
  const path = new Set(view.at ? pathTo(t, view.at) : [])
  const opened = new Set<string>() // (at rest: what is inside the centre's boxes is open too, to use the board)
  const isOpen = (k: string) =>
    !view.closed.has(k) && (view.open.has(k) || opened.has(k) || path.has(k) || !t.nodes.get(k)?.parent)
  const kidsOf = (k: string) => t.kids.get(k) ?? []
  const count = (k: string): number => kidsOf(k).length

  // a box's outline: its notes, then each child as a row, its own notes and (open) children under it, indented
  type R = {
    key: string
    type: 'row' | 'note' | 'more'
    depth: number
    h: number
    text?: string
    node?: string
    count?: number
    top?: number
    vis?: boolean
  }
  const outline = (k: string, depth: number, most: number): R[] => {
    const all: R[] = []
    for (const n of notesOf.get(k) ?? [])
      all.push({ key: n.id, type: 'note', depth, h: NOTE, text: n.text, node: n.at })
    let after = false // the row after a drawn box keeps a gap from it
    const walk = (p: string, d: number) => {
      for (const c of kidsOf(p)) {
        const n = t.nodes.get(c)!,
          drawn = isDrawn(n),
          vis = n.kind === 'visual'
        all.push({
          key: c,
          type: 'row',
          depth: d,
          h: vis ? visualH(most) : drawn ? (n.text ? DROW : ROW + 6) : ROW,
          node: c,
          count: count(c),
          top: drawn || after ? DGAP : 0,
          ...(vis && { vis }),
        })
        after = drawn
        for (const x of notesOf.get(c) ?? []) {
          all.push({ key: x.id, type: 'note', depth: d, h: NOTE, text: x.text, node: c, top: 4 })
          after = true
        }
        if (isOpen(c) && d < 4) walk(c, d + 1)
      }
    }
    walk(k, depth)
    if (all.length <= most) return all
    // too many: the first ones, and what the exchange is about wherever it is, then "+N more"
    // what the agent drew (and the way down to it, and its notes) is never folded away: older rows fold first
    const drawnPath = new Set(
      all.filter((r) => r.node && isDrawn(t.nodes.get(r.node))).flatMap((r) => pathTo(t, r.node!)),
    )
    const must = (r: R) => !!r.node && drawnPath.has(r.node)
    const keepIt = (r: R) => (r.node ? path.has(r.node) : false) || (r.type === 'note' && !!r.node && path.has(r.node))
    const musts = all.filter(must)
    const room = Math.max(0, most - 1, musts.length)
    const pick = new Set([...musts, ...all.filter((r) => !must(r) && keepIt(r))].slice(0, room))
    for (const r of all) {
      if (pick.size >= room) break
      pick.add(r)
    }
    const out = all.filter((r) => pick.has(r))
    out.push({ key: `more:${k}`, type: 'more', depth, h: MORE, text: `+${all.length - out.length} more` })
    return out
  }
  const heightOf = (rows: R[]) => rows.reduce((s, r) => s + r.h + (r.top ?? 0), 0)
  const placeRows = (rows: R[], x: number, y: number, w: number) => {
    for (const r of rows) {
      y += r.top ?? 0
      const dx = Math.min(r.depth * 14, w / 3)
      items.push({
        id: r.key,
        node: r.node,
        type: r.type,
        x: x + dx,
        y,
        w: r.vis ? Math.min(VIS_W, w - dx) : w - dx,
        h: r.h - 2,
        depth: r.depth,
        count: r.count,
        text: r.text,
        open: r.node ? isOpen(r.node) : undefined,
      })
      y += r.h
    }
    return y
  }

  // a visual focused takes the board alone, at its larger size (Esc or its step-out steps back out)
  if (view.focus && t.nodes.get(view.focus)?.kind === 'visual') {
    const r = focusedVisual(view.focus, W, H, 0)
    items.push(r)
    return { items, rectOf: (k) => (pathTo(t, k).includes(r.node!) ? r : undefined), zoom: view.focus, wires: [] }
  }
  // a box with nothing inside is never focused (an empty bar in the middle of a void): the whole board instead
  const focus = view.focus && t.nodes.has(view.focus) && kidsOf(view.focus).length ? view.focus : undefined
  // at rest with little to show (a ticket: itself, its PR, the agent, the questions): not a thin band in a void, but the
  // first component as the centre of the board, its boxes as cards, the others under it, open, sized to the board
  const rest =
    !focus &&
    t.roots.length >= 2 &&
    t.roots.length <= 5 &&
    kidsOf(t.roots[0]).length <= 6 &&
    HEAD * t.roots.length +
      t.roots.reduce((n, k) => n + (isOpen(k) ? heightOf(outline(k, 0, Infinity)) : 0), 0) +
      GAP * t.roots.length <
      H * 0.6
  if (rest) {
    const walk = (k: string, d: number) => {
      for (const c of kidsOf(k))
        if (kidsOf(c).length && d < 3) {
          opened.add(c)
          walk(c, d + 1)
        }
    }
    for (const c of kidsOf(t.roots[0])) walk(c, 0)
  }
  if (!focus && !rest) {
    // the components in columns, as many as fit (each at least 240 wide), every one at its full height if it can be,
    // else fewer rows each until all fit
    const roots = t.roots
    const cols = Math.max(1, Math.min(3, roots.length, Math.floor((W + GAP) / (240 + GAP))))
    const cw = (W - (cols - 1) * GAP) / cols
    let plan: { key: string; rows: R[]; h: number; col: number; y: number }[] = []
    for (const most of [Infinity, 16, 12, 9, 7, 5, 4, 3, 2, 1, 0]) {
      const ys = Array<number>(cols).fill(0)
      plan = roots.map((k) => {
        const rows = isOpen(k) && most > 0 ? outline(k, 0, most) : []
        const h = rows.length ? HEAD + heightOf(rows) + IN : HEAD
        const col = ys.indexOf(Math.min(...ys)),
          y = ys[col]
        ys[col] += h + GAP
        return { key: k, rows, h, col, y }
      })
      if (Math.max(...ys) - GAP <= H) break
    }
    const usedH = Math.max(0, ...plan.map((p) => p.y + p.h))
    const top = PAD + Math.min(REST_TOP, Math.max(0, (H - usedH) / 2)) // the composition under the board's top, with air above it
    for (const p of plan) {
      const x = PAD + p.col * (cw + GAP),
        y = top + p.y
      items.push({
        id: p.key,
        node: p.key,
        type: p.rows.length || !count(p.key) ? 'region' : 'line',
        x,
        y,
        w: cw,
        h: Math.min(p.h, area.h - PAD - y),
        depth: 0,
        open: p.rows.length > 0,
        count: count(p.key),
      })
      placeRows(p.rows, x + IN, y + HEAD, cw - 2 * IN)
    }
  } else {
    const z = focus ?? t.roots[0],
      root = rootOf(t, z)
    // the others along the top, each its one line (and the component it is in, when it is a box inside one: the way back)
    const others = t.roots.filter((k) => k !== root || z !== root)
    let y = PAD
    // (at rest: under it instead, each open with its first rows, in columns)
    const bcols = rest ? Math.max(1, Math.min(others.length, Math.floor((W + GAP) / (200 + GAP)))) : 1,
      bw = (W - (bcols - 1) * GAP) / bcols
    const below = rest
      ? others.map((k) => {
          const rows = isOpen(k) ? outline(k, 0, 4) : []
          return { key: k, rows, h: rows.length ? HEAD + heightOf(rows) + IN : count(k) ? HEAD : BIG }
        })
      : []
    const belowH = rest
      ? (() => {
          const ys = Array<number>(bcols).fill(0)
          for (const b of below) ys[ys.indexOf(Math.min(...ys))] += b.h + GAP
          return Math.max(...ys)
        })()
      : 0
    if (others.length && !rest) {
      const per = Math.max(1, Math.min(others.length, Math.floor((W + GAP) / (120 + GAP))))
      const lw = (W - (per - 1) * GAP) / per
      others.forEach((k, i) => {
        const r = Math.floor(i / per),
          c = i % per
        items.push({
          id: k,
          node: k,
          type: 'line',
          x: PAD + c * (lw + GAP),
          y: PAD + r * (LINE + GAP),
          w: lw,
          h: LINE,
          depth: 0,
          count: count(k),
        })
      })
      y += Math.ceil(others.length / per) * (LINE + GAP)
    }
    // the focused box: its head (the way down to it), its notes, then its boxes as cards; only as tall as they need
    const avail = PAD + H - y - belowH
    const zNotes = (notesOf.get(z) ?? [])
      .map((n) => ({ key: n.id, type: 'note' as const, depth: 0, h: NOTE, text: n.text, node: z }))
      .slice(0, 3)
    const notesH = heightOf(zNotes) + (zNotes.length ? 4 : 0)
    const cards = kidsOf(z)
    const drawnIn = new Set([...t.nodes.values()].filter(isDrawn).flatMap((n) => pathTo(t, n.key).slice(0, -1)))
    const innerW = W - 2 * IN - WG,
      cardsH = avail - HEAD - notesH - IN - GAP
    const ccols = Math.max(1, Math.min(4, cards.length || 1, Math.floor((innerW + GAP) / (190 + GAP))))
    type C = { key: string; rows: R[]; h: number; head: number }
    let shown: C[] = [],
      hidden = 0,
      big = false
    const fit = (cs: C[]) => {
      let s = 0
      for (let i = 0; i < cs.length; i += ccols) s += Math.max(...cs.slice(i, i + ccols).map((c) => c.h)) + GAP
      return s - GAP
    }
    // few boxes: each at a comfortable size, the first lines of what it is; many: cards, then fewer rows in each, then chips
    for (const most of [Infinity, 10, 7, 5, 3, 2, 1, 0, -1]) {
      for (const b of most === Infinity && cards.length <= 6 ? [true, false] : [false]) {
        shown = cards.map((k) => {
          const n = t.nodes.get(k)!
          const holds = drawnIn.has(k) // what the agent drew is in it: it stays open, whatever else folds
          const rows =
            (most > 0 || holds) && (isOpen(k) || isDrawn(n) || path.has(k) || count(k) <= 3 || holds)
              ? outline(k, 0, Math.max(most, 1))
              : []
          // (a big card's room for its first lines only when it has lines to say: one under its rows, none without)
          const says = !!(n.body || n.points?.length || n.kind === 'file' || n.kind === 'folder')
          const head =
            n.kind === 'visual'
              ? CARD + visualH(b ? Infinity : most)
              : n.quiet
                ? CARD + 14
                : b
                  ? rows.length
                    ? says || (!n.state && (n.text ?? n.sub)) // (a line under its name: the rows start below it)
                      ? CARD + 18
                      : CARD + 4
                    : BIG
                  : most < 0 && !holds
                    ? CARDC
                    : // (a second line under its name, and rows under that: the rows start below it, not on it)
                      (n.kind === 'drawn' && n.text) || (rows.length && !n.state && (n.text ?? n.sub))
                      ? CARD + 16
                      : CARD
          return { key: k, rows, head, h: head + (rows.length ? heightOf(rows) + IN : 0) }
        })
        big = b
        if (fit(shown) <= cardsH) break
      }
      if (fit(shown) <= cardsH) break
    }
    // still too many cards: as many rows of them as fit, the last place says how many more
    // (a box holding what the agent drew is never the one that gives way; the place saying how many more is taken from the
    // last row only when that row is full and no row is left under it)
    const dropOne = () => {
      const i = shown.map((c) => drawnIn.has(c.key)).lastIndexOf(false)
      if (i < 0) return false
      shown = shown.filter((_, j) => j !== i)
      return true
    }
    while (shown.length > 1 && fit(shown) > cardsH && dropOne()) hidden = cards.length - shown.length
    if (hidden && shown.length % ccols === 0 && fit(shown) + GAP + MORE > cardsH && shown.length > 1 && dropOne())
      hidden = cards.length - shown.length
    const usedCards = shown.length ? fit(shown) + (hidden && shown.length % ccols === 0 ? GAP + MORE : 0) : 0
    const mainH =
      rest && !cards.length ? BIG + 30 : Math.min(avail, HEAD + notesH + usedCards + IN + (cards.length ? GAP : 8))
    // (at rest with nothing inside it: a card that says what it is, its first lines)
    if (rest && !cards.length)
      items.push({
        id: z,
        node: z,
        type: 'card',
        x: PAD,
        y,
        w: W,
        h: mainH,
        depth: 0,
        open: false,
        count: 0,
        big: true,
      })
    else
      items.push({ id: z, node: z, type: 'region', x: PAD, y, w: W, h: mainH, depth: 0, open: true, count: count(z) })
    let cy =
      placeRows(zNotes, PAD + IN + WG, y + HEAD, W - 2 * IN - WG) + (zNotes.length ? 4 : 0) + (cards.length ? GAP : 0)
    const ccw = Math.min((innerW - (ccols - 1) * GAP) / ccols, big ? BIG_W : Infinity)
    const x0 = PAD + IN + WG + Math.max(0, (innerW - (ccols * ccw + (ccols - 1) * GAP)) / 2) // few and narrow: in the middle
    for (let i = 0; i < shown.length; i += ccols) {
      const row = shown.slice(i, i + ccols),
        rh = Math.max(...row.map((c) => c.h))
      const rx = x0 + (big ? ((ccols - row.length) * (ccw + GAP)) / 2 : 0)
      row.forEach((c, j) => {
        const x = rx + j * (ccw + GAP)
        items.push({
          id: c.key,
          node: c.key,
          type: 'card',
          x,
          y: cy,
          w: ccw,
          h: Math.min(c.h, y + mainH - IN - cy),
          depth: 1,
          open: c.rows.length > 0,
          count: count(c.key),
          ...(big && { big: true }),
        })
        placeRows(c.rows, x + IN, cy + c.head - 6, ccw - 2 * IN)
      })
      cy += rh + GAP
    }
    if (hidden) {
      const i = shown.length,
        x = x0 + (i % ccols) * (ccw + GAP)
      items.push({
        id: `more:${z}`,
        type: 'more',
        x,
        y: cy - (i % ccols ? Math.max(...shown.slice(-(i % ccols)).map((c) => c.h)) + GAP : 0),
        w: ccw,
        h: MORE,
        depth: 1,
        text: `+${hidden} more`,
      })
    }
    if (rest) {
      const ys = Array<number>(bcols).fill(y + mainH + GAP)
      for (const b of below) {
        const col = ys.indexOf(Math.min(...ys)),
          x = PAD + col * (bw + GAP),
          by0 = ys[col]
        items.push({
          id: b.key,
          node: b.key,
          type: b.rows.length ? 'region' : count(b.key) ? 'line' : 'card',
          x,
          y: by0,
          w: bw,
          h: b.h,
          depth: 0,
          open: b.rows.length > 0,
          count: count(b.key),
          ...(!b.rows.length && !count(b.key) && { big: true }),
        })
        placeRows(b.rows, x + IN, by0 + HEAD, bw - 2 * IN)
        ys[col] += b.h + GAP
      }
    }
    // a box in view: the whole of it in the middle of the board. At rest: under the board's top with air above it, as the map is
    const bottom = Math.max(...items.map((i) => i.y + i.h)),
      mid = Math.max(0, (PAD + H - bottom) / 2),
      off = rest ? Math.min(REST_TOP, mid) : mid
    if (off > 0.5) for (const i of items) i.y += off
  }
  // where a key is drawn: its own place, else its nearest ancestor that is drawn
  const by = new Map(items.filter((i) => i.node && i.type !== 'note').map((i) => [i.node!, i]))
  const rectOf = (key: string) => {
    for (const k of pathTo(t, key).reverse()) {
      const r = by.get(k)
      if (r) return r
    }
    return undefined
  }
  // the structural lines, tidy or none: right angles with rounded corners, only through free ground (the margin above the
  // parts, the gaps between columns, the gutter left of a focused part's boxes), into a part's top or left edge
  const wires: Wire[] = []
  const head = t.roots[0] ? by.get(t.roots[0]) : undefined
  const tops = t.roots.map((k) => by.get(k)).filter((r): r is Placed => !!r)
  const others = tops.filter((r) => r !== head)
  const title = (r: Rect) => r.y + Math.min(r.h / 2, 17)
  if (head && !focus && !rest) {
    const railY = Math.min(...tops.map((r) => r.y)) - 7,
      hx = head.x + Math.min(head.w / 2, 60)
    for (const r of others) {
      const firstInCol = !tops.some((o) => o !== r && Math.abs(o.x - r.x) < 1 && o.y < r.y)
      const sameCol = Math.abs(r.x - head.x) < 1
      if (sameCol)
        wires.push({
          id: `wire:${r.node}`,
          d: orth([
            [head.x, title(head)],
            [head.x - 7, title(head)],
            [r.x - 7, title(r)],
            [r.x, title(r)],
          ]),
        })
      else if (railY >= 3 && firstInCol) {
        const cx = r.x + Math.min(r.w / 2, 60)
        wires.push({
          id: `wire:${r.node}`,
          d: orth([
            [hx, head.y],
            [hx, railY],
            [cx, railY],
            [cx, r.y],
          ]),
        })
      } else if (railY >= 3) {
        const gx = r.x - GAP / 2
        wires.push({
          id: `wire:${r.node}`,
          d: orth([
            [hx, head.y],
            [hx, railY],
            [gx, railY],
            [gx, title(r)],
            [r.x, title(r)],
          ]),
        })
      }
    }
  }
  if (head && (focus || rest)) {
    const z = by.get(focus ?? t.roots[0])!
    // the parts along the top and the focused one under them: a rail in the gap between, short stubs into each
    const lines = tops.filter((r) => r.type === 'line' && r !== z),
      last = lines.length ? Math.max(...lines.map((r) => r.y)) : 0
    const row = lines.filter((r) => r.y === last),
      railY = z.y - GAP / 2
    const from =
      head === z
        ? { x: z.x + z.w / 2, y: z.y }
        : head.y === last
          ? { x: head.x + head.w / 2, y: head.y + head.h }
          : undefined
    if (from && z.y - (last + LINE) >= 10) {
      for (const r of [...row, ...(head !== z ? [z] : [])]) {
        if (r === head) continue
        const cx = r === z ? Math.min(z.x + z.w / 2, from.x + 160) : r.x + r.w / 2
        wires.push({
          id: `wire:${r.node}`,
          d: orth([
            [from.x, from.y],
            [from.x, railY],
            [cx, railY],
            [cx, r === z ? z.y : r.y + r.h],
          ]),
        })
      }
    }
    // at rest, the others under it: a short line down through the gap into each one's top
    const firstRow = Math.min(...tops.filter((o) => o !== z && o.y > z.y + z.h).map((o) => o.y))
    if (rest)
      for (const r of tops.filter((o) => o !== z && Math.abs(o.y - firstRow) < 1)) {
        /* (the row right under it: a line further down would cross a box) */ const cx = r.x + Math.min(r.w / 2, 60)
        wires.push({
          id: `wire:${r.node}`,
          d: orth([
            [cx, z.y + z.h],
            [cx, r.y],
          ]),
        })
      }
    // inside it: a trunk down the left gutter, a rail in the gap above each row of boxes, a short branch into each top
    const cards = items.filter((i) => i.type === 'card' && i.y > z.y && i.y + i.h <= z.y + z.h + 1) // (its own: not the ones under it at rest)
    if (cards.length) {
      const tx = PAD + IN + WG / 2,
        y0 = z.y + HEAD - 4
      // (a few right under its title, at rest: a short line straight down into each; a trunk that short reads as a box)
      if (rest && cards.every((c) => c.y - y0 < 3 * GAP)) {
        for (const c of cards)
          if (c.y - y0 >= 8) {
            const cx = c.x + c.w / 2
            wires.push({
              id: `wire:${c.node}`,
              d: orth([
                [cx, y0],
                [cx, c.y],
              ]),
            })
          }
      } else
        for (const c of cards) {
          const ry = c.y - GAP / 2,
            cx = c.x + c.w / 2
          wires.push({
            id: `wire:${c.node}`,
            d: orth([
              [tx, y0],
              [tx, ry],
              [cx, ry],
              [cx, c.y],
            ]),
          })
        }
    }
  }
  return { items, rectOf, zoom: focus, wires }
}

/** A visual focused: the one card on the board, as large as VIS_FOCUS allows, in the middle of the room under `top`. */
export function focusedVisual(key: string, W: number, H: number, top: number): Placed {
  const w = Math.min(W, VIS_FOCUS.w),
    h = Math.min(H, VIS_FOCUS.h)
  return {
    id: key,
    node: key,
    type: 'card',
    x: PAD + (W - w) / 2,
    y: PAD + top + Math.max(0, (H - h) / 2),
    w,
    h,
    depth: 1,
    big: true,
  }
}

/** Where the maker's cursor rests: on the first visual on the board (in drawing order) that is being made, in the middle of
 *  its picture (under its head row), else of the box when it is only its head; none when none is being made. */
export function makerAt(
  items: readonly Placed[],
  making: (key: string) => boolean,
): { x: number; y: number } | undefined {
  const p = items.find((i) => i.node && i.type !== 'note' && making(i.node))
  if (!p) return undefined
  const head = p.h > 2 * HEAD ? HEAD : 0
  return { x: Math.round(p.x + p.w / 2), y: Math.round(p.y + head + (p.h - head) / 2) }
}

/** A path through the given corners, at right angles, each corner rounded. */
export function orth(pts: [number, number][], r = 5): string {
  const p = pts.filter((q, i) => i === 0 || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1])
  let d = `M ${p[0][0]} ${p[0][1]}`
  for (let i = 1; i < p.length; i++) {
    const [x, y] = p[i]
    if (i === p.length - 1) {
      d += ` L ${x} ${y}`
      break
    }
    const [px, py] = p[i - 1],
      [nx, ny] = p[i + 1]
    const a = Math.min(r, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2)
    const ux = Math.sign(x - px),
      uy = Math.sign(y - py),
      vx = Math.sign(nx - x),
      vy = Math.sign(ny - y)
    d += ` L ${x - ux * a} ${y - uy * a} Q ${x} ${y} ${x + vx * a} ${y + vy * a}`
  }
  return d
}

/** An agent's link between two boxes, through free ground: straight between them when nothing is in the way, else bowed
 *  out beside them; its label where the line runs over free ground, or (no room) none (it goes to the line's hover tip). */
export function routeLink(
  a: Rect,
  b: Rect,
  label: string | undefined,
  boxes: Rect[],
  board: Rect,
): { d: string; label?: { x: number; y: number }; hover: { x: number; y: number } } {
  const lw = label ? label.length * 6.5 + 16 : 0,
    lh = 18
  const over = (r: Rect, o: Rect) => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h
  const inside = (r: Rect) =>
    r.x >= board.x && r.y >= board.y && r.x + r.w <= board.x + board.w && r.y + r.h <= board.y + board.h
  const free = (r: Rect) => inside(r) && ![...boxes, a, b].some((o) => over(r, o))
  const tries: { d: string; at?: Rect }[] = []
  const direct = route(a, b)
  tries.push({
    d: direct.d,
    at: label ? { x: direct.mid.x - lw / 2, y: direct.mid.y - lh / 2, w: lw, h: lh } : undefined,
  })
  for (const side of [1, -1]) {
    const edge = side > 0 ? Math.max(a.x + a.w, b.x + b.w) : Math.min(a.x, b.x),
      bx = edge + side * 14
    const ay = a.y + Math.min(a.h / 2, 16),
      by = b.y + Math.min(b.h / 2, 16),
      ax = side > 0 ? a.x + a.w : a.x,
      bxx = side > 0 ? b.x + b.w : b.x
    tries.push({
      d: `M ${ax} ${ay} C ${bx} ${ay}, ${bx} ${by}, ${bxx} ${by}`,
      at: label ? { x: side > 0 ? bx - 2 : bx - lw + 2, y: (ay + by) / 2 - lh / 2, w: lw, h: lh } : undefined,
    })
  }
  const bow = (side: number) => ({
    x: side > 0 ? Math.max(a.x + a.w, b.x + b.w) + 11 : Math.min(a.x, b.x) - 11,
    y: (a.y + Math.min(a.h / 2, 16) + b.y + Math.min(b.h / 2, 16)) / 2,
  })
  for (const [i, t] of tries.entries())
    if (!t.at || free(t.at))
      return {
        d: t.d,
        hover: i === 0 ? direct.mid : bow(i === 1 ? 1 : -1),
        ...(t.at && { label: { x: t.at.x + lw / 2, y: t.at.y + lh / 2 } }),
      }
  const side = bow(1).x < board.x + board.w - 20 ? 1 : -1
  return { d: tries[side > 0 ? 1 : 2].d, hover: bow(side) } // no free place for the words: the line alone, its words on hover
}

/** Where the pointer's tag goes: the place next to the tip that covers the least text (the boxes' heads and rows), then
 *  the fewest connectors (`lines`: thin rectangles along each drawn line), then the nearest; best over the dotted ground
 *  just outside the box the pointer is on, always inside the board. Offsets from the tip. */
export function tagPlace(
  tip: { x: number; y: number },
  tag: { w: number; h: number },
  on: Rect | undefined,
  text: Rect[],
  board: Rect,
  lines: Rect[] = [],
): { x: number; y: number } {
  const { w, h } = tag
  const c: { x: number; y: number }[] = [
    { x: 22, y: 15 },
    { x: -w - 6, y: 15 },
    { x: 22, y: -h - 4 },
    { x: -w - 6, y: -h - 4 },
  ]
  // it is the pointer's own tag: it stays beside the tip (within NEAR of it) and would rather cover a little text
  // than drift away to free ground, where it stops reading as the pointer's
  const NEAR = 28
  if (on)
    c.push(
      ...[
        { x: 10, y: on.y + on.h + 4 - tip.y }, // (under its box from the tip on: beside whatever line leaves the box's middle)
        { x: -w / 2, y: on.y + on.h + 4 - tip.y },
        { x: -w / 2, y: on.y - h - 4 - tip.y },
      ].filter((o) => Math.abs(o.y) <= NEAR + h),
    )
  for (let dy = -h - NEAR; dy <= NEAR; dy += 6) for (let dx = -w - NEAR; dx <= NEAR; dx += 8) c.push({ x: dx, y: dy })
  const cover = (a: Rect, b: Rect) =>
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  let best = c[0],
    score = Infinity
  for (const o of c) {
    const r = { x: tip.x + o.x, y: tip.y + o.y, w, h }
    const out = r.x < board.x || r.y < board.y || r.x + w > board.x + board.w || r.y + h > board.y + board.h
    const under = o.x < 14 && o.x + w > -2 && o.y < 18 && o.y + h > -2 // (on the pointer's own arrow)
    const s =
      (out ? 1e9 : 0) +
      (under ? 1e6 : 0) +
      text.reduce((n, t) => n + cover(r, t), 0) * 600 +
      lines.reduce((n, t) => n + cover(r, t), 0) * 40 +
      Math.hypot(o.x + (o.x < 0 ? w : 0), o.y) * 0.5
    if (s < score) {
      score = s
      best = o
    }
  }
  // never past the board's edge: kept inside it whatever else it covers
  const x = Math.min(Math.max(tip.x + best.x, board.x), board.x + board.w - w),
    y = Math.min(Math.max(tip.y + best.y, board.y), board.y + board.h - h)
  return { x: x - tip.x, y: y - tip.y }
}

/** The box the arrow keys go to from `from`, in direction `d`: the nearest whose centre lies that way. */
export function nearest(
  from: Rect,
  all: (Rect & { node?: string })[],
  d: 'up' | 'down' | 'left' | 'right',
): string | undefined {
  const c = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 }),
    a = c(from)
  let best: { k: string; s: number } | undefined
  for (const r of all) {
    if (!r.node) continue
    const b = c(r),
      dx = b.x - a.x,
      dy = b.y - a.y
    const ahead = d === 'up' ? -dy : d === 'down' ? dy : d === 'left' ? -dx : dx,
      side = d === 'up' || d === 'down' ? Math.abs(dx) : Math.abs(dy)
    if (ahead <= 2) continue
    const s = ahead + side * 2
    if (!best || s < best.s) best = { k: r.node, s }
  }
  return best?.k
}

/** An arrow between two boxes: out of the side that faces the other, in, a gentle curve; its label at the middle. */
export function route(a: Rect, b: Rect): { d: string; mid: { x: number; y: number } } {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const side = Math.abs(bc.x - ac.x) * Math.min(a.h, b.h) > Math.abs(bc.y - ac.y) * Math.min(a.w, b.w)
  if (side) {
    const r = bc.x > ac.x,
      x1 = r ? a.x + a.w : a.x,
      x2 = r ? b.x : b.x + b.w,
      dx = Math.max(24, Math.abs(x2 - x1) / 2) * (r ? 1 : -1)
    return {
      d: `M ${x1} ${ac.y} C ${x1 + dx} ${ac.y}, ${x2 - dx} ${bc.y}, ${x2} ${bc.y}`,
      mid: { x: (x1 + x2) / 2, y: (ac.y + bc.y) / 2 },
    }
  }
  const dn = bc.y > ac.y,
    y1 = dn ? a.y + a.h : a.y,
    y2 = dn ? b.y : b.y + b.h,
    dy = Math.max(20, Math.abs(y2 - y1) / 2) * (dn ? 1 : -1)
  return {
    d: `M ${ac.x} ${y1} C ${ac.x} ${y1 + dy}, ${bc.x} ${y2 - dy}, ${bc.x} ${y2}`,
    mid: { x: (ac.x + bc.x) / 2, y: (y1 + y2) / 2 },
  }
}

// --- the agent's pointer: what it shows ---------------------------------------------------------------------------------
// idle: "Agent". At work (the item's run is working, or your words wait for a reply): a spinner and what it is doing, in a
// word or two when the run says (its newest tool). About to draw, and while what it drew appears: "Drawing". It settles
// back to "Agent" after the last of it.
export type PointerMode = 'idle' | 'working' | 'drawing'
export type PointerState = { mode: PointerMode; tag: string }
export function doingOf(last?: { kind: string; tool?: string; text?: string }): string {
  if (!last || last.kind !== 'tool') return 'Working'
  const t = last.tool ?? '',
    x = last.text ?? ''
  if (/^(Read|NotebookRead)$/.test(t)) return 'Reading'
  if (/^(Grep|Glob|LS|WebSearch|WebFetch)$/.test(t)) return 'Searching'
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(t)) return 'Editing'
  if (t === 'Bash')
    return /\b(test|vitest|jest|pytest|node --test|tsc|typecheck|lint)\b/.test(x)
      ? 'Running tests'
      : /\bgit push\b/.test(x)
        ? 'Pushing'
        : 'Running'
  return 'Working'
}
export function pointerOf(
  run: { working: boolean; last?: { kind: string; tool?: string; text?: string } },
  now: { thinking?: boolean; drawing?: boolean },
): PointerState {
  if (now.drawing) return { mode: 'drawing', tag: 'Drawing' }
  if (run.working) return { mode: 'working', tag: doingOf(run.last) }
  if (now.thinking) return { mode: 'working', tag: 'Thinking' }
  return { mode: 'idle', tag: 'Agent' }
}
// how long what one reply drew takes to appear (a beat first, then each drawn item in turn): the pointer says "Drawing" so long
export const BEAT_MS = 260,
  DRAW_STEP_MS = 140,
  DRAW_FADE_MS = 320
export const drawingMs = (ops: number) => BEAT_MS + Math.max(0, ops - 1) * DRAW_STEP_MS + DRAW_FADE_MS
