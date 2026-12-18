// A repository's map: its Storybook set up, and the way to make the blueprint.
import { Check, ExternalLink, LayoutGrid, Square, Wand } from 'lucide-react'
import { useState } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { VisualSet, VisualsMode } from '../../server/visuals.ts'
import type { VisualsTask } from '../../server/store.ts'
import { api, designNow } from '../lib.ts'
import { PageHead } from '../next/kit/PageHead.tsx'
import { refresh, useApi } from '../query.ts'
import { useAct, type Act } from '../act.ts'
import { Btn } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { baselineKey, busy, PageLoading, useNarrow, type Toast } from './common.tsx'
import { Blueprint } from './Board.tsx'
import { DesignDock, useShip } from '../next/design/DesignDock.tsx'
import { Conversation, TalkButton } from './Conversation.tsx'

/**
 * A repository's baseline: its Storybook set up (as a PR, by an agent through the Storybook skills) and the first shot
 * of every component, read through the same lenses. Before that, the way to set it up; the conversation beside it.
 */
export function Baseline({ repo, feed, toast }: { repo: string; feed: Activity[]; toast: Toast }) {
  const path = `/visuals/repos/${repo}`
  const [talk, setTalk] = useState<boolean>()
  const [sheet, setSheet] = useState(false) // narrow: the conversation is a sheet, opened from the header
  const narrow = useNarrow() // no room for a column: the conversation is a sheet, always a tap away (a hook: before any early return)
  // its task's state comes over the live stream (the server says /visuals stale as a capture starts and ends), not on a timer
  const q = useApi<{ repo: string; mode: VisualsMode; task?: VisualsTask & { prUrl?: string }; sets: VisualSet[] }>(
    path,
  )
  const b = q.data,
    t = b?.task
  // each button is its own write: the one pressed spins, ticks, or says why it failed beside it
  const told = (msg?: string) => ({
    onDone: () => {
      void refresh(path)
      void refresh('/visuals')
      if (msg) toast(msg)
    },
  })
  const stop = useAct(() => api(path, { cancel: true }), told('Stopped'))
  const redraw = useAct(() => api(path, { board: true }), told('Drawing the map again, from the code as it is now'))
  const makeMap = useAct(
    () => api(path, { board: true }),
    told('Making the map: its screens, the built Storybook, every component marked'),
  )
  const setUp = useAct(() => api(path, { setup: true }), told('Setting its Storybook up, then its map'))
  const say = useAct((text: string) => api(path, { say: text }), told())
  // the new design: the box is the dock's (also while the map is being read: the box does not go and come back)
  const ship = useShip(path, { onDone: () => void refresh(path) })
  const dockBox = designNow() === 'next' && (
    <DesignDock kind="map" id={repo} ship={ship} stop={busy(t) ? stop : undefined} toast={toast} />
  )
  if (!b) {
    if (designNow() !== 'next') return <PageLoading />
    // the new design: the heading is there at once; a read that fails says so (and why it is empty) instead of sitting on skeletons
    return (
      <div className="flat flex h-full min-h-0 flex-col">
        {dockBox}
        <PageHead
          name={<h1 className="truncate text-title font-semibold text-fg-1">{repo.split('/')[1]}</h1>}
          sub={q.isError ? 'Its map could not be read' : 'Reading its map…'}
        />
        <div className="space-y-3 px-5 pb-6">
          {q.isError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-3 text-small text-fg-2"
            >
              <span className="min-w-0 flex-1">Couldn’t read this map: nothing is lost. Try again in a moment.</span>
              <Btn variant="outline" size="sm" onClick={() => void q.refetch()}>
                Try again
              </Btn>
            </div>
          ) : (
            <PageLoading />
          )}
        </div>
      </div>
    )
  }
  const set = b.sets?.[0]
  // the blueprint: the map of the project, its screens by domain and step. It is the baseline; the components' own
  // shots (each one's stories) are beside it, a tab away
  const screens = set?.shots.filter((x) => x.domain && (x.after ?? x.before)) ?? []
  const mapped = screens.length > 0,
    onMap = mapped
  const parts = set?.impact?.changed ?? []
  const numbers = new Map(parts.map((c, i) => [c.name, i + 1]))
  // the conversation: a click away (the onboarding and the map say where things stand)
  const showTalk = talk ?? false
  const talkOpen = narrow ? sheet : showTalk
  const talkTo = { open: talkOpen, onClose: () => setSheet(false), onHide: () => setTalk(false) }
  // what the agent last said, for the onboarding's progress (the whole of it is the conversation)
  const said = busy(t) ? [...feed].reverse().find((x) => x.kind === 'text' || x.kind === 'result')?.text : undefined
  const making = !!(t as { board?: boolean } | undefined)?.board || !!set
  // a component's states: the Components view, a click on the rail away
  const goComponents = () => {
    history.pushState(null, '', `/design/components${location.search}${location.hash}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }
  const nx = designNow() === 'next'
  const statusLine =
    t?.state === 'running'
      ? `${making ? 'Making its map' : 'Setting its Storybook up'}${t.machine ? ` on ${t.machine}` : ''}…`
      : t?.state === 'queued'
        ? 'Waiting for a machine with its checkout'
        : t?.state === 'failed'
          ? `It didn't finish: ${t.error ?? 'it failed'}`
          : mapped
            ? `${screens.length} screens in ${new Set(screens.map((x) => x.domain)).size} domains, ${parts.length} components · ${new Date(set!.at).toLocaleString()}`
            : set
              ? `${parts.length} components in stories, ${new Date(set.at).toLocaleString()}`
              : undefined
  return (
    <div className={`flex h-full min-h-0 ${nx ? 'flat' : ''}`}>
      {dockBox}
      <div className={nx ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'min-h-0 min-w-0 flex-1 overflow-y-auto'}>
        {nx && (
          <PageHead
            name={
              <h1 className="truncate text-title font-semibold text-fg-1">
                {mapped ? `The map of ${repo.split('/')[1]}` : `${repo.split('/')[1]}: no map yet`}
              </h1>
            }
            sub={
              statusLine && (
                <span className={t?.state === 'failed' ? 'text-wait-text' : busy(t) ? 'text-run-text' : ''}>
                  {statusLine}
                </span>
              )
            }
            primary={
              <>
                <TalkButton
                  narrow={narrow}
                  open={talkOpen}
                  onClick={() => (narrow ? setSheet(true) : setTalk(true))}
                  tip="Talk to the agent that set it up"
                />
                {busy(t) ? (
                  <Btn variant="outline" size="sm" icon={Square} act={stop}>
                    Stop
                  </Btn>
                ) : (
                  mapped && (
                    <Btn variant="primary" size="sm" icon={Wand} act={redraw}>
                      Redraw the map
                    </Btn>
                  )
                )}
              </>
            }
            more={
              t?.prUrl
                ? [
                    {
                      id: 'pr',
                      label: 'Open the PR',
                      icon: ExternalLink,
                      onSelect: () => {
                        window.open(t.prUrl, '_blank', 'noopener')
                      },
                    },
                  ]
                : undefined
            }
            moreLabel="More about this map"
          />
        )}
        <div className={nx ? 'min-h-0 flex-1 overflow-y-auto' : 'contents'}>
          <div className={nx ? 'space-y-3 px-5 pb-6' : 'space-y-3 p-4 max-lg:pb-16'}>
            {!nx && (
              <header className="card px-4 py-3.5">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-meta text-fg-3">{repo} · map</p>
                    <h2 className="text-title font-semibold text-fg-1">
                      {mapped ? `The map of ${repo.split('/')[1]}` : `${repo.split('/')[1]}: no map yet`}
                    </h2>
                    <p
                      className={`mt-0.5 text-meta ${t?.state === 'failed' ? 'text-wait-text' : busy(t) ? 'text-run-text' : 'text-fg-3'}`}
                    >
                      {t?.state === 'running'
                        ? `${making ? 'Making its map' : 'Setting its Storybook up'}${t.machine ? ` on ${t.machine}` : ''}…`
                        : t?.state === 'queued'
                          ? 'Waiting for a machine with its checkout'
                          : t?.state === 'failed'
                            ? `It didn't finish: ${t.error ?? 'it failed'}`
                            : mapped
                              ? `${screens.length} screens in ${new Set(screens.map((x) => x.domain)).size} domains, ${parts.length} components · ${new Date(set!.at).toLocaleString()}`
                              : set
                                ? `${parts.length} components in stories, ${new Date(set.at).toLocaleString()}`
                                : null}
                    </p>
                  </div>
                  <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
                    <TalkButton
                      narrow={narrow}
                      open={talkOpen}
                      onClick={() => (narrow ? setSheet(true) : setTalk(true))}
                      tip="Talk to the agent that set it up"
                    />
                    {t?.prUrl && (
                      <a
                        href={t.prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-ghost btn-sm inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="size-3.5" />
                        Open the PR
                      </a>
                    )}
                    {busy(t) ? (
                      <Btn variant="outline" size="sm" icon={Square} act={stop}>
                        Stop
                      </Btn>
                    ) : (
                      mapped && (
                        <Btn variant="outline" size="sm" icon={Wand} act={redraw}>
                          Redraw the map
                        </Btn>
                      )
                    )}
                  </div>
                </div>
              </header>
            )}
            {onMap ? (
              <Blueprint
                pr={baselineKey(repo)}
                set={set!}
                screens={screens}
                parts={parts}
                numbers={numbers}
                onStates={goComponents}
                fill
              />
            ) : (
              <MapOnboarding
                name={repo.split('/')[1]}
                has={set ? parts.length : 0}
                task={t}
                said={said}
                start={set ? makeMap : setUp}
                onComponents={set ? goComponents : undefined}
              />
            )}
          </div>
        </div>
      </div>
      {(showTalk || narrow) && (
        <Conversation
          talk={talkTo}
          id={baselineKey(repo)}
          feed={feed}
          live={busy(t)}
          say={nx ? undefined : say}
          toast={toast}
        />
      )}
    </div>
  )
}

/**
 * No map yet: what the blueprint is, drawn small, and the one thing to do. With stories already there (`has`), only
 * the map is left to make; while it is being made, the steps, and the agent's last words.
 */
export function MapOnboarding({
  name,
  has,
  task,
  said,
  start,
  onComponents,
}: {
  name: string
  has: number
  task?: VisualsTask & { board?: boolean }
  said?: string
  start: Act
  onComponents?: () => void
}) {
  const working = busy(task),
    failed = task?.state === 'failed'
  // a picture of it: three domains, their steps, one component lit across them
  const ROWS = [
    [
      [18, 30, 20, 30],
      [44, 30, 20, 30],
      [70, 30, 20, 30],
    ],
    [
      [18, 22, 30, 50],
      [56, 22, 34, 22],
    ],
    [
      [18, 26, 44, 20],
      [18, 54, 20, 22],
      [70, 26, 20, 48],
    ],
  ]
  const LIT = new Set(['0:1', '1:1', '2:1', '0:2'])
  const steps = [
    {
      done: has > 0,
      text: has > 0 ? `Storybook and stories: ${has} components` : 'Storybook, with every component in stories',
      now: working && !has,
    },
    { done: false, text: 'The screens, as a storyline: each domain, step by step', now: working && has > 0 },
    { done: false, text: 'The Storybook built in, so the screens are the pages themselves' },
    { done: false, text: 'Every component found on every screen' },
  ]
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-4 py-10 text-center">
      <div
        aria-hidden
        className="w-full max-w-md rounded-panel p-4 ring-1 ring-line"
        style={{
          backgroundImage:
            'linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <div className="space-y-2.5">
          {ROWS.map((row, r) => (
            <div key={r} className="flex items-center gap-2.5">
              <span className="h-1.5 w-10 shrink-0 rounded-full bg-fill-strong" />
              {[0, 1, 2].map((c) => (
                <span
                  key={c}
                  className={`relative aspect-16/10 flex-1 overflow-hidden rounded-ctl bg-surface-1 shadow-e1 ring-1 ring-line ${working ? 'animate-pulse' : ''}`}
                  style={{ animationDelay: `${(r * 3 + c) * 120}ms` }}
                >
                  {row.map(([x, y, w, h], i) => (
                    <span
                      key={i}
                      className={`absolute rounded-[2px] ${LIT.has(`${r}:${i}`) && c !== 2 - r ? 'bg-accent/70 ring-1 ring-accent' : 'bg-fill-strong'}`}
                      style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
                    />
                  ))}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <h2 className="mt-7 text-display font-semibold tracking-tight text-fg-1">
        {working ? `Drawing the map of ${name}` : `A map of ${name}`}
      </h2>
      <p className="mt-2 max-w-lg text-body text-fg-3">
        Every screen of the app on one board, small and live: a row for each domain, a column for each step and
        variation. Point at a component and it lights up wherever it is used.
      </p>

      <ol className="mt-6 w-full max-w-md space-y-2 text-left">
        {steps.map((x, i) => (
          <li key={i} className="flex items-center gap-2.5 text-small">
            <span
              className={`flex size-5 shrink-0 items-center justify-center rounded-full text-micro font-semibold ${x.done ? 'bg-ok/15 text-ok-text' : x.now ? 'bg-accent/15 text-accent-text' : 'bg-fill text-fg-3'}`}
            >
              {x.done ? <Check className="size-3" strokeWidth={3} /> : x.now ? <Spinner size="xs" /> : i + 1}
            </span>
            <span className={x.done ? 'text-fg-3' : x.now ? 'font-medium text-fg-1' : 'text-fg-2'}>{x.text}</span>
          </li>
        ))}
      </ol>

      {working ? (
        <div className="mt-7 w-full max-w-md space-y-3">
          {said && (
            <p className="line-clamp-3 rounded-card bg-fill/60 px-3.5 py-2.5 text-left text-small text-fg-2 ring-1 ring-line">
              {said}
            </p>
          )}
          {task?.state !== 'queued' && (
            <p className="text-meta text-fg-3">You can leave this page: the map shows here when it is done.</p>
          )}
        </div>
      ) : (
        <div className="mt-7 space-y-3">
          <Btn variant="primary" size="lg" icon={LayoutGrid} act={start} className="gap-2">
            {has ? (failed ? 'Try again' : 'Make the map') : 'Set up Storybook and make the map'}
          </Btn>
          <p className="max-w-md text-meta text-fg-4">
            {has
              ? 'The agent that set the Storybook up goes on: it adds the screens and their components, as commits on its pull request.'
              : 'One agent run, one pull request: Storybook in layers, every component in stories, the design docs, then the map.'}
          </p>
          {onComponents && (
            <Btn
              variant="bare"
              onClick={onComponents}
              className="text-meta font-medium text-accent-text hover:underline"
            >
              See its {has} components' stories
            </Btn>
          )}
        </div>
      )}
    </div>
  )
}
