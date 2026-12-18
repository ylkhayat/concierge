// The Explain pass in parts, so the first thing a reader needs (the tour) is not waiting for everything else.
//   tour    business + tour: what the page starts with
//   detail  the system map, folder summaries, touched files, impact and flows
//   levels  the Understanding board's five levels and the Intent cards
// Each part is its own call, run side by side; an Assembly merges them as they land, in any order, and writes the
// explanation each time the tour is there. A part that fails leaves the others and is named in `pending` (a retry
// writes only those). The data is the same as the one big pass wrote: only when, and in how many calls, changes.
import { git } from './atlas.ts'
import type { Overlay } from './explain.ts'
import { scrub } from './scrub.ts'

export const PARTS = ['tour', 'detail', 'levels'] as const
export type Part = (typeof PARTS)[number]

// the explain budget (config.explainBudgetUsd) is the most one explanation may spend: its parts share it
export const SHARE: Record<Part, number> = { tour: 0.45, detail: 0.3, levels: 0.25 }

const TOP: Record<Part, string[]> = { tour: [], detail: ['skeleton', 'nodes'], levels: [] }
const OVERLAY: Record<Part, string[]> = {
  tour: ['business', 'tour'],
  detail: ['touched', 'impact', 'flows'],
  levels: ['levels', 'cards'],
}

/** The one big schema cut down to one part's fields: the same field definitions, so validation is unchanged. */
export function partSchema(full: any, part: Part) {
  const pick = (o: any, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o.properties[k]]))
  const top = TOP[part]
  return {
    ...full,
    required: [...top.filter((k) => full.required.includes(k)), 'overlay'],
    properties: {
      ...pick(full, top),
      overlay: {
        ...full.properties.overlay,
        required: OVERLAY[part],
        properties: pick(full.properties.overlay, OVERLAY[part]),
      },
    },
  }
}

// --- the tier a part runs on --------------------------------------------------------------------

export type TierSetting = 'auto' | 'small' | 'large'
export type Size = { files: number; lines: number } | undefined // undefined: not measured
export const TINY = { files: 3, lines: 80 } // a tour of this is short: the small model writes it
export const MODEST = { files: 10, lines: 500 } // its detail is mechanical (what changed in each file): the small model too

/**
 * Auto: the large model for the tour and the levels (the voice the person reads), the small one for the detail of a
 * modest diff, and for the tour of a tiny one. Forced (Advanced): that tier for every part. Unmeasured: large.
 */
export function chooseTier(part: Part, setting: TierSetting | undefined, size: Size): 'small' | 'large' {
  if (setting === 'small' || setting === 'large') return setting
  if (!size || part === 'levels') return 'large'
  const cap = part === 'tour' ? TINY : MODEST
  return size.files <= cap.files && size.lines <= cap.lines ? 'small' : 'large'
}

// --- is a part's answer whole -------------------------------------------------------------------

const text = (x: unknown) => typeof x === 'string' && x.trim().length > 0
const arr = (x: unknown): x is unknown[] => Array.isArray(x)

/**
 * The schema already checked the shape; this checks what a small model gets wrong: empty words, steps naming files that
 * are not in the change, and (strict, for a small model's answer) files left out of the tour. A large model's answer is
 * only held to the shape: no new way for it to fail.
 */
export function validPart(part: Part, r: any, changed: string[], strict: boolean): boolean {
  const o = r?.overlay
  if (!o) return false
  const known = new Set(changed)
  if (part === 'tour') {
    const t = o.tour
    if (!text(o.business?.headline) || !text(o.business?.what) || !t || !arr(t.steps) || !t.steps.length) return false
    if (!text(t.story?.push) || !text(t.story?.solution) || !text(t.overview?.what)) return false
    if (t.steps.some((s: any) => !text(s?.title) || !arr(s.paths))) return false
    if (!strict) return true
    const used = new Set<string>()
    for (const s of t.steps) for (const p of s.paths) used.add(p)
    for (const x of arr(t.outOfScope) ? t.outOfScope : []) used.add((x as any)?.path)
    if ([...used].some((p) => !known.has(p))) return false
    return changed.length === 0 || changed.filter((p) => used.has(p)).length / changed.length >= 0.8
  }
  if (part === 'detail') {
    if (!arr(o.touched) || !arr(o.impact) || !arr(o.flows) || !arr(r.nodes)) return false
    if (!strict) return true
    return (
      o.touched.every((t: any) => text(t?.after) && text(t?.why)) &&
      changed.filter((p) => o.touched.some((t: any) => t.path === p)).length / Math.max(1, changed.length) >=
        (changed.length ? 0.8 : 0)
    )
  }
  return !!o.levels && arr(o.levels.nodes) && o.levels.nodes.length > 0
}

// --- the diff, in a digest ----------------------------------------------------------------------

export type Row = { path: string; add: number; del: number; binary?: boolean }
export const DIGEST = { files: 40, hunks: 5, hunkLines: 30, hunkChars: 1200, chars: 7000 } // the most it says
export const LARGE = { files: 25, lines: 800 } // past this a diff is large: the digest goes in the prompt
const NOISE =
  /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$|(?:^|\/)(?:dist|build|node_modules)\/|\.(?:lock|snap|svg|map|min\.js)$/

export const sizeOf = (rows: Row[]): { files: number; lines: number } => ({
  files: rows.length,
  lines: rows.reduce((n, r) => n + r.add + r.del, 0),
})
export const isLarge = (s: { files: number; lines: number }) => s.files > LARGE.files || s.lines > LARGE.lines

