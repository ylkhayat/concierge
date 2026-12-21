// Work: everything, not only what waits. One list column with a two-way switch, pull requests or tickets, over the
// list in the Inbox's own rows (WorkList.tsx), with the old lists' filter and their To review / Mine choice.
import { CircleDot, GitPullRequest } from 'lucide-react'
import { useState } from 'react'
import { ExecSetupHint } from '../../App.tsx'
import { type Tab } from '../../components/PrList.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { param, setParam } from '../../lib.ts'
import { HomePane } from '../inbox/Home.tsx'
import { useHeldRows } from '../inbox/heldStore.ts'
import type { Shown } from '../inbox/Rows.tsx'
import type { Kind } from './route.ts'
import { WorkList as List } from './WorkList.tsx'

const KINDS = [
  { id: 'pr' as const, label: 'PRs', icon: GitPullRequest },
  { id: 'ticket' as const, label: 'Tickets', icon: CircleDot },
]
const NAME: Record<Kind, string> = { pr: 'Pull requests', ticket: 'Tickets' }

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
  sidebar,
  beside,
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
  sidebar?: boolean // the sidebar lists the two kinds (ultra): no switch here
  beside?: boolean // the home pane stands beside the list: an empty list says one quiet line, the pane says the rest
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
    <section aria-label="Work" className="list-pane">
      {/* two rows of chrome: the place's name with the kind switch at its right, then the list's own bar (WorkList).
          With the sidebar (ultra) the two kinds are its rows, so the header names the one listed and has no switch */}
      <header className="shrink-0">
        <div className="lcol list-head">
          <h1 className="type-heading min-w-0 flex-1 truncate">{sidebar ? NAME[kind] : 'Work'}</h1>
          {kinds.length > 1 && !sidebar && (
            <Segmented as="tab" label="What to list" value={kind} options={KINDS} onChange={onKind} />
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        {kind === 'ticket' && exec && !exec.configured ? (
          <ExecSetupHint onOpen={onExecSettings} hasKey={exec.hasKey} />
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
            beside={beside}
            reading={kind === 'ticket' && !exec?.at}
          />
        )}
      </div>
    </section>
  )
}

/** What stands beside Work's list with nothing open: the Inbox's own block, from the list that is on screen (the held
 *  one), with the keys that walk it. An empty list says so itself (it holds the way on), so the pane says nothing. */
export function WorkHome({
  kind,
  kinds,
  onKind,
  hrefOf,
  onOpen,
}: {
  kind: Kind
  kinds?: Kind[]
  onKind?: (k: Kind) => void
  hrefOf: (id: string) => string
  onOpen: (id: string) => void
}) {
  const rows = useHeldRows<Shown>(`work:${kind}`)
  const other = kinds?.find((k) => k !== kind)
  return (
    <HomePane
      rows={rows}
      hrefOf={hrefOf}
      onOpen={(r) => onOpen(r.id)}
      next="Up next"
      keys
      empty={{
        heading: 'You are caught up',
        line: kind === 'pr' ? 'No pull request waits here' : 'No ticket waits here',
        action: other && onKind ? (other === 'pr' ? 'See pull requests' : 'See tickets') : undefined,
        onAction: other && onKind ? () => onKind(other) : undefined,
      }}
    />
  )
}
