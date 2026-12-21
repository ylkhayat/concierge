// The line and word diffs the skill health page draws: a skill's proposal hunk by hunk with the lines around it, a
// whole file before and after (unified or side by side), and any two versions. Pure; skill files are a few hundred
// lines, so a plain LCS is plenty.

// a, b: 1-based line numbers; i: its place among the ops (what a minimap, a fold and a jump point at)
export type Op = { kind: 'same' | 'del' | 'add'; text: string; a?: number; b?: number; i?: number }

/** The lines of `a` and `b`, as kept, removed and added, in order (deletions before additions in a changed block). */
export function lineOps(a: string[], b: string[]): Op[] {
  const n = a.length,
    m = b.length
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: Op[] = []
  let i = 0,
    j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i], a: i + 1, b: j + 1 })
      i++
      j++
      continue
    }
    const dels: Op[] = [],
      adds: Op[] = []
    while ((i < n || j < m) && !(i < n && j < m && a[i] === b[j])) {
      if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) {
        adds.push({ kind: 'add', text: b[j], b: j + 1 })
        j++
      } else {
        dels.push({ kind: 'del', text: a[i], a: i + 1 })
        i++
      }
    }
    out.push(...dels, ...adds)
  }
  out.forEach((o, k) => (o.i = k))
  return out
}

/** A run of unchanged lines folded away (`at`: the first op it hides), or a line to draw. */
export type Row = Op | { kind: 'fold'; from: number; at: number; count: number }
/** The ops with unchanged runs longer than `2 * ctx` folded, `ctx` lines kept on each side of a change. */
export function folded(ops: Op[], ctx = 3, open: Set<number> = new Set()): Row[] {
  const out: Row[] = []
  let i = 0
  while (i < ops.length) {
    if (ops[i].kind !== 'same') {
      out.push(ops[i++])
      continue
    }
    let j = i
    while (j < ops.length && ops[j].kind === 'same') j++
    const head = i === 0 ? 0 : ctx,
      tail = j === ops.length ? 0 : ctx
    if (j - i > head + tail + 1 && !open.has(i)) {
      out.push(...ops.slice(i, i + head))
      out.push({ kind: 'fold', from: i, at: i + head, count: j - i - head - tail })
      out.push(...ops.slice(j - tail, j))
    } else out.push(...ops.slice(i, j))
    i = j
  }
  return out
}

/** One side-by-side row: the old line at the left, the new at the right (either may be empty). */
export type Pair = { left?: Op; right?: Op; fold?: { from: number; at: number; count: number } }
/** Rows for a split view: a changed block's removals and additions side by side, line for line. */
export function pairs(rows: Row[]): Pair[] {
  const out: Pair[] = []
  let k = 0
  while (k < rows.length) {
    const r = rows[k]
    if (r.kind === 'fold') {
      out.push({ fold: { from: r.from, at: r.at, count: r.count } })
      k++
    } else if (r.kind === 'same') {
      out.push({ left: r, right: r })
      k++
    } else {
      const dels: Op[] = [],
        adds: Op[] = []
      while (k < rows.length && rows[k].kind === 'del') dels.push(rows[k++] as Op)
      while (k < rows.length && rows[k].kind === 'add') adds.push(rows[k++] as Op)
      for (let x = 0; x < Math.max(dels.length, adds.length); x++) out.push({ left: dels[x], right: adds[x] })
    }
  }
  return out
}

