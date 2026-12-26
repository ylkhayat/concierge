// The change Concierge prepared for a skill, to check before it is committed: each edit with the lines around it, the
// words it changes marked, line numbers on both sides, and why (the finding it fixes, when it fixes one); Take or Skip
// each, or all. A summary stays at the top while you read (tokens and score before and after, edits taken). Keys while
// the review has focus: j and k move between edits, t takes, s skips. "Whole file" shows each file before and after.
// Every diff here is one renderer (Rows): unified in a narrow box, side by side from 768px of its own width; the
// markdown read as markdown (headings, lists, code), unchanged runs folded, and a whole file with a map of where its
// changes are and its headings to jump to.
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Grid } from '../../design/layout/Grid.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Check, Keyboard } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Select } from '../../design/Menu.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useAct } from '../../act.ts'
import { api } from '../../lib.ts'
import { refresh } from '../../query.ts'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import type { Hunk } from '../../../server/skillHealth.ts'
import {
  blocks,
  folded,
  foldAt,
  lineOps,
  marks,
  mdKinds,
  pairs,
  pairWords,
  sections,
  type MdKind,
  type Op,
  type Row,
  type Seg,
} from './diff.ts'
import { blockLabels, type BlockLabel } from './timeline.ts'
import { kTok } from './SkillHealth.tsx'
import '../../next/views/views.css'

const TAG = { cut: 'Cut', merge: 'Merge', edit: 'Edit', keep: 'Kept' } as const
const CTX = 3
export type Decision = 'accept' | 'reject'
type FileText = HealthDetail['files'][number]
type Finding = Parameters<typeof blockLabels>[2][number]

/** What a review reads: a skill's page detail, or one skill of a change across skills (skillChange.ts). */
export type Reviewable = Pick<HealthDetail, 'key' | 'files' | 'findings' | 'score'> & {
  proposal?: Pick<NonNullable<HealthDetail['proposal']>, 'hunks' | 'tokensBefore' | 'tokensAfter' | 'after'>
}
/**
 * `only`: the ids of the hunks to show (one lever's edits); the rest of the change is left out of this review. `post`:
 * where a decision goes (a change's skill); left out, the skill's own proposal.
 */
