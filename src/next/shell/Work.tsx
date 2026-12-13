// Work: everything, not only what waits. One list column with a two-way switch, pull requests or tickets, that mounts
// today's lists as they are (their filters, their groups, picking several tickets to run together all keep working).
import { CircleDot, GitPullRequest } from 'lucide-react'
import { useState } from 'react'
import type { Prep } from '../../../server/plan.ts'
import { ExecSetupHint, ReviewList, ShipList } from '../../App.tsx'
import { useAct } from '../../act.ts'
import type { Tab } from '../../components/PrList.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { ListSkeleton } from '../../design/Skeleton.tsx'
import { api, param, setParam } from '../../lib.ts'
import type { Say } from '../../toast.ts'
import type { Kind } from './route.ts'

const KINDS = [{ id: 'pr' as const, label: 'Pull requests', icon: GitPullRequest }, { id: 'ticket' as const, label: 'Tickets', icon: CircleDot }]

export type WorkList = { query: string; tab: Tab } // what the keys need to walk the list in view

export function Work({ kind, kinds, onKind, focus, selected, onSelect, exec, waiting, openTab, onAllRepos, onExecSettings, toast, onList }: {
  kind: Kind; kinds: Kind[]; onKind: (k: Kind) => void
  focus?: string; selected?: string; onSelect: (id?: string) => void
  exec?: { configured: boolean; at: boolean; hasKey: boolean }; waiting: number
  openTab?: Tab // the tab the open PR is in: the list follows it until you pick one yourself
  onAllRepos: () => void; onExecSettings: () => void; toast: Say
  onList: (l: WorkList) => void
}) {
  const [queries, setQueries] = useState<Record<Kind, string>>({ pr: '', ticket: '' })
  const [pickedTab, setTabState] = useState<Tab | undefined>(() => { const l = param('list'); return l === 'review' || l === 'mine' ? l : undefined })
  const setTab = (t?: Tab) => { setTabState(t); setParam('list', t) }
  const tab = pickedTab ?? openTab ?? 'review', query = queries[kind]
  onList({ query, tab })
  const [picked, setPicked] = useState<string[]>([]), [pickedPrs, setPickedPrs] = useState<string[]>([])
  const start = useAct((b: { ids: string[]; stacks?: string[][]; note?: string; prep?: Prep; mode?: 'one-pr' }) => api('/exec', b) as Promise<{ stacks: string[][]; prep?: Prep; merge?: boolean }>, { onError: (e) => toast(e.message, 'error') })
  // the tickets picked, run together (as the old shell words it)
  const runPicked = (stacks?: string[][], note?: string, prep?: Prep, mode?: 'one-pr') => start.run({ ids: picked, stacks, note, prep, mode }).then((r) => {
    if (!r) return // it failed: said in a toast (above)
    toast(mode ? `One agent works ${picked.length} together into one PR${r.merge ? ', merged once checks pass' : ''}` : r.prep ? `A short prep for ${r.prep.ids.join(', ')} first, then all ${picked.length} at once` : picked.length > 1 ? `Running all ${picked.length} at once: ${r.stacks.map((s) => s.join(' → ')).join('  ·  ')}` : `Running ${picked[0]}`)
    onSelect(picked[0]); setPicked([])
  })
  return (
    <section aria-label="Work" className="flex h-full min-h-0 flex-col">
      {/* the place's name, and under it the two-way switch across the column: the list below has its own tabs and filter */}
      <header className="flex h-14 shrink-0 items-center px-5">
        <h1 className="text-title font-semibold text-fg-1">Work</h1>
      </header>
      {kinds.length > 1 && <div className="shrink-0 px-3 pb-2"><Tabs as="tab" full label="What to list" value={kind} options={KINDS} onChange={onKind} /></div>}
      <div className="flex min-h-0 flex-1 flex-col">
        {/* the pull requests have a row of their own (To review, Mine) that tickets have not: its room is kept, so the
            list's filter stands in the same place under either and the switch moves nothing */}
        {kind === 'ticket' && <div aria-hidden className="shrink-0" style={{ height: 51.5 }} />}
        <div className="min-h-0 flex-1">
        {kind === 'pr' ? <ReviewList focus={focus} selected={selected} onSelect={onSelect} query={query} onQuery={(q) => setQueries((x) => ({ ...x, pr: q }))} tab={tab} onTab={setTab} picked={pickedPrs} onPick={setPickedPrs} toast={toast} />
          : exec && !exec.configured ? <ExecSetupHint onOpen={onExecSettings} hasKey={exec.hasKey} />
          : exec?.at ? <ShipList focus={focus} selected={selected} onSelect={onSelect} picked={picked} onPick={setPicked} onRun={runPicked} query={query} onQuery={(q) => setQueries((x) => ({ ...x, ticket: q }))} toast={toast} waiting={waiting} onAllApps={onAllRepos} />
          : <ListSkeleton />}
        </div>
      </div>
    </section>
  )
}
