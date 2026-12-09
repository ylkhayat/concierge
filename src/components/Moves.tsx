import { ArrowRightLeft, Check, CircleDashed, Eye, LoaderCircle, Play, Sparkles, Split, Terminal, Upload, X, Zap, type LucideIcon } from 'lucide-react'
import { ArmBar, ArmLabel, armedCls, useArm } from '../arm.tsx'
import type { Act, Direction, Go, Move, Need } from '../../server/moves.ts'
import type { NextSteps } from '../../server/next.ts'
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { Pick } from '../ui/Pick.tsx'
import { useEffect, useState } from 'react'

/**
 * The agent's next moves (moves.ts): its directions as cards you choose between, the chosen one open with its steps.
 * Each step wears its action (what Concierge will do with it) and its need (a must is kept, a should is on, a could is
 * off until you turn it on); its detail line is drawn from the step's own fields, never from prose. After Go the same
 * card follows what runs (GoTrack).
 */
export const ACT: Record<Act, { icon: LucideIcon; label: string; tone: string }> = {
  agent: { icon: Sparkles, label: 'agent', tone: 'bg-accent/10 text-accent-text' },
  job: { icon: Terminal, label: 'job', tone: 'bg-run/10 text-run-text' },
  watch: { icon: Eye, label: 'watch', tone: 'bg-wait/15 text-wait-text' },
  handover: { icon: ArrowRightLeft, label: 'hand over', tone: 'bg-accent/10 text-accent-text' },
  publish: { icon: Upload, label: 'publish', tone: 'bg-ok/10 text-ok-text' },
  action: { icon: Zap, label: 'action', tone: 'bg-run/10 text-run-text' },
  decide: { icon: Split, label: 'decide', tone: 'bg-wait/15 text-wait-text' },
}
const NEED: Record<Need, string> = { must: 'text-fg-1', should: 'text-fg-2', could: 'text-fg-3' }

