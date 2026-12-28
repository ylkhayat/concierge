// The map's layout (mindmap.ts → Board.tsx): one rule at every depth, drawn as a connected map. At rest the whole work
// is one box (its approach) at the top, with connectors fanning to Problem → Solution → Outcome (arrows between them: the
// root's Given → Does → Gives); each of those is open, and so are their parts where the board has room (two open levels):
// Input → Process → Output side by side with arrows, Process's steps as a chain, a list's items on a trunk. A part in
// sequence keeps its arrows at every depth. Opening a part gives it the room and its Given / Does / Gives as three
// labelled lines; its siblings stay labelled boxes in order. Review concerns are red cards under the group they are in,
// each with a red pointer to the box it criticises; settled ones fold into one "N settled" line. Every region is fitted
// to its own share of the board on its own: the most
// depth that fits, then shorter boxes, then fewer cards, then "+N" for the rest. Pure and tested (mindmap.test.ts).
import type { Rect } from './board.ts'
import { findingRank } from './check.ts'
import { tileMore, tileOf } from './mindmap.ts'
import {
  focusedVisual,
  PAD,
  VIS_H,
  VIS_W,
  type Laid,
  type Placed,
  type Tree,
  type View,
  type WNode,
  type Wire,
} from './whiteboard.ts'

export const MAP_HEAD = 36 // the board's head: the way back (root › Solution › …) and the pages
// (the sentences under a box's title start where its words do, not at its icon: one left edge below the row)
const SENT_IN = 34,
  STACK_W = 1200 // the board's width under which the root's columns stack
const BOX = 34,
  TALL = 50,
  HEAD = 26,
  EDGE = 18,
  VG = 8,
  AG = 26,
  AGV = 14,
  IND = 24,
  FAN = 40,
  MINC = 110,
  MING = 200,
  MORE = 24,
  GAP = 12

type Cfg = { d: number; tall: boolean; cap: number; cards: number; L: number } // L: the lines a card may show (4 → 0: 0 is the one-line box)
const ALL = 99,
  CARD_FULL = 52,
  CARD_LINE = 32,
  CARD_MID = 52,
  CARD_COL = 420, // the cards' column on a wide board
  CARD_ROOMY = 176, // with the lines it critiques too
  CARD_CHIP = 32,
  SIDE_MIN = 440,
  CG = 8,
  BUS = 30
export const SETTLED = 'settled' // the one box the settled threads fold into
/** From the most to the least shown: depth first, then box height, then cards, then how many of a list. */
// (the box you are looking at shows its parts as cards: the most lines that fit, down to the one-line box, before anything else gives)
const BASE: Omit<Cfg, 'L'>[] = [
  { d: 2, tall: true, cap: ALL, cards: 0 },
  { d: 2, tall: false, cap: ALL, cards: 0 },
  { d: 2, tall: false, cap: 5, cards: 0 },
  { d: 2, tall: false, cap: 4, cards: 0 },
  { d: 1, tall: true, cap: ALL, cards: 0 },
  { d: 1, tall: false, cap: ALL, cards: 0 },
  ...[6, 5, 4, 3, 2, 1].map((cap) => ({ d: 1, tall: false, cap, cards: 0 })),
  { d: 0, tall: false, cap: 1, cards: 0 },
]
// (L above 4: the board has room, a card says all it knows, whole, with the files it rests on; then the few lines)
export const TILE_WHOLE = 4
const CFGS: Cfg[] = BASE.flatMap((b) => (b.d > 0 ? [14, 9, 6, 4, 3, 2, 1, 0] : [0]).map((L) => ({ ...b, L })))
// a card: its head (icon, name, marks), its body in lines of LH, the room round them; a grid of them, as wide as the board
// allows between TILE_MIN and TILE_MAX, the same height in a row
export const TILE_HEAD = 34,
  TILE_LH = 17,
  TILE_PAD = 8
const TILE_MIN = 260,
  TILE_MAX = 420,
  TILE_GAP = 12

/** The widest the map's block is drawn: a wider board centres it (boxes stay boxes, never stretched lines). A part in view
 *  is a list of rows or cards: narrower still, so a row's name and its marks stay within one look. */
export const MAP_MAX = 1440,
  MAP_MAX_ZOOM = 720
/** The widest a closed box is drawn: its name and its marks stay within one look (a wider column leaves ground). */
export const BOX_MAX = 360
/** Columns' widths in `w`: each its least, then the room handed out toward what each needs (all in the same share, so no
 *  column is starved while another has spare), then what is left by weight. Pure (mindmap.test.ts). */
export function shareWidths(least: number[], need: number[], weight: number[], w: number, gap: number): number[] {
  const room = Math.max(0, w - least.reduce((a, b) => a + b, 0) - (least.length - 1) * gap)
  const want = least.map((m, i) => Math.max(0, need[i] - m)),
    wanted = want.reduce((a, b) => a + b, 0)
  const f = wanted > 0 ? Math.min(1, room / wanted) : 0
  const base = least.map((m, i) => m + want[i] * f)
  const extra = room - wanted * f,
    sum = weight.reduce((a, b) => a + b, 0) || 1
  return base.map((b, i) => b + (extra * weight[i]) / sum)
}
/** A wire moved sideways by dx: its M, L and H carry an x (V does not). Pure (mindmap.test.ts). */
export const shiftPath = (d: string, dx: number): string =>
  dx === 0
    ? d
    : d.replace(/([MLHV])\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g, (_, c: string, a: string, b?: string) =>
        c === 'V' ? `V ${a}` : c === 'H' ? `H ${+a + dx}` : `${c} ${+a + dx} ${b}`,
      )
