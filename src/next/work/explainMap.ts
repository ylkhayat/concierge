// The Explain slide's map (ExplainSlide.tsx), as pure functions (explainMap.test.ts): when opening the slide starts the
// explanation, which parts of the map the data has so far (they come in place as they arrive), and the parts of the code
// touched, grouped into at most six boxes sized by how much changed in each.
import type { Overlay, Skeleton, Touched } from '../../../server/explain.ts'

/** The start guard. Opening the slide is the request: it starts an explanation when there is none for this head, none is
 *  running, none failed (a failure shows its reason and a Retry; it never loops), none was asked for already (switching away
 *  and back asks nothing again), and the code is on this machine. One that is out of date is shown as it is, with "Update". */
export function shouldStart(s: {
  active: boolean
  loaded: boolean
  overlay: boolean
  state?: string
  repo: boolean
  asked: boolean
}): boolean {
  return (
    s.active &&
    s.loaded &&
    !s.overlay &&
    !s.asked &&
    s.repo &&
    s.state !== 'running' &&
    s.state !== 'queued' &&
    s.state !== 'failed'
  )
}

/** What the explanation has so far: users (the business reading), code (the files touched), turns (how it was read and how it
 *  turned). Each box of the map is drawn in place when its part is here, a skeleton of the same size until then. */
export type Parts = { users: boolean; code: boolean; turns: boolean }
export function partsOf(o?: Partial<Overlay>): Parts {
  return {
    users: !!o?.business?.headline,
    code: !!o?.touched?.length,
    turns: !!(o?.tour?.steps?.length || (o?.iteration ?? 0) > 0),
  }
}
/** How many of the three are in: the slide's progress, as dots. */
export const doneOf = (p: Parts) => [p.users, p.code, p.turns].filter(Boolean).length

export type Group = {
  id: string
  name: string
  files: Touched[]
  weight: number
  added: number
  modified: number
  removed: number
}
export const MAX_GROUPS = 6

const under = (p: string, root: string) => p === root || p.startsWith(`${root}/`)
/** The touched files in the systems they belong to (the map's own), else in their top folder; the biggest first, `more` the
 *  files of the groups left out. `weight` is each group's files against the biggest's: its box's size. */
export function groupsOf(
  touched: Touched[] | undefined,
  systems: Skeleton['systems'] = [],
): { groups: Group[]; more: number } {
  const by = new Map<string, Group>()
  for (const t of touched ?? []) {
    const sys = systems
      .filter((s) => s.paths.some((p) => under(t.path, p)))
      .sort((a, b) => Math.max(...b.paths.map((p) => p.length)) - Math.max(...a.paths.map((p) => p.length)))[0]
    const top = t.path.includes('/') ? t.path.split('/')[0] : '(root)'
    const id = sys?.id ?? top,
      g = by.get(id) ?? { id, name: sys?.name ?? top, files: [], weight: 1, added: 0, modified: 0, removed: 0 }
    g.files.push(t)
    g[t.change]++
    by.set(id, g)
  }
  const all = [...by.values()].sort((a, b) => b.files.length - a.files.length || a.name.localeCompare(b.name))
  const groups = all.slice(0, MAX_GROUPS),
    max = groups[0]?.files.length ?? 1
  for (const g of groups) g.weight = g.files.length / max
  return { groups, more: all.slice(MAX_GROUPS).reduce((n, g) => n + g.files.length, 0) }
}

/** The group a path belongs to, by the same rule as `groupsOf` (the system with the longest matching path, else the top folder). */
export function groupIdOf(path: string, systems: Skeleton['systems'] = []): string {
  const sys = systems
    .filter((s) => s.paths.some((p) => under(path, p)))
    .sort((a, b) => Math.max(...b.paths.map((p) => p.length)) - Math.max(...a.paths.map((p) => p.length)))[0]
  return sys?.id ?? (path.includes('/') ? path.split('/')[0] : '(root)')
}

