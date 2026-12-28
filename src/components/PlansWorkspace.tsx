// Plans, the product manager's workspace: a brief, broken down with an agent while you watch. The chat on the left; on
// the right one map of the project (PlanStream): where it stands, what is done, going on, still to refine, and the
// angles not explored yet, faint, one click from the planner. Not another Linear: the tickets themselves live there.
// The parts are in src/plans/: this file is the list of plans and the choice between them; one plan is plans/view.tsx.
import { ArrowLeft } from 'lucide-react'
import { PlansMap } from '../plans/PlansMap.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { IconButton } from '../design/Button.tsx'
import { useBasic } from '../level.ts'
import { BackLead, useBoxWidth, useRowKeys } from '../next/kit/PageHead.tsx'
import { useApi } from '../query.ts'
import { Settled } from '../ui/Settled.tsx'
import { NewPlan } from '../plans/list.tsx'
import { IdeaView, NewIdea } from '../plans/idea.tsx'
import type { Summary, Toast } from '../plans/shared.tsx'
import { PlanSkeleton, PlanView } from '../plans/view.tsx'
import { OPEN_PLAN } from '../plans/ties.tsx'
import { PlanList } from '../plans/PlanList.tsx'
import { listBeside, tracksOf } from '../plans/tracks.ts'
import { useSayListWidth } from '../next/dock/listWidth.ts'
import '../plans/planboard.css'

export function PlansWorkspace({ toast }: { toast: Toast }) {
  const basic = useBasic()
  const list = useApi<{ plans: Summary[] }>('/plans') // a saved plan refreshes it at once (live.ts)
  const [open, setOpen] = useState<string | 'new' | 'idea' | 'map' | undefined>(
    () => new URLSearchParams(location.search).get('plan') ?? undefined,
  )
  const all = useMemo(() => list.data?.plans ?? [], [list.data])
  // ideas apart (server/ideas.ts): the ones kept, newest first; the ones set aside are out of the list
  const ideas = useMemo(() => all.filter((x) => x.idea && !x.idea.dropped), [all])
  const plans = useMemo(() => all.filter((x) => !x.idea), [all])
  // (the map is an Advanced view: Basic, handed its address, shows the first plan)
  const asked = open === 'map' && basic ? undefined : open
  const current = asked ?? (list.data ? (plans[0]?.id ?? ideas[0]?.id ?? 'new') : undefined)
  const idea = all.find((x) => x.id === current)?.idea ? current : undefined
  // the list as the inbox's column; when the view is too narrow for it beside the plan it is a pane of its own
  const root = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(root)
  // the page's layout by its own width (plans/tracks.ts): the list's column, the conversation's lane, the board beside it or a segment of it
  const tracks = tracksOf(width)
  const beside = listBeside(tracks)
  useSayListWidth(beside ? tracks.list : undefined)
  const [newKind, setNewKind] = useState<'project' | 'initiative'>('project')
  const [pane, setPane] = useState<'list' | 'detail'>(() =>
    new URLSearchParams(location.search).get('plan') ? 'detail' : 'list',
  )
  const choose = (id: string) => {
    setOpen(id)
    setPane('detail')
  }
  useEffect(() => {
    const on = (e: Event) => choose((e as CustomEvent<string>).detail)
    addEventListener(OPEN_PLAN, on)
    return () => removeEventListener(OPEN_PLAN, on)
  }, [])
  // the way back to the list, at the start of every head under it, where the list is a pane of its own
  const back = beside ? undefined : <IconButton icon={ArrowLeft} label="All plans" onClick={() => setPane('list')} />
  // N and I start a plan or an idea (the list's New plan menu shows them); typing in a field or holding a modifier is left alone
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.defaultPrevented ||
        t?.closest('input, textarea, select, [contenteditable], [role=dialog]')
      )
        return
      if (e.key === 'n') {
        setNewKind('project')
        choose('new')
      } else if (e.key === 'i') choose('idea')
      else return
      e.preventDefault()
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [true])
  useRowKeys(root, !beside && pane === 'detail' ? () => setPane('list') : undefined)
  return (
    <div
      ref={root}
      className="stage flat flex h-full min-h-0"
      style={{ '--beside-w': `${beside ? tracks.list : 0}px` } as React.CSSProperties}
    >
      <nav
        aria-label="Plans"
        style={beside ? { width: tracks.list } : undefined}
        className={`flex shrink-0 flex-col border-r border-line ${beside ? 'plan-listcol' : pane === 'list' ? 'w-full' : 'hidden'}`}
      >
        <PlanList
          loading={list.isLoading}
          error={list.error}
          retry={() => void list.refetch()}
          ideas={ideas}
          plans={plans}
          current={beside || pane === 'detail' ? current : undefined}
          onOpen={choose}
          onNew={(what) => {
            if (what === 'idea') return choose('idea')
            setNewKind(what === 'initiative' ? 'initiative' : 'project')
            choose('new')
          }}
          basic={basic}
          help={
            beside
              ? undefined
              : {
                  what: 'Your plans: a brief broken down with an agent into streams and tickets, sent to Linear when you say so.',
                  keys: [
                    ['j / k', 'walk the plans'],
                    ['↵', 'open one'],
                    ['Esc', 'back to the list'],
                  ],
                }
          }
        />
      </nav>
      <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${beside || pane === 'detail' ? '' : 'hidden'}`}>
        <BackLead.Provider value={back}>
          {/* not mounted while hidden: a Tabs measured at zero width keeps its pill there (a stray bar) */}
          {!beside && pane === 'list' ? null : current === 'new' ? (
            <NewPlan onMade={choose} toast={toast} tracks={tracks} initial={newKind} key={newKind} />
          ) : current === 'idea' ? (
            <NewIdea onMade={choose} toast={toast} />
          ) : current === 'map' && !basic ? (
            <PlansMap plans={plans} />
          ) : idea ? (
            <Settled fill key={idea}>
              <IdeaView
                id={idea}
                toast={toast}
                initiatives={all}
                tracks={tracks}
                onMade={() => choose(idea)}
                onFolded={choose}
                onLeave={() => {
                  setOpen(undefined)
                  setPane('list')
                }}
              />
            </Settled>
          ) : current ? (
            <Settled fill key={current}>
              <PlanView id={current} toast={toast} tracks={tracks} />
            </Settled>
          ) : list.isLoading ? (
            // the list is still on its way: the plan's frame stands at its real size meanwhile, and lands in place
            <PlanSkeleton tracks={tracks} />
          ) : null}
        </BackLead.Provider>
      </div>
    </div>
  )
}
