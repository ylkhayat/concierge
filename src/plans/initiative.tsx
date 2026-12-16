// Initiatives on a plan's page (server/initiative.ts), one line under its bar: an initiative names its projects (each
// opens it), splits its epics into projects and puts itself in its tracker; a project says which initiative it is part
// of, picked from a menu. A plan on its own with no initiative anywhere shows nothing.
import { Flag, Layers, Split, Target } from 'lucide-react'
import { useAct } from '../act.ts'
import { Btn, Button, Why } from '../design/Button.tsx'
import { Menu } from '../design/Menu.tsx'
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import type { Plan } from '../../server/planOps.ts'
import type { SetPlan, Summary, Toast } from './shared.tsx'
import { openPlan } from './ties.tsx'

export function InitiativeLine({
  p,
  set,
  where,
  toast,
}: {
  p: Plan
  set: SetPlan
  where: string // its tracker's name: Linear or GitHub
  toast: Toast
}) {
  const all = useApi<{ plans: Summary[] }>('/plans').data?.plans ?? []
  const path = `/plans/${p.id}`
  const split = useAct(() => api(`${path}/split`, {}) as Promise<{ made: { id: string; title: string }[] }>, {
    onDone: (r) => {
      refresh('/plans')
      refresh(path)
      toast(`${r.made.length} project${r.made.length === 1 ? '' : 's'} made`, 'ok')
    },
  })
  const put = useAct(() => api(`${path}/initiative`, {}) as Promise<{ url?: string; waiting: string[] }>, {
    onDone: (r) => {
      refresh(path)
      toast(
        r.waiting.length
          ? `In ${where}; not linked yet, not created yet: ${r.waiting.join(', ')}`
          : `In ${where}, with its projects`,
        'ok',
      )
    },
  })
  if (p.kind === 'initiative') {
    const projects = all.filter((x) => x.within === p.id)
    const goal = p.nodes.find((n) => n.kind === 'goal')
    const toSplit = p.nodes.filter(
      (n) => (n.kind === 'epic' || n.kind === 'milestone') && n.parent === goal?.id && !p.split?.[n.id],
    ).length
    const there = p.linearInitiative?.url ?? p.ghProject?.url
    return (
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-5 text-small">
        <span className="flex shrink-0 items-center gap-1.5 font-medium text-fg-1">
          <Target aria-hidden className="size-3.5 text-accent-text" />
          Initiative
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {projects.length ? (
            projects.map((x) => (
              <Button key={x.id} variant="ghost" size="sm" onClick={() => openPlan(x.id)} className="shrink-0 bg-fill">
                {x.title}
                {/* how far it is in its tracker, then its appetite */}
                {x.standing?.total ? (
                  <span className="text-fg-3">
                    {' '}
                    · {x.standing.done}/{x.standing.total}
                  </span>
                ) : null}
                {x.weeks ? <span className="text-fg-3"> · {x.weeks} wk</span> : null}
              </Button>
            ))
          ) : (
            <span className="truncate text-fg-3">No projects yet: each epic here becomes one</span>
          )}
        </span>
        {toSplit > 0 && (
          <Btn variant="outline" size="sm" icon={Split} act={split} onClick={() => void split.run()}>
            Split into projects ({toSplit})
          </Btn>
        )}
        {projects.length > 0 && (
          <Btn variant="ghost" size="sm" icon={Flag} act={put} onClick={() => void put.run()}>
            {there ? `Update in ${where}` : `Put in ${where}`}
          </Btn>
        )}
        <Why>{split.error ?? put.error}</Why>
      </div>
    )
  }
  const initiatives = all.filter((x) => x.kind === 'initiative')
  if (!initiatives.length) return null
  const holder = initiatives.find((x) => x.id === p.within)
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-5 text-small">
      <span className="text-fg-3">Part of</span>
      <Menu
        variant="ghost"
        size="sm"
        icon={Layers}
        label={holder?.title ?? 'No initiative'}
        items={[
          ...initiatives.map((x) => ({
            id: x.id,
            label: x.title,
            icon: Target,
            onSelect: () => set({ within: x.id }),
          })),
          { separator: true as const },
          { id: 'none', label: 'No initiative', onSelect: () => set({ within: '' }) },
        ]}
      >
        {holder?.title ?? 'No initiative'}
      </Menu>
      {holder && (
        <Button variant="ghost" size="sm" onClick={() => openPlan(holder.id)} className="text-fg-3">
          Open it
        </Button>
      )}
    </div>
  )
}