/** Three to six words of what a file's change is: the start of its sentence, cut where the sentence pauses. */
export function whatOf(after: string | undefined): string {
  const first = (after ?? '')
    .replace(/[`*_]/g, '')
    .split(/[.:;—–]|, | - /)[0]
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return first.slice(0, 9).join(' ')
}

// ---- the map's layout (pure: explainMap.test.ts) ------------------------------------------------------------------------
// Left to right: the change (one card), its parts (a grid of cards, each as tall as what it holds), the reading order (a
// vertical path). The rows of the grid have one height for the whole slide (so a part that is short leaves ground under it,
// it never moves a part under it), and the room decides how many files each part shows. Connectors run in the gutters and the
// channels between rows and enter a card at its edge: they cross no card and no text.
export type Rect = { x: number; y: number; w: number; h: number }
export type PartIn = {
  id: string
  name: string
  files: { path: string; change: Touched['change']; what: string }[]
  added: number
  modified: number
  removed: number
  share: number
}
export type StepIn = { title: string; what?: string; targets: { part: string; path?: string }[] }
export type PlacedPart = PartIn & Rect & { rows: number; more: number; col: number; row: number; slot: number }
export type PlacedStep = StepIn & Rect & { i: number; cy: number; two: boolean }
export type Wire = {
  id: string
  d: string
  pts: [number, number][]
  kind: 'root' | 'step'
  part: string
  step?: number
}
export type Laid = {
  root: Rect
  parts: PlacedPart[]
  steps: PlacedStep[]
  wires: Wire[]
  cols: number
  n: number
  skeleton: boolean
  area: { w: number; h: number }
  scale: number
}

export const PAD = 24,
  CH = 24,
  CHMIN = 10,
  PART_MIN = 230,
  PART_MAX = 420,
  GUT = 48,
  GA = 36,
  GR = 56,
  ROOT_H = 150,
  ROW_H = 24,
  HEAD_H = 22,
  LANE_H = 36,
  MAXN = 6,
  MAXSTEPS = 9
const SKEL_PARTS = 3,
  SKEL_STEPS = 5
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
/** The map is never drawn larger than the page's own text (a wide screen gets more room for content, not bigger type). */
export const scaleOf = (_a: { w: number; h: number }) => 1
/** A card's height for `files` files in a part that shows `n` of them: its name, its bar, the rows, and "+N more" when some are left. */
export const cardH = (n: number, files: number) => {
  const rows = Math.min(n, files)
  if (rows === 0) return 8 + HEAD_H + 6 + 4 + 8 // (the compact card: name, count and bar only)
  return 10 + HEAD_H + 8 + 4 + (rows > 0 ? 8 + rows * ROW_H : 0) + (files > rows && rows > 0 ? ROW_H : 0) + 10 // (no room for a file: the count in its head says how many)
}
const WORST = (n: number) => cardH(n, n + 1) // the tallest a card gets at n rows: what every row of the grid is as tall as

/** The grid for `cols` columns of the room `w` wide: the most files a part shows (up to MAXN) that fit `rows` rows in `h`. */
function fit(cols: number, rows: number, Wg: number, h: number) {
  const cw = clamp(Math.floor((Wg - (cols - 1) * GUT) / cols), 60, PART_MAX)
  const at = (ch: number) => {
    let n = MAXN
    while (n > 0 && ch + rows * WORST(n) + (rows - 1) * ch > h) n--
    return n
  }
  const n = at(CH)
  // not even the names fit with the channels at their width: the channels narrow (they are all that is between the cards)
  return n > 0 || CH + rows * WORST(0) + (rows - 1) * CH <= h ? { cols, cw, n, ch: CH } : { cols, cw, n: 0, ch: CHMIN }
}

/** `expect`: how many parts there will be, when it is known before they are (the changed paths come first): the skeleton is laid out for them. */
export function layoutExplain(
  parts: PartIn[] | undefined,
  steps: StepIn[] | undefined,
  full: { w: number; h: number },
  expect?: number,
): Laid {
  const skeleton = !parts,
    scale = scaleOf(full),
    area = { w: Math.round(full.w / scale), h: Math.round(full.h / scale) }
  const P = parts?.length ?? expect ?? SKEL_PARTS,
    Peff = Math.max(P, 1)
  const wA = clamp(Math.round(area.w * 0.19), 200, 340),
    wS0 = clamp(Math.round(area.w * 0.22), 190, 380)
  const Wg = area.w - 2 * PAD - wA - GA - GR - wS0
  const H = area.h - LANE_H - PAD - PAD - CH // the room for the grid under its top channel (its channels in it)
  // columns: one wide column unless another gives the parts room for two more files
  let best = fit(1, Peff, Wg, H)
  for (let c = 2; c <= Math.min(3, Peff); c++) {
    if ((Wg - (c - 1) * GUT) / c < PART_MIN) break
    const f = fit(c, Math.ceil(Peff / c), Wg, H)
    if (f.n >= best.n + 2) best = f // (another column only when it gives parts room for two more files)
  }
  const { cols, cw, n, ch } = best
  const rows = Math.ceil(P / cols)
  const pitch = WORST(n),
    gridTop = PAD + ch
  const x0 = PAD + wA + GA,
    colX = (k: number) => x0 + k * (cw + GUT),
    rowY = (r: number) => gridTop + r * (pitch + ch)
  const stepsX = colX(cols - 1) + cw + GR,
    wS = clamp(area.w - PAD - stepsX, 160, 460)
  const root: Rect = { x: PAD, y: gridTop, w: wA, h: ROOT_H }
  const placed: PlacedPart[] = (
    parts ??
    Array.from({ length: P }, (_, i) => ({
      id: `~${i}`,
      name: '',
      files: [],
      added: 0,
      modified: 0,
      removed: 0,
      share: 0,
    }))
  ).map((p, i) => {
    const k = i % cols,
      r = Math.floor(i / cols),
      total = skeleton ? n + 1 : p.files.length,
      rr = Math.min(n, total)
    return {
      ...p,
      x: colX(k),
      y: rowY(r),
      w: cw,
      h: cardH(n, total),
      rows: rr,
      more: Math.max(0, total - rr),
      col: k,
      row: r,
      slot: i,
    }
  })
  const SP = clamp(Math.floor((H - ch) / MAXSTEPS), 32, 60),
    two = SP >= 44
  const placedSteps: PlacedStep[] = (
    steps ?? Array.from({ length: SKEL_STEPS }, () => ({ title: '', targets: [] }))
  ).map((s, i) => ({ ...s, i, two, x: stepsX, y: gridTop + i * SP, w: wS, h: SP, cy: gridTop + i * SP + SP / 2 }))
  // ---- the connectors, all in gutters (the free ground between columns, between rows, and beside the steps)
  const wires: Wire[] = []
  const gutterL = (k: number) => colX(k) - (k === 0 ? GA : GUT) / 2,
    gutterR = (k: number) => colX(k) + cw + (k === cols - 1 ? GR : GUT) / 2
  const yc = (r: number) => rowY(r) - ch / 2
  const headY = (p: PlacedPart) => p.y + (p.rows === 0 ? 8 : 10) + HEAD_H / 2
  const targetY = (p: PlacedPart, path?: string) => {
    const j = path ? p.files.slice(0, p.rows).findIndex((f) => f.path === path) : -1
    const body = p.y + 10 + HEAD_H + 8 + 4 + 8
    if (j >= 0) return body + j * ROW_H + ROW_H / 2
    if (p.more > 0 && p.rows > 0) return body + p.rows * ROW_H + ROW_H / 2
    return headY(p)
  }
  if (!skeleton) {
    // the change: one short connector to the first column, a trunk in the gutter between them
    const R: [number, number] = [root.x + root.w, root.y + 28],
      xr = gutterL(0)
    for (const p of placed.filter((q) => q.col === 0)) {
      const ty = headY(p)
      const pts: [number, number][] = [R, [xr, R[1]], [xr, ty], [p.x, ty]]
      wires.push({ id: `root:${p.id}`, d: orth(pts), pts, kind: 'root', part: p.id })
    }
    if (steps)
      for (const s of placedSteps)
        for (const t of s.targets) {
          const p = placed.find((q) => q.id === t.part)
          if (!p) continue
          const ty = targetY(p, t.path),
            S: [number, number] = [stepsX, s.cy],
            lane = gutterR(cols - 1),
            lx = gutterR(p.col)
          const pts: [number, number][] =
            p.col === cols - 1
              ? [S, [lane, S[1]], [lane, ty], [p.x + p.w, ty]]
              : [S, [lane, S[1]], [lane, yc(p.row)], [lx, yc(p.row)], [lx, ty], [p.x + p.w, ty]]
          wires.push({ id: `step:${s.i}:${p.id}`, d: orth(pts), pts, kind: 'step', part: p.id, step: s.i })
        }
  }
  return { root, parts: placed, steps: placedSteps, wires, cols, n, skeleton, area, scale }
}

/** A path through the corners at right angles, each corner rounded a little. */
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

/** How many parts the change will have, from the paths it changes (known before the explanation has said anything of them). */
export function expectedParts(o: Overlay | undefined, skeleton: Skeleton | undefined): number | undefined {
  const ch = o?.facts?.changes
  if (!ch?.length) return undefined
  return groupsOf(
    ch.map((c) => ({ path: c.path, change: c.status, after: '', why: '' })),
    skeleton?.systems,
  ).groups.length
}

/** What the layout is given: the groups of the touched files as parts (a part's share is its files of all of them), the steps
 *  with the parts (and files) they are about. */
export function inputsOf(
  o: Overlay | undefined,
  skeleton: Skeleton | undefined,
): { parts?: PartIn[]; steps?: StepIn[]; more: number } {
  if (!o?.touched?.length) return { steps: undefined, more: 0 }
  const { groups, more } = groupsOf(o.touched, skeleton?.systems)
  const total = o.touched.length
  // the files the reading order names first lead each part (the rest keep their order)
  const first = new Map<string, number>()
  o.tour?.steps?.forEach((s, i) => {
    for (const p of s.paths ?? []) if (!first.has(p)) first.set(p, i)
  })
  const rank = (p: string) => first.get(p) ?? 1e6
  const parts: PartIn[] = groups.map((g) => ({
    id: g.id,
    name: g.name,
    added: g.added,
    modified: g.modified,
    removed: g.removed,
    share: g.files.length / total,
    files: [...g.files]
      .sort((a, b) => rank(a.path) - rank(b.path))
      .map((f) => ({ path: f.path, change: f.change, what: whatOf(f.after) })),
  }))
  const ids = new Set(groups.map((g) => g.id))
  const steps: StepIn[] | undefined = o.tour?.steps?.length
    ? o.tour.steps.map((s) => {
        const seen = new Set<string>(),
          targets: StepIn['targets'] = []
        for (const path of s.paths ?? []) {
          const part = groupIdOf(path, skeleton?.systems)
          if (!ids.has(part) || seen.has(part)) continue
          seen.add(part)
          targets.push({ part, path })
          if (targets.length === 3) break
        }
        return { title: s.title, what: s.what ?? s.narrative, targets }
      })
    : undefined
  return { parts, steps, more }
}

/** The pushes whose explanation was asked for from the slide (kept for the page's life: coming back asks nothing again). */
const asked = new Set<string>()
export const askedKey = (pr: { id: string; headSha: string }) => `${pr.id}@${pr.headSha}`
export const hasAsked = (pr: { id: string; headSha: string }) => asked.has(askedKey(pr))
export const markAsked = (key: string) => void asked.add(key)
export const clearAsked = (key: string) => void asked.delete(key)
export const wasAsked = (key: string) => asked.has(key)
