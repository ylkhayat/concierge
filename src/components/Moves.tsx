import { ArrowRightLeft, Check, GitBranchPlus, RotateCcw, CircleDashed, Eye, LoaderCircle, Lock, Play, Sparkles, Split, Terminal, Upload, X, Zap, type LucideIcon } from 'lucide-react'
import { toast } from '../toast.ts'
import { ArmBar, ArmLabel, armedCls, useArm } from '../arm.tsx'
import type { Act, Direction, Go, Move, Need } from '../../server/moves.ts'
import type { NextSteps } from '../../server/next.ts'
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { Pick } from '../ui/Pick.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'

/**
 * The agent's next moves (moves.ts): its directions as cards you choose between, the chosen one open with its steps.
 * Each step wears its action (what Concierge will do with it) and its need (a must is kept, a should is on, a could is
 * off until you turn it on); its detail line is drawn from the step's own fields, never from prose. After Go the same
 * card follows what runs (GoTrack).
 */
/** One brief word on a step's state: how long it has run, or how it ended. */
function brief(state: Go['steps'][number]['state'], at: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60_000)), t = m < 1 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
  return state === 'running' ? t : state === 'started' ? 'starting' : state === 'held' ? 'waits' : state === 'sent' ? 'with agent' : state
}

export const ACT: Record<Act, { icon: LucideIcon; label: string; tone: string; text: string }> = {
  agent: { icon: Sparkles, label: 'agent', tone: 'bg-accent/10 text-accent-text', text: 'text-accent-text' },
  job: { icon: Terminal, label: 'job', tone: 'bg-run/10 text-run-text', text: 'text-run-text' },
  watch: { icon: Eye, label: 'watch', tone: 'bg-wait/15 text-wait-text', text: 'text-wait-text' },
  side: { icon: GitBranchPlus, label: 'side quest', tone: 'bg-run/10 text-run-text', text: 'text-run-text' },
  handover: { icon: ArrowRightLeft, label: 'hand over', tone: 'bg-accent/10 text-accent-text', text: 'text-accent-text' },
  publish: { icon: Upload, label: 'publish', tone: 'bg-ok/10 text-ok-text', text: 'text-ok-text' },
  action: { icon: Zap, label: 'action', tone: 'bg-run/10 text-run-text', text: 'text-run-text' },
  decide: { icon: Split, label: 'decide', tone: 'bg-wait/15 text-wait-text', text: 'text-wait-text' },
}

// must reads strongest; could is the quiet one, off until you tick it
const NEED_TONE: Record<Need, string> = { must: 'font-medium text-fg-2', should: 'text-fg-3', could: 'text-fg-4' }

