// Work: everything, not only what waits. One list column with a two-way switch, pull requests or tickets, over the
// list in the Inbox's own rows (WorkList.tsx), with the old lists' filter and their To review / Mine choice.
import { CircleDot, GitPullRequest } from 'lucide-react'
import { useState } from 'react'
import { ExecSetupHint } from '../../App.tsx'
import { type Tab } from '../../components/PrList.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { param, setParam } from '../../lib.ts'
import { Calm } from '../inbox/Inbox.tsx'
import { useHeldRows } from '../inbox/heldStore.ts'
import { Reading, type Line } from '../inbox/Rows.tsx'
import type { Kind } from './route.ts'
import { WorkList as List } from './WorkList.tsx'

const KINDS = [
  { id: 'pr' as const, label: 'Pull requests', icon: GitPullRequest },
  { id: 'ticket' as const, label: 'Tickets', icon: CircleDot },
]

export type WorkList = { query: string; tab: Tab } // what the keys need to walk the list in view

export function Work({
  kind,
  kinds,
  onKind,
  focus,
  selected,
  hrefOf,
  onSelect,
  exec,
  openTab,
  onExecSettings,
  onList,
}: {
  kind: Kind
  kinds: Kind[]
  onKind: (k: Kind) => void
  focus?: string
  selected?: string
  hrefOf: (id: string) => string
  onSelect: (id?: string) => void
  exec?: { configured: boolean; at: boolean; hasKey: boolean }
  openTab?: Tab // the tab the open PR is in: the list follows it until you pick one yourself
  onExecSettings: () => void
  onList: (l: WorkList) => void
}) {
  const [queries, setQueries] = useState<Record<Kind, string>>({ pr: '', ticket: '' })
  const [pickedTab, setTabState] = useState<Tab | undefined>(() => {
    const l = param('list')
    return l === 'review' || l === 'mine' ? l : undefined
  })
  const setTab = (t?: Tab) => {
    setTabState(t)
    setParam('list', t)
  }
  const tab = pickedTab ?? openTab ?? 'review',
    query = queries[kind]
  onList({ query, tab })
  return (
    <section aria-label="Work" className="flex h-full min-h-0 flex-col">
      {/* the place's name, and under it the two-way switch across the column: the list below has its own filter */}
      <header className="flex h-page-head shrink-0 items-center px-pane-pad">
        <h1 className="text-title font-semibold text-fg-1">Work</h1>
      </header>
      {kinds.length > 1 && (
        <div className="shrink-0 px-3 pb-2">
          <Tabs as="tab" full label="What to list" value={kind} options={KINDS} onChange={onKind} />
        </div>
      )}
      <div className="min-h-0 flex-1">
        {kind === 'ticket' && exec && !exec.configured ? (
          <ExecSetupHint onOpen={onExecSettings} hasKey={exec.hasKey} />
        ) : kind === 'ticket' && !exec?.at ? (
          <Reading label="Reading the tickets" />
        ) : (
          <List
            kind={kind}
            focus={focus}
            selected={selected}
            hrefOf={hrefOf}
            onSelect={onSelect}
            query={query}
            onQuery={(q) => setQueries((x) => ({ ...x, [kind]: q }))}
            tab={tab}
            onTab={setTab}
            onKind={onKind}
          />
        )}
      </div>
    </section>
  )
}

/** What stands beside Work's list with nothing open: the Inbox's own calm card. Its one line reads the list that is on
 *  screen (the held one), so it says what the first heading over the rows says. */
export function WorkHome({ kind }: { kind: Kind; focus?: string }) {
  const rows = useHeldRows<Line & { gone?: boolean }>(`work:${kind}`)
  // an empty list: the pane says what was done about it, in the same card and the same place as "Pick one to open"
  if (rows && !rows.length)
    return (
      <div className="flex h-full items-start justify-center px-8 pt-24">
        <Calm
          icon={kind === 'pr' ? GitPullRequest : CircleDot}
          tone="quiet"
          heading="Nothing to open"
          line="The list beside this is empty"
        />
      </div>
    )
  const first = rows?.[0]?.section,
    n = rows?.filter((r) => r.section === first && !r.gone).length
  return (
    <div className="flex h-full items-start justify-center px-8 pt-24">
      <Calm
        icon={kind === 'pr' ? GitPullRequest : CircleDot}
        tone="quiet"
        heading="Pick one to open"
        line={n === undefined ? '' : `${n} under “${first}”`}
      />
    </div>
  )
}