type Jobs = { on: string; hosts: { name: string; up: boolean; here: boolean }[] }
const ref = (r?: string) => r?.replace(/^origin\//, '')

/** A step's detail, from its fields: where, at what, for how long. */
function detail(m: Move, jobs?: Jobs): string | undefined {
  switch (m.act) {
    case 'job': return [`at ${ref(m.at) ?? 'this branch'}`, `on ${m.on === 'vpn' || !m.on ? `${jobs?.on ?? 'the jobs machine'}${m.on === 'vpn' ? ' (VPN)' : ''}` : m.on}`, m.for && `up to ${m.for} min`].filter(Boolean).join(' · ')
    case 'watch': return m.cond ? `until ${m.cond === 'merged' ? 'merged' : 'CI is green'}${m.pr ? ` on #${m.pr}` : ''}${m.for ? ` · up to ${m.for} min` : ''}` : m.check && `until \`${m.check.slice(0, 80)}\` holds`
    case 'handover': return m.to === 'new' ? 'to a new ticket' : `to ${m.to}`
    case 'action': return m.action
    case 'publish': return m.force ? 'force-push with lease: the branch was rebased' : undefined
    default: return undefined
  }
}

/** What a direction will set going, said on its Go button and its folded line: "2 jobs, then the agent". */
export function summary(d: Direction, on: (i: number) => boolean): string {
  const n = (a: Act) => d.steps.filter((m, i) => m.act === a && on(i)).length
  const parts = [n('job') && `${n('job')} job${n('job') > 1 ? 's' : ''}`, n('watch') && `${n('watch')} watch${n('watch') > 1 ? 'es' : ''}`, n('handover') && 'hand-over', n('publish') && 'publish', n('action') && `${n('action')} action${n('action') > 1 ? 's' : ''}`].filter(Boolean)
  const agent = n('agent') > 0 || d.steps.some((m) => m.act === 'decide')
  return [...parts, agent && (parts.length ? 'then the agent' : 'the agent')].filter(Boolean).join(', ').replace(/, then/, ', then')
}

export function Moves({ ds, dir, onDir, on, onToggle, picks, onPick }: {
  ds: Direction[]; dir: number; onDir: (i: number) => void
  on: (i: number) => boolean; onToggle: (i: number) => void
  picks: Record<number, number>; onPick: (i: number, j: number) => void
}) {
  const vpn = ds[dir]?.steps.some((m) => m.act === 'job' && (m.on === 'vpn' || !m.on))
  const jobs = useApi<{ jobs?: Jobs }>(vpn ? '/running' : undefined, { staleTime: 30_000 }).data?.jobs
  const jobsOn = (h: Jobs['hosts'][number]) => api('/settings', { jobMachine: h.here ? '' : h.name }).then(() => refresh('/running'))
  return (
    <div className="space-y-1" role="radiogroup" aria-label="The agent's directions">
      {ds.map((d, k) => {
        const open = k === dir, lone = ds.length === 1 // one way only: no choosing, so no radio and no "pick"
        const bare = lone && d.title === 'Next' && !d.why // an older checklist: just its steps
        return (
          <section key={k} className={`rounded-ctl transition-colors duration-200 ${bare ? '' : open ? 'bg-surface-1 ring-1 ring-inset ring-accent/40' : 'ring-1 ring-inset ring-line hover:ring-line-strong'}`}>
            {!bare && <button role="radio" aria-checked={open} onClick={() => onDir(k)} disabled={lone} className="btn-ghost flex w-full items-center gap-2 rounded-ctl px-2.5 py-1.5 text-left disabled:cursor-default">
              {!lone && <span className={`grid size-3 shrink-0 place-items-center rounded-full ring-1 transition-colors ${open ? 'bg-accent ring-accent' : 'ring-line-strong'}`}>{open && <span className="size-1.5 rounded-full bg-surface-1" />}</span>}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 text-small font-semibold text-fg-1">{d.title}
                  {d.recommended && !lone && <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 label text-accent-text"><Sparkles className="size-2.5" />agent’s pick</span>}
                </span>
                {open ? d.why && <span className="block text-meta text-fg-3">{d.why}</span>
                  : <span className="mt-0.5 flex flex-wrap items-center gap-1">
                      {d.steps.map((m, i) => { const A = ACT[m.act]; return <span key={i} title={`${m.need}: ${m.text}`} className={`inline-grid size-4 place-items-center rounded-chip ${A.tone} ${m.need === 'could' ? 'opacity-50' : ''}`}><A.icon className="size-2.5" /></span> })}
                      <span className="ml-1 text-micro text-fg-3">{summary(d, (i) => d.steps[i].need !== 'could')}</span>
                    </span>}
              </span>
            </button>}
            {open && (
              <ol className={`animate-[detail-in_200ms_var(--ease-snappy)] ${bare ? '' : 'px-1.5 pb-1.5'}`}>
                {d.steps.map((m, i) => {
                  const A = ACT[m.act], kept = on(i), info = detail(m, jobs)
                  return (
                    <li key={i} className={`group flex items-start gap-2 rounded-ctl px-1 py-1 transition-colors ${kept ? '' : 'opacity-60'} hover:bg-hover`}>
                      <span className={`mt-0.5 inline-grid size-4 shrink-0 place-items-center rounded-chip ${A.tone}`} title={A.label}><A.icon className="size-2.5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className={`text-small ${NEED[m.need]}`}>{m.text}</span>
                        {info && <span className="block font-mono text-micro text-fg-3">{info}</span>}
                        {!!m.needs?.length && <span className="mt-0.5 flex flex-wrap gap-1">{m.needs.map((n) => <span key={n} className="rounded-full bg-wait/10 px-1.5 text-micro text-wait-text" title="A condition the agent found it needs">{n}</span>)}</span>}
                        {m.why && <span className="block text-meta text-fg-3">{m.why}</span>}
                        {m.act === 'decide' && <Pick wrap label={m.text} className="mt-1" value={picks[i]} onChange={(j) => onPick(i, j)}
                          options={(m.options ?? []).map((o, j) => ({ value: j, hint: o.recommended ? 'The agent’s pick' : undefined, label: <>{o.recommended && <Sparkles className="mr-1 inline size-3 align-[-2px] text-accent-text" />}{o.label}</> }))} />}
                        {m.act === 'job' && (m.on === 'vpn' || !m.on) && jobs && jobs.hosts.length > 1 && (
                          <span className="mt-1 flex flex-wrap items-center gap-1">
                            {jobs.hosts.map((h) => <button key={h.name} disabled={!h.up} onClick={() => jobs.on !== h.name && void jobsOn(h)} aria-pressed={jobs.on === h.name}
                              title={h.up ? `Run jobs on ${h.name} (the machine on your VPN)` : `${h.name} doesn't answer`}
                              className={`btn-ghost btn-sm inline-flex items-center gap-1 !py-0 text-micro ${jobs.on === h.name ? 'bg-run/15 font-semibold text-run-text' : ''}`}>
                              <span className={`size-1.5 rounded-full ${h.up ? 'bg-ok' : 'bg-fg-4'}`} />{h.name}</button>)}
                          </span>
                        )}
                      </span>
                      {m.act !== 'decide' && (m.need === 'must'
                        ? <span className="mt-0.5 label text-fg-3" title="The direction needs it">must</span>
                        : <button onClick={() => onToggle(i)} aria-pressed={kept} title={kept ? 'Leave it out' : 'Include it'}
                            className={`btn-ghost btn-sm !px-1.5 !py-0 label ${kept ? 'text-accent-text' : 'text-fg-3'}`}>{kept ? <><Check className="mr-0.5 inline size-2.5" />{m.need}</> : m.need}</button>)}
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        )
      })}
    </div>
  )
}

const STATE: Record<Go['steps'][number]['state'], { icon: LucideIcon; tone: string; label: string; spin?: boolean }> = {
  started: { icon: CircleDashed, tone: 'text-fg-3', label: 'starting' },
  running: { icon: LoaderCircle, tone: 'text-run-text', label: 'running', spin: true },
  held: { icon: CircleDashed, tone: 'text-fg-3', label: 'waits' },
  sent: { icon: Check, tone: 'text-accent-text', label: 'with the agent' },
  done: { icon: Check, tone: 'text-ok-text', label: 'done' },
  failed: { icon: X, tone: 'text-fail-text', label: 'failed' },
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
export function MovesCard({ nextUrl, replyUrl, version, since, toast }: { nextUrl: string; replyUrl: string; version: string; since?: string; toast: (m: string, tone?: 'ok' | 'error') => void }) {
  const path = `${nextUrl}?v=${encodeURIComponent(version)}`
  const q = useApi<{ steps: NextSteps | null; go?: Go; pending?: boolean }>(path, { staleTime: Infinity, placeholderData: (prev) => prev,
    refetchInterval: (x) => (x.state.data?.go?.steps.some((s) => s.state === 'started' || s.state === 'running' || s.state === 'held') ? 5000 : false) })
  // not read yet (no block of its own): asking reads it from the message, once
  useEffect(() => { if (q.data?.pending) void api(nextUrl, {}).then(() => refresh(nextUrl)) }, [q.data?.pending, nextUrl])
  const ds = q.data?.steps?.directions ?? []
  const [dir, setDir] = useState(0)
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [picks, setPicks] = useState<Record<number, number>>({})
  const [sending, setSending] = useState(false)
  const { armed, arm } = useArm()
  const d = ds[dir] ?? ds[0]
  useEffect(() => { setDir(0) }, [q.data?.steps])
  useEffect(() => {
    setPicks(Object.fromEntries((d?.steps ?? []).map((x, i) => [i, x.act === 'decide' ? (x.options ?? []).findIndex((o) => o.recommended) : -1]).filter(([, j]) => j >= 0)))
    setChecked({})
  }, [q.data?.steps, dir]) // eslint-disable-line react-hooks/exhaustive-deps
  // the go made from this answer stays shown, ended or not; one under way shows wherever it came from
  const live = !!q.data?.go?.steps.some((x) => x.state === 'started' || x.state === 'running' || x.state === 'held')
  // made from this answer: one of its directions, and not before it (a minute's slack: a go and its answer share a second)
  const go = q.data?.go && (live || (!!since && ds.some((x) => x.title === q.data!.go!.dir) && Date.parse(q.data.go.at) > Date.parse(since) - 60_000)) ? q.data.go : undefined
  const ended = !!go && !live
  const list = d?.steps ?? []
  const on = (i: number) => list[i].need === 'must' || (checked[i] ?? list[i].need === 'should')
  const going = list.filter((x, i) => x.act !== 'decide' && on(i))
  const publishing = going.filter((x) => x.act === 'publish')
  const decided = list.filter((x, i) => x.act === 'decide' && picks[i] !== undefined).length
  const unanswered = list.filter((x, i) => x.act === 'decide' && x.blocking && picks[i] === undefined)
  const pickOf = (i: number, j: number) => setPicks((p) => { const n = { ...p }; if (p[i] === j) delete n[i]; else n[i] = j; return n })
  if (!d && !go) return null
  const send = () => {
    if (!d || sending) return
    if (publishing.length && armed !== 'go') return arm('go', () => {})
    if (armed) arm(armed, () => {})
    setSending(true)
    api(replyUrl.replace(/\/reply$/, '/go'), { dir: ds.indexOf(d), direction: d, ticked: checked, picks, text: '' })
      .then(() => { toast(`Going: ${d.title === 'Next' ? 'the agent has it' : d.title}`); refresh(nextUrl) }, (e: Error) => toast(e.message, 'error')).finally(() => setSending(false))
  }
  const label = d && (ds.length === 1 && d.title === 'Next' ? (ended ? 'Go again' : 'Go ahead') : `${ended ? 'Go again' : 'Go'} · ${d.title}`) + (d && (ds.length > 1 || going.some((m) => m.act !== 'agent')) ? `: ${summary(d, on)}` : '')
  return (
    <div className="mt-2 space-y-1.5">
      {go && <GoTrack go={go} />}
      {d && (!go || ended) && <>
        <Moves ds={ds} dir={ds.indexOf(d)} onDir={setDir} on={on} picks={picks} onPick={pickOf} onToggle={(i) => setChecked((c) => ({ ...c, [i]: !on(i) }))} />
        <div className="flex flex-wrap items-center gap-2">
          {q.data?.steps?.source === 'read' && <span className="text-micro text-fg-4" title="The agent didn't hand back moves of its own; these were read from its message">read from its message</span>}
          {!!q.data?.steps?.dropped?.length && <span className="text-micro text-fg-4" title={q.data.steps.dropped.join('\n')}>{q.data.steps.dropped.length} left out</span>}
          {unanswered.length > 0 && <span className="text-meta text-wait-text">Answer {unanswered.map((x) => x.text).join(', ')}</span>}
          <span className="flex-1" />
          {(going.length > 0 || decided > 0) && (
            <button disabled={sending || unanswered.length > 0} onClick={send} title={publishing.length ? `Pushes or posts: ${publishing.map((x) => x.text).join('; ')}` : undefined}
                    className={`relative isolate inline-flex items-center gap-1.5 overflow-hidden btn-primary btn-sm ${publishing.length ? '!bg-ok' : ''} ${armed === 'go' ? armedCls : ''}`}>
              {sending ? <LoaderCircle className="size-3.5 animate-spin" /> : publishing.length ? <Upload className="size-3.5" /> : <Play className="size-3.5" />}
              {armed === 'go' ? <ArmLabel>{`Confirm: ${publishing.length} public step${publishing.length === 1 ? '' : 's'}`}</ArmLabel> : label}
              {armed === 'go' && <ArmBar on="color" />}
            </button>
          )}
        </div>
      </>}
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
export function movesUnder(feed: Feed, live: { nextUrl?: string; replyUrl: string; version: string; toast: (m: string, tone?: 'ok' | 'error') => void }) {
  const main = feed.filter((a) => !a.lane)
  const last = main.findLast((a) => a.kind === 'result')
  return (a: Feed[number]) => {
    if (a.kind !== 'result' || a.lane) return null
    if (a === last && live.nextUrl) return <MovesCard nextUrl={live.nextUrl} replyUrl={live.replyUrl} version={live.version} since={a.at} toast={live.toast} />
    if (!a.moves?.length) return null
    const said = main.slice(main.indexOf(a) + 1).find((x) => x.kind === 'you')?.text
    return <PastMoves ds={a.moves} chose={/^I chose: (.+?)\.(\n|$)/.exec(said ?? '')?.[1]} />
  }
}