/** A piece of a changed line: `hot` when it differs from the other side. */
export type Seg = { text: string; hot?: boolean }
const words = (t: string) => t.match(/\s+|[\w'-]+|[^\w\s]/g) ?? []
/**
 * The words of an old and a new line, each marked where it changed. Lines that share too little get no marks (the
 * whole line is the change, and a highlight on every word says nothing).
 */
export function wordDiff(a: string, b: string): { a: Seg[]; b: Seg[] } {
  const x = words(a),
    y = words(b)
  const ops = lineOps(x, y)
  const same = ops.filter((o) => o.kind === 'same' && o.text.trim()).length
  const solid = Math.max(x.filter((w) => w.trim()).length, y.filter((w) => w.trim()).length)
  if (!solid || same / solid < 0.4) return { a: [{ text: a }], b: [{ text: b }] }
  const side = (kind: 'del' | 'add') => {
    const segs: Seg[] = []
    for (const o of ops) {
      if (o.kind !== 'same' && o.kind !== kind) continue
      const hot = o.kind !== 'same'
      const last = segs[segs.length - 1]
      if (last && !!last.hot === hot) last.text += o.text
      else segs.push(hot ? { text: o.text, hot } : { text: o.text })
    }
    return segs
  }
  return { a: side('del'), b: side('add') }
}

/** The removed and added lines of a block, paired for word marks (as many pairs as the shorter side has). */
export function pairWords(dels: string[], adds: string[]): { a: Seg[][]; b: Seg[][] } {
  const a = dels.map((t) => [{ text: t }] as Seg[]),
    b = adds.map((t) => [{ text: t }] as Seg[])
  for (let i = 0; i < Math.min(dels.length, adds.length); i++) {
    const w = wordDiff(dels[i], adds[i])
    a[i] = w.a
    b[i] = w.b
  }
  return { a, b }
}

/** The fold that hides op `i` (its `from`, the key that opens it), if one does. */
export const foldAt = (rows: Row[], i: number) =>
  rows.find((r): r is Extract<Row, { kind: 'fold' }> => r.kind === 'fold' && i >= r.at && i < r.at + r.count)?.from

/** A changed block: the ops it spans (`from`..`to`), the old and new lines it covers, and what it does. */
export type Block = {
  from: number
  to: number
  a?: [number, number]
  b?: [number, number]
  kind: 'add' | 'del' | 'mod'
}
export function blocks(ops: Op[]): Block[] {
  const out: Block[] = []
  for (let k = 0; k < ops.length;) {
    if (ops[k].kind === 'same') {
      k++
      continue
    }
    const from = k
    while (k < ops.length && ops[k].kind !== 'same') k++
    const run = ops.slice(from, k)
    const as = run.flatMap((o) => (o.kind === 'del' ? [o.a!] : [])),
      bs = run.flatMap((o) => (o.kind === 'add' ? [o.b!] : []))
    out.push({
      from,
      to: k - 1,
      ...(as.length && { a: [as[0], as[as.length - 1]] as [number, number] }),
      ...(bs.length && { b: [bs[0], bs[bs.length - 1]] as [number, number] }),
      kind: as.length && bs.length ? 'mod' : as.length ? 'del' : 'add',
    })
  }
  return out
}

/** Where the changes sit in the file, as fractions of its height: a minimap's marks (at least one op tall). */
export const marks = (ops: Op[]) =>
  blocks(ops).map((b) => ({ ...b, top: b.from / (ops.length || 1), height: (b.to - b.from + 1) / (ops.length || 1) }))

/** What a markdown line is, read in order (a fence opens and closes a code block; the front matter is its own). */
export type MdKind = 'h1' | 'h2' | 'h3' | 'fence' | 'code' | 'list' | 'quote' | 'front' | 'text'
export function mdKinds(lines: string[]): MdKind[] {
  let code = false,
    front = lines[0]?.trim() === '---'
  return lines.map((l, k) => {
    if (front) {
      if (k > 0 && l.trim() === '---') front = false
      return 'front'
    }
    if (/^\s*(```|~~~)/.test(l)) {
      code = !code
      return 'fence'
    }
    if (code) return 'code'
    const h = /^(#{1,6})\s/.exec(l)
    if (h) return h[1].length === 1 ? 'h1' : h[1].length === 2 ? 'h2' : 'h3'
    if (/^\s*([-*+]|\d+[.)])\s/.test(l)) return 'list'
    if (/^\s*>/.test(l)) return 'quote'
    return 'text'
  })
}

/** The headings of the newer text (kept or added lines), outside code: the anchors a diff can jump to. */
export function sections(ops: Op[]): { i: number; level: number; text: string }[] {
  const newer = ops.filter((o) => o.kind !== 'del')
  const kinds = mdKinds(newer.map((o) => o.text))
  return newer.flatMap((o, k) =>
    kinds[k] === 'h1' || kinds[k] === 'h2' || kinds[k] === 'h3'
      ? [{ i: o.i ?? 0, level: Number(kinds[k][1]), text: o.text.replace(/^#+\s*/, '').trim() }]
      : [],
  )
}
