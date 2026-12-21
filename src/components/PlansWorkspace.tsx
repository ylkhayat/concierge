// Plans, the product manager's workspace: a brief, broken down with an agent while you watch. The chat on the left; on
// the right one map of the project (PlanStream): where it stands, what is done, going on, still to refine, and the
// angles not explored yet, faint, one click from the planner. Not another Linear: the tickets themselves live there.
// The parts are in src/plans/: this file is the list of plans and the choice between them; one plan is plans/view.tsx.
import { ArrowLeft, Plus } from 'lucide-react'
import { PlansMap } from '../plans/PlansMap.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Btn, Button, IconButton } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { designNow } from '../lib.ts'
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
  // the new design: the list as the inbox's column; when the view is too narrow for it beside the plan it is a pane of its own
  const nx = designNow() === 'next'
  const root = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(root, nx)
  // the page's layout by its own width (plans/tracks.ts): the list's column, the conversation's lane, the board beside it or a segment of it
  const tracks = tracksOf(width)
  const beside = listBeside(tracks)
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
  // N and I start a plan or an idea (the list's New menu shows them); typing in a field or holding a modifier is left alone
  useEffect(() => {
    if (!nx) return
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
  }, [nx])
  useRowKeys(root, !beside && pane === 'detail' ? () => setPane('list') : undefined, nx)
  if (nx)
    return (
      <div
        ref={root}
        className="stage flat flex h-full min-h-0"
        style={{ '--beside-w': `${beside ? tracks.list : 0}px` } as React.CSSProperties}
      >
        <nav
          aria-label="Plans"
          style={beside ? { width: tracks.list } : undefined}
          className={`flex shrink-0 flex-col border-r border-line ${beside ? '' : pane === 'list' ? 'w-full' : 'hidden'}`}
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
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      {/* no room for the list beside the plan (a narrow window): the same choice as one line on top */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line p-2 md:hidden">
        <select
          aria-label="Plan"
          value={current ?? ''}
          onChange={(e) => setOpen(e.target.value)}
          className="field min-w-0 flex-1 text-small"
        >
          <option value="new">New plan</option>
          {plans.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
              {x.creating ? ' · creating its tickets' : x.busy ? (x.count ? ' · replanning' : ' · drafting') : ''}
            </option>
          ))}
        </select>
        <Btn variant="outline" size="sm" icon={Plus} label="New plan" onClick={() => setOpen('new')}>
          New
        </Btn>
      </div>
      <nav
        aria-label="Plans"
        className="hidden w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-2 md:flex"
      >
        <Button
          variant="bare"
          onClick={() => setOpen('new')}
          className={`flex items-center gap-2 rounded-ctl px-2.5 py-2 text-small font-medium ${current === 'new' ? 'sel' : 'text-accent-text hover:bg-hover'}`}
        >
          <Plus className="size-4" />
          New plan
        </Button>
        {plans.map((x) => (
          <Button
            variant="bare"
            key={x.id}
            onClick={() => setOpen(x.id)}
            className={`rounded-ctl px-2.5 py-2 text-left ${current === x.id ? 'sel' : 'hover:bg-hover'}`}
          >
            <span className="flex items-center gap-1.5 text-small font-medium text-fg-1">
              {(x.busy || x.creating) && <Spinner size="xs" className="text-run-text" />}
              <span className="truncate">{x.title}</span>
            </span>
            {/* what it is doing now, in words, where its counts are: the spinner alone said busy, not with what */}
            {(x.busy || x.creating) && current !== x.id ? (
              <span className="block text-micro text-run-text">
                {x.creating ? 'Creating its tickets…' : x.count ? 'Replanning…' : 'Drafting…'}
              </span>
            ) : (
              <span className="block text-micro text-fg-3">
                {x.count} items{x.made ? ` · ${x.made} in Linear` : ''} · {x.method}
              </span>
            )}
          </Button>
        ))}
      </nav>
      {current === 'new' ? (
        <NewPlan onMade={setOpen} toast={toast} />
      ) : current ? (
        <Settled fill key={current}>
          <PlanView id={current} toast={toast} />
        </Settled>
      ) : null}
    </div>
  )
}
