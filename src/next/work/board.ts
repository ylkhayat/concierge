// The Explain board's arithmetic (ExplainBoard.tsx): which drawn block a path lands on, where the answer box goes beside
// a block, what a block answers from what is already loaded, which paths an answer names, and the tour's stops. Pure:
// no React, no DOM, so each is tested on its own (board.test.ts).

export type Block = { id: string; paths: string[] } // a block on the board and the paths it stands for
export type Rect = { x: number; y: number; w: number; h: number }
export type Side = 'right' | 'left' | 'below' | 'above' | 'centre'

const under = (p: string, root: string) => root === '' || p === root || p.startsWith(root + '/')

/** The block a path is drawn as: the block that is it, else the nearest drawn ancestor (the deepest block whose path
 *  holds it). None when nothing drawn holds it. */
export function blockFor(path: string, blocks: Block[]): string | undefined {
  let best: { id: string; depth: number } | undefined
  for (const b of blocks) for (const p of b.paths) {
    if (!under(path, p)) continue
    const depth = p === '' ? 0 : p.length + 1
    if (!best || depth > best.depth) best = { id: b.id, depth }
  }
  return best?.id
}

/** The blocks of several paths, each once, in the order of the paths. */
export const blocksFor = (paths: string[], blocks: Block[]) => [...new Set(paths.map((p) => blockFor(p, blocks)).filter((x): x is string => !!x))]

/** Where the box goes beside a block, in the board's own pixels: at its right, else its left, else below, else above,
 *  wherever it fits whole without covering the block; never off the board (`pad` from every edge). With no room on any
 *  side, the side with the most room, as far from the block as the board allows. */
export function placeBox(block: Rect, area: { w: number; h: number }, box: { w: number; h: number }, gap = 16, pad = 12): { x: number; y: number; side: Side } {
  const w = Math.min(box.w, area.w - 2 * pad), h = Math.min(box.h, area.h - 2 * pad)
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
  const s = (['right', 'left', 'below', 'above'] as const).reduce((a, b) => (room[b] / (b === 'right' || b === 'left' ? w : h) > room[a] / (a === 'right' || a === 'left' ? w : h) ? b : a))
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
const short = (p: string, b: Asked) => { const r = b.paths.find((x) => under(p, x)); return r && p !== r ? p.slice(r ? r.length + 1 : 0) : p.split('/').pop() ?? p }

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
      body: body ? `${body}${(info?.businessRole ?? b.role) && (info?.businessRole ?? b.role) !== body ? `\n\n${info?.businessRole ?? b.role}` : ''}` : 'The codebase map has no summary for it yet.',
      ...(info?.responsibilities.length ? { points: info.responsibilities.slice(0, 5) } : {}),
    }
  }
  if (q === 'changed') {
    if (exact) return { title: `${exact.change === 'added' ? 'Added' : exact.change === 'removed' ? 'Removed' : 'Changed'}: ${b.name}`, body: `${exact.before ? `**Before** ${exact.before}\n\n` : ''}**After** ${exact.after}` }
    if (changesIn.length) {
      const said = (p: string) => k.touched.find((t) => t.path === p)?.after
      return {
        title: `${changesIn.length} file${changesIn.length === 1 ? '' : 's'} changed in ${b.name}`,
        points: changesIn.slice(0, 6).map((c) => `\`${short(c.path, b)}\` ${c.status}${said(c.path) ? `: ${said(c.path)}` : ''}`),
        ...(changesIn.length > 6 ? { body: `and ${changesIn.length - 6} more` } : {}),
      }
    }
    if (impactIn.length) return { title: `${b.name} did not change`, body: 'It depends on what did:', points: impactIn.slice(0, 4).map((i) => `\`${short(i.path, b)}\` ${i.reason}`) }
    const dep = k.dependents?.filter((d) => inside(b, d.path)) ?? []
    if (dep.length) return { title: `${b.name} did not change`, body: `It imports ${[...new Set(dep.map((d) => `\`${d.imports.split('/').pop()}\``))].join(', ')}, which did.` }
    return { title: `${b.name} did not change`, body: 'This PR leaves it as it was.' }
  }
  if (exact) return { title: `Why ${b.name} changed`, body: exact.why }
  const whys = [...new Set(touchedIn.map((t) => t.why).filter(Boolean))]
  if (whys.length) return { title: `Why ${b.name} changed`, points: whys.slice(0, 4) }
  if (impactIn.length) return { title: `Why ${b.name} is involved`, points: impactIn.slice(0, 4).map((i) => i.reason) }
  if (changesIn.length) return { title: `Why ${b.name} changed`, body: 'The explanation does not say why for these files.' }
  return { title: `${b.name} did not change`, body: 'Nothing here changed, so there is no why to give.' }
}

/** The question a click on a block answers first: what changed, where something did; else what it is. */
export const firstQuestion = (b: Asked, k: Known): Question => (k.changes.some((c) => inside(b, c.path)) ? 'changed' : 'what')

// --- the paths an answer names ---------------------------------------------------------------------------------------

/** The known paths a text names: written whole (`server/seats.ts`), by a file's name alone (`seats.ts`) when only one
 *  known path ends so, or as a folder (`server/billing/`). In the order they are named, each once. */
export function pathsIn(text: string, known: string[]): string[] {
  const out: string[] = []
  const add = (p?: string) => { if (p && !out.includes(p)) out.push(p) }
  for (const m of text.matchAll(/[\w@.-]+(?:\/[\w@.-]+)*\/?/g)) {
    const t = m[0].replace(/[.,:;]+$/, '').replace(/\/$/, '')
    if (!t.includes('/') && !/\.\w{1,5}$/.test(t)) continue // a word, not a path
    if (known.includes(t)) { add(t); continue }
    const ends = known.filter((k) => k.endsWith('/' + t))
    if (ends.length === 1) { add(ends[0]); continue }
    if (t.includes('/') && known.some((k) => k.startsWith(t + '/'))) add(t)
  }
  return out
}

// --- the tour's stops ------------------------------------------------------------------------------------------------

type TourIn = {
  steps: { title: string; kind: string; what?: string; why?: string; check?: string[]; narrative?: string; lookFor?: string[]; paths: string[] }[]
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
    ...t.steps.map((s, i) => ({ key: `s${i}`, kind: s.kind, title: s.title, what: s.what ?? s.narrative, why: s.why, check: s.check ?? s.lookFor ?? [], paths: s.paths })),
    ...(t.outOfScope.length ? [{ key: 'scope', kind: 'scope', title: 'Out of scope', what: t.outOfScope.map((x) => `\`${x.path}\` ${x.reason}`).join('\n\n'), check: [], paths: t.outOfScope.map((x) => x.path) }] : []),
  ]
}

