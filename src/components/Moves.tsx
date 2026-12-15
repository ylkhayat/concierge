import {
  ArrowRightLeft,
  Check,
  GitBranchPlus,
  RotateCcw,
  CircleDashed,
  Eye,
  LoaderCircle,
  Lock,
  Play,
  RefreshCw,
  Sparkles,
  Split,
  Terminal,
  Upload,
  X,
  Zap,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from '../toast.ts'
import { ArmLabel, useArm } from '../arm.tsx'
import type { Act, Direction, Go, Move, Need } from '../../server/moves.ts'
import type { Gone, Offered, OfferedStep } from '../../server/contract.ts'
import type { StackStep } from '../../server/stackOffer.ts'
import { api, peek, type ApiError } from '../lib.ts'
import { queryClient, refresh, useApi } from '../query.ts'
import { useAct } from '../act.ts'
import { ActBtn, Btn, Why } from '../design/Btn.tsx'
import { StateBadge } from '../design/StateBadge.tsx'
import { Skeleton, SkeletonBox } from '../design/Skeleton.tsx'
import { cardMode, goLive, listed, type NextView } from '../now.ts'
import { Pick } from '../ui/Pick.tsx'
import { useEffect, useMemo, useState } from 'react'

/**
 * The agent's next moves (moves.ts): its directions as cards you choose between, the chosen one open with its steps.
 * Each step wears its action (what Concierge will do with it) and its need (a must is kept, a should is on, a could is
 * off until you turn it on); its detail line is drawn from the step's own fields, never from prose. After Go the same
 * rows follow what runs, each with its state in place.
 */
/** One brief word on a step's state: how long it has run, or how it ended. */
function brief(state: Go['steps'][number]['state'], at: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60_000)),
    t = m < 1 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
  return state === 'running' ? t : state === 'started' ? 'starting' : state === 'sent' ? 'with agent' : state
}

export const ACT: Record<Act, { icon: LucideIcon; label: string; tone: string; text: string }> = {
  agent: { icon: Sparkles, label: 'agent', tone: 'bg-accent/10 text-accent-text', text: 'text-accent-text' },
  job: { icon: Terminal, label: 'job', tone: 'bg-run/10 text-run-text', text: 'text-run-text' },
  watch: { icon: Eye, label: 'watch', tone: 'bg-wait/15 text-wait-text', text: 'text-wait-text' },
  side: { icon: GitBranchPlus, label: 'side quest', tone: 'bg-run/10 text-run-text', text: 'text-run-text' },
  handover: {
    icon: ArrowRightLeft,
    label: 'hand over',
    tone: 'bg-accent/10 text-accent-text',
    text: 'text-accent-text',
  },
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
    case 'job':
      return [
        `at ${ref(m.at) ?? 'this branch'}`,
        `on ${m.on === 'vpn' || !m.on ? `${jobs?.on ?? 'the jobs machine'}${m.on === 'vpn' ? ' (VPN)' : ''}` : m.on}`,
        m.for && `up to ${m.for} min`,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'watch':
      return m.cond
        ? `until ${m.cond === 'merged' ? 'merged' : 'CI is green'}${m.pr ? ` on #${m.pr}` : ''}${m.for ? ` · up to ${m.for} min` : ''}`
        : m.check && `until \`${m.check.slice(0, 80)}\` holds`
    case 'side':
      return `a fresh agent · from ${ref(m.at) ?? 'the default branch'}`
    case 'handover':
      return m.to === 'new' ? 'to a new ticket' : `to ${m.to}`
    case 'action':
      return m.action
    case 'publish':
      return m.force ? 'force-push with lease: the branch was rebased' : undefined
    default:
      return undefined
  }
}

/** What a direction will set going, said beside its Go and on its folded line: "2 jobs, then the agent". */
export function summary(d: Direction, on: (i: number) => boolean): string {
  const n = (a: Act) => d.steps.filter((m, i) => m.act === a && on(i)).length
  const parts = [
    n('job') && `${n('job')} job${n('job') > 1 ? 's' : ''}`,
    n('watch') && `${n('watch')} watch${n('watch') > 1 ? 'es' : ''}`,
    n('side') && `${n('side')} side quest${n('side') > 1 ? 's' : ''}`,
    n('handover') && 'hand-over',
    n('publish') && 'publish',
    n('action') && `${n('action')} action${n('action') > 1 ? 's' : ''}`,
  ].filter(Boolean)
  const agent = n('agent') > 0 || d.steps.some((m) => m.act === 'decide')
  return [...parts, agent && (parts.length ? 'then the agent' : 'the agent')]
    .filter(Boolean)
    .join(', ')
    .replace(/, then/, ', then')
}

/** Concierge's own direction (a rule over the facts: rebase, publish, fix CI), not the agent's: one step, one press, nothing to tick. */
// Concierge's own single step carries its Go on its row only when it is the one thing offered. Beside other directions
// it is one of the choices, with the one Go under them all: two Go buttons in one card read as two things to press
const onePress = (d: Offered, all: Offered[]) =>
  all.length === 1 && d.by === 'concierge' && d.steps.length === 1 && d.steps[0].act !== 'decide'
