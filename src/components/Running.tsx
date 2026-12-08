// Running: what works now, and where. Machines across the top, each a strip of its worktrees as a heatmap (a cell's
// shade says how recently it was used); below, the runs in groups (working, side missions, holding a worktree), each
// row its own heat strip lit where it holds a worktree. Pointing at a run's state, or at a cell it holds, opens its
// terminal: the last lines of what it runs in the background, live while it's open. Rows keep their order and height
// on every refresh, so nothing jumps; they rise in once, when the page opens. The server's /running says it all.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Eye, FolderGit2, Layers, Server, TerminalSquare, Zap } from 'lucide-react'
import type { Slot } from '../../server/pool.ts'
import type { BgTask } from '../../server/background.ts'
import { useApi } from '../query.ts'
import { ago } from '../time.ts'
import { api } from '../lib.ts'
import { List, useBackground } from './Background.tsx'

type Run = { key: string; kind: 'pr' | 'exec'; id: string; label: string; state: string; since?: string; machine?: string; tasks: number; ended: number; watches?: { check: string; then: string; until: string; run?: string }[] }
type Held = Slot & { pr?: string; label?: string; run?: string }
type Row = Run & { group: Group }
type Group = typeof GROUPS[number]
type Toast = (m: string, tone?: 'ok' | 'error') => void
type Task = BgTask & { alive: boolean; cpu: number; mb: number; tail?: string }
const GROUPS = ['Working', 'Side missions', 'Holding a worktree'] as const
const GROUP_ICON = { Working: Zap, 'Side missions': Layers, 'Holding a worktree': FolderGit2 }
const colName = (x: Held) => x.path.split('/').pop() ?? x.path
const baseOf = (r: Run) => (r.kind === 'pr' ? `/prs/${encodeURIComponent(r.id)}` : `/exec/${r.key.slice(5)}`)
const MIN = 60_000

/** A worktree's heat: in use burns (and breathes, when it's this row's), a free one cools with the time since it was
 *  last used, one never used is cold. */
function heat(x: Held, held: boolean): string {
  if (x.busy) return held ? 'bg-run animate-[heat_2.4s_var(--ease-inout)_infinite]' : 'bg-run/80'
  const idle = x.since ? Date.now() - Date.parse(x.since) : Infinity
  const shade = idle < 10 * MIN ? 'bg-run/50' : idle < 60 * MIN ? 'bg-run/30' : idle < 24 * 60 * MIN ? 'bg-run/15' : 'bg-fill-strong'
  return held ? `${shade} ring-1 ring-run/50` : shade
}

/**
 * A terminal on hover: the run's background work, the last lines each printed, read every few seconds while it's open.
 * It opens after a short pause (so passing over doesn't flash it) and stays while the pointer is on it.
 */
function Terminal({ r, children }: { r: Run; children: ReactNode }) {
  const id = 'term' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const pop = useRef<HTMLDivElement>(null), timer = useRef<number>(undefined)
  const [open, setOpen] = useState(false)
  const [tasks, setTasks] = useState<Task[]>()
  useEffect(() => {
    if (!open) return
    let on = true
    const get = () => api(`${baseOf(r)}/background`).then((v: { tasks: Task[] }) => on && setTasks(v.tasks), () => on && setTasks([]))
    void get()
    const t = setInterval(get, 3000)
    return () => { on = false; clearInterval(t) }
  }, [open, r.key])
  const show = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => { try { pop.current?.showPopover() } catch { /* shown */ } setOpen(true) }, 140) }
  const hide = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => { try { pop.current?.hidePopover() } catch { /* gone */ } setOpen(false) }, 180) }
  const list = (tasks ?? []).filter((t) => !t.parent).sort((a, b) => Number(b.alive) - Number(a.alive) || b.at.localeCompare(a.at)).slice(0, 3)
  return (
    <span onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} style={{ anchorName: `--${id}` } as CSSProperties} className="inline-flex">
      {children}
      <div ref={pop} popover="manual" onMouseEnter={show} onMouseLeave={hide}
           style={{ positionAnchor: `--${id}`, positionArea: 'bottom span-right', positionTryFallbacks: 'flip-block, flip-inline', inset: 'auto' } as CSSProperties}
           className="m-0 mt-2 w-[min(560px,80vw)] overflow-hidden rounded-card border-0 bg-surface-2 p-0 text-left shadow-e3 animate-[rise-in_220ms_var(--ease-out)]">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <TerminalSquare className="size-3.5 text-run-text" />
          <span className="min-w-0 flex-1 truncate text-meta font-medium text-fg-1">{r.label}</span>
          {r.machine && <span className="shrink-0 text-micro text-fg-4">{r.machine}</span>}
        </div>
        {tasks === undefined ? <p className="px-3 py-4 text-meta text-fg-3">Reading…</p>
          : !list.length ? <p className="px-3 py-4 text-meta text-fg-3">Nothing in the background: no terminal to show.</p>
          : list.map((t) => <TaskTail key={t.id} t={t} />)}
      </div>
    </span>
  )
}
function TaskTail({ t }: { t: Task }) {
  const ref = useRef<HTMLPreElement>(null)
  // eslint-disable-next-line no-control-regex
  const lines = (t.tail ?? '').replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split('\n').slice(-14).join('\n')
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }) }, [lines])
  return (
    <div className="border-b border-line last:border-0">
      <p className="flex items-center gap-2 px-3 pt-2 text-micro">
        <span className={`size-1.5 shrink-0 rounded-full ${t.alive ? 'animate-pulse bg-ok' : 'bg-fg-4'}`} />
        <code className="min-w-0 flex-1 truncate font-mono text-fg-2" title={t.cmd}>{t.cmd}</code>
        <span className="shrink-0 tabular-nums text-fg-4">{t.alive ? `${t.cpu}% · ${t.mb} MB` : t.endedAt ? `ended ${ago(t.endedAt)}` : 'ended'}</span>
      </p>
      <pre ref={ref} className="mx-3 mb-2.5 mt-1.5 max-h-44 overflow-auto rounded-ctl bg-fill/70 px-2.5 py-2 font-mono text-micro leading-relaxed whitespace-pre-wrap break-all text-fg-2">{lines || (t.kind === 'agent' ? t.summary ?? 'A helper: its words are on its run.' : 'Nothing printed yet.')}</pre>
    </div>
  )
}

