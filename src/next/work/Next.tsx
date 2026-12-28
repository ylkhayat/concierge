// The Next panel (the board's lane at rest, and the header menu's "Ways forward" on the other tabs): what drives the PR or
// the ticket to done. Left: the path to done, a short chain of stops (path.ts), the one you are at saying what to do.
// Right: the ways forward the agent or Concierge offers, one card each, recommended first, each with ONE Go: the old
// card's own write (Moves.tsx useGo), its steps' progress while it runs and their outcome when it ended.
import {
  Check,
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
  type LucideIcon,
} from 'lucide-react'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Offered } from '../../../server/contract.ts'
import { publishOnly } from '../../../shared/publish.ts'
import type { Go } from '../../../server/moves.ts'
import { ArmLabel, useArm } from '../../arm.tsx'
import { ACT, useGo, type Next } from '../../components/Moves.tsx'
import { Btn, Button } from '../../design/Button.tsx'
import { Menu } from '../../design/Menu.tsx'
import { Tip } from '../../design/Tip.tsx'
import { goLive, listed } from '../../now.ts'
import { nowOf, type Stop, type StopKey } from './path.ts'
import { stepGroups, stepsSay, waysOrder } from './ways.ts'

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
        const I = STOP_ICON[s.key]
        return (
          <li
            key={s.key}
            className="nx-stop"
            data-state={s.state}
            data-lit={lane?.hot && s.key === 'threads' ? '' : undefined}
            aria-current={s === here ? 'step' : undefined}
          >
            <Tip text={`${s.label}${s.count ? ` · ${s.count}` : ''}: ${STATE_WORD[s.state]}`} focusable>
              <I aria-label={`${s.label}: ${STATE_WORD[s.state]}`} className="nx-icon size-3.5 shrink-0" />
            </Tip>
            <span className="nx-stop-name">
              {s.label}
              {s.count && <span className="nx-count">{s.count}</span>}
            </span>
            {s.todo && s === here && <span className="nx-todo">{s.todo}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** One way forward, a card of three rows: its name (and whether it is the recommended one); its steps, each a chip of
 *  one height with its icon in a square; its foot, who offered it at the left and its Go at the right (or, when it runs,
 *  how far it is). */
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
      </p>
      {settles && (
        <span className="nx-settles">
          settles {settles.n} of {settles.of}
        </span>
      )}
      {/* its steps by kind, each kind once with how many (ways.ts): nine steps read as four chips; a chip's tip lists them */}
      <ol className="nx-steps">
        {stepGroups(d.steps, mine).map((g) => {
          const A = ACT[g.act],
            m = d.steps[g.at[0]],
            n = g.at.length,
            S = g.state && STEP_MARK[g.state]
          const step = (
            <>
              <span className="nx-step-ico" aria-hidden>
                <A.icon className="size-3" />
              </span>
              {A.label}
              {n > 1 && <span className="nx-step-n">{mine ? `${g.done}/${n}` : `×${n}`}</span>}
              {S && <S aria-hidden className={`size-3 ${g.state === 'running' ? 'animate-spin' : ''}`} />}
            </>
          )
          return (
            <li key={g.at[0]} className="nx-step" data-state={g.state}>
              {g.act === 'decide' && onDecide && !mine ? (
                <Button variant="ghost" size="sm" className="nx-decide" onClick={() => onDecide(m.text)}>
                  {step}
                </Button>
              ) : (
                <Tip text={g.at.map((i) => d.steps[i].text).join(' · ')} focusable>
                  <span className="nx-step-in">{step}</span>
                </Tip>
              )}
            </li>
          )
        })}
      </ol>
      <span className="nx-go">
        {/* who offered it, at the foot's left: the head is the way's name alone */}
        <span className="nx-by">by {d.by === 'concierge' ? 'Concierge' : 'the agent'}</span>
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
            variant="outline" // (the page's one primary is in its header: a way's Go is a quiet control in the lane)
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
  ownPublish,
  onDecide,
  idle,
}: {
  stops: Stop[]
  next: Next
  replyUrl: string
  publishOff?: boolean
  ownPublish?: boolean // the page's header has the Publish button: Publish alone is not offered again as a way
  onDecide?: (q: string) => void // a decision's question, put in the composer to answer
  idle?: string // the page's own word on what is next, when nothing is offered
  action?: ReactNode // (the header's primary button: no longer said again here; the header has it)
}) {
  const v = next.data
  const all = useMemo(() => listed(v).filter((d) => !ownPublish || !publishOnly(d)), [v, ownPublish])
  const { going, mine, start } = useGo(next, replyUrl)
  const { armed, arm } = useArm()
  const cur = going.pending ? mine : v?.go,
    live = going.pending || goLive(v?.go)
  // one row of ways at any count (ways.ts): the one in front first; the others the row has no room for are in its menu,
  // and one chosen there comes to the front
  const [front, setFront] = useState<string>()
  const ways = useMemo(() => waysOrder(all, front, live ? cur?.dir : undefined), [all, front, live, cur?.dir])
  const lane = useContext(LaneReviewsCtx),
    folded = useContext(LaneFoldCtx)
  if (folded) {
    // one line: the stop you are at (an icon, its name and the one thing to do) and how many threads wait. No button: the
    // page's one action is in its header, a way's Go is in the open lane
    const here = nowOf(stops),
      I = here ? STOP_ICON[here.key] : live || idle ? Workflow : Check, // (the tick only when nothing waits at all)
      d = ways[0]
    const text = here
      ? here.todo
        ? `${here.todo}${here.count ? ` · ${here.count}` : ''}`
        : `${here.label}${here.count ? ` · ${here.count}` : ''}`
      : (idle ?? 'Nothing is waiting on you') // (no stop to name: the page's own sentence, the header's words)
    return (
      <div className="nx nx-fold" data-live={live ? '' : undefined}>
        <I aria-hidden className="size-3.5 shrink-0 text-fg-3" />
        <span className="nx-fold-say">{text}</span>
        {!!lane?.count && (
          <span className="nx-fold-n">
            <MessagesSquare aria-hidden className="size-3" />
            {lane.count}
          </span>
        )}
        {going.error && (
          <Tip text={going.error} focusable>
            <span className="nx-fold-n" role="alert">
              <CircleX aria-hidden className="size-3" />
            </span>
          </Tip>
        )}
        {d && mine && live && (
          <span className="nx-going">
            {mine.steps.filter((x) => x.state === 'done').length} of {mine.steps.length} done
          </span>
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
            {/* (shown by the row's own width: only when a way has no room in it, board.css .nx-more) */}
            <li className="nx-more">
              <Menu
                variant="ghost"
                size="sm"
                side="top"
                align="end"
                tip="Every way forward: choose one to bring it to the front"
                items={[
                  { heading: 'Ways forward' },
                  ...ways.map((w) => ({
                    id: w.title,
                    label: w.title,
                    hint: [
                      stepsSay(w.steps, (a) => ACT[a].label),
                      `by ${w.by === 'concierge' ? 'Concierge' : 'the agent'}`,
                      w.recommended && 'recommended',
                    ]
                      .filter(Boolean)
                      .join(' · '),
                    disabled: live,
                    onSelect: () => setFront(w.title),
                  })),
                ]}
              >
                All {ways.length}
              </Menu>
            </li>
          </ul>
        ) : (
          <p className="nx-idle">
            <span>{idle ?? 'Nothing offered right now.'}</span>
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
