// The stack as a circuit: one line per PR, bottom first as the stack table lists them, wired to the one it is built on.
// Everything here is the server's pipeline (server/pipeline.ts) as it is now: each node's lane, the wire the next land
// runs along (from the base to its tip), fixes waiting on side branches, and where the land stops. Under a PR, its branches: the agent the stack's agent put on it and
// what that agent runs, pulsing while live, dimmed a minute once done, then gone. It redraws on every change the server sends.
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Lane } from '../../server/pipeline.ts'
import type { Slot } from '../../server/pool.ts'
import type { PrView } from '../lib.ts'
import { useApi } from '../query.ts'
import { plain } from '../components/StackNav.tsx'
import { designNow } from '../lib.ts'

/** A hover card on its anchor (a popover, so the pane's scroll never clips it): what a dot is, in a few lines. */
export function Tip({ card, children, className = '' }: { card: ReactNode; children: ReactNode; className?: string }) {
  const id = 'tip' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const ref = useRef<HTMLSpanElement>(null)
  const show = () => {
    try {
      ref.current?.showPopover()
    } catch {
      /* shown */
    }
  }
  const hide = () => {
    try {
      ref.current?.hidePopover()
    } catch {
      /* gone */
    }
  }
  return (
    <span
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      style={{ anchorName: `--${id}` } as CSSProperties}
      className={className}
    >
      {children}
      <span
        ref={ref}
        popover="manual"
        role="tooltip"
        style={
          {
            positionAnchor: `--${id}`,
            positionArea: 'left span-bottom',
            positionTryFallbacks: 'flip-inline, flip-block',
            inset: 'auto',
          } as CSSProperties
        }
        className="pointer-events-none m-0 mr-2 block w-56 rounded-ctl border-0 bg-surface-2 p-3 text-left text-meta leading-relaxed text-fg-2 shadow-e3"
      >
        {card}
      </span>
    </span>
  )
}
// a hover card's facts: a label and its value, one per line, only those there are
const Facts = ({ rows }: { rows: [string, ReactNode | false | undefined][] }) =>
  !rows.some(([, v]) => v) ? null : (
    <span className="mt-1.5 grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-0.5 border-t border-line pt-1.5">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <Fragment key={k}>
            <span className="text-fg-4">{k}</span>
            <span className="min-w-0 break-words text-fg-1">{v}</span>
          </Fragment>
        ))}
    </span>
  )
const short = (m: string) => m.split(/[\s-]/)[0]

const CI = { label: 'CI failing', dot: 'bg-fail', text: 'text-fail-text' } // yours, because its checks fail: red, not the orange of a question
const LANE: Record<Lane, { label: string; dot: string; text: string; num?: string }> = {
  busy: { label: 'working', dot: 'bg-run animate-pulse', text: 'text-run-text' },
  landing: { label: 'landing', dot: 'bg-run animate-pulse ring-2 ring-run/30', text: 'text-run-text' },
  todo: { label: 'next', dot: 'bg-surface-1 ring-2 ring-run', text: 'text-run-text', num: 'text-run-text' },
  yours: { label: 'yours', dot: 'bg-wait', text: 'text-wait-text' },
  ready: { label: 'ready', dot: 'bg-accent', text: 'text-accent-text' },
  done: { label: 'done', dot: 'bg-ok', text: 'text-fg-4' },
}
// being checked right now: a checker helper on it, or a check its agent runs (typecheck, tests, lint)
const CHECKER = /\b(check|verif|review)/i,
  CHECK_CMD = /typecheck|\btsc\b|nx affected|vitest|jest|eslint|oxlint|\blint\b|\btest\b/i
const liveCheck = (b: {
  state: string
  what: string
  kids: { state: string; what: string; kids: unknown[] }[]
}): string | undefined =>
  b.state !== 'working'
    ? undefined
    : CHECK_CMD.test(b.what)
      ? b.what
      : (b.kids as typeof b.kids).map((k) => liveCheck(k as Parameters<typeof liveCheck>[0])).find(Boolean)
const checkingOf = (h?: { state: string; what: string; kids: { state: string; what: string; kids: unknown[] }[] }) =>
  !h || h.state !== 'working' ? undefined : CHECKER.test(h.what) ? h.what : liveCheck(h)
