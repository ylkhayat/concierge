// Work's list: the same rows as the Inbox (inbox/Rows.tsx), from the same data the old lists read (the sections and the
// order are grouped() and groupedTickets(); the words are workRows.ts), under the old lists' own filter and the
// To review / Mine choice. Settled data is held (useHeldList), so a row never moves under the pointer: what the live
// lists would add or move waits behind a pill, out of the flow. The old lists stay as they are, for the old design.
//
// The rule for switching lists (pull requests / tickets, To review / Mine): the switch, the filter row and the first
// heading keep their place, to the pixel; the body under them is another list, so it is replaced and fades in (opacity
// only) from the top. The filter row has a fixed shape for both: a filter, a slot of one width (the To review / Mine
// choice, or what this list holds), and the Select button.
import { startRun } from '../../planHold.ts'
import { ListChecks, RotateCw, Search, SearchX, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useView } from '../../App.tsx'
import { useAct } from '../../act.ts'
import { groupedTickets } from '../../components/ExecList.tsx'
import { grouped, type Tab } from '../../components/PrList.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { Button } from '../../design/Button.tsx'
import { useHeld } from '../../held.ts'
import { useBasic } from '../../level.ts'
import { api, useNow } from '../../lib.ts'
import { reviewPlan } from '../../plan.ts'
import { toast } from '../../toast.ts'
import { useBoxWidth } from '../kit/PageHead.tsx'
import { Calm } from '../inbox/Inbox.tsx'
import { usePublishHeld } from '../inbox/heldStore.ts'
import { Reading, Section, type Line, type Pick } from '../inbox/Rows.tsx'
import { RULES } from '../inbox/useInbox.ts'
import { useHeldList } from '../inbox/useHeldList.ts'
import type { Kind } from './route.ts'
import { prRows, rowCount, sectionsOf, ticketRows } from './workRows.ts'

/** The filter, as the old lists have it (the `/` key finds it by data-filter). */
function Filter({ value, onChange, label }: { value: string; onChange: (q: string) => void; label: string }) {
  return (
    <label className="group flex min-w-0 flex-1 items-center gap-1.5 rounded-ctl bg-surface-1 py-1.5 pl-2.5 pr-1.5 text-body shadow-sm ring-1 ring-line transition-shadow hover:ring-line-strong focus-within:ring-2 focus-within:ring-accent/60">
      <Search aria-hidden className="size-4 shrink-0 text-fg-3 group-focus-within:text-accent" />
      <input
        data-filter
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Filter"
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-3"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (value) {
              e.stopPropagation()
              onChange('')
            } else e.currentTarget.blur()
          }
        }}
      />
      {value ? (
        <Button
          variant="ghost"
          size="sm"
          icon={X}
          label="Clear filter"
          onClick={() => onChange('')}
          className="-my-1"
        />
      ) : (
        <span aria-hidden className="size-5" />
      )}
    </label>
  )
}

