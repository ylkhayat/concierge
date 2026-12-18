// The PR page in the next design: everything the current one knows and can do (usePrThread), said once. One status
// chip and one sentence in the header, one action chosen by the flow's next step, the rest behind "more"; the
// conversation in the page's one scroll, the box on the floor.
import {
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileText,
  FileDiff,
  GitPullRequest,
  History,
  Layers,
  ListChecks,
  MessagesSquare,
  Play,
  Reply,
  RotateCcw,
  Rows3,
  Send,
  Shapes,
  Split,
  SquareKanban,
  SquareTerminal,
  Upload,
  Wand,
  type LucideIcon,
} from 'lucide-react'
import {
  Children,
  cloneElement,
  isValidElement,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { Overlay } from '../../../server/explain.ts'
import type { Now, OfferedStep } from '../../../server/contract.ts'
import type { FlowAction } from '../../../server/flow.ts'
import type { Act } from '../../act.ts'
import { useAct } from '../../act.ts'
import { Check as CheckPane, useCheck } from './Check.tsx'
import { useArm } from '../../arm.tsx'
import { ActivityFeed, FeedMode } from '../../components/ActivityFeed.tsx'
import { LinkedPills } from '../../components/Linked.tsx'
import { Md } from '../../components/Md.tsx'
import { missingTitle } from '../../components/Missing.tsx'
import { movesUnder, useNext } from '../../components/Moves.tsx'
import { usePublish } from '../../components/PublishSwitch.tsx'
import { NextPanel } from './Next.tsx'
import { pathOf } from './path.ts'
import { NextSteps } from '../../components/NextSteps.tsx'
import { Description, People, stackItems, Turns, usePrThread, type PrThreadProps } from '../../components/PrDetail.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Btn, Button, Why } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import { Spinner } from '../../design/Spinner.tsx'
import { Tip } from '../../design/Tip.tsx'
import { appendDraft } from '../../draft.ts'
import { useHeld } from '../../held.ts'
import { adv, useBasic } from '../../level.ts'
import { api, enc, param, setParam, useFeedLoading, useWholeTicket } from '../../lib.ts'
import { useMine } from '../../mine.ts'
import { asksOf } from '../../now.ts'
import { explainPath, keepSame, refresh, useApi } from '../../query.ts'
import { cardOf, type Intent, type Understanding } from '../../../server/card.ts'
import type { CardView } from '../../../server/discussions.ts'
import type { Domain } from '../../../server/domain.ts'
import { COST } from '../../thread/cards.ts'
import { mapNodes, mapOf, type Lens } from './mindmap.ts'
import { useRole, type Role } from '../../role.ts'
import {
  sayTo,
  useDiscussions,
  useWork,
  useWorkFeed,
  withTurns,
  WorkStrip,
  type Discussions,
  type View,
} from '../../thread/Discussion.tsx'
import { nowOf } from '../../thread/Dock.tsx'
import { DomainView } from '../../thread/DomainView.tsx'
import { TITLE } from '../../thread/PrThread.tsx'
import { useStackNext } from '../../thread/StackNext.tsx'
import { useLaneActions } from '../../thread/Vitals.tsx'
import { queuedText } from '../../time.ts'
import { useToolCommands, type Command } from '../../ui/Slash.tsx'
import { groups } from './menu.ts'
import { Tabs } from '../../components/Tabs.tsx'
import { cardMark, Details, named, StackList, SubView, usePin, useSend, useVia } from './parts.tsx'
import { PicturePeek, Vitals, type Fact, type Minute } from './Picture.tsx'
import { behindText } from './conflictText.ts'
import { Board, boardFocus, boardKeys, boardNodes, boardShow } from './Board.tsx'
import type { Known } from './board.ts'
import { type WNode } from './whiteboard.ts'
import { concernsOf, progressOf, settled } from './feedback.ts'
import { modeOf } from './chatModes.ts'
import { placeOf, type Slide } from './slides.ts'
import { ExplainMap } from './ExplainMap.tsx'
import { hasAsked, shouldStart } from './explainMap.ts'
import { Meta, nameOfChip, textOf, type MetaItem } from './Meta.tsx'
import { PostDialog, recommended } from './Post.tsx'
import { askOf, chipOf, ciRed, ciSay, ciText, ledgerLabel, plainAsk, sayOf, sayText } from './state.ts'
import { answerBox, goToChapter, useFrame, WorkLayout, type Mark, type PaneDef } from './WorkLayout.tsx'

const ExplainSlide = lazy(() => import('./ExplainSlide.tsx')) // (the map, the tour and what draws them: read when the slide is first opened)

// the panes that hang over the page: Explain, the stack, the domain (not a developer's), and what opens from the menu or
// the picture with a way back (the description, the ticket it ships; from Explain: how it changed direction)
type Pane = 'stack' | 'check' | 'domain' | 'description' | 'ticket' | 'turns'
const PANES: Pane[] = ['stack', 'check', 'domain', 'description', 'ticket', 'turns']
type Place = { slide: Slide; pane?: Pane }
// the slide carries over to the next PR, per role (each role keeps its place), and sits in the URL (`pane`; an old `tab` link too)
const last: Partial<Record<Role, Place>> = {}
const paramOf = (p: Place) => p.pane ?? (p.slide === 'board' ? 'board' : p.slide === 'explain' ? 'explain' : null)
let lastWhole = false
const out = (url: string) => {
  window.open(url, '_blank', 'noreferrer')
}
type Row = Extract<MenuItem, { id: string }>
type AnyButton = ReactElement<{ act?: Act; armed?: boolean; children?: ReactNode }>

/** A card's structured view: as its agent wrote it, else made from its fields (Pair.tsx reads them the same way). */
const viewOf = <T extends Intent | Understanding>(c?: CardView): T | undefined =>
  c?.brief ? ((c.brief.view ?? cardOf(c.topic, c.brief)) as T) : undefined

export function NextPrThread(given: PrThreadProps) {
  const props = { ...given, ticket: useWholeTicket(given.ticket) } // the ticket's whole description: the board carries its start
  const openTab = useRef<(t: 'explain') => void>(undefined) // the hook's chips open the Explain slide
  // what is happening and what comes next, read once for the page: kept under the PR alone, never under its last run's end
  const nextUrl = `/prs/${enc(given.pr.id)}/next`
  const nextQ = useNext(nextUrl)
  const said = nextQ.data?.now?.line ? nextQ.data.now : undefined
  const x = usePrThread({ ...props, openPane: (t) => openTab.current?.(t), said })
  const basic = useBasic()
  const {
    pr,
    toast,
    prs,
    onBack,
    job,
    busy,
    next,
    asks,
    act,
    url,
    resumeCmd,
    critDown,
    restartCrit,
    fixThreads,
    smartRebase,
    below,
    markRead,
    runFinalize,
    doNext,
    chips,
    flow,
    BIG,
    submit,
    setSubmit,
  } = x
  const feed = useMine(`pr:${pr.id}`, x.feed) // with your words still on their way: shown the moment you send them
  const feedLoading = useFeedLoading(pr.id)
  const held = useHeld()[pr.repo] // no machine can work on its application now: read only
  const role = useRole()
  const [frame, size] = useFrame()
  const wide = size === 'wide',
    narrow = size === 'narrow'

  const stack = pr.stack && pr.stack.length > 1 ? pr.stack : undefined
  const stackTarget = stack && `stack:${stack[0].repo}#${stack[0].number}`
  // every next step the stack's agents wait on, answered at once (two or more of its PRs waiting)
  const { card: stackNext, covers } = useStackNext({ stack: stack ?? [], prs, toast })

  const [place, setPlaceState] = useState<Place>(() => {
    const v = param('pane') ?? param('tab')
    return v ? placeOf(v, PANES, true) : (last[role] ?? { slide: 'activity' })
  })
  const setPlace = (p: Place) => {
    last[role] = p
    setPlaceState(p)
    setParam('pane', paramOf(p))
    setParam('tab', null)
  }
  const setSlide = (s: Slide) => setPlace({ slide: s })
  // a pane opens over the slide you are on, and closing it leaves you there
  const setPane = (s?: Pane) => setPlace({ slide: place.slide, pane: s })
  const setOpen = (s: Pane) => setPane(s)
  // another role: back where that role was
  const was = useRef(role)
  useEffect(() => {
    if (was.current !== role) {
      was.current = role
      const p = last[role] ?? { slide: 'activity' as const }
      setPlaceState(p)
      setParam('pane', paramOf(p))
    }
  }, [role])
  openTab.current = () => setSlide('explain')
  // a pane this PR or this role doesn't have: none
  const has = (p?: Pane) =>
    p === 'domain'
      ? role !== 'developer'
      : p === 'stack'
        ? !!stack
        : p === 'ticket'
          ? !!props.ticket
          : p === 'turns'
            ? !basic
            : true
  const slide = place.slide,
    pane = has(place.pane) ? place.pane : undefined

  // a PR in a stack can talk about itself or the whole stack: one decision, mapped to each PR
  const [wholeState, setWhole] = useState(() => lastWhole)
  const whole = !!stack && wholeState && !basic
  const work = useWork(`pr:${pr.id}`)
  const prTalks = useDiscussions(`pr:${pr.id}`),
    stackTalks = useDiscussions(stackTarget)
  const target = whole ? stackTarget! : `pr:${pr.id}`
  const talks = whole ? stackTalks : prTalks
  const send = useSend()
  // a steer for one PR of the stack goes to that PR's own agent
  const steerPr = (n: number, text: string) => {
    const p = prs.find((y) => y.repo === pr.repo && y.number === n)
    if (!p) return Promise.reject(new Error(`#${n} isn't tracked here: open it on GitHub to ask its author`))
    const working = p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
    return send(`/prs/${enc(p.id)}/${working ? 'steer' : 'reply'}`, { text })
  }
  // a view the discussion points to: Explain opens on it (Explain reads its view as it opens)
  const [explainKey, setExplainKey] = useState(0)
  const openView = (v: View) => {
    setParam('view', v === 'tour' ? null : v)
    setExplainKey((k) => k + 1)
    setSlide('explain')
  }
  // one way in, whatever it is doing: a running agent reads your words between steps, a queued one when it starts
  const steerMain = (text: string) => send(`/prs/${enc(pr.id)}/reply`, { text })
  const lane = useLaneActions({
    d: talks.d,
    target,
    onChange: talks.set,
    onSteer: steerMain,
    onView: openView,
    toast,
    mine: pr.mine,
  })
  // one chat for the whole Work: this PR's conversation and its other parts' (its ticket, its stack)
  const all = useWorkFeed(`pr:${pr.id}`, work, withTurns(feed, prTalks.d, stack ? stackTalks.d : undefined))
  const count = all.filter((a) => a.kind !== 'section').length
  const intent = talks.d?.intent
  const lastWords = () =>
    [...feed]
      .reverse()
      .find((a) => (a.kind === 'result' || a.kind === 'text') && !a.lane)
      ?.text.slice(-1500)
  const route = {
    send: sayTo(target, talks.set),
    context: lastWords,
    unsettled:
      intent?.messages.length && intent.stage !== 'concluded' ? `Intent still open: ${intent.status}` : undefined,
  }
  const live = pr.status === 'preparing' || pr.status === 'posting'
  // a review of someone else's PR waits on your verdict: the job says so once it is finished, the flow says so as soon as it has a review
  const deciding =
    !pr.mine &&
    (!!job?.reviewDone || next === 'post' || (flow.also as string[]).some((a) => a === 'post' || a === 'approve'))

  // what `/` in the box offers: the flow's steps, the views, and every tool
  const tools = useToolCommands(`/prs/${enc(pr.id)}`, `${pr.headSha}:${pr.status}:${job?.state}`, toast, 'PR')
  const commands: Command[] = [
    ...(busy
      ? [{ id: 'cancel', group: 'Next', label: 'Stop the agent', run: () => act('cancel', 'Run stopped') }]
      : [
          {
            id: 'run',
            group: 'Next',
            label: pr.mine ? 'Revise: work through the feedback' : 'Review it',
            hint: 'Starts an agent run',
            run: () => act('run', pr.mine ? 'Revise queued' : 'Review queued'),
          },
          ...(pr.mine && (pr.awaiting ?? pr.unresolved)
            ? [
                {
                  id: 'fix',
                  group: 'Next',
                  label: 'Fix the threads',
                  hint: 'Fixes, commits locally and drafts replies; pushes nothing',
                  run: fixThreads,
                },
              ]
            : []),
          ...(pr.mine && pr.awaiting
            ? [{ id: 'finalize', group: 'Next', label: 'Finish the last comments', run: runFinalize }]
            : []),
          ...(pr.mine && job && !basic
            ? [
                {
                  id: 'smart-publish',
                  group: 'Next',
                  label: 'Smart publish',
                  hint: 'Pushes the fixes and posts the drafted replies',
                  confirm: true,
                  run: () => act('publish', 'Publishing: Concierge pushes the fixes and posts the replies'),
                },
              ]
            : []),
          ...(deciding
            ? [
                {
                  id: 'post',
                  group: 'Next',
                  label: 'Post the review',
                  hint: 'Opens the dialog: your note, then the findings as comments',
                  run: () => setSubmit({ event: 'COMMENT' }),
                },
                {
                  id: 'approve',
                  group: 'Next',
                  label: 'Approve',
                  hint: 'Opens the dialog before anything reaches GitHub',
                  run: () => setSubmit({ event: 'APPROVE' }),
                },
              ]
            : []),
          ...(pr.behindBase && below && !basic
            ? [{ id: 'rebase', group: 'Next', label: `Smart rebase onto #${below.number}`, run: smartRebase }]
            : []),
          ...(pr.mine && pr.awaiting
            ? [
                {
                  id: 'read',
                  group: 'Next',
                  label: 'Nothing to answer',
                  hint: 'It stops waiting on you, without a run',
                  run: markRead,
                },
              ]
            : []),
        ]),
    {
      id: 'explain',
      group: 'Read',
      label: 'Explain',
      hint: 'What changes for users, and which parts of the code',
      run: () => setSlide('explain'),
    },
    { id: 'description', group: 'Read', label: 'Description', run: () => setOpen('description') },
    ...adv(basic, { id: 'turns', group: 'Read', label: 'How it changed direction', run: () => setOpen('turns') }),
    ...(url ? [{ id: 'crit', group: 'Open', label: 'Open crit', run: () => out(url) }] : []),
    ...(critDown && !basic
      ? [{ id: 'restart-crit', group: 'Open', label: 'Restart crit', hint: 'Your comments are kept', run: restartCrit }]
      : []),
    ...(resumeCmd && !basic
      ? [
          {
            id: 'resume',
            group: 'Open',
            label: 'Resume the session in Terminal',
            run: () => act('resume-terminal', 'Opened the session in Terminal'),
          },
        ]
      : []),
    { id: 'github', group: 'Open', label: 'Open on GitHub', run: () => out(pr.url) },
    {
      id: 'dismiss',
      group: 'Open',
      label: 'Hide until requested again',
      run: () => act('dismiss', 'Hidden until requested again'),
    },
    ...tools,
  ]
  const asked = asks && !busy
  const questions = asksOf(nextQ.data)
  // when it asks, the box is the answer box; one link tells the agent something else instead (and back)
  const [tell, setTell] = useState(false)
  useEffect(() => {
    if (!asked) setTell(false)
  }, [asked])
  const answering = !!asked && !tell
  const [about, setAbout] = useState<string>() // the Board's box you are on: the box asks about it
  const slideRef = useRef(slide)
  slideRef.current = slide // (said on the Board: the agent may draw its answer there)
  const box = (
    <NextSteps
      more={() =>
        slideRef.current === 'board' && nextQ.data?.board
          ? {
              board: { keys: boardKeys(pr.id), ...(nextQ.data.board >= 2 && { tour: true, nodes: boardNodes(pr.id) }) },
            }
          : undefined
      }
      thread={`pr:${pr.id}`}
      attach={lane}
      route={route}
      commands={commands}
      stepper
      answering={answering}
      asking={asked ? plainAsk(questions[0] ?? flow.why ?? '') || 'the agent’s question' : undefined}
      replyUrl={`/prs/${enc(pr.id)}/reply`}
      nextUrl={nextUrl}
      offered={nextQ.data?.steps?.directions}
      toast={toast}
      placeholder={
        answering
          ? 'Your answer…'
          : pr.closed
            ? `It is ${pr.merged ? 'merged' : 'closed'}: new work starts a new PR`
            : about && slide === 'board'
              ? `Ask about ${about}…`
              : modeOf(slide, pane).placeholder
      }
    />
  )
  // the page's own reading of now, for the moment before /next has said its own (and when it can't be read)
  const fallback: Now =
    busy && !pr.waiting
      ? {
          who: 'agent',
          state: pr.status === 'queued' ? 'queued' : 'working',
          line: pr.status === 'queued' ? 'Queued' : pr.status === 'posting' ? 'Posting' : 'The agent is working',
          detail:
            pr.status === 'queued'
              ? queuedText(pr.queued)
              : pr.background
                ? `${pr.background} running in the background`
                : undefined,
          since: pr.status === 'queued' ? undefined : job?.startedAt,
          stop: true,
          tone: 'run',
        }
      : pr.waiting
        ? { who: 'nobody', state: 'waiting', line: 'Waiting for an account', stop: busy, tone: 'wait' }
        : asks
          ? { who: 'you', state: 'asks', line: 'The agent asks you', tone: 'wait' }
          : next
            ? {
                who: 'you',
                state: 'ready',
                line: TITLE[next]?.(!!pr.mine) ?? 'Next',
                tone: next === 'retry' || next === 'retry-op' ? 'fail' : 'wait',
              }
            : { who: 'nobody', state: 'done', line: 'Nothing waits on you', tone: 'ok' }
  const now = nowOf(nextQ, fallback),
    driver = nextQ.data?.driver
  const sentence = sayOf(now, driver && ![pr.id, `pr:${pr.id}`].includes(driver.key) ? driver.label : undefined)
  // red checks on a PR nobody is working on or asking about: the chip says so, and the sentence names what fails
  const red = !busy && !asked && !pr.closed && !pr.merged && ciRed(pr.ci, pr.status)
  const chip = red ? { tone: 'fail' as const, label: 'CI red' } : chipOf(now)
  // when it asks, the chip says so and the sentence is the question itself (the box below is its answer box)

  // --- the one action, by the flow's next step ----------------------------------------------------------------------
  const [dlg, setDlg] = useState<'ways' | 'details' | 'publish'>()
  const directions = nextQ.data?.steps?.directions ?? []
  // a step Concierge already offers as its own direction (Publish, Fix CI) is pressed there, with its other steps
  const byConcierge = (f: (m: OfferedStep) => boolean) =>
    directions.some((d) => d.by === 'concierge' && d.steps.some(f))
  const covered =
    next === 'publish'
      ? byConcierge((m) => m.act === 'publish')
      : next === 'fix-ci'
        ? byConcierge((m) => m.action === 'fix-ci')
        : false
  const ways =
    directions.length > 0 ||
    !!nextQ.data?.go ||
    !!nextQ.data?.gone?.length ||
    !!nextQ.data?.pending ||
    !!nextQ.data?.replan
  const canStop = busy && !!now.stop && now.who !== 'concierge'
  const waiting = pr.awaiting ?? pr.unresolved ?? 0
  const stacked = (pr.stack?.length ?? 0) > 1,
    pubLabel = stacked ? 'Smart publish' : 'Push & reply'
  const found = pr.crit?.aiComments ?? 0,
    blocking = pr.crit?.blocking ?? 0
  const focusBox = () => {
    setTell(false)
    answerBox(frame)
  }
  const reading = useVia(markRead),
    putAway = useVia(() => act('op/dismiss', 'Put away'))
  // the flow's own button for a step (usePrThread's, with its write, its confirm and what it lacks), at the slot's size
  // and with the slot's words; armed for its second click it says its own
  const fit = (node: ReactNode, label: string | undefined, tip?: string): { node: ReactNode; act?: Act } => {
    const el = Children.toArray(node).find(isValidElement) as AnyButton | undefined
    if (!el) return { node: undefined }
    return {
      act: el.props.act,
      node: cloneElement(el as ReactElement<Record<string, unknown>>, {
        size: 'sm',
        className: '',
        why: 'none',
        tip,
        ...(el.props.armed || !label ? {} : { children: label }),
      }),
    }
  }
  const why = flow.why || undefined
  const lacks = pr.missing.length ? missingTitle(pr.missing) : undefined
  const SHORT: Partial<Record<FlowAction, string>> = {
    run: pr.mine ? (job ? 'Revise again' : 'Run revise') : job ? 'Review again' : 'Run review',
    finalize: 'Finish comments',
    fix: waiting ? `Fix ${waiting === 1 ? 'the thread' : `${waiting} threads`}` : 'Do the work left',
    'fix-ci': 'Fix CI',
    retry: 'Try again',
    rerequest: 'Ask to re-review',
    'restart-crit': 'Restart crit',
    'retry-op': 'Run it again',
    publish: pubLabel,
  }
  const ownStep = !busy && !!next && next !== 'answer' && next !== 'cancel' && next !== 'publish' && !covered
  // what the primary button names is not said again: where it asks for the verdict the sentence is what the review found,
  // where the feedback waits it is how many threads (crit's header chip then keeps its word and its tone, without the count)
  // (the overview says the findings' count too: where it is shown with the header, the header leaves it to the overview)
  const overviewShown = !narrow || slide === 'board' // (where it stands is in sight: the Board, or its peek)
  const foundWhy =
    !asked && now.who === 'you' && !busy && next === 'post' && found && !overviewShown
      ? `${found} finding${found === 1 ? '' : 's'}${blocking ? `, ${blocking} blocking` : ', none blocking'}`
      : !asked && now.who === 'you' && pr.mine && next === 'run' && waiting
        ? `${waiting} review thread${waiting === 1 ? '' : 's'} to answer`
        : undefined
  const said_ = asked
    ? askOf(questions.length ? questions : flow.why ? [flow.why] : [], sentence)
    : foundWhy
      ? { ...sentence, lead: foundWhy }
      : sentence
  const header = red ? ciSay(said_, pr.ci) : said_
  const link = (label: string, icon: LucideIcon, go: () => void, tip?: string) => ({
    node: (
      <Button variant="primary" size="sm" icon={icon} tip={tip} onClick={go}>
        {label}
      </Button>
    ) as ReactNode,
    act: undefined as Act | undefined,
  })
  const chosen: { node: ReactNode; act?: Act; id?: string } = canStop
    ? { ...fit(BIG.cancel, undefined, 'Ends the agent’s run. What it did so far stays'), id: 'cancel' }
    : busy
      ? { node: undefined }
      : ownStep && next === 'crit' && url
        ? { ...link(pr.mine ? 'Fix in crit' : 'Review in crit', MessagesSquare, () => out(url), why), id: 'crit' }
        : ownStep && next === 'merge'
          ? { ...link('Merge on GitHub', GitPullRequest, () => out(pr.url), why), id: 'merge' }
          : ownStep && next === 'post'
            ? {
                ...link(
                  'Post review',
                  Send,
                  () => setSubmit(recommended(found, blocking)),
                  !found
                    ? 'The review found nothing to flag: approve, with a note if you like'
                    : blocking
                      ? `${blocking} of the ${found} ${blocking === 1 ? 'is' : 'are'} blocking: posted as comments, your note first`
                      : `None of the ${found} is blocking: approve, with the findings as comments`,
                ),
                id: 'post',
              }
            : ownStep && next === 'read'
              ? {
                  node: (
                    <Btn
                      variant="primary"
                      size="sm"
                      icon={Check}
                      act={reading}
                      why="none"
                      tip="None of it needs an answer: it stops waiting on you, without a run"
                    >
                      Nothing to answer
                    </Btn>
                  ),
                  id: 'read',
                }
              : ownStep && next === 'dismiss-op'
                ? {
                    node: (
                      <Btn variant="primary" size="sm" icon={Check} act={putAway} why="none" tip={why}>
                        Put it away
                      </Btn>
                    ),
                    id: 'dismiss-op',
                  }
                : ownStep && next && SHORT[next]
                  ? {
                      ...fit(BIG[next], SHORT[next]!, (next === 'run' || next === 'finalize') && lacks ? lacks : why),
                      id: next,
                    }
                  : next === 'publish' && !covered && !busy
                    ? { ...fit(BIG.publish, pubLabel, why), id: 'publish' }
                    : (next === 'publish' || next === 'fix-ci') && covered
                      ? {
                          ...link(
                            next === 'publish' ? 'Publish…' : 'Fix CI…',
                            next === 'publish' ? Upload : Wand,
                            () => setDlg('ways'),
                            'Concierge offers it with its steps: pick what goes along, then Go',
                          ),
                          id: next,
                        }
                      : // the agent asked: the box at the foot shows the question and holds the one Answer button, so the header adds none
                        asked
                        ? { node: undefined }
                        : next === 'answer'
                          ? {
                              ...link(
                                'Answer',
                                Reply,
                                focusBox,
                                directions.length
                                  ? 'Write your answer in the box, or pick among what it offers there or in the menu'
                                  : 'Write your answer in the box: it acts on it in the same session',
                              ),
                            }
                          : ways && now.who === 'you'
                            ? {
                                ...link(
                                  'Choose next',
                                  Split,
                                  () => setDlg('ways'),
                                  'What the agent offers as next moves',
                                ),
                              }
                            : { node: undefined }
  // Stop stands where Send is (the box, while it is empty), not in the header
  const stop =
    chosen.node && isValidElement(chosen.node) && chosen.id === 'cancel'
      ? cloneElement(chosen.node as ReactElement<Record<string, unknown>>, {
          tone: 'danger',
          variant: 'outline',
          className: 'work-send',
          size: 'md',
          children: undefined, // an icon in Send's own slot, never a pill (the slot is one square)
          label: 'Stop',
          tip: 'Stop',
          tipSide: 'top',
          why: 'above',
        })
      : undefined
  const primary = stop ? undefined : chosen.node

  // --- everything else that is a button today, one click further ----------------------------------------------------
  const since = feed.findLastIndex((a) => a.kind === 'section')
  const todos = feed.slice(since + 1).findLast((a) => a.todos?.length)?.todos
  // the run's steps: a button over them while it has some; with none, the one thing that button held (the next run) is in the menu
  const steps = ledgerLabel({ todos, go: nextQ.data?.go }) !== 'Plan and steps'
  const pin = usePin(`pr:${pr.id}`, pr.pinned, toast)
  const off = held ? { disabled: true, hint: `Off: ${held}` } : {}
  const items = stack ? stackItems(pr, prs) : []
  const here = items.findIndex((i) => i.id === pr.id)
  const openItem = (i: (typeof items)[number]) =>
    i.url && !prs.some((p) => p.id === i.id) ? out(i.url) : props.onSelect(i.id)
  const down = here > 0 ? items[here - 1] : undefined,
    up = here >= 0 && here < items.length - 1 ? items[here + 1] : undefined
  // ([ and ] step between the slides now: down and up the stack are in the menu, and in the Stack pane)
  const copyResume = () =>
    resumeCmd &&
    navigator.clipboard.writeText(resumeCmd).then(
      () => toast('Resume command copied'),
      () => toast('Could not copy', 'error'),
    )
  // every move the flow can name, as a row: the ones it offers beside its next step ("also"), then the ones always at hand
  const MOVE: Partial<Record<string, Row>> = {
    run: {
      id: 'run',
      label: pr.mine ? 'Revise: work through the feedback' : job ? 'Review it again' : 'Review it',
      icon: pr.mine ? Wand : Play,
      hint: lacks ?? 'Starts an agent run',
      disabled: !!lacks,
      onSelect: () => void act('run', pr.mine ? 'Revise queued' : 'Review queued'),
    },
    fix: {
      id: 'fix',
      label: 'Fix the threads',
      icon: Wand,
      hint: 'Fixes, commits locally and drafts replies; pushes nothing',
      onSelect: () => void fixThreads(),
    },
    finalize: { id: 'finalize', label: 'Finish the last comments', icon: Wand, onSelect: () => void runFinalize() },
    publish: {
      id: 'publish',
      label: `${pubLabel}…`,
      icon: Upload,
      hint: 'Pushes the fixes and posts the drafted replies; asks first',
      onSelect: () => setDlg(covered ? 'ways' : 'publish'),
    },
    post: {
      id: 'post',
      label: 'Decide on the review…',
      icon: Send,
      hint: found
        ? `Post the ${found} as comments or approve: you choose in the dialog`
        : 'Approve, or post a note: you choose in the dialog',
      onSelect: () => setSubmit(recommended(found, blocking)),
    },
    rebase: {
      id: 'rebase',
      label: `Smart rebase onto #${below?.number}`,
      icon: Layers,
      hint: `#${below?.number} below moved past this branch. Nothing was pushed here`,
      onSelect: () => void smartRebase(),
    },
    read: {
      id: 'read',
      label: 'Nothing to answer',
      icon: Check,
      hint: 'It stops waiting on you, without a run',
      onSelect: () => void markRead(),
    },
    'dismiss-op': {
      id: 'dismiss-op',
      label: 'Put the failure away',
      icon: Check,
      onSelect: () => void act('op/dismiss', 'Put away'),
    },
    'restart-crit': {
      id: 'restart-crit',
      label: 'Restart crit',
      icon: RotateCcw,
      hint: 'Your comments are kept',
      onSelect: () => void restartCrit(),
    },
    crit: url
      ? {
          id: 'crit',
          label: found && !pr.mine ? 'Go through them in crit first' : 'Open crit',
          icon: MessagesSquare,
          keys: 'o',
          onSelect: () => out(url),
        }
      : undefined,
    merge: { id: 'merge', label: 'Merge on GitHub', icon: GitPullRequest, onSelect: () => out(pr.url) },
  }
  const at2 = [
    ...(flow.also as string[]).map((id) => (id === 'approve' || id === 'approve-quiet' ? 'post' : id)),
    ...(busy
      ? []
      : [
          'run',
          ...(pr.mine && waiting ? ['fix'] : []),
          ...(pr.mine && pr.awaiting ? ['finalize', 'read'] : []),
          ...(pr.mine && job ? ['publish'] : []),
          ...(deciding ? ['post'] : []),
          ...(pr.behindBase && below ? ['rebase'] : []),
          ...(critDown ? ['restart-crit'] : []),
        ]),
  ]
  const HIDDEN = new Set(['rebase', 'restart-crit', 'publish']) // Advanced only
  const moves = [...new Set(at2)]
    .filter((id) => id !== chosen.id && !(basic && HIDDEN.has(id)))
    .map((id) => MOVE[id])
    .filter((r): r is Row => !!r)
    .map((r) => (held ? { ...r, ...off } : r))
  const more: MenuItem[] = groups(
    [
      'This PR',
      [
        ...adv(basic, {
          id: 'ways',
          label: directions.length
            ? `Next: ${directions.length} way${directions.length === 1 ? '' : 's'} forward`
            : 'Next: the path to done',
          icon: Split,
          onSelect: () => setDlg('ways'),
          ...off,
        }),
        ...(stackNext
          ? [
              {
                id: 'stack-waits',
                label: `The stack waits on you (${covers.length} PRs)`,
                icon: Layers,
                hint: 'Answered at once, in the Stack pane',
                onSelect: () => setOpen('stack'),
              },
            ]
          : []),
        ...moves,
        ...(busy && !steps && next && MOVE[next] && !moves.some((m) => m.id === next) && !(basic && HIDDEN.has(next))
          ? [held ? { ...MOVE[next]!, ...off } : MOVE[next]!]
          : []),
        { id: 'description', label: 'Read the description', icon: FileText, onSelect: () => setOpen('description') },
        ...(props.ticket
          ? [
              {
                id: 'ticket',
                label: `Read ${props.ticket.id}`,
                icon: SquareKanban,
                hint: props.ticket.title,
                onSelect: () => setOpen('ticket'),
              },
            ]
          : []),
        ...adv(basic, {
          id: 'turns',
          label: 'How it changed direction',
          icon: History,
          onSelect: () => setOpen('turns'),
        }),
      ],
    ],
    [
      'Stack',
      stack
        ? [
            ...(down && !basic
              ? [
                  {
                    id: 'down',
                    label: `Down the stack: ${down.ref}`,
                    icon: ChevronLeft,
                    hint: down.title,
                    onSelect: () => openItem(down),
                  },
                ]
              : []),
            ...(up && !basic
              ? [
                  {
                    id: 'up',
                    label: `Up the stack: ${up.ref}`,
                    icon: ChevronRight,
                    hint: up.title,
                    onSelect: () => openItem(up),
                  },
                ]
              : []),
            {
              id: 'stack',
              label: `The whole stack (${items.length} PRs)`,
              icon: Layers,
              onSelect: () => setOpen('stack'),
            },
            ...adv(basic, {
              id: 'stack-page',
              label: "The stack's own page",
              icon: Layers,
              hint: 'All its pull requests, and one message to all of them',
              onSelect: () => props.onSelect(`stack:${pr.id}`),
            }),
          ]
        : [],
    ],
    [
      'Open elsewhere',
      [
        { id: 'github', label: 'Open on GitHub', icon: ArrowUpRight, keys: 'g h', onSelect: () => out(pr.url) },
        ...(url && !moves.some((m) => m.id === 'crit') && chosen.id !== 'crit' ? [MOVE.crit!] : []),
        ...(pr.linked ?? []).flatMap((l) => [
          {
            id: `l:${l.id}`,
            label: `Open ${l.label} here`,
            icon: l.kind === 'ticket' ? SquareKanban : GitPullRequest,
            hint: l.title,
            onSelect: () => props.onOpenLinked(l),
          },
          ...(l.url
            ? [
                {
                  id: `lu:${l.id}`,
                  label: `${l.label} ${l.kind === 'ticket' && !/github\.com/.test(l.url) ? 'in Linear' : 'on GitHub'}`,
                  icon: ArrowUpRight,
                  onSelect: () => out(l.url!),
                },
              ]
            : []),
        ]),
        ...((pr.threads?.length || pr.waitingRefs?.length) && !basic
          ? [
              {
                id: 'feedback',
                label: 'Show the feedback on the board',
                icon: MessagesSquare,
                hint: 'Each concern of the review, where it stands',
                onSelect: () => {
                  setSlide('board')
                  requestAnimationFrame(() => boardFocus('review'))
                },
              },
            ]
          : []),
        ...(resumeCmd && !basic
          ? [
              {
                id: 'resume',
                label: 'Resume in terminal',
                icon: SquareTerminal,
                keys: 'r',
                hint: 'Opens the agent’s session in Terminal',
                onSelect: () => void act('resume-terminal', 'Opened the session in Terminal'),
                ...off,
              },
              { id: 'copy', label: 'Copy the resume command', icon: SquareTerminal, onSelect: () => void copyResume() },
            ]
          : []),
      ],
    ],
    [
      'Keep',
      [
        {
          id: 'pin',
          label: pin.on ? 'Remove the bookmark' : 'Bookmark',
          icon: Bookmark,
          hint: pin.on ? undefined : 'Keeps it on top of the list; each change of its state is an alert',
          onSelect: pin.toggle,
        },
        {
          id: 'dismiss',
          label: 'Hide until requested again',
          icon: EyeOff,
          onSelect: () => void act('dismiss', 'Hidden until requested again'),
        },
        ...(narrow
          ? [
              {
                id: 'details',
                label: 'Details',
                icon: Rows3,
                hint: 'Its size, its run, crit, who reviews it',
                onSelect: () => setDlg('details'),
              },
            ]
          : []),
      ],
    ],
  )

  // the header's quiet details, on one line, the most useful first (what doesn't fit waits behind "+N", and a short form
  // comes before that): the ticket it ships, who reviews, its size, crit, its run, then the rest.
  // (the hook's own row of chips, without its rebase button: that is a move, and moves are in the menu)
  const chipList = Children.toArray(
    isValidElement(chips) ? (chips as ReactElement<{ children?: ReactNode }>).props.children : null,
  ).filter((c) => !(isValidElement(c) && c.type === Btn))
  // crit is its own tone here: it waits on you while findings are open, and fails when any of them blocks. Its count
  // is the Overview's: said in the header only where the overview is not beside the page
  const chipItems: MetaItem[] = chipList.map((c, i) => {
    const label = isValidElement(c) ? textOf((c.props as { label?: ReactNode }).label) : ''
    const name = nameOfChip(label)
    if (name === 'Crit' && isValidElement(c)) {
      const open = pr.crit?.unresolved ?? 0
      const tone = blocking ? 'rose' : open || found ? 'amber' : (c.props as { tone?: string }).tone
      const word = !/stopped|not started/.test(label) ? 'crit' : label
      const said = blocking && !foundWhy && !overviewShown ? `${word} · ${blocking} blocking` : word
      return {
        name,
        text: said,
        node: cloneElement(c as ReactElement<Record<string, unknown>>, { key: `c${i}`, tone, label: said }),
      }
    }
    if (basic && isValidElement(c) && /\$\d/.test(label)) {
      // the run's chip keeps its time and drops the dollars
      const said = label.replace(/\s·\s\$\d[\d.]*/, '')
      return {
        name,
        text: said,
        node: cloneElement(c as ReactElement<Record<string, unknown>>, { key: `c${i}`, label: said }),
      }
    }
    if (name === 'Size') {
      return {
        name,
        text: label,
        node: c,
        short: (
          <Tip key="size" text={label}>
            <span className="work-meta-item">
              <FileDiff aria-hidden className="size-3.5 shrink-0" />
              <span className="text-ok-text">+{pr.additions}</span>
              <span className="text-fail-text">−{pr.deletions}</span>
            </span>
          </Tip>
        ),
      }
    }
    return { name, text: label, node: c }
  })
  const pick = (n: string) => chipItems.filter((m) => m.name === n)
  const metaItems: MetaItem[] = [
    ...(pr.draft
      ? [
          {
            name: 'Draft',
            node: (
              <Badge key="draft" tone="idle">
                Draft
              </Badge>
            ),
          },
        ]
      : []),
    ...(pr.linked?.length
      ? [
          {
            name: 'Linked work',
            node: (
              <span key="linked" className="inline-flex items-center gap-1.5">
                <LinkedPills linked={pr.linked} onOpen={props.onOpenLinked} />
              </span>
            ),
          },
        ]
      : []),
    { name: 'Who reviews', node: <People key="people" pr={pr} /> },
    ...pick('Size'),
    ...(wide ? [] : pick('Crit')),
    ...chipItems.filter((m) => m.name !== 'Size' && m.name !== 'Crit'),
    ...(work && work.members.length > 1
      ? [
          {
            name: 'The work',
            node: (
              <WorkStrip
                key="work"
                work={work}
                here={`pr:${pr.id}`}
                toast={toast}
                onOpen={(k) =>
                  k.startsWith('pr:')
                    ? props.onSelect(k.slice(3))
                    : x.onOpenLinked({
                        kind: 'ticket',
                        id: k.slice(7),
                        label: k.slice(7),
                        title: work.members.find((m) => m.key === k)?.title ?? '',
                        agent: 'none',
                      })
                }
              />
            ),
          },
        ]
      : []),
  ]

  // --- the tabs ---------------------------------------------------------------------------------------------------
  const pair = useArm()
  const write = useAct((fresh?: boolean) =>
    (api('/discussions/refresh', { target, member: `pr:${pr.id}`, fresh: !!fresh }) as Promise<Discussions>).then(
      talks.set,
    ),
  )
  const card = {
    target,
    onChange: talks.set,
    onSteer: steerMain,
    onSteerPr: steerPr,
    toast,
    here: pr.number,
    prId: pr.id,
    explainPath: explainPath(pr),
    write,
    pair,
    facts: whole ? undefined : { awaiting: pr.mine ? pr.awaiting : undefined, url: pr.url, asks: questions },
  }
  const scope = stack
    ? {
        size: stack.length,
        stack: whole,
        set: (v: boolean) => {
          lastWhole = v
          setWhole(v)
        },
      }
    : undefined
  // --- the picture: where it stands, what it is in a minute, and Intent and Understanding side by side -------------------
  const ex = useApi<{ overlay?: Overlay; nodes?: Known['nodes']; stale: boolean }>(explainPath(pr), {
    placeholderData: keepSame(`/prs/${enc(pr.id)}/explain`),
  })
  const biz = ex.data?.overlay?.business
  const explaining = pr.explain?.state === 'running' || pr.explain?.state === 'queued'
  const facts = prFacts(pr, ciText(pr.ci, pr.status))
  const minute: Minute = {
    label: 'In one minute',
    text: biz?.headline || biz?.what || undefined,
    more: biz?.headline ? biz.what : undefined,
    risk: biz?.risk,
    loading: !ex.data && !ex.isError,
    empty: biz ? 'Explained: the tour has it' : explaining ? 'Being explained now' : 'Not explained yet',
    go: biz ? { label: 'Take the tour', run: () => setSlide('explain') } : undefined,
  } // (not explained: the row's Explain is the way)
  const marks = [cardMark(talks.d?.intent), cardMark(talks.d?.understanding)]
  const open = marks.reduce((n, m) => n + (m.count ?? 0), 0)
  const pictureMark: Mark | undefined = open
    ? {
        dot: 'wait',
        count: open,
        word: `${open} question${open === 1 ? '' : 's'} still open`,
        tip: `${open} question${open === 1 ? '' : 's'} still open in Intent and Understanding`,
      }
    : marks.some((m) => m.dot === 'run')
      ? { dot: 'run', word: 'being written', tip: 'Intent and Understanding are being written' }
      : marks.some((m) => m.dot)
        ? {
            dot: marks.find((m) => m.dot)!.dot,
            word: marks.find((m) => m.dot)!.word,
            tip: marks.find((m) => m.dot)!.tip,
          }
        : undefined
  const scopeSwitch = scope && !basic && (
    <Tabs
      size="sm"
      label="Intent and Understanding of"
      value={scope.stack ? 'stack' : 'pr'}
      onChange={(v) => scope.set(v === 'stack')}
      options={[
        { id: 'pr', label: 'This PR' },
        { id: 'stack', label: `The stack (${scope.size})` },
      ]}
    />
  )
  const working =
    (now.who === 'agent' || now.who === 'concierge') && (now.state === 'working' || now.state === 'running')
  // --- the Board: the PR at the centre, the areas of its change above, where it stands and what is open below ------------
  const o = ex.data?.overlay
  const known: Known | undefined = useMemo(
    () =>
      o && {
        nodes: ex.data?.nodes ?? {},
        touched: o.touched,
        changes: o.facts.changes,
        impact: o.impact,
        dependents: o.facts.dependents,
      },
    [o, ex.data?.nodes],
  )
  const ci = ciText(pr.ci, pr.status)
  // the review's feedback: each concern its own box, pointing at the file box it is about (feedback.ts)
  const concerns = useMemo(
    () => concernsOf(pr),
    [pr.threads, pr.waitingRefs, pr.replied, pr.fixWaiting, pr.fixLandedAt, pr.avatars],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  const prog = progressOf(concerns)
  // the Board: the work as a map of its terms (mindmap.ts), cut by the lens you chose; each concern pinned to what it criticises
  const [lens, setLens0] = useState<Lens>(() => {
    try {
      return localStorage.getItem('board-lens') === 'business' ? 'business' : 'technical'
    } catch {
      return 'technical'
    }
  })
  const setLens = (l: Lens) => {
    setLens0(l)
    try {
      localStorage.setItem('board-lens', l)
    } catch {
      /* kept for this visit */
    }
  }
  const domainPath = `/prs/${enc(pr.id)}/domain`
  const dom = useApi<{ domain: Domain | null; writing?: boolean }>(lens === 'business' ? domainPath : undefined)
  const writeDomain = useAct(() => api(domainPath, {}), { onDone: () => refresh(domainPath) })
  const iView = viewOf<Intent>(talks.d?.intent),
    understanding = viewOf<Understanding>(talks.d?.understanding)
  const nodes = useMemo((): WNode[] => {
    const root = mapOf({
      lens,
      title: pr.title,
      intent: iView,
      understanding,
      domain: dom.data?.domain,
      ticket: props.ticket && { id: props.ticket.id, title: props.ticket.title },
      checks: (pr.ci?.failing ?? []).map((f) => ({ name: f, tone: 'fail' as const })),
      ci: ci.tone,
      forwardPanel: true,
      forward: (nextQ.data?.steps?.directions ?? []).map((d) => ({
        title: d.title,
        recommended: d.recommended,
        steps: (d.steps ?? []).map((s) => s.text),
      })),
      write: {
        business: dom.data?.writing
          ? undefined
          : { label: basic ? 'Write it' : `Write it (${COST})`, go: () => void writeDomain.run() },
        technical: { label: 'Write it', go: () => void write.run() },
      },
    })
    const { nodes: ns } = mapNodes(root, concerns, lens)
    // who reviews, on the Solution: approved with a green mark, asked for changes with a red one; and how much is settled
    return ns.map((n) =>
      n.key === 'solution'
        ? {
            ...n,
            people: (pr.verdicts ?? []).map((v) => ({ login: v.who, avatar: pr.avatars?.[v.who], state: v.state })),
            ...(prog.all && { bar: prog.segs }),
          }
        : n,
    )
  }, [
    basic,
    lens,
    pr.title,
    iView,
    understanding,
    dom.data,
    props.ticket,
    nextQ.data,
    stack,
    pr.ci?.failing,
    ci.tone,
    concerns,
    prog,
    pr.verdicts,
    pr.avatars,
  ]) // eslint-disable-line react-hooks/exhaustive-deps
  // words put in the composer, focused, not sent: a thread's Accept / Push back, a way's decision
  const compose = (t: string) => {
    appendDraft(`pr:${pr.id}`, t)
    requestAnimationFrame(() => {
      const f = [...document.querySelectorAll<HTMLTextAreaElement>('textarea[data-composer]')].find(
        (el) => el.offsetParent,
      )
      f?.focus()
      f?.setSelectionRange(f.value.length, f.value.length)
    })
  }
  const publishOn = usePublish()
  const stops = useMemo(
    () =>
      pathOf({
        pr: {
          questions: nextQ.data
            ? Math.max(asksOf(nextQ.data).length, nextQ.data.now?.state === 'asks' ? 1 : 0)
            : undefined,
          threads: pr.threads
            ? { open: concerns.filter((c) => !settled(c.state)).length, total: concerns.length }
            : undefined,
          ci: pr.ci?.state,
          conflicts:
            pr.behindBase || pr.mergeable === 'CONFLICTING' ? true : pr.mergeable === 'MERGEABLE' ? false : undefined,
          unpublished: pr.mine
            ? !!pr.fixWaiting || Object.values(pr.replied ?? {}).some((r) => r.state === 'draft')
            : undefined,
          approved: pr.reviewDecision === 'APPROVED' ? true : pr.reviewDecision ? false : undefined,
          merged: pr.merged ? true : pr.closed ? undefined : false,
        },
      }),
    [
      nextQ.data,
      pr.threads,
      concerns,
      pr.ci?.state,
      pr.behindBase,
      pr.mergeable,
      pr.mine,
      pr.fixWaiting,
      pr.replied,
      pr.reviewDecision,
      pr.merged,
      pr.closed,
    ],
  )
  const nextPanel = (
    <NextPanel
      stops={stops}
      next={nextQ}
      replyUrl={`/prs/${enc(pr.id)}/reply`}
      publishOff={publishOn === false}
      onDecide={compose}
      idle={now.line}
      action={primary}
    />
  )
  const picture = (
    <div className="work-boardcols">
      <Board
        nodes={nodes}
        map={{ lens, setLens }}
        known={known}
        feed={all}
        working={working}
        since={now.since ?? job?.startedAt}
        subject={pr.id}
        looking={slide === 'board'}
        onAbout={setAbout}
        onCompose={compose}
        rest={nextPanel}
        restKey="outcome/next"
        onAddress={(n) =>
          steerMain(
            `Address the review thread ${n.thread ? `${n.thread} ` : ''}${n.paths?.[0] ? `on ${n.paths[0]}${n.lines ? ` ${n.lines}` : ''} ` : 'on the PR '}("${n.said ?? n.title}"): fix it if it asks for a change and draft the reply. Push nothing.`,
          ).then(
            () => toast('Sent to the agent'),
            (e: Error) => toast(e.message, 'error'),
          )
        }
        onGo={(ch) => {
          setSlide('activity')
          goToChapter(frame, ch)
        }}
      />
      <Vitals key={whole ? 'stack' : 'own'} d={talks.d} card={card} scope={scopeSwitch} />
    </div>
  )

  // --- the panes ---------------------------------------------------------------------------------------------------
  const checks = useCheck(pr.mine ? undefined : pr.id),
    toPost = checks.filter((f) => !f.dropped).length
  const panes: PaneDef[] = [
    ...(checks.length
      ? [
          {
            id: 'check',
            label: 'Check',
            title: `What to check, ${checks.length} ${checks.length === 1 ? 'finding' : 'findings'}`,
            icon: ListChecks,
            keys: 'k',
            button: true,
            tip: 'The review’s findings, the gravest first',
            ...(toPost
              ? {
                  mark: {
                    dot: (checks.some((f) => !f.dropped && (f.sev === 'blocker' || f.sev === 'high'))
                      ? 'fail'
                      : 'wait') as 'fail' | 'wait',
                    count: toPost,
                    tip: `${toPost} to post`,
                    word: `${toPost} findings to post`,
                  },
                }
              : {}),
            body: (
              <CheckPane
                id={pr.id}
                list={checks}
                onBoard={(path) => {
                  setPlace({ slide: 'board' })
                  setTimeout(() => boardShow(path), 0)
                }}
              />
            ),
          },
        ]
      : []),
    ...(stack
      ? [
          {
            id: 'stack',
            label: 'Stack',
            title: `The stack, ${items.length} PRs`,
            icon: Layers,
            keys: 's',
            button: true,
            tip: 'Its PRs, bottom to top',
            ...(stackNext
              ? {
                  mark: {
                    dot: 'wait' as const,
                    count: covers.length,
                    tip: `${covers.length} PRs of the stack wait on you`,
                    word: `${covers.length} PRs waiting on you`,
                  },
                }
              : {}),
            body: (
              <div className="work-pane work-pane-pad space-y-3">
                {stackNext}
                <StackList items={items} current={pr.id} onOpen={openItem} />
              </div>
            ),
          },
        ]
      : []),
    ...(role === 'developer'
      ? []
      : [
          {
            id: 'domain',
            label: role === 'design' ? 'Experience' : 'Domain',
            icon: Shapes,
            button: true,
            fill: true,
            body: <DomainView path={`/prs/${enc(pr.id)}/domain`} focus={role === 'design' ? 'design' : 'product'} />,
          },
        ]),
    {
      id: 'description',
      label: 'Description',
      title: 'The author’s description',
      icon: FileText,
      body: (
        <div className="work-pane work-pane-pad">
          <Description pr={pr} />
        </div>
      ),
    },
    ...(props.ticket
      ? [
          {
            id: 'ticket',
            label: props.ticket.id,
            title: `${props.ticket.id} · ${props.ticket.title}`,
            icon: SquareKanban,
            body: (
              <div className="work-pane work-pane-pad space-y-3">
                {props.ticket.description.trim() ? (
                  <Md text={props.ticket.description} />
                ) : (
                  <p className="text-small text-fg-3">No description.</p>
                )}
              </div>
            ),
          },
        ]
      : []),
    ...adv(basic, {
      id: 'turns',
      label: 'How it changed direction',
      icon: History,
      body: (
        <SubView back="Explain" onBack={() => setSlide('explain')}>
          <Turns pr={pr} />
        </SubView>
      ),
    }),
  ]

  // --- Explain, the third slide: opening it starts the explanation when there is none (ExplainSlide.tsx) ------------------
  const startsOnOpen = shouldStart({
    active: true,
    loaded: !!ex.data,
    overlay: !!ex.data?.overlay,
    state: pr.explain?.state,
    repo: !!pr.repoPath,
    asked: hasAsked(pr),
  })
  const explain = {
    label: 'Explain',
    icon: BookOpen,
    tip: startsOnOpen ? 'Starts the explanation' : 'What changes for users, and which parts of the code',
    ...(explaining
      ? { mark: { dot: 'run' as const, word: 'being written', tip: 'The explanation is being written' } }
      : {}),
    body: (
      <Suspense fallback={<ExplainMap building />}>
        <ExplainSlide
          pr={pr}
          toast={toast}
          prs={prs}
          onSelect={props.onSelect}
          active={slide === 'explain'}
          developer={role === 'developer'}
          viewKey={explainKey}
          onTurns={basic ? undefined : () => setOpen('turns')}
        />
      </Suspense>
    ),
  }

  return (
    <>
      <WorkLayout
        frame={frame}
        subject={pr.id}
        loading={feedLoading}
        held={held}
        follow={`${pr.id}:${count}:${pr.status}:${next}`}
        back={{ label: 'All reviews', go: onBack }}
        crumb={{ text: `${pr.repo.split('/')[1]}#${pr.number}`, href: pr.url, tip: 'Open on GitHub' }}
        name={pr.title}
        stop={stop}
        primary={
          primary && (
            <>
              {held ? (
                <fieldset disabled className="m-0 min-w-0 border-0 p-0 opacity-45">
                  {primary}
                </fieldset>
              ) : (
                primary
              )}
              <Why className="work-why">{chosen.act?.error ?? reading.error ?? putAway.error}</Why>
            </>
          )
        }
        more={more}
        chip={{ ...chip, hint: asked ? undefined : (why ?? sayText(sentence)) }}
        say={header}
        sayTip={sayText(header)}
        ledger={busy && steps ? { label: ledgerLabel({ todos, go: nextQ.data?.go }), body: doNext } : undefined}
        canStop={canStop}
        meta={narrow ? undefined : <Meta items={metaItems} />}
        slide={slide}
        onSlide={setSlide}
        pictureMark={pictureMark}
        picture={picture}
        picturePeek={<PicturePeek facts={facts} minute={minute} d={talks.d} />}
        explain={explain}
        live={{
          feed: all,
          working,
          since: now.since ?? job?.startedAt,
          tone: chip.tone,
          label: chip.label,
          line: working && now.who === 'agent' ? now.line : undefined,
          detail: working && now.state === 'queued' ? now.detail : undefined,
        }}
        panes={panes}
        pane={pane}
        onPane={(id) => setPane(id as Pane | undefined)}
        ask={
          asked
            ? {
                q: plainAsk(questions[0] ?? flow.why ?? '') || 'the agent’s question',
                on: answering,
                set: (on) => setTell(!on),
              }
            : undefined
        }
        box={box}
        onAsk={(q) => appendDraft(`pr:${pr.id}`, q)}
      >
        <div className="flex h-5 items-center justify-between gap-3">
          {live ? (
            <span className="flex items-center gap-1.5 text-meta text-run-text">
              <span className="size-1.5 animate-pulse rounded-full bg-run" />
              live
            </span>
          ) : (
            <span />
          )}
          {count > 0 && <FeedMode />}
        </div>
        {count > 0 ? (
          <ActivityFeed
            after={movesUnder(all)}
            here={`pr:${pr.id}`}
            places={work?.members}
            feed={all}
            live={live || Object.values(talks.d ?? {}).some((d) => d.busy)}
            since={live ? job?.startedAt : undefined}
            queued={pr.status === 'queued' ? queuedText(pr.queued) : undefined}
            bg={{ base: `/prs/${enc(pr.id)}`, count: pr.background }}
            toast={toast}
          />
        ) : feedLoading ? (
          <p className="flex items-center justify-center gap-2 py-6 text-body text-fg-3">
            <Spinner size="md" />
            Loading the activity…
          </p>
        ) : (
          <p className="py-6 text-center text-body text-fg-3">
            {pr.mine ? 'Nothing has run on this PR yet.' : 'No agent has looked at this PR yet.'}
          </p>
        )}
      </WorkLayout>
      <Dialog {...named('Ways forward', sayText(sentence))} open={dlg === 'ways'} onClose={() => setDlg(undefined)}>
        {dlg === 'ways' && <div className="h-72">{nextPanel}</div>}
      </Dialog>
      <Dialog
        {...named(
          pubLabel,
          stacked
            ? 'Lands the ready PRs of the stack, then posts the drafted replies on GitHub.'
            : 'Pushes the fixes and posts the drafted replies on GitHub.',
        )}
        open={dlg === 'publish'}
        onClose={() => setDlg(undefined)}
        size="sm"
        footer={
          <>
            <Button variant="quiet" onClick={() => setDlg(undefined)}>
              Not now
            </Button>
            <Button
              variant="primary"
              icon={Upload}
              onClick={() => {
                setDlg(undefined)
                void act('publish', 'Publishing: Concierge pushes the fixes and posts the replies')
              }}
            >
              {pubLabel}
            </Button>
          </>
        }
      />
      <Details open={dlg === 'details'} onClose={() => setDlg(undefined)}>
        {dlg === 'details' && metaItems.map((m, i) => <span key={i}>{m.node}</span>)}
      </Details>
      {submit && <PostDialog pr={pr} pick={submit} onClose={() => setSubmit(undefined)} toast={toast} />}
    </>
  )
}

/** Where a PR stands, in a few words each (what the overview said): its review or its findings, its checks, its base. */
function prFacts(pr: PrThreadProps['pr'], ci: { tone: Fact['tone']; text: string }): Fact[] {
  const approved = (pr.verdicts ?? []).filter((v) => v.state === 'APPROVED').length,
    asked = (pr.verdicts ?? []).length
  const changes = (pr.verdicts ?? []).filter((v) => v.state === 'CHANGES_REQUESTED').map((v) => v.who)
  const findings = pr.crit?.aiComments ?? 0,
    blocking = pr.crit?.blocking ?? 0
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  return [
    ...(pr.mine
      ? [
          {
            k: 'Review',
            tone: changes.length ? 'fail' : asked && approved === asked ? 'ok' : asked ? 'wait' : 'idle',
            text: changes.length
              ? `${changes.join(', ')} asked for changes`
              : asked
                ? `${approved} of ${asked} approved`
                : 'No reviewer yet',
          } as Fact,
          {
            k: 'Threads',
            tone: pr.awaiting ? 'wait' : pr.unresolved ? 'idle' : 'ok',
            text: pr.unresolved
              ? `${n(pr.unresolved, 'open thread')}${pr.awaiting ? `, ${pr.awaiting} on you` : ''}`
              : 'No open threads',
          } as Fact,
        ]
      : [
          {
            k: 'Findings',
            tone: blocking ? 'fail' : findings ? 'wait' : 'idle',
            text: findings
              ? `${n(findings, 'finding')}${blocking ? `, ${blocking} blocking` : ', none blocking'}`
              : pr.job
                ? 'Nothing flagged'
                : 'Not reviewed yet',
          } as Fact,
        ]),
    {
      k: 'CI',
      tone: ci.tone,
      text: ci.tone === 'fail' ? `CI ${ci.text.replace(/^Red/, 'red')}` : `CI ${ci.text.toLowerCase()}`,
    },
    ...(pr.behindBase ? [{ k: 'Base', tone: 'wait', text: behindText(pr.predictedConflict) } as Fact] : []),
    { k: 'Into', tone: 'idle', text: `into ${pr.base}` },
  ]
}
