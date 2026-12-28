// Work's list: the same rows as the Inbox (inbox/Rows.tsx), from the same data PrList and ExecList group (the sections and the
// order are grouped() and groupedTickets(); the words are workRows.ts), under the lists' own filter and the
// To review / Mine choice. Settled data is held (useHeldList), so a row never moves under the pointer: what the live
// lists would add or move waits behind a pill, out of the flow.
//
// The rule for switching lists (pull requests / tickets, To review / Mine): the switch, the filter row and the first
// heading keep their place, to the pixel; the body under them is another list, so it is replaced in place. The filter row has a fixed shape for both: a filter, a slot of one width (the To review / Mine
// choice, or what this list holds), and the Select button.
import { K } from '../../design/shortcuts.ts'
import { startRun } from '../../planHold.ts'
import { ListChecks, RotateCw, SearchX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useView } from '../live.tsx'
import { useAct } from '../../act.ts'
import { groupedTickets, groupOf } from '../../components/ExecList.tsx'
import { missingTitle } from '../../components/Missing.tsx'
import { RowAct, StackPublish } from '../work/RowAct.tsx'
import { prRowDo, ticketRowDo } from '../work/rowAct.ts'
import { grouped, type Tab } from '../../components/PrList.tsx'
import { Button, IconButton } from '../../design/Button.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { SearchField } from '../../design/SearchField.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { useHeld } from '../../held.ts'
import { useBasic } from '../../level.ts'
import { api, useNow } from '../../lib.ts'
import { reviewPlan } from '../../plan.ts'
import { toast } from '../../toast.ts'
import { HEADING_SIGNAL } from '../../../shared/signals.ts'
import { GROUPS, type GroupName } from '../../../shared/workState.ts'
import { Calm } from '../inbox/Inbox.tsx'
import { usePublishHeld } from '../inbox/heldStore.ts'
import { Slot, type SlotState } from '../../design/Slot.tsx'
import { Reading, Section, type Line, type Pick } from '../inbox/Rows.tsx'
import { RULES } from '../inbox/useInbox.ts'
import { useHeldList } from '../inbox/useHeldList.ts'
import type { Kind } from './route.ts'
import { prRows, rowCount, sectionsOf, ticketRows, unitCount } from './workRows.ts'

