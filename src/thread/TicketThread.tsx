// The ticket page's features (useTicketThread), laid out as a
// conversation with its next step, and beside it what to check before trusting what was built.
import { Swap } from '../design/Swap.tsx'
import { TicketOverview } from './Overview.tsx'
import { queuedText } from '../time.ts'
import { Button } from '../design/Button.tsx'
import { ArrowLeft, Play } from 'lucide-react'
import { Btn } from '../design/Button.tsx'
import { useState } from 'react'
import { ActivityFeed, FeedMode } from '../components/ActivityFeed.tsx'
import { handoverBox, localOnly, useTicketThread, type TicketThreadProps } from '../components/ExecDetail.tsx'
import { handedPlaceholder } from '../components/Handed.tsx'
import { StackNav } from '../components/StackNav.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import { SectionHeadings } from '../components/NextPanel.tsx'
import { PHASE_LABEL } from '../components/ExecList.tsx'
import { api, param, setParam, useFeedLoading, type TicketView, useWholeTicket } from '../lib.ts'
import type { Now } from '../../server/contract.ts'
import { movesUnder, useNext } from '../components/Moves.tsx'
import { asksOf } from '../now.ts'
import { useMine } from '../mine.ts'
import { Dock } from './Dock.tsx'
import { appendDraft } from '../draft.ts'
import { Composer, Off, ThreadHeader, ThreadLayout } from '../ui/Thread.tsx'
import { useHeld } from '../held.ts'
import { sayTo, useDiscussions, useWork, useWorkFeed, withTurns, WorkStrip } from './Discussion.tsx'
import { lastUpdate, ShippingVital, useLaneActions, Vitals } from './Vitals.tsx'
import { reads, useJoined, type Role } from '../role.ts'
import { DomainView } from './DomainView.tsx'
import { useToolCommands, type Command } from '../ui/Slash.tsx'
import { Spinner } from '../design/Spinner.tsx'

// the next step's headline, by what the ticket waits on
export const TITLE: Record<'run' | 'pr' | 'tend' | 'dock', (t: TicketView) => string> = {
  run: (t) => (t.run ? 'Run it again' : 'Run it'),
  pr: (t) => (t.prs.length > 1 ? 'Review its PRs' : 'Review the PR'),
  tend: () => 'The PR needs you',
  dock: (t) =>
    t.agentWaiting ? 'Answer the agent on Linear' : localOnly(t) ? 'Open the PR' : 'Tell the agent what next',
}

// the Now line for it: who has the move, in a sentence (the Next card under it holds the button)
export const YOURS: Record<'run' | 'pr' | 'tend' | 'dock', (t: TicketView) => string> = {
  run: (t) => (t.run ? 'Yours to run again' : 'Not started: yours to run'),
  pr: (t) => (t.prs.length > 1 ? 'Its PRs wait for your review' : 'Its PR waits for your review'),
  tend: TITLE.tend,
  dock: TITLE.dock,
}

type Pane = 'overview' | 'ticket' | 'domain'
// where the ticket is (the Shipping card): progress, while the Next panel says what to do. The card said the Next
// panel's headline again, just above it
// (where it is, not an order: "Start it" on the card read as a second button)
const TICKET_STAGE = (at: number) =>
  `${['Not started', 'Being built', 'In review', 'Shipped'][Math.min(Math.max(at, 1), 4) - 1]} · step ${at} of 4`
const PANES: Pane[] = ['overview', 'ticket', 'domain']
let lastPane: Pane | undefined