/** The map laid out on a board of any width: as layMap draws it on a board no wider than its block's most, centred in the
 *  rest. A picture in view keeps the whole board. */
/** What the page tells the layout. `notes`: the cards whose notes are open, each with the room its notes need (px): the
 *  card is that much taller and its row makes the room, so open notes never lie on another card. */
export type MapOpts = {
  lane?: boolean
  caption?: number
  roomy?: boolean
  flat?: boolean
  notes?: ReadonlyMap<string, number>
}
export function layoutMap(t: Tree, view: View, area: { w: number; h: number }, o: MapOpts = {}): Laid {
  if (view.focus && t.nodes.get(view.focus)?.kind === 'visual') return layMap(t, view, area, o)
  // a box with nothing inside, picked: where the board reads its cards whole there is nothing to open (the card says
  // it all, and stays a card among the others); only a board too small for that opens it to read its lines
  const leaves = [...view.open].filter(
    (k) => t.nodes.has(k) && !(t.kids.get(k) ?? []).some((c) => !['thread', 'visual'].includes(t.nodes.get(c)!.kind)),
  )
  if (leaves.length) {
    const lean = { ...view, open: new Set([...view.open].filter((k) => !leaves.includes(k))) }
    const l = layoutMap(t, lean, area, o)
    if (l.items.some((i) => i.tile?.whole)) return l
  }
  const capped = (max: number) => (area.w <= max + 2 * PAD ? undefined : max + 2 * PAD)
  // (cards beside the map have their own column: the cap is the map's, the column comes on top of it)
  const beside = o.roomy && !o.lane && [...t.nodes.values()].some((n) => n.kind === 'thread') ? CARD_COL + BUS : 0
  let w = capped(MAP_MAX + beside),
    laid = layMap(t, view, { w: w ?? area.w, h: area.h }, o)
  // (thread cards drawn beside the map never move as you step in and out: only a map without them narrows for a part)
  if (laid.zoom && o.lane && capped(MAP_MAX_ZOOM)) {
    w = capped(MAP_MAX_ZOOM)
    laid = layMap(t, view, { w: w!, h: area.h }, o)
  }
  if (!w) return laid
  const dx = Math.round((area.w - w) / 2)
  const moved = new WeakSet<object>()
  for (const i of laid.items) {
    i.x += dx
    moved.add(i)
  }
  for (const wire of laid.wires) wire.d = shiftPath(wire.d, dx)
  const rectOf = (k: string) => {
    const r = laid.rectOf(k)
    return r && !moved.has(r) ? { ...r, x: r.x + dx } : r
  }
  return { ...laid, rectOf }
}
function layMap(t: Tree, view: View, area: { w: number; h: number }, o: MapOpts = {}): Laid {
  const items: Placed[] = [],
    wires: Wire[] = []
  const W0 = Math.max(0, area.w - 2 * PAD),
    H0 = Math.max(0, area.h - 2 * PAD - MAP_HEAD)
  const root = t.roots[0]
  if (!root) return { items, wires, rectOf: () => undefined }
  // a visual focused takes the board alone, at its larger size (the way back above it steps out)
  if (view.focus && t.nodes.get(view.focus)?.kind === 'visual') {
    const cap = o.caption ?? 0 // (a tour is on it: room above the picture for what the guide says, never over it)
    const r = focusedVisual(view.focus, W0, H0 - cap, MAP_HEAD + cap)
    items.push(r)
    return { items, wires, rectOf: (k) => (k === r.node ? r : undefined), zoom: view.focus }
  }
  // --- the review threads: every unsettled one its own card, always on the board, in the ground beside the map (a column
  // on the right, else a band at the bottom), in the map's own order; where a card is depends only on the threads
  const order: string[] = []
  const walk = (k: string) => {
    order.push(k)
    for (const c of t.kids.get(k) ?? []) walk(c)
  }
  walk(root)
  const threads = order.filter((k) => t.nodes.get(k)!.kind === 'thread' && t.nodes.get(k)!.parent !== SETTLED)
  const settledN = (t.kids.get(SETTLED) ?? []).length,
    showSettled = settledN > 0 && view.open.has(SETTLED)
  // (o.lane: the threads are rows in the lane below (Next.tsx, Reviews): the map takes the whole width)
  const cardKeys = o.lane
    ? []
    : [...threads, ...(settledN ? [SETTLED] : []), ...(showSettled ? t.kids.get(SETTLED)! : [])]
  const side = W0 >= SIDE_MIN && cardKeys.length > 0
  // (a board wider than the map's cap: the column is as wide as a card reads well, the map keeps its whole cap)
  const cw = side ? Math.max(168, Math.min(o.roomy && W0 > MAP_MAX ? CARD_COL : 330, W0 * 0.36)) : 0
  // --- the pictures: each is a page of the board (Board.tsx: the pages beside the way back), never a box of the map. The
  // map keeps its whole width; a picture is shown alone, large (focusedVisual above), when its page is picked or a tour
  // step names it. On the map a picture's key answers with its parent's box (rectOf).
  const W = side ? W0 - cw - BUS : W0
  const cards: Placed[] = []
  let H = H0
  if (side) {
    // one column, the board's gap between cards: full cards when they all fit, else one line each, else the most urgent
    // ones and a "+N more" beside the settled box
    const live = cardKeys.filter((k) => k !== SETTLED && t.nodes.get(k)!.parent !== SETTLED),
      rest = cardKeys.filter((k) => !live.includes(k))
    const tail = settledN ? CARD_LINE + CG : 0,
      room = H0 - tail - rest.filter((k) => k !== SETTLED).length * (CARD_LINE + CG)
    // (the card you are on opens in place, its turns and yours: its room is taken first, the others give before it does)
    const opened = !o.flat && o.roomy && view.at && live.includes(view.at) ? view.at : undefined
    const extra = opened ? CARD_ROOMY : 0,
      others = live.length - (opened ? 1 : 0)
    const ch =
      others * (CARD_FULL + CG) + extra <= room
        ? CARD_FULL
        : others * (CARD_MID + CG) + extra <= room
          ? CARD_MID
          : CARD_LINE
    const openH = (k: string) => (k === opened ? CARD_ROOMY : ch)
    const fits = Math.max(1, Math.floor((room - (opened ? CARD_ROOMY - ch : 0) + CG) / (ch + CG)))
    const URG: Record<string, number> = { reopened: 0, open: 1, marked: 2 }
    const urgent = (n: WNode) => (n.finding ? findingRank(n.finding) : (URG[n.state ?? ''] ?? 3))
    const keep =
      live.length <= fits
        ? live
        : live
            .map((k, i) => ({ k, i, u: urgent(t.nodes.get(k)!) }))
            .sort((a, b) => a.u - b.u || a.i - b.i)
            .slice(0, fits - (settledN ? 0 : 1))
            .sort((a, b) => a.i - b.i)
            .map((x) => x.k)
    // (the card you are on is never the one folded away)
    if (opened && !keep.includes(opened)) {
      keep[keep.length - 1] = opened
      keep.sort((a, b) => live.indexOf(a) - live.indexOf(b))
    }
    const x0 = PAD + W0 - cw
    let cy = PAD + MAP_HEAD
    for (const k of keep) {
      const h = openH(k)
      cards.push({ id: k, node: k, type: 'card', x: x0, y: cy, w: cw, h, depth: 9 })
      cy += h + CG
    }
    const more = live.length - keep.length
    if (settledN || more) {
      const half = more && settledN ? (cw - CG) / 2 : cw
      if (more)
        items.push({
          id: 'more:threads',
          type: 'more',
          x: x0,
          y: cy,
          w: half,
          h: CARD_LINE,
          depth: 9,
          text: `+${more} more`,
        })
      if (settledN)
        cards.push({
          id: SETTLED,
          node: SETTLED,
          type: 'line',
          x: x0 + (more ? half + CG : 0),
          y: cy,
          w: half,
          h: CARD_LINE,
          depth: 9,
        })
      cy += CARD_LINE + CG
    }
    for (const k of rest.filter((k) => k !== SETTLED)) {
      if (cy + CARD_LINE > PAD + MAP_HEAD + H0) break
      cards.push({ id: k, node: k, type: 'card', x: x0, y: cy, w: cw, h: CARD_LINE, depth: 9 })
      cy += CARD_LINE + CG
    }
  } else if (cardKeys.length) {
    const cols = Math.max(1, Math.floor((W0 + 8) / (150 + 8))),
      rows = Math.max(1, Math.min(4, Math.ceil(cardKeys.length / cols), Math.floor((H0 - 256) / (CARD_CHIP + 6)))),
      bw = (W0 - (cols - 1) * 8) / cols
    const band = rows * (CARD_CHIP + 6)
    H = H0 - band - 10
    cardKeys.slice(0, rows * cols).forEach((k, i) =>
      cards.push({
        id: k,
        node: k,
        type: k === SETTLED ? 'line' : 'card',
        x: PAD + (i % cols) * (bw + 8),
        y: PAD + MAP_HEAD + H + 10 + Math.floor(i / cols) * (CARD_CHIP + 6),
        w: bw,
        h: CARD_CHIP,
        depth: 9,
      }),
    )
  }
  const kids = (k: string) => t.kids.get(k) ?? []
  const parts = (k: string) =>
    kids(k).filter((c) => t.nodes.get(c)!.kind !== 'thread' && c !== SETTLED && t.nodes.get(c)!.kind !== 'visual')
  const term = (k: string) => t.nodes.get(k)?.term
  const depthOf = (k: string) => k.split('/').length
  const F = view.focus && t.nodes.has(view.focus) && parts(view.focus).length ? view.focus : root
  const opened = parts(F).find((c) => view.open.has(c))
  // what is forced: the opened part is open (with its three lines), its siblings closed
  const force = new Map<string, number>(
    opened
      ? parts(F)
          .filter((c) => c !== opened)
          .map((c) => [c, 0])
      : [],
  )
  const edgesFor = opened ?? (F === root ? undefined : F)

  // a visual: its picture under its head, smaller as the board gives up lines (cfg.L), its head alone at the last
  const isVis = (k: string) => t.nodes.get(k)?.kind === 'visual'
  const visH = (cfg: Cfg) => [BOX, 96, 150, 220, VIS_H][Math.min(cfg.L, 4)]
  const boxH = (k: string, cfg: Cfg) =>
    isVis(k)
      ? visH(cfg)
      : cfg.tall && term(k)?.proof?.length && (term(k)!.kind !== 'file' || term(k)!.proof![0].lines)
        ? TALL
        : BOX
  const eff = (k: string, d: number) =>
    k === opened || k === edgesFor ? Math.max(1, force.get(k) ?? d) : (force.get(k) ?? d) // (what you opened is open, whatever the room)
  const isOpen = (k: string, d: number) => eff(k, d) > 0 && (parts(k).length > 0 || k === edgesFor)
  // (what you opened and what the view is on are never folded into "+N more": they take the last places shown)
  const capped = (ks: string[], cap: number) => {
    if (ks.length <= cap) return { show: ks, rest: 0 }
    const keep = Math.max(1, cap - 1),
      show = ks.slice(0, keep)
    const must = ks
      .filter((c) => c === opened || (!!view.at && (view.at === c || view.at.startsWith(`${c}/`))))
      .filter((c) => !show.includes(c))
      .slice(0, keep)
    must.forEach((c, i) => {
      show[keep - 1 - i] = c
    })
    return { show: ks.filter((c) => show.includes(c)), rest: ks.length - keep }
  }
  // a closed box is never narrower than its icon and its first two whole words (the term's, ~7px a letter, its badges)
  // (and the marks it carries at its right: a change tag, a red count, so the words never give way to them)
  const readable = (c: string) =>
    Math.max(
      MINC,
      Math.min(
        300,
        64 +
          7 * (t.nodes.get(c)?.title ?? '').split(/\s+/).slice(0, 2).join(' ').length +
          (term(c)?.change && term(c)!.change !== 'same' ? 60 : 0) +
          (t.nodes.get(c)?.red ? 28 : 0),
      ),
    )
  /** The least an open part takes in a row: the one or two boxes in it can be read; more of them have MING. */
  const openLeast = (c: string) =>
    parts(c).length <= 2 ? Math.max(96, ...parts(c).map((x) => IND + readable(x))) : MING
  const modeOf = (k: string, w: number, kd: number): 'row' | 'chain' | 'list' => {
    const flow = term(k)?.flow,
      ps = parts(k)
    const rowMin = ps.reduce((s, c) => s + (isOpen(c, kd) ? openLeast(c) : MINC), 0) + (ps.length - 1) * AG
    // (an opened part in a row too tight to give it the room: one under the other instead)
    const tight =
      !!opened &&
      ps.includes(opened) &&
      w - ps.filter((c) => c !== opened).reduce((s, c) => s + readable(c) + AG, 0) < 320
    if (flow === 'row' || (flow !== 'chain' && ps.some((c) => isOpen(c, kd)) && ps.length <= 4 && w / ps.length >= 200))
      return w >= rowMin && !tight ? 'row' : flow === 'row' ? 'chain' : 'list'
    return flow === 'chain' ? 'chain' : 'list'
  }
  const widths = (ps: string[], w: number, kd: number) => {
    const min0 = ps.map((c) => (isOpen(c, kd) ? openLeast(c) : readable(c)))
    // (an open column is as wide as its widest box needs to show its whole title, 220 where a box names its file, while the board has the room)
    const need = (c: string) =>
      isOpen(c, kd)
        ? Math.min(
            340,
            Math.max(
              64 + 7 * (t.nodes.get(c)?.title ?? '').length + (t.nodes.get(c)?.red ? 28 : 0) + 60,
              ...parts(c).map(
                (x) =>
                  IND +
                  64 +
                  7 * (t.nodes.get(x)?.title ?? '').length +
                  (term(x)?.change && term(x)!.change !== 'same' ? 60 : 0) +
                  (t.nodes.get(x)?.red ? 28 : 0) +
                  24,
              ),
              ...parts(c).map((x) => (term(x)?.proof?.length ? IND + 220 : 0)),
            ),
          )
        : Math.min(
            240,
            64 +
              7 * (t.nodes.get(c)?.title ?? '').length +
              (t.nodes.get(c)?.red ? 28 : 0) +
              24 +
              (parts(c).length ? 24 : 0) +
              32,
          ) // (a closed box: its whole title and the marks it carries at its right)
    const min1 = min0.map((m, i) => Math.max(m, need(ps[i])))
    const wt = ps.map((c) =>
      c === opened
        ? 8
        : !isOpen(c, kd)
          ? 1
          : term(c)?.flow === 'row'
            ? parts(c).length
            : term(c)?.flow === 'chain' && parts(c).length >= 3
              ? 3
              : parts(c).length >= 3
                ? 2
                : 1,
    )
    // (a closed box in a row is a box, never a stretched line: the row ends where its columns do)
    return shareWidths(min0, min1, wt, w, AG).map((x, i) => (isOpen(ps[i], kd) ? x : Math.min(x, BOX_MAX)))
  }
  /** The lines a card's body wants at width `cw`, at most four (its chips count for two). */
  const tileLines = (c: string, cw: number, L = TILE_WHOLE) => {
    const tm = term(c)
    if (!tm) return 1
    const b = tileOf(tm),
      cpl = Math.max(14, Math.floor((cw - 24) / 6.3)),
      ln = (x?: string) => (x ? Math.ceil(x.length / cpl) : 0)
    if (L > TILE_WHOLE && !b.steps && !b.flow) {
      // (whole: its sentence, what it is given and gives, and a foot of two lines for its files)
      const m = tileMore(tm)
      return (
        (m.chips ? 2 : 0) +
        Math.max(1, ln(b.does)) +
        ln(m.given && `Given ${m.given}`) +
        ln(m.gives && `Gives ${m.gives}`) +
        (m.refs.length ? 2 : 0)
      )
    }
    if (b.steps) return Math.min(4, b.steps.length + (b.more ? 1 : 0))
    if (b.flow) return Math.max(1, Math.min(2, ln(`${b.flow[0]} → ${b.flow[1]}`)))
    if (b.chips) return Math.min(4, 2 + Math.min(2, ln(b.does)))
    return Math.min(4, Math.max(1, Math.min(tm.kind === 'rule' ? 2 : 3, ln(b.does))) + (b.file ? 1 : 0))
  }
  const arrow = (id: string, d: string) => wires.push({ id, d, kind: 'arrow' })

  /** One term at (x, y) in width w, `d` open levels left: a box, or an open group of its parts. Returns its height;
   *  draws only when `draw`. */
  // (`full`: a box among opened siblings keeps their width, so a column of steps has one right edge)
  const lay = (
    k: string,
    x: number,
    y: number,
    w: number,
    d: number,
    cfg: Cfg,
    draw: boolean,
    full = false,
  ): number => {
    const dd = eff(k, d)
    if (!isOpen(k, d)) {
      const h = boxH(k, cfg)
      if (draw)
        items.push({
          id: k,
          node: k,
          type: 'line',
          x,
          y,
          w: isVis(k) ? Math.min(w, VIS_W) : full ? w : Math.min(w, BOX_MAX),
          h,
          depth: depthOf(k),
          count: parts(k).length,
          open: false,
        })
      return h
    }
    // (a group goes under its parts: drawn first, measured first)
    if (draw)
      items.push({
        id: k,
        node: k,
        type: 'region',
        x,
        y,
        w,
        h: lay(k, x, y, w, d, cfg, false, full),
        depth: depthOf(k),
        open: true,
        count: parts(k).length,
      })
    const ps = parts(k),
      kd = dd - 1,
      closed: string[] = []
    let top = y + HEAD
    const mode = modeOf(k, w, kd)
    // the box you are looking at: its parts are cards in a grid (the lines they may show: cfg.L), none opened among them
    const tiled =
      k === edgesFor &&
      cfg.L > 0 &&
      ps.length > 0 &&
      mode !== 'row' &&
      ps.every((c) => term(c)?.kind !== 'file' && !view.open.has(c))
    if (k === edgesFor && cfg.d > 0 && !(tiled && cfg.L < 3)) {
      // (its three lines, unless the board has no room even for them; cards first)
      const tm = term(k)
      for (const [label, s] of [
        ['Given', tm?.given],
        ['Does', tm?.does],
        ['Gives', tm?.gives],
      ] as const) {
        if (!s) continue
        // (the line wraps, up to three lines, where the board is narrow: its words are not cut while there is room)
        const n = Math.min(
          3,
          Math.max(1, Math.ceil(((label.length + 1 + s.length) * 6.4) / Math.max(80, w - SENT_IN - 8))),
        )
        if (draw)
          items.push({
            id: `${k}:${label.toLowerCase()}`,
            type: 'text',
            x: x + SENT_IN,
            y: top,
            w: w - SENT_IN - 4,
            h: EDGE * n,
            depth: depthOf(k),
            text: `${label} ${s}`,
          })
        top += EDGE * n
      }
      top += 6
    }
    let bottom = top
    if (tiled) {
      const { show, rest } = capped(ps, cfg.cap)
      let cols = Math.max(1, Math.min(show.length, Math.floor((w + TILE_GAP) / (TILE_MIN + TILE_GAP))))
      if ((w - (cols - 1) * TILE_GAP) / cols > TILE_MAX) {
        // (too wide for the most: more columns, while each stays at least the least)
        const more = Math.min(show.length, Math.ceil((w + TILE_GAP) / (TILE_MAX + TILE_GAP)))
        if ((w - (more - 1) * TILE_GAP) / more >= TILE_MIN) cols = more
      }
      const cw = Math.min(TILE_MAX, (w - (cols - 1) * TILE_GAP) / cols)
      const few = show.length <= cols * 2 // (a few boxes grow toward the most a card holds, rather than leave the board empty)
      let cy = top
      for (let r = 0; r * cols < show.length; r++) {
        const row = show.slice(r * cols, r * cols + cols),
          hrow = Math.max(
            ...row.map((c) =>
              isVis(c)
                ? visH(cfg)
                : TILE_HEAD + Math.min(cfg.L, Math.max(few ? 3 : 2, tileLines(c, cw, cfg.L))) * TILE_LH + TILE_PAD,
            ),
          )
        if (draw)
          row.forEach((c, i) =>
            items.push({
              id: c,
              node: c,
              type: 'line',
              x: x + i * (cw + TILE_GAP),
              y: cy,
              // (a picture alone in its row takes the room a picture needs, not a card's)
              w: isVis(c) && row.length === 1 ? Math.min(w, VIS_W) : cw,
              h: hrow + (o.notes?.get(c) ?? 0),
              depth: depthOf(c),
              count: parts(c).length,
              open: false,
              tile: {
                ...(term(k)?.flow === 'chain' && { n: r * cols + i + 1 }),
                ...(cfg.L > TILE_WHOLE && { whole: true as const }),
                ...(cfg.L > TILE_WHOLE && term(c) && tileMore(term(c)!).refs.length > 0 && { refs: true as const }),
                ...(o.notes?.has(c) && { notes: o.notes.get(c)! }),
              },
            }),
          )
        closed.push(...row)
        // (a card with its notes open is taller by their room: the row below starts under the tallest)
        cy += hrow + Math.max(0, ...row.map((c) => o.notes?.get(c) ?? 0)) + TILE_GAP
      }
      if (rest) {
        if (draw)
          items.push({
            id: `more:${k}`,
            type: 'more',
            x,
            y: cy,
            w,
            h: MORE,
            depth: depthOf(k) + 1,
            text: `+${rest} more`,
          })
        cy += MORE + TILE_GAP
      }
      bottom = cy - TILE_GAP
    } else if (!ps.length) bottom = top - VG
    else if (mode === 'row') {
      const ws = widths(ps, w, kd)
      let cx = x,
        hmax = 0
      ps.forEach((c, i) => {
        hmax = Math.max(hmax, lay(c, cx, top, ws[i], kd, cfg, draw))
        if (!isOpen(c, kd)) closed.push(c)
        if (draw && i < ps.length - 1)
          arrow(`seq:${c}`, `M ${cx + ws[i] + 3} ${top + 13} L ${cx + ws[i] + AG - 3} ${top + 13}`)
        cx += ws[i] + AG
      })
      bottom = top + hmax
    } else if (mode === 'chain') {
      const { show, rest } = capped(ps, cfg.cap)
      let cy = top
      const any = show.some((c) => isOpen(c, kd))
      show.forEach((c, i) => {
        const h = lay(c, x + IND, cy, w - IND, kd, cfg, draw, any)
        if (!isOpen(c, kd)) closed.push(c)
        if (draw && (i < show.length - 1 || rest))
          arrow(`seq:${c}`, `M ${x + IND + 18} ${cy + h + 2} L ${x + IND + 18} ${cy + h + AGV - 2}`)
        cy += h + AGV
      })
      if (rest) {
        if (draw)
          items.push({
            id: `more:${k}`,
            type: 'more',
            x: x + IND,
            y: cy,
            w: w - IND,
            h: MORE,
            depth: depthOf(k) + 1,
            text: `+${rest} more`,
          })
        cy += MORE + AGV
      }
      bottom = cy - AGV
    } else {
      // a list on a trunk: one or two columns, an elbow from the trunk to each
      const { show, rest } = capped(ps, cfg.cap)
      // (two columns only where each box still shows its whole term and its badge: else one, whole)
      const whole = (c: string) =>
        64 +
        7 * (t.nodes.get(c)?.title ?? '').length +
        (term(c)?.change && term(c)!.change !== 'same' ? 60 : 0) +
        (t.nodes.get(c)?.red ? 28 : 0)
      const cols =
        w - IND >= 2 * MINC + GAP + IND &&
        show.length > 3 &&
        show.every((c) => !isOpen(c, kd)) &&
        (w - GAP) / 2 - IND >= Math.max(...show.map(whole))
          ? 2
          : 1
      const per = Math.ceil((show.length + (rest ? 1 : 0)) / cols),
        cw = (w - (cols - 1) * GAP) / cols
      let hmax = 0
      const any = show.some((c) => isOpen(c, kd))
      for (let ci = 0; ci < cols; ci++) {
        const cx = x + ci * (cw + GAP)
        let cy = top,
          last = top
        for (const c of show.slice(ci * per, ci * per + per)) {
          const h = lay(c, cx + IND, cy, cw - IND, kd, cfg, draw, any)
          if (!isOpen(c, kd)) closed.push(c)
          const mid = cy + Math.min(h / 2, 17)
          if (draw) wires.push({ id: `tree:${c}`, d: `M ${cx + 6} ${mid} L ${cx + IND - 8} ${mid}` })
          last = mid
          cy += h + VG
        }
        if (rest && ci === cols - 1) {
          if (draw)
            items.push({
              id: `more:${k}`,
              type: 'more',
              x: cx + IND,
              y: cy,
              w: cw - IND,
              h: MORE,
              depth: depthOf(k) + 1,
              text: `+${rest} more`,
            })
          cy += MORE + VG
        }
        if (draw && last > top) wires.push({ id: `trunk:${k}:${ci}`, d: `M ${cx + 6} ${top - 4} L ${cx + 6} ${last}` })
        hmax = Math.max(hmax, cy - VG - top)
      }
      bottom = top + hmax
    }
    const h = bottom - y + 4
    return h
  }
  /** The most of `k` that fits in `hmax`. */
  const fit = (k: string, w: number, hmax: number, d: number) =>
    CFGS.find((c) => lay(k, 0, 0, w, Math.min(d, c.d + (d > 2 ? 1 : 0)), c, false) <= hmax) ?? CFGS.at(-1)!

  const y0 = PAD + MAP_HEAD
  if (F !== root) {
    // a part in view: it is the board (its ancestors are the breadcrumb)
    const cfg = fit(F, W, H, 2)
    lay(F, PAD, y0, W, cfg.d, cfg, true)
  } else {
    const ps = parts(root)
    const rw = Math.min(W, 360),
      rx = PAD + (W - rw) / 2
    items.push({
      id: root,
      node: root,
      type: 'line',
      x: rx,
      y: y0,
      w: rw,
      h: BOX,
      depth: 0,
      count: ps.length,
      open: true,
    })
    const yR = y0 + BOX + FAN,
      HR = H - BOX - FAN
    const side = Math.max(MING, Math.min(280, W * 0.2))
    const mid = W - 2 * side - 2 * AG
    // the stack the work is part of: a band across the whole width under the three, never a fourth column
    const band = ps.includes('stack') ? 'stack' : undefined,
      three = ps.filter((c) => c !== band)
    const bandCfg = band ? fit(band, W, Math.max(BOX, HR * 0.3), 2) : undefined,
      bandH = band ? lay(band, 0, 0, W, bandCfg!.d, bandCfg!, false) + AG : 0
    // (a board narrower than STACK_W stacks the three: side by side their boxes shrink to stubs while the ground beside them is idle)
    // (with the cards' column beside it, the map's own width decides, not the board's)
    if (three.length === 3 && (o.roomy ? W : W0) >= STACK_W && mid >= 3 * MINC + 2 * AG && HR - bandH >= 3 * BOX) {
      // side by side: Problem → Solution → Outcome, the root fanning to each
      const ws = three.includes(opened ?? '')
        ? three.map((c) => (c === opened ? W - 2 * (MINC + 20) - 2 * AG : MINC + 20))
        : [side, mid, side]
      const cfgs = three.map((c, i) => fit(c, ws[i], HR - bandH, 2))
      // (a column is as wide as what it draws: a list of boxes ends where its boxes do, its count beside them, not at the
      // far end of its share; what the three leave is margin, the three centred together)
      const i0 = items.length,
        j0 = wires.length
      const drawn = ws.map((wi, i) => {
        const c = three[i]
        lay(c, 0, yR, wi, cfgs[i].d, cfgs[i], true)
        const mine = items.slice(i0).filter((it) => it.node !== c && it.type !== 'region')
        items.length = i0
        wires.length = j0
        return mine.length ? Math.min(wi, Math.max(...mine.map((it) => it.x + it.w))) : Math.min(wi, BOX_MAX)
      })
      const spare = ws.reduce((s, wi, i) => s + wi - drawn[i], 0),
        xs = drawn.map((_, i) => PAD + Math.round(spare / 2) + drawn.slice(0, i).reduce((s, v) => s + v + AG, 0))
      let low = yR
      three.forEach((c, i) => {
        const cfg = cfgs[i],
          cx = xs[i]
        low = Math.max(low, yR + lay(c, cx, yR, drawn[i], cfg.d, cfg, true))
        const bw = drawn[i] // (a closed one is a box: the lines meet the box, not its column)
        // right-angled: out of the root's bottom centre, along the gutter between the root and its children (low in it, so the pointer's tag fits above the line), down into the child's top centre
        wires.push({ id: `fan:${c}`, d: `M ${rx + rw / 2} ${y0 + BOX} V ${yR - 9} H ${cx + bw / 2} V ${yR - 1}` })
        if (i < three.length - 1) arrow(`seq:${c}`, `M ${cx + bw + 3} ${yR + 13} L ${xs[i + 1] - 3} ${yR + 13}`)
      })
      if (band) {
        const y = low + AG
        lay(band, PAD, y, W, bandCfg!.d, bandCfg!, true)
        // from the root's bottom centre down the gutter left of the three, into the band's head
        wires.push({
          id: `fan:${band}`,
          d: `M ${rx + rw / 2} ${y0 + BOX} V ${yR - 9} H ${PAD - 8} V ${y + 13} H ${PAD - 1}`,
        })
      }
    } else {
      // one under the other on the root's trunk: Problem at the top, Outcome at the bottom, the Solution the room between
      const x = PAD + IND,
        w = W - IND
      // all of them alike: the most that fits for the three together
      const room = HR - (ps.length - 1) * AG
      const cfg = CFGS.find((c) => ps.reduce((s, p) => s + lay(p, 0, 0, w, c.d, c, false), 0) <= room) ?? CFGS.at(-1)!
      const hs = new Map(ps.map((p) => [p, lay(p, 0, 0, w, cfg.d, cfg, false)])),
        cfgs = new Map(ps.map((p) => [p, cfg]))
      if (cfg.d < 2) {
        // too little room for all three open: the Problem and the Outcome closed, the Solution (or what you opened) open
        const main = opened ?? (ps.includes('solution') ? 'solution' : ps[Math.floor(ps.length / 2)]),
          rest = room - ps.filter((p) => p !== main).reduce((sum, p) => sum + hs.get(p)!, 0)
        const c2 = fit(main, w, rest, 2)
        cfgs.set(main, c2)
        hs.set(main, lay(main, 0, 0, w, c2.d, c2, false))
      }
      let cy = yR
      ps.forEach((c, i) => {
        const y = cy
        if (i > 0 && c !== 'stack') arrow(`seq:${ps[i - 1]}`, `M ${x + 40} ${cy - AG + 3} L ${x + 40} ${y - 3}`)
        lay(c, x, y, w, cfgs.get(c)!.d, cfgs.get(c)!, true)
        wires.push({ id: `fan:${c}`, d: `M ${PAD + 6} ${y + 13} L ${x - 2} ${y + 13}` })
        cy = y + hs.get(c)! + AG
      })
      const lastY = items.find((i) => i.node === ps.at(-1))?.y ?? yR
      wires.push({
        id: `trunk:${root}`,
        d: `M ${rx + rw / 2} ${y0 + BOX} V ${y0 + BOX + 10} H ${PAD + 6} V ${lastY + 13}`,
      })
    }
  }
  const at = new Map(items.filter((i) => i.node).map((i) => [i.node!, i]))
  const branch = opened ?? (F === root ? undefined : F)
  const blocks = items
    .filter((i) => i.type === 'line' || i.type === 'more')
    .concat(items.filter((i) => i.type === 'region').map((i) => ({ ...i, h: 26 })))
  for (const c of cards) {
    items.push(c)
    const n = t.nodes.get(c.node!)!
    if (n.kind !== 'thread' || n.parent === SETTLED) continue
    const owner = n.parent!
    if (branch && owner !== branch && !owner.startsWith(`${branch}/`)) c.dim = true
    let r: Placed | undefined
    for (let p: string | undefined = owner; p && !r; p = t.nodes.get(p)?.parent) r = at.get(p)
    // a right-angled pointer: from the card along the bus in the gap beside the map, then into the box it criticises at
    // its right side, else just above or under it, along a line no box is on; cards on one box share that trunk
    const busX = c.x - BUS / 2
    if (!r) {
      wires.push({
        id: `wire:${c.node}`,
        d: `M ${c.x - 1} ${c.y + 15} H ${busX} V ${PAD + MAP_HEAD - 6}`,
        kind: 'red',
        dim: true,
      })
      continue
    } // (up to the way back, which holds it)
    const cy = c.y + Math.min(c.h / 2, 15)
    if (!side) {
      const tx = r.x + Math.min(24, r.w / 2),
        ty = r.y + (r.type === 'region' ? 26 : r.h) + 2
      wires.push({
        id: `wire:${c.node}`,
        d: `M ${c.x + 16} ${c.y - 1} V ${c.y - 6} H ${tx} V ${ty}`,
        kind: 'red',
        ...(c.dim && { dim: true }),
      })
      continue
    }
    // the way into a box that crosses no other: in at its right side, else from just above or just under it
    const into = (b: Placed): string | undefined => {
      const head = b.type === 'region' ? 26 : b.h,
        ex = b.x + b.w,
        sx = ex - 14
      const clear = (y: number, x1: number) =>
        !blocks.some((o) => o.id !== b.id && y > o.y - 2 && y < o.y + o.h + 2 && o.x + o.w > x1 && o.x < busX)
      const mid = b.y + Math.min(head / 2, 15),
        up = b.y - 5,
        down = b.y + head + 5
      return clear(mid, ex)
        ? `M ${c.x - 1} ${cy} H ${busX} V ${mid} H ${ex + 2}`
        : clear(up, sx)
          ? `M ${c.x - 1} ${cy} H ${busX} V ${up} H ${sx} V ${b.y - 1}`
          : clear(down, sx)
            ? `M ${c.x - 1} ${cy} H ${busX} V ${down} H ${sx} V ${b.y + head + 1}`
            : undefined
    }
    // (a box shut in by its neighbours: the pointer ends at the part that holds them, never across their names)
    let d = into(r)
    for (let p = t.nodes.get(r.node!)?.parent; !d && p; p = t.nodes.get(p)?.parent) {
      const up = at.get(p)
      if (up) d = into(up)
    }
    d ??= `M ${c.x - 1} ${cy} H ${busX} V ${r.y + Math.min((r.type === 'region' ? 26 : r.h) / 2, 15)} H ${r.x + r.w + 2}`
    wires.push({ id: `wire:${c.node}`, d, kind: 'red', ...(c.dim && { dim: true }) })
  }
  // a key not drawn: the nearest drawn box above it (a concern deep in a closed box points at that box)
  for (const c of cards) at.set(c.node!, c)
  const rectOf = (k: string): Rect | undefined => {
    for (let p: string | undefined = k; p; p = t.nodes.get(p)?.parent) {
      const r = at.get(p)
      if (r) return r
    }
    return undefined
  }
  return { items, wires, rectOf, zoom: F === root ? undefined : F }
}
