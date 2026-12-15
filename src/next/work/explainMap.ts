// The Explain slide's map (ExplainSlide.tsx), as pure functions (explainMap.test.ts): when opening the slide starts the
// explanation, which parts of the map the data has so far (they come in place as they arrive), and the parts of the code
// touched, grouped into at most six boxes sized by how much changed in each.
import type { Overlay, Skeleton, Touched } from '../../../server/explain.ts'

/** The start guard. Opening the slide is the request: it starts an explanation when there is none for this head, none is
 *  running, none failed (a failure shows its reason and a Retry; it never loops), none was asked for already (switching away
 *  and back asks nothing again), and the code is on this machine. One that is out of date is shown as it is, with "Update". */
export function shouldStart(s: { active: boolean; loaded: boolean; overlay: boolean; state?: string; repo: boolean; asked: boolean }): boolean {
  return s.active && s.loaded && !s.overlay && !s.asked && s.repo && s.state !== 'running' && s.state !== 'queued' && s.state !== 'failed'
}

/** What the explanation has so far: users (the business reading), code (the files touched), turns (how it was read and how it
 *  turned). Each box of the map is drawn in place when its part is here, a skeleton of the same size until then. */
export type Parts = { users: boolean; code: boolean; turns: boolean }
export function partsOf(o?: Partial<Overlay>): Parts {
  return { users: !!o?.business?.headline, code: !!o?.touched?.length, turns: !!(o?.tour?.steps?.length || (o?.iteration ?? 0) > 0) }
}
/** How many of the three are in: the slide's progress, as dots. */
export const doneOf = (p: Parts) => [p.users, p.code, p.turns].filter(Boolean).length

export type Group = { id: string; name: string; files: Touched[]; weight: number; added: number; modified: number; removed: number }
export const MAX_GROUPS = 6

const under = (p: string, root: string) => p === root || p.startsWith(`${root}/`)
/** The touched files in the systems they belong to (the map's own), else in their top folder; the biggest first, `more` the
 *  files of the groups left out. `weight` is each group's files against the biggest's: its box's size. */
export function groupsOf(touched: Touched[] | undefined, systems: Skeleton['systems'] = []): { groups: Group[]; more: number } {
  const by = new Map<string, Group>()
  for (const t of touched ?? []) {
    const sys = systems.filter((s) => s.paths.some((p) => under(t.path, p))).sort((a, b) => Math.max(...b.paths.map((p) => p.length)) - Math.max(...a.paths.map((p) => p.length)))[0]
    const top = t.path.includes('/') ? t.path.split('/')[0] : '(root)'
    const id = sys?.id ?? top, g = by.get(id) ?? { id, name: sys?.name ?? top, files: [], weight: 1, added: 0, modified: 0, removed: 0 }
    g.files.push(t); g[t.change]++
    by.set(id, g)
  }
  const all = [...by.values()].sort((a, b) => b.files.length - a.files.length || a.name.localeCompare(b.name))
  const groups = all.slice(0, MAX_GROUPS), max = groups[0]?.files.length ?? 1
  for (const g of groups) g.weight = g.files.length / max
  return { groups, more: all.slice(MAX_GROUPS).reduce((n, g) => n + g.files.length, 0) }
}

/** The group a path belongs to, by the same rule as `groupsOf` (the system with the longest matching path, else the top folder). */
export function groupIdOf(path: string, systems: Skeleton['systems'] = []): string {
  const sys = systems.filter((s) => s.paths.some((p) => under(path, p))).sort((a, b) => Math.max(...b.paths.map((p) => p.length)) - Math.max(...a.paths.map((p) => p.length)))[0]
  return sys?.id ?? (path.includes('/') ? path.split('/')[0] : '(root)')
}

