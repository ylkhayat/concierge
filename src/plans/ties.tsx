// The other plans this one is tied to (server/planTies.ts): it feeds one, depends on one, runs beside one or replaces
// one. Shown with the brief, because it is part of what the plan is for; the planner is told the same at every turn.
// A tie said by the other plan shows here too, in this plan's words, and is changed on the plan that said it.
import { ArrowRight, GitMerge, Link2, Replace, X, Split, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { Plan } from '../../server/plans.ts'
import type { TieKind } from '../../server/planTies.ts'
import { useAct } from '../act.ts'
import { Button, Why } from '../design/Button.tsx'
import { Menu } from '../design/Menu.tsx'
import { api } from '../lib.ts'
import { useApi } from '../query.ts'
import type { Summary } from './shared.tsx'

const KIND: Record<TieKind, { label: string; icon: LucideIcon }> = {
  needs: { label: 'Depends on', icon: Link2 },
  feeds: { label: 'Feeds into', icon: ArrowRight },
  parallel: { label: 'In parallel with', icon: Split },
  supersedes: { label: 'Supersedes', icon: Replace },
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** Asks the Plans page to open a plan (PlansWorkspace listens): a tied plan is one press away. */
export const OPEN_PLAN = 'concierge:plan'
export const openPlan = (id: string) => dispatchEvent(new CustomEvent(OPEN_PLAN, { detail: id }))

export function Ties({ p }: { p: Plan }) {
  const others = (useApi<{ plans: Summary[] }>('/plans').data?.plans ?? []).filter((x) => x.id !== p.id)
  const [kind, setKind] = useState<TieKind>('needs')
  const save = useAct((ties: NonNullable<Plan['ties']>) => api(`/plans/${encodeURIComponent(p.id)}`, { ties }))
  const mine = p.ties ?? [],
    tied = p.tied ?? []
  const free = others.filter((x) => !mine.some((t) => t.to === x.id))
  if (!others.length && !tied.length) return null
  return (
    <section className="card px-3.5 py-3">
      <p className="label mb-1.5 text-fg-4">Tied to</p>
      {tied.length > 0 && (
        <ul className="mb-2 space-y-0.5">
          {tied.map((t) => {
            const Icon = t.mine ? KIND[t.kind].icon : GitMerge
            return (
              <li key={`${t.id}:${t.mine}`} className="flex min-h-8 items-center gap-2 text-small">
                <Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />
                <span className="shrink-0 text-fg-3">{cap(t.says)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openPlan(t.id)}
                  className="min-w-0 flex-1 justify-start"
                >
                  <span className="truncate">{t.title}</span>
                </Button>
                {t.mine && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={X}
                    label={`Untie ${t.title}`}
                    disabled={save.pending}
                    onClick={() => void save.run(mine.filter((x) => x.to !== t.id))}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {free.length > 0 && (
        <div className="flex items-center gap-1.5">
          <Menu
            variant="outline"
            size="sm"
            label="How it is tied"
            items={(Object.keys(KIND) as TieKind[]).map((k) => ({
              id: k,
              label: KIND[k].label,
              icon: KIND[k].icon,
              onSelect: () => setKind(k),
            }))}
          >
            {KIND[kind].label}
          </Menu>
          <Menu
            variant="outline"
            size="sm"
            label="The plan to tie it to"
            items={free.map((x) => ({
              id: x.id,
              label: x.title,
              onSelect: () => void save.run([...mine, { to: x.id, kind }]),
            }))}
          >
            Pick a plan
          </Menu>
          <Why>{save.error}</Why>
        </div>
      )}
    </section>
  )
}
