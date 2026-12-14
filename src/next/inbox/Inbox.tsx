// The Inbox: home. One list of everything that waits on you, pull requests and tickets together, ranked (waiting.ts),
// one row each, and one quiet line for the agents at work. It holds still while you read it (hold.ts): what the live
// lists would add or move waits behind a pill at the top, out of the flow, until you press it or look away.
import { ArrowRight, Bot, Check, CircleDot, GitPullRequest, RotateCw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Button } from '../../design/Button.tsx'
import { ago } from '../../lib.ts'
import { useNow } from '../../lib.ts'
import { useConnected, useHealthOf } from '../../live.ts'
import { short } from '../../time.ts'
import { hold, pillOf } from './hold.ts'
import { useCounts, useInbox } from './useInbox.ts'
import { isNext, isReview, type Item, type Tone } from './waiting.ts'

/** A row's height, and its skeleton's: two lines, fixed. */
const ROW = 'h-14 @max-sm:h-20' // a column under 384px wide gives the title two lines, in every row, so none is taller than another
const DOT: Record<Tone, string> = { wait: 'bg-wait', fail: 'bg-fail', run: 'bg-run', idle: 'bg-fg-4' }
const LOOK_AWAY = 2000 // ms the list is left alone before what waited out is let in
const GIVE_UP = 8000 // ms without the live connection before the wait is said to have failed

/** "synced 2 minutes ago", from the last read of GitHub; nothing until one happened. */
export function useSynced(): string {
  const at = useHealthOf((h) => h.lastPollAt), now = useNow()
  return at ? `synced ${ago(at, now)}` : ''
}

/** A plain left click goes through `go`; a modified one (new tab, new window) is the browser's. */
export const plainClick = (go: () => void) => (e: MouseEvent) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); go() }

