// Initiatives on a plan's page (server/initiative.ts). An initiative names its projects (each opens it), splits its epics into
// projects and puts itself in its tracker; a project says which initiative it is part of, picked from a menu. A plan on its
// own with no initiative anywhere has none of it. Nothing here draws a row of its own: the page takes what it needs (the head's
// one primary, its menu, a chip at the start of the strip, rows in the context pane) from `useInitiative`.
import { Flag, Layers, Split, Target } from 'lucide-react'
import type { ReactNode } from 'react'
import { useAct } from '../act.ts'
import { Btn } from '../design/Button.tsx'
import type { MenuItem } from '../design/Menu.tsx'
import { Menu } from '../design/Menu.tsx'
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import type { Plan } from '../../server/planOps.ts'
import type { SetPlan, Summary, Toast } from './shared.tsx'
import { openPlan } from './ties.tsx'

export type Initiative = {
  /** an initiative's one primary: split its epics, then put it in its tracker (a project has none) */
  primary?: ReactNode
  /** what the primary leaves out, for the head's menu */
  items: MenuItem[]
  /** the chip at the start of the strip: an initiative's projects, or the initiative a project is part of */
  chip?: ReactNode
  /** an initiative's projects, and the initiative this project is part of */
  projects: Summary[]
  holder?: Summary
  initiatives: Summary[]
  /** this plan's own line of the list (what it waits for, how far it is) */
  me?: Summary
  all: Summary[]
  set: SetPlan
}

export function useInitiative({
  p,
  set,
  where,
  toast,
}: {
  p?: Plan
  set: SetPlan
  where: string // its tracker's name: Linear or GitHub
  toast: Toast
}): Initiative {
  const all = useApi<{ plans: Summary[] }>('/plans').data?.plans ?? []
  const path = `/plans/${p?.id}`
  const fail = (e: Error) => toast(e.message, 'error')
  const split = useAct(() => api(`${path}/split`, {}) as Promise<{ made: { id: string; title: string }[] }>, {
    onDone: (r) => {
      refresh('/plans')
      refresh(path)
      toast(`${r.made.length} project${r.made.length === 1 ? '' : 's'} made`, 'ok')
    },
    onError: fail,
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
    onError: fail,
  })
  const initiatives = all.filter((x) => x.kind === 'initiative')
  const me = all.find((x) => x.id === p?.id)
  if (!p) return { items: [], projects: [], initiatives, all, set }
  if (p.kind === 'initiative') {
    const projects = all.filter((x) => x.within === p.id)
    const goal = p.nodes.find((n) => n.kind === 'goal')
    const toSplit = p.nodes.filter(
      (n) => (n.kind === 'epic' || n.kind === 'milestone') && n.parent === goal?.id && !p.split?.[n.id],
    ).length
    const there = p.linearInitiative?.url ?? p.ghProject?.url
    const splitBtn = (primary: boolean) =>
      primary ? (
        <Btn variant="primary" size="md" icon={Split} act={split} onClick={() => void split.run()}>
          Split into projects ({toSplit})
        </Btn>
      ) : undefined
    const putLabel = there ? `Update in ${where}` : `Put in ${where}`
    return {
      primary:
        toSplit > 0 ? (
          splitBtn(true)
        ) : projects.length > 0 ? (
          <Btn variant="primary" size="md" icon={Flag} act={put} onClick={() => void put.run()}>
            {putLabel}
          </Btn>
        ) : undefined,
      items:
        toSplit > 0 && projects.length > 0
          ? [{ id: 'put', label: putLabel, icon: Flag, onSelect: () => void put.run() }]
          : [],
      chip: (
        <Menu
          variant="ghost"
          size="sm"
          icon={Target}
          label="Its projects"
          side="bottom"
          align="start"
          items={
            projects.length
              ? projects.map((x) => ({
                  id: x.id,
                  label: x.title,
                  hint: [
                    x.standing?.total ? `${x.standing.done}/${x.standing.total}` : '',
                    x.weeks ? `${x.weeks} wk` : '',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  onSelect: () => openPlan(x.id),
                }))
              : [
                  {
                    id: 'none',
                    label: 'No projects yet: each epic here becomes one',
                    disabled: true,
                    onSelect: () => undefined,
                  },
                ]
          }
        >
          {projects.length ? `${projects.length} project${projects.length === 1 ? '' : 's'}` : 'No projects'}
        </Menu>
      ),
      projects,
      initiatives,
      me,
      all,
      set,
    }
  }
  if (!initiatives.length) return { items: [], projects: [], initiatives, me, all, set }
  const holder = initiatives.find((x) => x.id === p.within)
  return {
    // no parent: nothing to say in the strip; joining one is in the head's menu (and the context pane at ultra)
    items: holder
      ? []
      : initiatives.map((x) => ({
          id: `join-${x.id}`,
          label: `Make it part of ${x.title}`,
          icon: Target,
          onSelect: () => set({ within: x.id }),
        })),
    chip: !holder ? undefined : (
      <Menu
        variant="ghost"
        size="sm"
        icon={Layers}
        label="Part of"
        items={[
          ...initiatives.map((x) => ({
            id: x.id,
            label: x.title,
            icon: Target,
            onSelect: () => set({ within: x.id }),
          })),
          ...(holder ? [{ id: 'open', label: `Open ${holder.title}`, onSelect: () => openPlan(holder.id) }] : []),
          { separator: true as const },
          { id: 'none', label: 'No initiative', onSelect: () => set({ within: '' }) },
        ]}
      >
        {holder.title}
      </Menu>
    ),
    projects: [],
    holder,
    initiatives,
    me,
    all,
    set,
  }
}
