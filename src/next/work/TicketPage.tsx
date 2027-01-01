// The ticket page in the next design: everything the current one knows and can do (useTicketThread), said once. One
// status chip and one sentence in the header, one action chosen by where the ticket stands, the rest behind "more";
// the conversation in the page's one scroll, the box on the floor.
import { Answers } from './Answers.tsx'
import { Swap } from '../../design/Swap.tsx'
import {
  Bookmark,
  FileText,
  FolderGit2,
  GitPullRequest,
  Layers,
  ListChecks,
  Moon,
  Play,
  RotateCcw,
  Rows3,
  Shapes,
  Split,
  Square,
  SquareKanban,
  SquareTerminal,
  Upload,
} from 'lucide-react'
import { GithubMark, LinearMark } from '../../design/Brand.tsx'
import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { Now } from '../../../server/contract.ts'
import { useAct } from '../../act.ts'
import { ActivityFeed, FeedMode } from '../../components/ActivityFeed.tsx'
import { handoverBox, localOnly, useTicketThread, type TicketThreadProps } from '../../components/ExecDetail.tsx'
import { groupOf, PHASE_LABEL } from '../../components/ExecList.tsx'
import { handedPlaceholder } from '../../components/Handed.tsx'
import { missingTitle } from '../../components/Missing.tsx'
import { movesUnder, useNext } from '../../components/Moves.tsx'
import { usePublish } from '../../components/PublishSwitch.tsx'
import { NextPanel } from './Next.tsx'
import { pathOf } from './path.ts'
import { SectionHeadings } from '../../components/NextPanel.tsx'
import { NextSteps } from '../../components/NextSteps.tsx'
import { StackNav } from '../../components/StackNav.tsx'
import { ActBtn, Btn, Button, Why } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import { Empty, ErrorState } from '../../design/Empty.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Md } from '../../components/Md.tsx'
import { Tip } from '../../design/Tip.tsx'
import { appendDraft } from '../../draft.ts'
import { Stack } from '../../design/layout/Stack.tsx'
import { focusDock } from '../dock/dom.ts'
import { useHeld } from '../../held.ts'
import { adv, useBasic } from '../../level.ts'
import { api, enc, param, setParam, useFeedFailed, useFeedLoading, useWholeTicket } from '../../lib.ts'
import { useMine } from '../../mine.ts'
import { answersOf, asksOf } from '../../now.ts'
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
import { phaseDoing } from '../../phases.ts'
import { lookOf, stateOfTicket, wordOf } from '../../../shared/workState.ts'
import { YOURS } from '../../thread/TicketThread.tsx'
import { useLaneActions } from '../../thread/Vitals.tsx'
import { queuedText } from '../../time.ts'
import { useToolCommands, type Command } from '../../ui/Slash.tsx'
import { DetailList, nameOfChip, NoDescription, textOf, type MetaItem } from './Meta.tsx'
import { cardMark, Details, named, usePin, useSend, useVia } from './parts.tsx'
import { tileOf } from '../../thread/cards.ts'
import { againOf, useWriteAhead, PicturePeek, peekFacts, peekSays, viewOf, type Fact } from './Picture.tsx'
import { mapNodes, mapOf } from './mindmap.ts'
import type { Intent, Understanding } from '../../../server/card.ts'
import { Board, boardKeys, boardNodes } from './Board.tsx'
import { changeNodes, type WNode } from './whiteboard.ts'
import { gist } from './board.ts'
import type { Overlay } from '../../../server/explain.ts'
import { useApi } from '../../query.ts'
import { ago } from '../../time.ts'
import { modeOf } from './chatModes.ts'
import { placeOf, type Slide } from './slides.ts'
import { DOMAIN, MAP } from './boardPages.ts'
import { useBoardPage } from './useBoardPage.ts'
import { askOf, chipOf, ledgerLabel, plainAsk, sayOf, sayText } from './state.ts'
import { groups } from './menu.ts'
import { goToChapter, useFrame, WorkLayout, type Mark, type PaneDef } from './WorkLayout.tsx'

// the pane that hangs over the page: the whole ticket
type Pane = 'ticket'
const PANES: Pane[] = ['ticket']
type Place = { slide: Slide; pane?: Pane }
let last: Place | undefined // the slide carries over to the next ticket, and sits in the URL (`tpane`; an old `tab` link too)
const paramOf = (p: Place) => p.pane ?? (p.slide === 'board' ? 'board' : null)

