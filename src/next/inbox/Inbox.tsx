// The Inbox: home. One list of everything that waits on you, pull requests and tickets together, ranked (waiting.ts),
// one row each, and one quiet line for the agents at work. It holds still while you read it (hold.ts): what the live
// lists would add or move waits behind a pill at the top, out of the flow, until you press it or look away.
import { useView } from '../live.tsx'
import { useHeld } from '../../held.ts'
import { missingTitle } from '../../components/Missing.tsx'
import { RowAct } from '../work/RowAct.tsx'
import { prRowDo, ticketRowDo } from '../work/rowAct.ts'
import { Check, RotateCw, Sparkles, X, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../design/Button.tsx'
import { Empty } from '../../design/Empty.tsx'
import { useBasic } from '../../level.ts'
import { ago, useNow } from '../../lib.ts'
import { useConnected, useHealthOf } from '../../live.ts'
import { useLevelSwitch } from '../kit/LevelSwitch.tsx'
import { usePublishHeld } from './heldStore.ts'
import { useHeldList } from './useHeldList.ts'
import { plainClick, Reading, Section } from './Rows.tsx'
import { RULES, useInbox } from './useInbox.ts'
import { isNext, isReview, type Item } from './waiting.ts'
import { SkillPlans, useReadyPlans } from './SkillPlans.tsx'

const GIVE_UP = 8000 // ms without the live connection before the wait is said to have failed

/** "synced 2 minutes ago", from the last read of GitHub; nothing until one happened. */
export function useSynced(): string {
  const at = useHealthOf((h) => h.lastPollAt),
    now = useNow()
  return at ? `synced ${ago(at, now)}` : ''
}

export { plainClick }

/** The one calm block for an empty place: said once, with the one way on. No card, no border: the kit's Empty, under
 *  the names the lists use (`quiet`: one line a row tall, for a section with nothing in it). */
export function Calm({
  icon = Check,
  heading,
  line,
  action,
  onAction,
  quiet,
  className,
}: {
  icon?: LucideIcon
  heading: string
  line?: string
  action?: string
  onAction?: () => void
  quiet?: boolean
  className?: string
}) {
  // (the kit names the sentence `title`: given as an object, since the design ratchet counts every such attribute as a tooltip)
  const says = { title: heading, hint: line }
  return quiet ? (
    <Empty quiet className={className} {...says} />
  ) : (
    <Empty
      icon={icon}
      className={className}
      {...says}
      action={
        action && (
          <Button variant="quiet" onClick={onAction}>
            {action}
          </Button>
        )
      }
    />
  )
}

const SEEN = 'level-intro'
/** The first time this browser opens the app in Basic: one line over the foot of the list saying Concierge
 *  starts condensed, with the way to Advanced and "Got it". Gone once answered. */
function LevelNote() {
  const basic = useBasic()
  const [gone, setGone] = useState(() => {
    try {
      return !!localStorage.getItem(SEEN)
    } catch {
      return true
    }
  })
  const done = () => {
    try {
      localStorage.setItem(SEEN, '1')
    } catch {
      /* private window */
    }
    setGone(true)
  }
  const sw = useLevelSwitch()
  if (!basic || gone) return sw.dialog
  return (
    <aside aria-label="About Basic" className="level-note">
      {/* one line: what it is, the way to Advanced, and the way to dismiss it (the list's rows end above it) */}
      <div className="lcol px-pane-pad">
        <Sparkles aria-hidden className="mr-1 size-4 shrink-0 text-accent-text" />
        <span className="min-w-0 flex-1 truncate text-fg-1">Concierge starts in Basic</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Switch to Advanced"
          onClick={() => {
            done()
            void sw.ask('advanced')
          }}
        >
          Advanced
        </Button>
        <Button variant="quiet" size="sm" onClick={done}>
          Got it
        </Button>
        {sw.dialog}
      </div>
    </aside>
  )
}

export function Inbox({
  focus,
  selected,
  beside,
  hrefOf,
  onOpen,
  onWork,
  onAllRepos,
}: {
  focus?: string
  selected?: string
  beside: boolean // the home pane stands beside the list (it says "caught up", so the list does not)
  hrefOf: (id: string) => string
  onOpen: (item: Item) => void
  onWork: () => void
  onAgents?: () => void // (unused: the agents at work are said once, by the dock's watch at the list's foot)
  onAllRepos: () => void
}) {
  const lists = useInbox(focus),
    plans = useReadyPlans(),
    live = plans && lists, // read with the ready plans, so their lines never arrive after the rest
    now = useNow(),
    synced = useSynced(),
    connected = useConnected()
  const { held, pill, letIn, bind } = useHeldList(live, focus ?? '')
  usePublishHeld('inbox', live ? held.rows : undefined) // the home pane beside reads what is drawn
  // the lists never came and the connection is down: said, instead of rows that wait for ever
  const [lost, setLost] = useState(false)
  useEffect(() => {
    if (live || connected) {
      setLost(false)
      return
    }
    const t = setTimeout(() => setLost(true), GIVE_UP)
    return () => clearTimeout(t)
  }, [!!live, connected]) // eslint-disable-line react-hooks/exhaustive-deps
  // a row's one step, without opening it: the same as in Work's lists (work/rowAct.ts)
  const { prs, tickets } = useView(selected, focus),
    heldRepos = useHeld()
  const actOf = (r: { kind: 'pr' | 'ticket'; id: string }) => {
    const p = r.kind === 'pr' ? prs?.find((x) => x.id === r.id) : undefined,
      t = r.kind === 'ticket' ? tickets.find((x) => x.id === r.id) : undefined
    if ((p && heldRepos[p.repo]) || (t?.repo && heldRepos[t.repo])) return undefined
    const d = p
      ? prRowDo(p, p.missing.length ? missingTitle(p.missing) : undefined)
      : t && ticketRowDo(t, RULES.ticketGroup(t))
    return d && <RowAct d={d} />
  }
  const sec = {
    selected,
    hrefOf,
    now,
    actOf,
    onOpen: (i: { key: string }) => onOpen(held.rows.find((r) => r.key === i.key)!),
  }
  const owed = held.rows.filter((r) => !isNext(r) && !isReview(r)),
    asked = held.rows.filter(isReview)
  const later = useMemo(() => held.rows.filter(isNext).map((r) => ({ ...r, quiet: true })), [held.rows])

  return (
    <section aria-label="Inbox" className="list-pane">
      <header className="shrink-0">
        <div className="lcol list-head">
          <h1 className="type-heading">Inbox</h1>
          {/* what waits out: in the heading's row, over nothing the list holds, so pressing it is the only thing that moves a row */}
          <span aria-live="polite" className="flex min-w-0 flex-1 justify-end">
            <Button
              variant="quiet"
              size="sm"
              icon={RotateCw}
              onClick={letIn}
              tabIndex={pill ? 0 : -1}
              className={`shrink-0 transition-opacity duration-150 motion-reduce:transition-none ${pill ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
              tip="Show the list as it is now"
              tipSide="bottom"
            >
              {pill || 'Up to date'}
            </Button>
          </span>
          {focus && (
            <Button
              variant="ghost"
              size="sm"
              icon={X}
              onClick={onAllRepos}
              tip={`Only ${focus} is listed. Show every repository`}
              tipSide="bottom"
            >
              {focus.split('/')[1] ?? focus}
            </Button>
          )}
        </div>
      </header>
      <div className="relative min-h-0 flex-1" {...bind}>
        <div className="list-scroll">
          {/* (rows are as tall as they are, so the scroll ends clear of the agents strip; a state takes the list's height) */}
          <div className={`lcol ${live && (held.rows.length || plans?.length) ? '' : 'h-full'}`}>
            {!live ? (
              lost ? (
                <div role="alert" className="state-line">
                  <span className="min-w-0 flex-1 text-fg-2">Concierge is not answering</span>
                  <Button variant="quiet" size="sm" onClick={() => location.reload()}>
                    Try again
                  </Button>
                </div>
              ) : (
                <Reading label="Reading what needs you" />
              )
            ) : held.rows.length ? (
              <>
                {/* three sections: what needs you (the one number: the rail's badge and the tab's title), the reviews asked of you, what is next */}
                {owed.length ? (
                  <Section heading="Needs you" count={owed.filter((r) => !r.gone).length} rows={owed} {...sec} />
                ) : (
                  <Calm quiet heading="Nothing needs you now" />
                )}
                {asked.length > 0 && (
                  <Section heading="To review" count={asked.filter((r) => !r.gone).length} rows={asked} {...sec} />
                )}
                <SkillPlans plans={plans!} />
                {later.length > 0 && <Section heading="Up next" rows={later} {...sec} />}
              </>
            ) : plans?.length ? (
              <SkillPlans plans={plans} />
            ) : beside ? (
              // the pane beside says it (one message for the page): here only the heading and one quiet line
              <Calm quiet heading="Nothing needs you" />
            ) : (
              <div className="flex h-full items-center justify-center">
                <Calm heading="You are caught up" line={synced} action="See all work" onAction={onWork} />
              </div>
            )}
          </div>
        </div>
      </div>
      <LevelNote />
    </section>
  )
}
