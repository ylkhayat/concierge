// The Next panel (the board's lane at rest, and the header menu's "Ways forward" on the other tabs): what drives the PR or
// the ticket to done. Left: the path to done, a short chain of stops (path.ts), the one you are at saying what to do.
// Right: the ways forward the agent or Concierge offers, one card each, recommended first, each with ONE Go: the old
// card's own write (Moves.tsx useGo), its steps' progress while it runs and their outcome when it ended.
import {
  Check,
  CircleDashed,
  CircleDot,
  CircleX,
  GitMerge,
  GitPullRequest,
  Hammer,
  LoaderCircle,
  Lock,
  MessageCircleQuestion,
  MessagesSquare,
  Play,
  Rocket,
  ShieldCheck,
  Upload,
  Workflow,
  GitBranch,
  ListChecks,
  X,
  type LucideIcon,
} from 'lucide-react'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Offered } from '../../../server/contract.ts'
import type { Go } from '../../../server/moves.ts'
import { ArmLabel, useArm } from '../../arm.tsx'
import { ACT, useGo, type Next } from '../../components/Moves.tsx'
import { Btn, Button } from '../../design/Button.tsx'
import { Tip } from '../../design/Tip.tsx'
import { goLive, listed } from '../../now.ts'
import { nowOf, type Stop, type StopKey } from './path.ts'

const STOP_ICON: Record<StopKey, LucideIcon> = {
  asked: MessageCircleQuestion,
  threads: MessagesSquare,
  ci: Workflow,
  base: GitBranch,
  published: Upload,
  approved: ShieldCheck,
  merged: GitMerge,
  started: Play,
  plan: ListChecks,
  built: Hammer,
  pr: GitPullRequest,
}
const STATE_WORD: Record<Stop['state'], string> = { done: 'done', now: 'now', blocked: 'blocked', later: 'later' }
const MARK: Record<Stop['state'], LucideIcon> = { done: Check, now: CircleDot, blocked: X, later: CircleDashed }
const STEP_MARK: Partial<Record<Go['steps'][number]['state'], LucideIcon>> = {
  done: Check,
  failed: CircleX,
  running: LoaderCircle,
  started: LoaderCircle,
  sent: LoaderCircle,
}

/** What the Board puts in its lane between the path and the ways (Board.tsx): the review threads as rows, whether one of
 *  them is under the pointer (the path's threads stop lights), and which threads a way settles (its card says so, and
 *  lights those rows while it is under the pointer). Absent: the panel is as it always was. */
export type LaneReviews = {
  count: number
  rows: ReactNode
  hot: boolean
  settles: (steps: { text: string }[]) => { n: number; of: number; keys: string[] } | undefined
  light: (keys?: string[]) => void
}
export const LaneReviewsCtx = createContext<LaneReviews | undefined>(undefined)
/** The lane is folded (Board.tsx): the panel is one line, where it stands and the one next action. */
export const LaneFoldCtx = createContext(false)