function Row({ item, on, href, now, onOpen }: { item: Item & { gone?: boolean }; on: boolean; href: string; now: number; onOpen: () => void }) {
  const later = isNext(item) // "Up next": the same row, quieter
  const Kind = item.kind === 'pr' ? GitPullRequest : CircleDot
  return (
    <li>
      <a href={href} data-inbox-row={item.id} aria-current={on ? 'true' : undefined} onClick={plainClick(onOpen)}
         className={`flex ${ROW} items-center @max-sm:items-start @max-sm:pt-3 gap-3 rounded-ctl px-3 outline-offset-0 ${on ? 'sel-row' : 'hov'} ${item.gone ? 'opacity-50' : ''}`}>
        <span className="flex w-4 shrink-0 flex-col items-center gap-2.5">
          <Kind aria-hidden className="size-3.5 text-fg-3" />
          {/* one box for the dot and for the check that replaces it: the swap moves nothing */}
          <span aria-hidden className="grid size-3 place-items-center">{item.gone ? <Check className="size-3 text-ok-text" /> : <span className={`size-2 rounded-full ${DOT[item.tone]}`} />}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-body leading-5 @max-sm:line-clamp-2 @max-sm:whitespace-normal ${later ? 'text-fg-2' : 'font-medium text-fg-1'}`}>{item.title}</span>
          <span className="flex items-baseline gap-1.5 text-small leading-5 text-fg-3">
            {/* a row that stopped waiting keeps its words where they were (dimmed, with a check): nothing beside them moves */}
            <span className="truncate">{item.why}{item.gone && <span className="sr-only"> (no longer waits on you)</span>}</span>
            <span className="shrink-0 font-mono text-meta text-fg-4">{item.ref}</span>
            <span className="ml-auto shrink-0 pl-2 text-meta tabular-nums text-fg-4">{short(item.at, now)}</span>
          </span>
        </span>
      </a>
    </li>
  )
}

/** The one calm card for an empty inbox: said once, with the one way on. */
export function CaughtUp({ synced, onWork }: { synced: string; onWork: () => void }) {
  return (
    <section aria-label="Caught up" className="flex w-full max-w-sm flex-col items-center gap-1 rounded-card border border-line bg-surface-1 px-8 py-10 text-center">
      <span className="mb-2 grid size-9 place-items-center rounded-full bg-ok/10 text-ok-text"><Check aria-hidden className="size-4" /></span>
      <p className="text-title font-semibold text-fg-1">You are caught up</p>
      <p className="h-5 text-small text-fg-3">{synced}</p>
      <Button variant="quiet" className="mt-3" onClick={onWork}>See all work</Button>
    </section>
  )
}

/** One section of the list: its heading (with its own count when it has one) and its rows. */
function Section({ title, count, rows, first, ...p }: { title: string; count?: number; rows: (Item & { gone?: boolean })[]; first?: boolean; selected?: string; hrefOf: (id: string) => string; now: number; onOpen: (item: Item) => void }) {
  return (
    <>
      <h2 className={`label flex h-8 items-center gap-2 px-5 text-fg-4 ${first ? '' : 'mt-2'}`}>{title}{count !== undefined && <span className="tabular-nums text-fg-3">{count}</span>}</h2>
      <ul className="space-y-px px-2">
        {rows.map((i) => <Row key={i.key} item={i} on={i.id === p.selected} href={p.hrefOf(i.id)} now={p.now} onOpen={() => p.onOpen(i)} />)}
      </ul>
    </>
  )
}

/** The list being read: rows of the real height where the rows will be (under the heading's place), and still: no
 *  shimmer, and nothing moves when the rows arrive. */
const Reading = () => (
  <ul aria-busy="true" aria-label="Reading what needs you" className="px-2 pt-8">
    {[72, 58, 80, 64, 50, 68].map((w, i) => (
      <li key={i} className={`flex ${ROW} items-center gap-3 px-3`}>
        <span className="size-4 shrink-0 rounded-chip bg-fill" />
        <span className="min-w-0 flex-1 space-y-2">
          <span className="block h-3 rounded-chip bg-fill" style={{ width: `${w}%` }} />
          <span className="block h-2.5 rounded-chip bg-fill" style={{ width: `${w - 28}%` }} />
        </span>
      </li>
    ))}
  </ul>
)

export function Inbox({ focus, selected, beside, hrefOf, onOpen, onWork, onAgents, onAllRepos }: {
  focus?: string; selected?: string; beside: boolean // the home pane stands beside the list: it says the sync time and offers all work
  hrefOf: (id: string) => string; onOpen: (item: Item) => void
  onWork: () => void; onAgents: () => void; onAllRepos: () => void
}) {
  const live = useInbox(focus), counts = useCounts(focus), now = useNow(), synced = useSynced(), connected = useConnected()
  // what is on screen, in the order it was last let in; the first answer is shown as it comes, and so is another
  // repository's list (a different list, not this one changing)
  const [shown, setShown] = useState<{ of?: string; rows: Item[] }>()
  if (live && (!shown || shown.of !== focus)) setShown({ of: focus, rows: live })
  const held = useMemo(() => hold(shown?.rows ?? [], live ?? []), [shown, live])
  const latest = useRef(live); latest.current = live
  const letIn = () => { if (latest.current) setShown({ of: focus, rows: latest.current }) }
  // read: the pointer is over the list or the keyboard is in it
  const [over, setOver] = useState(false), [within, setWithin] = useState(false)
  const reading = over || within
  useEffect(() => {
    if (!held.pending || reading) return
    const t = setTimeout(letIn, LOOK_AWAY)
    return () => clearTimeout(t)
  }, [held.pending, reading]) // eslint-disable-line react-hooks/exhaustive-deps
  // the lists never came and the connection is down: said, instead of rows that wait for ever
  const [lost, setLost] = useState(false)
  useEffect(() => {
    if (live || connected) { setLost(false); return }
    const t = setTimeout(() => setLost(true), GIVE_UP)
    return () => clearTimeout(t)
  }, [!!live, connected]) // eslint-disable-line react-hooks/exhaustive-deps
  const pill = pillOf(held)
  const sec = { selected, hrefOf, now, onOpen }
  const owed = held.rows.filter((r) => !isNext(r) && !isReview(r)), asked = held.rows.filter(isReview), later = held.rows.filter(isNext)

  return (
    <section aria-label="Inbox" className="@container flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 px-5">
        <h1 className="text-title font-semibold text-fg-1">Inbox</h1>
        {/* what waits out: in the heading's row, over nothing the list holds, so pressing it is the only thing that moves a row */}
        <span aria-live="polite" className="flex min-w-0 flex-1 justify-end">
          <Button variant="quiet" size="sm" icon={RotateCw} onClick={letIn} tabIndex={pill ? 0 : -1} className={`w-28 shrink-0 rounded-full transition-opacity duration-150 motion-reduce:transition-none ${pill ? 'opacity-100' : 'pointer-events-none opacity-0'}`} tip="Show the list as it is now" tipSide="bottom">{pill || 'Up to date'}</Button>
        </span>
        {focus && <Button variant="ghost" size="sm" icon={X} onClick={onAllRepos} tip={`Only ${focus} is listed. Show every repository`} tipSide="bottom">{focus.split('/')[1] ?? focus}</Button>}
      </header>
      <div className="relative min-h-0 flex-1" onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}
           onFocus={() => setWithin(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setWithin(false) }}>
        <div className="h-full overflow-y-auto pb-3" style={{ scrollbarGutter: 'stable' }}>
          {!live ? (lost ? (
            <div role="alert" className="flex items-center gap-3 px-5 py-4 text-small text-fg-2">
              <span className="min-w-0 flex-1">Concierge is not answering, so the inbox could not be read.</span>
              <Button variant="quiet" size="sm" onClick={() => location.reload()}>Try again</Button>
            </div>
          ) : <Reading />) : held.rows.length ? (
            <>
              {/* three sections: what needs you (the one number: the rail's badge and the tab's title), the reviews asked of you, what is next */}
              {owed.length ? <Section first title="Needs you" count={owed.filter((r) => !r.gone).length} rows={owed} {...sec} />
                : <><h2 className="label flex h-8 items-center px-5 text-fg-4">Needs you</h2><p className="flex h-10 items-center px-5 text-small text-fg-3">Nothing needs you now</p></>}
              {asked.length > 0 && <Section title="To review" count={asked.filter((r) => !r.gone).length} rows={asked} {...sec} />}
              {later.length > 0 && <Section title="Up next" rows={later} {...sec} />}
            </>
          ) : (
            beside ? (
              // the home pane beside it holds the card and the way on: here it is said in one line, not twice
              <div className="flex flex-col items-center gap-1 px-6 pt-16 text-center">
                <p className="text-body font-medium text-fg-1">Nothing needs you</p>
                <p className="h-5 text-small text-fg-3">{synced}</p>
              </div>
            ) : <div className="flex h-full items-center justify-center px-6"><CaughtUp synced={synced} onWork={onWork} /></div>
          )}
        </div>
      </div>
      {/* the second and last section: the agents, as one line that goes to them */}
      <a href="/running" onClick={plainClick(onAgents)} className="group flex h-11 shrink-0 items-center gap-2.5 border-t border-line px-5 text-small text-fg-3 outline-offset-0 hov hover:text-fg-1">
        <Bot aria-hidden className="size-4 shrink-0" />
        {/* the words are the Agents page's number; until it is read, a bar the width of the words (not another word) */}
        {counts.workingKnown ? <span className="min-w-0 flex-1 truncate">{counts.working ? `${counts.working} agent${counts.working === 1 ? '' : 's'} at work` : 'No agents at work'}</span> : <span className="flex min-w-0 flex-1"><span aria-hidden className="h-3 w-28 rounded-chip bg-fill" /><span className="sr-only">Reading the agents at work</span></span>}
        <ArrowRight aria-hidden className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </a>
    </section>
  )
}