type Jobs = { on: string; hosts: { name: string; up: boolean; here: boolean }[] }
const ref = (r?: string) => r?.replace(/^origin\//, '')

/** A step's detail, from its fields: where, at what, for how long. */
function detail(m: Move, jobs?: Jobs): string | undefined {
  switch (m.act) {
    case 'job': return [`at ${ref(m.at) ?? 'this branch'}`, `on ${m.on === 'vpn' || !m.on ? `${jobs?.on ?? 'the jobs machine'}${m.on === 'vpn' ? ' (VPN)' : ''}` : m.on}`, m.for && `up to ${m.for} min`].filter(Boolean).join(' · ')
    case 'watch': return m.cond ? `until ${m.cond === 'merged' ? 'merged' : 'CI is green'}${m.pr ? ` on #${m.pr}` : ''}${m.for ? ` · up to ${m.for} min` : ''}` : m.check && `until \`${m.check.slice(0, 80)}\` holds`
    case 'side': return `a fresh agent · from ${ref(m.at) ?? 'the default branch'}`
    case 'handover': return m.to === 'new' ? 'to a new ticket' : `to ${m.to}`
    case 'action': return m.action
    case 'publish': return m.force ? 'force-push with lease: the branch was rebased' : undefined
    default: return undefined
  }
}

/** What a direction will set going, said on its Go button and its folded line: "2 jobs, then the agent". */
export function summary(d: Direction, on: (i: number) => boolean): string {
  const n = (a: Act) => d.steps.filter((m, i) => m.act === a && on(i)).length
  const parts = [n('job') && `${n('job')} job${n('job') > 1 ? 's' : ''}`, n('watch') && `${n('watch')} watch${n('watch') > 1 ? 'es' : ''}`, n('side') && `${n('side')} side quest${n('side') > 1 ? 's' : ''}`, n('handover') && 'hand-over', n('publish') && 'publish', n('action') && `${n('action')} action${n('action') > 1 ? 's' : ''}`].filter(Boolean)
  const agent = n('agent') > 0 || d.steps.some((m) => m.act === 'decide')
  return [...parts, agent && (parts.length ? 'then the agent' : 'the agent')].filter(Boolean).join(', ').replace(/, then/, ', then')
}

export function Moves({ ds, dir, onDir, on, onToggle, picks, onPick, track, gone = [], onRetry, headed }: {
  headed?: boolean // the card above already says the one direction's title
  ds: Direction[]; dir: number; onDir: (i: number) => void
  on: (i: number) => boolean; onToggle: (i: number) => void
  picks: Record<number, number>; onPick: (i: number, j: number) => void
  track?: Go // the go made from the open direction: each row shows its step's state in place of its choice
  gone?: Gone[] // steps the agent dropped since: shown struck through a moment, then gone
  onRetry?: (text: string) => void // a failed job or watch, run again
}) {
  const [out, setOut] = useState<number>() // the job row whose output shows
  const vpn = ds[dir]?.steps.some((m) => m.act === 'job' && (m.on === 'vpn' || !m.on))
  const jobs = useApi<{ jobs?: Jobs }>(vpn ? '/running' : undefined, { staleTime: 30_000 }).data?.jobs
  // a refusal is said: the choice used to stay as it was with no word why
  const jobsOn = (h: Jobs['hosts'][number]) => api('/settings', { jobMachine: h.here ? '' : h.name }).then(() => refresh('/running'), (e: Error) => toast(e.message, 'error'))
  return (
    <div className="space-y-0.5" role="radiogroup" aria-label="The agent's directions">
      {ds.map((d, k) => {
        const open = k === dir, lone = ds.length === 1 // one way only: no choosing, so no radio and no "pick"
        const bare = lone && (d.title === 'Next' || !!headed) && !d.why // an older checklist: just its steps
        return (
          <section key={k} className={`rounded-ctl transition-colors duration-200 ${bare || lone ? '' : open ? 'bg-fill' : 'hover:bg-hover'}`}>
            {!bare && <button role="radio" aria-checked={open} onClick={() => onDir(k)} disabled={lone} className="btn-ghost flex w-full items-center gap-2 rounded-ctl px-2 py-1 text-left disabled:cursor-default">
              {!lone && <span className={`grid size-3 shrink-0 place-items-center rounded-full ring-1 transition-colors ${open ? 'bg-accent ring-accent' : 'ring-line-strong'}`}>{open && <span className="size-1.5 rounded-full bg-surface-1" />}</span>}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 text-small font-medium text-fg-1">{d.title}
                  {d.recommended && !lone && <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 label text-accent-text"><Sparkles className="size-2.5" />agent’s pick</span>}
                </span>
                {open ? d.why && <span className="block truncate text-micro text-fg-3" title={d.why}>{d.why}</span>
                  : <span className="block truncate text-micro text-fg-3" title={d.steps.map((m) => `${m.need}: ${m.text}`).join('\n')}>{summary(d, (i) => d.steps[i].need !== 'could')}</span>}
              </span>
            </button>}
            {open && (
              <ol className={bare ? '' : 'px-1 pb-1'}>
                {d.steps.map((m, i) => {
                  const A = ACT[m.act], kept = on(i), info = detail(m, jobs)
                  // its own progress, by its text: the agent may have re-sent the same step in a new answer while it runs
                  const st = track?.steps.find((x) => x.text === m.text), S = st && STATE[st.state], ended = st && (st.state === 'done' || st.state === 'cancelled')
                  const toggles = !track && m.act !== 'decide' && m.need !== 'must'
                  return (
                    <li key={m.text} role={toggles ? 'checkbox' : undefined} aria-checked={toggles ? kept : undefined} tabIndex={toggles ? 0 : undefined}
                        onClick={toggles ? () => onToggle(i) : undefined} onKeyDown={toggles ? (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onToggle(i) } } : undefined}
                        className={`group flex items-start gap-2 rounded-ctl px-1 py-1 transition-[background-color,opacity] duration-300 ${ended ? 'opacity-60' : kept || st ? '' : 'opacity-50'} ${toggles ? 'cursor-pointer hover:bg-hover' : ''}`}>
                      {/* one icon: what kind of step it is, and once it goes, how it is doing */}
                      <span className={`mt-px grid size-4 shrink-0 place-items-center ${S ? S.tone : kept ? A.text : 'text-fg-4'}`} title={S ? S.label : A.label}>
                        {S ? <S.icon className={`size-3.5 ${S.spin ? 'animate-spin' : ''}`} /> : <A.icon className="size-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-small leading-snug ${ended ? 'text-fg-3' : kept || st ? 'text-fg-1' : 'text-fg-3'}`}>{m.text}</span>
                        {/* in words: its kind, how needed (until it goes), where */}
                        <span className="flex min-w-0 items-center gap-1.5 text-micro text-fg-4">
                          <span className={ended ? '' : A.text}>{A.label}</span>
                          {!st && <><span aria-hidden>·</span><span className={NEED_TONE[m.need]}>{m.need}</span></>}
                          {info && <><span aria-hidden>·</span><span className="truncate font-mono">{info}</span></>}
                        </span>
                        {!st && !!m.needs?.length && <span className="mt-0.5 flex flex-wrap gap-1">{m.needs.map((n) => <span key={n} className="rounded-full bg-wait/10 px-1.5 text-micro text-wait-text" title="A condition the agent found it needs">{n}</span>)}</span>}
                        {m.why && !st && <span className="block truncate text-micro text-fg-3" title={m.why}>{m.why}</span>}
                        {st?.note && <span className={`block truncate text-micro ${st.state === 'failed' ? 'text-fail-text' : 'text-fg-3'}`} title={st.note}>{st.note}</span>}
                        {out === i && st?.log && <JobTail log={st.log} on={st.on} live={st.state === 'running'} />}
                        {m.act === 'decide' && !track && <Pick wrap label={m.text} className="mt-1" value={picks[i]} onChange={(j) => onPick(i, j)}
                          options={(m.options ?? []).map((o, j) => ({ value: j, hint: o.recommended ? 'The agent’s pick' : undefined, label: <>{o.recommended && <Sparkles className="mr-1 inline size-3 align-[-2px] text-accent-text" />}{o.label}</> }))} />}
                        {m.act === 'job' && !track && (m.on === 'vpn' || !m.on) && jobs && jobs.hosts.length > 1 && (
                          <span className="mt-1 flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            {jobs.hosts.map((h) => <button key={h.name} disabled={!h.up} onClick={() => jobs.on !== h.name && void jobsOn(h)} aria-pressed={jobs.on === h.name}
                              title={h.up ? `Run jobs on ${h.name} (the machine on your VPN)` : `${h.name} doesn't answer`}
                              className={`btn-ghost btn-sm inline-flex items-center gap-1 !py-0 text-micro ${jobs.on === h.name ? 'bg-run/15 font-semibold text-run-text' : ''}`}>
                              <span className={`size-1.5 rounded-full ${h.up ? 'bg-ok' : 'bg-fg-4'}`} />{h.name}</button>)}
                          </span>
                        )}
                      </span>
                      {/* the end: whether it goes (before Go), or one brief word on how it stands */}
                      <span className="mt-px flex h-4 shrink-0 items-center justify-end gap-1.5 text-micro tabular-nums">
                        {st?.log && <button onClick={(e) => { e.stopPropagation(); setOut(out === i ? undefined : i) }} aria-expanded={out === i} title="Its output" className="btn-ghost btn-sm !px-1 !py-0 text-fg-3"><Terminal className="size-3" /></button>}
                        {st?.state === 'failed' && onRetry && (m.act === 'job' || m.act === 'watch') && <button onClick={(e) => { e.stopPropagation(); onRetry(m.text) }} title="Run it again, as it was: its end wakes the agent" className="btn-ghost btn-sm inline-flex items-center gap-1 !px-1.5 !py-0 text-micro text-fg-2"><RotateCcw className="size-3" />Retry</button>}
                        {S ? <span className={st!.state === 'running' || st!.state === 'started' ? 'text-run-text' : S.tone}>{brief(st!.state, track!.at)}</span>
                          : m.act !== 'decide' && <span title={m.need === 'must' ? 'Needed: always goes' : kept ? 'Goes: click to leave it out' : 'Left out: click to include it'}
                              className={`grid size-3.5 place-items-center rounded-full transition-colors duration-150 ${kept ? (m.need === 'must' ? 'text-fg-4' : 'bg-accent text-on-accent') : 'ring-1 ring-inset ring-line-strong'}`}>
                              {kept && (m.need === 'must' ? <Lock className="size-2.5" /> : <Check className="size-2.5" />)}</span>}
                      </span>
                    </li>
                  )
                })}
                {gone.filter((g) => g.dir === d.title || !ds.some((x) => x.title === g.dir)).map((g) => { const A = ACT[g.act]; return (
                  <li key={`gone:${g.text}`} className="flex items-center gap-2 rounded-ctl px-1 py-1 opacity-60 animate-[fade-out_600ms_var(--ease-out)_1.8s_both]">
                    <span className="grid size-4 shrink-0 place-items-center text-fg-4"><A.icon className="size-3.5" /></span>
                    <span className="min-w-0 flex-1 truncate text-small text-fg-3 line-through">{g.text}</span>
                    <span className="shrink-0 text-right text-micro text-fail-text">{g.was === 'running' ? 'cancelled' : 'no longer needed'}</span>
                  </li>
                ) })}
              </ol>
            )}
          </section>
        )
      })}
    </div>
  )
}