const ByConcierge = () => (
  <span
    className="inline-flex shrink-0 items-center rounded-full bg-fill px-1.5 label text-fg-3"
    title="Offered by Concierge from how things stand now, not by the agent"
  >
    Concierge
  </span>
)

type Track = { go: Go; live: boolean; retry?: { key: string; done: (g?: Go) => void } }
/** What a step of a go under way (or ended) shows at its end: its output, Retry when it failed, and one word on how it stands. */
function StepEnd({
  m,
  st,
  at,
  retry,
  out,
  onOut,
}: {
  m: Move
  st: Go['steps'][number]
  at: string
  retry?: Track['retry']
  out: boolean
  onOut: () => void
}) {
  const S = STATE[st.state]
  return (
    <>
      {st.log && (
        <Btn
          variant="ghost"
          size="sm"
          icon={Terminal}
          iconClass="size-3"
          label="Its output"
          onClick={(e) => {
            e.stopPropagation()
            onOut()
          }}
          aria-expanded={out}
          className="!px-1 !py-0 text-fg-3"
        />
      )}
      {st.state === 'failed' && retry && (m.act === 'job' || m.act === 'watch') && (
        <ActBtn
          variant="ghost"
          size="sm"
          icon={RotateCcw}
          iconClass="size-3"
          className="!px-1.5 !py-0 text-micro text-fg-2"
          title="Run it again, as it was: its end wakes the agent"
          run={() => api('/go/retry', { key: retry.key, text: m.text }) as Promise<{ go?: Go }>}
          onDone={(r) => retry.done(r.go)}
        >
          Retry
        </ActBtn>
      )}
      {/* how it stands, on a pill; why, on hover: the row keeps its place and its words whatever happened to it */}
      <StateBadge
        tone={
          st.state === 'failed'
            ? 'fail'
            : st.state === 'done'
              ? 'ok'
              : st.state === 'running' || st.state === 'started'
                ? 'run'
                : 'idle'
        }
        label={brief(st.state, at)}
        title={st.note ? `${m.text.length > 44 ? `${m.text.slice(0, 43)}…` : m.text}` : undefined}
        at={st.note ? S.label : undefined}
        detail={st.note}
        hint={
          st.state === 'failed'
            ? 'Nothing after it ran. Its way past shows as a new direction when there is one.'
            : undefined
        }
      />
    </>
  )
}

