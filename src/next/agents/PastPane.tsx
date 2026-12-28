// A run that ended, opened from Earlier: what it was asked and by whom, how it ended, what it said last, the ways on
// it offered and the one you took, its jobs, its time and cost. All of it from its record (server/runRecord.ts), read
// when it is opened; a run from before records were kept has only its line. Two columns where the pane has the room.
import { ArrowUpRight, Check, Image as ImageIcon, Play } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Past } from '../../../server/agentHistory.ts'
import type { Onward as RunOnward, RunJob, RunRecord, Shown } from '../../../server/runRecord.ts'
import { Button } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { Coded } from '../../design/Coded.tsx'
import { SkeletonText } from '../../design/Skeleton.tsx'
import { StateChip } from '../../design/StateMark.tsx'
import { Md } from '../../components/Md.tsx'
import { refresh, useApi } from '../../query.ts'
import { useAct } from '../../act.ts'
import { api } from '../../lib.ts'
import { Meter } from '../../design/Meter.tsx'
import { Visual } from '../work/Visual.tsx'
import '../work/board.css'
import { hostName } from './agentRows.ts'
import { titleOf } from './Earlier.tsx'
import { dayTime, endState, endWords, span } from './past.ts'

export const Sect = ({ name, children }: { name: string; children: ReactNode }) => (
  <section aria-label={name} className="ag-sect">
    <h3>{name}</h3>
    {children}
  </section>
)
const JOB: Record<RunJob['ended'], string> = { running: 'left running', ended: 'ended', stopped: 'stopped' }
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Asked({ r, now }: { r: RunRecord; now: number }) {
  const by = r.asked?.by === 'you' ? 'By you' : r.asked?.by === 'concierge' ? 'By Concierge' : 'Started'
  return (
    <Sect name="What it was asked">
      <div className="ag-asked">
        <Coded text={r.asked?.text ?? `${r.task}, as set up in Settings.`} />
      </div>
      <p className="text-meta text-fg-3">
        {by}, {dayTime(r.at, now)}
      </p>
    </Sect>
  )
}
/** What it put on the Board: a tour, to walk again where it was walked; a picture, to look at here. */
function Showed({ all, onReplay }: { all: Shown[]; onReplay?: (n: number) => void }) {
  const [pic, setPic] = useState<Shown & { kind: 'picture' }>()
  const [open, setOpen] = useState(false)
  return (
    <Sect name="What it showed">
      <ul className="ag-shown">
        {all.map((s, i) => (
          <li key={i}>
            <div className="min-w-0 flex-1">
              <p className="break-words text-small font-medium text-fg-1">
                <Coded text={s.title} />
              </p>
              <p className="text-meta text-fg-3">
                {s.kind === 'tour' ? `A tour · ${s.steps.length} step${s.steps.length === 1 ? '' : 's'}` : 'A picture'}
              </p>
              {s.kind === 'tour' && !onReplay && (
                <ol className="ag-said-steps">
                  {s.steps.map((x, k) => (
                    <li key={k}>
                      <Coded text={x.say} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
            {s.kind === 'tour'
              ? onReplay && (
                  <Button variant="outline" size="sm" icon={Play} onClick={() => onReplay(i)}>
                    Replay
                  </Button>
                )
              : s.kind === 'picture' && (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={ImageIcon}
                    onClick={() => {
                      setPic(s)
                      setOpen(true)
                    }}
                  >
                    Look at it
                  </Button>
                )}
          </li>
        ))}
      </ul>
      <Dialog open={open} onClose={() => setOpen(false)} title={pic?.title ?? 'A picture'} size="lg">
        <div className="ag-picture">{pic && <Visual name={pic.title} at={pic.ref} live />}</div>
      </Dialog>
    </Sect>
  )
}
const Offered = ({ ways }: { ways: NonNullable<RunRecord['offered']> }) => {
  const took = ways.some((o) => o.took)
  return (
    <Sect name="The directions it offered">
      <ol className="ag-ways">
        {ways.map((o, i) => (
          <li key={o.title} data-took={o.took ? '' : undefined}>
            <span className="nums text-fg-3">{i + 1}</span>
            <span className="min-w-0 flex-1 break-words">
              <Coded text={o.title} />
            </span>
            {o.took ? (
              <span className="ag-took">
                <Check aria-hidden className="size-3.5" />
                you took it
              </span>
            ) : (
              <span className="shrink-0 text-meta text-fg-3">{took ? 'not taken' : o.pick ? 'its pick' : ''}</span>
            )}
          </li>
        ))}
      </ol>
    </Sect>
  )
}
const Jobs = ({ jobs }: { jobs: RunJob[] }) => (
  <Sect name="Its jobs">
    <ul className="ag-jobs">
      {jobs.map((j, i) => (
        <li key={j.id ?? i}>
          <span className="min-w-0 flex-1 break-all font-mono text-meta text-fg-1">{j.cmd}</span>
          {j.ms !== undefined && <span className="nums shrink-0 text-meta text-fg-3">{span(j.ms)}</span>}
          <span
            className={`shrink-0 text-meta ${j.code ? 'text-fail-text' : j.code === 0 ? 'text-ok-text' : 'text-fg-3'}`}
          >
            {j.code !== undefined ? `exit ${j.code}` : JOB[j.ended]}
          </span>
        </li>
      ))}
    </ul>
  </Sect>
)
function Time({ p, r, basic }: { p: Past; r?: RunRecord; basic: boolean }) {
  const facts: [string, string | undefined][] = [
    ['Ran for', p.ms === undefined ? undefined : span(p.ms)],
    ['Turns', p.turns?.toString()],
    ['You steered it', p.steers ? (p.steers === 1 ? 'once' : `${p.steers} times`) : undefined],
    ['Cost', !basic && p.costUsd != null ? `$${p.costUsd.toFixed(2)}` : undefined],
    ['Where', r?.machine ? hostName(r.machine) : undefined],
  ]
  const known = facts.filter((f): f is [string, string] => !!f[1])
  if (!known.length) return null
  return (
    <Sect name="Time and cost">
      <dl className="ag-facts">
        {known.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Sect>
  )
}

/** Its place while it is read. */
export const PastWait = () => (
  <div className="ag-past stage" aria-busy>
    <div className="ag-past-body">
      <SkeletonText blocks={3} />
    </div>
  </div>
)

/** How full its conversation is, and the one way on: in it, or with a new agent told what it left. */
function Onward({ r, on }: { r: RunRecord; on: RunOnward }) {
  const go = useAct(() => api(`/runs/${encodeURIComponent(r.id)}/continue`, {}), { onDone: () => refresh('/running') })
  const offer = on.how === 'new' ? 'Start a new one from its summary' : 'Continue this agent'
  const [went, setWent] = useState(false)
  const pct = on.full === undefined ? undefined : Math.round(on.full * 100)
  const says =
    on.why === 'gone'
      ? 'Its conversation is no longer kept.'
      : on.why === 'full'
        ? `Its context is ${pct}% full: a new agent does better.`
        : pct === undefined
          ? 'Its conversation is kept.'
          : `Its context is ${pct}% full.`
  return (
    <footer className="ag-onward">
      <div className="ag-context">
        {pct !== undefined && on.why !== 'gone' && (
          <Meter label="Context" value={pct} tone={on.why === 'full' ? 'wait' : 'accent'} valueText={`${pct}% full`} />
        )}
        <p className="text-meta text-fg-2">{went ? 'It is under Now.' : says}</p>
      </div>
      <Button
        variant="primary"
        act={go}
        why="above"
        busyText={on.how === 'new' ? 'Starting it' : 'Continuing'}
        disabled={went}
        onClick={() => void go.run().then((v) => v && setWent(true))}
      >
        {offer}
      </Button>
    </footer>
  )
}

export function PastPane({
  p,
  latest,
  now,
  basic,
  close,
  onGo,
  onReplay,
}: {
  p: Past
  /** it is the last run of its work */
  latest: boolean
  now: number
  basic: boolean
  close?: ReactNode
  /** open its work, or walk a guide's tour again; none: it was for no work */
  onGo?: () => void
  /** walk a tour it showed again, on its work's Board: which of what it showed */
  onReplay?: (n: number) => void
}) {
  const q = useApi<RunRecord & { on?: RunOnward }>(p.record ? `/runs/${encodeURIComponent(p.key)}` : undefined),
    r = q.data,
    guide = p.kind === 'guide'
  return (
    <div className="ag-past stage">
      <header className="ag-past-head">
        <div className="min-w-0 flex-1">
          <h2>
            <span className="ag-past-task">{p.task}</span> {!guide && p.ref && `${p.ref} `}
            <Coded text={titleOf(p)} />
          </h2>
          <p className="ag-past-line">
            <StateChip at={endState(p, latest)} />
            <span className="min-w-0 break-words">
              {upper(dayTime(p.at, now))}: <Coded text={endWords(p)} />
            </span>
          </p>
        </div>
        {onGo && (
          <Button variant="quiet" icon={guide ? Play : ArrowUpRight} onClick={onGo}>
            {guide
              ? p.tour
                ? 'Walk its tour again'
                : 'Show its answer again'
              : `Open ${p.kind === 'plan' ? 'the plan' : p.ref}`}
          </Button>
        )}
        {close}
      </header>
      <div className="ag-past-body">
        {p.record && !r && !q.isError ? (
          <SkeletonText blocks={3} />
        ) : (
          <div className="ag-past-cols">
            <div>
              {r && <Asked r={r} now={now} />}
              {(r?.said || r?.error || p.error) && (
                <Sect name={r?.said ? 'What it said last' : 'Why it ended'}>
                  {r?.said ? (
                    <Md text={r.said} className="ag-said break-words text-small text-fg-1" />
                  ) : (
                    <p className="text-small text-fg-1">{r?.error ?? p.error}</p>
                  )}
                </Sect>
              )}
              {!!r?.showed?.length && <Showed all={r.showed} onReplay={onReplay} />}
              {!r && (
                <p className="text-small text-fg-3">
                  {guide
                    ? 'Its answer is on the Codebase map. No model is asked to show it again.'
                    : 'It ran before Concierge kept what a run was asked and said: only its time and cost are known.'}
                </p>
              )}
            </div>
            <div>
              {!!r?.offered?.length && <Offered ways={r.offered} />}
              {!!r?.jobs?.length && <Jobs jobs={r.jobs} />}
              <Time p={p} r={r} basic={basic} />
              {!!p.skills?.length && (
                <Sect name="Skills it used">
                  <p className="break-words text-small text-fg-2">{p.skills.join(', ')}</p>
                </Sect>
              )}
            </div>
          </div>
        )}
      </div>
      {r?.on && <Onward r={r} on={r.on} />}
    </div>
  )
}
