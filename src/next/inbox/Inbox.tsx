// The Inbox: home. One list of everything that waits on you, pull requests and tickets together, ranked (waiting.ts),
// one row each, and one quiet line for the agents at work. It holds still while you read it (hold.ts): what the live
// lists would add or move waits behind a pill at the top, out of the flow, until you press it or look away.
import { LevelIntro } from '../kit/LevelIntro.tsx'
import { ArrowRight, Bot, Check, RotateCw, X, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../design/Button.tsx'
import { ago, useNow } from '../../lib.ts'
import { useConnected, useHealthOf } from '../../live.ts'
import { usePublishHeld } from './heldStore.ts'
import { useHeldList } from './useHeldList.ts'
import { plainClick, Reading, Section } from './Rows.tsx'
import { useCounts, useInbox } from './useInbox.ts'
import { isNext, isReview, type Item } from './waiting.ts'

const GIVE_UP = 8000 // ms without the live connection before the wait is said to have failed

/** "synced 2 minutes ago", from the last read of GitHub; nothing until one happened. */
export function useSynced(): string {
  const at = useHealthOf((h) => h.lastPollAt),
    now = useNow()
  return at ? `synced ${ago(at, now)}` : ''
}

export { plainClick }

/** The one calm card for an empty list: said once, with the one way on. `synced`: the sync time, when the list beside
 *  it does not say it. */
export function Calm({
  icon: Icon = Check,
  heading,
  line,
  action,
  onAction,
  tone = 'ok',
}: {
  icon?: LucideIcon
  heading: string
  line?: string
  action?: string
  onAction?: () => void
  tone?: 'ok' | 'quiet'
}) {
  return (
    <section
      aria-label={heading}
      className="flex w-full max-w-sm flex-col items-center gap-1 rounded-card border border-line bg-surface-1 px-8 py-10 text-center"
    >
      <span
        className={`mb-2 grid size-9 place-items-center rounded-full ${tone === 'ok' ? 'bg-ok/10 text-ok-text' : 'bg-fill text-fg-3'}`}
      >
        <Icon aria-hidden className="size-4" />
      </span>
      <p className="text-title font-semibold text-fg-1">{heading}</p>
      <p className="h-5 text-small text-fg-3">{line}</p>
      {action && (
        <Button variant="quiet" className="mt-3" onClick={onAction}>
          {action}
        </Button>
      )}
    </section>
  )
}
export const CaughtUp = ({ synced, onWork }: { synced?: string; onWork: () => void }) => (
  <Calm heading="Nothing needs you" line={synced} action="See all work" onAction={onWork} />
)

export function Inbox({
  focus,
  selected,
  hrefOf,
  onOpen,
  onWork,
  onAgents,
  onAllRepos,
}: {
  focus?: string
  selected?: string
  beside: boolean // the home pane stands beside the list
  hrefOf: (id: string) => string
  onOpen: (item: Item) => void
  onWork: () => void
  onAgents?: () => void // none (Basic): the line says it, and goes nowhere
  onAllRepos: () => void
}) {
  const live = useInbox(focus),
    counts = useCounts(focus),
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
  const sec = { selected, hrefOf, now, onOpen: (i: { key: string }) => onOpen(held.rows.find((r) => r.key === i.key)!) }
  const owed = held.rows.filter((r) => !isNext(r) && !isReview(r)),
    asked = held.rows.filter(isReview)
  const later = useMemo(() => held.rows.filter(isNext).map((r) => ({ ...r, quiet: true })), [held.rows])

  const Line = onAgents ? 'a' : 'div'
  return (
    <section aria-label="Inbox" className="@container flex h-full min-h-0 flex-col">
      <header className="flex h-page-head shrink-0 items-center gap-2 px-pane-pad">
        <h1 className="text-title font-semibold text-fg-1">Inbox</h1>
        {/* what waits out: in the heading's row, over nothing the list holds, so pressing it is the only thing that moves a row */}
        <span aria-live="polite" className="flex min-w-0 flex-1 justify-end">
          <Button
            variant="quiet"
            size="sm"
            icon={RotateCw}
            onClick={letIn}
            tabIndex={pill ? 0 : -1}
            className={`w-28 shrink-0 rounded-full transition-opacity duration-150 motion-reduce:transition-none ${pill ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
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
      </header>
      <LevelIntro />
      <div className="relative min-h-0 flex-1" {...bind}>
        <div className="h-full overflow-y-auto pb-3" style={{ scrollbarGutter: 'stable' }}>
          {!live ? (
            lost ? (
              <div role="alert" className="flex items-center gap-3 px-5 py-4 text-small text-fg-2">
                <span className="min-w-0 flex-1">Concierge is not answering, so the inbox could not be read.</span>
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
                <Section first heading="Needs you" count={owed.filter((r) => !r.gone).length} rows={owed} {...sec} />
              ) : (
                <>
                  <h2 className="label flex h-8 items-center px-5 text-fg-4">Needs you</h2>
                  <p className="flex h-10 items-center px-5 text-small text-fg-3">Nothing needs you now</p>
                </>
              )}
              {asked.length > 0 && (
                <Section heading="To review" count={asked.filter((r) => !r.gone).length} rows={asked} {...sec} />
              )}
              {later.length > 0 && <Section heading="Up next" rows={later} {...sec} />}
            </>
          ) : (
            <div className="flex h-full items-center justify-center px-4">
              <CaughtUp synced={synced} onWork={onWork} />
            </div>
          )}
        </div>
      </div>
      {/* the second and last section: the agents, as one line that goes to them (a bar of the same size until the list and the count are in) */}
      <Line
        {...(onAgents && { href: '/running', onClick: plainClick(onAgents) })}
        className="group flex h-11 shrink-0 items-center gap-2.5 border-t border-line px-5 text-small text-fg-3 outline-offset-0 hov hover:text-fg-1"
      >
        <Bot aria-hidden className="size-4 shrink-0" />
        {live && counts.workingKnown ? (
          <span className="min-w-0 flex-1 truncate">
            {counts.working ? `${counts.working} agent${counts.working === 1 ? '' : 's'} at work` : 'No agents at work'}
          </span>
        ) : (
          <span className="flex min-w-0 flex-1">
            <span aria-hidden className="h-3 w-28 rounded-chip bg-fill" />
            <span className="sr-only">Reading the agents at work</span>
          </span>
        )}
        <ArrowRight
          aria-hidden
          className={`size-3.5 shrink-0 opacity-0 transition-opacity ${onAgents ? 'group-hover:opacity-100 group-focus-visible:opacity-100' : ''}`}
        />
      </Line>
    </section>
  )
}
