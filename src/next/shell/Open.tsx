// What is open beside (or instead of) the list: a pull request, a ticket or a stack, by its id. The pages are the
// ones pages.ts names; the PR, its feed and the clock are read here, so they reach the open page and no other. The
// last few pages opened stay alive, hidden (Activity): back on one, it is there at once, as you left it.
import { ArrowLeft, SearchX } from 'lucide-react'
import { Activity, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Detail, NONE, StackLive, useView } from '../live.tsx'
import { NotHere } from '../../components/NotHere.tsx'
import { Button } from '../../design/Button.tsx'
import { ThreadSkeleton } from '../../design/Skeleton.tsx'
import { useAct } from '../../act.ts'
import { Caught } from '../../ui/Caught.tsx'
import { api, useNow, useStable } from '../../lib.ts'
import { useExecOf, useFeed, useHealthOf } from '../../live.ts'
import type { Say } from '../../toast.ts'
import { PrPage, TicketPage } from '../pages.ts'

type PrProps = ComponentProps<typeof PrPage>
type TicketProps = ComponentProps<typeof TicketPage>

/** An open PR's page, with what it reads (as App.tsx's PrPageLive, for the page pages.ts names). */
function PrLive({
  id,
  selected,
  refreshing,
  onSync,
  ...p
}: Omit<PrProps, 'pr' | 'feed' | 'now' | 'prs' | 'sync'> & {
  id: string
  selected?: string
  refreshing: boolean
  onSync: () => void
}) {
  const { away, prs } = useView(selected)
  const feed = useFeed(id),
    now = useNow()
  const sync = useHealthOf((h) => ({ at: h.lastPollAt, polling: !!h.polling }))
  const pr = prs?.find((x) => x.id === id)
  return !pr ? null : away.has(pr.repo) ? (
    <NotHere repo={pr.repo} what="pull request" />
  ) : (
    <PrPage
      pr={pr}
      feed={feed}
      now={now}
      prs={prs ?? NONE}
      sync={{ at: sync?.at, syncing: !!sync?.polling || refreshing, onSync }}
      {...p}
    />
  )
}
function TicketLive({
  id,
  selected,
  ...p
}: Omit<TicketProps, 't' | 'actions' | 'missing' | 'feed' | 'sync'> & { id: string; selected?: string }) {
  const { away, tickets } = useView(selected)
  const board = useExecOf((e) => ({ actions: e.actions, missing: e.missing, at: e.at, polling: !!e.polling }))
  const feed = useFeed(`ticket:${id}`)
  const poll = useAct(() => api('/exec/poll', {})) // (a failure shows on the page's own sync line: nothing to add here)
  const syncTickets = useStable(() => void poll.run())
  const t = tickets.find((x) => x.id === id)
  return !t ? null : t.repo && away.has(t.repo) ? (
    <NotHere repo={t.repo} what="ticket" />
  ) : (
    <TicketPage
      t={t}
      actions={board?.actions ?? NONE}
      missing={board?.missing}
      feed={feed}
      sync={{ at: board?.at, syncing: !!board?.polling, onSync: syncTickets }}
      {...p}
    />
  )
}

/** The last ids opened, the newest first; the one just opened is among them in the same render. */
function useRecent(id?: string) {
  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => {
    if (id) setRecent((r) => [id, ...r.filter((x) => x !== id)].slice(0, 4))
  }, [id])
  return id && !recent.includes(id) ? [id, ...recent].slice(0, 4) : recent
}

export type Opened = { pr?: string; ticket?: string; stack?: string; opening: boolean; missing: boolean }

export function Open({
  selected,
  open,
  home,
  back,
  backLabel,
  onBack,
  onPr,
  onTicket,
  toast,
  refreshing,
  onSync,
}: {
  selected?: string
  open: Opened
  home: ReactNode // what stands here with nothing open (the home pane, beside the list)
  back: boolean // the shell's own way back, when the page shows none
  backLabel: string
  onBack: () => void
  onPr: (id: string) => void
  onTicket: (id: string) => void
  toast: Say
  refreshing: boolean
  onSync: () => void
}) {
  const prs = useRecent(open.pr),
    tickets = useRecent(open.ticket)
  const page = open.stack || open.pr || open.ticket
  // a page you left still hears the answers of what you pressed on it: it takes you nowhere then
  const shown = useRef<string>(undefined)
  useEffect(() => {
    shown.current = page
    return () => {
      shown.current = undefined
    }
  }, [page])
  return (
    <div className="flex h-full min-h-0 flex-col">
      {back && selected && !open.missing && (
        <div className="flex h-11 shrink-0 items-center border-b border-line px-2">
          <Button variant="ghost" icon={ArrowLeft} onClick={onBack} className="min-h-9">
            {backLabel}
          </Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {open.stack ? (
          <Detail key={open.stack}>
            <Caught what="This stack">
              <StackLive selected={selected!} onSelect={onPr} onTicket={onTicket} />
            </Caught>
          </Detail>
        ) : page ? null : open.opening ? (
          <ThreadSkeleton />
        ) : open.missing ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
            <span className="mb-2 grid size-9 place-items-center rounded-ctl bg-fill text-fg-3">
              <SearchX aria-hidden className="size-4" />
            </span>
            <p className="text-body font-medium text-fg-1">This is not in your lists any more</p>
            <p className="max-w-sm text-small text-fg-3">
              It was merged, closed or handed over, or its repository is not on this machine.
            </p>
            <div className="mt-3">
              <Button variant="quiet" icon={ArrowLeft} onClick={onBack}>
                {backLabel}
              </Button>
            </div>
          </div>
        ) : (
          home
        )}
        {prs.map((id) => (
          <Activity key={`pr:${id}`} mode={!open.stack && id === open.pr ? 'visible' : 'hidden'}>
            <Detail>
              <Caught what="This pull request">
                <PrLive
                  id={id}
                  selected={selected}
                  onBack={onBack}
                  toast={toast}
                  onSelect={onPr}
                  onOpenLinked={(l) => shown.current === id && (l.kind === 'ticket' ? onTicket(l.id) : onPr(l.id))}
                  refreshing={refreshing}
                  onSync={onSync}
                />
              </Caught>
            </Detail>
          </Activity>
        ))}
        {tickets.map((id) => (
          <Activity key={`ticket:${id}`} mode={!open.stack && !open.pr && id === open.ticket ? 'visible' : 'hidden'}>
            <div className="@container h-full">
              <Detail>
                <Caught what="This ticket">
                  <TicketLive
                    id={id}
                    selected={selected}
                    onSelect={onTicket}
                    onBack={onBack}
                    toast={toast}
                    onOpenLinked={(l) => shown.current === id && (l.kind === 'pr' ? onPr(l.id) : onTicket(l.id))}
                  />
                </Caught>
              </Detail>
            </div>
          </Activity>
        ))}
      </div>
    </div>
  )
}