export function DiffReview({
  d,
  only,
  post,
}: {
  d: Reviewable
  only?: string[]
  post?: (ids: string[], decision: Decision) => Promise<unknown>
}) {
  const p = d.proposal!
  const skill = d.key.split('/').pop()
  const [view, setView] = useState<'edits' | 'file'>('edits')
  const [said, setSaid] = useState<Record<string, Decision>>({}) // shown at once; the server catches up
  const [at, setAt] = useState(0)
  const [keys, setKeys] = useState(false) // the review has the keyboard: the edit j, k, t and s act on is marked
  const box = useRef<HTMLDivElement>(null)
  const set = useAct((ids: string[], decision: Decision) =>
    post
      ? post(ids, decision)
      : api('/skills/health/hunk', { key: d.key, ids, decision }).then((r: { error?: string }) => {
          if (r?.error) throw new Error(r.error)
          refresh('/skills/health')
        }),
  )
  const ours = only ? p.hunks.filter((h) => only.includes(h.id)) : p.hunks
  const live = ours.filter((h) => h.tag !== 'keep')
  const kept = ours.filter((h) => h.tag === 'keep')
  const decisionOf = (h: Hunk): Decision => said[h.id] ?? h.decision ?? 'accept'
  const taken = live.filter((h) => decisionOf(h) === 'accept').length
  const decide = (ids: string[], decision: Decision) => {
    setSaid((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, decision])) }))
    void set.run(ids, decision)
  }
  const go = (i: number) => {
    const n = Math.max(0, Math.min(live.length - 1, i))
    setAt(n)
    box.current?.querySelector(`[data-hunk="${n}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, [role="radiogroup"]'))
      return
    const h = live[at]
    if (e.key === 'j') go(at + 1)
    else if (e.key === 'k') go(at - 1)
    else if (e.key === 't' && h) decide([h.id], 'accept')
    else if (e.key === 's' && h) decide([h.id], 'reject')
    else return
    e.preventDefault()
  }
  const files = useMemo(() => new Map(d.files.map((f) => [f.path, f])), [d.files])
  const after = p.after?.overall
  return (
    <div
      ref={box}
      tabIndex={0}
      onKeyDown={onKey}
      onFocus={() => setKeys(true)}
      onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && setKeys(false)}
      className="sk-diff @container rounded-card outline-none"
      aria-label="Review the change"
    >
      <div className="sticky top-0 z-10 flex h-ctl-lg items-center gap-2 bg-surface-2">
        <span className="nums truncate text-small text-fg-2">
          {taken} of {live.length} taken · {kTok(p.tokensBefore)} → {kTok(p.tokensAfter)} tokens
          {d.score && after !== undefined ? ` · score ${d.score.overall} → ${after}` : ''}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              decide(
                live.map((h) => h.id),
                'accept',
              )
            }
          >
            Take all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              decide(
                live.map((h) => h.id),
                'reject',
              )
            }
          >
            Skip all
          </Button>
          <Tip focusable text="j k: next and previous edit · t: take · s: skip (click the review first)">
            <Keyboard className="size-3.5 text-fg-3" aria-label="Keys" />
          </Tip>
          <Segmented<'edits' | 'file'>
            size="sm"
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { id: 'edits', label: 'Edits' },
              { id: 'file', label: 'Whole file' },
            ]}
          />
        </span>
      </div>
      {view === 'edits' ? (
        <Stack gap={2}>
          {live.map((h, i) => (
            <HunkCard
              key={h.id}
              i={i}
              h={h}
              file={files.get(h.file)}
              skill={skill}
              fixes={fixesOf(d, h)}
              shift={shiftBefore(
                p.hunks.filter((x) => x.tag !== 'keep'),
                h,
                decisionOf,
              )}
              decision={decisionOf(h)}
              current={keys && i === at}
              onFocus={() => setAt(i)}
              onDecide={(v) => decide([h.id], v)}
            />
          ))}
          {kept.length > 0 && (
            <p className="text-meta text-fg-3">
              Kept as is: {kept.map((h) => `${skill}/${h.file}:${h.start} (${h.why})`).join('; ')}
            </p>
          )}
        </Stack>
      ) : (
        <Stack gap={3}>
          {d.files.map((f) => (
            <WholeFile
              key={f.path}
              f={f}
              skill={skill}
              names={['now', 'with the change']}
              findings={{
                fixed: d.findings.filter((x) => live.some((h) => fixesOf(d, h)?.line === x.lines[0])),
                open: [],
              }}
            />
          ))}
          {!d.files.length && <p className="text-small text-fg-3">The files are not here: check again.</p>}
        </Stack>
      )}
    </div>
  )
}

/** How many lines the edits taken above this one (in its file) add or remove: its new line numbers start that far off. */
const shiftBefore = (hs: Hunk[], h: Hunk, decisionOf: (h: Hunk) => Decision) =>
  hs
    .filter((x) => x.file === h.file && x.start < h.start && decisionOf(x) === 'accept')
    .reduce((n, x) => n + x.new.length - x.old.length, 0)

/** The finding an edit fixes, read from its id (rule:file:line) against what the checks found there. */
const fixesOf = (d: Reviewable, h: Hunk): BlockLabel | undefined => {
  const rule = h.id.split(':')[0]
  const f = d.findings.find(
    (x) =>
      x.rule === rule &&
      x.file === h.file &&
      x.lines[0] <= h.start + Math.max(0, h.old.length - 1) &&
      x.lines[1] >= h.start,
  )
  return f && { rule, line: f.lines[0], fixed: true }
}

function HunkCard({
  i,
  h,
  file,
  skill,
  fixes,
  shift,
  decision,
  current,
  onFocus,
  onDecide,
}: {
  i: number
  h: Hunk
  file?: FileText
  skill?: string
  fixes?: BlockLabel
  shift: number
  decision: Decision
  current: boolean
  onFocus: () => void
  onDecide: (v: Decision) => void
}) {
  const lines = useMemo(() => (file?.before ? file.before.split('\n') : []), [file]) // a new file has no lines before
  const kindsA = useMemo(() => mdKinds(lines), [lines])
  const kindsNew = useMemo(() => mdKinds(h.new), [h.new])
  const s = h.start - 1
  const before = lines.slice(Math.max(0, s - CTX), s)
  const afterCtx = lines.slice(s + h.old.length, s + h.old.length + CTX)
  const on = decision === 'accept'
  const newAt = h.start + shift
  // the edit as a diff's ops: the lines around it, then its old lines removed and its new ones added (skipped: the old
  // lines stay, as plain context)
  const ops: Op[] = [
    ...before.map((t, k) => ({
      kind: 'same' as const,
      text: t,
      a: s - before.length + k + 1,
      b: newAt - before.length + k,
    })),
    ...h.old.map((t, k) =>
      on
        ? { kind: 'del' as const, text: t, a: h.start + k }
        : { kind: 'same' as const, text: t, a: h.start + k, b: newAt + k },
    ),
    ...(on ? h.new.map((t, k) => ({ kind: 'add' as const, text: t, b: newAt + k })) : []),
    ...afterCtx.map((t, k) => ({
      kind: 'same' as const,
      text: t,
      a: h.start + h.old.length + k,
      b: newAt + (on ? h.new.length : h.old.length) + k,
    })),
  ].map((o, k) => ({ ...o, i: k }))
  const kindOf = (o: Op): MdKind =>
    o.a !== undefined ? (kindsA[o.a - 1] ?? 'text') : (kindsNew[(o.b ?? newAt) - newAt] ?? 'text')
  return (
    <div
      data-hunk={i}
      onPointerDown={onFocus}
      className={`overflow-hidden rounded-card bg-surface-1 ${current ? 'sel-row' : ''}`}
    >
      <div className="flex h-row-sm items-center gap-2 px-3 text-meta">
        <span className="font-medium text-fg-1">{TAG[h.tag]}</span>
        <span className="nums font-mono text-fg-3">
          <span className="text-fg-2">{skill}/</span>
          {h.file}:{h.start}
        </span>
        {fixes && <Label l={fixes} />}
        <span className="min-w-0 truncate text-fg-2">{h.why}</span>
        <span className="ml-auto">
          <Segmented<Decision>
            size="sm"
            label="This edit"
            value={decision}
            onChange={onDecide}
            options={[
              { id: 'accept', label: 'Take' },
              { id: 'reject', label: 'Skip' },
            ]}
          />
        </span>
      </div>
      <div className="pb-2">
        <Rows rows={ops} kindOf={kindOf} />
        {!on && <p className="px-3 pt-1 text-meta text-fg-3">Skipped: the lines stay as they are.</p>}
      </div>
    </div>
  )
}

/** What a changed block touches: a finding it fixes (a check), or one the newer text still has (its severity dot). */
function Label({ l }: { l: BlockLabel }) {
  return (
    <span className="nums inline-flex shrink-0 items-center gap-1 font-sans text-meta text-fg-3">
      {l.fixed ? <Check className="size-3 text-ok-text" aria-hidden /> : <Dot tone="wait" />}
      {l.fixed ? 'fixes ' : ''}
      <span className="text-fg-2">{l.rule}</span> at :{l.line}
    </span>
  )
}

const MD: Record<MdKind, string> = {
  h1: 'font-semibold text-fg-1',
  h2: 'font-semibold text-fg-1',
  h3: 'font-medium text-fg-1',
  fence: 'text-fg-4',
  code: 'sk-code',
  list: '',
  quote: 'text-fg-3 italic',
  front: 'text-fg-3',
  text: '',
}
/** An unchanged line read as markdown: a list's marker and `code` spans set apart (a changed line keeps its marks). */
function md(text: string, kind: MdKind): ReactNode {
  if (kind === 'code' || kind === 'fence' || kind === 'front') return text
  const lead = kind === 'list' ? /^(\s*)([-*+]|\d+[.)])(\s)/.exec(text) : null
  const rest = lead ? text.slice(lead[0].length) : text
  const parts = rest.split(/(`[^`]+`)/g)
  return (
    <>
      {lead && (
        <>
          {lead[1]}
          <span className="text-accent-text">{lead[2]}</span>
          {lead[3]}
        </>
      )}
      {parts.map((p, k) =>
        p.startsWith('`') && p.endsWith('`') && p.length > 1 ? (
          <span key={k} className="text-accent-text">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  )
}

/** One line of a diff: its old and new numbers, its mark, its words (the changed ones washed). */
function Line({
  op,
  a,
  b,
  mark,
  segs,
  kind = 'text',
  single,
}: {
  op?: number
  a?: number
  b?: number
  mark: ' ' | '-' | '+'
  segs: Seg[]
  kind?: MdKind
  single?: boolean // one number (a side of a split view)
}) {
  const tone = mark === '-' ? 'bg-fail/10 text-fail-text' : mark === '+' ? 'bg-ok/10 text-ok-text' : 'text-fg-2'
  const hot = mark === '-' ? 'bg-fail/25' : 'bg-ok/25'
  const plain = segs.length === 1 && !segs[0].hot
  return (
    <div data-op={op} className={`flex leading-5 ${mark === ' ' ? '' : tone}`}>
      <span className="nums w-8 shrink-0 pr-1 text-right text-fg-4 select-none">{a ?? ''}</span>
      {!single && <span className="nums w-8 shrink-0 pr-1 text-right text-fg-4 select-none">{b ?? ''}</span>}
      <span className="w-4 shrink-0 text-center select-none">{mark === ' ' ? '' : mark}</span>
      <span
        className={`min-w-0 flex-1 pr-3 break-words whitespace-pre-wrap ${mark === ' ' ? 'text-fg-2' : ''} ${MD[kind]}`}
      >
        {plain
          ? md(segs[0].text, kind)
          : segs.map((s, i) =>
              s.hot ? (
                <mark key={i} className={`rounded-chip text-inherit ${hot}`}>
                  {s.text}
                </mark>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
        {!segs.some((s) => s.text) && ' '}
      </span>
    </div>
  )
}

/**
 * The rows of a diff, drawn twice and shown once by the box's own width: unified under 768px, side by side from there
 * (a diff whose lines are all on one side stays unified).
 * `labels`: what each changed block touches, by its first op; `onUnfold` opens a fold.
 */
function Rows({
  rows,
  kindOf,
  labels,
  onUnfold,
  headOf,
}: {
  rows: Row[]
  kindOf: (o: Op) => MdKind
  labels?: Map<number, BlockLabel[]>
  onUnfold?: (from: number) => void
  /** the first heading a fold hides */
  headOf?: (f: { at: number; count: number }) => string | undefined
}) {
  const label = (i?: number) => {
    const ls = i !== undefined ? labels?.get(i) : undefined
    return ls ? (
      <div className="flex h-row-sm items-center gap-3 pl-16">
        {ls.map((l) => (
          <Label key={`${l.rule}:${l.line}`} l={l} />
        ))}
      </div>
    ) : null
  }
  // a new file, or one removed: every line is on one side, so side by side would be half empty. One column, at any width
  const oneSide = rows.length > 0 && (rows.every((r) => r.kind === 'add') || rows.every((r) => r.kind === 'del'))
  return (
    // (a file's lines as they are written: Markdown's marks are what changed, the audit's `markdown` rule passes them)
    <div data-source="" className="font-mono text-meta">
      <div className={oneSide ? undefined : '@3xl:hidden'}>
        {wordRows(rows).map((r, k) =>
          r.kind === 'fold' ? (
            <Fold key={k} f={r} head={headOf?.(r)} onOpen={onUnfold} />
          ) : (
            <div key={k} className="contents">
              {label(r.i)}
              <Line op={r.i} a={r.a} b={r.b} mark={MARK[r.kind]} segs={r.segs} kind={kindOf(r)} />
            </div>
          ),
        )}
      </div>
      <div className={oneSide ? 'hidden' : 'hidden @3xl:block'}>
        {splitRows(rows).map((r, k) =>
          r.fold ? (
            <Fold key={k} f={r.fold} head={headOf?.(r.fold)} onOpen={onUnfold} />
          ) : (
            <div key={k} className="contents">
              {r.left?.kind !== 'same' && label(r.left?.i ?? r.right?.i)}
              <Grid cols={2} gap={0}>
                <Half op={r.left} segs={r.ls} kindOf={kindOf} />
                <Half right op={r.right} segs={r.rs} kindOf={kindOf} />
              </Grid>
            </div>
          ),
        )}
      </div>
    </div>
  )
}

/** A file before and after: one renderer (Rows), its unchanged runs folded, a map of where the changes sit at its right
 *  edge, and its headings to jump to. Long files scroll in their own box, so the page around them stays put. */
export function WholeFile({
  f,
  skill,
  names,
  findings,
}: {
  f: { path: string; before: string; after: string }
  /** the skill the file is in: its folder, shown before the path (every skill has a SKILL.md) */
  skill?: string
  /** the two sides' names ("v2", "v3") */
  names?: [string, string]
  /** the findings the newer text fixed (on the older's lines) and the ones it still has (on its own): each changed
   *  block says which it touches */
  findings?: { fixed: Finding[]; open: Finding[] }
}) {
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [want, setWant] = useState<{ i: number; at: number }>() // a jump waiting for its fold to open
  const box = useRef<HTMLDivElement>(null)
  const a = useMemo(() => f.before.split('\n'), [f.before]),
    b = useMemo(() => f.after.split('\n'), [f.after])
  const ops = useMemo(() => lineOps(a, b), [a, b])
  const kinds = useMemo(() => ({ a: mdKinds(a), b: mdKinds(b) }), [a, b])
  const kindOf = (o: Op): MdKind => (o.b !== undefined ? kinds.b[o.b - 1] : kinds.a[(o.a ?? 1) - 1]) ?? 'text'
  const rows = folded(ops, CTX, open)
  const map = useMemo(() => marks(ops), [ops])
  const heads = useMemo(() => sections(ops), [ops])
  const labels = useMemo(
    () => findings && blockLabels(blocks(ops), f.path, findings.fixed, findings.open),
    [ops, findings, f.path],
  )
  const changed = map.length > 0
  const unfold = (from: number) => setOpen((s) => new Set([...s, from]))
  const jump = (i: number) => {
    const fold = foldAt(rows, i)
    if (fold !== undefined) unfold(fold)
    setWant({ i, at: Date.now() })
  }
  // once the line is drawn (its fold open), bring it to the top of the box: the box scrolls, never the page
  useLayoutEffect(() => {
    if (!want || !box.current) return
    const el = [...box.current.querySelectorAll<HTMLElement>(`[data-op="${want.i}"]`)].find((x) => x.offsetParent)
    if (el) box.current.scrollTo({ top: Math.max(0, el.offsetTop - 8) })
  }, [want, open])
  const deleted = ops.filter((o) => o.kind === 'del').length,
    added = ops.filter((o) => o.kind === 'add').length
  return (
    <div className="@container overflow-hidden rounded-card bg-surface-1">
      <div className="flex h-row-sm items-center gap-2 px-3 text-meta">
        <span className="font-mono text-fg-1">
          {skill && <span className="text-fg-3">{skill}/</span>}
          {f.path}
        </span>
        <span className="nums text-fg-3">
          <span className="text-fail-text">−{deleted}</span> <span className="text-ok-text">+{added}</span>
        </span>
        <span className="ml-auto flex items-center gap-2">
          {heads.length > 1 && (
            <Select<string>
              size="sm"
              look="ghost"
              label="Jump to a section"
              placeholder="Sections"
              value={undefined}
              onChange={(i) => jump(Number(i))}
              options={heads.map((h, k) => {
                const next = heads[k + 1]?.i ?? ops.length
                return {
                  value: String(h.i),
                  label: `${'#'.repeat(h.level)} ${h.text}`,
                  ...(map.some((m) => m.to >= h.i && m.from < next) && { hint: 'changed' }),
                }
              })}
            />
          )}
          {names && (
            <span className="text-fg-3">
              {names[0]} → {names[1]}
            </span>
          )}
        </span>
      </div>
      {!changed ? (
        <p className="px-3 pb-2 text-meta text-fg-3">The same text.</p>
      ) : (
        <div className="sk-dv">
          <div ref={box} className="sk-dv-body">
            <Rows
              rows={rows}
              kindOf={kindOf}
              labels={labels}
              onUnfold={unfold}
              headOf={(fd) => heads.find((h) => h.i >= fd.at && h.i < fd.at + fd.count)?.text}
            />
          </div>
          <Minimap ops={ops.length} map={map} heads={heads} onJump={jump} />
        </div>
      )}
    </div>
  )
}

/** Where the changes sit in the whole file, at the diff's right edge: red for removed, green for added, both for a
 *  rewrite; a tick for each heading. A press jumps to the change nearest it. */
function Minimap({
  ops,
  map,
  heads,
  onJump,
}: {
  ops: number
  map: ReturnType<typeof marks>
  heads: { i: number }[]
  onJump: (i: number) => void
}) {
  return (
    <div
      className="sk-dv-map"
      aria-hidden
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const at = ((e.clientY - r.top) / r.height) * ops
        const near = map.reduce((x, m) => (Math.abs(m.from - at) < Math.abs(x.from - at) ? m : x), map[0])
        if (near) onJump(near.from)
      }}
    >
      {heads.map((h) => (
        <span key={`h${h.i}`} className="sk-dv-head" style={{ top: `${(h.i / ops) * 100}%` }} />
      ))}
      {map.map((m) => (
        <span
          key={m.from}
          className="sk-dv-mark"
          data-kind={m.kind}
          style={{ top: `${m.top * 100}%`, height: `${m.height * 100}%` }}
        />
      ))}
    </div>
  )
}
const MARK = { same: ' ', del: '-', add: '+' } as const

/** Unified rows with the words of each changed block paired and marked. */
function wordRows(rows: Row[]) {
  const out: ((Op & { segs: Seg[] }) | Extract<Row, { kind: 'fold' }>)[] = []
  for (let k = 0; k < rows.length;) {
    const r = rows[k]
    if (r.kind === 'fold' || r.kind === 'same') {
      out.push(r.kind === 'fold' ? r : { ...r, segs: [{ text: r.text }] })
      k++
      continue
    }
    const dels: Op[] = [],
      adds: Op[] = []
    while (k < rows.length && rows[k].kind === 'del') dels.push(rows[k++] as Op)
    while (k < rows.length && rows[k].kind === 'add') adds.push(rows[k++] as Op)
    const w = pairWords(
      dels.map((o) => o.text),
      adds.map((o) => o.text),
    )
    out.push(...dels.map((o, i) => ({ ...o, segs: w.a[i] })), ...adds.map((o, i) => ({ ...o, segs: w.b[i] })))
  }
  return out
}
function splitRows(rows: Row[]) {
  return pairs(rows).map((p) => {
    const w =
      p.left && p.right && p.left.kind === 'del' && p.right.kind === 'add'
        ? pairWords([p.left.text], [p.right.text])
        : undefined
    return { ...p, ls: w?.a[0] ?? [{ text: p.left?.text ?? '' }], rs: w?.b[0] ?? [{ text: p.right?.text ?? '' }] }
  })
}
function Half({ op, segs, right, kindOf }: { op?: Op; segs: Seg[]; right?: boolean; kindOf: (o: Op) => MdKind }) {
  if (!op) return <div className="bg-fill" />
  return <Line single op={op.i} a={right ? op.b : op.a} mark={MARK[op.kind]} segs={segs} kind={kindOf(op)} />
}
/** A run of unchanged lines, folded: how many, and the first heading in it, so you know what you would open. */
function Fold({
  f,
  head,
  onOpen,
}: {
  f: { from: number; count: number }
  head?: string
  onOpen?: (from: number) => void
}) {
  return (
    <div className="flex h-row-sm items-center gap-2 pl-16 font-sans">
      <Button variant="ghost" size="sm" disabled={!onOpen} onClick={() => onOpen?.(f.from)}>
        {f.count} unchanged line{f.count === 1 ? '' : 's'}
      </Button>
      {head && <span className="min-w-0 truncate text-fg-4"># {head}</span>}
    </div>
  )
}