// --- the Board slide: the discussion board's blocks, their places, the exchanges on it, the activity's checkpoints ------

type Item = { at: string; kind: string; text: string; lane?: string; who?: string }
const plain = (s: string) => s.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`>#|]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim()

/** A turn of the conversation where something happened, in two or three words: what the strip beside the board lists. */
export type CheckIcon = 'start' | 'done' | 'failed' | 'you' | 'asked' | 'replied' | 'push' | 'ci-red' | 'ci-green' | 'comments' | 'approved' | 'merged' | 'working'
export type Checkpoint = { key: string; icon: CheckIcon; label: string; at: string; index: number; live?: boolean }

/** The conversation's checkpoints, oldest first: a run starting and ending (or failing), your words, the agent asking
 *  you or answering you, and what happened outside (a push, the checks, comments, an approval). Not its every tool call
 *  or line. The same checkpoint twice in a row is one. `working`: the run is at work now, said last (with its clock). */
export function checkpointsOf(feed: Item[], working?: { since?: string }): Checkpoint[] {
  const out: Checkpoint[] = []
  let run = '', lastYou = -1, replied = true
  const add = (icon: CheckIcon, label: string, a: Item, index: number) => {
    const prev = out.at(-1)
    if (prev && prev.label === label) { prev.at = a.at; prev.index = index; return }
    out.push({ key: `${a.at}|${index}`, icon, label, at: a.at, index })
  }
  feed.forEach((a, i) => {
    const t = plain(a.text ?? '')
    if (a.kind === 'section') { run = t.split(' ')[0] || 'Run'; replied = true; add('start', `${run} started`, a, i) }
    else if (a.kind === 'you') { if (!t) return; add('you', out.at(-1)?.icon === 'asked' ? 'You answered' : a.lane ? 'You asked' : 'You said', a, i); lastYou = i; replied = false }
    else if (a.kind === 'text') {
      if (/\?\s*$/.test(t) && !a.lane) add('asked', 'Asked you', a, i)
      else if (!replied && lastYou >= 0) { add('replied', a.lane ? `${a.lane === 'intent' ? 'Intent' : 'Understanding'} answered` : 'Agent replied', a, i); replied = true }
    }
    else if (a.kind === 'result') add('done', /review posted|posted the review/i.test(t) ? 'Review posted' : `${run || 'Run'} done`, a, i)
    else if (a.kind === 'error') add('failed', `${run || 'Run'} failed`, a, i)
    else if (a.kind === 'event') {
      const n = /(\d+)\s+commits?/i.exec(t)?.[1]
      if (/\bpush(ed)?\b/i.test(t)) add('push', n ? `Pushed ${n} commit${n === '1' ? '' : 's'}` : 'Pushed', a, i)
      else if (/\b(ci|checks?)\b/i.test(t) && /fail|red|broke/i.test(t)) add('ci-red', 'CI red', a, i)
      else if (/\b(ci|checks?)\b/i.test(t) && /pass|green/i.test(t)) add('ci-green', 'CI green', a, i)
      else if (/\bmerged\b/i.test(t)) add('merged', 'Merged', a, i)
      else if (/\bapproved\b/i.test(t)) add('approved', 'Approved', a, i)
      else if (/\bcomments?\b|\breview(ed)?\b/i.test(t)) add('comments', /\breview/i.test(t) && !/comment/i.test(t) ? 'Reviewed' : 'New comments', a, i)
    }
  })
  if (working) out.push({ key: 'live', icon: 'working', label: 'Working', at: working.since ?? '', index: feed.length - 1, live: true })
  return out
}

/** One exchange of the chat: your words, and the agent's latest words after them (none yet: it is thinking). */
export type Exchange = { key: string; n: number; ask: string; at: string; reply?: string; index: number }
export function exchangesOf(feed: Item[]): Exchange[] {
  const out: Exchange[] = []
  feed.forEach((a, i) => {
    if (a.kind === 'you' && plain(a.text ?? '')) out.push({ key: `${a.at}|${i}`, n: out.length + 1, ask: a.text, at: a.at, index: i })
    else if (out.length && (a.kind === 'text' || (a.kind === 'result' && !out.at(-1)!.reply)) && plain(a.text ?? '')) out.at(-1)!.reply = a.text
  })
  return out
}

export type Tone = 'ok' | 'wait' | 'fail' | 'run' | 'idle'
/** A block of the board: the work itself at the centre, then what it is about around it. `paths`: what it stands for in
 *  the code (an area of the change); `body` and `points`: what it says when you click it (an area answers its three
 *  questions from the explanation instead). */
export type BoardBlock = { id: string; kind: 'subject' | 'area' | 'checks' | 'threads' | 'question' | 'pr'; title: string; sub?: string; tone?: Tone; paths: string[]; body?: string; points?: string[] }

/** The areas of a change: its files grouped by folder, as deep as keeps them to `most` groups (and splits them, when it
 *  can), busiest first. A file at the root is an area of its own. */
export function areasOf(changes: { path: string; status: string }[], most = 6): BoardBlock[] {
  if (!changes.length) return []
  const group = (depth: number) => {
    const g = new Map<string, { path: string; status: string }[]>()
    for (const c of changes) { const parts = c.path.split('/'); const dir = parts.length > 1 ? parts.slice(0, Math.min(depth, parts.length - 1)).join('/') : c.path; g.set(dir, [...(g.get(dir) ?? []), c]) }
    return g
  }
  let best = group(1)
  for (let d = 2; d <= 4; d++) { const g = group(d); if (g.size > most) break; if (g.size > best.size) best = g }
  return [...best].sort((a, b) => b[1].length - a[1].length).slice(0, most).map(([dir, cs]) => ({
    id: `area:${dir}`, kind: 'area' as const, title: dir.split('/').pop() || dir, sub: `${cs.length} file${cs.length === 1 ? '' : 's'} · ${dir}`,
    tone: cs.every((c) => c.status === 'added') ? 'ok' as const : 'run' as const, paths: [dir],
  }))
}

/** What a block says when you click it: an area answers from the explanation; the others say what they hold. */
export function blockAnswer(b: BoardBlock, q: Question, k?: Known): Answer {
  if (b.kind === 'area' && k) return answerFor(q, { name: b.title, paths: b.paths }, k)
  return { title: b.sub ? `${b.title}: ${b.sub}` : b.title, ...(b.body ? { body: b.body } : {}), ...(b.points?.length ? { points: b.points } : {}) }
}

/** The block an exchange is about: the one whose paths its answer names, else the one you were on when you asked, else
 *  the work itself. */
export function blockOfExchange(x: Exchange, blocks: BoardBlock[], asked?: string): string {
  const withPaths = blocks.filter((b) => b.paths.length).map((b) => ({ id: b.id, paths: b.paths }))
  const named = x.reply ? blocksFor(pathsIn(x.reply, withPaths.flatMap((b) => b.paths).concat(knownFiles(x.reply))), withPaths) : []
  return named[0] ?? (asked && blocks.some((b) => b.id === asked) ? asked : 'subject')
}
// (a file named in full is a path even when no block is that file: it lands on the area that holds it)
const knownFiles = (text: string) => [...text.matchAll(/[\w@.-]+(?:\/[\w@.-]+)+\.\w{1,5}/g)].map((m) => m[0])

/** Where each block sits in a board of `area`: the work at the centre, the areas of the change in rows above it, the
 *  rest (checks, threads, open questions) in rows below; each band centred, the free height shared evenly, and every
 *  block smaller together when it would not fit. Never over another, never off the board. */
export function layoutBoard(blocks: BoardBlock[], area: { w: number; h: number }, pad = 16): Map<string, Rect> {
  const out = new Map<string, Rect>()
  const centre = blocks.find((b) => b.kind === 'subject')
  const top = blocks.filter((b) => b.kind === 'area' || b.kind === 'pr'), bottom = blocks.filter((b) => b.kind !== 'subject' && b.kind !== 'area' && b.kind !== 'pr')
  const W = Math.max(0, area.w - 2 * pad), H = Math.max(0, area.h - 2 * pad)
  let bw = 184, bh = 68, cw = 260, ch = 92, gap = 16
  const rowsOf = (n: number, w: number) => { const cols = Math.max(1, Math.floor((W + gap) / (w + gap))); return { cols, rows: Math.ceil(n / cols) } }
  // smaller together until it fits (never under half)
  for (let s = 1; s >= 0.5; s -= 0.05) {
    const w = Math.min(184 * s, W), h = 68 * s, g = 16 * s
    const need = (rowsOf(top.length, w).rows + rowsOf(bottom.length, w).rows) * (h + g) + Math.min(92 * s, H) + 2 * g * 2
    bw = w; bh = h; cw = Math.min(260 * s, W); ch = 92 * s; gap = g
    if (need <= H) break
  }
  const tr = rowsOf(top.length, bw), br = rowsOf(bottom.length, bw)
  const bandH = (r: number) => (r ? r * bh + (r - 1) * gap : 0)
  const used = bandH(tr.rows) + bandH(br.rows) + ch
  const parts = (tr.rows ? 1 : 0) + (br.rows ? 1 : 0)
  const space = Math.max(gap, (H - used) / (parts + 2)) // even: above, between each, below
  let y = pad + space
  const band = (list: BoardBlock[], cols: number) => {
    for (let r = 0; r * cols < list.length; r++) {
      const row = list.slice(r * cols, r * cols + cols)
      const rowW = row.length * bw + (row.length - 1) * gap
      row.forEach((b, i) => out.set(b.id, { x: pad + (W - rowW) / 2 + i * (bw + gap), y, w: bw, h: bh }))
      y += bh + gap
    }
    y += space - gap
  }
  if (top.length) band(top, tr.cols)
  if (centre) { out.set(centre.id, { x: pad + (W - cw) / 2, y, w: cw, h: ch }); y += ch + space }
  if (bottom.length) band(bottom, br.cols)
  // (what still did not fit is lifted in: the whole is centred in the height that is there)
  const last = Math.max(...[...out.values()].map((r) => r.y + r.h), 0)
  if (last > area.h - pad) { const k = (area.h - 2 * pad) / (last - pad); for (const [id, r] of out) out.set(id, { x: r.x, y: pad + (r.y - pad) * k, w: r.w, h: r.h * k }) }
  return out
}
