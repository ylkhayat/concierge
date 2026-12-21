// What the versions timeline and Compare work out, pure: which two versions a click compares, what a run cost under
// each version (read from the measured effects), and which findings a changed block of a compare touches.
import type { Block } from './diff.ts'

type V = { n: number; hash: string }
export type Pick = { from: string; to: string }

/** The two versions compared until you pick: the newest against the one before it. */
export function firstPick(vs: V[]): Pick | undefined {
  if (vs.length < 2) return undefined
  return { from: vs[vs.length - 2].hash, to: vs[vs.length - 1].hash }
}

/**
 * A click on a version. Alone: what that version changed (the one before it → it; the first one → the newest). With
 * shift: the version compared until now and this one, the older on the left.
 */
export function pickOn(vs: V[], now: Pick | undefined, hash: string, add: boolean): Pick | undefined {
  const at = vs.findIndex((v) => v.hash === hash)
  if (at < 0 || vs.length < 2) return now
  if (add && now) {
    const other = vs.find((v) => v.hash === now.to)
    if (!other || other.hash === hash) return now
    const [a, b] = other.n < vs[at].n ? [other, vs[at]] : [vs[at], other]
    return { from: a.hash, to: b.hash }
  }
  if (at === 0) return { from: hash, to: vs[vs.length - 1].hash }
  return { from: vs[at - 1].hash, to: hash }
}

type Effect = { version: number; before: { usd: number; runs: number }; after: { usd: number; runs: number } }
/** What a run cost while version `n` was the one read: its own effect's after, else the next version's before. */
export function costOf(effects: Effect[], n: number): number | undefined {
  const own = effects.find((e) => e.version === n)
  if (own?.after.runs) return own.after.usd
  const next = effects.find((e) => e.version === n + 1)
  return next?.before.runs ? next.before.usd : undefined
}

type Finding = { rule: string; file: string; lines: [number, number] | number[] }
export type BlockLabel = { rule: string; line: number; fixed: boolean }
/**
 * The findings each changed block touches, by the block's first op: `fixed` ones (found in the older text, gone in the
 * newer) on its old lines, `open` ones (found in the newer text) on its new lines. One label per rule and line.
 */
export function blockLabels(bs: Block[], path: string, fixed: Finding[], open: Finding[]): Map<number, BlockLabel[]> {
  const hit = (r: [number, number] | undefined, f: Finding) =>
    !!r && f.file === path && f.lines[0] <= r[1] && (f.lines[1] ?? f.lines[0]) >= r[0]
  const out = new Map<number, BlockLabel[]>()
  for (const b of bs) {
    const ls = [
      ...fixed.filter((f) => hit(b.a, f)).map((f) => ({ rule: f.rule, line: f.lines[0], fixed: true })),
      ...open.filter((f) => hit(b.b, f)).map((f) => ({ rule: f.rule, line: f.lines[0], fixed: false })),
    ].filter((l, k, all) => all.findIndex((x) => x.rule === l.rule && x.line === l.line) === k)
    if (ls.length) out.set(b.from, ls)
  }
  return out
}