type Gone = { dir: string; text: string; act: Act; was: 'running' | 'offered' }
const STATE: Record<Go['steps'][number]['state'], { icon: LucideIcon; tone: string; label: string; spin?: boolean }> = {
  started: { icon: CircleDashed, tone: 'text-fg-3', label: 'starting' },
  running: { icon: LoaderCircle, tone: 'text-run-text', label: 'running', spin: true },
  held: { icon: CircleDashed, tone: 'text-fg-3', label: 'waits' },
  sent: { icon: Check, tone: 'text-accent-text', label: 'with the agent' },
  done: { icon: Check, tone: 'text-ok-text', label: 'done' },
  failed: { icon: X, tone: 'text-fail-text', label: 'failed' },
  cancelled: { icon: X, tone: 'text-fg-4', label: 'cancelled' },
}

/** A job's output so far, read every 3 s while it runs (here or on the machine it runs on). */
function JobTail({ log, on, live }: { log: string; on?: string; live: boolean }) {
  const tail = useApi<{ tail: string }>(`/jobs/tail?log=${encodeURIComponent(log)}${on ? `&on=${encodeURIComponent(on)}` : ''}`, { refetchInterval: live ? 3000 : false }).data?.tail
  // eslint-disable-next-line no-control-regex
  const lines = (tail ?? '').replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split('\n').slice(-16).join('\n')
  return <pre className="mt-1 max-h-44 overflow-auto rounded-ctl bg-fill/70 px-2.5 py-2 font-mono text-micro leading-relaxed whitespace-pre-wrap break-all text-fg-2 animate-[detail-in_200ms_var(--ease-snappy)]">{tail === undefined ? 'Reading…' : lines || 'Nothing printed yet.'}</pre>
}