export function Moves({
  ds,
  open,
  onOpen,
  on,
  onToggle,
  picks,
  onPick,
  track,
  press,
  headed,
}: {
  headed?: boolean // the card above already says the one direction's title
  ds: Offered[]
  open?: string
  onOpen: (title: string) => void // the open direction, by its title
  on: (i: number) => boolean
  onToggle: (i: number) => void
  picks: Record<number, number>
  onPick: (i: number, j: number) => void
  track?: Track // a go and the direction it was made from: each of its rows shows its step's state in place of its choice
  press?: { go: (d: Offered) => void; busy?: string; armed?: string } // Concierge's one-step directions: their own Go on the row
}) {
  const [out, setOut] = useState<string>() // the step whose output shows
  const shown = ds.find((d) => d.title === open)
  const vpn = shown?.steps.some((m) => m.act === 'job' && (m.on === 'vpn' || !m.on))
  const jobs = useApi<{ jobs?: Jobs }>(vpn ? '/running' : undefined, { staleTime: 30_000 }).data?.jobs
  // a refusal is said: the choice used to stay as it was with no word why
  const jobsOn = (h: Jobs['hosts'][number]) =>
    api('/settings', { jobMachine: h.here ? '' : h.name }).then(
      () => refresh('/running'),
      (e: Error) => toast(e.message, 'error'),
    )
  const choose = ds.filter((d) => !onePress(d, ds))
  const stOf = (d: Offered, m: Move) =>
    track && track.go.dir === d.title ? track.go.steps.find((x) => x.text === m.text) : undefined
  return (
    <div className="space-y-0.5" role="radiogroup" aria-label="The directions offered">
      {ds.map((d) => {
        if (onePress(d, ds)) {
          // Concierge's own: what it will do, and its Go right there (a go made from it shows its state in the button's place)
          const m = d.steps[0],
            A = ACT[m.act],
            st = stOf(d, m),
            info = detail(m)
          return (
            <section key={d.title} className="flex items-start gap-2 rounded-ctl px-2 py-1">
              <span
                className={`mt-0.5 grid size-4 shrink-0 place-items-center ${st ? STATE[st.state].tone : A.text}`}
                title={st ? STATE[st.state].label : A.label}
              >
                {st ? (
                  (() => {
                    const S = STATE[st.state]
                    return <S.icon className={`size-3.5 ${S.spin ? 'animate-spin' : ''}`} />
                  })()
                ) : (
                  <A.icon className="size-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 text-small font-medium text-fg-1">
                  {d.title}
                  <ByConcierge />
                </span>
                {(d.why || info) && (
                  <span className="block truncate text-micro text-fg-3" title={d.why}>
                    {[d.why, info].filter(Boolean).join(' · ')}
                  </span>
                )}
                {st?.note && (
                  <span
                    className={`line-clamp-2 text-micro ${st.state === 'failed' ? 'text-fail-text' : 'text-fg-3'}`}
                    title={st.note}
                  >
                    {st.note}
                  </span>
                )}
                {out === m.text && st?.log && <JobTail log={st.log} on={st.on} live={st.state === 'running'} />}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-micro tabular-nums">
                {/* under way, or failed: how it stands. Ended, it can go again (the same conflict may come back) */}
                {st && (track!.live || st.state === 'failed') && (
                  <StepEnd
                    m={m}
                    st={st}
                    at={track!.go.at}
                    retry={track!.retry}
                    out={out === m.text}
                    onOut={() => setOut(out === m.text ? undefined : m.text)}
                  />
                )}
                {press && !(st && track!.live) && (
                  <Btn
                    variant="primary"
                    size="sm"
                    icon={m.act === 'publish' ? Upload : Play}
                    className={`min-w-16 ${m.act === 'publish' ? '!bg-ok' : ''}`}
                    busy={press.busy === d.title}
                    armed={press.armed === d.title}
                    onClick={() => press.go(d)}
                  >
                    {press.armed === d.title ? <ArmLabel>Confirm</ArmLabel> : st ? 'Go again' : 'Go'}
                  </Btn>
                )}
              </span>
            </section>
          )
        }
        const isOpen = d.title === open,
          lone = choose.length === 1 // one way only: no choosing, so no radio and no "pick"
        const bare = lone && ds.length === 1 && (d.title === 'Next' || !!headed) && !d.why // an older checklist: just its steps
        return (
          <section
            key={d.title}
            className={`rounded-ctl transition-colors duration-200 ${bare || lone ? '' : isOpen ? 'bg-fill' : 'hover:bg-hover'}`}
          >
            {!bare && (
              <button
                role="radio"
                aria-checked={isOpen}
                onClick={() => onOpen(d.title)}
                disabled={lone}
                className="btn-ghost flex w-full items-center gap-2 rounded-ctl px-2 py-1 text-left disabled:cursor-default disabled:opacity-100"
              >
                {!lone && (
                  <span
                    className={`grid size-3 shrink-0 place-items-center rounded-full ring-1 transition-colors ${isOpen ? 'bg-accent ring-accent' : 'ring-line-strong'}`}
                  >
                    {isOpen && <span className="size-1.5 rounded-full bg-surface-1" />}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5 text-small font-medium text-fg-1">
                    {d.title}
                    {d.by === 'concierge' ? (
                      <ByConcierge />
                    ) : (
                      d.recommended &&
                      !lone && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 label text-accent-text">
                          <Sparkles className="size-2.5" />
                          agent’s pick
                        </span>
                      )
                    )}
                  </span>
                  {isOpen ? (
                    d.why && (
                      <span className="block truncate text-micro text-fg-3" title={d.why}>
                        {d.why}
                      </span>
                    )
                  ) : (
                    <span
                      className="block truncate text-micro text-fg-3"
                      title={d.steps.map((m) => `${m.need}: ${m.text}`).join('\n')}
                    >
                      {summary(d, (i) => d.steps[i].need !== 'could')}
                    </span>
                  )}
                </span>
              </button>
            )}
            {isOpen && (
              <ol className={bare ? '' : 'px-1 pb-1'}>
                {d.steps.map((m: OfferedStep, i) => {
                  const A = ACT[m.act],
                    kept = on(i),
                    info = detail(m, jobs)
                  // its own progress, by its text: the agent may have re-sent the same step in a new answer while it runs
                  const st = stOf(d, m),
                    S = st && STATE[st.state],
                    ended = st && (st.state === 'done' || st.state === 'cancelled')
                  const going = !!track && track.go.dir === d.title
                  const toggles = !going && m.act !== 'decide' && m.need !== 'must'
                  // it waits on another step of this direction: there, dimmed, and said (it used to read "waits")
                  const waits = !!m.after && (!st || st.state === 'held')
                  const stk = (m as StackStep).order !== undefined,
                    from = (m as StackStep).from ?? []
                  return (
                    <li
                      key={m.id ?? m.text}
                      role={toggles ? 'checkbox' : undefined}
                      aria-checked={toggles ? kept : undefined}
                      tabIndex={toggles ? 0 : undefined}
                      onClick={toggles ? () => onToggle(i) : undefined}
                      onKeyDown={
                        toggles
                          ? (e) => {
                              if (e.key === ' ' || e.key === 'Enter') {
                                e.preventDefault()
                                onToggle(i)
                              }
                            }
                          : undefined
                      }
                      className={`group flex items-start gap-2 rounded-ctl px-1 py-1 transition-[background-color,opacity] duration-300 ${ended || waits ? 'opacity-60' : kept || st ? '' : 'opacity-50'} ${toggles ? 'cursor-pointer hover:bg-hover' : ''}`}
                    >
                      {/* one icon: what kind of step it is, and once it goes, how it is doing */}
                      <span
                        className={`mt-px grid size-4 shrink-0 place-items-center ${S ? S.tone : kept ? A.text : 'text-fg-4'}`}
                        title={S ? S.label : A.label}
                      >
                        {S ? (
                          <S.icon className={`size-3.5 ${S.spin ? 'animate-spin' : ''}`} />
                        ) : (
                          <A.icon className="size-3.5" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        {/* a stack's step is two lines at most: the PRs it stands for first (two, then "+n"), then what it does */}
                        <span
                          className={`text-small leading-snug ${stk ? 'flex min-w-0 items-center gap-1.5' : 'block'} ${ended ? 'text-fg-3' : kept || st ? 'text-fg-1' : 'text-fg-3'}`}
                          title={stk ? m.text : undefined}
                        >
                          {from.slice(0, 2).map((f, k) => (
                            <span
                              key={k}
                              className="shrink-0 rounded-full bg-fill px-1.5 font-mono text-micro text-fg-2"
                              title={f.pr ? `From #${f.pr}: ${f.text}` : `From the stack's agent: ${f.text}`}
                            >
                              {f.pr ? `#${f.pr}` : 'stack'}
                            </span>
                          ))}
                          {from.length > 2 && (
                            <span
                              className="shrink-0 rounded-full bg-fill px-1.5 font-mono text-micro text-fg-3"
                              title={from
                                .slice(2)
                                .map((f) => `#${f.pr}: ${f.text}`)
                                .join('\n')}
                            >
                              +{from.length - 2}
                            </span>
                          )}
                          {stk ? <span className="min-w-0 truncate">{m.text}</span> : m.text}
                        </span>
                        {/* in words: its kind, how needed (until it goes), where */}
                        <span className="flex min-w-0 items-center gap-1.5 text-micro text-fg-4">
                          {/* a stack's plan: its place in the run (the same number runs together), and the PR steps it stands for */}
                          {(m as StackStep).order !== undefined && (
                            <span
                              className="font-mono tabular-nums text-fg-3"
                              title="Its place in the run: steps with the same number run at the same time"
                            >
                              {(m as StackStep).order}
                            </span>
                          )}
                          {(m as StackStep).order !== undefined && <span aria-hidden>·</span>}
                          <span className={ended ? '' : A.text}>{A.label}</span>
                          {!st && (
                            <>
                              <span aria-hidden>·</span>
                              <span className={NEED_TONE[m.need]}>{m.need}</span>
                            </>
                          )}
                          {info && (
                            <>
                              <span aria-hidden>·</span>
                              <span className="truncate font-mono">{info}</span>
                            </>
                          )}
                          {waits && stk && (
                            <>
                              <span aria-hidden>·</span>
                              <span className="min-w-0 truncate text-fg-3" title={m.after}>
                                after: {m.after}
                              </span>
                            </>
                          )}
                        </span>
                        {waits && !stk && (
                          <span className="block truncate text-micro text-fg-3" title={m.after}>
                            after: {m.after}
                          </span>
                        )}
                        {!st && !!m.needs?.length && (
                          <span className="mt-0.5 flex flex-wrap gap-1">
                            {m.needs.map((n) => (
                              <span
                                key={n}
                                className="rounded-full bg-wait/10 px-1.5 text-micro text-wait-text"
                                title="A condition the agent found it needs"
                              >
                                {n}
                              </span>
                            ))}
                          </span>
                        )}
                        {m.why && !st && !stk && (
                          <span className="block truncate text-micro text-fg-3" title={m.why}>
                            {m.why}
                          </span>
                        )}
                        {out === m.text && st?.log && <JobTail log={st.log} on={st.on} live={st.state === 'running'} />}
                        {m.act === 'decide' && !going && (
                          <Pick
                            wrap
                            label={m.text}
                            className="mt-1"
                            value={picks[i]}
                            onChange={(j) => onPick(i, j)}
                            options={(m.options ?? []).map((o, j) => ({
                              value: j,
                              hint: o.recommended ? 'The agent’s pick' : undefined,
                              label: (
                                <>
                                  {o.recommended && (
                                    <Sparkles className="mr-1 inline size-3 align-[-2px] text-accent-text" />
                                  )}
                                  {o.label}
                                </>
                              ),
                            }))}
                          />
                        )}
                        {m.act === 'job' && !going && (m.on === 'vpn' || !m.on) && jobs && jobs.hosts.length > 1 && (
                          <span className="mt-1 flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            {jobs.hosts.map((h) => (
                              <button
                                key={h.name}
                                disabled={!h.up}
                                onClick={() => jobs.on !== h.name && void jobsOn(h)}
                                aria-pressed={jobs.on === h.name}
                                title={
                                  h.up ? `Run jobs on ${h.name} (the machine on your VPN)` : `${h.name} doesn't answer`
                                }
                                className={`btn-ghost btn-sm inline-flex items-center gap-1 !py-0 text-micro ${jobs.on === h.name ? 'bg-run/15 font-semibold text-run-text' : ''}`}
                              >
                                <span className={`size-1.5 rounded-full ${h.up ? 'bg-ok' : 'bg-fg-4'}`} />
                                {h.name}
                              </button>
                            ))}
                          </span>
                        )}
                      </span>
                      {/* the end: whether it goes (before Go), or one brief word on how it stands */}
                      <span
                        className="mt-px flex h-4 shrink-0 items-center justify-end gap-1.5 text-micro tabular-nums"
                        onClick={st ? (e) => e.stopPropagation() : undefined}
                      >
                        {st ? (
                          <StepEnd
                            m={m}
                            st={st}
                            at={track!.go.at}
                            retry={track!.retry}
                            out={out === m.text}
                            onOut={() => setOut(out === m.text ? undefined : m.text)}
                          />
                        ) : (
                          m.act !== 'decide' && (
                            <span
                              title={
                                m.need === 'must'
                                  ? 'Needed: always goes'
                                  : kept
                                    ? 'Goes: click to leave it out'
                                    : 'Left out: click to include it'
                              }
                              className={`grid size-3.5 place-items-center rounded-full transition-colors duration-150 ${kept ? (m.need === 'must' ? 'text-fg-4' : 'bg-accent text-on-accent') : 'ring-1 ring-inset ring-line-strong'}`}
                            >
                              {kept &&
                                (m.need === 'must' ? <Lock className="size-2.5" /> : <Check className="size-2.5" />)}
                            </span>
                          )
                        )}
                      </span>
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
  held: { icon: CircleDashed, tone: 'text-fg-3', label: 'held' },
  sent: { icon: Check, tone: 'text-accent-text', label: 'with the agent' },
  done: { icon: Check, tone: 'text-ok-text', label: 'done' },
  failed: { icon: X, tone: 'text-fail-text', label: 'failed' },
  cancelled: { icon: X, tone: 'text-fg-4', label: 'cancelled' },
}

/** A job's output so far, read every 3 s while it runs (here or on the machine it runs on). */
function JobTail({ log, on, live }: { log: string; on?: string; live: boolean }) {
  const tail = useApi<{ tail: string }>(
    `/jobs/tail?log=${encodeURIComponent(log)}${on ? `&on=${encodeURIComponent(on)}` : ''}`,
    { refetchInterval: live ? 3000 : false },
  ).data?.tail
  // eslint-disable-next-line no-control-regex
  const lines = (tail ?? '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .trimEnd()
    .split('\n')
    .slice(-16)
    .join('\n')
  return (
    <pre className="mt-1 max-h-44 overflow-auto rounded-ctl bg-fill/70 px-2.5 py-2 font-mono text-micro leading-relaxed whitespace-pre-wrap break-all text-fg-2 animate-[detail-in_200ms_var(--ease-snappy)]">
      {tail === undefined ? 'Reading…' : lines || 'Nothing printed yet.'}
    </pre>
  )
}

/**
 * A thread's /next, read once per page and shared by the Now line, the Next card and the box. Kept under the thread
 * alone (its path): it used to be kept forever under the last run's end, so a push, new comments or a go ending
 * elsewhere showed only after another run. It is read again when the live stream says something changed, and every
 * 4 s while a go runs (the fallback when the stream dropped). Reading never pays: an answer not read yet comes back
 * as `pending` and the card offers the reading as a button (lib.ts peek).
 */
export function useNext(url: string | undefined) {
  const q = useQuery<NextView>({
    queryKey: [url],
    queryFn: () => peek(url!) as Promise<NextView>,
    enabled: !!url,
    staleTime: 5_000,
    refetchInterval: (x) => (goLive(x.state.data?.go) ? 4000 : false),
  })
  useEffect(() => {
    if (!url) return
    // a burst of changes is one read (query.ts staleNow says each prefix at most every 2 s, and there are several)
    let t: ReturnType<typeof setTimeout> | undefined
    const on = () => {
      t ??= setTimeout(() => {
        t = undefined
        void q.refetch()
      }, 150)
    }
    addEventListener('deck-stale', on)
    return () => {
      removeEventListener('deck-stale', on)
      if (t) clearTimeout(t)
    }
  }, [url]) // eslint-disable-line react-hooks/exhaustive-deps
  return {
    url,
    data: url ? q.data : undefined,
    loading: !!url && q.data === undefined && !q.isError,
    error: q.data === undefined && q.error ? (q.error as Error).message : undefined,
    /** What a write answered with, shown in that same answer. */
    put: (f: (was: NextView | undefined) => NextView | undefined) => {
      if (url) queryClient.setQueryData<NextView>([url], f)
    },
    refetch: () => {
      void q.refetch()
    },
  }
}
export type Next = ReturnType<typeof useNext>

/** A line of the card that says where things stand (re-planning, things changed, nothing offered): quiet, never a button. */
const Note = ({
  icon: Icon,
  spin,
  tone = 'text-fg-3',
  children,
}: {
  icon?: LucideIcon
  spin?: boolean
  tone?: string
  children: React.ReactNode
}) => (
  <p role="status" className={`next-note ${tone}`}>
    {Icon && <Icon aria-hidden className={`size-3 shrink-0 ${spin ? 'animate-spin' : ''}`} />}
    <span className="min-w-0 flex-1">{children}</span>
  </p>
)

/** Directions to read, not to act on: each with its steps, no control in it. */
function ReadOnly({ ds, chose }: { ds: Direction[]; chose?: string }) {
  return (
    <ul className="mt-1 space-y-1 animate-[detail-in_200ms_var(--ease-snappy)]">
      {ds.map((d, k) => (
        <li key={k} className="rounded-ctl bg-fill/60 px-2 py-1.5">
          {(ds.length > 1 || d.title !== 'Next') && (
            <p className="text-small font-medium text-fg-2">
              {d.title}
              {chose === d.title && (
                <span className="ml-1.5 rounded-full bg-ok/10 px-1.5 text-micro font-normal text-ok-text">
                  you went with it
                </span>
              )}
            </p>
          )}
          <ul className="mt-0.5 space-y-0.5">
            {d.steps.map((m, i) => {
              const A = ACT[m.act]
              return (
                <li key={i} className="flex items-center gap-1.5 text-meta text-fg-3">
                  <span className={`inline-grid size-4 shrink-0 place-items-center rounded-chip ${A.tone}`}>
                    <A.icon className="size-2.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{m.text}</span>
                  <span className="label">{m.need}</span>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ul>
  )
}

/** What the agent offered that no longer applies, each with why: folded, to read, never an action. */
function GoneFold({ gone }: { gone: Gone[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="btn-ghost btn-sm inline-flex items-center gap-1 !px-1.5 text-micro text-fg-3"
      >
        <ChevronRight className={`size-3 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
        No longer applies ({gone.length})
      </button>
      {open && (
        <ul className="mt-0.5 space-y-1 pl-1.5 animate-[detail-in_200ms_var(--ease-snappy)]">
          {gone.map((g, i) => {
            const A = ACT[g.act]
            return (
              <li key={i} className="flex items-start gap-2 opacity-70">
                <span className="mt-px grid size-4 shrink-0 place-items-center text-fg-4">
                  <A.icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-small text-fg-3 line-through decoration-fg-4">{g.text}</span>
                  <span className="block text-micro text-fg-3">{g.why}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** A direction's Go: the write to <reply>/go, your click shown at once as its steps starting, and a refused go (the offer
 *  changed under it) answered with the offer as it is now. MovesCard's, and the new design's Next panel's (Next.tsx). */
export function useGo(next: Next, replyUrl: string) {
  const v = next.data,
    offered = v?.steps?.directions ?? []
  const [moved, setMoved] = useState<string>() // the turn a refused go answered with: said until the card changes again
  // your click shows at once: the pressed direction's steps as starting, for exactly as long as the write is under way
  // (it used to end by comparing the click's time with the server's clock, and could stay for good)
  const [mine, setMine] = useState<Go>()
  const going = useAct(
    (d: Offered, ticked: Record<number, boolean>, chose: Record<number, number>) =>
      api(replyUrl.replace(/\/reply$/, '/go'), {
        turn: v?.turn,
        dir: offered.indexOf(d),
        direction: d,
        ticked,
        picks: chose,
        text: '',
      }) as Promise<{ go?: Go }>,
    {
      apply: (r) => next.put((was) => was && { ...was, go: r.go ?? was.go }),
      onDone: () => next.refetch(),
      onError: (e) => {
        // refused for a card the server has since changed: its answer is the offer as it is now, and that is the card
        const b = (e as ApiError).body as Partial<NextView> | undefined
        if ((e as ApiError).status !== 409 || !b || !('steps' in b)) return next.refetch()
        next.put((was) => ({
          ...was,
          pending: undefined,
          ask: undefined,
          steps: b.steps ?? null,
          turn: b.turn,
          gone: b.gone,
          now: b.now ?? was?.now,
        }))
        setMoved(b.turn ?? '')
        going.reset()
      },
    },
  )
  const start = (x: Offered, ticked: Record<number, boolean>, chose: Record<number, number>) => {
    // (done: the moment after the server took it, while the card is read again: a second press then would be a second go)
    if (going.pending || going.done) return
    const kept = (i: number) => x.steps[i].need === 'must' || (ticked[i] ?? x.steps[i].need === 'should')
    setMoved(undefined)
    setMine({
      id: 'mine',
      dir: x.title,
      at: new Date().toISOString(),
      results: [],
      steps: x.steps.flatMap((m, i) =>
        m.act !== 'decide' && kept(i)
          ? [{ i, act: m.act, text: m.text, state: m.after ? ('held' as const) : ('started' as const) }]
          : [],
      ),
    })
    void going.run(x, ticked, chose)
  }
  return { going, mine, start, moved, setMoved }
}

/**
 * The Next card's content: what is offered now, in one of its states (now.ts cardMode), each with its own look.
 * Loading holds the card's height; an answer not read yet is read by a button, never by the page; while the agent works
 * or re-plans nothing in it can be pressed (a Go then would be for a card that is about to change); a go shows its
 * steps in place from the click; what no longer applies is folded under the rest with why. Go names the card's turn:
 * one for a card the server has since changed comes back with the moves as they are now, shown here with one line.
 */
export function MovesCard({
  next,
  replyUrl,
  replanUrl,
  busy,
  headed,
  idle,
  hush,
}: {
  next: Next // the thread's /next (useNext), read by the page
  replyUrl: string // the run a Go goes to: <replyUrl without /reply>/go
  replanUrl?: string // a PR's: where "Re-plan now" asks, when the day's cap holds the re-plan
  busy?: boolean // the page's word that the agent works, for an answer without `now`
  headed?: boolean
  idle?: string // what the Now line says: the quiet line's words when nothing is offered
  hush?: boolean // the page shows a step of its own under this: with nothing offered, that step is the card and no line says "nothing"
}) {
  const v = next.data,
    offered = v?.steps?.directions ?? []
  const ds = useMemo(() => listed(v), [v?.steps, v?.go]) // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<string>() // the open direction, by title: it keeps its place when the answer changes
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [picks, setPicks] = useState<Record<number, number>>({})
  const [read, setRead] = useState(false) // the folded offer, opened to read while the agent works
  const { going, mine, start, moved, setMoved } = useGo(next, replyUrl)
  const { armed, arm } = useArm()
  const reading = useAct(() => api(v?.ask ?? next.url!, {}) as Promise<NextView>, { apply: (r) => next.put(() => r) })
  const replanning = useAct(() => api(replanUrl!, {}), { onDone: () => next.refetch() })
  const starting = going.pending ? mine : undefined
  const mode = cardMode(v, { starting: !!starting, busy })
  const cur = starting ?? v?.go,
    live = mode === 'going'
  const choose = ds.filter((d) => !onePress(d, ds))
  const d = choose.find((x) => x.title === (live ? cur?.dir : picked)) ?? choose.find((x) => x.recommended) ?? choose[0]
  // a new card (the offer changed under it) or another direction: nothing ticked or picked carries over; the agent's
  // pick is marked, but only your click decides
  useEffect(() => {
    setChecked({})
    setPicks({})
  }, [v?.turn, d?.title])
  const list = d?.steps ?? []
  const on = (i: number) => list[i].need === 'must' || (checked[i] ?? list[i].need === 'should')
  // (a step with `after` waits for the one it names: this Go doesn't run it, so it neither arms nor counts)
  const now = (i: number) => on(i) && !list[i].after
  const publishing = list.some((x, i) => x.act === 'publish' && now(i))
  const decided = list.filter((x, i) => x.act === 'decide' && picks[i] !== undefined).length
  const unanswered = list.filter((x, i) => x.act === 'decide' && x.blocking && picks[i] === undefined)
  const pickOf = (i: number, j: number) =>
    setPicks((p) => {
      const n = { ...p }
      if (p[i] === j) delete n[i]
      else n[i] = j
      return n
    })
  // a step that pushes or posts asks for a second click (arm.tsx), on Concierge's own rows as on the agent's
  const press = (x: Offered) =>
    x.steps[0].act === 'publish' ? arm(`go:${x.title}`, () => start(x, {}, {})) : start(x, {}, {})
  // the go's holder, from the url it is read at: /prs/<id>/next or /exec/<run>/next
  const key = next.url
    ? next.url.startsWith('/exec/')
      ? `exec:${next.url.split('/')[2]}`
      : decodeURIComponent(next.url.split('/')[2])
    : ''
  const track: Track | undefined = cur && {
    go: cur,
    live,
    retry: starting ? undefined : { key, done: (g) => next.put((was) => was && { ...was, go: g ?? was.go }) },
  }
  const ended = !live && !!cur && cur.dir === d?.title
  const sum =
    d && (choose.length > 1 || list.some((m, i) => m.act !== 'agent' && m.act !== 'decide' && now(i)))
      ? summary(d, now)
      : ''
  const replan = v?.replan,
    gone = v?.gone ?? []
  const rows = (shown: Offered[], lock: boolean) => (
    <Moves
      headed={headed}
      ds={shown}
      open={d?.title}
      onOpen={(t) => !live && setPicked(t)}
      on={on}
      onToggle={(i) => setChecked((c) => ({ ...c, [i]: !on(i) }))}
      picks={picks}
      onPick={pickOf}
      track={track}
      press={
        lock
          ? undefined
          : {
              go: press,
              busy: going.pending ? mine?.dir : undefined,
              armed: armed?.startsWith('go:') ? armed.slice(3) : undefined,
            }
      }
    />
  )

  // not read yet: its usual height in quiet bars (a row, two steps, the Go), so nothing under or over it jumps when it lands
  if (mode === 'loading')
    return next.error ? (
      // (the skeleton's height, so the failure doesn't pull what is under it up)
      <div className="space-y-1.5">
        <div className="text-small" style={{ minHeight: '4.5em' }}>
          <Note>
            Next step unknown.{' '}
            <button
              onClick={next.refetch}
              className="font-medium underline decoration-current/30 underline-offset-2 hover:text-fg-1"
            >
              Read again
            </button>
          </Note>
        </div>
        <div className="min-h-7" />
      </div>
    ) : (
      <div className="space-y-1.5">
        <Skeleton lines={3} />
        <div className="flex min-h-7 items-center justify-end">
          <SkeletonBox className="h-6 w-20" />
        </div>
      </div>
    )
  return (
    <div className="space-y-1.5" data-next={mode}>
      {moved !== undefined && moved === (v?.turn ?? '') && (
        <Note icon={RefreshCw} tone="text-wait-text">
          Things changed since this card was shown: these are the moves now
        </Note>
      )}
      {replan?.state === 'due' && mode !== 'replanning' && (
        <Note icon={RefreshCw}>Re-planning in a moment: {replan.why}</Note>
      )}
      {replan?.state === 'capped' && (
        <div className="flex items-center gap-2">
          <Note icon={RefreshCw} tone="text-wait-text">
            {replan.why}
          </Note>
          {replanUrl && (
            <Btn variant="quiet" size="sm" className="shrink-0" act={replanning}>
              Re-plan now
            </Btn>
          )}
        </div>
      )}
      {mode === 'unread' ? (
        // the page never pays for the reading by itself: a button does
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-small text-fg-2">
            Its answer isn’t read yet
            <span className="block text-micro text-fg-3">
              Reading it into moves may take a small model call, so it waits for you.
            </span>
          </p>
          <Btn variant="quiet" size="sm" icon={Sparkles} className="shrink-0" act={reading}>
            Read its answer
          </Btn>
        </div>
      ) : mode === 'working' ? (
        // the agent works: what it offered before is not for now. One line, opened to read, nothing in it to press
        offered.length ? (
          <div>
            <button
              onClick={() => setRead(!read)}
              aria-expanded={read}
              className="btn-ghost btn-sm inline-flex items-center gap-1.5 !px-1.5 text-small text-fg-3"
            >
              <ChevronRight className={`size-3 transition-transform duration-200 ${read ? 'rotate-90' : ''}`} />
              Its last answer offered {offered.length} way{offered.length === 1 ? '' : 's'} forward
            </button>
            {read && <ReadOnly ds={offered} />}
          </div>
        ) : (
          <Note>Nothing to choose while this runs: the next moves show here when it ends.</Note>
        )
      ) : mode === 'replanning' ? (
        // the card keeps its rows and its height; they are locked (dimmed, out of reach) until the new plan replaces them
        <>
          <Note icon={LoaderCircle} spin tone="text-run-text">
            Re-planning: {replan?.why ?? v?.now?.detail ?? 'things changed since its last answer'}
          </Note>
          {ds.length > 0 && (
            <div inert className="next-locked">
              {rows(ds, true)}
              <div className="min-h-7" />
            </div>
          )}
        </>
      ) : mode === 'going' ? (
        // from the click: only the direction that goes, each step with its state; the others fold away until it ends
        <>
          {rows(
            ds.filter((x) => x.title === cur?.dir),
            true,
          )}
          {/* how far it is, only where no Now line says it (an answer without `now`) */}
          {!v?.now && cur && (
            <Note icon={LoaderCircle} spin>
              {cur.steps.filter((x) => x.state === 'done').length} of {cur.steps.length} steps done
            </Note>
          )}
        </>
      ) : mode === 'offered' ? (
        <>
          {ended && !!cur?.again && (
            <Note icon={RefreshCw} tone="text-wait-text">
              Chosen {cur.again + 1} times and handed back unfinished each time: its last answer says where it stopped.
              Going again tells it to finish or say what stops it.
            </Note>
          )}
          {rows(ds, false)}
          {/* its row stays whatever the open direction (empty for Concierge's own, which carry their Go), so nothing under it moves */}
          <div className="flex min-h-7 items-center justify-end gap-2">
            {v?.steps?.dropped?.length ? (
              <span className="mr-auto text-micro text-fg-4" title={v.steps.dropped.join('\n')}>
                {v.steps.dropped.length} left out
              </span>
            ) : null}
            {d && offered.includes(d) && (
              <>
                <span className="truncate text-micro text-fg-3">
                  {[decided > 0 && `${decided} decided`, sum].filter(Boolean).join(' · ')}
                </span>
                <Btn
                  variant="primary"
                  size="sm"
                  icon={publishing ? Upload : Play}
                  className={`min-w-24 shrink-0 ${publishing ? '!bg-ok' : ''}`}
                  busy={going.pending && mine?.dir === d.title}
                  armed={armed === 'go'}
                  why="none"
                  disabled={!!unanswered.length}
                  title={unanswered.length ? `Pick: ${unanswered.map((x) => x.text).join('; ')}` : undefined}
                  onClick={() => (publishing ? arm('go', () => start(d, checked, picks)) : start(d, checked, picks))}
                >
                  {armed === 'go' ? <ArmLabel>Confirm</ArmLabel> : ended ? 'Go again' : 'Go'}
                </Btn>
              </>
            )}
          </div>
          <Why className="text-right">{going.error}</Why>
        </>
      ) : (
        !(hush && !gone.length) && (
          <Note>
            {gone.length ? 'Nothing it offered still applies' : 'Nothing to choose right now'}
            {idle ? ` · ${idle}` : ''}
          </Note>
        )
      )}
      {gone.length > 0 && mode !== 'unread' && <GoneFold gone={gone} />}
    </div>
  )
}

/** The moves an older response offered: folded to one line, opened read-only; the one you went with marked. */
export function PastMoves({ ds, chose }: { ds: Direction[]; chose?: string }) {
  const [open, setOpen] = useState(false)
  if (!ds.length || (ds.length === 1 && ds[0].title === 'Next' && ds[0].steps.length === 0)) return null
  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="btn-ghost btn-sm inline-flex flex-wrap items-center gap-1.5 !px-1.5 text-micro text-fg-3"
      >
        <Split className="size-3" />
        {ds.length > 1
          ? `Offered ${ds.length} ways`
          : ds[0].title === 'Next'
            ? `Offered ${ds[0].steps.length} step${ds[0].steps.length === 1 ? '' : 's'}`
            : `Offered: ${ds[0].title}`}
        {chose && (
          <span className="rounded-full bg-ok/10 px-1.5 text-ok-text">
            you went with {chose === 'Next' ? 'it' : chose}
          </span>
        )}
      </button>
      {open && <ReadOnly ds={ds} />}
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