function Missions({ r, toast }: { r: Run; toast: Toast }) {
  const base = baseOf(r)
  const v = useBackground(base, r.tasks + r.ended, r.state === 'running')
  return v ? <List v={v} base={base} toast={toast} /> : <p className="text-meta text-fg-3">Reading…</p>
}

/** One number up top: a small tile with its icon, tinted while it isn't zero. */
const Stat = ({ icon: I, n, of, label }: { icon: typeof Zap; n: number; of?: number; label: string }) => (
  <span className="flex min-w-36 items-center gap-2.5 rounded-ctl bg-surface-1 px-3 py-2 shadow-e1">
    <span className={`flex size-7 items-center justify-center rounded-ctl transition-colors duration-300 ${n ? 'bg-run/15 text-run-text' : 'bg-fill text-fg-3'}`}><I className="size-3.5" /></span>
    <span className="min-w-0">
      <span className="block text-reading font-semibold tabular-nums leading-tight text-fg-1">{n}{of !== undefined && <span className="text-meta font-normal text-fg-4">/{of}</span>}</span>
      <span className="block text-micro text-fg-3">{label}</span>
    </span>
  </span>
)

export function Running({ onOpenPr, onOpenTicket, toast }: { onOpenPr: (id: string) => void; onOpenTicket: (id: string) => void; toast: Toast }) {
  const q = useApi<{ runs: Run[]; slots: Held[]; jobs?: { on: string; hosts: { name: string; up: boolean; here: boolean }[] } }>('/running', { refetchInterval: 10_000 }), d = q.data
  const jobsOn = (h: { name: string; here: boolean }) => api('/settings', { jobMachine: h.here ? '' : h.name }).then(() => { toast(`Jobs run on ${h.name} from now on`); void q.refetch() }, (e: Error) => toast(e.message, 'error'))
  const [picked, setPicked] = useState<string>()
  const [hov, setHov] = useState<{ r?: string; c?: number }>({}) // the cell under the pointer: its column lights up
  // the page's first draw rises in, row by row; a refresh after that draws nothing new
  const [entered, setEntered] = useState(false)
  useEffect(() => { if (d && !entered) { const t = setTimeout(() => setEntered(true), 900); return () => clearTimeout(t) } }, [d, entered])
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
  // worktrees are numbered per machine (1, 2, …); the name is the tooltip's
  const num = slots.map((x, i) => slots.slice(0, i + 1).filter((y) => y.machine === x.machine).length)
  const holds = (r: Row, x: Held) => (x.run ? x.run === r.key : r.kind === 'pr' && x.pr === r.id)
  const rise = (i: number): CSSProperties | undefined => entered ? undefined : { animation: `rise-in 420ms var(--ease-out) ${Math.min(i, 16) * 28}ms both` }
  let at = machines.length
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 px-4 pb-4 pt-6 md:px-8">
      <header className="shrink-0 space-y-3">
        <h1 className="text-title font-semibold text-fg-1">Running</h1>
        <div className="flex flex-wrap gap-2">
          <Stat icon={Zap} n={rows.filter((r) => r.group === 'Working').length} label="at work" />
          <Stat icon={Layers} n={runs.reduce((n, r) => n + r.tasks, 0)} label="side missions running" />
          <Stat icon={Eye} n={runs.reduce((n, r) => n + (r.watches?.length ?? 0), 0)} label="watching" />
          <Stat icon={FolderGit2} n={slots.filter((x) => x.busy).length} of={slots.length} label="worktrees in use" />
          {/* where jobs (evals, long suites agents hand over) run: the machine on your VPN */}
          {d?.jobs && d.jobs.hosts.length > 1 && (
            <span className="flex items-center gap-2 rounded-ctl bg-surface-1 px-3 py-2 shadow-e1">
              <span className="text-micro text-fg-3">Jobs run on<span className="block text-fg-4">the one on your VPN</span></span>
              <span className="flex flex-wrap gap-1">
                {d.jobs.hosts.map((h) => { const on = d.jobs!.on === h.name; return (
                  <button key={h.name} onClick={() => !on && jobsOn(h)} disabled={!h.up && !on} aria-pressed={on} title={h.up ? (on ? `Jobs run on ${h.name}` : `Run jobs on ${h.name}`) : `${h.name} doesn't answer`}
                          className={`btn-ghost btn-sm inline-flex items-center gap-1.5 transition-colors duration-200 ${on ? 'bg-run/15 font-semibold text-run-text' : ''}`}>
                    <span className={`size-1.5 rounded-full ${h.up ? 'bg-ok' : 'bg-fg-4'}`} />{h.name}
                  </button>
                ) })}
              </span>
            </span>
          )}
        </div>
      </header>

      {/* each machine: its worktrees as one heat strip, the busy ones burning */}
      {machines.length > 0 && (
        <section className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2">
          {machines.map((m, mi) => { const n = slots.map((x, c) => ({ x, c })).filter(({ x }) => x.machine === m), b = n.filter(({ x }) => x.busy).length; return (
            <div key={m} style={rise(mi)} className="card p-3">
              <p className="mb-2 flex items-center gap-2 text-meta">
                <Server className="size-3.5 text-fg-3" /><span className="font-medium text-fg-1">{m}</span>
                <span className="ml-auto tabular-nums text-fg-3">{b}<span className="text-fg-4">/{n.length}</span></span>
              </p>
              <div className="flex flex-wrap gap-[3px]">
                {n.map(({ x, c }) => (
                  <span key={x.path} onMouseEnter={() => setHov({ c })} onMouseLeave={() => setHov({})} title={`${m} · worktree ${num[c]} · ${colName(x)}${x.busy ? ' · in use' : x.since ? ` · idle ${ago(x.since)}` : ''}${x.label ? `\n${x.label}` : ''}`}
                        className={`block size-3.5 rounded-xs transition-[transform,background-color] duration-200 ease-out ${heat(x, false)} ${hov.c === c ? 'scale-125 ring-1 ring-accent' : ''}`} />
                ))}
              </div>
              <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-fill"><div className="h-full rounded-full bg-run transition-[width] duration-700 ease-out" style={{ width: `${n.length ? (b / n.length) * 100 : 0}%` }} /></div>
            </div>
          ) })}
        </section>
      )}

      <div className="card min-h-0 flex-1 overflow-auto p-1.5" onMouseLeave={() => setHov({})}>
        {rows.length === 0 && <p className="px-3.5 py-10 text-center text-meta text-fg-3">Nothing is running, and no worktree is held.</p>}
        {GROUPS.map((g) => { const rs = rows.filter((r) => r.group === g); if (!rs.length) return null; const GI = GROUP_ICON[g]; return (
          <section key={g} className="mb-1 last:mb-0">
            <h2 className="sticky top-0 z-10 flex items-center gap-2 bg-surface-1/90 px-2.5 py-2 backdrop-blur-sm">
              <GI className="size-3.5 text-fg-4" /><span className="label text-fg-3">{g}</span><span className="text-micro tabular-nums text-fg-4">{rs.length}</span>
            </h2>
            {rs.map((r) => { const n = at++; return (
              <div key={r.key} style={rise(n)} onMouseEnter={() => setHov((h) => ({ ...h, r: r.key }))}
                   className={`grid grid-cols-[minmax(14rem,24rem)_9.5rem_1fr] items-center gap-3 rounded-ctl px-2.5 py-1.5 transition-colors duration-150 ${picked === r.key ? 'bg-accent/10' : hov.r === r.key ? 'bg-hover' : ''}`}>
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="relative flex size-2 shrink-0">
                    {r.state === 'running' && <span className="absolute inset-0 animate-ping rounded-full bg-run/60" />}
                    <span className={`relative size-2 rounded-full ${r.state === 'running' ? 'bg-run' : r.state === 'queued' ? 'bg-surface-1 ring-2 ring-run' : r.tasks ? 'bg-ok' : 'bg-fg-4'}`} />
                  </span>
                  <button onClick={() => open(r)} title={r.label} className="btn-ghost min-w-0 flex-1 justify-start truncate px-1 py-0.5 text-left font-normal text-fg-1">{r.label}</button>
                </span>
                <span className="min-w-0">
                  {r.tasks + r.ended > 0 ? (
                    <Terminal r={r}>
                      <button onClick={() => setPicked(picked === r.key ? undefined : r.key)} aria-expanded={picked === r.key}
                              className={`btn-ghost btn-sm inline-flex items-center gap-1.5 whitespace-nowrap ${r.tasks ? 'text-ok-text' : 'text-wait-text'}`}>
                        <TerminalSquare className="size-3.5" />{r.tasks ? `${r.tasks} running` : `${r.ended} ended`}
                      </button>
                    </Terminal>
                  ) : r.watches?.length && r.state === 'done' ? (
                    // a watch or a job it left: Concierge checks it and wakes the agent when it holds (watch.ts)
                    <span title={r.watches.map((w) => `${w.run ? `runs: ${w.run}` : w.check}\nthen: ${w.then}\nuntil ${w.until.slice(0, 16).replace('T', ' ')} UTC`).join('\n\n')} className="flex items-center gap-1.5 truncate px-2 text-micro text-run-text">
                      <Eye className="size-3.5 shrink-0" /><span className="truncate">{r.watches[0].run ? `running: ${r.watches[0].run}` : `watching: ${r.watches[0].then}`}{r.watches.length > 1 ? ` +${r.watches.length - 1}` : ''}</span>
                    </span>
                  ) : r.state === 'running' ? (
                    <Terminal r={r}><span className="inline-flex items-center gap-1.5 px-2 text-micro text-run-text"><TerminalSquare className="size-3.5" />working{r.since ? ` · ${ago(r.since)}` : ''}</span></Terminal>
                  ) : <span className="px-2 text-micro text-fg-4">{r.group === 'Holding a worktree' ? 'idle' : r.state}{r.since ? ` · ${ago(r.since)}` : ''}</span>}
                </span>
                {/* its heat strip: every worktree, lit where this run holds one; machines set apart by a small gap */}
                <span className="flex min-w-0 flex-wrap items-center gap-[3px] overflow-hidden">
                  {slots.map((x, c) => { const on = holds(r, x); const cell = (
                    <span onMouseEnter={() => setHov({ r: r.key, c })} title={on ? undefined : `${x.machine} · worktree ${num[c]} · ${colName(x)}`}
                          className={`block size-3 rounded-xs transition-[transform,background-color,opacity] duration-200 ease-out ${on ? heat(x, true) : 'bg-fill'} ${hov.c === c ? 'scale-125' : ''} ${hov.c !== undefined && hov.c !== c && !on ? 'opacity-50' : ''}`} />
                  ); return (
                    <span key={x.path} className={c > 0 && slots[c - 1].machine !== x.machine ? 'ml-2 inline-flex' : 'inline-flex'}>{on ? <Terminal r={r}>{cell}</Terminal> : cell}</span>
                  ) })}
                </span>
              </div>
            ) })}
          </section>
        ) })}
      </div>

      <p className="flex shrink-0 items-center gap-1.5 text-micro text-fg-4">
        cold<span className="size-2.5 rounded-xs bg-fill-strong" /><span className="size-2.5 rounded-xs bg-run/15" /><span className="size-2.5 rounded-xs bg-run/30" /><span className="size-2.5 rounded-xs bg-run/50" /><span className="size-2.5 rounded-xs bg-run" />in use
        <span className="ml-2">the shade: how recently a worktree was used · point at a run to see its terminal</span>
      </p>
      {sel && <section className="card max-h-[40vh] shrink-0 animate-[rise-in_260ms_var(--ease-out)] overflow-auto p-3.5">
        <p className="mb-2 flex items-center gap-2 text-meta font-medium text-fg-1"><span className="min-w-0 flex-1 truncate">{sel.label}</span><button onClick={() => setPicked(undefined)} className="btn-ghost btn-sm">Close</button></p>
        <Missions key={sel.key} r={sel} toast={toast} />
      </section>}
    </main>
  )
}
