// The plan's context pane (ultra, beside the board): what the plan is, as properties, while no box is selected. A selected box
// takes this place (the Inspector); close it and these come back. Read-only: the numbers it rests on are tuned from the head's
// Plan chip, the initiative is changed from the strip's chip.
import { ExternalLink } from 'lucide-react'
import type { Plan } from '../../server/plans.ts'
import { Button } from '../design/Button.tsx'
import { OneLine } from '../design/OneLine.tsx'
import { PaneHead, PaneScroll } from '../next/kit/Panes.tsx'
import { ListRow, Properties, Property, SectionLabel } from '../next/kit/Row.tsx'
import type { Initiative } from './initiative.tsx'
import { fmt, type Summary } from './shared.tsx'
import { openPlan } from './ties.tsx'

export function PlanContext({
  p,
  f,
  init,
  people,
  pace,
  all,
}: {
  p: Plan
  f: { done: number; total: number; points: number; at: number }
  init: Initiative
  people: number
  pace: number
  all: Summary[]
}) {
  const pct = f.total ? Math.round((100 * f.done) / f.total) : 0
  const waits = (init.me?.waits ?? []).map((id) => all.find((x) => x.id === id)).filter((x): x is Summary => !!x)
  const pr = p.project
  return (
    <>
      {/* the head is as tall as the strip and the lane's tabs beside it, so the three share a baseline and a hairline */}
      <PaneHead className="h-page-bar border-b border-line">Properties</PaneHead>
      <PaneScroll>
        <Properties>
          {init.holder && (
            <Property name="Part of">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openPlan(init.holder!.id)}
                className="-ml-2 min-w-0 max-w-full"
              >
                <span className="truncate">{init.holder.title}</span>
              </Button>
            </Property>
          )}
          <Property name="Appetite">{p.appetite ? `${p.appetite.weeks} weeks` : 'None'}</Property>
          <Property name="Progress">
            <span className="nums">
              {pct}% · {f.done}/{f.total}
            </span>
          </Property>
          <Property name="Left">
            <span className="nums">{f.points} pt</span>
          </Property>
          <Property name="Lands">
            <span className="nums">~{fmt(f.at)}</span>
          </Property>
          <Property name="People">
            <span className="nums">{people}</span>
          </Property>
          <Property name="Pace">
            <span className="nums">{pace} pt/wk</span>
          </Property>
          <Property name="Method">
            <span className="capitalize">{p.method}</span>
          </Property>
          {pr?.url && (
            <Property name="Project">
              <a
                href={pr.url}
                target="_blank"
                rel="noreferrer"
                className="flex min-w-0 items-center gap-1 text-fg-1 hover:underline"
              >
                <OneLine>{pr.name}</OneLine>
                <ExternalLink aria-hidden className="size-3 shrink-0 text-fg-4" />
              </a>
            </Property>
          )}
        </Properties>
        {waits.length > 0 && (
          <>
            <SectionLabel count={waits.length}>Waits on</SectionLabel>
            {waits.map((x) => (
              <ListRow key={x.id} size="sm" {...{ title: x.title }} onClick={() => openPlan(x.id)} />
            ))}
          </>
        )}
        {init.projects.length > 0 && (
          <>
            <SectionLabel count={init.projects.length}>Projects</SectionLabel>
            {init.projects.map((x) => (
              <ListRow
                key={x.id}
                size="sm"
                {...{ title: x.title }}
                slots={[{ w: 40, node: x.standing?.total ? `${x.standing.done}/${x.standing.total}` : undefined }]}
                onClick={() => openPlan(x.id)}
              />
            ))}
          </>
        )}
      </PaneScroll>
    </>
  )
}
