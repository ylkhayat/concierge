// The dock of a thread: what is happening now, and what comes next. Two places that never move, on a PR, a ticket and
// the phone alike. The Now line is one sentence from the server (/next's `now`: who has the move and what it is at),
// with Stop only while an agent's run can be stopped and the run's ledger one click away. The Next card under it is
// the offer in one of its states (components/Moves.tsx), then the page's own step when it has one (run a review, open
// the PR). It used to be a working bar and a next card swapping in one slot, at different widths, with their own
// wording each; the header and the card could say two different things about the same moment.
import { ChevronUp, ListChecks, Square } from 'lucide-react'
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import type { Now } from '../../server/contract.ts'
import { useAct } from '../act.ts'
import { Btn } from '../design/Btn.tsx'
import { MovesCard, type Next } from '../components/Moves.tsx'
import { useNow } from '../lib.ts'
import { elapsed } from '../now.ts'
import { StopAbove } from '../ui/Thread.tsx'

// each tone's colour, as the dot's --now (tokens.css: one meaning per status colour)
const DOT: Record<Now['tone'], string> = {
  run: 'var(--st-run)',
  wait: 'var(--st-wait)',
  ok: 'var(--st-ok)',
  fail: 'var(--st-fail)',
  idle: 'var(--fg-4)',
}

/** The Now line of the answer when it has one, else the page's own reading (while /next loads, or with no run to read it from). */
export const nowOf = (next: Next, fallback: Now): Now => (next.data?.now?.line ? next.data.now : fallback)

/**
 * One line, always there: a dot in the tone, the sentence, what it is at, for how long. Stop shows only when the
 * server says an agent's run can be stopped (never for what Concierge runs itself: a job, a watch, a rebase), and says
 * "Stopping…" from the click until the answer. The run's ledger (its plan, its steps, what runs in the background)
 * opens over the line; it never takes its place.
 */
export function NowLine({
  now,
  stop,
  ledger,
  driver,
  fold,
}: {
  now: Now
  fold?: { open: boolean; toggle: () => void; label: string; yours: boolean; quick?: ReactNode } // one column: the Next card folds under this line
  stop?: () => unknown // ends the agent's run
  ledger?: ReactNode // the run's plan and steps
  driver?: string // another page's agent drives this one: said, so a Go or a message from here is understood to go there
}) {
  const id = 'now' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const live = now.tone === 'run'
  const at = useNow(now.since ? (live ? 1000 : 15_000) : 3_600_000)
  // Stop is a write like any other: pending until the server answers (the run's own end then changes the line), one
  // run at a time, its refusal beside it
  const stopping = useAct(async () => {
    await stop?.()
  })
  const canStop = !!stop && !!now.stop && now.who !== 'concierge'
  const detail = stopping.pending
    ? 'Stopping…'
    : [now.detail, driver && `driven from ${driver}`].filter(Boolean).join(' · ')
  return (
    <div className="now-line" style={{ '--now': DOT[now.tone] } as CSSProperties} data-now={`${now.who}:${now.state}`}>
      <span aria-hidden className={`now-dot ${live ? 'now-live' : ''}`} />
      <p role="status" className="flex min-w-0 flex-1 items-baseline gap-1.5">
        {/* a failure keeps its reason whole, on two lines: cut to one, the file that failed was the part cut off */}
        <span
          className={`max-w-full font-semibold text-fg-1 ${now.tone === 'fail' ? 'min-w-0 line-clamp-2' : 'shrink-0 truncate'}`}
          title={now.line}
        >
          {now.line}
        </span>
        {detail && (
          <span className="min-w-0 truncate text-fg-3" title={detail}>
            {detail}
          </span>
        )}
      </p>
      {now.since && (
        <time
          className="shrink-0 font-mono text-micro tabular-nums text-fg-4"
          dateTime={now.since}
          title={`Since ${new Date(now.since).toLocaleString('en-GB')}`}
        >
          {elapsed(now.since, at)}
        </time>
      )}
      {canStop && (
        <Btn
          variant="ghost"
          size="sm"
          icon={Square}
          iconClass="size-3 fill-current"
          className="shrink-0 hover:text-fail-text"
          act={stopping}
        >
          {stopping.pending ? 'Stopping…' : 'Stop'}
        </Btn>
      )}
      {/* one column: the page's own step as a small button on this line, so it is in sight while the Next card is folded */}
      {fold?.quick && !fold.open && <span className="shrink-0 @[1100px]/thread:hidden">{fold.quick}</span>}
      {fold && (
        <button
          onClick={fold.toggle}
          aria-expanded={fold.open}
          title={fold.open ? 'Fold what comes next' : 'Show what comes next'}
          className={`btn-ghost btn-sm inline-flex max-w-[45%] shrink-0 items-center gap-1 !px-1.5 @[1100px]/thread:hidden ${fold.yours && !fold.open ? 'font-medium text-accent-text' : ''}`}
        >
          <span className="truncate">{fold.label}</span>
          <ChevronUp
            className={`size-3.5 shrink-0 transition-transform duration-200 ${fold.open ? 'rotate-180' : ''}`}
          />
        </button>
      )}
      {ledger && (
        <>
          <button
            popoverTarget={id}
            style={{ anchorName: `--${id}` } as CSSProperties}
            aria-label="The run’s plan and steps"
            title="The run’s plan and steps"
            className="btn-ghost btn-sm shrink-0 !px-1.5"
          >
            <ListChecks className="size-3.5" />
          </button>
          <div
            id={id}
            popover="auto"
            style={
              {
                positionAnchor: `--${id}`,
                positionArea: 'top span-left',
                positionTryFallbacks: 'flip-inline, flip-block',
                inset: 'auto',
              } as CSSProperties
            }
            className="m-0 mb-1.5 max-h-[min(60vh,520px)] w-[min(440px,92vw)] overflow-y-auto rounded-card border-0 bg-surface-2 p-3 text-fg-2 shadow-e2"
          >
            <StopAbove.Provider value={canStop}>{ledger}</StopAbove.Provider>
          </div>
        </>
      )}
    </div>
  )
}

