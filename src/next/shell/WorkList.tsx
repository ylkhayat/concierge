// Work's list: the same rows as the Inbox (inbox/Rows.tsx), from the same data the old lists read (the sections and the
// order are grouped() and groupedTickets(); the words are workRows.ts), under the old lists' own filter and the
// To review / Mine choice. Settled data is held (useHeldList), so a row never moves under the pointer: what the live
// lists would add or move waits behind a pill, out of the flow. The old lists stay as they are, for the old design.
import { RotateCw, Search, SearchX, X } from 'lucide-react'
import { useMemo } from 'react'
import { useView } from '../../App.tsx'
import { groupedTickets } from '../../components/ExecList.tsx'
import { grouped, tabOf, waiting, type Tab } from '../../components/PrList.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { Button } from '../../design/Button.tsx'
import { useNow } from '../../lib.ts'
import { Calm } from '../inbox/Inbox.tsx'
import { Reading, Section, type Line } from '../inbox/Rows.tsx'
import { RULES } from '../inbox/useInbox.ts'
import { useHeldList } from '../inbox/useHeldList.ts'
import type { Kind } from './route.ts'
import { prRows, sectionsOf, ticketRows } from './workRows.ts'

/** The filter, as the old lists have it (the `/` key finds it by data-filter). */
function Filter({ value, onChange, placeholder }: { value: string; onChange: (q: string) => void; placeholder: string }) {
  return (
    <label className="group flex min-w-0 flex-1 items-center gap-2 rounded-ctl bg-surface-1 py-1.5 pl-3 pr-1.5 text-body shadow-sm ring-1 ring-line transition-shadow hover:ring-line-strong focus-within:ring-2 focus-within:ring-accent/60">
      <Search aria-hidden className="size-4 shrink-0 text-fg-3 group-focus-within:text-accent" />
      <input data-filter value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-3"
             onKeyDown={(e) => { if (e.key === 'Escape') { if (value) { e.stopPropagation(); onChange('') } else e.currentTarget.blur() } }} />
      {value ? <Button variant="ghost" size="sm" icon={X} label="Clear filter" onClick={() => onChange('')} className="-my-1" /> : <span aria-hidden className="size-5" />}
    </label>
  )
}

export function WorkList({ kind, focus, selected, hrefOf, onSelect, query, onQuery, tab, onTab }: {
  kind: Kind; focus?: string; selected?: string
  hrefOf: (id: string) => string; onSelect: (id: string) => void
  query: string; onQuery: (q: string) => void; tab: Tab; onTab: (t: Tab) => void
}) {
  const { focused, scoped } = useView(selected, focus)
  const now = useNow()
  const prs = useMemo(() => focused?.filter((p) => !p.dismissed), [focused])
  const sections = useMemo(() => (kind === 'pr' ? (prs ? prRows(grouped(prs, query, tab), RULES) : undefined) : ticketRows(groupedTickets(scoped, query), RULES)), [kind, prs, scoped, query, tab])
  const live = useMemo(() => sections?.flatMap((s) => s.rows), [sections])
  const { held, pill, letIn, bind } = useHeldList(live, `${kind}|${tab}|${query}|${focus ?? ''}`)
  const shown = useMemo(() => sectionsOf(held.rows), [held.rows])
  const count = (t: Tab) => (prs ?? []).filter((p) => tabOf(p) === t && waiting(p)).length
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pb-2">
        <Filter value={query} onChange={onQuery} placeholder={kind === 'pr' ? 'Filter reviews' : 'Filter tickets'} />
        {kind === 'pr' && <Tabs as="tab" size="sm" label="Which pull requests" value={tab} onChange={onTab}
          options={(['review', 'mine'] as const).map((t) => ({ id: t, label: <>{t === 'review' ? 'To review' : 'Mine'}{count(t) > 0 && <span className="ml-1 tabular-nums text-fg-3">{count(t)}</span>}</> }))} />}
      </div>
      <div className="relative min-h-0 flex-1" {...bind}>
        {/* what waits out: over the list, out of its flow, so pressing it is the only thing that moves a row */}
        <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center">
          <Button variant="quiet" size="sm" icon={RotateCw} onClick={letIn} tabIndex={pill ? 0 : -1} className={`rounded-full bg-surface-1 shadow-sm transition-opacity duration-150 motion-reduce:transition-none ${pill ? 'pointer-events-auto opacity-100' : 'opacity-0'}`} tip="Show the list as it is now" tipSide="bottom">{pill || 'Up to date'}</Button>
        </div>
        <nav aria-label={kind === 'pr' ? 'Pull requests' : 'Tickets'} className="h-full overflow-y-auto pb-4" style={{ scrollbarGutter: 'stable' }}>
          {!live ? <Reading label="Reading the list" />
            : !held.rows.length ? (
              <div className={`flex h-full px-6 ${query ? 'items-center justify-center' : 'items-start'}`}>
                {query ? <Calm icon={SearchX} tone="quiet" heading="Nothing matches" line={`Nothing here has “${query}” in it`} action="Clear the filter" onAction={() => onQuery('')} />
                  : <p className="self-start px-2 pt-1 text-small text-fg-3">{kind === 'pr' ? (tab === 'mine' ? 'None of your pull requests are open' : 'No review is asked of you') : 'No tickets here'}</p>}
              </div>
            ) : shown.map((s, i) => <Section key={s.title} first={i === 0} heading={s.title} count={s.rows.filter((r) => !r.gone).length} rows={s.rows as (Line & { gone?: boolean })[]} selected={selected} hrefOf={hrefOf} now={now} onOpen={(r) => onSelect(r.id)} />)}
        </nav>
      </div>
    </div>
  )
}
