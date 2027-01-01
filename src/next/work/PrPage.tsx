// The PR page in the next design: everything the current one knows and can do (usePrThread), said once. One status
// chip and one sentence in the header, one action chosen by the flow's next step, the rest behind "more"; the
// conversation in the page's one scroll, the box on the floor.
import { Answers } from './Answers.tsx'
import { RestsScope, type Rest } from '../kit/Rests.tsx'
import { K } from '../../design/shortcuts.ts'
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileText,
  GitPullRequest,
  History,
  Layers,
  MessagesSquare,
  Play,
  Reply,
  RotateCcw,
  Rows3,
  Send,
  Split,
  SquareKanban,
  SquareTerminal,
  Upload,
  Wand,
  type LucideIcon,
} from 'lucide-react'
import { GithubMark } from '../../design/Brand.tsx'
import {
  useCallback,
  Children,
  cloneElement,
  Fragment,
  isValidElement,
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
import { saySignal } from '../../../shared/signals.ts'
import { useSignal } from '../../signals.ts'
import { Findings, FindingsLine, FindingsWait, useCheck } from './Findings.tsx'
import { findingKey, findingOf, listRoom, pickFinding } from './check.ts'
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
import { Empty, ErrorState } from '../../design/Empty.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Slot } from '../../design/Slot.tsx'
import { appendDraft } from '../../draft.ts'
import { focusDock } from '../dock/dom.ts'
import { dock } from '../dock/store.ts'
import { useHeld } from '../../held.ts'
import { adv, useBasic } from '../../level.ts'
import { api, enc, param, setParam, useFeedFailed, useFeedLoading, useWholeTicket } from '../../lib.ts'
import { githubRef, RefsCtx } from './refs.ts'
import { NotesCtx, type Notes as BoxNotes } from './notes.ts'
import { TurnsCtx, type Turns as ThreadTurns } from './turns.ts'
import { useMine } from '../../mine.ts'
import { answersOf, asksOf } from '../../now.ts'
import { explainPath, keepSame, useApi } from '../../query.ts'
import type { Intent, Understanding } from '../../../server/card.ts'
import { mapNodes, mapOf } from './mindmap.ts'
import { reads, useJoined } from '../../role.ts'
import {
  sayTo,
  useDiscussions,
  useWork,
  useWorkFeed,
  useWorkLoading,
  withTurns,
  WorkStrip,
  type Discussions,
} from '../../thread/Discussion.tsx'
import { nowOf } from '../../thread/Dock.tsx'
import { useBoardDomain } from './useBoardDomain.tsx'
import { lookOf, stateOfPr, wordOf, type Standing } from '../../../shared/workState.ts'
import { publishOnly, sayHeld } from '../../../shared/publish.ts'
import { usePublishPr } from '../../publishing.ts'
import { TITLE } from '../../thread/PrThread.tsx'
import { useStackNext } from '../../thread/StackNext.tsx'
import { useLaneActions } from '../../thread/Vitals.tsx'
import { queuedText } from '../../time.ts'
import { useToolCommands, type Command } from '../../ui/Slash.tsx'
import { groups } from './menu.ts'
import { cardMark, Details, named, StackRows, usePin, useSend, useVia } from './parts.tsx'
import { tileOf } from '../../thread/cards.ts'
import { againOf, useWriteAhead, PicturePeek, peekFacts, peekSays, viewOf, type Fact } from './Picture.tsx'
import { behindText } from './conflictText.ts'
import { Board, boardFocus, boardKeys, boardNodes, type BoardFoot } from './Board.tsx'
import type { Known } from './board.ts'
import { type WNode } from './whiteboard.ts'
import { concernsOf, progressOf, settled } from './feedback.ts'
import { modeOf } from './chatModes.ts'
import { placeOf, type Slide } from './slides.ts'
import { DOMAIN, MAP } from './boardPages.ts'
import { useBoardPage } from './useBoardPage.ts'
import { DetailList, nameOfChip, NoDescription, textOf, type MetaItem } from './Meta.tsx'
import { PostDialog, recommended } from './Post.tsx'
import { askOf, chipOf, ciRed, ciSay, ciText, ledgerLabel, plainAsk, sayOf, sayText } from './state.ts'
import { answerBox, goToChapter, useFrame, WorkLayout, type Mark, type PaneDef } from './WorkLayout.tsx'

// the panes that hang over the page: the stack, and what opens from the menu
// (the description, the ticket it ships, how it changed direction)
type Pane = 'stack' | 'description' | 'ticket' | 'turns'
const PANES: Pane[] = ['stack', 'description', 'ticket', 'turns']
type Place = { slide: Slide; pane?: Pane }
// the slide carries over to the next PR, per role (each role keeps its place), and sits in the URL (`pane`; an old `tab` link too)
const last: { at?: Place } = {}
const paramOf = (p: Place) => p.pane ?? (p.slide === 'board' ? 'board' : null)
const out = (url: string) => {
  window.open(url, '_blank', 'noreferrer')
}
type Row = Extract<MenuItem, { id: string }>
type AnyButton = ReactElement<{ act?: Act; armed?: boolean; children?: ReactNode }>

/** "Post review · 3 findings"; where the header is narrow the number alone (the state line under it says of what). */
const PostWords = ({ n }: { n: number }) => (
  <span>
    Post review · {n}
    <span className="work-wide"> {n === 1 ? 'finding' : 'findings'}</span>
  </span>
)
export function NextPrThread(given: PrThreadProps) {
  const props = { ...given, ticket: useWholeTicket(given.ticket) } // the ticket's whole description: the board carries its start
  const openTab = useRef<(t: 'explain' | 'check') => void>(undefined) // the hook's chips: both are the Board, the findings under its map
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
  const feedLoading = useFeedLoading(pr.id),
    feedFailed = useFeedFailed(pr.id)
  const held = useHeld()[pr.repo] // no machine can work on its application now: read only
  const hats = reads(useJoined())
  const [frame, size] = useFrame()
  const ultra = size === 'ultra' // (the context pane stands beside the page: its details and where the Board stands are in sight)

  const stack = pr.stack && pr.stack.length > 1 ? pr.stack : undefined
  const stackTarget = stack && `stack:${stack[0].repo}#${stack[0].number}`
  // Publish, in the header while there is something to send. Asked for from the menu where the next step is another one
  // (the agent asks, CI is red), it takes the header's place armed, its sentence beside it
  const [wanted, setWanted] = useState<string>()
  const pub = usePublishPr(pr, prs, wanted === pr.id)
  useEffect(() => {
    if (wanted === pr.id && pub.el.current) pub.press(true)
  }, [wanted])
  // every next step the stack's agents wait on, answered at once (two or more of its PRs waiting)
  const { card: stackNext, covers } = useStackNext({ stack: stack ?? [], prs, toast })

  const [place, setPlaceState] = useState<Place>(() => {
    const v = param('pane') ?? param('tab')
    // (?under=board: the pane a link opens lies over the Board, as it does when its tab is pressed there; a capture's)
    const at = v ? placeOf(v, PANES) : (last.at ?? { slide: 'activity' })
    return at.pane && param('under') === 'board' ? { ...at, slide: 'board' } : at
  })
  const setPlace = (p: Place) => {
    last.at = p
    setPlaceState(p)
    setParam('pane', paramOf(p))
    setParam('tab', null)
  }
  const setSlide = (s: Slide) => setPlace({ slide: s })
  // a pane opens over the slide you are on, and closing it leaves you there
  const setPane = (s?: Pane) => setPlace({ slide: place.slide, pane: s })
  const setOpen = (s: Pane) => setPane(s)
  openTab.current = (t) => {
    setDlg(undefined) // (the chips are in the Details dialog too)
    if (t === 'check') toFindings()
    else setSlide('board')
  }
  // a pane this PR or this role doesn't have: none
  const has = (p?: Pane) => (p === 'stack' ? !!stack : p === 'ticket' ? !!props.ticket : p === 'turns' ? !basic : true)
  const slide = place.slide,
    pane = has(place.pane) ? place.pane : undefined
  const pager = useBoardPage(pr.id, { on: slide === 'board', domainFirst: !hats.code && !!hats.domain })
  const checks = useCheck(pr.mine ? undefined : pr.id)
  // the findings of its review, under the Board's map: which one is chosen, and the way there (k, a chip of the details)
  const [findingAsked, setFound] = useState<string>()
  const [atFindings, setAtFindings] = useState(0)
  const toPage = (id: string) => {
    setPlace({ slide: 'board' })
    pager.go(id)
  }
  const toFindings = () => {
    toPage(MAP)
    setAtFindings((n) => n + 1)
  }

  const work = useWork(`pr:${pr.id}`)
  const prTalks = useDiscussions(`pr:${pr.id}`),
    stackTalks = useDiscussions(stackTarget)
  const target = `pr:${pr.id}`
  const talks = prTalks
  const send = useSend()
  // one way in, whatever it is doing: a running agent reads your words between steps, a queued one when it starts
  const steerMain = (text: string) => send(`/prs/${enc(pr.id)}/reply`, { text })
  const lane = useLaneActions({
    d: talks.d,
    target,
    onChange: talks.set,
    onSteer: steerMain,
    toast,
    mine: pr.mine,
  })
  // one chat for the whole Work: this PR's conversation and its other parts' (its ticket, its stack)
  // (shown whole: at the first of its parts, the conversation grew under the reader as the others came)
  const partsLoading = useWorkLoading(`pr:${pr.id}`, work),
    chatLoading = feedLoading || partsLoading || prTalks.wait || (!!stack && stackTalks.wait)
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
                  id: 'publish',
                  group: 'Next',
                  label: 'Publish',
                  hint: 'Pushes the fixes and posts the drafted replies',
                  confirm: true,
                  // (nothing counted here: a mark the page has not heard of is still collected and landed by the server)
                  run: () => (pub.on ? pub.send() : act('publish', 'Publishing: the fixes, then the replies')),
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
  // a question of the Domain page you are answering: the box is its answer box until your answer is on its card, or the
  // page is turned
  const [answerOn, setAnswerTo] = useState<{ key: string; title: string }>()
  const answerTo = slide === 'board' && pager.at === DOMAIN && !pane ? answerOn : undefined
  const slideRef = useRef(slide)
  slideRef.current = slide // (said on the Board: the agent may draw its answer there)
  const box = (
    <NextSteps
      more={() =>
        slideRef.current === 'board' && nextQ.data?.board
          ? {
              board: {
                keys: boardKeys(pr.id),
                ...(nextQ.data.board >= 2 && { tour: true, nodes: boardNodes(pr.id) }),
              },
            }
          : undefined
      }
      thread={`pr:${pr.id}`}
      attach={lane}
      route={answerTo ? undefined : route}
      commands={commands}
      stepper
      answering={answering || !!answerTo}
      asking={
        answerTo?.title ?? (asked ? plainAsk(questions[0] ?? flow.why ?? '') || 'the agent’s question' : undefined)
      }
      replyUrl={`/prs/${enc(pr.id)}/reply`}
      nextUrl={nextUrl}
      card={
        answerTo && {
          key: answerTo.key,
          agent: !!pr.mine,
          send: (text) =>
            api(`/prs/${enc(pr.id)}/${pr.mine ? 'notes/answer' : 'notes'}`, {
              text,
              box: answerTo.key,
              title: answerTo.title,
            }).then(() => {
              setAnswerTo(undefined)
              dock.say(pr.mine ? 'Sent to its agent, with the question' : 'Kept as a note', undefined, 'hint')
            }),
        }
      }
      offered={nextQ.data?.steps?.directions}
      toast={toast}
      placeholder={
        answering || answerTo
          ? 'Your answer…'
          : pr.closed
            ? `It is ${pr.merged ? 'merged' : 'closed'}: new work starts a new PR`
            : about && slide === 'board' && pager.at === MAP
              ? `Ask about ${about}…`
              : modeOf(slide, pane ?? (pager.at === DOMAIN ? DOMAIN : checks.length ? 'check' : undefined)).placeholder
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
  // (not over fixes held for Publish: they are sent first, and CI runs again on them)
  const own = stateOfPr(pr)
  const red = !busy && !asked && !pr.closed && !pr.merged && own.state !== 'publish' && ciRed(pr.ci, pr.status)
  const chip: Standing = pub.stage === 'publishing' ? { state: 'publishing' } : red ? { state: 'ci' } : chipOf(now, own)
  // when it asks, the chip says so and the sentence is the question itself (the box below is its answer box)

  // --- the one action, by the flow's next step ----------------------------------------------------------------------
  const [dlg, setDlg] = useState<'ways' | 'details'>()
  // (Publish alone, offered as a way: it is the header's button, said once)
  const directions = (nextQ.data?.steps?.directions ?? []).filter((d) => !pub.on || !publishOnly(d))
  // a step Concierge already offers as its own direction (Publish, Fix CI) is pressed there, with its other steps
  const byConcierge = (f: (m: OfferedStep) => boolean) =>
    directions.some((d) => d.by === 'concierge' && d.steps.some(f))
  const covered = next === 'fix-ci' && byConcierge((m) => m.action === 'fix-ci')
  const ways =
    directions.length > 0 ||
    !!nextQ.data?.go ||
    !!nextQ.data?.gone?.length ||
    !!nextQ.data?.pending ||
    !!nextQ.data?.replan
  const canStop = busy && !!now.stop && now.who !== 'concierge'
  const waiting = pr.awaiting ?? pr.unresolved ?? 0
  // the findings: listed under the Board's map; how many go out is the server's to say (crit's own review: its counts)
  const ofPr = { pr: pr.id },
    kept = useSignal('findings-to-post', ofPr) ?? 0,
    keptBlocking = useSignal('findings-blocking', ofPr) ?? 0,
    leftOut = useSignal('findings-dropped', ofPr) ?? 0
  const ownRead = !pr.mine && !!pr.crit?.findings
  const found = ownRead ? kept : (pr.crit?.aiComments ?? 0),
    blocking = ownRead ? keptBlocking : (pr.crit?.blocking ?? 0)
  const focusBox = () => {
    setTell(false)
    answerBox(frame)
  }
  const reading = useVia(markRead),
    putAway = useVia(() => act('op/dismiss', 'Put away'))
  // the flow's own button for a step (usePrThread's, with its write, its confirm and what it lacks), at the slot's size
  // and with the slot's words; armed for its second click it says its own
  const fit = (node: ReactNode, label: string | undefined, tip?: string): { node: ReactNode; act?: Act } => {
    // (a step with a second way beside its main one is a fragment: its first button is the main one)
    const all = isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment ? node.props.children : node
    const el = Children.toArray(all).find(isValidElement) as AnyButton | undefined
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
    // (named by what it acts on, as its row in the list is: rowAct.ts)
    run: pr.mine
      ? job
        ? 'Revise again'
        : waiting
          ? `Revise ${waiting === 1 ? '1 thread' : `${waiting} threads`}`
          : 'Run revise'
      : job
        ? 'Review again'
        : 'Run review',
    finalize: 'Finish comments',
    fix: waiting ? `Fix ${waiting === 1 ? 'the thread' : `${waiting} threads`}` : 'Do the work left',
    'fix-ci': 'Fix CI',
    retry: 'Try again',
    rerequest: 'Ask to re-review',
    'restart-crit': 'Restart crit',
    'retry-op': 'Run it again',
  }
  const ownStep = !busy && !!next && next !== 'answer' && next !== 'cancel' && next !== 'publish' && !covered
  // what the primary button names is not said again: where it asks for the verdict the sentence is what the review found,
  // where the feedback waits it is how many threads (crit's header chip then keeps its word and its tone, without the count)
  const foundText = `${saySignal('findings-to-post', found)}${blocking ? `, ${saySignal('findings-blocking', blocking)}` : ''}`
  const foundWhy =
    !asked && now.who === 'you' && !busy && next === 'post' && found
      ? `${found} finding${found === 1 ? '' : 's'}${blocking ? `, ${blocking} blocking` : ', none blocking'}`
      : // (the threads that wait are counted on the button itself, when it is the first revise: said once)
        !asked && now.who === 'you' && pr.mine && next === 'run' && waiting && job
        ? `${waiting} review thread${waiting === 1 ? '' : 's'} to answer`
        : undefined
  const said_ =
    pub.stage === 'publishing'
      ? { ...sentence, lead: 'Pushing the fixes, then the replies', rest: '' }
      : own.state === 'publish' && !busy && !asked
        ? { ...sentence, lead: 'Held until you press Publish', rest: '' }
        : asked
          ? askOf(questions.length ? questions : flow.why ? [flow.why] : [], sentence)
          : foundWhy
            ? { ...sentence, lead: foundWhy }
            : sentence
  const header = red ? ciSay(said_, pr.ci) : said_
  const link = (label: ReactNode, icon: LucideIcon, go: () => void, tip?: string) => ({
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
                  found ? <PostWords n={found} /> : 'Post review',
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
                  : covered
                    ? {
                        ...link(
                          'Fix CI…',
                          Wand,
                          () => setDlg('ways'),
                          'Concierge offers it with its steps: pick what goes along, then Go',
                        ),
                        id: 'fix-ci',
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
  // Stop stands in the box, before its controls, not in the header
  const stop =
    chosen.node && isValidElement(chosen.node) && chosen.id === 'cancel'
      ? cloneElement(chosen.node as ReactElement<Record<string, unknown>>, {
          tone: undefined,
          variant: 'outline',
          className: undefined,
          size: 'md',
          children: 'Stop', // (its word, always: a square alone beside Send could be read as Send)
          label: undefined,
          tip: 'Stop the agent',
          tipSide: 'top',
          why: 'above',
        })
      : undefined
  // it asks one thing and listed its answers: they stand where the main button would
  const answers = answersOf(nextQ.data)
  const primary = stop
    ? undefined
    : (chosen.node ??
      (answers.length ? (
        <Answers answers={answers} send={steerMain} failed={(why) => toast(why, 'error')} />
      ) : undefined))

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
      label: 'Publish…',
      icon: Upload,
      hint: `${sayHeld(pr.held)}: the header says what goes, and asks first`,
      onSelect: () => setWanted(pr.id),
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
          keys: K.itemCrit,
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
          ...(sayHeld(pr.held) && !pub.on ? ['publish'] : []),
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
        { id: 'github', label: 'Open on GitHub', icon: GithubMark, keys: K.itemGithub, onSelect: () => out(pr.url) },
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
                keys: K.itemResume,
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
          hint: pin.on ? undefined : 'Keeps it on top of the list',
          onSelect: pin.toggle,
        },
        {
          id: 'dismiss',
          label: 'Hide until requested again',
          icon: EyeOff,
          onSelect: () => void act('dismiss', 'Hidden until requested again'),
        },
        ...(!ultra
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
      // the value, not the name again: "Crit: not started", "Crit: 2 blocking"
      const said = /stopped|not started/.test(label) ? label.replace(/^crit\s*/i, '') : 'Reviewed'
      return {
        name,
        node: cloneElement(c as ReactElement<Record<string, unknown>>, { key: `c${i}`, tone, label: said }),
      }
    }
    if (basic && isValidElement(c) && /\$\d/.test(label)) {
      // the run's chip keeps its time and drops the dollars
      const said = label.replace(/\s·\s\$\d[\d.]*/, '')
      return {
        name,
        node: cloneElement(c as ReactElement<Record<string, unknown>>, { key: `c${i}`, label: said }),
      }
    }
    return { name, node: c }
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
    ...pick('Crit'),
    { name: 'Target', node: <span key="target">{pr.base}</span> },
    ...(red
      ? []
      : [{ name: 'CI', node: <span key="ci">{ciText(pr.ci, pr.status).text.replace('Not known', 'Unknown')}</span> }]),
    ...chipItems.filter((m) => m.name !== 'Size' && m.name !== 'Crit'),
    ...(work && work.members.length > 1
      ? [
          {
            name: 'The work',
            node: (
              <WorkStrip
                wrap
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

  // the cards (Intent and Understanding) are the Board's map: written, and written again, from its boxes
  const write = useAct(() =>
    (api('/discussions/refresh', { target, member: `pr:${pr.id}` }) as Promise<Discussions>).then(talks.set),
  )
  useWriteAhead(pr.id, slide === 'board', talks.d, write)
  // --- what the Board knows of the change: its explanation (the boxes' answers, the minute), where it stands ----------
  const ex = useApi<{
    overlay?: Overlay
    nodes?: Known['nodes']
    stale: boolean
    rests?: Rest[]
    task?: { state: string; step?: string } // its explanation being written (again) now: queued or running
  }>(explainPath(pr), {
    placeholderData: keepSame(`/prs/${enc(pr.id)}/explain`),
  })
  const biz = ex.data?.overlay?.business
  // the map was written from things that have since changed (server: deps.ts): the Board says so in its head, with the
  // way to write it again (kit/Rests.tsx)
  const remap = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}).then(() => ex.refetch()))
  // what the Board shows is being written again right now, by a run you did not start (the map is written ahead, and
  // again when the change moves): the Board says so in its head while it lasts, so new boxes never arrive unannounced
  const task = ex.data?.task,
    explaining = remap.pending || task?.state === 'queued' || task?.state === 'running',
    cardsWriting = write.pending || [talks.d?.intent, talks.d?.understanding].some((c) => tileOf(c).state === 'writing')
  const updating = cardsWriting
    ? {
        words: 'Writing the map',
        tip: 'An agent is writing what this change is and how it works. The boxes fill in as it goes.',
      }
    : explaining
      ? {
          words: task?.state === 'queued' ? 'Map update queued' : 'Updating the map',
          tip: task?.step ?? 'An agent is reading the change again. The boxes update when it ends.',
        }
      : undefined
  const facts = prFacts(pr)
  // what it is in one minute: said by the map's root, first (none until it is explained)
  const minute = biz && [biz.headline, biz.what].filter(Boolean).join('. ') + (biz.risk ? ` · ${biz.risk} risk` : '')
  const marks = [cardMark(talks.d?.intent), cardMark(talks.d?.understanding)]
  const open = marks.reduce((n, m) => n + (m.count ?? 0), 0)
  const pictureMark: Mark | undefined =
    ownRead && found
      ? {
          dot: blocking ? 'fail' : 'wait',
          signal: { name: 'findings-to-post', scope: ofPr },
          word: foundText,
          tip: foundText,
        }
      : open
        ? {
            dot: 'wait',
            count: open,
            word: `${open} question${open === 1 ? '' : 's'} still open`,
            tip: `${open} question${open === 1 ? '' : 's'} still open`,
          }
        : marks.some((m) => m.dot === 'run')
          ? { dot: 'run', word: 'being written', tip: 'Being written' }
          : marks.some((m) => m.dot)
            ? {
                dot: marks.find((m) => m.dot)!.dot,
                word: marks.find((m) => m.dot)!.word,
                tip: marks.find((m) => m.dot)!.tip,
              }
            : undefined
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
    [pr.threads, pr.waitingRefs, pr.replied, pr.fixWaiting, pr.fixLandedAt, pr.avatars, pr.turns],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  const prog = progressOf(concerns)
  // your turns on its review threads (server/threads.ts): held as you write them, sent to its agent together
  const heldTurns = Object.values(pr.turns ?? {}).reduce((n, t) => n + t.turns.filter((x) => x.held).length, 0)
  // (a file a box names is read at this pull request's head on GitHub)
  const refAt = useCallback(
    (file: string, lines?: string) => githubRef(pr.repo, pr.headSha, file, lines),
    [pr.repo, pr.headSha],
  )
  const boxNotes = useMemo<BoxNotes>(
    () => ({
      list: pr.notes ?? [],
      held: (pr.notes ?? []).filter((n) => n.held).length,
      at: `/prs/${enc(pr.id)}/notes`,
      agent: !!pr.mine,
    }),
    [pr.notes, pr.id, pr.mine],
  )
  const turns = useMemo<ThreadTurns>(() => ({ held: heldTurns, at: `/prs/${enc(pr.id)}/threads` }), [pr.id, heldTurns])
  // the Board: the work as a map of its terms (mindmap.ts); each concern pinned to what it criticises
  const iView = viewOf<Intent>(talks.d?.intent),
    understanding = viewOf<Understanding>(talks.d?.understanding)
  const nodes = useMemo((): WNode[] => {
    const root = mapOf({
      title: pr.title,
      intent: iView,
      understanding,
      ticket: props.ticket && { id: props.ticket.id, title: props.ticket.title },
      checks: (pr.ci?.failing ?? []).map((f) => ({ name: f, tone: 'fail' as const })),
      ci: ci.tone,
      forwardPanel: true,
      forward: (nextQ.data?.steps?.directions ?? []).map((d) => ({
        title: d.title,
        recommended: d.recommended,
        steps: (d.steps ?? []).map((s) => s.text),
      })),
      writing: write.pending || tileOf(talks.d?.understanding).state === 'writing',
      write: { label: 'Write it', go: () => void write.run() },
    })
    const { nodes: ns } = mapNodes(root, concerns, checks)
    const again = againOf(talks.d, write, basic)
    // who reviews, on the Solution: approved with a green mark, asked for changes with a red one; and how much is settled
    return ns.map((n) =>
      n.key === 'solution'
        ? {
            ...n,
            people: (pr.verdicts ?? []).map((v) => ({ login: v.who, avatar: pr.avatars?.[v.who], state: v.state })),
            ...(prog.all && { bar: prog.segs }),
          }
        : n.key === 'work'
          ? {
              ...n,
              ...(minute && { body: [`**In one minute** ${minute}`, n.body].filter(Boolean).join('\n\n') }),
              ...(again && { open: again }),
            }
          : n,
    )
  }, [
    write.pending,
    talks.d,
    basic,
    pr.title,
    iView,
    understanding,
    props.ticket,
    nextQ.data,
    stack,
    pr.ci?.failing,
    ci.tone,
    concerns,
    prog,
    pr.verdicts,
    pr.avatars,
    talks.d,
    minute,
    checks,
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
      ownPublish={pub.on}
      onDecide={compose}
      idle={now.line}
      action={primary}
    />
  )
  const domain = useBoardDomain(`/prs/${enc(pr.id)}/domain`, {
    eye: hats.domain,
    asked: slide === 'board' && pager.at === DOMAIN && pager.asked,
    answering: answerTo?.key,
    onAnswer: (q) => {
      setAnswerTo({ key: q.key, title: q.title })
      requestAnimationFrame(() => focusDock('mode'))
    },
  })
  const chosenFinding = pickFinding(checks, findingAsked)
  const fileOf = (f: { path?: string; line?: number; end?: number }) =>
    f.path ? refAt(f.path, f.line ? `${f.line}${f.end && f.end !== f.line ? `-${f.end}` : ''}` : undefined) : undefined
  // (how many there are comes with the pull request: the list has its height before its rows are read)
  const sent = ownRead ? pr.crit?.findings : undefined,
    rows = checks.length || (sent ? sent.toPost + sent.dropped : 0)
  const foot: BoardFoot | undefined =
    rows && !pr.mine
      ? {
          height: (h) => listRoom(rows, h),
          lit: chosenFinding && findingKey(chosenFinding.id),
          laneless: !directions.length && !asked,
          owns: (k) => findingOf(k) !== undefined,
          onPick: (k) => setFound(findingOf(k)),
          asked: atFindings,
          node: (wide) =>
            !chosenFinding ? (
              <FindingsWait rows={rows} />
            ) : (
              <Findings
                id={pr.id}
                list={checks}
                chosen={chosenFinding}
                onChoose={setFound}
                fileAt={fileOf}
                wide={wide}
                focusAt={atFindings}
              />
            ),
        }
      : undefined
  const picture = (
    <div className="work-board">
      <RestsScope
        rests={ex.data?.rests ?? []}
        stale={!!ex.data?.stale}
        what="map"
        busy={remap.pending}
        update={async () => void (await remap.run())}
      >
        <TurnsCtx.Provider value={turns}>
          <RefsCtx.Provider value={refAt}>
            <NotesCtx.Provider value={boxNotes}>
              <Board
                nodes={nodes}
                map
                pager={pager}
                domain={domain}
                foot={foot}
                known={known}
                feed={all}
                working={working}
                since={now.since ?? job?.startedAt}
                subject={pr.id}
                looking={slide === 'board'}
                updating={updating}
                loading={talks.wait || feedLoading}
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
            </NotesCtx.Provider>
          </RefsCtx.Provider>
        </TurnsCtx.Provider>
      </RestsScope>
    </div>
  )

  // --- the panes ---------------------------------------------------------------------------------------------------
  const panes: PaneDef[] = [
    ...(stack
      ? [
          {
            id: 'stack',
            label: 'Stack',
            title: `The stack, ${items.length} PRs`,
            icon: Layers,
            keys: K.paneStack,
            counts: true,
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
              <Stack gap={3} className="work-pane work-pane-pad">
                {stackNext}
                <StackRows items={items} current={pr.id} onOpen={openItem} />
              </Stack>
            ),
          },
        ]
      : []),
    {
      id: 'description',
      label: 'Description',
      title: 'The author’s description',
      icon: FileText,
      body: (
        <div className="work-pane work-pane-pad">
          {pr.hasBody ? (
            <Description pr={pr} flush />
          ) : (
            <NoDescription where="Open on GitHub" go={() => window.open(pr.url, '_blank', 'noreferrer')} />
          )}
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
              <div className="work-pane work-pane-pad">
                {props.ticket.description.trim() ? (
                  <Md text={props.ticket.description} />
                ) : (
                  <NoDescription
                    where={props.ticket.url?.includes('github.com') ? 'Open on GitHub' : 'Open in Linear'}
                    go={() => window.open(props.ticket!.url, '_blank', 'noreferrer')}
                  />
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
        <div className="work-pane work-pane-pad">
          <Turns pr={pr} />
        </div>
      ),
    }),
  ]

  return (
    <>
      <WorkLayout
        frame={frame}
        subject={pr.id}
        loading={chatLoading}
        held={held}
        follow={`${pr.id}:${count}:${pr.status}:${next}`}
        back={{ label: 'All reviews', go: onBack }}
        crumb={{ text: `${pr.repo.split('/')[1]}#${pr.number}`, href: pr.url, tip: 'Open on GitHub' }}
        name={pr.title}
        stop={stop}
        publish={pub}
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
        chip={chip}
        say={ownRead && foundWhy && !red ? { lead: <FindingsLine pr={pr.id} />, rest: '', time: '' } : header}
        statusWait={nextQ.loading}
        sayTip={sayText(header)}
        ledger={busy && steps ? { label: ledgerLabel({ todos, go: nextQ.data?.go }), body: doNext } : undefined}
        canStop={canStop}
        details={metaItems}
        slide={slide}
        onSlide={setSlide}
        turn={pager.turner}
        primaryLong={ownRead}
        also={[
          { id: DOMAIN, label: 'Domain', go: () => toPage(DOMAIN) },
          ...(checks.length ? [{ id: 'check', label: 'Findings', key: K.paneCheck, go: toFindings }] : []),
        ]}
        pictureMark={pictureMark}
        picture={picture}
        picturePeek={peekFacts(facts).length ? <PicturePeek facts={peekFacts(facts)} /> : undefined}
        peekSays={peekSays(facts)}
        live={{
          feed: all,
          working,
          since: now.since ?? job?.startedAt,
          tone: lookOf(chip.state).tone,
          label: wordOf(chip),
          line: working && now.who === 'agent' ? now.line : undefined,
          detail: working && now.state === 'queued' ? now.detail : undefined,
        }}
        panes={panes}
        pane={pane}
        onPane={(id) => setPane(id as Pane | undefined)}
        ask={
          answerTo
            ? { q: answerTo.title, on: true, set: (on) => !on && setAnswerTo(undefined) }
            : asked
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
        {/* (while it is read the conversation's own still bars stand over the page: ui/Thread.tsx) */}
        <Slot
          hold={false}
          state={count > 0 ? 'ready' : feedFailed.error ? 'failed' : feedLoading ? 'loading' : 'empty'}
          loading={<span hidden />}
          failed={<ErrorState title="Couldn’t read the activity" error={feedFailed.error} retry={feedFailed.again} />}
          empty={
            <Empty {...{ title: pr.mine ? 'Nothing has run on this PR yet' : 'No agent has looked at this PR yet' }} />
          }
        >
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
        </Slot>
      </WorkLayout>
      <Dialog {...named('Ways forward', sayText(sentence))} open={dlg === 'ways'} onClose={() => setDlg(undefined)}>
        {dlg === 'ways' && <div className="h-72">{nextPanel}</div>}
      </Dialog>
      <Details open={dlg === 'details'} onClose={() => setDlg(undefined)}>
        {dlg === 'details' && <DetailList items={metaItems} />}
      </Details>
      {submit && (
        <PostDialog
          pr={pr}
          found={found}
          dropped={leftOut}
          pick={submit}
          onClose={() => setSubmit(undefined)}
          toast={toast}
        />
      )}
    </>
  )
}

/** Where a PR stands, in a few words each (what the overview said): its review or its findings, its checks, its base. */
function prFacts(pr: PrThreadProps['pr']): Fact[] {
  const approved = (pr.verdicts ?? []).filter((v) => v.state === 'APPROVED').length,
    asked = (pr.verdicts ?? []).length
  const changes = (pr.verdicts ?? []).filter((v) => v.state === 'CHANGES_REQUESTED').map((v) => v.who)
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  return [
    ...(pr.mine
      ? [
          // the review is the Details block's ("Who reviews"); an answer owed is the header's sentence
          ...(changes.length
            ? []
            : [
                {
                  k: 'Review',
                  tone: asked && approved === asked ? 'ok' : asked ? 'wait' : 'idle',
                  text: asked ? `${approved} of ${asked} approved` : 'No reviewer yet',
                } as Fact,
              ]),
          // (the threads you owe an answer are the header's sentence; the open ones are the Board's)
          ...(pr.awaiting || !pr.unresolved
            ? []
            : [{ k: 'Threads', tone: 'idle', text: n(pr.unresolved, 'open thread') } as Fact]),
        ]
      : []),
    // (CI and the branch it goes into are Details: names and values)
    ...(pr.behindBase || pr.predictedConflict?.length
      ? [{ k: 'Base', tone: 'wait', text: behindText(pr.predictedConflict) } as Fact]
      : []),
  ]
}
