// The change Concierge prepared for a skill, to check before it is committed: each edit with the lines around it, the
// words it changes marked, line numbers on both sides, and why; Take or Skip each, or all. A summary stays at the top
// while you read (tokens and score before and after, edits taken). Keys while the review has focus: j and k move
// between edits, t takes, s skips. "Whole file" shows each file before and after: side by side when there is room.
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Keyboard } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useAct } from '../../act.ts'
import { api } from '../../lib.ts'
import { refresh } from '../../query.ts'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import type { Hunk } from '../../../server/skillHealth.ts'
import { folded, lineOps, pairs, pairWords, type Op, type Row, type Seg } from './diff.ts'
import { kTok } from './SkillHealth.tsx'

const TAG = { cut: 'Cut', merge: 'Merge', edit: 'Edit', keep: 'Kept' } as const
const CTX = 3
type Decision = 'accept' | 'reject'
type FileText = HealthDetail['files'][number]

/** `only`: the ids of the hunks to show (one lever's edits); the rest of the change is left out of this review. */
export function DiffReview({ d, only }: { d: HealthDetail; only?: string[] }) {
  const p = d.proposal!
  const [view, setView] = useState<'edits' | 'file'>('edits')
  const [said, setSaid] = useState<Record<string, Decision>>({}) // shown at once; the server catches up
  const [at, setAt] = useState(0)
  const [keys, setKeys] = useState(false) // the review has the keyboard: the edit j, k, t and s act on is marked
  const box = useRef<HTMLDivElement>(null)
  const set = useAct((ids: string[], decision: Decision) =>
    api('/skills/health/hunk', { key: d.key, ids, decision }).then((r: { error?: string }) => {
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
      className="sk-diff rounded-card outline-none"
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
        <div className="space-y-2">
          {live.map((h, i) => (
            <HunkCard
              key={h.id}
              i={i}
              h={h}
              file={files.get(h.file)}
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
              Kept as is: {kept.map((h) => `${h.file}:${h.start} (${h.why})`).join('; ')}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {d.files.map((f) => (
            <WholeFile key={f.path} f={f} />
          ))}
          {!d.files.length && <p className="text-small text-fg-3">The files are not here: check again.</p>}
        </div>
      )}
    </div>
  )
}

/** How many lines the edits taken above this one (in its file) add or remove: its new line numbers start that far off. */
const shiftBefore = (hs: Hunk[], h: Hunk, decisionOf: (h: Hunk) => Decision) =>
  hs
    .filter((x) => x.file === h.file && x.start < h.start && decisionOf(x) === 'accept')
    .reduce((n, x) => n + x.new.length - x.old.length, 0)

function HunkCard({
  i,
  h,
  file,
  shift,
  decision,
  current,
  onFocus,
  onDecide,
}: {
  i: number
  h: Hunk
  file?: FileText
  shift: number
  decision: Decision
  current: boolean
  onFocus: () => void
  onDecide: (v: Decision) => void
}) {
  const lines = file?.before.split('\n') ?? []
  const s = h.start - 1
  const before = lines.slice(Math.max(0, s - CTX), s)
  const afterCtx = lines.slice(s + h.old.length, s + h.old.length + CTX)
  const w = pairWords(h.old, h.new)
  const on = decision === 'accept'
  const newAt = h.start + shift
  const rows: { a?: number; b?: number; mark: ' ' | '-' | '+'; segs: Seg[] }[] = [
    ...before.map((t, k) => ({
      a: s - before.length + k + 1,
      b: newAt - before.length + k,
      mark: ' ' as const,
      segs: [{ text: t }],
    })),
    // skipped: the old lines stay, as plain context
    ...w.a.map((segs, k) =>
      on
        ? { a: h.start + k, mark: '-' as const, segs }
        : { a: h.start + k, b: newAt + k, mark: ' ' as const, segs: [{ text: h.old[k] }] },
    ),
    ...(on ? w.b.map((segs, k) => ({ b: newAt + k, mark: '+' as const, segs })) : []),
    ...afterCtx.map((t, k) => ({
      a: h.start + h.old.length + k,
      b: newAt + (on ? h.new.length : h.old.length) + k,
      mark: ' ' as const,
      segs: [{ text: t }],
    })),
  ]
  return (
    <div
      data-hunk={i}
      onPointerDown={onFocus}
      className={`overflow-hidden rounded-card bg-surface-1 ${current ? 'sel-row' : ''}`}
    >
      <div className="flex h-row-sm items-center gap-2 px-3 text-meta">
        <span className="font-medium text-fg-1">{TAG[h.tag]}</span>
        <span className="nums font-mono text-fg-3">
          {h.file}:{h.start}
        </span>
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
      <div className="pb-2 font-mono text-meta">
        {rows.map((r, k) => (
          <Line key={k} a={r.a} b={r.b} mark={r.mark} segs={r.segs} />
        ))}
        {!on && <p className="px-3 pt-1 font-sans text-meta text-fg-3">Skipped: the lines stay as they are.</p>}
      </div>
    </div>
  )
}

/** One line of a diff: its old and new numbers, its mark, its words (the changed ones washed). */
function Line({
  a,
  b,
  mark,
  segs,
  dim,
  single,
}: {
  a?: number
  b?: number
  mark: ' ' | '-' | '+'
  segs: Seg[]
  dim?: boolean
  single?: boolean // one number (a side of a split view)
}) {
  const tone = mark === '-' ? 'bg-fail/10 text-fail-text' : mark === '+' ? 'bg-ok/10 text-ok-text' : 'text-fg-2'
  const hot = mark === '-' ? 'bg-fail/25' : 'bg-ok/25'
  return (
    <div className={`flex leading-5 ${dim ? 'opacity-60' : ''} ${mark === ' ' ? '' : tone}`}>
      <span className="nums w-8 shrink-0 pr-1 text-right text-fg-4 select-none">{a ?? ''}</span>
      {!single && <span className="nums w-8 shrink-0 pr-1 text-right text-fg-4 select-none">{b ?? ''}</span>}
      <span className="w-4 shrink-0 text-center select-none">{mark === ' ' ? '' : mark}</span>
      <span className={`min-w-0 flex-1 pr-3 break-words whitespace-pre-wrap ${mark === ' ' ? 'text-fg-2' : ''}`}>
        {segs.map((s, i) =>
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

/** A file before and after: unified when narrow, side by side from the mid arrangement; long unchanged runs fold. */
export function WholeFile({
  f,
  labels,
}: {
  f: { path: string; before: string; after: string }
  labels?: [string, string]
}) {
  const [open, setOpen] = useState<Set<number>>(new Set())
  const ops = useMemo(() => lineOps(f.before.split('\n'), f.after.split('\n')), [f.before, f.after])
  const rows = folded(ops, CTX, open)
  const changed = ops.some((o) => o.kind !== 'same')
  const unfold = (from: number) => setOpen((s) => new Set([...s, from]))
  return (
    <div className="overflow-hidden rounded-card bg-surface-1">
      <div className="flex h-row-sm items-center gap-2 px-3 text-meta">
        <span className="font-mono text-fg-1">{f.path}</span>
        <span className="nums text-fg-3">
          {ops.filter((o) => o.kind === 'del').length} removed · {ops.filter((o) => o.kind === 'add').length} added
        </span>
        {labels && (
          <span className="ml-auto text-fg-3">
            {labels[0]} → {labels[1]}
          </span>
        )}
      </div>
      {!changed ? (
        <p className="px-3 pb-2 text-meta text-fg-3">The same text.</p>
      ) : (
        <>
          <div className="pb-2 font-mono text-meta @mid:hidden">
            {wordRows(rows).map((r, k) =>
              r.kind === 'fold' ? (
                <Fold key={k} count={r.count} onOpen={() => unfold(r.from)} />
              ) : (
                <Line key={k} a={r.a} b={r.b} mark={MARK[r.kind]} segs={r.segs} />
              ),
            )}
          </div>
          <div className="hidden pb-2 font-mono text-meta @mid:block">
            {splitRows(rows).map((r, k) =>
              r.fold ? (
                <Fold key={k} count={r.fold.count} onOpen={() => unfold(r.fold!.from)} />
              ) : (
                <div key={k} className="grid grid-cols-2">
                  <Half op={r.left} segs={r.ls} />
                  <Half right op={r.right} segs={r.rs} />
                </div>
              ),
            )}
          </div>
        </>
      )}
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
function Half({ op, segs, right }: { op?: Op; segs: Seg[]; right?: boolean }) {
  if (!op) return <div className="bg-fill" />
  return <Line single a={right ? op.b : op.a} mark={MARK[op.kind]} segs={segs} />
}
function Fold({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <div className="flex h-row-sm items-center pl-16">
      <Button variant="ghost" size="sm" className="font-sans" onClick={onOpen}>
        {count} unchanged line{count === 1 ? '' : 's'}
      </Button>
    </div>
  )
}
