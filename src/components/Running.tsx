// Running: one grid. Rows are the PRs and tickets at work (grouped: working, side missions, holding a worktree), columns
// are the worktrees on every machine (grouped by machine), and a cell is lit where a row holds a worktree. Headers stay
// put while it scrolls both ways; rows keep their order and height on every refresh, so nothing jumps. A row's side
// missions (what its agent left running: an eval, a build) open under the grid. The server's /running says it all.
import { useState } from 'react'
import type { Slot } from '../../server/pool.ts'
import { useApi } from '../query.ts'
import { ago } from '../time.ts'
import { List, useBackground } from './Background.tsx'
import { Tip } from '../thread/Circuit.tsx'

type Run = { key: string; kind: 'pr' | 'exec'; id: string; label: string; state: string; since?: string; machine?: string; tasks: number; ended: number }
type Held = Slot & { pr?: string; label?: string }
type Row = Run & { group: 'Working' | 'Side missions' | 'Holding a worktree' }
type Toast = (m: string, tone?: 'ok' | 'error') => void
const DOT: Record<string, string> = { running: 'bg-run animate-pulse', queued: 'bg-surface-1 ring-2 ring-run', done: 'bg-fg-4' }
const GROUPS = ['Working', 'Side missions', 'Holding a worktree'] as const
const colName = (x: Held) => x.adhoc ? x.path.split('/').pop()!.slice(0, 14) : `wt${x.slot}`

function Missions({ r, toast }: { r: Run; toast: Toast }) {
  const base = r.kind === 'pr' ? `/prs/${encodeURIComponent(r.id)}` : `/exec/${r.key.slice(5)}`
  const v = useBackground(base, r.tasks + r.ended, r.state === 'running')
  return v ? <List v={v} base={base} toast={toast} /> : <p className="text-meta text-fg-3">Reading…</p>
}