/** Three to six words of what a file's change is: the start of its sentence, cut where the sentence pauses. */
export function whatOf(after: string | undefined): string {
  const first = (after ?? '').replace(/[`*_]/g, '').split(/[.:;—–]|, | - /)[0].trim().split(/\s+/).filter(Boolean)
  return first.slice(0, 6).join(' ')
}

// ---- the map's layout (pure: explainMap.test.ts) ------------------------------------------------------------------------
// Left to right: the change (one card), its parts (a grid of cards, each as tall as what it holds), the reading order (a
// vertical path). The rows of the grid have one height for the whole slide (so a part that is short leaves ground under it,
// it never moves a part under it), and the room decides how many files each part shows. Connectors run in the gutters and the
// channels between rows and enter a card at its edge: they cross no card and no text.
export type Rect = { x: number; y: number; w: number; h: number }
export type PartIn = { id: string; name: string; files: { path: string; change: Touched['change']; what: string }[]; added: number; modified: number; removed: number; share: number }
export type StepIn = { title: string; targets: { part: string; path?: string }[] }
export type PlacedPart = PartIn & Rect & { rows: number; more: number; col: number; row: number; slot: number }
export type PlacedStep = StepIn & Rect & { i: number; cy: number }
export type Wire = { id: string; d: string; pts: [number, number][]; kind: 'root' | 'step'; part: string; step?: number }
export type Laid = { root: Rect; parts: PlacedPart[]; steps: PlacedStep[]; wires: Wire[]; cols: number; n: number; skeleton: boolean }

export const PAD = 16, CH = 16, PART_MIN = 232, PART_MAX = 380, GUT = 40, GA = 30, ROOT_H = 150, ROW_H = 24, HEAD_H = 22, LANE_H = 36, MAXN = 14, MAXSTEPS = 9
const SKEL_PARTS = 3, SKEL_STEPS = 5
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
/** A card's height for `files` files in a part that shows `n` of them: its name, its bar, the rows, and "+N more" when some are left. */
export const cardH = (n: number, files: number) => {
  const rows = Math.min(n, files)
  return 10 + HEAD_H + 8 + 4 + (rows > 0 ? 8 + rows * ROW_H : 0) + (files > rows && rows > 0 ? ROW_H : 0) + 10 // (no room for a file: the count in its head says how many)
}
const WORST = (n: number) => cardH(n, n + 1) // the tallest a card gets at n rows: what every row of the grid is as tall as

export function layoutExplain(parts: PartIn[] | undefined, steps: StepIn[] | undefined, area: { w: number; h: number }): Laid {
  const skeleton = !parts
  const P = parts?.length ?? SKEL_PARTS, Peff = Math.max(P, SKEL_PARTS)
  const wA = clamp(Math.round(area.w * 0.2), 200, 320), wS = clamp(Math.round(area.w * 0.18), 176, 280)
  const gR = 22 + MAXSTEPS * 5
  const Wg = area.w - 2 * PAD - wA - GA - gR - wS
  const cols = clamp(Math.min(Peff, Math.floor((Wg + GUT) / (PART_MIN + GUT))), 1, 3)
  const cw = clamp(Math.floor((Wg - (cols - 1) * GUT) / cols), 60, PART_MAX)
  const rows = Math.ceil(P / cols)
  const H = area.h - LANE_H - PAD
  // the most files a part shows that still fits every row
  let n = MAXN
  while (n > 0 && CH + rows * WORST(n) + (rows - 1) * CH > H - PAD) n--
  const pitch = WORST(n), gridH = rows * pitch + (rows - 1) * CH
  const off = clamp(Math.floor((H - PAD - CH - gridH) * 0.35), 0, 120)
  const gridTop = PAD + CH + off, x0 = PAD + wA + GA
  const colX = (k: number) => x0 + k * (cw + GUT), rowY = (r: number) => gridTop + r * (pitch + CH)
  const stepsX = colX(cols - 1) + cw + gR
  const root: Rect = { x: PAD, y: gridTop + Math.max(0, Math.floor((gridH - ROOT_H) / 2)), w: wA, h: ROOT_H }
  const placed: PlacedPart[] = (parts ?? Array.from({ length: SKEL_PARTS }, (_, i) => ({ id: `~${i}`, name: '', files: [], added: 0, modified: 0, removed: 0, share: 0 }))).map((p, i) => {
    const k = i % cols, r = Math.floor(i / cols), total = skeleton ? n + 1 : p.files.length, rr = Math.min(n, total)
    return { ...p, x: colX(k), y: rowY(r), w: cw, h: cardH(n, total), rows: rr, more: Math.max(0, total - rr), col: k, row: r, slot: i }
  })
  const SP = clamp(Math.floor((H - PAD - CH) / MAXSTEPS), 30, 46)
  const placedSteps: PlacedStep[] = (steps ?? Array.from({ length: SKEL_STEPS }, () => ({ title: '', targets: [] }))).map((s, i) => ({ ...s, i, x: stepsX, y: gridTop + i * SP, w: wS, h: SP, cy: gridTop + i * SP + SP / 2 }))
  // ---- the connectors
  const wires: Wire[] = []
  const R: [number, number] = [root.x + root.w, root.y + root.h / 2], xr = R[0] + 14
  const yc = (r: number) => rowY(r) - CH / 2
  const targetY = (p: PlacedPart, path?: string) => {
    const j = path ? p.files.slice(0, p.rows).findIndex((f) => f.path === path) : -1
    const body = p.y + 10 + HEAD_H + 8 + 4 + 8
    if (j >= 0) return body + j * ROW_H + ROW_H / 2
    if (p.more > 0 && p.rows > 0) return body + p.rows * ROW_H + ROW_H / 2
    return p.y + 10 + HEAD_H / 2
  }
  if (!skeleton) for (const p of placed) {
    const ty = p.y + 10 + HEAD_H / 2
    const pts: [number, number][] = p.col === 0 ? [R, [xr, R[1]], [xr, ty], [p.x, ty]] : [R, [xr, R[1]], [xr, yc(p.row)], [p.x - 7, yc(p.row)], [p.x - 7, ty], [p.x, ty]]
    wires.push({ id: `root:${p.id}`, d: orth(pts), pts, kind: 'root', part: p.id })
  }
  if (!skeleton && steps) for (const s of placedSteps) for (const t of s.targets) {
    const p = placed.find((q) => q.id === t.part)
    if (!p) continue
    const ty = targetY(p, t.path), S: [number, number] = [stepsX, s.cy], last = p.col === cols - 1
    const lx = p.x + p.w + (last ? 14 : 10) + (s.i % (last ? MAXSTEPS : 6)) * (last ? 5 : 4)
    const lane = last ? lx : stepsX - gR + 14 + (s.i % MAXSTEPS) * 5
    const pts: [number, number][] = last ? [S, [lane, S[1]], [lane, ty], [p.x + p.w, ty]] : [S, [lane, S[1]], [lane, yc(p.row)], [lx, yc(p.row)], [lx, ty], [p.x + p.w, ty]]
    wires.push({ id: `step:${s.i}:${p.id}`, d: orth(pts), pts, kind: 'step', part: p.id, step: s.i })
  }
  return { root, parts: placed, steps: placedSteps, wires, cols, n, skeleton }
}

/** A path through the corners at right angles, each corner rounded a little. */
export function orth(pts: [number, number][], r = 5): string {
  const p = pts.filter((q, i) => i === 0 || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1])
  let d = `M ${p[0][0]} ${p[0][1]}`
  for (let i = 1; i < p.length; i++) {
    const [x, y] = p[i]
    if (i === p.length - 1) { d += ` L ${x} ${y}`; break }
    const [px, py] = p[i - 1], [nx, ny] = p[i + 1]
    const a = Math.min(r, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2)
    const ux = Math.sign(x - px), uy = Math.sign(y - py), vx = Math.sign(nx - x), vy = Math.sign(ny - y)
    d += ` L ${x - ux * a} ${y - uy * a} Q ${x} ${y} ${x + vx * a} ${y + vy * a}`
  }
  return d
}

/** What the layout is given: the groups of the touched files as parts (a part's share is its files of all of them), the steps
 *  with the parts (and files) they are about. */
export function inputsOf(o: Overlay | undefined, skeleton: Skeleton | undefined): { parts?: PartIn[]; steps?: StepIn[]; more: number } {
  if (!o?.touched?.length) return { steps: undefined, more: 0 }
  const { groups, more } = groupsOf(o.touched, skeleton?.systems)
  const total = o.touched.length
  const parts: PartIn[] = groups.map((g) => ({ id: g.id, name: g.name, added: g.added, modified: g.modified, removed: g.removed, share: g.files.length / total, files: g.files.map((f) => ({ path: f.path, change: f.change, what: whatOf(f.after) })) }))
  const ids = new Set(groups.map((g) => g.id))
  const steps: StepIn[] | undefined = o.tour?.steps?.length ? o.tour.steps.map((s) => {
    const seen = new Set<string>(), targets: StepIn['targets'] = []
    for (const path of s.paths ?? []) {
      const part = groupIdOf(path, skeleton?.systems)
      if (!ids.has(part) || seen.has(part)) continue
      seen.add(part); targets.push({ part, path })
      if (targets.length === 3) break
    }
    return { title: s.title, targets }
  }) : undefined
  return { parts, steps, more }
}

/** The pushes whose explanation was asked for from the slide (kept for the page's life: coming back asks nothing again). */
const asked = new Set<string>()
export const askedKey = (pr: { id: string; headSha: string }) => `${pr.id}@${pr.headSha}`
export const hasAsked = (pr: { id: string; headSha: string }) => asked.has(askedKey(pr))
export const markAsked = (key: string) => void asked.add(key)
export const clearAsked = (key: string) => void asked.delete(key)
export const wasAsked = (key: string) => asked.has(key)
