// Agents: every agent at work, and where, as the same list-and-pane shape as the Inbox and Work. Left, one row per run
// (two lines, one height), in sections that hold still while you read them (the Inbox's hold). Right, the selected
// agent in full, or, with none selected, the machines and their worktrees. Under 1020px the list and the pane take
// turns, and the pane has a way back. The words and the order are agentRows.ts's.
import { ArrowLeft, Bot, Check, CircleHelp, CircleX, Clock, Eye, RotateCw, Server, TerminalSquare } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type Activity, useNow } from '../../lib.ts'
import { useFeed } from '../../live.ts'
import { useAct } from '../../act.ts'
import { useApi, useLive } from '../../query.ts'
import { clock, ago } from '../../time.ts'
import { baseOf, TermBlock, type Task } from '../../components/Running.tsx'
import { StopBtn } from '../../components/Background.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Button } from '../../design/Button.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import { Spinner } from '../../design/Spinner.tsx'
import type { Tone } from '../../design/tone.ts'
import { BackLead, BESIDE, LIST_W, PageHead, useBoxWidth, useRowKeys } from '../kit/PageHead.tsx'
import { Calm } from '../inbox/Inbox.tsx'
import { useHeldList } from '../inbox/useHeldList.ts'
import { useInbox } from '../inbox/useInbox.ts'
import { plainClick } from '../inbox/Rows.tsx'
import { pathOf } from '../shell/route.ts'
import {
  arrange, elapsed, feedKeyOf, freeLine, holdsOf, keepVanished, lineOf, machinesOf, rowsOf, sectionsOf, stateWord, summaryOf, worktreeName,
  type AgentRow, type Held, type Host, type Mark, type Run,
} from './agentRows.ts'

type Data = { runs: Run[]; slots: Held[]; jobs?: { on: string; hosts: Host[] } }
type Toast = (m: string, tone?: 'ok' | 'error') => void
const FILTER_AT = 8 // the filter is there from this many rows
const READ_MS = 4000 // how long the lists are waited for before the agents are shown without the Inbox's word

const MARK: Record<Mark, { Icon?: typeof Bot; tone: string }> = {
  working: { tone: 'text-run-text' }, queued: { Icon: Clock, tone: 'text-wait-text' }, watching: { Icon: Eye, tone: 'text-run-text' },
  job: { Icon: TerminalSquare, tone: 'text-fg-2' }, finished: { Icon: Check, tone: 'text-ok-text' }, failed: { Icon: CircleX, tone: 'text-fail-text' }, asks: { Icon: CircleHelp, tone: 'text-wait-text' },
}
const TONE_OF: Record<Mark, Tone> = { working: 'run', queued: 'wait', watching: 'run', job: 'run', finished: 'ok', failed: 'fail', asks: 'wait' }

/** The state mark: a ring that turns for work, an icon for the rest, all in one 16px place. */
const MarkIcon = ({ mark }: { mark: Mark }) => {
  const { Icon, tone } = MARK[mark]
  return <span aria-hidden className={`grid size-4 shrink-0 place-items-center ${tone}`}>{Icon ? <Icon className="size-3.5" /> : <Spinner size="sm" />}</span>
}

const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) }
const modal = () => !!document.querySelector('dialog[open], :popover-open')