export function TicketThread(given: TicketThreadProps) {
  const props = { ...given, t: useWholeTicket(given.t) } // its whole texts: the board carries their start
  // what is happening and what comes next, read once for the page from its run (the Now line, the Next card, the
  // header's pill and the box's context): kept under the run alone, never under its end
  const nextUrl = given.t.run ? `/exec/${given.t.run.id}/next` : undefined
  const nextQ = useNext(nextUrl)
  const said = nextQ.data?.now?.line ? nextQ.data.now : undefined
  const x = useTicketThread({ ...props, said })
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
    statusField,
    parentLinks,
    stackNav,
    headerActions,
    panelBody,
    ticketBody,
    asking,
    runAsks,
    next,
  } = x
  const feed = useMine(`ticket:${t.id}`, x.feed) // with your words still on their way: shown the moment you send them
  const feedLoading = useFeedLoading(`ticket:${t.id}`)
  const heldRepos = useHeld()
  const held = t.repo ? heldRepos[t.repo] : undefined // no machine can work on its application now: read only
  // product and design read the ticket's domain beside the ticket; the tools are a developer's
  // what the roles you joined read here, as the one this page's panes were written for
  const lens = reads(useJoined())
  const role: Role = lens.code ? 'developer' : (lens.domain ?? 'developer'),
    panes: Pane[] = role === 'developer' ? ['overview', 'ticket'] : ['overview', 'ticket', 'domain']
  const [paneState, setPaneState] = useState<Pane>(
    () => PANES.find((p) => p === param('tpane')) ?? lastPane ?? 'overview',
  )
  const pane: Pane = panes.includes(paneState) ? paneState : 'overview'
  const setPane = (p: Pane) => {
    lastPane = p
    setPaneState(p)
    setParam('tpane', p === 'overview' ? null : p)
  }
  // the chat: the main conversation, or a discussion beside it, with the ticket in the panel
  // its PRs (and theirs, and their stack) are one Work with it: the same cards on every part
  const work = useWork(`ticket:${t.id}`)
  const target = work && work.members.length > 1 ? work.target : `ticket:${t.id}`
  const talks = useDiscussions(target, `ticket:${t.id}`)
  const all = useWorkFeed(`ticket:${t.id}`, work, withTurns(feed, talks.d)) // one conversation: the run's work and the discussions' turns
  const count = all.filter((a) => a.kind !== 'section').length
  const intent = talks.d?.intent
  // the box: words are read once sent, with the agent's last reply, and routed; filtered to a discussion, they go there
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
  // what `/` in the box offers: its next steps, the ticket and its PRs, and every tool (the Tools menu's list)
  const tools = useToolCommands(`/exec/tickets/${t.id}`, `${t.busy}:${run?.id}:${run?.state}`, toast, 'ticket')
  const commands: Command[] = [
    ...(t.busy
      ? [{ id: 'cancel', group: 'Next', label: 'Stop the run', run: () => act('cancel', 'Run stopped') }]
      : t.repo && !missing.length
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
    { id: 'ticket', group: 'Read', label: `Read ${t.id}`, run: () => setPane('ticket') },
    ...prItems.map((x) => ({
      id: `pr:${x.id}`,
      group: 'Open',
      label: `Open ${x.ref} in Review`,
      hint: x.title,
      run: () => onOpenLinked(x.linked ?? { kind: 'pr', id: x.id, label: x.ref, title: x.title, agent: 'none' }),
    })),
    ...(run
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
      label: t.source === 'github' ? 'Open on GitHub' : 'Open in Linear',
      // (a task held in Concierge is nowhere else: its page offers publishing it instead)
      run: () => void (t.url && open(t.url, '_blank', 'noreferrer')),
    },
    ...tools,
  ]
  // a ticket that ships as several PRs: a steer for one goes to that PR's own agent
  const steerPr = (n: number, text: string) => {
    const x = t.prs.find((y) => y.number === n)
    return x
      ? api(`/prs/${encodeURIComponent(`${x.repo}#${x.number}`)}/reply`, { text })
      : Promise.reject(new Error(`#${n} isn't one of ${t.id}'s PRs`))
  }
  const steerMain = (text: string) =>
    api(
      t.busy || !run || !(run.state === 'done' || run.state === 'failed')
        ? `/exec/tickets/${t.id}/steer`
        : `/exec/${run.id}/reply`,
      { text },
    )
  // the discussions' suggestions: picked over the box, sent with your words in one go
  const lane = useLaneActions({ d: talks.d, target, onChange: talks.set, onSteer: steerMain, toast })
  const handedBack = !!run && !t.busy && (run.state === 'done' || run.state === 'failed')
  // handed over to its PR: new words are routed to the PR's agent or a new PR stacked on it
  const handed = !t.busy ? t.handed : undefined
  // the box: your words, always there under the conversation, one draft per ticket. They go to the run that handed
  // back (a reply in its session), else to the ticket (read between steps while it works, or a new run). It used to be
  // three boxes taking each other's place, none at all while the agent asked
  const steer = (
    <NextSteps
      thread={`ticket:${t.id}`}
      attach={lane}
      route={route}
      commands={commands}
      stepper
      handover={handed ? handoverBox(t) : undefined}
      nextUrl={nextUrl}
      offered={nextQ.data?.steps?.directions}
      toast={toast}
      replyUrl={!handed && handedBack ? `/exec/${run.id}/reply` : `/exec/tickets/${t.id}/steer`}
      placeholder={
        handed
          ? handedPlaceholder(handed)
          : handedBack
            ? 'Tell the agent what to change, answer, or do next…'
            : t.busy
              ? 'Tell it something while it works: it reads it between steps, without stopping'
              : run
                ? `What should ${t.id}’s implementation do differently?`
                : `Tell the agent what to know or do for ${t.id}`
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
            line: asking && !runAsks ? 'The agent asks you on Linear' : 'The agent asks you',
            tone: 'wait',
          }
        : // as the server says it (now.ts), so the line doesn't change when its answer comes: a failed run read "Yours to run again"
          run?.state === 'failed' && next === 'run'
          ? {
              who: 'nobody',
              state: 'failed',
              line: `The agent's run failed${run.error ? `: ${run.error}` : ''}`,
              tone: 'fail',
            }
          : next
            ? { who: 'you', state: 'ready', line: YOURS[next](t), tone: 'wait' }
            : { who: 'nobody', state: 'done', line: 'Nothing waits on you', tone: 'ok' }
  // the Shipping vital says the Now line while someone is at work (it said "All clear" while a job of Concierge's ran)
  const atWork = said?.line ? said : undefined // whenever /next has said it: the vital and the Now line are one sentence (a conflicting PR read "All clear" above "Ready for you")
  // the run's ledger (its plan, its steps, what runs in the background) while it works, opened from the Now line; once
  // it is idle the same body is the page's own step (run it, open the PR, answer on Linear), under what is offered
  const body = (
    <SectionHeadings.Provider value={false}>
      <div className="space-y-3">{panelBody}</div>
    </SectionHeadings.Provider>
  )
  const dock = (
    <Dock
      next={nextQ}
      fallback={fallback}
      here={run ? [`exec:${run.id}`, run.id, `ticket:${t.id}`] : [`ticket:${t.id}`]}
      replyUrl={run ? `/exec/${run.id}/reply` : undefined}
      busy={t.busy}
      stop={() => act('cancel', 'Run stopped')}
      ledger={t.busy ? body : undefined}
      own={t.busy ? undefined : body}
      quick={
        !t.busy && next === 'run' && t.repo && !missing.length ? (
          <Btn
            variant="primary"
            size="sm"
            icon={Play}
            iconClass="fill-current"
            act={running}
            why="none"
            tip="Starts an agent on its own copy of the repository. It opens a pull request and comments on the ticket"
          >
            <Swap on={run} alt="Run again">
              Run
            </Swap>
          </Btn>
        ) : undefined
      }
    />
  )

  return (
    <ThreadLayout
      loading={feedLoading}
      held={held}
      subject={t.id}
      follow={`${t.id}:${count}:${t.busy}:${next}`}
      header={
        <ThreadHeader
          back={
            props.onBack && (
              <Button
                variant="ghost"
                size="sm"
                icon={ArrowLeft}
                className="-ml-2 @wide/thread:hidden"
                onClick={props.onBack}
              >
                All tickets
              </Button>
            )
          }
          crumb={
            <>
              {parentLinks}
              <WorkStrip
                work={work}
                here={`ticket:${t.id}`}
                toast={toast}
                onOpen={(k) =>
                  onOpenLinked(
                    k.startsWith('pr:')
                      ? {
                          kind: 'pr',
                          id: k.slice(3),
                          label: work?.members.find((m) => m.key === k)?.label ?? k,
                          title: work?.members.find((m) => m.key === k)?.title ?? '',
                          agent: 'none',
                        }
                      : { kind: 'ticket', id: k.slice(7), label: k.slice(7), title: '', agent: 'none' },
                  )
                }
              />
            </>
          }
          title={t.title}
          status={statusField}
          meta={chips}
          links={
            <>
              {stackNav}
              {siblings && prItems.length > 0 && (
                <StackNav
                  items={prItems}
                  onOpen={(x) =>
                    onOpenLinked(x.linked ?? { kind: 'pr', id: x.id, label: x.ref, title: x.title, agent: 'none' })
                  }
                  me={{ kind: 'ticket', id: t.id }}
                  toast={toast}
                />
              )}
            </>
          }
          actions={
            headerActions && (
              <Off why={held} layout="flex items-center gap-0.5">
                {headerActions}
              </Off>
            )
          }
        />
      }
      next={dock}
      composer={<Composer>{steer}</Composer>}
      tabs={panes.map((p) => ({
        id: p,
        label: p === 'overview' ? 'Overview' : p === 'ticket' ? 'Ticket' : role === 'design' ? 'Experience' : 'Domain',
        rail: p === 'overview',
      }))}
      tab={pane}
      onTab={setPane}
      onAsk={(q) => appendDraft(`ticket:${t.id}`, q)}
      vitals={
        <>
          <Vitals
            shipping={
              <ShippingVital
                update={lastUpdate(feed)}
                title={
                  atWork
                    ? atWork.tone === 'fail'
                      ? run?.phase && PHASE_LABEL[run.phase]
                        ? `Failed while ${PHASE_LABEL[run.phase].toLowerCase()}`
                        : 'Failed'
                      : atWork.line /* a failure's reason is on the Now line and in the Overview: the tile has room for what happened */
                    : t.queued
                      ? 'Queued'
                      : t.busy
                        ? 'The agent is working'
                        : handed
                          ? `With #${handed.main}’s agent`
                          : runAsks
                            ? 'The agent asks you'
                            : next
                              ? TICKET_STAGE(next === 'run' ? (run ? 2 : 1) : next === 'dock' ? 2 : 3)
                              : 'All clear'
                }
                tone={
                  atWork
                    ? atWork.tone === 'idle'
                      ? 'quiet'
                      : atWork.tone
                    : t.busy
                      ? 'run'
                      : runAsks || asking
                        ? 'wait'
                        : next
                          ? 'run'
                          : 'ok'
                }
                busy={t.busy}
                at={t.busy ? 1 : next === 'run' ? (run ? 2 : 1) : next === 'dock' ? 2 : next ? 3 : 4}
                why={
                  t.queued ? queuedText(t.queued) : t.busy ? phase : !next ? 'Nothing waits on you here.' : undefined
                }
              />
            }
            topics={{
              target,
              member: `ticket:${t.id}`,
              d: talks.d,
              onChange: talks.set,
              onSteer: steerMain,
              onSteerPr: t.prs.length > 1 ? steerPr : undefined,
              toast,
              facts: { asks: asksOf(nextQ.data) },
              prId: t.pr ? `${t.pr.repo}#${t.pr.number}` : undefined,
            }}
          />
        </>
      }
      pane={
        pane === 'overview' ? (
          <TicketOverview
            t={t}
            why={!t.busy && next ? TITLE[next](t) : undefined}
            onPr={openPr}
            onOpen={() => setPane('ticket')}
            onStack={props.onSelect}
          />
        ) : pane === 'domain' ? (
          <DomainView
            path={`/exec/tickets/${encodeURIComponent(t.id)}/domain`}
            focus={role === 'design' ? 'design' : 'product'}
          />
        ) : (
          ticketBody
        )
      }
    >
      <div className="flex items-center justify-between gap-3">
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
      {run || all.length ? (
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
      ) : feedLoading ? (
        <p className="flex items-center justify-center gap-2 py-6 text-body text-fg-3">
          <Spinner size="md" />
          Loading the activity…
        </p>
      ) : (
        <p className="py-6 text-center text-body text-fg-3">No run yet. Run starts an agent on {t.id}, unattended.</p>
      )}
    </ThreadLayout>
  )
}
