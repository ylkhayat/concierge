// Plans, the product manager's workspace: a brief, broken down with an agent while you watch. The chat on the left; on
// the right one map of the project (PlanStream): where it stands, what is done, going on, still to refine, and the
// angles not explored yet, faint, one click from the planner. Not another Linear: the tickets themselves live there.
// The parts are in src/plans/: this file is the list of plans and the choice between them; one plan is plans/view.tsx.
import {
  ArrowLeft,
  CircleCheck,
  Cloud,
  CloudOff,
  CloudUpload,
  Lightbulb,
  PencilLine,
  Plus,
  Target,
  Waypoints,
} from 'lucide-react'
import { PlansMap } from '../plans/PlansMap.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Btn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { designNow } from '../lib.ts'
import { useBasic } from '../level.ts'
import { tracksOf } from '../next/dock/companion.ts'
import { PageHead, useBoxWidth, useRowKeys } from '../next/kit/PageHead.tsx'
import { useApi } from '../query.ts'
import { Settled } from '../ui/Settled.tsx'
import { NewPlan } from '../plans/list.tsx'
import { IdeaView, NewIdea } from '../plans/idea.tsx'
import type { Summary, Toast } from '../plans/shared.tsx'
import { PlanView } from '../plans/view.tsx'
import { OPEN_PLAN } from '../plans/ties.tsx'
import { Tip } from '../design/Tip.tsx'
import { byRepo, standOf } from '../plans/listRows.ts'

const TONE = { idle: 'text-fg-3', run: 'text-run-text', ok: 'text-ok-text' }

/**
 * A plan's standing as marks at the end of its row, the words on hover: a pencil while changes are only a draft, a
 * cloud for what is published (none, part, all), and a ring that fills as its work gets done.
 */