/** Deterministic: the same rows and hunks give the same text. Paths, +/- per file, then the biggest real hunks cut short. */
export function digestOf(rows: Row[], hunks: Record<string, string>): string {
  const sorted = [...rows].sort((a, b) => b.add + b.del - (a.add + a.del) || a.path.localeCompare(b.path))
  const size = sizeOf(rows)
  const out = [
    `${size.files} files, ${rows.reduce((n, r) => n + r.add, 0)} added, ${rows.reduce((n, r) => n + r.del, 0)} removed`,
  ]
  for (const r of sorted.slice(0, DIGEST.files))
    out.push(`${r.path}  +${r.add} -${r.del}${r.binary ? ' (binary)' : ''}`)
  if (rows.length > DIGEST.files) out.push(`… and ${rows.length - DIGEST.files} smaller files`)
  const key = sorted.filter((r) => !r.binary && !NOISE.test(r.path) && hunks[r.path]).slice(0, DIGEST.hunks)
  for (const r of key) {
    const cut = hunks[r.path]
      .split('\n')
      .filter((l) => !/^(?:diff |index |--- |\+\+\+ )/.test(l))
      .slice(0, DIGEST.hunkLines)
      .join('\n')
      .slice(0, DIGEST.hunkChars)
    out.push('', `### ${r.path} (start of its change)`, cut)
  }
  return scrub(out.join('\n')).slice(0, DIGEST.chars)
}

/** The change's rows and, for its biggest files, their hunks (git diff against the merge base). Nothing: it could not be read. */
export async function readDiff(repo: string, base: string, head: string) {
  try {
    const rows: Row[] = (await git(repo, 'diff', '--numstat', '--no-renames', base, head))
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [a, d, ...p] = l.split('\t')
        return { path: p.join('\t'), add: Number(a) || 0, del: Number(d) || 0, binary: a === '-' }
      })
    const key = [...rows]
      .filter((r) => !r.binary && !NOISE.test(r.path))
      .sort((a, b) => b.add + b.del - (a.add + a.del) || a.path.localeCompare(b.path))
      .slice(0, DIGEST.hunks)
    const hunks: Record<string, string> = {}
    await Promise.all(
      key.map(async (r) => {
        hunks[r.path] = await git(repo, 'diff', '-U1', '--no-renames', base, head, '--', r.path).catch(() => '')
      }),
    )
    return { rows, size: sizeOf(rows), digest: digestOf(rows, hunks) }
  } catch {
    return undefined
  }
}

// --- the parts, merged as they land -------------------------------------------------------------

type LevelsRaw = Parameters<typeof import('./levels.ts').levelsOf>[0]
export type Landing = {
  tour: { overlay: Pick<Overlay, 'business'> & { tour: NonNullable<Overlay['tour']> } }
  detail: { overlay: Pick<Overlay, 'touched' | 'impact' | 'flows'> }
  levels: { overlay: { levels: LevelsRaw; cards?: Overlay['cards'] } }
}

/**
 * The explanation as its parts arrive, in any order. `start` holds what is known before any part runs (the files carried
 * over, the facts); a part not in `run` is already in it. Nothing is written until the tour is in (a page reads an
 * explanation only with its tour); then every landing writes the whole as it stands, with `pending` naming what is
 * still to come or failed. The levels are drawn from the touched files, so they wait for the detail (or its failure).
 */
export function assemble(
  start: Overlay,
  run: Part[],
  current: Set<string>,
  sink: { write: (o: Overlay) => void; landed?: (part: Part, ok: boolean) => void },
  levelsFrom: (raw: LevelsRaw, o: Overlay) => NonNullable<Overlay['levels']>,
) {
  let o = start
  const done = new Set<Part>(PARTS.filter((p) => !run.includes(p)))
  const failed = new Map<Part, string>()
  let visible = done.has('tour')
  let raw: LevelsRaw | undefined
  let detailSettled = done.has('detail')
  const settle = () => {
    if (raw && detailSettled && !done.has('levels')) {
      o = { ...o, levels: levelsFrom(raw, o) }
      done.add('levels')
      failed.delete('levels')
    }
  }
  const flush = (part: Part, ok: boolean) => {
    const pending = PARTS.filter((p) => !done.has(p))
    const { pending: _, ...rest } = o
    o = pending.length ? { ...rest, pending } : rest
    if (visible) {
      sink.write(o)
      sink.landed?.(part, ok)
    }
  }
  return {
    land<P extends Part>(part: P, r: Landing[P], cost = 0) {
      const x = r.overlay as any
      o = { ...o, costUsd: o.costUsd + cost }
      if (part === 'tour') {
        o = { ...o, business: x.business, tour: x.tour }
        done.add('tour')
        failed.delete('tour')
        visible = true
      } else if (part === 'detail') {
        const have = new Set(o.touched.map((t) => t.path))
        o = {
          ...o,
          touched: [
            ...o.touched,
            ...x.touched.filter((t: { path: string }) => current.has(t.path) && !have.has(t.path)),
          ],
          impact: x.impact,
          flows: x.flows,
        }
        done.add('detail')
        failed.delete('detail')
        detailSettled = true
      } else {
        raw = x.levels
        if (x.cards) o = { ...o, cards: x.cards }
      }
      settle()
      flush(part, true)
    },
    fail(part: Part, why: string) {
      failed.set(part, why)
      if (part === 'detail') detailSettled = true
      settle()
      flush(part, false)
    },
    /** the levels drawn some other way (the fallback): they land as they are */
    setLevels(lv: NonNullable<Overlay['levels']>, cost = 0) {
      o = { ...o, levels: lv, costUsd: o.costUsd + cost }
      done.add('levels')
      failed.delete('levels')
      flush('levels', true)
    },
    get overlay() {
      return o
    },
    get failed() {
      return new Map(failed)
    },
    get shown() {
      return visible
    },
    get detailSettled() {
      return detailSettled
    },
  }
}
