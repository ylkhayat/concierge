// Running: every agent at work or queued, what each left running in the background (its side missions: an eval, a
// build, a watcher) and whether that still runs, and which worktree each holds on which machine. One place to see
// what is going on across PRs and tickets; the server's /running says it all (index.ts).
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { Slot } from '../../server/pool.ts'
import { useApi } from '../query.ts'
import { ago } from '../time.ts'
import { List, useBackground } from './Background.tsx'

type Run = { key: string; kind: 'pr' | 'exec'; id: string; label: string; state: string; since?: string; machine?: string; tasks: number; ended: number }
type Held = Slot & { pr?: string; label?: string }
const short = (m?: string) => m?.split(/[\s-]/)[0] ?? ''
const DOT: Record<string, string> = { running: 'bg-run animate-pulse', queued: 'bg-surface-1 ring-2 ring-run', done: 'bg-fg-4' }

function Row({ r, slots, open, toast }: { r: Run; slots: Held[]; open: (r: Run) => void; toast: (m: string, tone?: 'ok' | 'error') => void }) {
  const [shown, setShown] = useState(false)
  const base = r.kind === 'pr' ? `/prs/${encodeURIComponent(r.id)}` : `/exec/${r.key.slice(5)}`
  const v = useBackground(base, shown ? r.tasks + r.ended : 0, shown && r.state === 'running')
  const wt = slots.filter((x) => x.busy && r.kind === 'pr' && x.pr === r.id)
  const side = r.tasks + r.ended > 0
  return (
    <li className="border-b border-line last:border-0">
      <div className="flex items-center gap-2.5 px-3.5 py-2 text-meta">
        <span className={`size-2 shrink-0 rounded-full ${DOT[r.state] ?? DOT.done}`} />
        <button onClick={() => open(r)} className="btn-ghost min-w-0 flex-1 justify-start truncate p-0 text-left font-medium text-fg-1">{r.label}</button>
        {wt.map((x) => <span key={`${x.machine}${x.slot}`} className="shrink-0 font-mono text-micro text-run-text" title={x.path}>wt{x.slot}·{short(x.machine)}</span>)}
        {!wt.length && r.machine && <span className="shrink-0 text-micro text-fg-4">{short(r.machine)}</span>}
        <span className="w-24 shrink-0 text-right text-micro text-fg-3">{r.state === 'done' ? 'agent ended' : r.state}{r.since ? ` · ${ago(r.since)}` : ''}</span>
        {side ? (
          <button onClick={() => setShown(!shown)} aria-expanded={shown} className={`btn-ghost btn-sm shrink-0 gap-1 ${r.tasks ? 'text-ok-text' : 'text-wait-text'}`}>
            {r.tasks ? `${r.tasks} running` : ''}{r.tasks && r.ended ? ' · ' : ''}{r.ended ? `${r.ended} ended` : ''}
            <ChevronRight className={`size-3.5 transition-transform ${shown ? 'rotate-90' : ''}`} />
          </button>
        ) : <span className="w-20 shrink-0" />}
      </div>
      {shown && <div className="px-3.5 pb-3">{v ? <List v={v} base={base} toast={toast} /> : <p className="text-meta text-fg-3">Reading…</p>}</div>}
    </li>
  )
}

export function Running({ onOpenPr, onOpenTicket, toast }: { onOpenPr: (id: string) => void; onOpenTicket: (id: string) => void; toast: (m: string, tone?: 'ok' | 'error') => void }) {
  const d = useApi<{ runs: Run[]; slots: Held[] }>('/running', { refetchInterval: 10_000 }).data
  const runs = d?.runs ?? [], slots = d?.slots ?? []
  const open = (r: Run) => (r.kind === 'pr' ? onOpenPr(r.id) : onOpenTicket(r.id))
  const machines = [...new Set(slots.map((x) => x.machine))]
  const working = runs.filter((r) => r.state !== 'done'), left = runs.filter((r) => r.state === 'done')
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header>
        <h1 className="text-title font-semibold text-fg-1">Running</h1>
        <p className="text-meta text-fg-3">{working.length} agent{working.length === 1 ? '' : 's'} at work · {runs.reduce((n, r) => n + r.tasks, 0)} side missions running · {slots.filter((x) => x.busy).length}/{slots.length} worktrees in use</p>
      </header>
      <section className="space-y-2">
        <h2 className="label text-fg-3">Agents</h2>
        {working.length ? <ul className="card">{working.map((r) => <Row key={r.key} r={r} slots={slots} open={open} toast={toast} />)}</ul>
          : <p className="text-meta text-fg-3">No agent is working right now.</p>}
      </section>
      {left.length > 0 && <section className="space-y-2">
        <h2 className="label text-fg-3">Side missions</h2>
        <p className="text-meta text-fg-3">The agent ended, and what it started still runs, or ended with nobody reading it yet. A PR's agent is told once its commands end.</p>
        <ul className="card">{left.map((r) => <Row key={r.key} r={r} slots={slots} open={open} toast={toast} />)}</ul>
      </section>}
      {slots.length > 0 && <section className="space-y-2">
        <h2 className="label text-fg-3">Worktrees</h2>
        <div className="card divide-y divide-line">
          {machines.map((m) => (
            <div key={m} className="px-3.5 py-2.5">
              <p className="mb-1.5 text-meta font-medium text-fg-2">{m} <span className="font-normal text-fg-4">{slots.filter((x) => x.machine === m && x.busy).length}/{slots.filter((x) => x.machine === m).length} in use</span></p>
              <ul className="space-y-1">
                {slots.filter((x) => x.machine === m).map((x) => (
                  <li key={x.path} className="flex items-center gap-2.5 text-meta">
                    <span className={`size-2.5 shrink-0 rounded-xs ${x.busy ? 'bg-run' : 'bg-fill ring-1 ring-line'}`} />
                    <span className="w-28 shrink-0 truncate font-mono text-micro text-fg-3" title={x.path}>{x.adhoc ? x.path.split('/').pop() : `wt${x.slot}`} · {x.repo.split('/').pop()}</span>
                    {x.pr ? <button onClick={() => onOpenPr(x.pr!)} className="btn-ghost min-w-0 flex-1 justify-start truncate p-0 text-left text-fg-2">{(x.for?.length ?? 0) > 1 ? `a Publish of ${x.for!.length} PRs` : x.label}</button>
                      : <span className="min-w-0 flex-1 truncate text-fg-3">{x.busy ? x.ref?.replace(/^origin\//, '') ?? 'in use' : 'free'}</span>}
                    <span className="shrink-0 text-micro text-fg-4">{x.since ? `${x.busy ? '' : 'idle '}${ago(x.since)}` : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>}
    </div>
  )
}