export function Agents({ selected, onSelect, onOpenPr, onOpenTicket, onWork, toast }: {
  selected?: string; onSelect: (key?: string) => void
  onOpenPr: (id: string) => void; onOpenTicket: (id: string) => void; onWork: () => void; toast: Toast
}) {
  const q = useApi<Data>('/running'), d = q.data
  useLive(['/running'], () => q.refetch(), 10_000) // read again every 10s, and when the stream says a run changed: data stays on screen, so nothing flickers
  const inbox = useInbox(), now = useNow(15_000)
  const root = useRef<HTMLDivElement>(null), filterBox = useRef<HTMLInputElement>(null)
  const width = useBoxWidth(root), beside = width >= BESIDE
  const [find, setFind] = useState('')
  // the Inbox's word on each run (a question, a failed run) is waited for, a moment: a row never moves from "Working" to "Needs you" a beat after it was drawn
  const [waited, setWaited] = useState(false)
  useEffect(() => { const t = setTimeout(() => setWaited(true), READ_MS); return () => clearTimeout(t) }, [])
  const ready = !!d && (!!inbox || waited)

  // the rows as they were drawn: a run that left the data is kept, in place, for a minute
  const drawn = useRef<AgentRow[]>([])
  const live = useMemo(() => {
    if (!d || !ready) return undefined
    const rows = arrange(keepVanished(rowsOf(d.runs, d.slots, inbox?.map((i) => ({ key: i.key, rank: i.rank, why: i.why }))), drawn.current, Date.now()))
    drawn.current = rows
    return rows
  }, [d, inbox, ready, now])
  const { held, letIn, bind } = useHeldList(live, '')
  const rows: AgentRow[] = useMemo(() => held.rows.map((r) => (r.gone && !r.vanishedAt ? { ...r, vanishedAt: Date.now(), mark: 'finished' as const } : r)), [held.rows])
  const changes = held.added + held.rows.filter((r) => r.gone).length + (held.moved ? 1 : 0)

  const showFind = rows.length > FILTER_AT
  const words = showFind ? find.trim().toLowerCase().replace(/^#/, '') : ''
  const shown = words ? rows.filter((r) => `${r.ref} ${r.title}`.toLowerCase().includes(words)) : rows
  const sel = selected ? rows.find((r) => r.key === selected) : undefined
  const runs = d?.runs ?? [], slots = d?.slots ?? [], hosts = d?.jobs?.hosts ?? []
  const open = (r: AgentRow) => (r.run.kind === 'pr' ? onOpenPr(r.run.id) : r.ref !== 'stack' && r.ref !== 'run' ? onOpenTicket(r.run.id) : undefined)

  useRowKeys(root, selected ? () => onSelect(undefined) : undefined)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e) || modal()) return
      if (e.key === 'o' && sel) { e.preventDefault(); open(sel) }
      else if (e.key === '/' && showFind) { e.preventDefault(); filterBox.current?.focus() }
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  })

  const jobsOn = useAct((h: Host) => api('/settings', { jobMachine: h.here ? '' : h.name }).then(() => { toast(`Jobs run on ${h.name} from now on`); void q.refetch() }), { onError: (e) => toast(e.message, 'error') })
  const more: MenuItem[] = d?.jobs && d.jobs.hosts.length > 1
    ? [{ heading: `Jobs run on: ${d.jobs.on}` }, ...d.jobs.hosts.map((h): MenuItem => ({ id: `jobs:${h.name}`, label: h.name, icon: d.jobs!.on === h.name ? Check : undefined, disabled: !h.up && d.jobs!.on !== h.name, hint: h.up ? undefined : 'Does not answer', onSelect: () => { if (d.jobs!.on !== h.name) void jobsOn.run(h) } }))]
    : d?.jobs ? [{ id: 'jobs', label: `Jobs run on: ${d.jobs.on}`, disabled: true, hint: 'The only machine', onSelect: () => {} }] : []

  const showList = beside || !selected, showPane = beside || !!selected
  const machines = d ? machinesOf(slots, hosts, d.jobs?.on, runs, now) : undefined
  const machinePane = <Machines machines={machines} onPick={onSelect} />
  const keys: [string, string][] = [['j / k', 'walk the agents'], ['↵', 'show one'], ['o', 'open its pull request or ticket'], ['Esc', 'back, or clear the selection'], ...(showFind ? [['/', 'filter the list'] as [string, string]] : [])]
  const back = !beside && selected ? <Button variant="ghost" size="sm" icon={ArrowLeft} label="All agents" onClick={() => onSelect(undefined)} /> : undefined

  const list = !d && q.isError ? (
    <div role="alert" className="mx-5 mt-2 flex items-center gap-3 rounded-card border border-line bg-surface-1 px-4 py-3 text-small text-fg-2">
      <span className="min-w-0 flex-1">Concierge could not read the agents.</span>
      <Button variant="quiet" size="sm" onClick={() => void q.refetch()}>Try again</Button>
    </div>
  ) : !live ? <Reading /> : !shown.length && !rows.length ? (
    <div className="flex justify-center px-4 py-6"><Calm icon={Bot} tone="quiet" heading="No agent is working" line={freeLine(slots)} action="See all work" onAction={onWork} /></div>
  ) : !shown.length ? <p className="px-5 py-3 text-small text-fg-3">Nothing matches “{find.trim()}”.</p> : (
    sectionsOf(shown).map((s, i) => (
      <section key={s.id} aria-label={s.label}>
        <h2 className={`label flex h-8 items-center gap-2 px-5 text-fg-4 ${i ? 'mt-2' : ''}`}>{s.label}<span className="tabular-nums text-fg-3">{s.count}</span></h2>
        <ul className="space-y-px px-2">
          {s.rows.map((r) => <Row key={r.key} row={r} on={r.key === selected && beside} href={pathOf('agents', r.key)} now={now} onSelect={() => onSelect(r.key)} />)}
        </ul>
      </section>
    ))
  )

  return (
    <div ref={root} className="flex h-full min-h-0" aria-label="Agents" role="region">
      {showList && (
        <aside style={beside ? LIST_W : undefined} className={`flex min-w-0 flex-col ${beside ? 'shrink-0 border-r border-line' : 'flex-1'}`}>
          <PageHead name="Agents" sub={d ? summaryOf(runs, []) : ' '} more={more} moreLabel="Where jobs run"
                    help={{ what: 'Every agent at work, where it runs, and what it left behind. Pick one to see what it is doing.', keys }} />
          {showFind && (
            <div className="shrink-0 px-5 pb-2">
              <input ref={filterBox} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter: #6001, AI-1114…" aria-label="Filter the agents" data-filter
                     onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (find) setFind(''); else filterBox.current?.blur() } }}
                     className="h-8 w-full rounded-ctl bg-fill px-2.5 text-small text-fg-1 outline-none placeholder:text-fg-4 focus:ring-1 focus:ring-accent/60" />
            </div>
          )}
          <div className="relative min-h-0 flex-1" {...bind}>
            <div className="h-full overflow-y-auto pb-3" style={{ scrollbarGutter: 'stable' }}>
              {list}
              {!beside && <div className="px-5 pt-5"><h2 className="label flex h-8 items-center text-fg-4">Machines</h2>{machinePane}</div>}
            </div>
            {/* what waits out: floating over the foot of the list, out of its flow, so pressing it is what moves a row */}
            <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              {held.pending && changes > 0 && <Button variant="primary" size="sm" icon={RotateCw} onClick={letIn} className="pointer-events-auto rounded-full shadow-e2">{changes} change{changes === 1 ? '' : 's'}</Button>}
            </div>
          </div>
        </aside>
      )}
      {showPane && (
        <main data-detail className="min-w-0 flex-1 overflow-hidden">
          <BackLead.Provider value={back}>
            {sel ? <Detail key={sel.key} row={sel} slots={slots} now={now} onOpen={() => open(sel)} onSelect={onSelect} toast={toast} />
              : selected && live ? (
                <div className="flex h-full min-h-0 flex-col">
                  <PageHead name="Machines" sub="That agent is no longer listed" />
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8" style={{ scrollbarGutter: 'stable' }}><div className="max-w-3xl">{machinePane}</div></div>
                </div>
              ) : (
                <div className="flex h-full min-h-0 flex-col">
                  <PageHead name="Machines" sub={machines ? `${machines.length} ${machines.length === 1 ? 'machine' : 'machines'}${slots.length ? ` · ${slots.filter((x) => x.busy).length} of ${slots.length} worktrees in use` : ''}` : ' '} />
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8" style={{ scrollbarGutter: 'stable' }}><div className="max-w-3xl">{machinePane}</div></div>
                </div>
              )}
          </BackLead.Provider>
        </main>
      )}
    </div>
  )
}