/** The path to done: each stop an icon, two or three words and its state; the one you are at says the one thing to do. */
export function Path({ stops }: { stops: Stop[] }) {
  const here = nowOf(stops),
    lane = useContext(LaneReviewsCtx)
  return (
    <ol className="nx-path" aria-label="The path to done">
      {stops.map((s) => {
        const I = STOP_ICON[s.key],
          M = MARK[s.state]
        return (
          <li
            key={s.key}
            className="nx-stop"
            data-state={s.state}
            data-lit={lane?.hot && s.key === 'threads' ? '' : undefined}
            aria-current={s === here ? 'step' : undefined}
          >
            <Tip text={`${s.label}${s.count ? ` · ${s.count}` : ''}: ${STATE_WORD[s.state]}`} focusable>
              <I aria-label={s.label} className="size-3.5 shrink-0" />
            </Tip>
            <span className="nx-stop-name">
              {s.label}
              {s.count && <span className="nx-count">{s.count}</span>}
            </span>
            <M aria-hidden className="nx-mark size-3 shrink-0" />
            {s.todo && s === here && <span className="nx-todo">{s.todo}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** One way forward: its name, its steps as icons with a word each, who offered it, its Go (or, when it runs, each step's state). */
function Way({
  d,
  go,
  live,
  pending,
  armed,
  publishOff,
  onGo,
  onDecide,
}: {
  d: Offered
  go?: Go
  live: boolean
  pending: boolean
  armed: boolean
  publishOff: boolean
  onGo: () => void
  onDecide?: (q: string) => void
}) {
  const mine = go?.dir === d.title ? go : undefined
  const publishes = d.steps.some((m) => m.act === 'publish')
  const ask = d.steps.find((m) => m.act === 'decide' && m.blocking)
  const lane = useContext(LaneReviewsCtx),
    settles = lane?.settles(d.steps)
  return (
    <li
      className="nx-way"
      data-rec={d.recommended ? '' : undefined}
      data-live={mine && live ? '' : undefined}
      onPointerEnter={settles ? () => lane!.light(settles.keys) : undefined}
      onPointerLeave={settles ? () => lane!.light() : undefined}
    >
      <p className="nx-way-head">
        <span className="nx-way-name">{d.title}</span>
        {d.recommended && <span className="nx-rec">Recommended</span>}
        <span className="nx-by">{d.by === 'concierge' ? 'Concierge' : 'the agent'}</span>
      </p>
      {settles && (
        <span className="nx-settles">
          settles {settles.n} of {settles.of}
        </span>
      )}
      <ol className="nx-steps">
        {d.steps.map((m, i) => {
          const A = ACT[m.act],
            st = mine?.steps.find((x) => x.i === i)?.state,
            S = st && STEP_MARK[st]
          const step = (
            <>
              <A.icon aria-hidden className="size-3" />
              {A.label}
              {S && (
                <S
                  aria-hidden
                  className={`size-3 ${st === 'running' || st === 'started' || st === 'sent' ? 'animate-spin' : ''}`}
                />
              )}
            </>
          )
          return (
            <li key={i} className="nx-step" data-state={st}>
              {m.act === 'decide' && onDecide && !mine ? (
                <Button variant="ghost" size="sm" className="nx-decide" tip={m.text} onClick={() => onDecide(m.text)}>
                  {step}
                </Button>
              ) : (
                <Tip text={m.text} focusable>
                  <span className="nx-step-in">{step}</span>
                </Tip>
              )}
            </li>
          )
        })}
      </ol>
      <span className="nx-go">
        {publishes && publishOff && !mine && (
          <Tip text="Your Go is the approval for this: it publishes, though publishing is off" focusable>
            <Lock aria-label="Publishes" className="size-3 text-fg-3" />
          </Tip>
        )}
        {mine && live ? (
          <span className="nx-going">
            {mine.steps.filter((x) => x.state === 'done').length} of {mine.steps.length} done
          </span>
        ) : ask && onDecide ? (
          <Button variant="outline" size="sm" onClick={() => onDecide(ask.text)}>
            Decide
          </Button>
        ) : (
          <Btn
            variant={d.recommended ? 'primary' : 'outline'}
            size="sm"
            icon={publishes ? Upload : Rocket}
            busy={pending}
            disabled={live}
            onClick={onGo}
          >
            {armed ? <ArmLabel>Confirm</ArmLabel> : mine ? 'Go again' : 'Go'}
          </Btn>
        )}
      </span>
    </li>
  )
}

/** The panel: the path, then the ways forward; with none offered, what the page thinks is next and its one action. */
export function NextPanel({
  stops,
  next,
  replyUrl,
  publishOff,
  onDecide,
  idle,
  action,
}: {
  stops: Stop[]
  next: Next
  replyUrl: string
  publishOff?: boolean
  onDecide?: (q: string) => void // a decision's question, put in the composer to answer
  idle?: string // the page's own word on what is next, when nothing is offered
  action?: ReactNode // the header's primary button, said again here when nothing is offered
}) {
  const v = next.data
  const ways = useMemo(() => [...listed(v)].sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended)), [v])
  const { going, mine, start } = useGo(next, replyUrl)
  const { armed, arm } = useArm()
  const cur = going.pending ? mine : v?.go,
    live = going.pending || goLive(v?.go)
  const lane = useContext(LaneReviewsCtx),
    folded = useContext(LaneFoldCtx)
  if (folded) {
    // one line: the stop you are at (an icon, its name and the one thing to do), how many threads wait, the one action
    const here = nowOf(stops),
      I = here ? STOP_ICON[here.key] : Check,
      d = ways[0]
    const ask = d?.steps.find((m) => m.act === 'decide' && m.blocking),
      publishes = !!d?.steps.some((m) => m.act === 'publish')
    const text = here
      ? `${here.label}${here.count ? ` · ${here.count}` : ''}${here.todo ? `: ${here.todo}` : ''}`
      : 'Nothing is waiting on you'
    return (
      <div className="nx nx-fold" data-live={live ? '' : undefined}>
        <Tip text={text} focusable>
          <I aria-hidden className="size-3.5 shrink-0 text-fg-3" />
        </Tip>
        <span className="nx-fold-say">{text}</span>
        {!!lane?.count && (
          <Tip text={`${lane.count} review thread${lane.count === 1 ? '' : 's'} to answer`} focusable>
            <span className="nx-fold-n">
              <MessagesSquare aria-hidden className="size-3" />
              {lane.count}
            </span>
          </Tip>
        )}
        {going.error && (
          <Tip text={going.error} focusable>
            <span className="nx-fold-n" role="alert">
              <CircleX aria-hidden className="size-3" />
            </span>
          </Tip>
        )}
        {d ? (
          <span className="nx-fold-go">
            {mine && live ? (
              <span className="nx-going">
                {mine.steps.filter((x) => x.state === 'done').length} of {mine.steps.length} done
              </span>
            ) : ask && onDecide ? (
              <Button variant="outline" size="sm" tip={d.title} onClick={() => onDecide(ask.text)}>
                Decide
              </Button>
            ) : (
              <Btn
                variant="primary"
                size="sm"
                icon={publishes ? Upload : Rocket}
                tip={d.title}
                busy={going.pending && mine?.dir === d.title}
                disabled={live}
                onClick={() => (publishes ? arm(`go:${d.title}`, () => start(d, {}, {})) : start(d, {}, {}))}
              >
                {armed === `go:${d.title}` ? <ArmLabel>Confirm</ArmLabel> : 'Go'}
              </Btn>
            )}
          </span>
        ) : (
          action && <span className="nx-fold-go">{action}</span>
        )}
      </div>
    )
  }
  return (
    <div className="nx" data-live={live ? '' : undefined} data-reviews={lane ? '' : undefined}>
      <div className="nx-in">
        <Path stops={stops} />
        {lane?.rows}
        {ways.length ? (
          <ul className="nx-ways" aria-label="Ways forward">
            {ways.map((d) => (
              <Way
                key={d.title}
                d={d}
                go={cur}
                live={live}
                pending={going.pending && mine?.dir === d.title}
                armed={armed === `go:${d.title}`}
                publishOff={!!publishOff}
                onDecide={onDecide}
                onGo={() =>
                  d.steps.some((m) => m.act === 'publish')
                    ? arm(`go:${d.title}`, () => start(d, {}, {}))
                    : start(d, {}, {})
                }
              />
            ))}
          </ul>
        ) : (
          <p className="nx-idle">
            <span>{idle ?? 'Nothing offered right now.'}</span>
            {action}
          </p>
        )}
        {going.error && (
          <p className="nx-why" role="alert">
            {going.error}
          </p>
        )}
      </div>
    </div>
  )
}
