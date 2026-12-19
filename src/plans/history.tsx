// The draft's history: a reply's changes as chips under it (Replay, Discard), undo and redo, and the pace the board plays new changes at.
import { Ellipsis, Redo2, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { applyAll } from '../../server/planOps.ts'
import type { Op, Plan } from '../../server/plans.ts'
import { useAct } from '../act.ts'
import { Btn, Button } from '../design/Button.tsx'
import { Tip } from '../design/Tip.tsx'
import { Menu } from '../design/Menu.tsx'
import { api, designNow } from '../lib.ts'
import { useBasic } from '../level.ts'
import { refresh, remember, useApi } from '../query.ts'
import { Spinner } from '../design/Spinner.tsx'
import { openPlan } from './ties.tsx'

/**
 * The draft's changes as the board shows them: what is there when it opens at once, then each new one of the planner's
 * about a third of a second after the last (yours at once). replayFrom(i) plays them again from the i-th.
 */
export function usePaced(ops: Op[] = [], key?: string): [Op[], (i: number) => void] {
  const [n, setN] = useState(ops.length)
  // what the draft holds when a plan opens (or the page loads) is shown at once: only what arrives while you watch is
  // played. Before, the page drew before the plan came, so every change in it (172 of them) played again on each load
  const shown = useRef<string | undefined>(undefined)
  if (key && shown.current !== key) {
    shown.current = key
    if (n !== ops.length) setN(ops.length)
  } // key: the plan, once it is loaded
  useEffect(() => {
    if (n > ops.length) {
      setN(ops.length)
      return
    }
    if (n === ops.length) return
    const t = setTimeout(() => setN(n + 1), ops[n]?.turn ? 320 : 0)
    return () => clearTimeout(t)
  }, [n, ops])
  return [ops.slice(0, n), (i) => i >= 0 && setN(i)]
}

/** The plans this reply split out: each one row in the conversation, with how its own planner is getting on, and the way there. */
function Spun({ spun }: { spun: { id: string; title: string }[] }) {
  return spun.length ? (
    <div className="mt-2 space-y-1">
      {spun.map((x) => (
        <SpunRow key={x.id} id={x.id} title={x.title} />
      ))}
    </div>
  ) : null
}
function SpunRow({ id, title }: { id: string; title: string }) {
  const q = useApi<Plan>(`/plans/${id}`).data
  if (!q) return null // (deleted since)
  const n = q.nodes.length,
    asks = q.asks?.length ?? 0
  return (
    <div className="flex w-full items-center gap-2 rounded-chip bg-fill px-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-medium text-fg-1">New plan · {q.title || title}</span>
        <span className="flex items-center gap-1.5 text-meta text-fg-3">
          {q.busy && <Spinner size="xs" />}
          {q.busy
            ? 'Its planner is shaping it'
            : q.error
              ? 'Its planner stopped: open it to carry on'
              : `${n} item${n === 1 ? '' : 's'} · local only${asks ? ` · ${asks} question${asks === 1 ? '' : 's'} for you` : ' · shaped, ready to refine'}`}
        </span>
      </span>
      <Button variant="outline" size="sm" onClick={() => openPlan(id)}>
        Open
      </Button>
    </div>
  )
}

export function TurnChanges({
  id,
  turn,
  onSelect,
  onReplay,
  narrow,
}: {
  id: string
  turn: string
  onSelect?: (id: string) => void
  onReplay?: (from: number) => void
  /** the new design: no hover to reveal Replay and Discard, so they are in a menu of the reply's own */ narrow?: boolean
}) {
  const nx = designNow() === 'next'
  const basic = useBasic()
  const p = useApi<Plan>(`/plans/${id}`).data
  // Discard writes the draft without this reply's changes; the board shows it at once, and is put back when it failed
  const drop = useAct((rest: Op[]) => api(`/plans/${id}/scenario`, { ops: rest }) as Promise<Plan>, {
    apply: (r) => remember(`/plans/${id}`, r),
    onError: () => refresh(`/plans/${id}`),
  })
  const all = p?.scenario?.ops ?? [],
    ops = all.filter((o) => o.turn === turn)
  const spun = (p?.spun ?? []).filter((x) => x.turn === turn)
  if (!p || (!ops.length && !spun.length)) return null
  if (!ops.length) return <Spun spun={spun} />
  const whatIf = applyAll(p, all)
  const name = (x: string) => whatIf.nodes.find((n) => n.id === x)?.title ?? p.nodes.find((n) => n.id === x)?.title ?? x
  const verb = (o: Op) =>
    o.op === 'add' ? '+' : o.op === 'remove' ? '−' : o.op === 'move' ? (o.cut ? '✂' : '↔') : o.op === 'link' ? '→' : '✎'
  const ids = new Map<string, Op>()
  for (const o of ops) {
    const x = 'id' in o ? o.id : 'to' in o ? o.to : ''
    if (x) ids.set(x, o)
  }
  const discard = () => {
    const rest = all.filter((o) => o.turn !== turn)
    remember(`/plans/${id}`, { ...p, scenario: rest.length ? { ...p.scenario!, ops: rest } : undefined })
    void drop.run(rest)
  }
  const btn = 'rounded-full px-1.5 py-0.5 text-meta text-fg-3 hover:bg-hover'
  return (
    <>
      <Spun spun={spun} />
      <div className={`group/turn mt-2 flex flex-wrap items-center gap-1 ${nx ? 'gap-x-3' : ''}`}>
        {[...ids].slice(0, 12).map(([x, o]) => (
          <Button
            variant="bare"
            key={x}
            onClick={() => onSelect?.(x)}
            tip={o.because?.map((b) => `${b.source}: ${b.text}`).join(' · ') || undefined}
            className={`inline-flex max-w-60 items-center gap-1 text-meta text-fg-1 transition-colors ${nx ? 'rounded-chip px-1 py-0.5 hover:bg-hover' : 'rounded-full bg-fill px-2 py-0.5 hover:bg-fill-strong'}`}
          >
            <span className="font-mono text-fg-3">{verb(o)}</span>
            <span className="truncate">{name(x)}</span>
            {o.because?.length ? <span className="size-1.5 shrink-0 rounded-full bg-fg-3" /> : null}
          </Button>
        ))}
        {ids.size > 12 && <span className="px-1 text-meta text-fg-3">+{ids.size - 12} more</span>}
        {/* what it drafted for Linear itself (a view, a label, a milestone…): made when you apply the draft */}
        {ops
          .filter((o): o is Extract<Op, { op: 'linear-write' }> => o.op === 'linear-write')
          .map((o, i) => (
            <Tip
              key={`w${i}`}
              text={`${o.mutation}${o.target ? ` on ${o.target}` : ''}: made in Linear when you apply the draft`}
              focusable
              className={`inline-flex max-w-65 items-center gap-1 text-meta text-fg-1 ${nx ? 'px-1 py-0.5' : 'rounded-full bg-fill px-2 py-0.5 ring-1 ring-line'}`}
            >
              <span className="font-mono text-fg-3">Linear</span>
              <span className="truncate">{o.why ?? o.mutation}</span>
            </Tip>
          ))}
        {ops.some((o) => o.op === 'prd') && (
          <Tip
            text="The PRD's Product part, rewritten: written when you apply the draft"
            focusable
            className={`inline-flex items-center gap-1 text-meta text-fg-1 ${nx ? 'px-1 py-0.5' : 'rounded-full bg-fill px-2 py-0.5 ring-1 ring-line'}`}
          >
            <span className="font-mono text-fg-3">PRD</span>
            <span className="truncate">Product's part</span>
          </Tip>
        )}
        {!p.busy && !nx && (
          <>
            <Button
              variant="bare"
              onClick={() => onReplay?.(all.findIndex((o) => o.turn === turn))}
              tip="Watch these changes again on the board"
              className={`${btn} hover:text-fg-1`}
            >
              Replay
            </Button>
            <Btn
              variant="bare"
              act={drop}
              onClick={discard}
              tip="Take this reply's changes out of the draft (⌘Z brings them back)"
              className={`${btn} hover:text-fail-text`}
            >
              Discard
            </Btn>
          </>
        )}
        {/* the new design: on hover or focus of the reply; where there is no hover (a narrow window, a touch screen) one menu of its own */}
        {!p.busy &&
          nx &&
          !basic &&
          (narrow ? (
            <Menu
              variant="ghost"
              icon={Ellipsis}
              label="More about this reply"
              side="bottom"
              align="end"
              items={[
                {
                  id: 'replay',
                  label: 'Replay on the board',
                  onSelect: () => onReplay?.(all.findIndex((o) => o.turn === turn)),
                },
                { id: 'discard', label: 'Discard its changes', danger: true, onSelect: discard },
              ]}
            />
          ) : (
            <span className="inline-flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/turn:opacity-100 pointer-coarse:opacity-100">
              <Button
                variant="bare"
                onClick={() => onReplay?.(all.findIndex((o) => o.turn === turn))}
                tip="Watch these changes again on the board"
                className={`${btn} hover:text-fg-1`}
              >
                Replay
              </Button>
              <Btn
                variant="bare"
                act={drop}
                onClick={discard}
                tip="Take this reply's changes out of the draft (⌘Z brings them back)"
                className={`${btn} hover:text-fail-text`}
              >
                Discard
              </Btn>
            </span>
          ))}
      </div>
    </>
  )
}

/** Undo and redo on the board: every edit, scenario move and planner turn is a step; ⌘Z and ⇧⌘Z (or ⌘Y) outside a text box. */
export function History({
  p,
  onBack,
  keysOnly,
}: {
  p: Plan
  onBack: (undo: boolean) => unknown
  /** the new design: undo and redo are in the page's menu; only the keys are kept here */ keysOnly?: boolean
}) {
  const now = useRef({ p, onBack })
  now.current = { p, onBack }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, [contenteditable="true"]')) return
      const k = e.key.toLowerCase(),
        undo = k === 'z' && !e.shiftKey,
        redo = (k === 'z' && e.shiftKey) || k === 'y'
      if (!undo && !redo) return
      e.preventDefault()
      const { p: x } = now.current
      if (!x.busy && !x.creating && (undo ? x.undo : x.redo)) now.current.onBack(undo)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  if (keysOnly) return null
  const off = p.busy || p.creating
  const btn =
    'rounded-ctl p-1.5 text-fg-3 transition-colors hover:bg-hover hover:text-fg-1 disabled:pointer-events-none disabled:opacity-30'
  return (
    <span className="inline-flex items-center">
      <Button
        variant="bare"
        disabled={off || !p.undo}
        onClick={() => onBack(true)}
        tip={`Undo (⌘Z)${p.undo ? ` · ${p.undo} step${p.undo === 1 ? '' : 's'}` : ''}`}
        aria-label="Undo"
        className={btn}
      >
        <Undo2 className="size-4" />
      </Button>
      <Button
        variant="bare"
        disabled={off || !p.redo}
        onClick={() => onBack(false)}
        tip="Redo (⇧⌘Z)"
        aria-label="Redo"
        className={btn}
      >
        <Redo2 className="size-4" />
      </Button>
    </span>
  )
}