/** The list being read: rows of the final height, and still. */
const Reading = () => (
  <ul aria-busy="true" aria-label="Reading the agents" className="px-2 pt-8">
    {[72, 58, 80, 64, 50, 68].map((w, i) => (
      <li key={i} className="flex h-14 items-center gap-2 px-3">
        <span className="size-4 shrink-0 rounded-chip bg-fill" />
        <span className="min-w-0 flex-1 space-y-2.5">
          <span className="block h-3 rounded-chip bg-fill" style={{ width: `${w}%` }} />
          <span className="block h-2.5 rounded-chip bg-fill" style={{ width: `${w - 24}%` }} />
        </span>
      </li>
    ))}
  </ul>
)

/** One agent: two lines of one height, a link to select it (no button inside it). */
function Row({ row, on, href, now, onSelect }: { row: AgentRow; on: boolean; href: string; now: number; onSelect: () => void }) {
  const gone = !!row.vanishedAt
  return (
    <li className={row.depth ? 'ml-5' : ''}>
      <a href={href} data-nav data-agent={row.key} aria-current={on ? 'true' : undefined} onClick={plainClick(onSelect)}
         className={`flex h-14 flex-col justify-center rounded-ctl px-3 outline-offset-0 ${on ? 'sel-row' : 'hov'} ${gone ? 'opacity-50' : ''}`}>
        <span className="flex h-5 items-center gap-2">
          <MarkIcon mark={row.mark} />
          <span className="max-w-32 shrink-0 truncate font-mono text-meta leading-5 text-fg-3">{row.ref}</span>
          <span className="min-w-0 flex-1 truncate text-body leading-5 font-medium text-fg-1">{row.title}</span>
          <span className="w-12 shrink-0 text-right text-meta tabular-nums leading-5 text-fg-4">{gone ? '' : elapsed(row.run.since, now)}</span>
        </span>
        <span className="block h-5 truncate pl-6 text-small leading-5 text-fg-3">{lineOf(row, now)}</span>
      </a>
    </li>
  )
}