const NUMW = 'w-11 shrink-0 text-right' // the PR numbers' column, at the very left
// a land, per PR: where it is in it (actions.ts rebaseChain's phases)
const PHASE: Record<string, { label: string; text: string }> = {
  queued: { label: 'queued', text: 'text-fg-3' },
  rebasing: { label: 'rebasing…', text: 'text-run-text' },
  resolving: { label: 'resolving conflict…', text: 'text-wait-text' },
  rebased: { label: 'rebased', text: 'text-ok-text' },
  unchanged: { label: 'up to date', text: 'text-fg-3' },
  pushing: { label: 'pushing…', text: 'text-run-text' },
  landed: { label: 'landed', text: 'text-ok-text' },
}
// the stack run's helper on a PR (its parent, the stack's agent, started it): it says what the row is doing over the lane
const HELPER = {
  working: { label: 'agent working', dot: 'bg-run animate-pulse', text: 'text-run-text' },
  waiting: { label: 'agent waits for a slot', dot: 'bg-surface-1 ring-2 ring-fg-4', text: 'text-fg-3' },
}
// how long a finished agent stays on the board, dimmed, before its branch is taken off
const FADE_MS = 60_000
const ago = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  return s < 60 ? `${s}s` : `${Math.round(s / 60)}m`
}
// a PR's branches: the agent the stack's agent put on it, and under that what the agent itself runs right now. Live ones
// pulse; a finished one dims, then leaves the board
type Node = { state: string; what: string; at: string; endedAt?: string; kids: Node[] }
// a horizontal tree: a wire, a dot, and what it runs fanning out to the right (one branch inline, several stacked on a
// vertical wire). No words on the board: hovering a dot says what it is
function Branches({ h, now, depth = 0 }: { h?: Node; now: number; depth?: number }) {
  const gone = (b: Node) => b.state === 'done' && (!b.endedAt || now - Date.parse(b.endedAt) > FADE_MS)
  if (!h || gone(h)) return null
  const kids = h.kids.filter((k) => !gone(k)).slice(-3)
  const done = h.state === 'done',
    tip = `${h.what}\n${done ? `finished ${ago(h.endedAt ?? h.at, now)} ago` : h.state === 'waiting' ? 'waits for a free slot (Claude runs 20 at once)' : `running for ${ago(h.at, now)}`}`
  return (
    <span className={`flex items-center transition-opacity duration-1000 ${done ? 'opacity-40' : ''}`}>
      <span title={tip} className="flex items-center">
        <span className={`relative h-px w-2.5 overflow-hidden ${done ? 'bg-line' : 'bg-run/40'}`}>
          {h.state === 'working' && (
            <span className="absolute inset-y-0 w-1/2 animate-[shimmer_1.4s_ease-in-out_infinite] bg-run" />
          )}
        </span>
        <span
          className={`${depth ? 'size-1' : 'size-1.5'} rounded-full ${done ? 'bg-ok' : h.state === 'waiting' ? 'ring-1 ring-fg-4' : 'bg-run animate-pulse'}`}
        />
      </span>
      {kids.length === 1 && <Branches h={kids[0]} now={now} depth={depth + 1} />}
      {kids.length > 1 && (
        <span className="ml-1.5 flex flex-col gap-0.5 border-l border-line py-0.5">
          {kids.map((k) => (
            <Branches key={`${k.what}${k.at}`} h={k} now={now} depth={depth + 1} />
          ))}
        </span>
      )}
    </span>
  )
}
const STOP: Partial<Record<Lane, string>> = {
  busy: 'working',
  landing: 'landing',
  todo: 'steps to go',
  yours: 'waits on you',
}