export function Running({ onOpenPr, onOpenTicket, toast }: { onOpenPr: (id: string) => void; onOpenTicket: (id: string) => void; toast: Toast }) {
  const d = useApi<{ runs: Run[]; slots: Held[] }>('/running', { refetchInterval: 10_000 }).data
  const [picked, setPicked] = useState<string>()
  const runs = d?.runs ?? []
  // columns: machine, then repository, then slot; the pool's first, an agent's own worktrees after
  const slots = [...(d?.slots ?? [])].sort((a, b) => a.machine.localeCompare(b.machine) || Number(!!a.adhoc) - Number(!!b.adhoc) || a.repo.localeCompare(b.repo) || a.slot - b.slot || a.path.localeCompare(b.path))
  const machines = [...new Set(slots.map((x) => x.machine))]
  // rows: the runs, and the PRs a worktree sits on with no run; each group in a fixed order (by key), so a refresh never reorders
  const rows: Row[] = runs.map((r) => ({ ...r, group: r.state !== 'done' ? 'Working' as const : 'Side missions' as const }))
  for (const x of slots) if (x.pr && !rows.some((r) => r.kind === 'pr' && r.id === x.pr)) rows.push({ key: x.pr, kind: 'pr', id: x.pr, label: x.label ?? x.pr, state: 'done', tasks: 0, ended: 0, group: 'Holding a worktree' })
  rows.sort((a, b) => a.key.localeCompare(b.key))
  const open = (r: Run) => (r.kind === 'pr' ? onOpenPr(r.id) : onOpenTicket(r.id))
  const sel = rows.find((r) => r.key === picked)
  const span = slots.length + 2
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-4 pb-4 pt-6 md:px-8">
      <header className="shrink-0">
        <h1 className="text-title font-semibold text-fg-1">Running</h1>
        <p className="text-meta text-fg-3">{rows.filter((r) => r.group === 'Working').length} at work · {runs.reduce((n, r) => n + r.tasks, 0)} side missions running · {slots.filter((x) => x.busy).length}/{slots.length} worktrees in use</p>
      </header>
      <div className="card min-h-0 flex-1 overflow-auto">
        <table className="border-separate border-spacing-0 text-meta">
          <thead>
            {/* the machines over their worktrees; both header rows stay at the top, the first column at the left */}
            <tr className="h-7">
              <th rowSpan={2} className="sticky left-0 top-0 z-30 min-w-80 max-w-[28rem] border-b border-r border-line bg-surface-1 px-3.5 text-left align-bottom font-normal"><span className="label pb-2 text-fg-3">PR or ticket</span></th>
              <th rowSpan={2} className="sticky top-0 z-20 border-b border-line bg-surface-1 px-3 text-left align-bottom font-normal"><span className="label pb-2 text-fg-3">State</span></th>
              {machines.map((m) => { const n = slots.filter((x) => x.machine === m); return (
                <th key={m} colSpan={n.length} className="sticky top-0 z-20 h-7 border-b border-l border-line bg-surface-1 px-2 text-left font-medium whitespace-nowrap text-fg-2">{m} <span className="font-normal text-fg-4">{n.filter((x) => x.busy).length}/{n.length}</span></th>
              ) })}
            </tr>
            <tr>
              {slots.map((x, i) => (
                <th key={x.path} title={`${x.path} · ${x.repo}`} className={`sticky top-7 z-20 h-24 w-7 min-w-7 border-b border-line bg-surface-1 p-0 align-bottom font-normal ${i === 0 || slots[i - 1].machine !== x.machine ? 'border-l' : ''}`}>
                  <span className={`mx-auto block pb-1.5 font-mono text-micro [writing-mode:vertical-rl] rotate-180 ${x.busy ? 'text-run-text' : 'text-fg-4'}`}>{colName(x)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GROUPS.map((g) => { const rs = rows.filter((r) => r.group === g); return rs.length === 0 ? null : [
              <tr key={g} className="h-7">
                <th colSpan={span} className="border-b border-line bg-surface-2 px-0 text-left font-normal"><span className="label sticky left-0 inline-block px-3.5 text-fg-3">{g} <span className="tabular-nums text-fg-4">{rs.length}</span></span></th>
              </tr>,
              ...rs.map((r) => (
                <tr key={r.key} className={`group h-8 ${picked === r.key ? 'bg-accent/8' : ''}`}>
                  <td className="sticky left-0 z-10 min-w-80 max-w-[28rem] border-b border-r border-line bg-surface-1 px-3.5">
                    <span className="flex items-center gap-2">
                      <span className={`size-2 shrink-0 rounded-full ${DOT[r.state] ?? DOT.done}`} />
                      <button onClick={() => open(r)} title={r.label} className="btn-ghost min-w-0 flex-1 justify-start truncate p-0 text-left font-normal text-fg-1">{r.label}</button>
                    </span>
                  </td>
                  <td className="border-b border-line px-3 whitespace-nowrap text-micro text-fg-3">
                    {r.tasks + r.ended > 0
                      ? <button onClick={() => setPicked(picked === r.key ? undefined : r.key)} aria-expanded={picked === r.key} className={`btn-ghost btn-sm whitespace-nowrap ${r.tasks ? 'text-ok-text' : 'text-wait-text'}`}>{r.tasks ? `${r.tasks} running` : `${r.ended} ended`}</button>
                      : <span>{r.group === 'Holding a worktree' ? 'idle' : r.state}{r.since ? ` · ${ago(r.since)}` : ''}</span>}
                  </td>
                  {slots.map((x, i) => { const on = r.kind === 'pr' && x.pr === r.id; return (
                    <td key={x.path} className={`border-b border-line p-0 text-center ${i === 0 || slots[i - 1].machine !== x.machine ? 'border-l' : ''}`}>
                      {on ? <Tip card={<><span className="block font-medium text-fg-1">{colName(x)} · {x.machine}</span><span className="block text-fg-3">{x.busy ? `in use${x.since ? ` · ${ago(x.since)}` : ''}` : `free, last on this PR${x.since ? ` · idle ${ago(x.since)}` : ''}`}</span><span className="block break-all font-mono text-micro text-fg-4">{x.path}</span></>}>
                        <span className={`mx-auto block size-3.5 rounded-xs ${x.busy ? 'bg-run' : 'bg-fill ring-1 ring-accent/40'}`} />
                      </Tip> : null}
                    </td>
                  ) })}
                </tr>
              )),
            ] })}
            {rows.length === 0 && <tr><td colSpan={span} className="px-3.5 py-6 text-fg-3">Nothing is running, and no worktree is held.</td></tr>}
          </tbody>
        </table>
      </div>
      {sel && <section className="card max-h-[40vh] shrink-0 overflow-auto p-3.5">
        <p className="mb-2 flex items-center gap-2 text-meta font-medium text-fg-1"><span className="min-w-0 flex-1 truncate">{sel.label}</span><button onClick={() => setPicked(undefined)} className="btn-ghost btn-sm">Close</button></p>
        <Missions key={sel.key} r={sel} toast={toast} />
      </section>}
    </main>
  )
}
