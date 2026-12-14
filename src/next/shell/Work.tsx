// Work: everything, not only what waits. One list column with a two-way switch, pull requests or tickets, over the
// list in the Inbox's own rows (WorkList.tsx), with the old lists' filter and their To review / Mine choice.
import { CircleDot, GitPullRequest } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ExecSetupHint, herePrs, hereTickets, NONE } from '../../App.tsx'
import { useAway } from '../../away.ts'
import { ticketWaits } from '../../components/ExecList.tsx'
import { tabOf, waiting, type Tab } from '../../components/PrList.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { param, setParam } from '../../lib.ts'
import { useLists } from '../../live.ts'
import { Calm } from '../inbox/Inbox.tsx'
import { Reading } from '../inbox/Rows.tsx'
import type { Kind } from './route.ts'
import { WorkList as List } from './WorkList.tsx'

const KINDS = [{ id: 'pr' as const, label: 'Pull requests', icon: GitPullRequest }, { id: 'ticket' as const, label: 'Tickets', icon: CircleDot }]

/** The To review / Mine choice in view, for the home pane beside the list (it counts what waits in that one). */
let shownTab: Tab | undefined
const heard = new Set<() => void>()
const hear = (f: () => void) => { heard.add(f); return () => void heard.delete(f) }

export type WorkList = { query: string; tab: Tab } // what the keys need to walk the list in view

export function Work({ kind, kinds, onKind, focus, selected, hrefOf, onSelect, exec, openTab, onExecSettings, onList }: {
  kind: Kind; kinds: Kind[]; onKind: (k: Kind) => void
  focus?: string; selected?: string; hrefOf: (id: string) => string; onSelect: (id?: string) => void
  exec?: { configured: boolean; at: boolean; hasKey: boolean }
  openTab?: Tab // the tab the open PR is in: the list follows it until you pick one yourself
  onExecSettings: () => void
  onList: (l: WorkList) => void
}) {
  const [queries, setQueries] = useState<Record<Kind, string>>({ pr: '', ticket: '' })
  const [pickedTab, setTabState] = useState<Tab | undefined>(() => { const l = param('list'); return l === 'review' || l === 'mine' ? l : undefined })
  const setTab = (t?: Tab) => { setTabState(t); setParam('list', t) }
  const tab = pickedTab ?? openTab ?? 'review', query = queries[kind]
  onList({ query, tab })
  useEffect(() => { if (shownTab !== tab) { shownTab = tab; heard.forEach((f) => f()) } }, [tab])
  return (
    <section aria-label="Work" className="flex h-full min-h-0 flex-col">
      {/* the place's name, and under it the two-way switch across the column: the list below has its own filter */}
      <header className="flex h-14 shrink-0 items-center px-5">
        <h1 className="text-title font-semibold text-fg-1">Work</h1>
      </header>
      {kinds.length > 1 && <div className="shrink-0 px-3 pb-2"><Tabs as="tab" full label="What to list" value={kind} options={KINDS} onChange={onKind} /></div>}
      <div className="min-h-0 flex-1">
        {kind === 'ticket' && exec && !exec.configured ? <ExecSetupHint onOpen={onExecSettings} hasKey={exec.hasKey} />
          : kind === 'ticket' && !exec?.at ? <Reading label="Reading the tickets" />
          : <List kind={kind} focus={focus} selected={selected} hrefOf={hrefOf} onSelect={onSelect} query={query} onQuery={(q) => setQueries((x) => ({ ...x, [kind]: q }))} tab={tab} onTab={setTab} />}
      </div>
    </section>
  )
}

/** What stands beside Work's list with nothing open: the Inbox's own calm card, with how many of this list wait on you. */
export function WorkHome({ kind, focus }: { kind: Kind; focus?: string }) {
  const away = useAway()
  const tab = useSyncExternalStore(hear, () => shownTab)
  const n = useLists((prs, exec) => {
    const here = <T extends { repo?: string }>(all: T[]) => (focus ? all.filter((x) => x.repo === focus) : all)
    return kind === 'pr' ? (prs ? here(herePrs(prs, away)).filter((p) => waiting(p) && (!tab || tabOf(p) === tab)).length : undefined) : exec ? here(hereTickets(exec.tickets ?? NONE, away)).filter(ticketWaits).length : undefined
  })
  const what = kind === 'pr' ? 'pull request' : 'ticket'
  return (
    <div className="flex h-full items-start justify-center px-8 pt-24">
      <Calm icon={kind === 'pr' ? GitPullRequest : CircleDot} tone="quiet" heading={`Pick a ${what}`} line={n === undefined ? '' : n ? `${n} ${what}${n === 1 ? '' : 's'} wait${n === 1 ? 's' : ''} on you` : `No ${what} waits on you`} />
    </div>
  )
}