const busyPr = (s: string) => s === 'preparing' || s === 'queued' || s === 'posting'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function WorkList({
  kind,
  focus,
  selected,
  hrefOf,
  onSelect,
  query,
  onQuery,
  tab,
  onTab,
  onKind,
}: {
  kind: Kind
  focus?: string
  selected?: string
  hrefOf: (id: string) => string
  onSelect: (id: string) => void
  query: string
  onQuery: (q: string) => void
  tab: Tab
  onTab: (t: Tab) => void
  onKind?: (k: Kind) => void
}) {
  const { focused, scoped } = useView(selected, focus)
  const now = useNow(),
    heldRepos = useHeld()
  const prs = useMemo(() => focused?.filter((p) => !p.dismissed), [focused])
  const sections = useMemo(
    () =>
      kind === 'pr'
        ? prs
          ? prRows(grouped(prs, query, tab), RULES)
          : undefined
        : ticketRows(groupedTickets(scoped, query), RULES),
    [kind, prs, scoped, query, tab],
  )
  const live = useMemo(() => sections?.flatMap((s) => s.rows), [sections])
  const { held, pill, letIn, bind } = useHeldList(live, `${kind}|${tab}|${query}|${focus ?? ''}`)
  usePublishHeld(`work:${kind}`, live ? held.rows : undefined)
  const shown = useMemo(() => sectionsOf(held.rows), [held.rows])

  // the open row is in view: on first render and when the selection comes from outside the list (an address, a key), but
  // never moved when the row was clicked in the list (it is under the pointer already)
  const body = useRef<HTMLElement>(null),
    clicked = useRef<string>(undefined)
  const here = !!live && held.rows.length > 0
  useEffect(() => {
    if (!selected || !here) return
    if (clicked.current === selected) {
      clicked.current = undefined
      return
    }
    body.current?.querySelector(`[data-inbox-row="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected, here, kind, tab])

  // the list column's own width (not the window's): wide enough, the Select button says its word
  const box = useRef<HTMLDivElement>(null),
    wide = useBoxWidth(box) >= 560

  // select mode: rows become boxes, and one bar at the foot runs the ticked ones together
  const basic = useBasic()
  const [selectOn, setSelecting] = useState(false),
    [picked, setPicked] = useState<string[]>([])
  const selecting = selectOn && !basic // (Basic has no bulk run)
  const leave = () => {
    setSelecting(false)
    setPicked([])
  }
  useEffect(leave, [kind]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!selecting) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as Element | null)?.closest?.('[data-filter]')) {
        e.stopImmediatePropagation()
        e.preventDefault()
        leave()
      }
    }
    addEventListener('keydown', esc, true)
    return () => removeEventListener('keydown', esc, true)
  }, [selecting])
  const prOf = (id: string) => prs?.find((p) => p.id === id),
    ticketOf = (id: string) => scoped.find((t) => t.id === id)
  // what keeps a row from running now (nothing: it can): said in the row and at the foot, so a row that can't be ticked says why
  const blocked = (id: string): string | undefined => {
    if (kind === 'pr') {
      const p = prOf(id)
      return !p || p.closed
        ? 'Closed'
        : busyPr(p.status)
          ? 'An agent has it'
          : heldRepos[p.repo]
            ? 'No machine online for its repository'
            : undefined
    }
    const t = ticketOf(id)
    return !t || t.bucket === 'closed'
      ? 'Closed'
      : t.busy
        ? 'An agent has it'
        : !t.repo
          ? 'No repository mapped'
          : heldRepos[t.repo]
            ? 'No machine online for its repository'
            : undefined
  }
  const runnable = (id: string) => !blocked(id)
  const toggle = (id: string) => {
    const why = blocked(id)
    if (why) {
      const t = kind === 'pr' ? prOf(id)?.repo : ticketOf(id)?.repo
      toast((t && heldRepos[t]) || why, 'error')
      return
    }
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  }
  const pickOf = selecting
    ? (r: Line): Pick => {
        const why = blocked(r.id)
        return { on: picked.includes(r.id), ok: !why, why }
      }
    : undefined
  // nothing here can run: the foot says why instead of asking for a pick
  const noneWhy =
    selecting && live?.length && !live.some((r) => runnable(r.id))
      ? (Object.values(heldRepos)[0] ?? 'Nothing here can run now')
      : undefined
  // the same writes the old lists make: Review's batch (/review/run, bottom of a stack first) and Ship's (/exec, planned first when several)
  const run = useAct(
    () =>
      kind === 'pr'
        ? api('/review/run', { stacks: reviewPlan(picked, prs ?? []) })
        : (picked.length > 1 ? api('/exec/plan', { ids: picked }) : Promise.resolve(undefined)).then((plan) =>
            startRun({ ids: picked, stacks: plan?.stacks, prep: plan?.prep }),
          ),
    {
      onDone: () => {
        toast(
          kind === 'pr'
            ? `Reviewing ${plural(picked.length, 'PR')}`
            : `Running ${picked.length === 1 ? picked[0] : `all ${picked.length}`}`,
        )
        const first = picked[0]
        leave()
        onSelect(first)
      },
      onError: (e) => toast(e.message, 'error'),
    },
  )

  const what = kind === 'pr' ? 'reviews' : 'tickets'
  const empty = query ? (
    <Calm
      icon={SearchX}
      tone="quiet"
      heading="Nothing matches"
      line={`Nothing here has “${query}” in it`}
      action="Clear the filter"
      onAction={() => onQuery('')}
    />
  ) : kind === 'pr' ? (
    tab === 'mine' ? (
      <Calm
        tone="quiet"
        heading="No open pull requests of yours"
        line="Nothing of yours is open"
        action="See pull requests to review"
        onAction={() => onTab('review')}
      />
    ) : (
      <Calm
        heading="Nothing to review"
        line="No review is asked of you"
        action="See your own pull requests"
        onAction={() => onTab('mine')}
      />
    )
  ) : (
    <Calm
      tone="quiet"
      heading="No tickets here"
      line="Nothing is listed in this scope"
      action={onKind ? 'See pull requests' : undefined}
      onAction={() => onKind?.('pr')}
    />
  )
  const total = sections && rowCount(sections) // the one number: the rows under the headings

  return (
    <div ref={box} className="flex h-full min-h-0 flex-col" {...bind}>
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        <Filter value={query} onChange={onQuery} label={`Filter ${what}`} />
        {/* one width for both lists: the choice for pull requests (the headings carry the counts), what the list holds for tickets */}
        <div className="flex h-8 w-32 shrink-0 items-center">
          {kind === 'pr' ? (
            <Tabs
              as="tab"
              size="sm"
              full
              label="Which pull requests"
              value={tab}
              onChange={onTab}
              options={[
                { id: 'review' as const, label: 'To review' },
                { id: 'mine' as const, label: 'Mine' },
              ]}
            />
          ) : (
            <p className="w-full truncate pr-1 text-right text-small tabular-nums text-fg-3">
              {total === undefined ? '' : plural(total, 'ticket')}
            </p>
          )}
        </div>
        {/* narrow: the icon, with its words in a Tip (hover and keyboard focus); with room (the list is the whole width) the word beside it */}
        {basic ? null : wide ? (
          <Button
            variant={selecting ? 'quiet' : 'ghost'}
            size="sm"
            icon={ListChecks}
            tip={selecting ? 'Stop selecting' : 'Select several to run together'}
            aria-pressed={selecting}
            onClick={() => (selecting ? leave() : setSelecting(true))}
          >
            Select
          </Button>
        ) : (
          <Button
            variant={selecting ? 'quiet' : 'ghost'}
            size="sm"
            icon={ListChecks}
            label={selecting ? 'Stop selecting' : 'Select several to run together'}
            aria-pressed={selecting}
            onClick={() => (selecting ? leave() : setSelecting(true))}
          />
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        {/* what waits out: over the list, out of its flow, so pressing it is the only thing that moves a row */}
        <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center">
          <Button
            variant="quiet"
            size="sm"
            icon={RotateCw}
            onClick={letIn}
            tabIndex={pill ? 0 : -1}
            className={`rounded-full bg-surface-1 shadow-sm transition-opacity duration-150 motion-reduce:transition-none ${pill ? 'pointer-events-auto opacity-100' : 'opacity-0'}`}
            tip="Show the list as it is now"
            tipSide="bottom"
          >
            {pill || 'Up to date'}
          </Button>
        </div>
        {/* another list is another body: replaced, fading in from its top, never moved */}
        <nav
          ref={body}
          key={`${kind}|${tab}`}
          aria-label={kind === 'pr' ? 'Pull requests' : 'Tickets'}
          className={`list-body h-full overflow-y-auto ${selecting ? 'pb-20' : 'pb-4'}`}
          style={{ scrollbarGutter: 'stable' }}
        >
          {!live ? (
            <Reading label="Reading the list" />
          ) : !held.rows.length ? (
            <div className="flex h-full items-center justify-center px-4">{empty}</div>
          ) : (
            shown.map((s, i) => (
              <Section
                key={s.title}
                first={i === 0}
                heading={s.title}
                count={s.rows.filter((r) => !r.gone).length}
                rows={s.rows as (Line & { gone?: boolean })[]}
                selected={selected}
                hrefOf={hrefOf}
                now={now}
                onOpen={(r) => {
                  if (selecting) toggle(r.id)
                  else {
                    clicked.current = r.id
                    onSelect(r.id)
                  }
                }}
                pickOf={pickOf}
                left={kind === 'pr' ? 'Merged or closed: leaving the list' : 'Done or handed over: leaving the list'}
              />
            ))
          )}
        </nav>
        {selecting && (
          <div
            role="toolbar"
            aria-label="Run the selected together"
            className="absolute inset-x-0 bottom-0 z-10 flex h-14 items-center gap-2 border-t border-line bg-surface-1 px-4"
          >
            <span aria-live="polite" className="min-w-0 flex-1 text-small leading-4 line-clamp-2 text-fg-2">
              {picked.length ? `${picked.length} selected` : (noneWhy ?? 'Pick what to run')}
            </span>
            <Button variant="primary" act={run} why="none" disabled={!picked.length}>
              Run together
            </Button>
            <Button variant="ghost" onClick={leave}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