export function Circuit({
  members,
  base,
  onSelect,
}: {
  members: PrView[]
  base: string
  onSelect: (id: string) => void
}) {
  // a clock for the board: ages tick and finished agents dim, then leave, without waiting for the server to send more
  const [now, setNow] = useState(Date.now())
  const root = members.find((p) => p.stackRoot)?.stackRoot
  const live = !!root || members.some((p) => p.stackHelper)
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [live])
  // the agents' worktrees (server/pool.ts), on every machine: which one each PR is worked in
  const repo = members[0]?.repo
  const all = (useApi<Slot[]>('/pool', { refetchInterval: 15_000 }).data ?? []).filter((x) => x.repo === repo)
  // the pool's slots get the squares; the worktrees agents made themselves (a review's) show only on their PR
  const pool = all.filter((x) => !x.adhoc),
    own = all.filter((x) => x.adhoc)
  const wtBase = (x: Slot) => x.path.split('/').pop() ?? x.path
  // an agent's own worktree is its PR's when it's at the PR's head, or named for it (review-pr-5960, wt-5864)
  const ownOf = (p: PrView) =>
    own
      .filter((x) => x.head === p.headSha || new RegExp(`(^|\\D)${p.number}(\\D|$)`).test(wtBase(x)))
      .sort((a, b) => Number(b.busy) - Number(a.busy))
  const prOf = (x: Slot) =>
    members.find(
      (p) =>
        x.ref === `origin/${p.head}` || x.ref === p.head || (!!x.ref && x.ref === p.headSha) || x.sha === p.headSha,
    )
  // a worktree taken for several PRs (a Publish holds the whole stack's): it shows on each of them
  const holds = (x: Slot, p: PrView) => x.for?.includes(p.head) || prOf(x)?.id === p.id
  const machinesIn = new Set(pool.map((x) => x.machine))
  const plan = members.find((p) => p.plan)?.plan
  if (!plan) return <p className="p-3 text-meta text-fg-3">The pipeline reads this stack on the next sync.</p>
  const land = new Set(plan.land?.ids ?? []),
    tip = plan.land?.ids.at(-1),
    sides = new Set(plan.sides)
  const num = (id?: string) => members.find((p) => p.id === id)?.number
  // every PR its own dot, always: no folding
  const rows = members.map((p, i) => ({ p, i }))
  const wire = (on: boolean) => `w-0.5 flex-1 ${on ? 'bg-accent' : 'bg-line'}`
  // the new design: the panels' parts (a quiet label line, then what it says), one readable line per PR, its name and
  // where it is at the line's end; the same rail, dots, wires and branches as before
  const nx = designNow() === 'next'
  const NUM = nx ? 'w-12 shrink-0 text-right' : NUMW
  const busyWts = pool.filter((x) => x.busy).length
  const head = nx && (
    <div className="border-b border-line px-4 pb-3 pt-3">
      <div className="flex min-h-5 items-center justify-between gap-3">
        <p className="label text-fg-4">{plan.landing.length ? 'Landing now' : 'Next land'}</p>
        {pool.length > 0 && (
          <a href={`/running${location.search}`} className="text-meta text-fg-4 hover:text-fg-1">
            {busyWts}/{pool.length} worktrees
          </a>
        )}
      </div>
      <p className="mt-1 text-body font-medium text-fg-1">
        {plan.landing.length ? (
          <span className="text-run-text">
            {plan.landing.length} pull request{plan.landing.length === 1 ? '' : 's'}
          </span>
        ) : plan.land ? (
          <span className="font-mono text-accent-text">
            #{num(plan.land.ids[0])}
            {plan.land.ids.length > 1 ? `–#${num(tip)}` : ''}
          </span>
        ) : (
          <span className="text-fg-3">Nothing can land yet</span>
        )}
      </p>
      {(plan.land || (plan.stop && STOP[plan.stop.lane])) && !plan.landing.length && (
        <p className="mt-0.5 text-meta text-fg-3">
          {plan.land ? `${plan.land.fixes} with fixes to carry` : ''}
          {plan.land && plan.stop && STOP[plan.stop.lane] ? ' · ' : ''}
          {plan.stop && STOP[plan.stop.lane] ? `stops at #${num(plan.stop.id)}, ${STOP[plan.stop.lane]}` : ''}
        </p>
      )}
    </div>
  )
  return (
    <div className={nx ? '' : 'px-3 py-2.5'}>
      {head}
      {!nx && (
        <p className="text-meta text-fg-2">
          {plan.landing.length ? (
            <>
              Landing <b className="font-medium text-run-text">{plan.landing.length}</b>
            </>
          ) : plan.land ? (
            <>
              Land{' '}
              <b className="font-medium text-accent-text">
                #{num(plan.land.ids[0])}–#{num(tip)}
              </b>{' '}
              · {plan.land.fixes} carry
            </>
          ) : (
            'Nothing can land yet'
          )}
          {plan.stop && STOP[plan.stop.lane] && !plan.landing.length && (
            <span className="text-fg-3">
              {' '}
              · stops at #{num(plan.stop.id)} ({STOP[plan.stop.lane]})
            </span>
          )}
        </p>
      )}
      {/* the worktrees themselves, every machine's and every PR's, are Running's (components/Running.tsx): here, how many */}
      {!nx && pool.length > 0 && (
        <a href={`/running${location.search}`} className="mt-2 block text-micro text-fg-4 hover:text-fg-2">
          {pool.filter((x) => x.busy).length}/{pool.length} worktrees in use · Running →
        </a>
      )}
      {/* the stack's agent itself: the root every PR's agent branches from, with what it runs right now */}
      {root && (
        <div
          className={
            nx ? 'flex h-10 items-center gap-2 px-2 text-small' : 'mt-1.5 flex min-h-5 items-center gap-2 text-meta'
          }
          title={`The stack's agent: ${members.filter((p) => p.stackHelper?.state === 'working').length} helpers out, running ${ago(root.since, now)}`}
        >
          <span className={`${NUM} font-mono ${nx ? 'text-meta' : 'text-micro'} text-run-text`}>stack</span>
          <span className="flex w-4 justify-center">
            <span className={`${nx ? 'size-2.5' : 'size-2'} rounded-chip bg-run animate-pulse`} />
          </span>
          {nx && <span className="shrink-0 font-medium text-fg-1">The stack's agent</span>}
          <Branches h={{ state: 'working', what: 'The stack agent', at: root.since, kids: root.branches }} now={now} />
          {nx && <span className="ml-auto shrink-0 text-meta text-run-text">{ago(root.since, now)}</span>}
        </div>
      )}
      <ol className={nx ? 'px-2 pb-1 text-small' : 'mt-1.5 text-meta'}>
        <li className={`flex ${nx ? 'h-8' : 'h-5'} items-center gap-2`}>
          <span className={`${NUM} truncate font-mono ${nx ? 'text-meta' : ''} text-fg-4`} title={base}>
            {base}
          </span>
          {nx ? (
            // the base's dot, wired down to the first PR (lit when the next land starts from it)
            <span className="flex h-full w-4 flex-col items-center">
              <span className="flex-1" />
              <span className={`size-1.5 rounded-chip ${plan.land ? 'bg-accent' : 'bg-fg-4'}`} />
              <span className={wire(!!members[0] && land.has(members[0].id))} />
            </span>
          ) : (
            <span className="flex w-4 justify-center">
              <span className={`size-1.5 rounded-chip ${plan.land ? 'bg-accent' : 'bg-fg-4'}`} />
            </span>
          )}
        </li>
        {rows.map((r) => {
          const lit = land.has(members[r.i].id),
            last = r.i + 1 >= members.length,
            next = members[r.i + 1]
          const rail = (node: React.ReactNode) => (
            <span className="flex w-4 shrink-0 flex-col items-center">
              <span className={wire(lit)} />
              {node}
              <span className={last ? 'flex-1' : wire(!!next && land.has(next.id))} />
            </span>
          )
          const p = r.p,
            h = p.stackHelper,
            l =
              (h && h.state !== 'done' && p.lane !== 'landing' && HELPER[h.state]) ||
              (p.flow.state === 'ci-failed' && p.lane === 'yours' ? CI : LANE[p.lane ?? 'done'])
          const wts = pool.filter((x) => holds(x, p)).sort((a, b) => Number(b.busy) - Number(a.busy))
          const checking = checkingOf(h),
            mine = ownOf(p)
          const card = (
            <>
              <span className="flex items-baseline gap-1.5">
                <span className="font-mono text-fg-3">#{p.number}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-fg-1">{plain(p.title)}</span>
              </span>
              <span className={`block ${l.text}`}>
                {checking
                  ? 'being checked'
                  : p.lane === 'landing'
                    ? `landing: ${PHASE[p.op?.phase ?? '']?.label ?? 'queued'}`
                    : l.label}
              </span>
              <Facts
                rows={[
                  [
                    'Worktree',
                    wts[0]
                      ? `${wts[0].slot} on ${short(wts[0].machine)}${wts[0].busy ? '' : ', free now'}`
                      : mine[0] && `${wtBase(mine[0])} on ${short(mine[0].machine)}${mine[0].busy ? '' : ', idle'}`,
                  ],
                  [
                    'Agent',
                    h &&
                      h.state !== 'done' &&
                      `${h.state === 'waiting' ? 'waiting for a slot' : `running ${ago(h.at, now)}`}`,
                  ],
                  [
                    'Publish',
                    p.lane === 'landing'
                      ? undefined
                      : sides.has(p.id)
                        ? 'has fixes to land'
                        : p.id === tip
                          ? 'tip of the next one'
                          : undefined,
                  ],
                  [
                    'Threads',
                    p.unresolved ? `${p.unresolved} open${p.awaiting ? `, ${p.awaiting} on you` : ''}` : undefined,
                  ],
                ]}
              />
            </>
          )
          const wt = wts.find((x) => x.busy) // the dot carries the number of the worktree it's worked in now
          return (
            <li key={p.id}>
              <button
                onClick={() => onSelect(p.id)}
                aria-label={`#${p.number} ${plain(p.title)}: ${l.label}${checking ? ', being checked' : ''}`}
                className={`btn-ghost relative flex w-full items-stretch gap-2 overflow-hidden p-0 text-left font-normal text-fg-2 ${nx ? 'h-10 rounded-ctl text-small' : 'min-h-5 text-meta'}`}
              >
                {/* a check running on it: a sweep across the row */}
                {checking && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-[shimmer_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-accent/15 to-transparent motion-reduce:hidden"
                  />
                )}
                <Tip
                  card={card}
                  className={`${NUM} self-center font-mono ${nx ? 'text-meta' : ''} ${p.id === tip && !plan.landing.length ? 'text-accent-text' : 'text-fg-3'}`}
                >
                  #{p.number}
                </Tip>
                {rail(
                  <Tip card={card} className="my-0.5 flex">
                    {wt ? (
                      <span
                        className={`flex size-4 shrink-0 items-center justify-center rounded-full text-micro font-semibold leading-none tabular-nums ${l.dot.replace(' animate-pulse', '')} ${('num' in l && l.num) || 'text-white'} ${checking ? 'ring-2 ring-accent/50' : ''}`}
                      >
                        {wt.slot}
                      </span>
                    ) : (
                      <span
                        className={`${nx ? 'size-2.5' : 'size-2'} shrink-0 rounded-full ${l.dot} ${checking ? 'ring-2 ring-accent/50' : ''}`}
                      />
                    )}
                  </Tip>,
                )}
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  {nx && <span className="min-w-0 truncate text-fg-1">{plain(p.title)}</span>}
                  {checking && !nx && <span className="shrink-0 text-micro text-shimmer">checking</span>}
                  <Branches h={h} now={now} />
                  {/* where it runs: the pool's worktree is the dot's number; an agent's own worktree is named here */}
                  {!wt && mine[0]?.busy && (
                    <span
                      className="ml-auto shrink-0 truncate font-mono text-micro text-run-text"
                      title={`${mine[0].path} on ${short(mine[0].machine)}`}
                    >
                      {wtBase(mine[0])}
                      {machinesIn.size > 1 || own.some((x) => x.machine !== mine[0].machine)
                        ? `·${short(mine[0].machine)}`
                        : ''}
                    </span>
                  )}
                  {nx && (
                    <span className={`ml-auto shrink-0 pl-2 pr-2 text-meta ${l.text}`}>
                      {checking
                        ? 'being checked'
                        : p.lane === 'landing'
                          ? (PHASE[p.op?.phase ?? '']?.label ?? 'queued')
                          : l.label}
                    </span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <p
        className={
          nx
            ? 'flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-meta text-fg-3'
            : 'mt-1.5 flex flex-wrap gap-x-2.5 text-micro text-fg-4'
        }
      >
        {(['busy', 'todo', 'yours', 'ready', 'done'] as const)
          .filter((k) => plan.counts[k])
          .map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span
                className={`${nx ? 'size-2' : 'size-1.5'} rounded-full ${LANE[k].dot.replace(' animate-pulse', '')}`}
              />
              {nx ? <b className="font-medium tabular-nums text-fg-1">{plan.counts[k]}</b> : plan.counts[k]}{' '}
              {LANE[k].label}
            </span>
          ))}
        {plan.sides.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className={`${nx ? 'size-2' : 'size-1.5'} rounded-full bg-accent/70`} />
            {nx ? <b className="font-medium tabular-nums text-fg-1">{plan.sides.length}</b> : plan.sides.length} to land
          </span>
        )}
      </p>
    </div>
  )
}