export function NextTicketThread(given: TicketThreadProps) {
  const props = { ...given, t: useWholeTicket(given.t) } // its whole texts: the board carries their start
  // what is happening and what comes next, read once for the page from its run
  const nextUrl = given.t.run ? `/exec/${given.t.run.id}/next` : undefined
  const nextQ = useNext(nextUrl)
  const said = nextQ.data?.now?.line ? nextQ.data.now : undefined
  const x = useTicketThread({ ...props, said })
  const basic = useBasic()
  const {
    t,
    toast,
    run,
    siblings,
    prItems,
    onOpenLinked,
    runIt,
    running,
    act,
    missing,
    chips,
    openPr,
    stackNav,
    panelBody,

    asking,
    runAsks,
    next,
  } = x
  // a task held in Concierge (server/drafts.ts) has no page in a tracker: where the others open theirs, it is published,
  // and the page goes on under the ticket it became
  const draft = t.source === 'draft'
  const publishTask = useAct(() => api(`/drafts/${encodeURIComponent(t.id)}/publish`, {}) as Promise<{ id: string }>, {
    onDone: (r) => {
      toast(`${r.id} made: this task is that ticket now`)
      onOpenLinked({ kind: 'ticket', id: r.id, label: r.id, title: t.title, agent: 'none' })
    },
  })
  const outLabel = draft ? 'Make it a ticket' : t.source === 'github' ? 'Open on GitHub' : 'Open in Linear'
  const OutMark = t.source === 'github' ? GithubMark : LinearMark
  const out = () => (draft ? void publishTask.run() : open_(t.url))
  const feed = useMine(`ticket:${t.id}`, x.feed) // with your words still on their way: shown the moment you send them
  const feedLoading = useFeedLoading(`ticket:${t.id}`),
    feedFailed = useFeedFailed(`ticket:${t.id}`)
  const heldRepos = useHeld()
  const held = t.repo ? heldRepos[t.repo] : undefined // no machine can work on its application now: read only
  const lens = reads(useJoined())
  const [frame, size] = useFrame()
  const ultra = size === 'ultra' // (the context pane, with the details, stands beside the page)

  const [place, setPlaceState] = useState<Place>(() => {
    const v = param('tpane') ?? param('tab')
    const at = v ? placeOf(v, PANES) : (last ?? { slide: 'activity' })
    // (?under=board: the pane was opened from the Board, as on a pull request's page)
    return at.pane && param('under') === 'board' ? { ...at, slide: 'board' } : at
  })
  const setPlace = (p: Place) => {
    last = p
    setPlaceState(p)
    setParam('tpane', paramOf(p))
    setParam('tab', null)
  }
  const setSlide = (s: Slide) => setPlace({ slide: s })
  const setPane = (s?: Pane) => setPlace({ slide: place.slide, pane: s })
  const setOpen = (s: Pane) => setPane(s)
  const slide = place.slide,
    pane = place.pane
  const pager = useBoardPage(t.id, { on: slide === 'board', domainFirst: !lens.code && !!lens.domain })

  // its PRs (and theirs, and their stack) are one Work with it: the same cards on every part
  const work = useWork(`ticket:${t.id}`)
  const target = work && work.members.length > 1 ? work.target : `ticket:${t.id}`
  const talks = useDiscussions(target, `ticket:${t.id}`)
  // (shown whole: at the first of its parts, the conversation grew under the reader as the others came)
  const partsLoading = useWorkLoading(`ticket:${t.id}`, work),
    chatLoading = feedLoading || partsLoading || talks.wait
  const all = useWorkFeed(`ticket:${t.id}`, work, withTurns(feed, talks.d)) // one conversation: the run's work and the discussions' turns
  const count = all.filter((a) => a.kind !== 'section').length
  const intent = talks.d?.intent
  const publishOn = usePublish()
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
  // what `/` in the box offers: its next steps, the ticket and its PRs, and every tool
  const tools = useToolCommands(`/exec/tickets/${t.id}`, `${t.busy}:${run?.id}:${run?.state}`, toast, 'ticket')
  const openItem = (p: (typeof prItems)[number]) =>
    onOpenLinked(p.linked ?? { kind: 'pr', id: p.id, label: p.ref, title: p.title, agent: 'none' })
  const canRun = !!t.repo && !missing.length
  const commands: Command[] = [
    ...(t.busy
      ? [{ id: 'cancel', group: 'Next', label: 'Stop the run', run: () => act('cancel', 'Run stopped') }]
      : canRun
        ? [
            {
              id: 'run',
              group: 'Next',
              label: run ? 'Run it again' : 'Run it',
              hint: `Starts the exec command on ${t.id}`,
              run: runIt,
            },
          ]
        : []),
    { id: 'ticket', group: 'Read', label: `Read ${t.id}`, run: () => setOpen('ticket') },
    ...prItems.map((p) => ({
      id: `pr:${p.id}`,
      group: 'Open',
      label: `Open ${p.ref} in Review`,
      hint: p.title,
      run: () => openItem(p),
    })),
    ...(run && !basic
      ? [
          {
            id: 'resume',
            group: 'Open',
            label: 'Resume the session in Terminal',
            run: () => act('resume-terminal', 'Opened the session in Terminal'),
          },
        ]
      : []),
    {
      id: 'linear',
      group: 'Open',
      label: outLabel,
      run: out,
    },
    ...tools,
  ]
  const send = useSend()
  const steerMain = (text: string) =>
    send(
      t.busy || !run || !(run.state === 'done' || run.state === 'failed')
        ? `/exec/tickets/${t.id}/steer`
        : `/exec/${run.id}/reply`,
      { text },
    )
  const lane = useLaneActions({ d: talks.d, target, onChange: talks.set, onSteer: steerMain, toast })
  const handedBack = !!run && !t.busy && (run.state === 'done' || run.state === 'failed')
  // handed over to its PR: new words are routed to the PR's agent or a new PR stacked on it
  const handed = !t.busy ? t.handed : undefined
  const asked = !t.busy && !handed && (runAsks || asking)
  const onLinear = !!asking && !runAsks
  // when it asks, the box is the answer box; one link tells the agent something else instead (and back)
  const [tell, setTell] = useState(false)
  useEffect(() => {
    if (!asked) setTell(false)
  }, [asked])
  const answering = !!asked && !tell

  const [about, setAbout] = useState<string>() // the Board's box you are on: the box asks about it
  const slideRef = useRef(slide)
  slideRef.current = slide // (said on the Board: the agent may draw its answer there)
  const asking_ = onLinear ? (t.lastComment ? [t.lastComment.body] : []) : asked ? asksOf(nextQ.data) : []
  const answers = answersOf(nextQ.data)
  const box = (
    <NextSteps
      more={() =>
        slideRef.current === 'board' && nextQ.data?.board
          ? { board: { keys: boardKeys(t.id), ...(nextQ.data.board >= 2 && { tour: true, nodes: boardNodes(t.id) }) } }
          : undefined
      }
      thread={`ticket:${t.id}`}
      attach={lane}
      route={route}
      commands={commands}
      stepper
      answering={answering}
      asking={asked ? plainAsk(asking_[0] ?? '') || 'the agent’s question' : undefined}
      handover={handed ? handoverBox(t) : undefined}
      nextUrl={nextUrl}
      offered={nextQ.data?.steps?.directions}
      toast={toast}
      replyUrl={!handed && handedBack ? `/exec/${run.id}/reply` : `/exec/tickets/${t.id}/steer`}
      placeholder={
        handed
          ? handedPlaceholder(handed)
          : answering
            ? 'Your answer…'
            : onLinear
              ? 'Or tell the agent instead…'
              : about && slide === 'board' && pager.at === MAP
                ? `Ask about ${about}…`
                : modeOf(slide, pane ?? (pager.at === DOMAIN ? DOMAIN : undefined)).placeholder
      }
    />
  )
  const phase =
    [
      run?.phase && (PHASE_LABEL[run.phase] ?? run.phase),
      t.background ? `${t.background} running in the background` : '',
    ]
      .filter(Boolean)
      .join(' · ') || undefined
  // the page's own reading of now, for the moment before /next has said its own (and for a ticket with no run yet)
  const own = stateOfTicket(t, groupOf(t).id)
  const fallback: Now = t.busy
    ? {
        who: 'agent',
        state: t.queued ? 'queued' : 'working',
        line: t.queued ? 'Queued' : 'The agent is working',
        detail: t.queued ? queuedText(t.queued) : phase,
        since: t.queued ? undefined : run?.startedAt,
        stop: true,
        tone: 'run',
      }
    : handed
      ? {
          who: 'nobody',
          state: 'waiting',
          line: `Handed over to #${handed.main}${handed.to.length > 1 ? ' and its stack' : ''}`,
          tone: 'idle',
        }
      : runAsks || asking
        ? {
            who: 'you',
            state: 'asks',
            line: onLinear ? 'The agent asks you on Linear' : 'The agent asks you',
            tone: 'wait',
          }
        : run?.state === 'failed' && next === 'run'
          ? {
              who: 'nobody',
              state: 'failed',
              line: `The agent's run failed${run.error ? `: ${run.error}` : ''}`,
              tone: 'fail',
            }
          : next === 'pr' && own.state === 'reviewers' // its PR is open and green: its reviewers have it, as the lists say
            ? { who: 'reviewers', state: 'waiting', line: 'Its PR is open and green', tone: 'idle' }
            : next
              ? { who: 'you', state: 'ready', line: YOURS[next](t), tone: 'wait' }
              : { who: 'nobody', state: 'done', line: 'Nothing waits on you', tone: 'ok' }
  const now = nowOf(nextQ, fallback),
    driver = nextQ.data?.driver
  const here = run ? [`exec:${run.id}`, run.id, `ticket:${t.id}`] : [`ticket:${t.id}`]
  const sentence = sayOf(now, driver && !here.includes(driver.key) ? driver.label : undefined)
  const chip = chipOf(now, own)
  // when it asks, the chip says so and the sentence is the question itself (the box below is its answer box)

  // --- the one action, by where the ticket stands -------------------------------------------------------------------
  const [dlg, setDlg] = useState<'ways' | 'step' | 'details'>()
  const directions = nextQ.data?.steps?.directions ?? []
  const canStop = t.busy && !!now.stop && now.who !== 'concierge'
  const stopping = useVia(() => act('cancel', 'Run stopped'))
  const tending =
    t.bucket === 'tend' ? (t.prs.find((p) => p.ci === 'failure') ?? t.prs.find((p) => p.openThreads)) : undefined
  // the PR it waits on says why in the sentence (what the button names is not repeated, nor the chip's "your move")
  const tendWhy =
    tending &&
    (tending.ci === 'failure'
      ? `#${tending.number}: CI is failing`
      : `#${tending.number}: ${tending.openThreads} open review thread${tending.openThreads === 1 ? '' : 's'}`)
  const header = asked
    ? askOf(asking_, onLinear ? { ...sentence, lead: `${sentence.lead} on Linear` } : sentence)
    : next === 'tend' && tendWhy && now.who === 'you'
      ? { ...sentence, lead: tendWhy }
      : sentence
  const handedPr = handed && [...t.prs, ...t.closedPrs].find((p) => p.number === handed.main)
  const local = localOnly(t)
  // the PR the primary button opens, when it opens one
  const opens = handed
    ? handedPr && `${handedPr.repo}#${handedPr.number}`
    : next === 'tend' && tending
      ? `${tending.repo}#${tending.number}`
      : next === 'pr' && t.pr
        ? `${t.pr.repo}#${t.pr.number}`
        : undefined
  const ways =
    !!nextUrl &&
    !!run &&
    (directions.length > 0 ||
      !!nextQ.data?.go ||
      !!nextQ.data?.gone?.length ||
      !!nextQ.data?.pending ||
      !!nextQ.data?.replan)
  // Stop stands in the box, before its controls, not in the header
  const stop: ReactNode = canStop ? (
    <Btn variant="outline" size="md" icon={Square} act={stopping} why="above" tip="Stop the agent" tipSide="top">
      Stop
    </Btn>
  ) : undefined
  const primary: ReactNode = t.busy ? undefined : handed ? (
    handedPr && (
      <Button
        variant="primary"
        size="sm"
        icon={GitPullRequest}
        tip={`Its agent has the next steps: ${handedPr.title ?? ''}`}
        onClick={() => openPr(handedPr)}
      >
        Open #{handed.main}
      </Button>
    )
  ) : next === 'dock' && (onLinear || runAsks) ? (
    // (the answers it listed itself; the box at the foot holds the question and any other answer)
    runAsks && answers.length ? (
      <Answers answers={answers} send={steerMain} failed={(why) => toast(why, 'error')} />
    ) : undefined
  ) : next === 'tend' && tending ? ( // the box at the foot shows the question and holds the one Answer button
    <Button
      variant="primary"
      size="sm"
      icon={GitPullRequest}
      tip={
        tending.ci === 'failure'
          ? `#${tending.number} has failing CI`
          : `#${tending.number} has ${tending.openThreads} open review thread${tending.openThreads === 1 ? '' : 's'}`
      }
      onClick={() => openPr(tending)}
    >
      Open #{tending.number}
    </Button>
  ) : next === 'pr' && t.pr ? (
    <Button
      variant="primary"
      size="sm"
      icon={GitPullRequest}
      tip={`#${t.pr.number} ${t.pr.title ?? ''}`}
      onClick={() => openPr(t.pr!)}
    >
      {t.prs.length > 1 ? 'Review its PRs' : 'Open the PR'}
    </Button>
  ) : next === 'run' ? (
    <Btn
      variant="primary"
      size="sm"
      icon={run ? RotateCcw : Play}
      iconClass={run ? '' : 'fill-current'}
      act={running}
      why="none"
      disabled={!canRun}
      tip={
        missing.length
          ? missingTitle(missing)
          : t.repo
            ? draft
              ? 'Starts an agent on its own copy of the repository. Nothing leaves this machine until you publish'
              : 'Starts an agent on its own copy of the repository. It opens a pull request and comments on the ticket'
            : 'No repository mapped for this team'
      }
    >
      <Swap on={run} alt="Run again">
        Run
      </Swap>
    </Btn>
  ) : local && run ? (
    <Button
      variant="primary"
      size="sm"
      icon={GitPullRequest}
      tip={`Committed on ${local.branch}, not pushed: nobody can review it yet`}
      onClick={() => setDlg('step')}
    >
      Push it…
    </Button>
  ) : ways && now.who === 'you' ? (
    <Button
      variant="primary"
      size="sm"
      icon={Split}
      tip="What the agent offers as next moves"
      onClick={() => setDlg('ways')}
    >
      Choose next
    </Button>
  ) : undefined

  // --- everything else that is a button today, one click further ----------------------------------------------------
  const pin = usePin(`ticket:${t.id}`, t.pinned, toast)
  const undimming = useAct(() => api(`/exec/tickets/${encodeURIComponent(t.id)}/dim`, { on: false }), {
    onDone: () => toast('Back to normal'),
  })
  const off = held ? { disabled: true, hint: `Off: ${held}` } : {}
  const copyResume = () =>
    run &&
    navigator.clipboard.writeText(`claude --resume ${run.sessionId}`).then(
      () => toast('Resume command copied'),
      () => toast('Could not copy', 'error'),
    )
  const more: MenuItem[] = groups(
    [
      'This ticket',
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
        ...(!t.busy && !basic
          ? [
              {
                id: 'step',
                label: 'Plan and steps',
                icon: ListChecks,
                hint: 'Why this step, what else it could do, the run’s plan',
                onSelect: () => setDlg('step'),
              },
            ]
          : []),
        // (a run is offered where the state makes it right: not beside an answer it waits for, a hand-over, or a PR to tend)
        ...(!t.busy && next !== 'run' && next !== 'pr' && next !== 'tend' && !asked && !handed && canRun
          ? [
              {
                id: 'run',
                label: run ? 'Run again' : 'Run',
                icon: run ? RotateCcw : Play,
                hint: `Starts the exec command on ${t.id}`,
                onSelect: () => void runIt(),
                ...off,
              },
            ]
          : []),
        {
          id: 'read',
          label: `Read ${t.id}`,
          icon: FileText,
          hint: 'The whole ticket and its last comment',
          onSelect: () => setOpen('ticket'),
        },
      ],
    ],
    [
      'Pull requests',
      [
        ...prItems.flatMap((p) => [
          // (the one the primary button opens is not offered twice)
          ...(opens === p.id
            ? []
            : [
                {
                  id: `pr:${p.id}`,
                  label: `Open ${p.ref} here`,
                  icon: GitPullRequest,
                  hint: [p.title, p.state].filter(Boolean).join(' · '),
                  onSelect: () => openItem(p),
                },
              ]),
          ...(p.url
            ? [{ id: `gh:${p.id}`, label: `${p.ref} on GitHub`, icon: GithubMark, onSelect: () => open_(p.url!) }]
            : []),
        ]),
        ...(t.prs.length && !basic
          ? [
              {
                id: 'stack',
                label: t.prs.length > 1 ? 'Open its PRs as a stack' : 'Open its PR as a stack',
                icon: Layers,
                onSelect: () => props.onSelect(`stack:ticket:${t.id}`),
              },
            ]
          : []),
        ...(basic ? [] : (siblings ?? []))
          .filter((id) => id !== t.id)
          .map((id) => ({
            id: `sib:${id}`,
            label: `Open ${id}`,
            icon: SquareKanban,
            hint: 'Worked by the same run',
            onSelect: () => props.onSelect(id),
          })),
      ],
    ],
    [
      'Open elsewhere',
      [
        {
          id: 'linear',
          label: outLabel,
          icon: draft ? Upload : OutMark,
          ...(draft && { hint: 'Makes its ticket; its agent and branch stay' }),
          onSelect: out,
        },
        ...(run && !basic
          ? [
              {
                id: 'resume',
                label: 'Resume in terminal',
                icon: SquareTerminal,
                hint: 'Continue this run’s own agent session by hand',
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
        ...(t.dimmed
          ? [
              {
                id: 'undim',
                label: 'Undim: back to normal in the list',
                icon: Moon,
                onSelect: () => void undimming.elsewhere(toast)(),
              },
            ]
          : []),
        ...(!ultra
          ? [
              {
                id: 'details',
                label: 'Details',
                icon: Rows3,
                hint: 'Its repository, run, state on Linear and pull requests',
                onSelect: () => setDlg('details'),
              },
            ]
          : []),
      ],
    ],
  )

  // the quiet details, the most useful first: its state on Linear, where it lives, its run (time and cost), then the
  // rest. Plain words with an icon, never a button's look; what the primary button names (the PR it opens) is not said
  // again here.
  const chipList = Children.toArray(
    isValidElement(chips) ? (chips as ReactElement<{ children?: ReactNode }>).props.children : null,
  )
  const labelOf = (c: ReactNode) => (isValidElement(c) ? textOf((c.props as { label?: ReactNode }).label) : '')
  // (Linear's state is left out where the chip already says it: Todo for "Not started", In Progress for "Working")
  const sameAsChip = (w: string) =>
    (chip.state === 'notstarted' && /^(to ?do|backlog|triage|unstarted)$/i.test(w)) ||
    (chip.state === 'working' && /^in progress$/i.test(w))
  const linearRaw = labelOf(chipList.find((c) => nameOfChip(labelOf(c)) === 'Linear state'))
    .replace(/^Linear · /, '')
    .replace(next === 'tend' && now.who === 'you' ? / · (CI red|\d+ open threads?)/g : /$^/, '')
  const linearText = sameAsChip(linearRaw) ? '' : linearRaw
  const linear: MetaItem[] = linearText
    ? [
        {
          name: 'Linear',
          node: (
            <Tip key="linear" text={`On Linear: ${t.state}${t.branch ? ` · branch ${t.branch}` : ''}`}>
              <span className="work-meta-item">
                <SquareKanban aria-hidden className="size-3.5 shrink-0" />
                {linearText}
              </span>
            </Tip>
          ),
        },
      ]
    : []
  const repo = t.repo ?? 'No repository mapped'
  const names = !!primary && (handed || next === 'pr' || next === 'tend') // the primary button opens a PR
  const metaItems: MetaItem[] = [
    ...linear,
    {
      name: 'Repository',
      node: (
        <span key="repo" className="work-meta-item">
          <FolderGit2 aria-hidden className="size-3.5 shrink-0" />
          {repo}
        </span>
      ),
    },
    ...chipList
      .filter((c) => nameOfChip(labelOf(c)) !== 'Linear state')
      .map((c) => {
        const label = labelOf(c)
        if (!basic || !isValidElement(c) || !/\$\d/.test(label)) return { name: nameOfChip(label), node: c }
        // the run's chip keeps its time and drops the dollars
        const said = label.replace(/\s·\s\$\d[\d.]*/, '')
        return {
          name: nameOfChip(label),
          node: cloneElement(c as ReactElement<Record<string, unknown>>, { label: said }),
        }
      }),
    ...(stackNav && (siblings || !names)
      ? [
          {
            name: siblings ? 'Same run' : 'Pull requests',
            node: (
              <span key="nav" className="contents">
                {stackNav}
              </span>
            ),
          },
        ]
      : []),
    ...(siblings && prItems.length > 0 && !names
      ? [
          {
            name: 'Pull requests',
            node: (
              <StackNav key="prs" items={prItems} onOpen={openItem} me={{ kind: 'ticket', id: t.id }} toast={toast} />
            ),
          },
        ]
      : []),
    ...(work && work.members.length > 1 && !names
      ? [
          {
            name: 'The work',
            node: (
              <WorkStrip
                wrap
                key="work"
                work={work}
                here={`ticket:${t.id}`}
                toast={toast}
                onOpen={(k) =>
                  onOpenLinked(
                    k.startsWith('pr:')
                      ? {
                          kind: 'pr',
                          id: k.slice(3),
                          label: work.members.find((m) => m.key === k)?.label ?? k,
                          title: work.members.find((m) => m.key === k)?.title ?? '',
                          agent: 'none',
                        }
                      : { kind: 'ticket', id: k.slice(7), label: k.slice(7), title: '', agent: 'none' },
                  )
                }
              />
            ),
          },
        ]
      : []),
  ]

  // the cards (Intent and Understanding) are on the Board's map: written, and written again, from its boxes
  const write = useAct(() =>
    (api('/discussions/refresh', { target, member: `ticket:${t.id}` }) as Promise<Discussions>).then(talks.set),
  )
  useWriteAhead(`ticket:${t.id}`, place.slide === 'board', talks.d, write)
  // --- where it stands, and the ticket in a line --------------------------------------------------------------------
  const facts = ticketFacts(asked ? { ...t, agentWaiting: false, lastComment: undefined } : t, basic)
  const first = t.description
    .replace(/[#*_`>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const line = first ? (first.match(/^.{1,240}?[.!?](\s|$)/)?.[0] ?? first).trim() : undefined
  const marks = [cardMark(talks.d?.intent), cardMark(talks.d?.understanding)]
  const open = marks.reduce((n, m) => n + (m.count ?? 0), 0)
  const pictureMark: Mark | undefined = open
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
  // the ticket in the words of the business. (A ticket keeps no notes: an answer goes to its agent from the box)
  const domain = useBoardDomain(`/exec/tickets/${encodeURIComponent(t.id)}/domain`, {
    eye: lens.domain,
    asked: slide === 'board' && pager.at === DOMAIN && pager.asked,
    onAnswer: (q) => {
      appendDraft(`ticket:${t.id}`, `About “${q.title}”: `)
      requestAnimationFrame(() => focusDock('mode'))
    },
  })
  // --- the Board: the ticket at the centre, its pull requests above, where it stands and what is open below --------------
  const since = feed.findLastIndex((a) => a.kind === 'section')
  const todos = feed.slice(since + 1).findLast((a) => a.todos?.length)?.todos
  // its PR's change, as the PR's own board reads it (the areas it touches), when the PR is explained
  const prEx = useApi<{ overlay?: Overlay }>(t.pr ? `/prs/${enc(`${t.pr.repo}#${t.pr.number}`)}/explain` : undefined)
  const prChanges = prEx.data?.overlay?.facts.changes
  // what the agent did last, in words, and when
  const lastDone = feed.findLast((a) => a.kind === 'result' && !a.lane && a.text?.trim())
  const cardNodes = useMemo((): WNode[] => {
    const again = againOf(talks.d, write, basic)
    const root = mapOf({
      title: t.title,
      intent: viewOf<Intent>(talks.d?.intent),
      understanding: viewOf<Understanding>(talks.d?.understanding),
      writing: write.pending || tileOf(talks.d?.understanding).state === 'writing',
      write: { label: 'Write it', go: () => void write.run() },
    })
    return mapNodes(root, []).nodes.map((n) => (n.key === 'work' && again ? { ...n, open: again } : n))
  }, [talks.d, t.title, basic, write.pending]) // eslint-disable-line react-hooks/exhaustive-deps
  const nodes = useMemo(
    (): WNode[] => [
      {
        key: 'ticket',
        kind: 'component',
        title: `${t.id} ${t.title}`,
        sub: [t.state, ...(t.labels ?? []).slice(0, 2), line ?? facts[0]?.text].filter(Boolean).join(' · '),
        body: line,
        points: facts.map((f) => `**${f.k}**: ${f.text}`),
      },
      ...t.prs.map((p): WNode => ({
        key: `pr:${p.number}`,
        parent: 'ticket',
        kind: 'item',
        title: `#${p.number}${p.title ? ` ${p.title}` : ''}`,
        sub: [
          p.merged ? 'Merged' : p.state === 'CLOSED' ? 'Closed' : 'Open',
          p.ci === 'failure' ? 'CI red' : p.ci === 'success' ? 'CI green' : p.ci ? 'CI running' : '',
          p.openThreads ? `${p.openThreads} open thread${p.openThreads === 1 ? '' : 's'}` : 'no open threads',
        ]
          .filter(Boolean)
          .join(' · '),
        tone: p.ci === 'failure' ? 'fail' : p.openThreads ? 'wait' : p.ci === 'success' ? 'ok' : 'idle',
        open: { label: `Open #${p.number}`, go: () => openPr(p) },
      })),
      // no pull request yet: a quiet place for it, with the run that opens one
      ...(t.prs.length
        ? []
        : [
            {
              key: 'pr:none',
              parent: 'ticket',
              kind: 'item' as const,
              title: 'No pull request yet',
              quiet: true,
              sub: t.busy
                ? 'The agent is working on it'
                : canRun
                  ? 'A run opens one'
                  : t.repo
                    ? 'Set up first: see the ticket'
                    : 'No repository mapped for this team',
              ...(canRun &&
                !t.busy && {
                  open: { label: run ? 'Run again' : 'Run', go: () => void runIt(), icon: 'run' as const },
                }),
            },
          ]),
      ...(prChanges?.length && t.pr
        ? changeNodes(prChanges, `pr:${t.pr.number}`).filter(
            (n) => n.parent === `pr:${t.pr!.number}` || n.kind === 'folder',
          )
        : []),
      {
        key: 'agent',
        kind: 'component',
        title: 'The agent',
        sub: lastDone ? `${gist(lastDone.text, 3, [t.id], 22)} · ${ago(lastDone.at)}` : facts[0]?.text,
        tone: facts[0]?.tone,
        body: run ? `${run.label ?? 'Ship run'}: ${run.state}${run.phase ? `, ${run.phase}` : ''}.` : 'No run yet.',
      },
      ...(todos ?? []).slice(0, 12).map((x, i): WNode => ({
        key: `step:${i}`,
        parent: 'agent',
        kind: 'item',
        title: x.text,
        tone: x.state === 'completed' ? 'ok' : x.state === 'in_progress' ? 'run' : 'idle',
        sub: x.state === 'completed' ? 'done' : x.state === 'in_progress' ? 'now' : undefined,
      })),
      // the ticket's cards, as a PR's map has them: the problem, the way chosen and what is still open, the steps
      ...cardNodes,
    ],
    [
      t.id,
      t.title,
      t.state,
      t.prs,
      line,
      facts.map((f) => f.text).join('|'),
      run?.state,
      run?.phase,
      cardNodes,
      todos,
      prChanges,
      lastDone?.at,
      canRun,
      t.busy,
      t.labels,
    ],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  const panes: PaneDef[] = [
    {
      id: 'ticket',
      label: 'Ticket',
      title: `${t.id} · ${t.title}`,
      icon: SquareKanban,
      button: true,
      tip: 'The whole ticket and its last comment',
      // the ticket's words on the column's edge (the question it waits on is the chat box's label, said once)
      body: (
        <div className="work-pane work-pane-pad">
          {/* what this is, on the first line: its id, where Linear has it, and the one way to open it there */}
          <div className="work-pane-line">
            <span className="font-mono">{t.id}</span>
            {t.state && <span>{t.state}</span>}
            {draft ? (
              <ActBtn
                variant="outline"
                size="sm"
                icon={Upload}
                label={outLabel}
                tip="Makes its ticket in the tracker. Its agent, its runs and its branch stay with it"
                run={() => publishTask.run().then(() => undefined)}
              >
                {outLabel}
              </ActBtn>
            ) : (
              t.description.trim() && (
                <Button variant="ghost" size="sm" icon={OutMark} onClick={out}>
                  {outLabel}
                </Button>
              )
            )}
          </div>
          {t.description.trim() ? <Md text={t.description} /> : <NoDescription where={outLabel} go={out} />}
        </div>
      ),
    },
  ]
  const body = (
    <SectionHeadings.Provider value={false}>
      <Stack gap={3}>{panelBody}</Stack>
    </SectionHeadings.Provider>
  )

  return (
    <>
      <WorkLayout
        frame={frame}
        subject={t.id}
        loading={chatLoading}
        held={held}
        follow={`${t.id}:${count}:${t.busy}:${next}`}
        back={props.onBack && { label: 'All tickets', go: props.onBack }}
        crumb={
          draft
            ? { text: t.id, tip: 'Held in Concierge: not in a tracker until you publish it' }
            : { text: t.id, href: t.url, tip: outLabel }
        }
        name={t.title}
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
              <Why className="work-why">{running.error ?? stopping.error}</Why>
            </>
          )
        }
        more={more}
        chip={chip}
        say={header}
        statusWait={nextQ.loading}
        sayTip={sayText(header)}
        ledger={t.busy ? { label: ledgerLabel({ todos, phase: run?.phase, go: nextQ.data?.go }), body } : undefined}
        canStop={canStop}
        details={metaItems}
        slide={slide}
        onSlide={setSlide}
        turn={pager.turner}
        also={[
          {
            id: DOMAIN,
            label: 'Domain',
            go: () => {
              setSlide('board')
              pager.go(DOMAIN)
            },
          },
        ]}
        pictureMark={pictureMark}
        picture={
          <div className="work-board">
            <Board
              updating={
                write.pending || [talks.d?.intent, talks.d?.understanding].some((c) => tileOf(c).state === 'writing')
                  ? {
                      words: 'Writing the map',
                      tip: 'An agent is writing what this ticket is and how it works. The boxes fill in as it goes.',
                    }
                  : undefined
              }
              nodes={nodes}
              pager={pager}
              domain={domain}
              feed={all}
              working={working}
              since={now.since ?? run?.startedAt}
              subject={t.id}
              loading={talks.wait || feedLoading}
              onAbout={setAbout}
              onGo={(ch) => {
                setSlide('activity')
                goToChapter(frame, ch)
              }}
            />
          </div>
        }
        picturePeek={peekFacts(facts).length ? <PicturePeek facts={peekFacts(facts)} /> : undefined}
        peekSays={peekSays(facts)}
        live={{
          feed: all,
          working,
          since: now.since ?? run?.startedAt,
          tone: lookOf(chip.state).tone,
          label: wordOf(chip),
          line: working && now.who === 'agent' ? now.line : undefined,
          detail: working && now.state === 'queued' ? now.detail : undefined,
        }}
        panes={panes}
        pane={pane}
        onPane={(id) => setPane(id as Pane | undefined)}
        ask={
          asked
            ? { q: plainAsk(asking_[0] ?? '') || 'the agent’s question', on: answering, set: (on) => setTell(!on) }
            : undefined
        }
        box={box}
        onAsk={(q) => appendDraft(`ticket:${t.id}`, q)}
      >
        <div className="flex h-5 items-center justify-between gap-3">
          {t.busy && !t.queued ? (
            <span className="flex items-center gap-1.5 text-meta text-run-text">
              <span className="size-1.5 animate-pulse rounded-full bg-run" />
              live
            </span>
          ) : (
            <span />
          )}
          {count > 0 && <FeedMode />}
        </div>
        {siblings && (
          <p className="rounded-ctl bg-hover px-3 py-2 text-small text-fg-3">
            One run works {siblings.join(' → ')} together, so their activity is the same. A reply here goes to that run
            too.
          </p>
        )}
        {/* (while it is read the conversation's own still bars stand over the page: ui/Thread.tsx) */}
        <Slot
          hold={false}
          state={all.length ? 'ready' : feedFailed.error ? 'failed' : run ? 'ready' : feedLoading ? 'loading' : 'empty'}
          loading={<span hidden />}
          failed={<ErrorState title="Couldn’t read the activity" error={feedFailed.error} retry={feedFailed.again} />}
          empty={
            // nothing has run: what starts it is here, in the middle of the page, with the two ways to read first
            <Empty
              icon={Play}
              {...{ title: 'No run yet' }}
              hint={
                canRun
                  ? draft
                    ? `Run starts an agent on ${t.id}, unattended. The task is held here: nothing leaves this machine until you publish.`
                    : `Run starts an agent on ${t.id}, unattended. It opens a pull request and comments on the ticket.`
                  : missing.length
                    ? missingTitle(missing)
                    : 'No repository is mapped for this team, so nothing can run on it yet.'
              }
              action={
                <span className="work-start">
                  {next === 'run' && !t.busy && (
                    <Btn variant="primary" icon={Play} iconClass="fill-current" act={running} disabled={!canRun}>
                      Run
                    </Btn>
                  )}
                  <Button variant="ghost" icon={FileText} onClick={() => setOpen('ticket')}>
                    Read {t.id}
                  </Button>
                  <Button variant="ghost" icon={Shapes} onClick={() => setSlide('board')}>
                    See the Board
                  </Button>
                </span>
              }
            />
          }
        >
          <ActivityFeed
            after={movesUnder(all)}
            here={`ticket:${t.id}`}
            places={work?.members}
            feed={all}
            live={t.busy && !t.queued}
            since={t.busy && !t.queued ? run?.startedAt : undefined}
            queued={t.queued ? queuedText(t.queued) : undefined}
            bg={run && { base: `/exec/${run.id}`, count: t.background }}
            toast={toast}
          />
        </Slot>
      </WorkLayout>
      <Dialog {...named('Next', sayText(sentence))} open={dlg === 'ways'} onClose={() => setDlg(undefined)}>
        {dlg === 'ways' && (
          <div className="h-72">
            <NextPanel
              next={nextQ}
              replyUrl={run ? `/exec/${run.id}/reply` : ''}
              publishOff={publishOn === false}
              idle={now.line}
              onDecide={(q) => {
                setDlg(undefined)
                appendDraft(`ticket:${t.id}`, q)
              }}
              stops={pathOf({
                ticket: {
                  started: !!run || t.busy || !!asked || !!intent?.messages.length,
                  planned: intent ? intent.stage === 'concluded' : asked ? false : undefined,
                  built: t.prs.length > 0 ? true : run ? run.state === 'done' : undefined,
                  pr: t.pr
                    ? {
                        ci: t.pr.ci === 'none' || !t.pr.ci ? undefined : t.pr.ci,
                        threads:
                          t.pr.openThreads !== undefined
                            ? { open: t.pr.openThreads, total: t.pr.openThreads }
                            : undefined,
                        merged: t.pr.merged ? true : undefined,
                      }
                    : undefined,
                },
              })}
            />
          </div>
        )}
      </Dialog>
      <Dialog
        {...named(
          onLinear ? 'Answer the agent' : 'The next step',
          onLinear ? `It parked ${t.id} with a question on Linear` : sayText(sentence),
        )}
        open={dlg === 'step'}
        onClose={() => setDlg(undefined)}
      >
        {dlg === 'step' && body}
      </Dialog>
      <Details open={dlg === 'details'} onClose={() => setDlg(undefined)}>
        {dlg === 'details' && <DetailList items={metaItems} />}
      </Details>
    </>
  )
}

const open_ = (url: string) => {
  window.open(url, '_blank', 'noreferrer')
}

/** Where a ticket stands, in a few words each (what the overview said): its agent, Linear, its pull requests. */
function ticketFacts(t: TicketThreadProps['t'], basic: boolean): Fact[] {
  const run = t.run,
    said = t.lastComment
  const done = !!run && !t.busy && !t.queued && run.state !== 'failed'
  return [
    // a failed run is the chip's word; here the quiet cases
    ...(run?.state === 'failed' && !t.busy && !t.queued
      ? []
      : [
          {
            k: 'Agent',
            tone: t.queued
              ? 'idle'
              : t.busy
                ? 'run'
                : run?.state === 'failed'
                  ? 'fail'
                  : run?.state === 'done'
                    ? 'ok'
                    : 'idle',
            text: t.queued
              ? 'Queued'
              : t.busy
                ? `Working${run?.phase ? `: ${phaseDoing(run.phase).toLowerCase()}` : ''}`
                : run?.state === 'failed'
                  ? 'Its run failed'
                  : done
                    ? `${run!.label ?? 'Ship'} ${run!.state}${run!.costUsd && !basic ? ` · $${run!.costUsd.toFixed(2)}` : ''}`
                    : 'No run yet',
          } as Fact,
        ]),
    ...(t.waitsOn ? [{ k: 'Stack', tone: 'wait', text: `Waits on ${t.waitsOn}` } as Fact] : []),
    // an answer owed is the chip's word and the chat box's question
    ...(t.agentWaiting
      ? []
      : [{ k: 'Linear', tone: 'idle', text: said ? `${said.by} commented last` : 'No comments' } as Fact]),
    {
      k: 'Pull requests',
      tone: t.prs.some((p) => p.ci === 'failure')
        ? 'fail'
        : t.prs.some((p) => p.openThreads)
          ? 'wait'
          : t.prs.length
            ? 'ok'
            : 'idle',
      text: t.prs.length
        ? t.prs
            .map(
              (p) =>
                `#${p.number}${p.openThreads ? ` · ${p.openThreads} thread${p.openThreads === 1 ? '' : 's'}` : ''}`,
            )
            .join(', ')
        : 'No PR yet',
    },
  ]
}
