// The PR page's features (usePrThread), laid out as a conversation with
// its next step, and beside it what to check before trusting the work.
import { Overview } from './Overview.tsx'
import { useStackNext } from './StackNext.tsx'
import { queuedText } from '../time.ts'
import { ArrowLeft, Layers } from 'lucide-react'
import { cloneElement, lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { FlowAction } from '../../server/flow.ts'
import type { Now, OfferedStep } from '../../server/contract.ts'
import { ActivityFeed, FeedMode } from '../components/ActivityFeed.tsx'
import { Md } from '../components/Md.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import { Description, ghost, SubmitDialog, Turns, usePrThread, type PrThreadProps } from '../components/PrDetail.tsx'
import { api, enc, param, setParam, useFeedLoading, useWholeTicket } from '../lib.ts'
import { explainPath } from '../query.ts'
import { movesUnder, useNext } from '../components/Moves.tsx'
import { asksOf } from '../now.ts'
import { useMine } from '../mine.ts'
import { Dock } from './Dock.tsx'
import { appendDraft } from '../draft.ts'
import { Composer, Off, ThreadHeader, ThreadLayout } from '../ui/Thread.tsx'
import { useHeld } from '../held.ts'
import { sayTo, useDiscussions, useWork, useWorkFeed, withTurns, WorkStrip, type View } from './Discussion.tsx'
import { lastUpdate, ShippingVital, useLaneActions, Vitals } from './Vitals.tsx'
import { useToolCommands, type Command } from '../ui/Slash.tsx'
import { reads, useJoined, type Role } from '../role.ts'
import { DomainView } from './DomainView.tsx'
import { Spinner } from '../design/Spinner.tsx'

const Explain = lazy(() => import('../components/Explain.tsx'))

type Pane = 'overview' | 'explain' | 'description' | 'turns' | 'ticket' | 'domain' | 'stack'
// the panel's tab carries over to the next PR, per role (each role keeps its place), and sits in the URL
const lastPane: Partial<Record<Role, Pane>> = {}
const PANES: Pane[] = ['overview', 'explain', 'description', 'turns', 'ticket', 'domain', 'stack']
// what each role's panel has: the code's views for a developer; the domain first for product and design, and of
// Explain only what isn't technical
// (the vitals sit over the panel, always; how it changed direction opens from Explain; the tools are the box's / commands)
const ROLE_PANES: Record<Role, Pane[]> = {
  developer: ['overview', 'explain', 'description'],
  product: ['overview', 'domain', 'explain', 'description'],
  design: ['overview', 'domain', 'explain', 'description'],
}
let lastWhole = false
// how far along shipping is, by what comes next (of 4): a run, going through it, publishing, merging
const STEP: Partial<Record<FlowAction, number>> = {
  run: 1,
  retry: 1,
  finalize: 1,
  answer: 1,
  read: 1,
  crit: 2,
  'restart-crit': 2,
  fix: 2,
  'fix-ci': 2,
  'retry-op': 2,
  'dismiss-op': 2,
  publish: 3,
  post: 3,
  rerequest: 3,
  merge: 4,
}

// where the PR is in its flow, by the step number above: the Shipping card says this (progress), and the Next panel
// says what to do (TITLE). The card said the Next panel's headline again, and its reason, a few centimetres above it
const STAGE = {
  theirs: ['Review', 'Read the review', 'Decide', 'Done'],
  mine: ['Feedback to work through', 'Check the fixes', 'Send them', 'Merge'],
}
// (the stage's name alone: the status pill and its list of steps count them, so the page has one count and one vocabulary)
const stageOf = (at: number, mine: boolean) => STAGE[mine ? 'mine' : 'theirs'][Math.min(Math.max(at, 1), 4) - 1]
// the next step's headline, by what the flow says comes next
export const TITLE: Partial<Record<FlowAction, (mine: boolean) => string>> = {
  run: (m) => (m ? 'Have the agent work through the feedback' : 'Have the agent review it'),
  finalize: () => 'Finish the last comments',
  crit: (m) => (m ? 'Go through the fixes in crit' : 'Go through the review in crit'),
  'restart-crit': () => 'Restart crit',
  fix: () => 'Fix the threads',
  'fix-ci': () => 'Fix CI',
  publish: () => 'Push the fixes and reply',
  post: () => 'Decide on the review',
  merge: () => 'Merge it',
  rerequest: () => 'Ask for another review',
  answer: () => 'Answer the agent',
  retry: () => 'Try again',
  read: () => 'Nothing to answer?',
  'retry-op': () => 'Run the tool again',
  'dismiss-op': () => 'Put the failure away',
}
const TAB: Record<Pane, string> = {
  overview: 'Overview',
  explain: 'Explain',
  description: 'Description',
  turns: 'Turns',
  ticket: 'Ticket',
  domain: 'Domain',
  stack: 'Stack',
}

export function PrThread(given: PrThreadProps) {
  const props = { ...given, ticket: useWholeTicket(given.ticket) } // the ticket's whole description: the board carries its start
  const openPane = useRef<(t: 'explain' | 'check') => void>(undefined) // the hook's chips open a tab the page owns
  // what is happening and what comes next, read once for the page (the Now line, the Next card, the header's pill and
  // the box's context all read this one answer): kept under the PR alone, never under its last run's end
  const nextUrl = `/prs/${enc(given.pr.id)}/next`
  const nextQ = useNext(nextUrl)
  const said = nextQ.data?.now?.line ? nextQ.data.now : undefined
  const x = usePrThread({ ...props, openPane: (t) => openPane.current?.(t), said })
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
    alsoLine,
    doNext,
    chips,
    statusField,
    parentLinks,
    stackNav,
    headerActions,
    people,
    submit,
    setSubmit,
  } = x
  const feed = useMine(`pr:${pr.id}`, x.feed) // with your words still on their way: shown the moment you send them
  const feedLoading = useFeedLoading(pr.id)
  const held = useHeld()[pr.repo] // no machine can work on its application now: read only
  // what the roles you joined read here, as the one this page's panes were written for
  const lens = reads(useJoined())
  const role: Role = lens.code ? 'developer' : (lens.domain ?? 'developer'),
    panes = ROLE_PANES[role]
  const [paneState, setPaneState] = useState<Pane>(
    () => PANES.find((p) => p === param('pane')) ?? (props.ticket ? 'ticket' : (lastPane[role] ?? panes[0])),
  )
  // a tab this role doesn't have: its own last one, or its first
  const pane: Pane =
    paneState === 'ticket' || paneState === 'turns' || paneState === 'stack' || panes.includes(paneState)
      ? paneState
      : (lastPane[role] ?? panes[0])
  const setPane = (p: Pane) => {
    lastPane[role] = p
    setPaneState(p)
    setParam('pane', p === panes[0] ? null : p)
  }
  // another role: back where that role was
  const was = useRef(role)
  useEffect(() => {
    if (was.current !== role) {
      was.current = role
      const p = lastPane[role] ?? panes[0]
      setPaneState(p)
      setParam('pane', p === panes[0] ? null : p)
    }
  }, [role])
  const setRead = (r: Pane) => setPane(r)
  openPane.current = (t) => setPane(t === 'check' ? 'overview' : t) // (this layout lists the findings in its Overview)
  // the chat: the main conversation, or a discussion beside it; opening one puts what it is about in the panel
  // a PR in a stack can talk about itself or the whole stack: one decision, mapped to each PR
  const stack = pr.stack && pr.stack.length > 1 ? pr.stack : undefined
  const stackTarget = stack && `stack:${stack[0].repo}#${stack[0].number}`
  // every next step the stack's agents wait on, answered at once (two or more of its PRs waiting)
  const { card: stackNext, covers } = useStackNext({ stack: stack ?? [], prs, toast })
  const [wholeState, setWhole] = useState(() => lastWhole)
  const whole = !!stack && wholeState
  // the cards are this PR's own (what it brings, why it was built so): a stack's or a Work's shared card blurs every
  // PR into one story and can't say whether to approve this one. The whole stack is a choice, never the default
  const work = useWork(`pr:${pr.id}`)
  const prTalks = useDiscussions(`pr:${pr.id}`),
    stackTalks = useDiscussions(stackTarget)
  const target = whole ? stackTarget! : `pr:${pr.id}`
  const talks = whole ? stackTalks : prTalks
  // a steer for one PR of the stack goes to that PR's own agent
  const steerPr = (n: number, text: string) => {
    const p = prs.find((x) => x.repo === pr.repo && x.number === n)
    if (!p) return Promise.reject(new Error(`#${n} isn't tracked here: open it on GitHub to ask its author`))
    const working = p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
    return api(`/prs/${enc(p.id)}/${working ? 'steer' : 'reply'}`, { text })
  }
  // a view the discussion points to: Explain opens on it beside the chat (Explain reads its view as it opens)
  const [explainKey, setExplainKey] = useState(0)
  const openView = (v: View) => {
    setParam('view', v === 'tour' ? null : v)
    setExplainKey((k) => k + 1)
    setPane('explain')
  }
  // one way in, whatever it is doing: a running agent reads your words between steps, a queued one when it starts
  const steerMain = (text: string) => api(`/prs/${enc(pr.id)}/reply`, { text })
  // the discussions' suggestions: picked over the box, sent with your words in one go
  const lane = useLaneActions({
    d: talks.d,
    target,
    onChange: talks.set,
    onSteer: steerMain,
    onView: openView,
    toast,
    mine: pr.mine,
  })
  // one conversation: the agent's work, and the discussions' turns in their lane's colour
  // one chat for the whole Work: this PR's conversation and its other parts' (its ticket, its stack)
  const all = useWorkFeed(`pr:${pr.id}`, work, withTurns(feed, prTalks.d, stack ? stackTalks.d : undefined))
  const count = all.filter((a) => a.kind !== 'section').length
  const intent = talks.d?.intent
  // the box: words are read once sent, with the agent's last reply, and routed to the agent, Intent or Understanding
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

  // what `/` in the box offers: the flow's steps, the views, and every tool (the Tools menu's list)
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
          ...(pr.mine && job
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
          ...(!pr.mine && job?.reviewDone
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
          ...(pr.behindBase && below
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
      run: () => setRead('explain'),
    },
    { id: 'description', group: 'Read', label: 'Description', run: () => setRead('description') },
    { id: 'turns', group: 'Read', label: 'How it changed direction', run: () => setRead('turns') },
    ...(url ? [{ id: 'crit', group: 'Open', label: 'Open crit', run: () => open(url, '_blank', 'noreferrer') }] : []),
    ...(critDown
      ? [{ id: 'restart-crit', group: 'Open', label: 'Restart crit', hint: 'Your comments are kept', run: restartCrit }]
      : []),
    ...(resumeCmd
      ? [
          {
            id: 'resume',
            group: 'Open',
            label: 'Resume the session in Terminal',
            run: () => act('resume-terminal', 'Opened the session in Terminal'),
          },
        ]
      : []),
    { id: 'github', group: 'Open', label: 'Open on GitHub', run: () => open(pr.url, '_blank', 'noreferrer') },
    {
      id: 'dismiss',
      group: 'Open',
      label: 'Hide until requested again',
      run: () => act('dismiss', 'Hidden until requested again'),
    },
    ...tools,
  ]
  // the box: your words to the agent, always there under the conversation, one draft per PR. It used to be two boxes
  // (one inside the "asks you" card) that took each other's place as runs started and ended
  const steer = (
    <NextSteps
      thread={`pr:${pr.id}`}
      attach={lane}
      route={route}
      commands={commands}
      stepper
      replyUrl={`/prs/${enc(pr.id)}/reply`}
      nextUrl={nextUrl}
      offered={nextQ.data?.steps?.directions}
      toast={toast}
      placeholder={
        busy
          ? 'Tell it something while it works: it reads it between steps, without stopping'
          : job
            ? 'Tell the agent what to change, answer, or do next…'
            : pr.closed
              ? `It is ${pr.merged ? 'merged' : 'closed'}: what you ask here starts new work after it, on a new branch and a new PR`
              : 'Ask an agent to do something on this PR: it starts a run with your words'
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
  // the Shipping vital says the Now line while someone is at work (it said "All clear" while a tool of Concierge's ran)
  const atWork = said?.line ? said : undefined // whenever /next has said it: the vital and the Now line are one sentence (a conflicting PR read "All clear" above "Ready for you")
  const shipTitle = atWork
    ? atWork.line
    : busy && !pr.waiting
      ? pr.status === 'queued'
        ? 'Queued'
        : pr.status === 'posting'
          ? 'Posting'
          : 'The agent is working'
      : pr.waiting
        ? 'Waiting for an account'
        : asks && next === 'answer'
          ? 'The agent asks you'
          : next && pr.mine && pr.awaiting && (STEP[next] ?? 1) === 1
            ? `${pr.awaiting}${(pr.unresolved ?? 0) > pr.awaiting ? ` of ${pr.unresolved}` : ''} thread${pr.unresolved === 1 ? '' : 's'} to answer`
            : next
              ? stageOf(STEP[next] ?? 1, !!pr.mine)
              : 'All clear'
  const shipTone = atWork
    ? atWork.tone === 'idle'
      ? ('quiet' as const)
      : atWork.tone
    : busy
      ? ('run' as const)
      : asks || next === 'answer'
        ? ('wait' as const)
        : next === 'retry' || next === 'retry-op'
          ? ('fail' as const)
          : next
            ? ('run' as const)
            : ('ok' as const)
  // the stack's waiting steps live in the panel (its Stack tab); here only one line that opens it, so the chat stays the chat
  const stackLine =
    stackNext && pane !== 'stack' ? (
      <button
        onClick={() => setPane('stack')}
        className="mb-2 flex w-full items-center gap-2 rounded-ctl bg-accent/6 px-3 py-2 text-left text-small ring-1 ring-accent/20 transition-colors hover:bg-accent/10"
      >
        <Layers className="size-4 shrink-0 text-accent-text" />
        <span className="font-semibold text-fg-1">The stack waits on you</span>
        <span className="min-w-0 flex-1 truncate text-fg-3">{covers.length} PRs, answered at once</span>
        <span className="shrink-0 font-medium text-accent-text">Open</span>
      </button>
    ) : null
  // the page's own step (the flow's: run a review, go through crit, post, merge), under what is offered. One that
  // Concierge already offers as its own direction (Publish, Fix CI) is not shown a second time
  const byConcierge = (f: (m: OfferedStep) => boolean) =>
    (nextQ.data?.steps?.directions ?? []).some((d) => d.by === 'concierge' && d.steps.some(f))
  const covered =
    next === 'publish'
      ? byConcierge((m) => m.act === 'publish')
      : next === 'fix-ci'
        ? byConcierge((m) => m.action === 'fix-ci')
        : false
  // (publish has no button of its own here: the Next card offers it as Concierge's direction, and says so while it runs)
  const ownStep = !busy && !!next && next !== 'answer' && next !== 'cancel' && next !== 'publish' && !covered
  const dock = (
    <Dock
      next={nextQ}
      fallback={fallback}
      here={[pr.id, `pr:${pr.id}`]}
      replyUrl={`/prs/${enc(pr.id)}/reply`}
      replanUrl={pr.mine ? `/prs/${enc(pr.id)}/replan` : undefined}
      busy={busy}
      stop={() => act('cancel', 'Run stopped')}
      ledger={busy ? doNext : undefined}
      ownTitle={ownStep ? TITLE[next]?.(!!pr.mine) : undefined}
      own={busy ? undefined : ownStep ? doNext : alsoLine || undefined}
    />
  )
  // a tab never leaves the bar: with no stack to answer, Stack stays, off, and says why
  const shown: Pane = pane === 'stack' && !stackNext ? panes[0] : pane

  return (
    <>
      <ThreadLayout
        loading={feedLoading}
        held={held}
        subject={pr.id}
        follow={`${pr.id}:${count}:${pr.status}:${next}`}
        header={
          <ThreadHeader
            crumb={
              <>
                {parentLinks}
                <WorkStrip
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
                          title: work?.members.find((m) => m.key === k)?.title ?? '',
                          agent: 'none',
                        })
                  }
                />
              </>
            }
            title={pr.title}
            status={
              <>
                {statusField}
                {people}
              </>
            }
            meta={chips}
            links={
              stackNav && stack
                ? cloneElement(stackNav, {
                    scope: {
                      size: stack.length,
                      stack: whole,
                      set: (v: boolean) => {
                        lastWhole = v
                        setWhole(v)
                      },
                    },
                  })
                : stackNav
            }
            actions={
              headerActions && (
                <Off why={held} layout="flex items-center gap-0.5">
                  {headerActions}
                </Off>
              )
            }
            back={
              <button onClick={onBack} className={`${ghost} -ml-2.5 @wide/thread:hidden`}>
                <ArrowLeft className="size-4" />
                All reviews
              </button>
            }
          />
        }
        next={
          <>
            {stackLine}
            {dock}
          </>
        }
        composer={<Composer>{steer}</Composer>}
        tabs={[
          ...(props.ticket ? [{ id: 'ticket' as const, label: props.ticket.id }] : []),
          ...panes.map((p) => ({
            id: p,
            label: p === 'domain' && role === 'design' ? 'Experience' : TAB[p],
            fill: p === 'explain',
            rail: p === 'overview',
          })),
          // (the Stack tab exists while the stack has answers waiting: a greyed-out one on every page said nothing; it comes last, so no tab moves)
          ...(stackNext
            ? [
                {
                  id: 'stack' as const,
                  label: 'Stack',
                  badge: (
                    <span
                      className="rounded-full bg-wait/15 px-1.5 text-micro font-semibold tabular-nums text-wait-text"
                      title={`${covers.length} PRs of the stack wait on you`}
                    >
                      {covers.length}
                    </span>
                  ),
                },
              ]
            : []),
        ]}
        tab={shown === 'turns' ? 'explain' : shown}
        onTab={setPane}
        onAsk={(q) => appendDraft(`pr:${pr.id}`, q)}
        vitals={
          <>
            <Vitals
              key={whole ? 'stack' : 'own'}
              shipping={
                <ShippingVital
                  update={lastUpdate(feed)}
                  title={shipTitle}
                  tone={shipTone}
                  busy={busy && !pr.waiting}
                  at={next ? (STEP[next] ?? 1) : busy ? 1 : 4}
                  why={
                    pr.status === 'queued'
                      ? queuedText(pr.queued)
                      : !next && !busy
                        ? 'Nothing waits on you here.'
                        : undefined
                  }
                />
              }
              topics={{
                target,
                member: `pr:${pr.id}`,
                d: talks.d,
                onChange: talks.set,
                onSteer: steerMain,
                onSteerPr: steerPr,
                onView: openView,
                toast,
                here: pr.number,
                prId: pr.id,
                facts: whole
                  ? undefined
                  : { awaiting: pr.mine ? pr.awaiting : undefined, url: pr.url, asks: asksOf(nextQ.data) },
                explainPath: explainPath(pr),
                explaining: pr.explain?.state === 'running' || pr.explain?.state === 'queued',
              }}
            />
          </>
        }
        pane={
          shown === 'overview' ? (
            <Overview
              pr={pr}
              prs={prs}
              onSelect={props.onSelect}
              toast={toast}
              onOpen={(t) => setPane(t === 'stack' && !stackNext ? 'overview' : t)}
            />
          ) : shown === 'stack' && stackNext ? (
            <div className="flex h-full min-h-0 flex-col p-4">{stackNext}</div>
          ) : shown === 'explain' ? (
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center">
                  <Spinner size="lg" className="text-fg-4" />
                </div>
              }
            >
              <Explain
                key={`${explainKey}:${role}`}
                pr={pr}
                toast={toast}
                prs={prs}
                onSelect={props.onSelect}
                lenses={role === 'developer' ? undefined : ['tour', 'business']}
                onTurns={role === 'developer' ? () => setPane('turns') : undefined}
              />
            </Suspense>
          ) : shown === 'ticket' && props.ticket ? (
            <div className="space-y-3 p-5">
              <p className="text-body font-semibold text-fg-1">{props.ticket.title}</p>
              {props.ticket.description.trim() ? (
                <Md text={props.ticket.description} />
              ) : (
                <p className="text-small text-fg-3">No description.</p>
              )}
            </div>
          ) : shown === 'domain' ? (
            <DomainView path={`/prs/${enc(pr.id)}/domain`} focus={role === 'design' ? 'design' : 'product'} />
          ) : shown === 'turns' ? (
            <div>
              <button onClick={() => setPane('explain')} className={`${ghost} m-2`}>
                <ArrowLeft className="size-4" />
                Back to Explain
              </button>
              <Turns pr={pr} />
            </div>
          ) : (
            <Description pr={pr} />
          )
        }
      >
        <div className="flex items-center justify-between gap-3">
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
            live={live || Object.values(talks.d ?? {}).some((x) => x.busy)}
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
      </ThreadLayout>
      {submit && (
        <SubmitDialog
          pr={pr}
          event={submit.event}
          drop={submit.drop}
          onClose={() => setSubmit(undefined)}
          toast={toast}
        />
      )}
    </>
  )
}
