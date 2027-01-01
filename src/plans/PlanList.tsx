// The list of plans, as list pane: one head, two kinds of group (ideas, plans; one group per repository
// when the plans are for more than one), one-line rows with a mark of their standing at the end. Beside the plan from
// wide; below it the list is a pane of its own and these same rows are all it holds.
import { K } from '../design/shortcuts.ts'
import { CircleCheck, FilePlus, Lightbulb, PencilLine, Plus, Target, Waypoints } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '../design/Button.tsx'
import { Empty, ErrorState } from '../design/Empty.tsx'
import { Menu } from '../design/Menu.tsx'
import { Slot } from '../design/Slot.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Tip } from '../design/Tip.tsx'
import { PageHead, type Help } from '../next/kit/PageHead.tsx'
import { ListRow, SectionLabel, type RowSlot } from '../next/kit/Row.tsx'
import { byRepo, standOf, type Row } from './listRows.ts'
import type { Summary } from './shared.tsx'

/**
 * One mark for a plan's standing, the words on hover: a pencil while it has changes its tracker does not have, else a ring that is
 * dashed before the work starts, fills as it gets done and is a check when it is. Published or not is in the tip.
 */
export function StatusRing({ x }: { x: Summary }) {
  const { published, started, unsent } = standOf(x)
  const s = x.standing,
    part = s?.total ? s.done / s.total : 0
  const words = [
    unsent ? `${unsent} change${unsent === 1 ? '' : 's'} not sent yet` : undefined,
    published.text,
    started.text,
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <Tip text={words}>
      <span className="grid size-4 place-items-center">
        {unsent ? (
          <PencilLine aria-hidden className="size-3.5 text-wait-text" />
        ) : started.tone === 'ok' ? (
          <CircleCheck aria-hidden className="size-3.5 text-ok-text" />
        ) : (
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className={`size-3.5 ${started.tone === 'idle' ? 'text-fg-4' : 'text-run-text'}`}
          >
            <circle
              cx="8"
              cy="8"
              r="6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              opacity={started.tone === 'idle' ? 1 : 0.3}
              strokeDasharray={started.tone === 'idle' ? '2.5 2.2' : undefined}
            />
            {started.tone === 'run' && (
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={`${Math.max(0.08, part) * 37.7} 37.7`}
                transform="rotate(-90 8 8)"
              />
            )}
          </svg>
        )}
      </span>
    </Tip>
  )
}

export type Open = string | 'new' | 'idea' | 'map' | undefined

export function PlanList({
  loading,
  error,
  retry,
  ideas,
  plans,
  current,
  onOpen,
  onNew,
  basic,
  help,
}: {
  loading: boolean
  error?: unknown
  retry: () => void
  ideas: Summary[]
  plans: Summary[]
  /** the open one: a plan's id, or new, idea, map; only marked where the list stands beside it */
  current?: Open
  onOpen: (id: string) => void
  onNew: (what: 'plan' | 'initiative' | 'idea') => void
  basic: boolean
  /** the help behind the head's "?", where the list is a pane of its own (beside the plan the plan's head has it) */
  help?: Help
}) {
  // each initiative with its projects under it, then the plans that are part of none (server/initiative.ts)
  const groups = useMemo(() => {
    const isIn = (x: Summary) => !!x.within && plans.some((y) => y.id === x.within && y.kind === 'initiative')
    const ordered: Row[] = plans
      .filter((x) => !isIn(x))
      .flatMap((x) => [
        { x, under: false },
        ...(x.kind === 'initiative' ? plans.filter((y) => y.within === x.id).map((y) => ({ x: y, under: true })) : []),
      ])
    return byRepo(ordered)
  }, [plans])
  const slotsOf = (x: Summary, projects: number, doing: boolean): RowSlot[] => {
    // a slot is there only where this kind of row can hold a value, so a title gets the room an empty slot would take
    if (x.kind === 'initiative') return projects ? [{ w: 24, node: projects }] : []
    return [
      ...(x.weeks ? [{ w: 40, node: `${x.weeks} wk` }] : []),
      { w: 16, node: doing ? undefined : <StatusRing x={x} /> },
    ]
  }
  const row = ({ x, under }: Row) => {
    const doing = x.busy || x.creating
    const projects = x.kind === 'initiative' ? plans.filter((y) => y.within === x.id).length : 0
    return (
      <ListRow
        key={x.id}
        className={under ? 'plan-row-under' : ''}
        lead={
          doing ? (
            <Spinner size="sm" className="text-run-text" />
          ) : x.kind === 'initiative' ? (
            <Target aria-hidden className="size-3.5 text-accent-text" />
          ) : undefined
        }
        title={x.title}
        slots={slotsOf(x, projects, Boolean(doing))}
        current={current === x.id}
        onClick={() => onOpen(x.id)}
        label={
          doing ? `${x.title}, ${x.creating ? 'creating its tickets' : x.count ? 'replanning' : 'drafting'}` : x.title
        }
      />
    )
  }
  return (
    <>
      <PageHead
        name="Plans"
        help={help}
        primary={
          <Menu
            variant="primary"
            size="sm"
            icon={Plus}
            side="bottom"
            align="end"
            items={[
              { id: 'plan', label: 'New plan', icon: FilePlus, keys: K.planNew, onSelect: () => onNew('plan') },
              { id: 'idea', label: 'New idea', icon: Lightbulb, keys: K.planIdea, onSelect: () => onNew('idea') },
              { id: 'initiative', label: 'New initiative', icon: Target, onSelect: () => onNew('initiative') },
            ]}
          >
            New plan
          </Menu>
        }
        more={undefined}
        tools={
          !basic && plans.length > 1 ? (
            <Button
              variant="ghost"
              icon={Waypoints}
              label="How plans are tied"
              aria-pressed={current === 'map'}
              onClick={() => onOpen('map')}
              className={current === 'map' ? 'sel' : ''}
            />
          ) : undefined
        }
      />
      <div className="pane-scroll pb-3">
        {/* (the pane holds the place: only the state shown takes room) */}
        <Slot
          hold={false}
          state={loading ? 'loading' : error ? 'failed' : ideas.length + plans.length === 0 ? 'empty' : 'ready'}
          rows={7}
          label
          failed={<ErrorState quiet {...{ title: "Couldn't load the plans" }} retry={retry} />}
          empty={
            <Empty
              {...{ title: 'No plans yet' }}
              hint="A brief, broken down with an agent."
              action={
                <Button variant="quiet" size="sm" icon={Plus} onClick={() => onNew('plan')}>
                  New plan
                </Button>
              }
            />
          }
        >
          {ideas.length > 0 && (
            <>
              <SectionLabel count={ideas.length}>Ideas</SectionLabel>
              {ideas.map((x) => (
                <ListRow
                  key={x.id}
                  lead={
                    x.busy ? (
                      <Spinner size="sm" className="text-run-text" />
                    ) : (
                      <Lightbulb aria-hidden className="size-3.5" />
                    )
                  }
                  title={x.title}
                  slots={x.idea?.size ? [{ w: 56, node: x.idea.size }] : []}
                  current={current === x.id}
                  onClick={() => onOpen(x.id)}
                />
              ))}
            </>
          )}
          {groups.map((g) => (
            <div key={g.repo ?? ''}>
              <SectionLabel count={groups.length > 1 ? g.rows.filter((r) => !r.under).length : plans.length}>
                {groups.length > 1 && g.repo ? g.repo.split('/')[1] : 'Plans'}
              </SectionLabel>
              {g.rows.map(row)}
            </div>
          ))}
        </Slot>
      </div>
    </>
  )
}
