// The stack as a circuit: one line per PR, bottom first as the stack table lists them, wired to the one it is built on.
// Everything here is the server's pipeline (server/pipeline.ts) as it is now: each node's lane, the wire the next land
// runs along (from the base to its tip), fixes waiting on side branches, and where the land stops. Three or more PRs in
// a row with nothing to show fold into one line. It redraws on every change the server sends.
import { useState } from 'react'
import type { Lane } from '../../server/pipeline.ts'
import type { PrView } from '../lib.ts'
import { plain } from '../components/StackNav.tsx'

const LANE: Record<Lane, { label: string; dot: string; text: string }> = {
  busy: { label: 'working', dot: 'bg-run animate-pulse', text: 'text-run-text' },
  landing: { label: 'landing', dot: 'bg-run animate-pulse ring-2 ring-run/30', text: 'text-run-text' },
  todo: { label: 'next', dot: 'bg-surface-1 ring-2 ring-run', text: 'text-run-text' },
  yours: { label: 'yours', dot: 'bg-wait', text: 'text-wait-text' },
  ready: { label: 'ready', dot: 'bg-accent', text: 'text-accent-text' },
  done: { label: 'done', dot: 'bg-ok', text: 'text-fg-4' },
}
// a land, per PR: where it is in it (actions.ts rebaseChain's phases)
const PHASE: Record<string, { label: string; text: string }> = {
  queued: { label: 'queued', text: 'text-fg-3' }, rebasing: { label: 'rebasing…', text: 'text-run-text' }, resolving: { label: 'resolving conflict…', text: 'text-wait-text' },
  rebased: { label: 'rebased', text: 'text-ok-text' }, unchanged: { label: 'up to date', text: 'text-fg-3' }, pushing: { label: 'pushing…', text: 'text-run-text' }, landed: { label: 'landed', text: 'text-ok-text' },
}
const STOP: Partial<Record<Lane, string>> = { busy: 'working', landing: 'landing', todo: 'steps to go', yours: 'waits on you' }

export function Circuit({ members, base, onSelect }: { members: PrView[]; base: string; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState<string[]>([])
  const plan = members.find((p) => p.plan)?.plan
  if (!plan) return <p className="p-3 text-meta text-fg-3">The pipeline reads this stack on the next sync.</p>
  const land = new Set(plan.land?.ids ?? []), tip = plan.land?.ids.at(-1), sides = new Set(plan.sides)
  // a land's latest step, so a long one shows it moves (actions.ts track: op.last)
  const lastStep = members.find((p) => p.lane === 'landing' && p.op?.last)?.op?.last
  const num = (id?: string) => members.find((p) => p.id === id)?.number
  // a PR you opened a fold over stays out of folds: one click opens the whole run, not one row of it
  const quiet = (p: PrView) => !open.includes(p.id) && (p.lane ?? 'done') === 'done' && !sides.has(p.id) && p.id !== tip && p.id !== plan.stop?.id
  // rows: a PR, or a fold of 3+ quiet ones in a row (same wire state on both ends, so the fold keeps the circuit honest)
  type Row = { p: PrView; i: number } | { fold: PrView[]; i: number }
  const rows: Row[] = []
  for (let i = 0; i < members.length;) {
    let j = i
    while (j < members.length && quiet(members[j]) && land.has(members[j].id) === land.has(members[i].id)) j++
    if (j - i >= 3) { rows.push({ fold: members.slice(i, j), i }); i = j }
    else { rows.push({ p: members[i], i }); i++ }
  }
  const wire = (on: boolean) => `w-0.5 flex-1 ${on ? 'bg-accent' : 'bg-line'}`
  return (
    <div className="px-3 py-2.5">
      <p className="text-meta text-fg-2">
        {plan.landing.length ? <>Landing <b className="font-medium text-run-text">{plan.landing.length}</b>{lastStep && <span className="text-fg-3"> · {lastStep}</span>}</>
          : plan.land ? <>Land <b className="font-medium text-accent-text">#{num(plan.land.ids[0])}–#{num(tip)}</b> · {plan.land.fixes} carry</>
          : 'Nothing can land yet'}
        {plan.stop && STOP[plan.stop.lane] && !plan.landing.length && <span className="text-fg-3"> · stops at #{num(plan.stop.id)} ({STOP[plan.stop.lane]})</span>}
      </p>
      <ol className="mt-1.5 text-meta">
        <li className="flex h-5 items-center gap-2">
          <span className="flex w-3 justify-center"><span className={`size-1.5 rounded-chip ${plan.land ? 'bg-accent' : 'bg-fg-4'}`} /></span>
          <span className="font-mono text-fg-4">{base}</span>
        </li>
        {rows.map((r) => {
          const lit = land.has(members[r.i].id), last = 'fold' in r ? r.i + r.fold.length >= members.length : r.i + 1 >= members.length
          const next = 'fold' in r ? members[r.i + r.fold.length] : members[r.i + 1]
          const rail = (node: React.ReactNode) => (
            <span className="flex w-3 shrink-0 flex-col items-center">
              <span className={wire(lit)} />{node}<span className={last ? 'flex-1' : wire(!!next && land.has(next.id))} />
            </span>
          )
          if ('fold' in r) return (
            <li key={`f${r.i}`}>
              <button onClick={() => setOpen((o) => [...o, ...r.fold.map((p) => p.id)])} title={r.fold.map((p) => `#${p.number} ${p.title}`).join('\n')} className="flex h-5 w-full items-stretch gap-2 rounded-ctl text-left hover:bg-hover">
                {rail(<span className="my-0.5 h-2 w-1.5 shrink-0 rounded-chip bg-ok/60" />)}
                <span className="flex min-w-0 flex-1 items-center text-fg-4">#{r.fold[0].number}–#{r.fold.at(-1)!.number} · {r.fold.length} done</span>
              </button>
            </li>
          )
          const p = r.p, l = LANE[p.lane ?? 'done']
          return (
            <li key={p.id}>
              <button onClick={() => onSelect(p.id)} title={`${p.title}\n${p.flow.why}`} className="flex h-5 w-full items-stretch gap-2 rounded-ctl text-left hover:bg-hover">
                {rail(<span className={`my-0.5 size-2 shrink-0 rounded-full ${l.dot}`} />)}
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="font-mono text-fg-3">#{p.number}</span>
                  <span className="truncate text-fg-2">{plain(p.title)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 pr-1">
                  {sides.has(p.id) && <span className="size-1.5 rounded-full bg-accent/70" title="Fix commits wait on its side branch: the land puts them on the PR" />}
                  {p.id === tip && !plan.landing.length && <span className="font-medium text-accent-text">tip</span>}
                  <span className={p.lane === 'landing' && PHASE[p.op?.phase ?? ''] ? PHASE[p.op!.phase!].text : l.text}>{p.lane === 'landing' ? PHASE[p.op?.phase ?? '']?.label ?? 'queued' : l.label}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <p className="mt-1.5 flex flex-wrap gap-x-2.5 text-micro text-fg-4">
        {(['busy', 'todo', 'yours', 'ready', 'done'] as const).filter((k) => plan.counts[k]).map((k) => <span key={k} className="inline-flex items-center gap-1"><span className={`size-1.5 rounded-full ${LANE[k].dot.replace(' animate-pulse', '')}`} />{plan.counts[k]} {LANE[k].label}</span>)}
        {plan.sides.length > 0 && <span className="inline-flex items-center gap-1"><span className="size-1.5 rounded-full bg-accent/70" />{plan.sides.length} with fixes waiting</span>}
      </p>
    </div>
  )
}