/** A go under way: each step's state, live, and when the agent is woken. */
export function GoTrack({ go }: { go: Go }) {
  const [open, setOpen] = useState<number>() // the job whose output shows
  const waits = go.steps.filter((x) => x.watch), ended = waits.filter((x) => x.state === 'done' || x.state === 'failed').length
  return (
    <section className="rounded-ctl bg-surface-1 px-2.5 py-1.5 ring-1 ring-inset ring-run/30 animate-[rise-in_250ms_var(--ease-snappy)]">
      <p className="flex items-center gap-1.5 text-small font-semibold text-fg-1">
        <span className="size-1.5 rounded-full bg-run animate-[heat_2.4s_ease-in-out_infinite]" />{go.dir}
        <span className="ml-auto font-normal text-micro text-fg-3">{go.woke ? 'the agent has it' : waits.length ? `agent wakes when ${ended}/${waits.length} ended` : ''}</span>
      </p>
      <ol className="mt-1 space-y-0.5">
        {go.steps.map((x, k) => {
          const A = ACT[x.act], S = STATE[x.state]
          return (
            <li key={k} className="text-small">
              <span className="flex items-center gap-2">
                <span className={`inline-grid size-4 shrink-0 place-items-center rounded-chip ${A.tone}`}><A.icon className="size-2.5" /></span>
                <span className="min-w-0 flex-1 truncate text-fg-2">{x.text}{x.note && <span className="ml-1.5 text-micro text-fg-3">{x.note}</span>}</span>
                {x.log && <button onClick={() => setOpen(open === k ? undefined : k)} aria-expanded={open === k} className="btn-ghost btn-sm !px-1.5 !py-0 text-micro"><Terminal className="mr-1 inline size-3" />{open === k ? 'hide' : 'output'}</button>}
                <span className={`inline-flex items-center gap-1 text-micro ${S.tone}`}><S.icon className={`size-3 ${S.spin ? 'animate-spin' : ''}`} />{S.label}</span>
              </span>
              {open === k && x.log && <JobTail log={x.log} on={x.on} live={x.state === 'running'} />}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** The "asks you" card's title from the agent's moves (the same read as its card, shared): its pick, and how many ways there are. */
export function useAskTitle(nextUrl: string | undefined, version: string): string {
  const ds = useApi<{ steps: NextSteps | null }>(nextUrl ? `${nextUrl}?v=${encodeURIComponent(version)}` : undefined, { staleTime: Infinity }).data?.steps?.directions
  if (!ds?.length || (ds.length === 1 && ds[0].title === 'Next')) return 'The agent asks you'
  return ds.length > 1 ? `${ds.length} ways forward · ${ds[0].title}` : ds[0].title
}

/**
 * The live moves of a response: under the agent's latest message in the conversation, its directions to choose from
 * and one Go. Concierge runs its steps and tells the agent the rest (POST <reply>/../go); a go under way is followed
 * here, live. The box in the dock is only for your own words.
 */
export function MovesCard({ nextUrl, replyUrl, version, busy, toast, headed }: { headed?: boolean; nextUrl: string; replyUrl: string; version: string; busy?: boolean; toast: (m: string, tone?: 'ok' | 'error') => void }) {
  // one read, kept: a new answer (version) refetches it in place, so the panel changes item by item, never blanks
  const q = useApi<{ steps: NextSteps | null; turn?: string; go?: Go; pending?: boolean }>(nextUrl, { staleTime: Infinity, placeholderData: (prev) => prev,
    refetchInterval: (x) => (x.state.data?.go?.steps.some((s) => s.state === 'started' || s.state === 'running' || s.state === 'held') ? 4000 : false) })
  useEffect(() => { void q.refetch() }, [version]) // eslint-disable-line react-hooks/exhaustive-deps
  // and with the live stream: a step's change shows when the server says something changed (at most every 2s,
  // query.ts staleNow), not at the next 4s poll, which stays as the fallback while a go runs
  useEffect(() => { const on = () => void q.refetch(); addEventListener('deck-stale', on); return () => removeEventListener('deck-stale', on) }, [nextUrl]) // eslint-disable-line react-hooks/exhaustive-deps
  // not read yet (no block of its own): asking reads it from the message, once
  useEffect(() => { if (q.data?.pending) void api(nextUrl, {}).then(() => refresh(nextUrl)) }, [q.data?.pending, nextUrl])
  // a go still running whose direction the agent's newer answer no longer offers keeps its rows, from the go itself:
  // without them the card was a bare "1 of 2 done" with nothing to say what
  const ds = useMemo(() => {
    const offered = q.data?.steps?.directions ?? [], g = q.data?.go
    const runs = g?.steps.some((x) => x.state === 'started' || x.state === 'running' || x.state === 'held')
    return g && runs && !offered.some((x) => x.title === g.dir) ? [{ title: g.dir, steps: g.steps.map((x) => x.move ?? { act: x.act, text: x.text, need: 'must' as const }) }, ...offered] : offered
  }, [q.data?.steps, q.data?.go])
  const [dir, setDir] = useState(0)
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [picks, setPicks] = useState<Record<number, number>>({})
  const [sending, setSending] = useState(false)
  const [gone, setGone] = useState<Gone[]>([])
  const { armed, arm } = useArm()
  // your click shows at once: the steps marked starting here until the server's go (made after it) is read
  const [opt, setOpt] = useState<Go>()
  const real = q.data?.go && (!opt || q.data.go.at >= opt.at) ? q.data.go : undefined
  useEffect(() => { if (opt && real) setOpt(undefined) }, [real]) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = opt ?? real
  const live = !!opt || !!cur?.steps.some((x) => x.state === 'started' || x.state === 'running' || x.state === 'held')
  const go = cur && (live || ds.some((x) => x.title === cur.dir)) ? cur : undefined
  const ended = !!go && !live
  // the open direction keeps its place by title when the answer changes; the agent's pick when it's gone
  const title = useRef<string>(undefined)
  const at = Math.max(0, ds.findIndex((x) => x.title === (go && live ? go.dir : title.current)))
  const d = ds[dir] ?? ds[at] ?? ds[0]
  useEffect(() => { setDir(Math.max(0, ds.findIndex((x) => x.title === (go && live ? go.dir : title.current)))) }, [ds]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { title.current = d?.title }, [d?.title])
  // what the agent dropped since the last answer (a running step of the go too): struck through, then gone after 2.4 s
  const prev = useRef<{ ds: Direction[]; go?: Go }>(undefined)
  useEffect(() => {
    const was = prev.current; prev.current = { ds, go }
    if (!was || !was.ds.length) return
    const now = new Set(ds.flatMap((x) => x.steps.map((m) => m.text)))
    const run = new Set((was.go?.steps ?? []).filter((x) => x.state === 'started' || x.state === 'running' || x.state === 'held').map((x) => x.text))
    const dropped: Gone[] = was.ds.flatMap((x) => x.title !== (title.current ?? x.title) && !run.size ? [] : x.steps.filter((m) => !now.has(m.text)).map((m) => ({ dir: x.title, text: m.text, act: m.act, was: run.has(m.text) ? 'running' as const : 'offered' as const })))
    if (!dropped.length) return
    setGone((g) => [...g, ...dropped])
    const t = setTimeout(() => setGone((g) => g.filter((x) => !dropped.includes(x))), 2400)
    return () => clearTimeout(t)
  }, [ds]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setPicks({}) // nothing decided for you: the agent's pick is marked, but only your click decides
    setChecked({})
  }, [q.data?.steps, d?.title]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = d?.steps ?? []
  const on = (i: number) => list[i].need === 'must' || (checked[i] ?? list[i].need === 'should')
  const going = list.filter((x, i) => x.act !== 'decide' && on(i))
  // as the server plans it (moves.ts planGo): what is listed after agent work waits for that work, so this Go doesn't publish
  const firstAgent = list.findIndex((x, i) => x.act === 'agent' && on(i))
  const now = (i: number) => on(i) && !(firstAgent >= 0 && i > firstAgent && ['publish', 'action', 'handover'].includes(list[i].act))
  const publishing = list.filter((x, i) => x.act === 'publish' && now(i))
  const decided = list.filter((x, i) => x.act === 'decide' && picks[i] !== undefined).length
  const unanswered = list.filter((x, i) => x.act === 'decide' && x.blocking && picks[i] === undefined)
  const pickOf = (i: number, j: number) => setPicks((p) => { const n = { ...p }; if (p[i] === j) delete n[i]; else n[i] = j; return n })
  // not read yet: its place is held (a quiet bar), so the box under it doesn't jump when the moves arrive
  if (!ds.length && !go) return q.data === undefined ? <div aria-hidden className="h-7 animate-pulse bg-fill/50" /> : null
  const send = () => {
    if (!d || sending || live) return
    if (publishing.length && armed !== 'go') return arm('go', () => {})
    if (armed) arm(armed, () => {})
    setSending(true)
    setOpt({ id: 'mine', dir: d.title, at: new Date(Date.now() - 2000).toISOString(), results: [],
      steps: list.flatMap((m, i) => (m.act !== 'decide' && on(i) ? [{ i, act: m.act, text: m.text, state: m.act === 'agent' ? 'sent' as const : 'started' as const }] : [])) })
    api(replyUrl.replace(/\/reply$/, '/go'), { turn: q.data?.turn, dir: ds.indexOf(d), direction: d, ticked: checked, picks, text: '' })
      .then(() => void q.refetch(), (e: Error) => { setOpt(undefined); toast(e.message, 'error'); void q.refetch() }).finally(() => setSending(false)) // refused for an older turn: the card shows the moves as they are now
  }
  const waits = go?.steps.filter((x) => x.watch) ?? [], over = waits.filter((x) => x.state === 'done' || x.state === 'failed').length
  const label = ended ? 'Go again' : 'Go'
  const sum = d && (ds.length > 1 || going.some((m) => m.act !== 'agent')) ? summary(d, now) : ''
  // the go's holder, from the url it is read at: /prs/<id>/next or /exec/<run>/next
  const key = nextUrl.startsWith('/exec/') ? `exec:${nextUrl.split('/')[2]}` : decodeURIComponent(nextUrl.split('/')[2])
  const retry = (text: string) => api('/go/retry', { key, text }).then(() => { toast('Running it again'); void q.refetch() }, (e: Error) => toast(e.message, 'error'))
  const tracked = go && live ? go : undefined // followed in place, step by step, even once the agent answered again
  return (
    <div className="space-y-1.5">
      {d && <Moves headed={headed} onRetry={retry} ds={ds} dir={ds.indexOf(d)} onDir={(k) => !live && setDir(k)} on={on} picks={picks} onPick={pickOf} onToggle={(i) => setChecked((c) => ({ ...c, [i]: !on(i) }))} track={tracked ?? (ended && d.title === go!.dir ? go : undefined)} gone={gone} />}
      {/* the Go, until it goes: then each row says how it stands */}
      {/* its row stays while a go runs (empty: the rows report), so nothing under it moves when Go is pressed or ends */}
      <div className="flex min-h-7 items-center justify-end gap-2">
        {!live && q.data?.steps?.dropped?.length ? <span className="mr-auto text-micro text-fg-4" title={q.data.steps.dropped.join('\n')}>{q.data.steps.dropped.length} left out</span> : null}
        {busy && !live && <span className="mr-auto inline-flex items-center gap-1.5 text-micro text-run-text"><LoaderCircle className="size-3 animate-spin" />the agent is working: these may change</span>}
        {/* while it runs the row says where the go stands: empty, it read as a hole in the box */}
        {live && go && <span className="mr-auto inline-flex items-center gap-1.5 text-micro text-fg-3"><LoaderCircle className="size-3 animate-spin text-run-text" /><span className="max-w-64 truncate text-fg-2">{go.dir === 'Next' ? 'Your go' : go.dir}</span>{go.steps.filter((x) => x.state === 'done').length} of {go.steps.length} steps done{go.steps.some((x) => x.state === 'failed') ? ` · ${go.steps.filter((x) => x.state === 'failed').length} failed` : ''}</span>}
        {live ? null : d && (
          <>
            <span className="truncate text-micro text-fg-3">{[decided > 0 && `${decided} decided`, sum].filter(Boolean).join(' · ')}</span>
            <button onClick={send} disabled={sending || busy || !!unanswered.length} title={unanswered.length ? `Pick: ${unanswered.map((x) => x.text).join('; ')}` : undefined}
                    className={`relative isolate inline-flex min-w-24 shrink-0 items-center justify-center gap-1.5 overflow-hidden btn-primary btn-sm ${publishing.length ? '!bg-ok' : ''} ${armed === 'go' ? armedCls : ''}`}>
              {sending ? <LoaderCircle className="size-3.5 animate-spin" /> : publishing.length ? <Upload className="size-3.5" /> : <Play className="size-3.5" />}
              {armed === 'go' ? <ArmLabel>Confirm</ArmLabel> : label}
              {armed === 'go' && <ArmBar on="color" />}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

/** The moves an older response offered: folded to one line, opened read-only; the one you went with marked. */
export function PastMoves({ ds, chose }: { ds: Direction[]; chose?: string }) {
  const [open, setOpen] = useState(false)
  if (!ds.length || (ds.length === 1 && ds[0].title === 'Next' && ds[0].steps.length === 0)) return null
  return (
    <div className="mt-2">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="btn-ghost btn-sm inline-flex flex-wrap items-center gap-1.5 !px-1.5 text-micro text-fg-3">
        <Split className="size-3" />{ds.length > 1 ? `Offered ${ds.length} ways` : ds[0].title === 'Next' ? `Offered ${ds[0].steps.length} step${ds[0].steps.length === 1 ? '' : 's'}` : `Offered: ${ds[0].title}`}
        {chose && <span className="rounded-full bg-ok/10 px-1.5 text-ok-text">you went with {chose === 'Next' ? 'it' : chose}</span>}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 animate-[detail-in_200ms_var(--ease-snappy)]">
          {ds.map((d, k) => (
            <li key={k} className="rounded-ctl px-2 py-1.5 ring-1 ring-line">
              {(ds.length > 1 || d.title !== 'Next') && <p className="text-small font-medium text-fg-2">{d.title}</p>}
              <ul className="mt-0.5 space-y-0.5">
                {d.steps.map((m, i) => { const A = ACT[m.act]; return (
                  <li key={i} className="flex items-center gap-1.5 text-meta text-fg-3">
                    <span className={`inline-grid size-4 shrink-0 place-items-center rounded-chip ${A.tone}`}><A.icon className="size-2.5" /></span>
                    <span className="min-w-0 flex-1 truncate">{m.text}</span><span className="label">{m.need}</span>
                  </li>
                ) })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Feed = { at: string; kind: string; text: string; lane?: string; moves?: Direction[] }[]
/**
 * What goes under each of the agent's messages (ActivityFeed's `after`): under its latest answer the live moves to go
 * with, under an older one what it offered, folded, and which way you went (your next words start "I chose: …").
 */
export function movesUnder(feed: Feed) {
  const main = feed.filter((a) => !a.lane)
  const last = main.findLast((a) => a.kind === 'result')
  return (a: Feed[number]) => {
    // the latest answer's are the live panel's (above the box), never twice
    if (a.kind !== 'result' || a.lane || a === last || !a.moves?.length) return null
    const said = main.slice(main.indexOf(a) + 1).find((x) => x.kind === 'you')?.text
    return <PastMoves ds={a.moves} chose={/^I chose: (.+?)\.(\n|$)/.exec(said ?? '')?.[1]} />
  }
}
