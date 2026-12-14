// The map's layout (mindmap.ts → Board.tsx): one rule at every depth. The Term in view (`focus`, else the whole work)
// is a labelled group on the dotted ground: its Given at its left, its Gives at its right, its parts between them in
// order, joined left to right. At rest the whole work's three parts (Problem, Solution, Outcome) are open, each with its
// own parts as closed boxes: two open levels. Opening a part gives it the room: its siblings stay closed boxes in a
// narrow column on their side (in order), then icon chips. Never more than two open levels; what does not fit is "+N".
// Pure and tested (mindmap.test.ts).
import { PAD, type Laid, type Placed, type Tree, type View, type Wire } from './whiteboard.ts'

export const MAP_HEAD = 36 // the board's head: the way back (root › Solution) and the lens
const GAP = 12, HEAD = 26, EDGE = 18, BOX = 34, CARD = 46, MIN_W = 150, CHIP = 40, RAIL = 168

export function layoutMap(t: Tree, view: View, area: { w: number; h: number }): Laid {
  const items: Placed[] = [], wires: Wire[] = []
  const W = Math.max(0, area.w - 2 * PAD), H = Math.max(0, area.h - 2 * PAD - MAP_HEAD)
  const kids = (k: string) => t.kids.get(k) ?? []
  const root = t.roots[0]
  if (!root) return { items, wires, rectOf: () => undefined }
  const parts = (k: string) => kids(k).filter((c) => t.nodes.get(c)!.kind !== 'thread')
  const reds = (k: string) => kids(k).filter((c) => t.nodes.get(c)!.kind === 'thread')
  const F = view.focus && t.nodes.has(view.focus) && parts(view.focus).length ? view.focus : root
  const opened = parts(F).find((c) => view.open.has(c) && parts(c).length + reds(c).length > 0)

  /** A closed box (or a chip when `w` is narrow). */
  const box = (k: string, x: number, y: number, w: number, depth: number) => items.push({ id: k, node: k, type: 'line', x, y, w, h: BOX, depth, count: parts(k).length, open: false })
  const colsFor = (k: string, w: number) => Math.max(1, Math.min(parts(k).length || 1, Math.floor((w - 12 + GAP) / (MIN_W + GAP))))
  const edges = (k: string, w: number, h: number) => { const term = t.nodes.get(k)?.term; return { given: !!term?.given && h > 200 && w > 260, gives: !!term?.gives && h > 240 && w > 260 } }
  /** What a group needs to show all of itself at `w`. */
  const need = (k: string, w: number) => { const c = colsFor(k, w), e = edges(k, w, 999); return HEAD + (e.given ? EDGE + 4 : 0) + (e.gives ? EDGE + 6 : 0) + Math.ceil(parts(k).length / c) * (BOX + GAP) + reds(k).length * (CARD + 6) + 6 }
  /** A term open as a group: heading, Given and Gives, its parts in a grid in order (joined in reading order), then the
   *  red cards pinned to it in the room left ("+N concerns" for the rest). */
  const group = (k: string, x: number, y: number, w: number, h: number, depth: number) => {
    const n = t.nodes.get(k)!, term = n.term, e = edges(k, w, h)
    items.push({ id: k, node: k, type: 'region', x, y, w, h, depth, open: true, count: parts(k).length })
    let top = y + HEAD
    if (e.given) { items.push({ id: `${k}:given`, type: 'text', x: x + 6, y: top, w: w - 12, h: EDGE, depth, text: `Given ${term!.given}` }); top += EDGE + 4 }
    const bottom = y + h - (e.gives ? EDGE + 6 : 0)
    if (e.gives) items.push({ id: `${k}:gives`, type: 'text', x: x + 6, y: bottom, w: w - 12, h: EDGE, depth, text: `Gives ${term!.gives}` })
    const ps = parts(k), rs = reds(k), cols = colsFor(k, w)
    const cw = (w - 12 - (cols - 1) * GAP) / cols
    const rowsFit = Math.max(0, Math.floor((bottom - top + GAP) / (BOX + GAP)))
    const fits = rowsFit * cols
    const shown = ps.length <= fits ? ps : ps.slice(0, Math.max(0, fits - 1))
    shown.forEach((c, i) => {
      const r = Math.floor(i / cols), col = i % cols, bx = x + 6 + col * (cw + GAP), by = top + r * (BOX + GAP)
      box(c, bx, by, cw, depth + 1)
      if (col < cols - 1 && i + 1 < shown.length) wires.push({ id: `seq:${c}`, d: `M ${bx + cw} ${by + BOX / 2} L ${bx + cw + GAP} ${by + BOX / 2}` })
    })
    const more = shown.length < ps.length
    if (more && fits > 0) { const i = shown.length; items.push({ id: `more:${k}`, type: 'more', x: x + 6 + (i % cols) * (cw + GAP), y: top + Math.floor(i / cols) * (BOX + GAP), w: cw, h: BOX, depth: depth + 1, text: `+${ps.length - shown.length} more` }) }
    let ry = top + Math.ceil((shown.length + (more && fits > 0 ? 1 : 0)) / cols) * (BOX + GAP)
    const rw = Math.min(w - 12, 380)
    let k2 = Math.max(0, Math.floor((bottom - ry + 6) / (CARD + 6)))
    if (k2 < rs.length) k2 = Math.max(0, Math.floor((bottom - ry - (BOX - 6)) / (CARD + 6)))
    for (const c of rs.slice(0, k2)) { items.push({ id: c, node: c, type: 'card', x: x + 6, y: ry, w: rw, h: CARD, depth: depth + 1 }); ry += CARD + 6 }
    if (rs.length > k2 && bottom - ry >= BOX - 6) items.push({ id: `more:${k}:red`, type: 'more', x: x + 6, y: ry, w: rw, h: BOX - 6, depth: depth + 1, text: `+${rs.length - k2} concern${rs.length - k2 === 1 ? '' : 's'}` })
  }

  const y0 = PAD + MAP_HEAD
  const ps = parts(F)
  if (!opened && F !== root) group(F, PAD, y0, W, H, 0) // a term in view with nothing opened in it: its parts, closed
  else if (!opened) {
    // every part open side by side, as many columns as are readable (the three regions at rest), else in rows
    const cols = Math.max(1, Math.min(ps.length, Math.floor((W + GAP) / (220 + GAP))))
    const rowsN = Math.ceil(ps.length / cols), cw = (W - (cols - 1) * GAP) / cols
    // each row as tall as its fullest group needs, all of them shrunk alike when that is more than the board
    const want = Array.from({ length: rowsN }, (_, r) => Math.max(BOX, ...ps.slice(r * cols, r * cols + cols).map((c) => (parts(c).length || reds(c).length ? need(c, cw) : BOX))))
    const sum = want.reduce((a, b) => a + b, 0) + (rowsN - 1) * GAP, k = sum > H ? (H - (rowsN - 1) * GAP) / (sum - (rowsN - 1) * GAP) : 1
    const rh = want.map((h) => Math.floor(h * k)), ys = rh.map((_, r) => y0 + rh.slice(0, r).reduce((a, b) => a + b + GAP, 0))
    ps.forEach((c, i) => {
      const col = i % cols, r = Math.floor(i / cols), x = PAD + col * (cw + GAP), y = ys[r]
      if (parts(c).length || reds(c).length) group(c, x, y, cw, rh[r], 1); else box(c, x, y, cw, 1)
      if (col < cols - 1 && i + 1 < ps.length) wires.push({ id: `seq:${c}`, d: `M ${x + cw} ${y + 16} L ${x + cw + GAP} ${y + 16}` })
    })
    // the term's own red cards (the whole work's: the review on the PR as a whole) under it all
  } else {
    // the opened part takes the room; its siblings in order on either side, closed, then as chips
    const before = ps.slice(0, ps.indexOf(opened)), after = ps.slice(ps.indexOf(opened) + 1)
    const side = (n: number) => (n ? (W - RAIL * (before.length && after.length ? 2 : 1) >= 360 ? RAIL : CHIP) : 0)
    const lw = side(before.length), rw = side(after.length)
    const gx = PAD + (lw ? lw + GAP : 0), gw = W - (lw ? lw + GAP : 0) - (rw ? rw + GAP : 0)
    const col = (ks: string[], x: number, w: number) => {
      const per = Math.max(1, Math.floor((H + GAP) / (BOX + GAP)))
      ks.slice(0, per).forEach((c, i) => box(c, x, y0 + i * (BOX + GAP), w, 1))
      if (ks.length > per) items.at(-1)!.text = `+${ks.length - per + 1}`
    }
    col(before, PAD, lw)
    col(after, gx + gw + GAP, rw)
    group(opened, gx, y0, gw, H, 1)
    if (lw) wires.push({ id: `seq:${before.at(-1)}`, d: `M ${PAD + lw} ${y0 + BOX / 2} L ${gx} ${y0 + BOX / 2}` })
    if (rw) wires.push({ id: `seq:${opened}`, d: `M ${gx + gw} ${y0 + BOX / 2} L ${gx + gw + GAP} ${y0 + BOX / 2}` })
  }
  const at = new Map(items.filter((i) => i.node).map((i) => [i.node!, i]))
  // a key not drawn: the nearest drawn box above it (a concern deep in a closed box points at that box)
  const rectOf = (k: string) => { for (let p: string | undefined = k; p; p = t.nodes.get(p)?.parent) { const r = at.get(p); if (r) return r } return undefined }
  return { items, wires, rectOf, zoom: F === root ? undefined : F }
}