function Standing({ x }: { x: Summary }) {
  const { published, started, draft } = standOf(x)
  const s = x.standing,
    part = s?.total ? s.done / s.total : 0
  const Cloudy = published.tone === 'idle' ? CloudOff : published.tone === 'ok' ? Cloud : CloudUpload
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {draft ? (
        <Tip text={`Draft of ${draft} change${draft === 1 ? '' : 's'}, not applied yet`}>
          <PencilLine aria-hidden className="size-3.5 text-wait-text" />
        </Tip>
      ) : null}
      <Tip text={published.text}>
        <Cloudy aria-hidden className={`size-3.5 ${published.tone === 'idle' ? 'text-fg-4' : TONE[published.tone]}`} />
      </Tip>
      <Tip text={started.text}>
        {started.tone === 'ok' ? (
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
      </Tip>
    </span>
  )
}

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
  const current = open ?? (list.data ? (plans[0]?.id ?? ideas[0]?.id ?? 'new') : undefined)
  const idea = all.find((x) => x.id === current)?.idea ? current : undefined
  // each initiative with its projects under it, then the plans that are part of none (server/initiative.ts)
  const ordered = useMemo(() => {
    const isIn = (x: Summary) => !!x.within && plans.some((y) => y.id === x.within && y.kind === 'initiative')
    return plans
      .filter((x) => !isIn(x))
      .flatMap((x) => [
        { x, under: false },
        ...(x.kind === 'initiative' ? plans.filter((y) => y.within === x.id).map((y) => ({ x: y, under: true })) : []),
      ])
  }, [plans])
  const groups = useMemo(() => byRepo(ordered), [ordered])
  // the new design: the list as the inbox's column; when the view is too narrow for it beside the plan it is a pane of its own
  const nx = designNow() === 'next'
  const root = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(root, nx)
  // the page's layout by its own width (next/dock/companion.ts): the list's column, the conversation's lane, and the plan beside it or a tab of it
  const tracks = tracksOf(width)
  const beside = tracks.list !== undefined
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
  useRowKeys(root, !beside && pane === 'detail' ? () => setPane('list') : undefined, nx)
  if (nx)
    return (
      <div ref={root} className="flat flex h-full min-h-0">
        <nav
          aria-label="Plans"
          style={beside ? { width: tracks.list } : undefined}
          className={`flex shrink-0 flex-col border-r border-line ${beside ? '' : pane === 'list' ? 'w-full' : 'hidden'}`}
        >
          <PageHead
            name="Plans"
            sub={list.data ? `${plans.length} plan${plans.length === 1 ? '' : 's'}` : undefined}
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
            primary={<Button variant="ghost" size="sm" icon={Plus} label="New plan" onClick={() => choose('new')} />}
          />
          <div className="min-h-0 flex-1 overflow-y-auto pb-3">
            {!basic && plans.length > 1 && (
              <Button
                variant="ghost"
                data-nav
                icon={Waypoints}
                onClick={() => choose('map')}
                aria-current={current === 'map' && (beside || pane === 'detail')}
                className={`w-full !justify-start rounded-none !px-5 ${current === 'map' && beside ? 'bg-fill' : ''}`}
              >
                How they are tied
              </Button>
            )}
            <Button
              variant="ghost"
              data-nav
              icon={Lightbulb}
              onClick={() => choose('idea')}
              aria-current={current === 'idea' && (beside || pane === 'detail')}
              className={`w-full !justify-start rounded-none !px-5 ${current === 'idea' && beside ? 'bg-fill' : ''}`}
            >
              New idea
            </Button>
            {ideas.map((x) => (
              <Button
                variant="ghost"
                key={x.id}
                data-nav
                onClick={() => choose(x.id)}
                aria-current={current === x.id && (beside || pane === 'detail')}
                className={`flex w-full flex-col !items-start !justify-start gap-0.5 rounded-none !px-5 !py-2 text-left ${current === x.id && beside ? 'bg-accent-soft/50' : ''}`}
              >
                <span className="flex w-full items-center gap-1.5 text-small font-medium text-fg-1">
                  {x.busy ? (
                    <Spinner size="xs" className="text-run-text" />
                  ) : (
                    <Lightbulb aria-hidden className="size-3.5 shrink-0 text-fg-3" />
                  )}
                  <span className="truncate">{x.title}</span>
                </span>
                <span className="block w-full truncate text-meta font-normal text-fg-3">
                  Idea{x.org ? ` · ${x.org}` : ''}
                  {x.idea?.size ? ` · ${x.idea.size}` : ''}
                </span>
              </Button>
            ))}
            {groups.map((g) => (
              <div key={g.repo ?? ''}>
                {(groups.length > 1 || g.repo) && (
                  <p className="label truncate px-5 pb-1 pt-3 text-fg-4">
                    {g.repo ? g.repo.split('/')[1] : 'No repository yet'}
                  </p>
                )}
                {g.rows.map(({ x, under }) => (
                  <Button
                    variant="ghost"
                    key={x.id}
                    data-nav
                    onClick={() => choose(x.id)}
                    aria-current={current === x.id && (beside || pane === 'detail')}
                    className={`flex w-full flex-col !items-start !justify-start gap-0.5 rounded-none !py-2 text-left ${under ? '!pl-10 !pr-5' : '!px-5'} ${current === x.id && beside ? 'bg-accent-soft/50' : ''}`}
                  >
                    <span className="flex w-full items-center gap-1.5 text-small font-medium text-fg-1">
                      {(x.busy || x.creating) && <Spinner size="xs" className="text-run-text" />}
                      {x.kind === 'initiative' && !(x.busy || x.creating) && (
                        <Target aria-hidden className="size-3.5 shrink-0 text-accent-text" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{x.title}</span>
                      {x.kind !== 'initiative' && <Standing x={x} />}
                    </span>
                    <span
                      className={`block w-full truncate text-meta font-normal ${(x.busy || x.creating) && current !== x.id ? 'text-run-text' : 'text-fg-3'}`}
                    >
                      {(x.busy || x.creating) && current !== x.id
                        ? x.creating
                          ? 'Creating its tickets…'
                          : x.count
                            ? 'Replanning…'
                            : 'Drafting…'
                        : x.kind === 'initiative'
                          ? ((n) => `Initiative · ${n} project${n === 1 ? '' : 's'}`)(
                              plans.filter((y) => y.within === x.id).length,
                            )
                          : `${x.count} items${x.weeks ? ` · ${x.weeks} wk` : ''}`}
                    </span>
                  </Button>
                ))}
              </div>
            ))}
          </div>
        </nav>
        <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${beside || pane === 'detail' ? '' : 'hidden'}`}>
          {/* not mounted while hidden: a Tabs measured at zero width keeps its pill there (a stray bar) */}
          {!beside && pane === 'list' ? null : current === 'new' ? (
            <>
              {!beside && (
                <div className="shrink-0 px-3 pt-2">
                  <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setPane('list')}>
                    All plans
                  </Button>
                </div>
              )}
              <NewPlan onMade={choose} toast={toast} />
            </>
          ) : current === 'idea' ? (
            <>
              {!beside && (
                <div className="shrink-0 px-3 pt-2">
                  <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setPane('list')}>
                    All plans
                  </Button>
                </div>
              )}
              <NewIdea onMade={choose} toast={toast} />
            </>
          ) : current === 'map' && !basic ? (
            <>
              {!beside && (
                <div className="shrink-0 px-3 pt-2">
                  <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setPane('list')}>
                    All plans
                  </Button>
                </div>
              )}
              <PlansMap plans={plans} />
            </>
          ) : idea ? (
            <Settled fill key={idea}>
              <IdeaView
                id={idea}
                toast={toast}
                initiatives={all}
                onBack={beside ? undefined : () => setPane('list')}
                onMade={() => choose(idea)}
                onFolded={choose}
              />
            </Settled>
          ) : current ? (
            <Settled fill key={current}>
              <PlanView
                id={current}
                toast={toast}
                tracks={tracks}
                onBack={beside ? undefined : () => setPane('list')}
              />
            </Settled>
          ) : null}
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
