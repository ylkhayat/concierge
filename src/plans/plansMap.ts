// Every plan and how they are tied, as one map: a plan sits to the right of the plans it waits for, so the order of
// work reads left to right and plans in one column can go on side by side. Pure: the order from the ties, and where
// each box goes in the room there is.
import type { Tie } from '../../server/planTies.ts'
import type { Rect } from './planBoard.ts'

export type MapPlan = {
  id: string
  title: string
  count?: number
  made?: number
  ties?: Tie[]
  standing?: { total: number; done: number; state: string; from?: string }
  now?: string
  waits?: string[]
}
export type Edge = { from: string; to: string; kind: Tie['kind'] }

/** The ties as edges. An ordering tie runs from the plan that comes first to the one that waits for it. */
export function edgesOf(plans: MapPlan[]): Edge[] {
  const known = new Set(plans.map((p) => p.id))
  return plans.flatMap((p) =>
    (p.ties ?? [])
      .filter((t) => known.has(t.to) && t.to !== p.id)
      .map((t) =>
        t.kind === 'needs' ? { from: t.to, to: p.id, kind: t.kind } : { from: p.id, to: t.to, kind: t.kind },
      ),
  )
}
const ordering = (e: Edge) => e.kind === 'needs' || e.kind === 'feeds'

/** Each plan's column: one past the furthest plan it waits for. A loop of ties is cut where it closes. */
export function columnsOf(plans: MapPlan[]): Map<string, number> {
  const before = new Map<string, string[]>()
  for (const e of edgesOf(plans).filter(ordering)) before.set(e.to, [...(before.get(e.to) ?? []), e.from])
  const col = new Map<string, number>()
  const walk = (id: string, seen: Set<string>): number => {
    if (col.has(id)) return col.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const c = Math.max(-1, ...(before.get(id) ?? []).map((b) => walk(b, seen))) + 1
    col.set(id, c)
    return c
  }
  for (const p of plans) walk(p.id, new Set())
  return col
}

/** a plan's card (title on up to two lines, then its standing) and the most room a tie's wire is given between two columns */
export const BOX = { w: 280, h: 64 },
  MPAD = 40,
  GAP_MAX = 240
export type LaidMap = {
  boxes: (MapPlan & Rect & { col: number })[]
  wires: (Edge & { d: string })[]
  /** every tie, drawn or not: a box says in words the ones no line shows */ edges: Edge[]
}
export function layoutPlans(plans: MapPlan[], area: { w: number; h: number }): LaidMap {
  const col = columnsOf(plans)
  const cols = Math.max(1, ...[...col.values()].map((c) => c + 1))
  const byCol = Array.from({ length: cols }, (_, c) => plans.filter((p) => col.get(p.id) === c))
  const w = Math.min(BOX.w, Math.floor((area.w - 2 * MPAD - (cols - 1) * 40) / cols))
  const gapX = cols > 1 ? Math.min(GAP_MAX, Math.floor((area.w - 2 * MPAD - cols * w) / (cols - 1))) : 0
  // the whole graph is centred in the ground (a wide window gets the same map, with room round it)
  const x0 = Math.max(MPAD, Math.round((area.w - (cols * w + (cols - 1) * gapX)) / 2))
  const boxes = byCol.flatMap((list, c) => {
    // a column's boxes share the height there is; a tall column is closed up, never taller than the room
    const pitch = Math.min(BOX.h + 20, Math.floor((area.h - 2 * MPAD) / Math.max(1, list.length)))
    const h = Math.min(BOX.h, pitch - 6)
    const top = Math.round((area.h - (list.length * pitch - (pitch - h))) / 2)
    return list.map((p, i) => ({ ...p, col: c, x: x0 + c * (w + gapX), y: top + i * pitch, w, h }))
  })
  const at = new Map(boxes.map((b) => [b.id, b]))
  const wires = edgesOf(plans).flatMap((e) => {
    const a = at.get(e.from),
      b = at.get(e.to)
    if (!a || !b) return []
    const ay = a.y + Math.round(a.h / 2),
      by = b.y + Math.round(b.h / 2)
    if (a.col === b.col) {
      // side by side in one column (parallel, supersedes, or a cut loop): a short bracket on their left
      const x = a.x - 10
      return [{ ...e, d: `M${a.x},${ay} H${x} V${by} H${b.x}` }]
    }
    // side by side or replacing, in different columns: the box says it in words; a line would cross the plans between
    if (!ordering(e)) return []
    const [l, r, ly, ry] = a.col < b.col ? [a, b, ay, by] : [b, a, by, ay]
    const mx = Math.round((l.x + l.w + r.x) / 2)
    return [{ ...e, d: `M${l.x + l.w},${ly} H${mx} V${ry} H${r.x}` }]
  })
  return { boxes, wires, edges: edgesOf(plans) }
}
