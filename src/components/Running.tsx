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

type Run = { key: string; kind: 'pr' | 'exec'; id: string; label: string; state: string; since?: string; machine?: string; tasks: number; ended: number; watches?: { check: string; then: string; until: string; run?: string }[] }
type Held = Slot & { pr?: string; label?: string; run?: string }
type Row = Run & { group: 'Working' | 'Side missions' | 'Holding a worktree' }
type Toast = (m: string, tone?: 'ok' | 'error') => void
const DOT: Record<string, string> = { running: 'bg-run animate-pulse', queued: 'bg-surface-1 ring-2 ring-run', done: 'bg-fg-4' }
const GROUPS = ['Working', 'Side missions', 'Holding a worktree'] as const
const colName = (x: Held) => x.path.split('/').pop() ?? x.path

function Missions({ r, toast }: { r: Run; toast: Toast }) {
  const base = r.kind === 'pr' ? `/prs/${encodeURIComponent(r.id)}` : `/exec/${r.key.slice(5)}`
  const v = useBackground(base, r.tasks + r.ended, r.state === 'running')
  return v ? <List v={v} base={base} toast={toast} /> : <p className="text-meta text-fg-3">Reading…</p>
}

export function Running({ onOpenPr, onOpenTicket, toast }: { onOpenPr: (id: string) => void; onOpenTicket: (id: string) => void; toast: Toast }) {
  const d = useApi<{ runs: Run[]; slots: Held[] }>('/running', { refetchInterval: 10_000 }).data
  const [picked, setPicked] = useState<string>()
  const [hov, setHov] = useState<{ r?: string; c?: number }>({}) // the cell under the pointer: its row and column light up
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
  // worktrees are numbered per machine (1, 2, …); the name is the tooltip's
  const num = slots.map((x, i) => slots.slice(0, i + 1).filter((y) => y.machine === x.machine).length)
  const first = (i: number) => i === 0 || slots[i - 1].machine !== slots[i].machine
  const cross = (r: string | undefined, c: number) => (hov.c === c || (r !== undefined && hov.r === r) ? 'bg-accent/10' : '')
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 px-4 pb-4 pt-6 md:px-8">
      <header className="shrink-0">
        <h1 className="text-title font-semibold text-fg-1">Running</h1>
        <p className="text-meta text-fg-3">{rows.filter((r) => r.group === 'Working').length} at work · {runs.reduce((n, r) => n + r.tasks, 0)} side missions running · {runs.reduce((n, r) => n + (r.watches?.length ?? 0), 0)} watching · {slots.filter((x) => x.busy).length}/{slots.length} worktrees in use</p>
      </header>
      <div className="card min-h-0 flex-1 overflow-auto">
        <table className="border-separate border-spacing-0 text-meta" onMouseLeave={() => setHov({})}>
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
                <th key={x.path} title={`${colName(x)} · ${x.repo}\n${x.path}`} onMouseEnter={() => setHov({ c: i })} className={`sticky top-7 z-20 h-6 min-w-[18px] border-b border-line bg-surface-1 p-0 text-center font-normal tabular-nums ${first(i) ? 'border-l pl-1.5' : ''}`}>
                  <span className={`block rounded-xs font-mono text-micro ${hov.c === i ? 'bg-accent/10 text-fg-1' : x.busy ? 'text-run-text' : 'text-fg-4'}`}>{num[i]}</span>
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
                <tr key={r.key} className={`h-6 ${picked === r.key ? 'bg-accent/8' : ''}`}>
                  <td onMouseEnter={() => setHov({ r: r.key })} className={`sticky left-0 z-10 min-w-80 max-w-[28rem] border-r border-line bg-surface-1 px-3.5 ${hov.r === r.key ? 'shadow-[inset_3px_0_0] shadow-accent' : ''}`}>
                    <span className="flex items-center gap-2">
                      <span className={`size-2 shrink-0 rounded-full ${DOT[r.state] ?? DOT.done}`} />
                      <button onClick={() => open(r)} title={r.label} className="btn-ghost min-w-0 flex-1 justify-start truncate p-0 text-left font-normal text-fg-1">{r.label}</button>
                    </span>
                  </td>
                  <td className={`px-3 whitespace-nowrap text-micro text-fg-3 ${hov.r === r.key ? 'bg-accent/10' : ''}`}>
                    {r.tasks + r.ended > 0
                      ? <button onClick={() => setPicked(picked === r.key ? undefined : r.key)} aria-expanded={picked === r.key} className={`btn-ghost btn-sm whitespace-nowrap ${r.tasks ? 'text-ok-text' : 'text-wait-text'}`}>{r.tasks ? `${r.tasks} running` : `${r.ended} ended`}</button>
                      : r.watches?.length && r.state === 'done'
                        // a watch it left: Concierge checks it and wakes the agent when it holds (watch.ts)
                        ? <span title={r.watches.map((w) => `${w.run ? `runs: ${w.run}` : w.check}\nthen: ${w.then}\nuntil ${w.until.slice(0, 16).replace('T', ' ')} UTC`).join('\n\n')} className="inline-block max-w-64 truncate align-middle text-run-text">{r.watches[0].run ? `running: ${r.watches[0].run}` : `watching: ${r.watches[0].then}`}{r.watches.length > 1 ? ` +${r.watches.length - 1}` : ''}</span>
                        : <span>{r.group === 'Holding a worktree' ? 'idle' : r.state}{r.since ? ` · ${ago(r.since)}` : ''}</span>}
                  </td>
                  {slots.map((x, i) => { const on = x.run ? x.run === r.key : r.kind === 'pr' && x.pr === r.id; return (
                    // a GitHub-style square in every cell: empty, held (free, last on this PR) or in use
                    <td key={x.path} onMouseEnter={() => setHov({ r: r.key, c: i })} title={on ? undefined : `${x.machine} · worktree ${num[i]} · ${colName(x)}`} className={`p-[2px] ${first(i) ? 'border-l border-line pl-1.5' : ''} ${cross(r.key, i)}`}>
                      {on ? <Tip card={<><span className="block font-medium text-fg-1">Worktree {num[i]} · {x.machine}</span><span className="block text-fg-3">{x.busy ? `in use${x.since ? ` · ${ago(x.since)}` : ''}` : `free, last on this PR${x.since ? ` · idle ${ago(x.since)}` : ''}`}</span><span className="block break-all font-mono text-micro text-fg-4">{colName(x)}</span></>}>
                        <span className={`block size-3 rounded-xs ${x.busy ? 'bg-run' : 'bg-run/40'}`} />
                      </Tip> : <span className="block size-3 rounded-xs bg-fill" />}
                    </td>
                  ) })}
                </tr>
              )),
            ] })}
            {rows.length === 0 && <tr><td colSpan={span} className="px-3.5 py-6 text-fg-3">Nothing is running, and no worktree is held.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="flex shrink-0 items-center gap-1.5 text-micro text-fg-4">free<span className="size-2.5 rounded-xs bg-fill" /><span className="size-2.5 rounded-xs bg-run/40" /><span className="size-2.5 rounded-xs bg-run" />in use<span className="ml-2">a lighter square: free now, last on that PR</span></p>
      {sel && <section className="card max-h-[40vh] shrink-0 overflow-auto p-3.5">
        <p className="mb-2 flex items-center gap-2 text-meta font-medium text-fg-1"><span className="min-w-0 flex-1 truncate">{sel.label}</span><button onClick={() => setPicked(undefined)} className="btn-ghost btn-sm">Close</button></p>
        <Missions key={sel.key} r={sel} toast={toast} />
      </section>}
    </main>
  )
}