/** A small labelled block of the detail: a heading of one height, then what it holds. */
const Block = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <section aria-label={name}><h3 className="label flex h-8 items-center text-fg-4">{name}</h3>{children}</section>
)

function Detail({ row, slots, now, onOpen, onSelect, toast }: { row: AgentRow; slots: Held[]; now: number; onOpen: () => void; onSelect: (key?: string) => void; toast: Toast }) {
  const run = row.run
  const canOpen = run.kind === 'pr' || (row.ref !== 'stack' && row.ref !== 'run')
  const holds = holdsOf(run, slots), jobs = (run.watches ?? []).filter((w) => w.run), watches = (run.watches ?? []).filter((w) => !w.run)
  const parent = row.parent
  const more: MenuItem[] = [
    { id: 'copy-ref', label: `Copy ${row.ref}`, onSelect: () => void navigator.clipboard?.writeText(row.ref).then(() => toast('Copied'), () => {}) },
    { id: 'copy-link', label: 'Copy link to this agent', onSelect: () => void navigator.clipboard?.writeText(new URL(pathOf('agents', row.key), location.href).href).then(() => toast('Copied'), () => {}) },
    ...(parent ? [{ id: 'parent', label: `Show ${row.parentRef ?? 'the run it works for'}`, onSelect: () => onSelect(parent) } as MenuItem] : []),
  ]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHead stack
        name={<span className="flex min-w-0 items-baseline gap-2"><span className="max-w-40 shrink-0 truncate font-mono text-small text-fg-3">{row.ref}</span><span className="min-w-0 truncate text-title font-semibold text-fg-1">{row.title}</span></span>}
        sub={<span className="flex items-center gap-2"><Badge tone={TONE_OF[row.mark]} size="meta">{stateWord(row)}</Badge>
          <span className="tabular-nums">{elapsed(run.since, now)}{run.since ? ' since it started' : ''}</span>{run.costUsd != null && <span className="tabular-nums">· ${run.costUsd.toFixed(2)}</span>}</span>}
        primary={canOpen ? <Button variant="primary" onClick={onOpen} keys="o">{run.kind === 'pr' ? 'Open the pull request' : 'Open the ticket'}</Button> : undefined}
        more={more} moreLabel="More about this agent" />
      <div className="min-h-0 flex-1 overflow-y-auto" style={{ scrollbarGutter: 'stable' }}>
        <div className="max-w-3xl space-y-4 px-5 pb-8">
          <Block name="Now"><p className="min-h-10 text-body text-fg-2">{lineOf(row, now)}</p></Block>
          <Steps run={run} />
          <Left run={run} jobs={jobs} toast={toast} />
          {watches.length > 0 && (
            <Block name="Watching">
              <ul className="divide-y divide-line">
                {watches.map((w) => {
                  const left = Date.parse(w.until) - now
                  return (
                    <li key={w.id ?? `${w.check}:${w.then}`} className="flex min-h-10 flex-wrap items-center gap-x-2 py-1.5 text-small text-fg-2">
                      <Eye aria-hidden className="size-3.5 shrink-0 text-fg-3" />
                      <span className="min-w-0 flex-1">{w.check}, then {w.then}{w.error && <span className="text-fail-text"> · {w.error}</span>}</span>
                      <span className="shrink-0 text-meta tabular-nums text-fg-4">{left > 0 ? `gives up in ${elapsed(new Date(now - left).toISOString(), now)}` : 'time is up'}</span>
                    </li>
                  )
                })}
              </ul>
            </Block>
          )}
          {holds.length > 0 && (
            <Block name="Holds">
              <ul className="divide-y divide-line">
                {holds.map((x) => (
                  <li key={x.path} className="py-2 text-small">
                    <Fact k="Machine">{x.machine}</Fact>
                    <Fact k="Worktree">{worktreeName(x)}{x.busy ? '' : ', not in use now'}</Fact>
                    <Fact k="Repository" mono>{x.repo}</Fact>
                    {(x.ref ?? x.head) && <Fact k="Branch" mono>{(x.ref ?? x.head)!.replace(/^origin\//, '')}</Fact>}
                    {x.since && <Fact k="Since">{ago(x.since, now)}</Fact>}
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {!!run.helpers && <Block name="Helpers"><p className="min-h-10 text-body text-fg-2">{run.helpers} helper agent{run.helpers === 1 ? '' : 's'} at work</p></Block>}
        </div>
      </div>
    </div>
  )
}

/** One fact of a worktree: its name, then its value, on one row. */
const Fact = ({ k, mono, children }: { k: string; mono?: boolean; children: React.ReactNode }) => (
  <p className="flex gap-3 py-0.5"><span className="w-28 shrink-0 text-fg-4">{k}</span><span className={`min-w-0 flex-1 break-all text-fg-2 ${mono ? 'font-mono text-meta leading-5' : ''}`}>{children}</span></p>
)

const STEP_ROWS = 5
/** The last five things the agent did, from the feed the work page's Activity tab reads, live; always five rows tall. */
function Steps({ run }: { run: Run }) {
  const feed = useFeed(feedKeyOf(run))
  const [asked, setAsked] = useState(false)
  useEffect(() => { const t = setTimeout(() => setAsked(true), 1500); return () => clearTimeout(t) }, [])
  const last = feed.filter((a: Activity) => a.kind !== 'section' && a.kind !== 'result' && a.text).slice(-STEP_ROWS)
  if (!last.length && asked) return null
  return (
    <Block name="Last steps">
      <ul aria-busy={!last.length} className="h-35">
        {last.map((a, i) => (
          <li key={`${a.at}:${i}`} className="flex h-7 items-center gap-2 text-small">
            <span className="w-12 shrink-0 font-mono text-micro tabular-nums text-fg-4">{clock(a.at)}</span>
            <span className={`w-14 shrink-0 truncate text-meta ${a.kind === 'error' ? 'text-fail-text' : a.kind === 'denied' ? 'text-wait-text' : 'text-fg-3'}`}>{a.kind === 'tool' ? a.tool ?? 'Tool' : a.kind === 'text' ? 'Said' : a.kind === 'error' ? 'Failed' : a.kind === 'denied' ? 'Refused' : a.kind === 'you' ? 'You' : 'Event'}</span>
            <span className="min-w-0 flex-1 truncate text-fg-2">{a.text.replace(/[*_`]{1,3}/g, '').replace(/\s+/g, ' ')}</span>
          </li>
        ))}
        {!last.length && [66, 48, 58].map((w, i) => <li key={i} className="flex h-7 items-center"><span className="block h-2.5 rounded-chip bg-fill" style={{ width: `${w}%` }} /></li>)}
      </ul>
    </Block>
  )
}

const SHOWN_TASKS = 4
/** What it left running: each background command and each job as a terminal of one height that scrolls inside, with Stop. */
function Left({ run, jobs, toast }: { run: Run; jobs: NonNullable<Run['watches']>; toast: Toast }) {
  const base = baseOf(run), want = run.tasks > 0 || run.ended > 0
  const [tasks, setTasks] = useState<Task[]>()
  const [tails, setTails] = useState<Record<string, string>>({})
  useLive([`${base}/background`], () => {
    if (want) void api(`${base}/background`).then((v: { tasks: Task[] }) => setTasks(v.tasks), () => setTasks([]))
    for (const w of jobs.filter((x) => x.log)) void api(`/jobs/tail?log=${encodeURIComponent(w.log!)}${w.on ? `&on=${encodeURIComponent(w.on)}` : ''}`).then((v: { tail: string }) => setTails((t) => ({ ...t, [w.log!]: v.tail })), () => {})
  }, 3000)
  if (!want && !jobs.length) return null
  const cmds = (tasks ?? []).filter((t) => !t.parent && t.kind !== 'agent').sort((a, b) => Number(b.alive) - Number(a.alive) || b.at.localeCompare(a.at))
  const expected = Math.max(0, run.tasks + run.ended - (run.helpers ?? 0))
  if (tasks && !cmds.length && !jobs.length) return null
  const shown = cmds.slice(0, SHOWN_TASKS)
  return (
    <Block name="Left running">
      <div className="space-y-2">
        {jobs.map((w) => (
          <div key={w.log ?? w.run} className="overflow-hidden rounded-ctl border border-term-line bg-term-bg">
            <TermBlock cmd={w.run!} live={!w.error} meta={`job${w.on ? ` on ${w.on}` : ''}`} preClass="h-24 overflow-auto"
                       text={w.error ? `couldn't start: ${w.error}` : w.log ? tails[w.log] : 'its output isn\'t written anywhere Concierge can read'} />
            <div className="h-9" />
          </div>
        ))}
        {!tasks && want && Array.from({ length: Math.max(1, expected) }, (_, i) => (
          <div key={i} className="overflow-hidden rounded-ctl border border-term-line bg-term-bg"><TermBlock cmd="…" live={false} meta="" preClass="h-24 overflow-auto" /><div className="h-9" /></div>
        ))}
        {shown.map((t) => (
          <div key={t.id} className="overflow-hidden rounded-ctl border border-term-line bg-term-bg">
            <TermBlock cmd={t.cmd} live={t.alive} preClass="h-24 overflow-auto" meta={t.alive ? `${t.cpu}% · ${t.mb} MB` : t.stoppedAt ? `stopped ${ago(t.stoppedAt)}` : t.endedAt ? `ended ${ago(t.endedAt)}` : 'ended'}
                       text={t.tail ?? (t.output ? '' : 'its output isn\'t written anywhere Concierge can read')} />
            <div className="flex h-9 items-center justify-end px-1.5 pb-1.5">
              {t.alive && <StopBtn base={base} body={{ task: t.id }} what="it" toast={toast} k={t.id} label="Stop" labelArmed="confirm stop" className="btn-ghost btn-sm font-mono text-micro text-term-dim hover:text-term-err">stop</StopBtn>}
            </div>
          </div>
        ))}
        {cmds.length > SHOWN_TASKS && <p className="text-meta text-fg-4">and {cmds.length - SHOWN_TASKS} more, ended</p>}
      </div>
    </Block>
  )
}

/** The machines, a card each: whether it answers, how many of its worktrees are in use, and one line per worktree. */
function Machines({ machines, onPick }: { machines?: ReturnType<typeof machinesOf>; onPick: (key: string) => void }) {
  if (!machines) return <section aria-busy="true" aria-label="Reading the machines" className="card h-40 space-y-3 p-4">{[40, 72, 54].map((w) => <span key={w} className="block h-3.5 rounded-chip bg-fill" style={{ width: `${w}%` }} />)}</section>
  if (!machines.length) return <section aria-label="No machine known" className="card p-4 text-small text-fg-3">No machine is known yet. Once an agent has a worktree, its machine is listed here.</section>
  return (
    <div className="space-y-3">
      {machines.map((m) => (
        <section key={m.name} aria-label={m.name} className="card p-4">
          <div className="flex items-start gap-2">
            <Server aria-hidden className="mt-1 size-4 shrink-0 text-fg-3" />
            <h3 className="line-clamp-2 min-w-0 flex-1 break-all text-body font-semibold text-fg-1">{m.name}</h3>
            <Badge tone={m.up ? 'ok' : 'fail'} dot form="plain">{m.up ? 'Up' : 'Down'}</Badge>
          </div>
          <p className="mt-1 pl-6 text-small text-fg-3">{m.total ? `${m.inUse} of ${m.total} worktrees in use` : 'No worktree here'}{m.jobs ? ' · jobs run here' : ''}</p>
          {m.slots.length > 0 && (
            <ul className="mt-2 divide-y divide-line border-t border-line">
              {m.slots.map((s) => (
                <li key={s.path} className="flex h-9 items-center gap-3 text-small">
                  <span className="min-w-0 flex-1 truncate font-mono text-meta text-fg-2">{s.name}</span>
                  {s.holder ? <Button variant="ghost" size="sm" onClick={() => onPick(s.holder!.key)} className="shrink-0">held by {s.holder.ref}</Button>
                    : <span className={`shrink-0 ${s.busy ? 'text-fg-2' : 'text-fg-4'}`}>{s.idle}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