/**
 * The dock: the Now line over the Next card, one card, one size. `own` is the page's own next step (not the agent's
 * offer: start a run, post the review, open the PR), under the offer; `fallback` is the page's reading of now, shown
 * until /next has said its own.
 */
export function Dock({
  next,
  fallback,
  stop,
  ledger,
  here,
  replyUrl,
  replanUrl,
  busy,
  own,
  ownTitle,
  quick,
}: {
  next: Next
  fallback: Now
  stop?: () => unknown
  ledger?: ReactNode
  here?: string[] // this page's own keys (a PR's id, exec:<run>): a driver that is none of them is named on the Now line
  replyUrl?: string
  replanUrl?: string
  busy?: boolean
  own?: ReactNode
  ownTitle?: string
  quick?: ReactNode // the page's own step, small: on the Now line where the Next card is folded (one column)
}) {
  const now = nowOf(next, fallback),
    driver = next.data?.driver
  // one column (the panel is a tab, the chat has the width): the conversation is what the page is for, so the Next card
  // folds under the Now line and opens on a click. Open, it took a third of the height between the chat and the box,
  // cut off mid-card. Side by side it is always open (the fold's button and this state do nothing there)
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [next.url])
  const ways = next.data?.steps?.directions?.length ?? 0
  const fold = {
    open,
    toggle: () => setOpen(!open),
    yours: !!own || now.who === 'you',
    quick,
    label: (ownTitle !== now.line && ownTitle) || (ways ? `Next · ${ways} ${ways === 1 ? 'way' : 'ways'}` : 'Next'),
  }
  return (
    <section aria-label="Now and next" className="card flex max-h-full min-h-0 flex-col">
      <NowLine
        now={now}
        stop={stop}
        ledger={ledger}
        fold={fold}
        driver={driver && !here?.includes(driver.key) ? driver.label : undefined}
      />
      {/* the page's own next step (Run, open the PR) is the one thing to do here: where it has a small form (`quick`) that
          is on the Now line while this is folded; where it has none, it stays in sight under the line. Folded away whole,
          the only action of the page was behind a "Next" nobody opened */}
      <div
        className={`min-h-0 space-y-2 overflow-y-auto border-t border-line px-3 pb-2.5 pt-2 @[1100px]/thread:block ${open || (own && !quick) ? '' : 'hidden'}`}
      >
        <div className={`space-y-2 @[1100px]/thread:block ${open ? '' : 'hidden'}`}>
          <p className="label text-fg-4">Next</p>
          {next.url && replyUrl ? (
            <MovesCard
              next={next}
              replyUrl={replyUrl}
              replanUrl={replanUrl}
              busy={busy}
              headed
              idle={own ? undefined : now.line}
              hush={!!own}
            />
          ) : (
            !own && (
              <p role="status" className="next-note text-fg-3">
                Nothing to choose right now · {now.line}
              </p>
            )
          )}
        </div>
        {own && (
          <div className="space-y-1.5">
            {ownTitle && ownTitle !== now.line && <p className="text-small font-semibold text-fg-1">{ownTitle}</p>}
            {own}
          </div>
        )}
      </div>
    </section>
  )
}
