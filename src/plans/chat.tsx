import { ArrowUp, Send, Sparkles } from 'lucide-react'
import { Swap } from '../design/Swap.tsx'
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { Gap } from '../../server/planOps.ts'
import type { Plan } from '../../server/plans.ts'
import type { Activity } from '../../server/runner.ts'
import type { Act } from '../act.ts'
import { ActivityFeed } from '../components/ActivityFeed.tsx'
import { GithubSignIn } from '../components/MachinesSettings.tsx'
import { Btn, Button, Why } from '../design/Button.tsx'
import { designNow, sendKey } from '../lib.ts'
import { useBasic } from '../level.ts'
import { TabBar } from '../design/TabBar.tsx'
import { Bar } from '../next/kit/Page.tsx'
import { areaOf } from '../planLook.tsx'
import { Pick } from '../ui/Pick.tsx'
import { TurnChanges } from './history.tsx'
import { Part, Row } from './panel.tsx'
import { Ties } from './ties.tsx'
import type { Stage } from './bar.tsx'
import type { Toast } from './shared.tsx'
import { answersText } from '../answersSaid.ts'
import { draftOf, setDraft } from '../draft.ts'
import { useMine } from '../mine.ts'
import { planKey, picksOf } from './dock.ts'

/** The brief as you wrote it, as a card: its paragraphs spaced, six lines of it until you ask for all. */
function Brief({ text }: { text?: string }) {
  const [all, setAll] = useState(false)
  const paras = (text ?? '')
    .split(/\n\s*\n|\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  const more = (paras.length > 1 || (paras[0]?.length ?? 0) > 260) && (
    <Button variant="ghost" size="sm" onClick={() => setAll(!all)} className="!text-accent-text">
      <Swap on={all} alt="Show less">
        Show all
      </Swap>
    </Button>
  )
  // the new design: the first part of the panel, its Show all at the label's end
  if (designNow() === 'next')
    return (
      <Part first name="Brief" aside={more}>
        {!paras.length ? (
          <p className="text-small text-fg-3">No brief yet: tell it in the chat what the project is for.</p>
        ) : (
          <div className="space-y-2 text-small leading-relaxed text-fg-2">
            {(all ? paras : paras.slice(0, 1)).map((x, i) => (
              <p key={i} className={all ? '' : 'line-clamp-6'}>
                {x.replace(/^#+\s*/, '')}
              </p>
            ))}
          </div>
        )}
      </Part>
    )
  return (
    <section className="card px-3.5 py-3">
      <p className="label mb-1.5 text-fg-4">Brief</p>
      {!paras.length ? (
        <p className="text-small text-fg-3">No brief yet: tell it below what the project is for.</p>
      ) : (
        <>
          {/* folded: the first paragraph, six lines at most (a clamp across several paragraphs isn't reliable) */}
          <div className="space-y-2 text-small leading-relaxed text-fg-2">
            {(all ? paras : paras.slice(0, 1)).map((x, i) => (
              <p key={i} className={all ? '' : 'line-clamp-6'}>
                {x}
              </p>
            ))}
          </div>
          {(paras.length > 1 || paras[0].length > 260) && (
            <Button
              variant="bare"
              onClick={() => setAll(!all)}
              className="mt-1.5 text-meta font-medium text-accent-text hover:underline"
            >
              <Swap on={all} alt="Show less">
                Show all
              </Swap>
            </Button>
          )}
        </>
      )}
    </section>
  )
}

/** The lane's tabs: the conversation, the planner's questions, the brief; and, where the plan has no room beside it, the plan. */
export type Tab = 'chat' | 'asks' | 'brief' | 'plan'

// --- the chat: the planning partner, its questions as cards and what to do next one click away ------------------------
export function Chat({
  p,
  toast,
  say,
  stage,
  settings,
  onSelect,
  onReplay,
  angles,
  onExplore,
  calm,
  narrow,
  views,
  viewValue,
  onView,
  tab: shownTab,
  onTab,
  shown = true,
  picks: liftedPicks,
  onPicks,
  planPane,
  aside,
  top,
}: {
  /** the new design: at the end of the tabs' row (a fixed row: what comes and goes here moves nothing) */
  aside?: ReactNode
  /** the new design: the first thing of the Brief tab (the project's new vision, once the planner wrote one) */
  top?: ReactNode
  /** the new design: the answers picked, kept by the page (they are the dock box's attachment: sent with your words) */
  picks?: Record<number, number>
  onPicks?: Dispatch<SetStateAction<Record<number, number>>>
  /** the new design, where the plan is no room beside the conversation: the plan as a tab of it (this is its body) */
  planPane?: ReactNode
  /** false while it is kept hidden (the sheet shut): its tabs measure again when it shows */ shown?: boolean
  /** the new design, where the board is a tab of this row: its views (Board, Tickets…) take the place of the one Board tab; `viewValue` marks the open one */
  views?: { id: string; label: string }[]
  viewValue?: string
  onView?: (id: string) => void
  /** the new design: the open tab is kept by the page */ tab?: Tab
  onTab?: (t: Tab) => void
  calm?: boolean
  /** the new design: the panel is a sheet (under 820 or so): per-item controls stay in view */ narrow?: boolean
  p: Plan
  toast: Toast
  say: Act<[string], Plan>
  stage?: Stage
  settings: ReactNode
  onSelect?: (id: string) => void
  onReplay?: (from: number) => void
  angles?: Gap[]
  onExplore?: (g: Gap) => void
}) {
  const [text, setText] = useState('')
  const [ownPicks, setOwnPicks] = useState<Record<number, number>>({})
  const picks = liftedPicks ?? ownPicks,
    setPicks = onPicks ?? setOwnPicks
  const nx = designNow() === 'next'
  const basic = useBasic()
  const [ownTab, setOwnTab] = useState<Tab>()
  const tab = onTab ? shownTab : ownTab,
    setTab = onTab ?? setOwnTab
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // pinned to the newest line, also as replies render and grow; scrolling up unpins, back down pins again
  const inner = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroll.current,
      c = inner.current
    if (!el || !c) return
    let stick = true
    const on = () => {
      stick = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    }
    const ro = new ResizeObserver(() => {
      if (stick) el.scrollTop = el.scrollHeight
    })
    el.addEventListener('scroll', on, { passive: true })
    ro.observe(c)
    return () => {
      el.removeEventListener('scroll', on)
      ro.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, 200)}px`
  }, [text])
  // no answer starts chosen: its pick is only marked, and one click takes them all. Before, every steer you typed
  // went out with its picks as your answers (kept by the page where it lifted them)
  useEffect(() => {
    if (!onPicks) setPicks({})
  }, [p.asks]) // eslint-disable-line react-hooks/exhaustive-deps
  // the words go through the plan's one `say` write; the box is cleared only once it went through
  const send = async (words: string) => {
    if (!words.trim() || p.busy) return
    if (await say.run(words)) {
      setText('')
      setPicks({})
      if (nx) setDraft(planKey(p.id), '') // (the dock's box held the notes)
    }
  }
  const asks = p.busy ? [] : (p.asks ?? [])
  const gaps = p.busy ? [] : (p.gaps ?? [])
  // a quick answer (server/plans.ts quickAsk) says what it is: the small model, the planner not started
  const quickAt = new Set(p.messages.filter((m) => m.quick && m.who === 'agent').map((m) => m.at))
  const quickNote = (a: Activity) =>
    a.kind === 'text' &&
    quickAt.has(a.at) && <p className="px-4 pb-1 text-micro text-fg-4">Quick answer · the draft is untouched</p>
  const said: Activity[] = [
    ...p.messages.map((m): Activity =>
      m.who === 'you'
        ? { at: m.at, kind: 'you', text: m.text }
        : { at: m.at, kind: 'text', text: m.text || 'Changed the board.', turn: m.turn },
    ),
    ...(p.busy && p.live ? [{ at: p.at, kind: 'text' as const, text: p.live }] : []),
  ]
  // your words still on their way (sent from the dock's box) show at the end at once, as on a pull request's page
  const feed = useMine(planKey(p.id), said)
  const answers = asks.flatMap((a, i) => (picks[i] !== undefined ? [{ q: a.q, a: a.options[picks[i]] }] : []))
  // the answers as one message, each question with its pick, then what you added (the feed shows them as a list)
  const answer = () => send(answersText(answers, nx ? draftOf(planKey(p.id)) : text))
  // the new design: each question a part of the panel, its choices under it, and the answer on the last line, its
  // count at the start and the button at the end
  const questionsNx = asks.length > 0 && (
    <div className="-mx-4">
      {asks.map((a, i) => (
        <Part
          key={i}
          first={i === 0}
          name={asks.length === 1 ? 'A question' : `Question ${i + 1} of ${asks.length}`}
          aside={picks[i] !== undefined && <span className="text-ok-text">Answered</span>}
        >
          <p className="mb-2 text-small font-medium text-fg-1">{a.q}</p>
          <Pick
            wrap
            ink
            label={a.q}
            value={picks[i]}
            onChange={(j) => setPicks((x) => ({ ...x, [i]: j }))}
            options={a.options.map((o, j) => ({
              value: j,
              label: (
                <>
                  {o}
                  {a.pick === j && <span className="ml-1 text-micro opacity-70">its pick</span>}
                </>
              ),
            }))}
          />
        </Part>
      ))}
      <div className="border-t border-line px-4 pt-3">
        <Row label={`${answers.length} of ${asks.length} answered`}>
          {answers.length < asks.length && asks.some((x) => x.pick !== undefined) && (
            <Button variant="ghost" size="sm" onClick={() => setPicks((x) => ({ ...picksOf(asks), ...x }))}>
              Take its picks
            </Button>
          )}
          <Btn
            variant={calm ? 'outline' : 'primary'}
            size="sm"
            icon={Send}
            act={say}
            why="none"
            onClick={() => void answer()}
            disabled={!answers.length}
          >
            Answer{answers.length > 1 ? ` all ${answers.length}` : ''}
          </Btn>
        </Row>
        {/* (the same answers go with the words in the dock's box: Enter there sends both) */}
        <Why>{say.error}</Why>
      </div>
    </div>
  )
  const questions = asks.length > 0 && (
    <div className={nx ? 'space-y-3 py-1' : 'space-y-2.5 rounded-card bg-surface-1 p-3 shadow-e1 ring-1 ring-line'}>
      <p className="label text-fg-3">{asks.length === 1 ? 'A question' : `${asks.length} questions`}</p>
      {asks.map((a, i) => (
        <div key={i} className="space-y-1.5">
          <p className="text-small font-medium text-fg-1">{a.q}</p>
          <Pick
            wrap
            ink
            label={a.q}
            value={picks[i]}
            onChange={(j) => setPicks((x) => ({ ...x, [i]: j }))}
            options={a.options.map((o, j) => ({
              value: j,
              label: (
                <>
                  {o}
                  {a.pick === j && <span className="ml-1 text-micro opacity-70">its pick</span>}
                </>
              ),
            }))}
          />
        </div>
      ))}
      <Btn
        variant={calm ? 'outline' : 'primary'}
        icon={Send}
        act={say}
        why="none"
        onClick={() => void answer()}
        disabled={!answers.length}
      >
        Answer{answers.length > 1 ? ` all ${answers.length}` : ''}
      </Btn>
    </div>
  )
  // what to do next: the agent's suggestions, else the step the plan is at
  // (creating in Linear is the header's button, not something to ask the agent)
  const suggest = p.busy
    ? []
    : p.suggest?.filter((x) => !/linear/i.test(x)).length
      ? p.suggest.filter((x) => !/linear/i.test(x))
      : stage?.ask
        ? [stage.ask]
        : p.nodes.length
          ? [
              'Find the riskiest assumption',
              'Add acceptance criteria where they are missing',
              'Order the tickets by value',
            ]
          : ['Break this down']
  const placeholder = asks.length
    ? 'Anything to add to your answers (optional)…'
    : stage?.id === 'brief'
      ? 'Tell it about the project: the problem, who has it, the deadline…'
      : stage?.id === 'shape'
        ? 'Ask it to shape the plan, or say how you see the parts…'
        : stage?.id === 'slice'
          ? 'Ask for tickets, or how small they should be…'
          : stage?.id === 'fit'
            ? 'Ask it to fit the time, cut scope, or order by value…'
            : 'Ask for changes: split an epic, add a milestone, move something first…'
  // wide (xl): the conversation in the middle, the agent's notes on its left (the brief, the angles not explored yet),
  // what to do on its right (its questions, the next steps); narrower, all of it in the one column, as before
  // the angles not explored yet: the board's (with the obligations its profile adds), else the planner's own
  const notes = p.busy ? [] : (angles ?? gaps)
  const gapsList = notes.length > 0 && (
    <div className="space-y-1.5">
      <p className="label text-fg-4">Not explored yet</p>
      {notes.map((g) => {
        const ar = areaOf(g),
          I = ar.icon
        return (
          <Button
            variant="bare"
            key={g.id}
            onClick={() => onExplore?.(g)}
            disabled={p.busy}
            className="group/gap flex w-full items-start gap-2 rounded-ctl px-2 py-1.5 text-left text-small text-fg-2 transition-colors hover:bg-hover hover:text-fg-1 disabled:opacity-50"
          >
            <I className="mt-0.5 size-3.5 shrink-0" style={{ color: `oklch(0.7 0.13 ${ar.hue})` }} />
            <span className="min-w-0 flex-1">
              <span className="block">{g.title}</span>
              <span className="block text-meta text-fg-3">{g.why}</span>
            </span>
            <span className="shrink-0 text-meta font-medium text-accent-text opacity-0 transition-opacity group-hover/gap:opacity-100">
              Take it on
            </span>
          </Button>
        )
      })}
    </div>
  )
  const view: Tab = tab === 'plan' && !planPane ? 'chat' : (tab ?? (asks.length ? 'asks' : planPane ? 'plan' : 'chat'))
  const composer = (
    <div className="flex items-end gap-2 rounded-card bg-surface-1 p-2 shadow-e1 ring-1 ring-line focus-within:ring-accent/40">
      <textarea
        ref={box}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={1}
        placeholder={
          nx ? (view === 'asks' ? 'Anything to add to your answers (optional)…' : 'Message the planner…') : placeholder
        }
        onKeyDown={(e) => {
          if (sendKey(e)) {
            e.preventDefault()
            if (asks.length) void answer()
            else void send(text)
          }
        }}
        className="max-h-50 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-body outline-none placeholder:text-fg-4"
      />
      <Btn
        variant="bare"
        icon={ArrowUp}
        iconClass="size-4"
        label="Send"
        act={say}
        why="none"
        busy={p.busy || say.pending}
        onClick={() => void (asks.length ? answer() : send(text))}
        disabled={(!text.trim() && !answers.length) || p.busy}
        className={`flex size-9 shrink-0 items-center justify-center rounded-ctl disabled:opacity-40 ${calm ? 'bg-fill-strong text-fg-1' : 'bg-accent text-on-accent'}`}
      />
    </div>
  )
  if (nx)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {settings}
        <Bar end={aside}>
          <TabBar
            key={String(shown)}
            label="What the panel shows"
            value={view === 'plan' && views ? (viewValue ?? 'board') : view}
            onChange={(id) => (views?.some((v) => v.id === id) ? onView?.(id) : setTab(id as Tab))}
            tabs={[
              ...(planPane ? (views ?? [{ id: 'plan' as const, label: 'Board' }]) : []),
              { id: 'chat', label: 'Chat' },
              // (counted from what the plan holds, not what shows: the tabs do not change their widths while the planner works)
              {
                id: 'asks',
                label: 'Questions',
                count: p.asks?.length,
                tone: p.asks?.length ? ('wait' as const) : undefined,
              },
              { id: 'brief', label: 'Brief' },
            ]}
          />
        </Bar>
        {view === 'plan' && planPane}
        <div ref={scroll} hidden={view === 'plan'} className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <div ref={inner} className="plan-feed">
            {view === 'chat' && (
              <>
                {feed.length > 0 ? (
                  <ActivityFeed
                    feed={feed}
                    live={!!p.busy}
                    still
                    toast={toast}
                    pin={false}
                    after={(a) =>
                      a.turn ? (
                        <TurnChanges id={p.id} turn={a.turn} onSelect={onSelect} onReplay={onReplay} narrow={narrow} />
                      ) : (
                        quickNote(a)
                      )
                    }
                  />
                ) : (
                  <p className="state-line">Nothing said yet</p>
                )}
                {p.error && (
                  <div className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text">
                    <span className="min-w-0 flex-1">{p.error}</span>
                    {/"project" permission/.test(p.error) && (
                      <GithubSignIn
                        onDone={(m, bad) => toast(bad ? m : `${m}. Now Add to a GitHub project`, bad ? 'error' : 'ok')}
                      />
                    )}
                  </div>
                )}
              </>
            )}
            {view === 'asks' && (
              <div className="px-pane-pad pb-3">
                {asks.length > 0 ? (
                  nx ? (
                    questionsNx
                  ) : (
                    questions
                  )
                ) : (
                  <div className="space-y-1.5 pt-1">
                    <p className="px-1 text-small text-fg-3">
                      {p.busy
                        ? 'It is working: questions come when it has them.'
                        : 'No questions open. What to do next:'}
                    </p>
                    {suggest.map((x) => (
                      <Button
                        variant="ghost"
                        key={x}
                        onClick={() => void send(x)}
                        disabled={p.busy}
                        className="flex w-full !items-start !justify-start gap-2 !px-2 !py-1.5 text-left text-small text-fg-2 hover:text-fg-1"
                      >
                        <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent-text" />
                        <span className="min-w-0 whitespace-normal">{x}</span>
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {view === 'brief' && nx && (
              <div className="pb-3">
                {top}
                <Brief text={p.brief || p.project?.vision} />
                {!basic && <Ties p={p} />}
                {notes.length > 0 && (
                  <Part name="Not explored yet" aside={notes.length}>
                    <div className="-mx-2">
                      {notes.map((g) => {
                        const ar = areaOf(g),
                          I = ar.icon
                        return (
                          <Button
                            variant="ghost"
                            key={g.id}
                            onClick={() => onExplore?.(g)}
                            disabled={p.busy}
                            className="flex h-auto w-full !items-stretch !justify-start !px-2 !py-1 text-left font-normal"
                          >
                            <span className="min-w-0 flex-1">
                              <Row
                                lead={
                                  <I className="size-3.5 shrink-0" style={{ color: `oklch(0.7 0.13 ${ar.hue})` }} />
                                }
                                label={<span className="whitespace-normal text-fg-1">{g.title}</span>}
                                under={
                                  <span className="line-clamp-2 whitespace-normal">
                                    <span className="text-fg-4">{ar.label} · </span>
                                    {g.why}
                                  </span>
                                }
                              />
                            </span>
                          </Button>
                        )
                      })}
                    </div>
                  </Part>
                )}
              </div>
            )}
            {view === 'brief' && !nx && (
              <div className="space-y-4 px-4 pb-3">
                <Brief text={p.brief || p.project?.vision} />
                <Ties p={p} />
                {gapsList}
              </div>
            )}
          </div>
        </div>
        {/* (no box of its own: the words are written in the dock, under the whole page; a failed send shows there) */}
      </div>
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {settings}
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="The agent's notes"
          className="hidden w-[clamp(220px,24%,360px)] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line px-4 py-3 xl:flex"
        >
          <Brief text={p.brief || p.project?.vision} />
          <Ties p={p} />
          {gapsList}
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto">
            <div ref={inner} className="px-[max(0px,calc((100%-860px)/2))]">
              <div className="flex flex-col gap-4 px-4 pt-4 xl:hidden">
                <Brief text={p.brief || p.project?.vision} />
              </div>
              {/* the conversation, as the Dev chat shows a run's: your words, its replies, each reply's changes to the map
            (straight in the scroller: the feed keeps itself pinned to the newest line) */}
              {feed.length > 0 && (
                <ActivityFeed
                  feed={feed}
                  live={!!p.busy}
                  toast={toast}
                  pin={false}
                  after={(a) =>
                    a.turn ? (
                      <TurnChanges id={p.id} turn={a.turn} onSelect={onSelect} onReplay={onReplay} />
                    ) : (
                      quickNote(a)
                    )
                  }
                />
              )}
              <div className="flex flex-col gap-4 px-4 pb-4">
                {p.error && (
                  <div className="flex flex-wrap items-center gap-2 rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text">
                    <span className="min-w-0 flex-1">{p.error}</span>
                    {/* GitHub refused for want of its project permission: sign in again right here, the new sign-in asks for it */}
                    {/"project" permission/.test(p.error) && (
                      <GithubSignIn
                        onDone={(m, bad) => toast(bad ? m : `${m}. Now Add to a GitHub project`, bad ? 'error' : 'ok')}
                      />
                    )}
                  </div>
                )}
                <div className="xl:hidden">{questions}</div>
              </div>
            </div>
          </div>
          <div className="mx-auto w-full max-w-215 space-y-2 px-3 pb-3 pt-1">
            <div className="xl:hidden">
              {suggest.length > 0 && !asks.length && (
                <div className="flex flex-wrap gap-1.5" aria-label="What to do next">
                  {suggest.map((x) => (
                    <Button
                      variant="bare"
                      key={x}
                      onClick={() => void send(x)}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-ctl bg-surface-1 px-3 py-1.5 text-left text-small text-fg-2 shadow-e1 transition-colors hover:text-fg-1"
                    >
                      <Sparkles className="size-3.5 shrink-0 text-accent-text" />
                      <span className="truncate">{x}</span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
            {composer}
            <Why className="px-2">{say.error}</Why>
          </div>
        </div>
        <aside
          aria-label="What to do"
          className={`hidden w-[clamp(240px,26%,380px)] shrink-0 flex-col gap-4 overflow-y-auto px-4 py-3 xl:flex ${asks.length || suggest.length || !p.busy ? 'border-l border-line' : ''}`}
        >
          {questions}
          {suggest.length > 0 && !asks.length && (
            <div className="space-y-1.5" aria-label="What to do next">
              <p className="label text-fg-4">What to do next</p>
              {suggest.map((x) => (
                <Button
                  variant="bare"
                  key={x}
                  onClick={() => void send(x)}
                  disabled={p.busy}
                  className="flex w-full items-start gap-2 rounded-ctl bg-surface-1 px-3 py-2 text-left text-small text-fg-2 shadow-e1 transition-colors hover:text-fg-1 disabled:opacity-50"
                >
                  <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent-text" />
                  <span>{x}</span>
                </Button>
              ))}
            </div>
          )}
          {!asks.length && !suggest.length && !p.busy && (
            <p className="text-small text-fg-3">Nothing waits on you here.</p>
          )}
        </aside>
      </div>
    </div>
  )
}