const isHeading = (t: string): t is GroupName => (GROUPS as readonly string[]).includes(t)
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
  beside,
  reading,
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
  beside?: boolean // the home pane beside says the calm part: here one quiet line
  reading?: boolean // the list is not read yet (the tickets): the bar stands, the rows are on their way
}) {
  const { focused, scoped } = useView(selected, focus)
  const now = useNow(),
    heldRepos = useHeld()
  const prs = useMemo(() => focused?.filter((p) => !p.dismissed), [focused])
  const sections = useMemo(
    () =>
      kind === 'pr'
        ? prs
          ? prRows(grouped(prs, query, tab))
          : undefined
        : ticketRows(groupedTickets(scoped, query), RULES),
    [kind, prs, scoped, query, tab],
  )
  // (not read yet is no answer: an empty list taken as the first one made the rows that then came wait behind the
  // pill, under "No tickets here", until the list was let in)
  const live = useMemo(() => (reading ? undefined : sections?.flatMap((s) => s.rows)), [sections, reading])
  const { held, pill, letIn, bind } = useHeldList(live, `${kind}|${tab}|${query}|${focus ?? ''}`)
  usePublishHeld(`work:${kind}`, live ? held.rows : undefined)
  // the pill keeps the words it last said while it is out of sight, so it is never resized where it could be seen
  const [pillWords, setPillWords] = useState(pill)
  if (pill && pill !== pillWords) setPillWords(pill)
  const shown = useMemo(() => sectionsOf(held.rows), [held.rows])
  const listState: SlotState = !live ? 'loading' : held.rows.length ? 'ready' : 'empty'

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
  // a row's one step, without opening it: the step its page's main button runs (work/rowAct.ts). Not while rows are
  // being ticked, and not for a repository no machine can work on now
  const actOf = selecting
    ? undefined
    : (r: Line) => {
        const p = kind === 'pr' ? prOf(r.id) : undefined,
          t = kind === 'pr' ? undefined : ticketOf(r.id)
        if ((p && heldRepos[p.repo]) || (t?.repo && heldRepos[t.repo])) return undefined
        const d = p
          ? prRowDo(p, p.missing.length ? missingTitle(p.missing) : undefined)
          : t && ticketRowDo(t, groupOf(t).id)
        return d && <RowAct d={d} />
      }
  // a stack's Publish, on its line: its ready rows carry none of their own
  const stackAct =
    selecting || kind !== 'pr'
      ? undefined
      : (rows: Line[]) => {
          const p = prOf(rows[0].id)
          return (
            p?.mine &&
            prs && (
              <StackPublish
                pr={p}
                prs={prs}
                ready={rows.some((r) => ['publish', 'publishing'].includes(r.state.state))}
              />
            )
          )
        }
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
      heading="Nothing matches"
      line={`Nothing here has “${query}” in it`}
      action="Clear the filter"
      onAction={() => onQuery('')}
    />
  ) : kind === 'pr' ? (
    tab === 'mine' ? (
      <Calm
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
      heading="No tickets here"
      line="Nothing is listed in this scope"
      action={onKind ? 'See pull requests' : undefined}
      onAction={() => onKind?.('pr')}
    />
  )
  const says = (e: typeof empty, heading: string) => (beside && !query ? <Calm quiet heading={heading} /> : e)
  const total = sections && rowCount(sections) // the one number: the rows under the headings

  return (
    <div className="flex min-h-0 flex-1 flex-col" {...bind}>
      {/* the list's own bar, one shape for both lists: the filter, a slot of one width (the To review / Mine choice,
          or what the list holds), and in Advanced the way to select several */}
      <div className="shrink-0">
        <div className="lcol list-bar">
          <span className="relative flex min-w-0 flex-1 items-center">
            <SearchField
              data-filter
              look="ghost"
              className="w-full"
              value={query}
              onChange={onQuery}
              label={`Filter ${what}`}
              placeholder="Filter"
            />
            {!query && <Kbd keys={K.listFilter} className="pointer-events-none absolute right-1.5" />}
          </span>
          <div className="flex w-36 shrink-0 items-center justify-end">
            {kind === 'pr' ? (
              <Segmented
                as="tab"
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
              <p className="nums w-full truncate text-right text-meta text-fg-3">
                {total === undefined || reading ? '' : plural(total, 'ticket')}
              </p>
            )}
          </div>
          {!basic && (
            <IconButton
              variant={selecting ? 'quiet' : 'ghost'}
              icon={ListChecks}
              label={selecting ? 'Stop selecting' : 'Select several to run together'}
              aria-pressed={selecting}
              onClick={() => (selecting ? leave() : setSelecting(true))}
            />
          )}
        </div>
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
            data-on={pill ? '' : undefined}
            className="list-pill bg-overlay shadow-e2"
            tip="Show the list as it is now"
            tipSide="bottom"
          >
            {pillWords || 'Up to date'}
          </Button>
        </div>
        {/* another list is another body: replaced in place, never moved */}
        <nav
          ref={body}
          key={`${kind}|${tab}`}
          aria-label={kind === 'pr' ? 'Pull requests' : 'Tickets'}
          className={`list-scroll ${selecting ? 'pb-16' : ''}`}
        >
          {/* (the rows are as tall as they are: a box of the list's own height let them run over its foot, under the
              agents strip, with the scroll's clear room not counted) */}
          <div className={`lcol work-rows ${listState === 'ready' ? '' : 'h-full'}`}>
            {/* reading, nothing here, or the rows: one box (the reading and the empty states take the list's height) */}
            <Slot
              hold={false}
              className={listState === 'ready' ? '' : 'h-full'}
              state={listState}
              loading={<Reading label="Reading the list" />}
              empty={
                <div className={beside && !query ? '' : 'flex h-full items-center justify-center'}>
                  {says(
                    empty,
                    kind === 'pr'
                      ? tab === 'mine'
                        ? 'No open pull requests of yours'
                        : 'Nothing to review'
                      : 'No tickets here',
                  )}
                </div>
              }
            >
              {shown.map((s) => (
                <Section
                  key={s.title}
                  heading={s.title}
                  // (a list you filter counts what it shows; so do the headings no signal counts: Bookmarked, Done)
                  count={
                    !query && isHeading(s.title)
                      ? { name: HEADING_SIGNAL[s.title], scope: { repo: focus, list: kind === 'pr' ? tab : 'ticket' } }
                      : unitCount(s.rows.filter((r) => !r.gone))
                  }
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
                  actOf={actOf}
                  stackAct={stackAct}
                  left={kind === 'pr' ? 'Merged or closed: leaving the list' : 'Done or handed over: leaving the list'}
                />
              ))}
            </Slot>
          </div>
        </nav>
        {selecting && (
          <div
            role="toolbar"
            aria-label="Run the selected together"
            className="absolute inset-x-0 bottom-0 z-10 flex h-12 items-center gap-2 border-t border-line bg-surface-1 px-pane-pad"
          >
            <span aria-live="polite" className="nums min-w-0 flex-1 truncate text-small text-fg-2">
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
