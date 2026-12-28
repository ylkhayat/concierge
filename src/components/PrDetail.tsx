import { FIX_ROUND } from '../next/work/rowAct.ts'
import { basicNow } from '../level.ts'
import { Swap } from '../design/Swap.tsx'
import {
  ArrowUpRight,
  Bot,
  Check,
  CircleAlert,
  Copy,
  Layers,
  DollarSign,
  EyeOff,
  FileDiff,
  GitPullRequest,
  Hourglass,
  LoaderCircle,
  MessageSquare,
  MessagesSquare,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  Square,
  SquareTerminal,
  Timer,
  TriangleAlert,
  Send,
  CheckCheck,
  X,
  Upload,
  Wand,
  Sparkles,
  type LucideIcon,
  Scale,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { PinButton } from './PinButton.tsx'
import { ago, api, critUrl, duration, enc, type Activity, type PrView, resumed } from '../lib.ts'
import { useDraft } from '../draft.ts'
import { useApi } from '../query.ts'
import { useAct } from '../act.ts'
import { OneLine } from '../design/OneLine.tsx'
import { Btn } from '../design/Btn.tsx'
import { hide } from '../design/pop.ts'
import { Skeleton } from '../design/Skeleton.tsx'
import type { Say } from '../toast.ts'
import { Chip } from './Chip.tsx'
import { ArmLabel, useArm } from '../arm.tsx'
import { Working } from './Working.tsx'
import { type Sync } from './NextPanel.tsx'

// the graph libraries (React Flow, ELK, Mermaid) load only when the tab opens
import { Avatar } from './PrList.tsx'
import { StatusField, type StatusTone } from './DetailHeader.tsx'
import { standingOf } from '../now.ts'
import { lookOf, stateOfPr, wordOf } from '../../shared/workState.ts'
import { stateIcon } from '../design/StateMark.tsx'
import { LinkedPills } from './Linked.tsx'
import { StackNav, type NavItem } from './StackNav.tsx'
import type { Linked } from '../../server/index.ts'
import { statusMeta } from './StatusBadge.tsx'
import { Missing, missingTitle } from './Missing.tsx'
import type { FlowAction } from '../../server/flow.ts'
import { inSettings, SAY } from '../copy.ts'
import { Spinner } from '../design/Spinner.tsx'

export const btn =
  'group/btn inline-flex items-center gap-1.5 rounded-ctl px-3.5 py-2 text-body font-medium outline-none transition-[background-color,color,box-shadow,filter] duration-150 focus-visible:ring-2 focus-visible:ring-accent/50 disabled:pointer-events-none disabled:opacity-40'
export const primary = 'group/btn inline-flex items-center gap-1.5 btn-primary btn-lg'
export const secondary = 'group/btn inline-flex items-center gap-1.5 btn-quiet btn-lg'
export const mini = 'inline-flex items-center gap-1 btn-ghost btn-sm'
export const ghost = 'group/btn inline-flex items-center gap-1.5 btn-ghost btn-lg'
const green = `${btn} bg-ok text-white shadow-e1 hover:bg-ok`

function Stat({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: LucideIcon
  label: string
  value: number
  accent: string
}) {
  return (
    <div className="group/stat card px-3 py-2.5 transition-all duration-200 hover:shadow-md hover:ring-line-strong">
      <div className="flex items-center gap-1.5 text-micro font-medium uppercase tracking-label text-fg-3">
        <Icon
          className={`size-3.5 opacity-60 transition-opacity duration-200 group-hover/stat:opacity-100 ${accent}`}
          aria-hidden
        />
        {label}
      </div>
      <div
        className={`mt-1 text-display font-semibold tabular-nums tracking-tight transition-transform duration-200 group-hover/stat:translate-x-0.5 ${value ? accent : 'text-fg-4'}`}
      >
        {value}
      </div>
    </div>
  )
}

const STEPS = ['Requested', 'Preparing', 'Ready', 'In review', 'Reviewed']
const STEPS_MINE = ['Feedback', 'Preparing', 'With you', 'Fixing', 'All clear']

/** The pipeline: where the flow (server/flow.ts) says this PR is. The last step reached means every step is done. */

/** The PR's description, fetched when you open it (the live list leaves it out), again when the PR changes. */
export function Description({ pr, flush }: { pr: PrView; flush?: boolean }) {
  // flush : on its column's own edge, no padding of its own; the empty state is the page's
  // cached per PR and update: read again only when the PR changed
  const {
    data: b,
    error: bodyError,
    refetch: bodyAgain,
  } = useApi<{ body: string; bodyHtml: string }>(
    pr.hasBody ? `/prs/${enc(pr.id)}/body?at=${pr.updatedAt}` : undefined,
    { staleTime: Infinity },
  )
  const pad = flush ? '' : 'px-5 py-4'
  if (!pr.hasBody) return <p className="px-5 py-10 text-center text-reading text-fg-3">No description.</p>
  // its lines' own height while it is read: a bare spinner had none, and the text then pushed everything down
  if (!b) return <Skeleton lines={8} size="body" className={pad} error={bodyError} retry={() => void bodyAgain()} />
  // body_html is rendered and sanitized by GitHub, same as on github.com
  return b.bodyHtml ? (
    <div className={`prose ${pad}`} dangerouslySetInnerHTML={{ __html: b.bodyHtml }} />
  ) : (
    <p className={`whitespace-pre-wrap break-words text-body leading-relaxed text-fg-2 ${pad}`}>{b.body}</p>
  )
}

export type PrThreadProps = {
  openPane?: (t: 'explain' | 'check') => void // set by the page: how a chip opens one of its tabs
  ticket?: import('../lib.ts').TicketView // on the desk: the ticket this PR ships (the app shows it as a tab)
  sync?: Sync
  compact?: boolean // on the desk: its row above already shows the stack
  onOpenLinked: (l: Linked) => void // the linked ticket, in Exec
  pr: PrView
  feed: Activity[]
  now: number
  onBack: () => void
  toast: Say
  prs: PrView[]
  onSelect: (id: string) => void
  said?: import('../../server/contract.ts').Now // the Now line (its /next): the header's pill says the same in two words
}

/** Everything the PR page knows and can do, for either design to lay out: the flow's next step and its actions,
 *  the status chips, the agent's questions, the tabs' content and the dialogs. */
export function usePrThread({
  pr,
  feed,
  now,
  onBack,
  toast,
  prs,
  onSelect,
  sync,
  onOpenLinked,
  compact,
  openPane,
  said,
}: PrThreadProps) {
  const [copied, setCopied] = useState(false)
  const at = (path: string, body: unknown = {}) => api(`/prs/${enc(pr.id)}/${path}`, body)
  // Every action of the flow is its own write (act.ts): the button you pressed is the one that spins, ticks, or says
  // why it failed. Before, one `pending` flag for the whole page put the spinner on the main button whichever link was
  // clicked, and cleared on an unrelated change of the PR or after 20 seconds, whichever came first.
  // A success is on the button (its tick), so its toast is quiet; run from the box's commands, where no button shows
  // it, the same act says its result in a toast (elsewhere).
  const told = (ok: string) => ({
    onDone: (r: unknown) =>
      resumed(ok, (x, tone) => toast(x, tone, { quiet: x === ok }))(r as { opened?: boolean; command?: string }),
  })
  const crit = pr.crit
  const stacked = (pr.stack?.length ?? 0) > 1,
    pubLabel = stacked ? 'Smart publish the stack' : 'Push & reply'
  const A = {
    run: useAct(() => at('run'), told(pr.mine ? 'Revise queued' : 'Review queued')),
    finalize: useAct(() => at('run'), told('Revise queued: it brings the last comments into crit')),
    cancel: useAct(() => at('cancel'), told(SAY.stopped)),
    // the fix round, in the same session: what the threads were classed as decides what gets done
    fix: useAct(
      () =>
        at('reply', {
          text: FIX_ROUND,
        }),
      told('Fix round started'),
    ),
    fixCi: useAct(
      () => at('fix-ci', { ids: [pr.id] }),
      told(stacked ? "Fix CI: the stack's agent takes it" : 'Fix CI: an agent reads the failing checks'),
    ),
    // a stack's PR is pushed with the stack: Smart publish lands every ready PR and posts the replies, never one agent run
    publish: useAct(
      () => at('publish'),
      told(
        stacked
          ? 'Smart publish: landing the ready PRs, then posting the replies'
          : 'Publishing: the agent is pushing and replying',
      ),
    ),
    publishRebased: useAct(
      () => at('publish', { rebaseFirst: true }),
      told('Rebasing onto the PR below, then pushing and replying'),
    ),
    // a failed tool run: the same run again (same scope), or put it away. What it found (nothing to do) is news: said
    retryOp: useAct(
      (): Promise<{ count?: number; done?: string }> =>
        at('actions', { action: pr.op?.action, scope: pr.op?.scope ?? 'this' }),
      {
        onDone: (r) => {
          if (r.done || r.count === 0) toast(r.done ?? 'Already aligned: nothing to do')
        },
      },
    ),
    read: useAct(() => at('read'), told('Nothing waits on you there now')),
    dismissOp: useAct(() => at('op/dismiss')), // its failure used to be swallowed: the op stayed and nothing said why
    rerequest: useAct(() => at('rerequest'), told(`Asked ${pr.reviewers?.join(', ')} to review again`)),
    restartCrit: useAct(() => at('crit-restart'), { onDone: () => toast(`crit is back on :${crit?.port}`) }),
    // the stack above this one is outdated after a push below: a smart rebase brings it up (the whole stack when it is all yours)
    smartRebase: useAct(
      () =>
        at('actions', {
          action: 'smart-rebase',
          scope: pr.stack?.every((x) => x.author === pr.author.login) ? 'stack' : 'this',
        }),
      told('Smart rebase started'),
    ),
  }
  // by path, for the page's commands: the flow's own writes go through their act (no second run while one is under way)
  const act = (path: string, ok: string) =>
    path === 'run'
      ? A.run.elsewhere(toast, ok)()
      : path === 'cancel'
        ? A.cancel.elsewhere(toast, ok)()
        : path === 'publish'
          ? A.publish.elsewhere(toast, ok)()
          : at(path).then(resumed(ok, toast), (e: Error) => toast(e.message, 'error'))

  const url = pr.critOff ? undefined : critUrl(pr)
  const job = pr.job
  const busy = pr.status === 'preparing' || pr.status === 'queued' || pr.status === 'posting'
  // a finished run whose crit session is no longer running: still mid-review, so offer the restart
  const critDown =
    !pr.critOff &&
    !!job?.reviewDone &&
    !busy &&
    !!crit?.port &&
    !!crit.sessionKey &&
    !crit.live &&
    pr.status !== 'reviewed' &&
    pr.status !== 'clear'
  const restartCrit = A.restartCrit.elsewhere(toast)
  const [submit, setSubmit] = useState<{ event: 'COMMENT' | 'APPROVE'; drop?: boolean }>()
  // where this PR stands and what comes next: decided once, on the server (server/flow.ts), from the facts
  const flow = pr.flow
  const next = flow.next
  const asks = flow.state === 'asks'
  // its question is the next step: it leads the panel instead of a Do next that only points at it
  const askFirst = asks && !busy && next === 'answer'
  const waiting = pr.awaiting ?? pr.unresolved ?? 0
  const fixThreads = A.fix.elsewhere(toast, 'Fix round started')
  const resumeCmd = job && pr.repoPath ? `cd ${pr.repoPath} && claude --resume ${job.sessionId}` : undefined

  // a chip's "open Explain": the page owns its tabs and says how to open one
  const setTab = (t: 'explain' | 'check') => openPane?.(t)

  const KIND = {
    review: 'Review',
    revise: 'Revise',
    approve: 'Approve',
    post: 'Post review',
    publish: 'Push & reply',
    reply: 'Your reply',
  }
  // status at a glance; each chip opens its details, so the content keeps the full width
  // stacked on a PR that moved: rebase onto it first (the one rewrite you approve), then push
  const below = pr.stack && pr.stack[pr.stack.findIndex((s) => s.number === pr.number) - 1]
  const smartRebase = A.smartRebase.elsewhere(toast, 'Smart rebase started')
  // one line, in a fixed order; what doesn't fit waits behind "+N" (OneLine): the row never wraps
  const chips = (
    <OneLine>
      {/* what the agent left running on its own: first, so it is never missed */}
      {pr.behindBase && below && (
        <Btn
          variant="bare"
          act={A.smartRebase}
          icon={Layers}
          title={`#${below.number} below moved past this branch since it was last rebased. Nothing was pushed here; a smart rebase brings it up.`}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-ctl bg-wait/10 px-2.5 py-1 text-small font-medium text-wait-text ring-1 ring-wait/25 transition-colors hover:bg-wait/15"
        >
          Outdated: behind #{below.number} · Smart rebase
        </Btn>
      )}
      {/* crit, once it is part of this PR's flow: "not started" on an untouched PR says nothing */}
      {!pr.critOff && (crit?.port || crit?.live || job) && (
        <Chip
          icon={critDown ? CircleAlert : Radio}
          pulse={crit?.live}
          tone={crit?.live ? 'emerald' : critDown ? 'amber' : 'zinc'}
          label={
            crit?.live ? (
              <>crit{crit.unresolved ? ` · ${crit.unresolved} unresolved` : ''}</>
            ) : critDown ? (
              'crit'
            ) : crit?.port ? (
              'crit stopped'
            ) : (
              'crit not started'
            )
          }
        >
          <div className="grid grid-cols-2 gap-2">
            <Stat icon={Bot} label="AI findings" value={crit?.aiComments ?? 0} accent="text-accent-text" />
            <Stat icon={MessageSquare} label="Your notes" value={crit?.myComments ?? 0} accent="text-run-text" />
            <Stat icon={Hourglass} label="Unresolved" value={crit?.unresolved ?? 0} accent="text-wait-text" />
            <Stat icon={Check} label="Finishes" value={crit?.finishes ?? 0} accent="text-ok-text" />
          </div>
          {crit?.lastFinish && (
            <p className="mt-3 text-small text-fg-3">
              Last Finish Review {ago(crit.lastFinish.at, now)} ·{' '}
              {crit.lastFinish.approved ? 'approved' : `${crit.lastFinish.unresolved} unresolved`}
            </p>
          )}
          {/* crit went down while the review still needs it: the header shows one glyph, and the way back is here */}
          {critDown && (
            <>
              <p className="mt-3 text-small text-fg-3">
                crit stopped while the review still needs it. Your comments are kept.
              </p>
              <Btn
                variant="bare"
                act={A.restartCrit}
                icon={RotateCcw}
                className="mt-2.5 inline-flex items-center gap-1 rounded-ctl px-2.5 py-1 text-small font-medium text-wait-text ring-1 ring-wait/30 transition-colors hover:bg-wait/10"
              >
                Restart crit
              </Btn>
            </>
          )}
        </Chip>
      )}

      {/* while it runs, the status chip, the Shipping tile and the Now line already say so: the chip is for what it did */}
      {job && job.state !== 'running' && job.state !== 'queued' && (
        <Chip
          icon={job.error ? TriangleAlert : job.denials?.length ? ShieldAlert : Bot}
          tone={job.error ? 'rose' : job.denials?.length ? 'amber' : 'zinc'}
          label={
            <>
              {KIND[job.kind]} · {job.state}
              {job.endedAt ? ` · ${duration(job.startedAt, job.endedAt)}` : ''}
              {job.costUsd != null ? ` · $${job.costUsd.toFixed(2)}` : ''}
            </>
          }
        >
          <dl className="space-y-2 text-small">
            <Meta label="Last action">
              {KIND[job.kind]} · {job.state}
            </Meta>
            <Meta label="Duration">
              <span className="flex items-center gap-1 font-mono tabular-nums">
                <Timer className="size-3.5 text-fg-3" />
                {duration(job.startedAt, job.endedAt) || '–'}
              </span>
            </Meta>
            {job.costUsd != null && !basicNow() && (
              <Meta label="Cost">
                <span className="flex items-center gap-0.5 font-mono tabular-nums">
                  <DollarSign className="size-3.5 text-fg-3" />
                  {job.costUsd.toFixed(2)}
                </span>
              </Meta>
            )}
            <Meta label="Session">
              <button
                onClick={() =>
                  resumeCmd &&
                  navigator.clipboard.writeText(resumeCmd).then(() => {
                    setCopied(true)
                    toast('Resume command copied')
                    setTimeout(() => setCopied(false), 1500)
                  })
                }
                className="group/sid flex items-center gap-1 font-mono text-fg-2 transition-colors hover:text-accent-text"
                title="Copy resume command"
              >
                {job.sessionId.slice(0, 8)}
                {copied ? (
                  <Check className="size-3.5 text-ok-text" />
                ) : (
                  <Copy className="size-3.5 opacity-0 transition-opacity group-hover/sid:opacity-100 group-focus-visible/sid:opacity-100" />
                )}
              </button>
            </Meta>
          </dl>
          {job.error && (
            <p className="mt-3 flex items-start gap-2 rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text ring-1 ring-fail/30">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {job.error}
            </p>
          )}
          {!!job.denials?.length && (
            <p
              title={job.refused?.join('\n')}
              className="mt-3 flex items-start gap-2 rounded-ctl bg-wait/10 px-3 py-2 text-small text-wait-text ring-1 ring-wait/30"
            >
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Denied {job.denials.length}×: {[...new Set(job.denials)].join(', ')}
                {job.refused?.[0] && (
                  <>
                    {' '}
                    (first: <code className="font-mono text-meta">{job.refused[0].slice(0, 120)}</code>)
                  </>
                )}
                . The conversation shows each one where it happened; add what's needed in{' '}
                {inSettings('limits', 'Allowed tools')}.
              </span>
            </p>
          )}
        </Chip>
      )}

      {pr.op && (
        <Chip
          icon={pr.op.state === 'running' ? LoaderCircle : pr.op.state === 'failed' ? TriangleAlert : Check}
          pulse={pr.op.state === 'running'}
          tone={pr.op.state === 'failed' ? 'rose' : pr.op.state === 'done' ? 'emerald' : 'zinc'}
          label={
            <>
              {pr.op.label.replace(/ \(.*\)$/, '')} ·{' '}
              {pr.op.state === 'running'
                ? 'running'
                : pr.op.state === 'done'
                  ? pr.op.result && pr.op.result.length <= 28
                    ? pr.op.result
                    : 'done'
                  : 'failed'}
            </>
          }
        >
          <p className="text-small font-medium">{pr.op.label}</p>
          <p className="mt-1 text-small text-fg-3">
            {pr.op.state === 'running'
              ? `Started ${ago(pr.op.at, now)}. The conversation follows it.`
              : `${pr.op.result} · ${ago(pr.op.endedAt, now)}`}
          </p>
        </Chip>
      )}
      {/* an explanation being written is visible wherever you are, not only in the Explain tab */}
      {(pr.explain?.state === 'running' || pr.explain?.state === 'queued') && (
        <Chip
          icon={Sparkles}
          pulse={!pr.explain.step?.startsWith('Waiting:')}
          tone="zinc"
          label={
            pr.explain.state === 'queued'
              ? pr.explain.step?.startsWith('Waiting:')
                ? 'Explain · waiting for a machine'
                : 'Explain · queued'
              : `Explaining · ${/^Running\b|[/~]\w/.test(pr.explain.step ?? '') ? 'reading the code' : (pr.explain.step ?? 'working').toLowerCase()}`
          }
        >
          {/* queued where it can't be written (no machine with the checkout runs Concierge): the server says why */}
          <p className="text-small text-fg-2 ">
            {pr.explain.state === 'queued'
              ? pr.explain.step?.startsWith('Waiting:')
                ? pr.explain.step.slice(9)
                : 'Waiting its turn (a PR below it in the stack goes first, or the parallel limit is reached).'
              : 'The explanation is being written; the Explain tab shows the previous one meanwhile.'}
          </p>
          <button
            onClick={() => setTab('explain')}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-ctl px-2.5 py-1 text-small font-medium text-accent-text ring-1 ring-accent/30 hover:bg-accent/10"
          >
            Open Explain
          </button>
        </Chip>
      )}
      {/* NORM findings (review-exchange): where it departs from a written convention; advisory, never blocking */}
      {!!pr.crit?.drift && (
        <Chip icon={Scale} tone="zinc" label={`${pr.crit.drift} drift${pr.crit.drift === 1 ? '' : 's'}`}>
          <p className="text-small text-fg-2">
            The review found {pr.crit.drift === 1 ? 'a place' : `${pr.crit.drift} places`} where this departs from how
            its libraries, its language or the house write things down. Advisory: none of it blocks.
          </p>
          {/* where they are read: Check holds a review read in Concierge, crit any other, while it is up */}
          {!pr.mine && job?.critKey?.startsWith('cc-') ? (
            <Btn
              variant="quiet"
              size="sm"
              className="mt-2.5"
              onClick={(e) => {
                hide(e.currentTarget.closest<HTMLElement>('[popover]'))
                setTab('check')
              }}
            >
              Open Check
            </Btn>
          ) : (
            url && (
              <Btn
                variant="quiet"
                size="sm"
                className="mt-2.5"
                onClick={() => window.open(url, '_blank', 'noreferrer')}
              >
                Open crit
              </Btn>
            )
          )}
        </Chip>
      )}
      <Chip
        icon={FileDiff}
        tone="zinc"
        label={
          <>
            {pr.changedFiles} file{pr.changedFiles === 1 ? '' : 's'}{' '}
            <span className="text-ok-text">+{pr.additions}</span>{' '}
            <span className="text-fail-text">−{pr.deletions}</span>
          </>
        }
      >
        <dl className="space-y-2 text-small">
          <Meta label="Author">
            <a
              href={`https://github.com/${pr.author.login}`}
              target="_blank"
              rel="noreferrer"
              className="group/author flex items-center gap-1.5"
            >
              <Avatar src={pr.author.avatar} className="size-4.5 transition-transform group-hover/author:scale-110" />
              <span className="font-medium transition-colors group-hover/author:text-accent-text">
                {pr.author.login}
              </span>
            </a>
          </Meta>
          <Meta label="Opened">{ago(pr.createdAt, now)}</Meta>
          <Meta label="Updated">{ago(pr.updatedAt, now)}</Meta>
          <Meta label="Base">
            <span className="rounded-chip bg-fill px-1.5 py-0.5 font-mono">{pr.base}</span>
          </Meta>
          <Meta label="Head">
            <span className="block max-w-[180px] truncate rounded-chip bg-fill px-1.5 py-0.5 font-mono" title={pr.head}>
              {pr.head}
            </span>
          </Meta>
          {pr.mine ? (
            <>
              <Meta label="Unresolved threads">
                <span className={pr.unresolved ? 'font-semibold text-wait-text' : ''}>{pr.unresolved ?? 0}</span>
              </Meta>
              <Meta label="Decision">
                {pr.reviewDecision ? pr.reviewDecision.toLowerCase().replace(/_/g, ' ') : 'no reviews yet'}
              </Meta>
            </>
          ) : (
            <>
              <Meta label="Your review">
                {pr.myReview
                  ? `${pr.myReview.state.toLowerCase().replace('_', ' ')} ${ago(pr.myReview.submittedAt, now)}`
                  : 'none yet'}
              </Meta>
              <Meta label="Request">{pr.requested ? 'pending on you' : 'cleared on GitHub'}</Meta>
            </>
          )}
        </dl>
      </Chip>
    </OneLine>
  )

  const runFinalize = A.finalize.elsewhere(toast, 'Revise queued: it brings the last comments into crit')
  const { armed, arm } = useArm()
  const publish = () => arm('publish', () => void A.publish.run())
  const big = 'w-full py-2.5'
  const linkCls = 'hover:text-accent-text'
  const markRead = A.read.elsewhere(toast, 'Nothing waits on you there now')
  const needs = { disabled: !!pr.missing.length, title: pr.missing.length ? missingTitle(pr.missing) : undefined }
  const confirmPub = <ArmLabel>{`Confirm: ${pubLabel.toLowerCase()}`}</ArmLabel>
  // each action the flow can name: its main button, and its quiet "Also:" link; both show the same act
  const BIG: Partial<Record<FlowAction, ReactNode>> = {
    'fix-ci': (
      <Btn variant="primary" size="lg" className={big} icon={Wand} act={A.fixCi}>
        Fix CI
      </Btn>
    ),
    cancel: (
      <Btn
        variant="quiet"
        size="lg"
        className={`${big} hover:text-fail-text`}
        icon={Square}
        iconClass="fill-current"
        act={A.cancel}
      >
        {A.cancel.pending ? 'Stopping…' : SAY.stop}
      </Btn>
    ),
    // a failed run again: a publish asks twice as Publish does, a review to post opens its dialog, anything else runs
    retry:
      job?.kind === 'publish' ? (
        <Btn
          variant="primary"
          size="lg"
          className={big}
          icon={RotateCcw}
          act={A.publish}
          armed={armed === 'retry'}
          onClick={() => arm('retry', () => void A.publish.run())}
        >
          {armed === 'retry' ? confirmPub : 'Try again'}
        </Btn>
      ) : job?.kind === 'post' || job?.kind === 'approve' ? (
        <Btn
          variant="primary"
          size="lg"
          className={big}
          icon={RotateCcw}
          onClick={() => setSubmit({ event: job.kind === 'approve' ? 'APPROVE' : 'COMMENT' })}
        >
          Try again
        </Btn>
      ) : (
        <Btn variant="primary" size="lg" className={big} icon={RotateCcw} act={A.run}>
          Try again
        </Btn>
      ),
    crit: (
      <a href={url} target="_blank" rel="noreferrer" className={`${primary} ${big} justify-center`}>
        <MessagesSquare className="size-4" />
        {pr.mine ? 'Fix in crit' : 'Review in crit'}
      </a>
    ),
    fix: (
      <Btn variant="primary" size="lg" className={big} icon={Wand} act={A.fix}>
        {waiting ? `Fix the ${waiting === 1 ? 'thread' : `${waiting} threads`}` : 'Do the work left'}
      </Btn>
    ),
    publish: (
      <>
        <Btn
          variant="primary"
          size="lg"
          className={`${big} !bg-ok !text-white shadow-e1`}
          icon={Upload}
          act={A.publish}
          armed={armed === 'publish'}
          onClick={publish}
        >
          {armed === 'publish' ? confirmPub : pubLabel}
        </Btn>
        {pr.behindBase && below && (
          <Btn
            variant="quiet"
            size="lg"
            className={big}
            icon={Layers}
            act={A.publishRebased}
            armed={armed === 'publish-rebased'}
            onClick={() => arm('publish-rebased', () => void A.publishRebased.run())}
            title={`#${below.number} below moved past this branch. Rebase onto it first (a force-push with lease of this branch only), then push and reply.`}
          >
            {armed === 'publish-rebased' ? (
              <ArmLabel>Confirm rebase &amp; push</ArmLabel>
            ) : (
              `Rebase on #${below.number}, then push`
            )}
          </Btn>
        )}
      </>
    ),
    post: (
      <Findings
        pr={pr}
        critUrl={url}
        onSubmit={(event, drop) => setSubmit({ event, drop })}
        onRestartCrit={critDown ? restartCrit : undefined}
      />
    ),
    finalize: (
      <Btn variant="primary" size="lg" className={big} icon={Wand} act={A.finalize} {...needs}>
        Finish the last {waiting === 1 ? 'comment' : `${waiting} comments`}
      </Btn>
    ),
    run: (
      <Btn
        variant="primary"
        size="lg"
        className={big}
        icon={pr.mine ? Wand : Play}
        iconClass={pr.mine ? '' : 'fill-current'}
        act={A.run}
        {...needs}
      >
        {pr.mine ? (job ? 'Revise the new feedback' : 'Run revise') : job ? 'Review the new push' : 'Run review'}
      </Btn>
    ),
    merge: (
      <a href={pr.url} target="_blank" rel="noreferrer" className={`${green} ${big} justify-center`}>
        <GitPullRequest className="size-4" />
        Merge on GitHub
      </a>
    ),
    rerequest: pr.reviewers?.length ? (
      <Btn
        variant="primary"
        size="lg"
        className={big}
        icon={Send}
        act={A.rerequest}
        armed={armed === 'rerequest'}
        onClick={() => arm('rerequest', () => void A.rerequest.run())}
      >
        {armed === 'rerequest' ? (
          <ArmLabel>{`Confirm: ask ${pr.reviewers.join(', ')}`}</ArmLabel>
        ) : (
          `Ask ${pr.reviewers.join(', ')} to re-review`
        )}
      </Btn>
    ) : null,
    'restart-crit': (
      <Btn variant="quiet" size="lg" className={big} icon={RotateCcw} act={A.restartCrit}>
        Restart crit
      </Btn>
    ),
    'retry-op': pr.op && (
      <Btn variant="primary" size="lg" className={big} icon={RotateCcw} act={A.retryOp}>
        Try {pr.op.label.replace(/ \(.*\)$/, '').toLowerCase()} again
      </Btn>
    ),
  }
  const LINK: Partial<Record<FlowAction, ReactNode>> = {
    crit: url && (
      <a key="crit" href={url} target="_blank" rel="noreferrer" className={linkCls}>
        Open crit
      </a>
    ),
    fix: (
      <Btn key="fix" variant="bare" className={linkCls} act={A.fix}>
        Fix the threads
      </Btn>
    ),
    publish: (
      <Btn
        key="publish"
        variant="bare"
        className={armed === 'publish' ? 'font-semibold text-accent-text' : linkCls}
        act={A.publish}
        onClick={publish}
      >
        {armed === 'publish' ? confirmPub : pubLabel}
      </Btn>
    ),
    post: (
      <button key="post" className={linkCls} onClick={() => setSubmit({ event: 'COMMENT' })}>
        Post review
      </button>
    ),
    'restart-crit': (
      <Btn key="rc" variant="bare" className={linkCls} act={A.restartCrit}>
        Restart crit to go through them yourself
      </Btn>
    ),
    'dismiss-op': (
      <Btn key="dismiss" variant="bare" className={linkCls} act={A.dismissOp}>
        Dismiss
      </Btn>
    ),
    read: (
      <Btn
        key="read"
        variant="bare"
        className={linkCls}
        act={A.read}
        title="None of it needs an answer (a status note): it stops waiting on you, without a run"
      >
        Nothing to answer
      </Btn>
    ),
    run: (
      <Btn key="run" variant="bare" className={linkCls} act={A.run}>
        <Swap on={pr.mine} alt="Revise">
          Review
        </Swap>
      </Btn>
    ),
    finalize: (
      <Btn key="finalize" variant="bare" className={linkCls} act={A.finalize}>
        Finish the last comments
      </Btn>
    ),
    merge: (
      <a key="merge" href={pr.url} target="_blank" rel="noreferrer" className={linkCls}>
        Merge on GitHub
      </a>
    ),
  }
  const also = flow.also.map((a) => LINK[a]).filter(Boolean)
  const alsoLine = also.length > 0 && (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-small text-fg-3">
      <span className="text-fg-3">Also:</span>
      {also.flatMap((x, i) =>
        i
          ? [
              <span key={`d${i}`} className="text-fg-4">
                ·
              </span>,
              x,
            ]
          : [x],
      )}
    </p>
  )
  const doNext = (
    <div className="space-y-2">
      {(next === 'run' || next === 'finalize') && <Missing names={pr.missing} />}
      {next === 'cancel' && (
        <Working
          why={
            pr.waiting
              ? `Waiting for ${pr.waiting.label}: ${pr.waiting.why}${pr.waiting.until ? ` until ${new Date(pr.waiting.until).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. Another account takes it if one is set to stand in (${inSettings('accounts')}).`
              : flow.why
          }
          feed={feed}
          onStop={() => at('cancel')}
          bg={{ base: `/prs/${enc(pr.id)}`, count: pr.background }}
          toast={toast}
        />
      )}
      {next && next !== 'answer' && next !== 'cancel' && BIG[next]}
      {next !== 'cancel' && next !== 'post' && (
        <p className={next === 'answer' || !next ? 'text-body leading-relaxed text-fg-2 ' : 'text-small text-fg-3'}>
          {flow.why}
        </p>
      )}
      {alsoLine}
    </div>
  )
  const statusField = (() => {
    const m = statusMeta(pr)
    // one wording: where the Now line has spoken, the pill is its short form and its tone (the status's own
    // word said "Reviewed" or "All clear" while a tool of Concierge's ran)
    const at = standingOf(said, stateOfPr(pr)),
      short = at && wordOf(at)
    const tone = (
      {
        publish: 'publish',
        fail: 'rose',
        run: 'blue',
        ok: 'emerald',
        wait: 'amber',
        idle: 'zinc',
      } as const satisfies Record<string, StatusTone>
    )[at ? lookOf(at.state).tone : m.kind]
    const steps = pr.mine ? STEPS_MINE : STEPS
    return (
      <StatusField
        label={short ?? m.label + (pr.status === 'approved' && pr.awaiting ? ` · ${pr.awaiting} to answer` : '')}
        icon={stateIcon(at?.state ?? m.state)}
        spin={lookOf(at?.state ?? m.state).mark.shape === 'ring'}
        tone={tone}
        steps={steps}
        at={flow.step >= 4 ? steps.length : flow.step}
        broken={flow.broken}
      />
    )
  })()
  const parentLinks = (
    <>
      <LinkedPills linked={pr.linked} onOpen={onOpenLinked} />
      <a
        href={pr.url}
        target="_blank"
        rel="noreferrer"
        title="Open on GitHub (g h)"
        className="group/link inline-flex items-center gap-0.5 font-mono transition-colors hover:text-accent-text"
      >
        {pr.repo.split('/')[1]}#{pr.number}
        <ArrowUpRight className="size-3.5 -translate-x-0.5 opacity-0 transition-all group-hover/link:translate-x-0 group-hover/link:opacity-100 group-focus-visible/link:translate-x-0 group-focus-visible/link:opacity-100" />
      </a>
      {pr.draft && <span className="rounded-full bg-fill px-2 py-0.5 text-meta font-medium text-fg-2 ">Draft</span>}
    </>
  )
  const stackNav =
    pr.stack && !compact ? (
      <StackNav
        keys
        items={stackItems(pr, prs)}
        current={pr.id}
        onOpen={(x) =>
          x.url && !prs.some((p) => p.id === x.id) ? window.open(x.url, '_blank', 'noreferrer') : onSelect(x.id)
        }
      />
    ) : undefined
  const headerActions = (
    <>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" title="Open crit (o)" className={mini}>
          <MessagesSquare className="size-3.5" />
          <span className="hidden @mid:inline">crit</span>
        </a>
      )}
      {resumeCmd && (
        <button
          className={mini}
          onClick={() => act('resume-terminal', 'Opened the session in Terminal')}
          title="Open the agent session in Terminal (r)"
        >
          <SquareTerminal className="size-3.5" />
          <span className="hidden @mid:inline">Resume</span>
        </button>
      )}
      <a href={pr.url} target="_blank" rel="noreferrer" className={mini} title="Open on GitHub (g h)">
        <GitPullRequest className="size-3.5" />
        <span className="hidden @mid:inline">GitHub</span>
      </a>
      <button
        className={`${mini} px-1.5`}
        onClick={() => act('dismiss', 'Hidden until requested again')}
        title="Hide it until your review is requested again"
        aria-label="Hide until requested again"
      >
        <EyeOff className="size-3.5" />
      </button>
      {/* (last: what shows before it comes and goes to its left, and the bookmark stays where it is) */}
      <PinButton pinKey={`pr:${pr.id}`} on={pr.pinned} className={`${mini} px-1.5`} toast={toast} />
    </>
  )
  const people = <People pr={pr} />
  return {
    statusField,
    parentLinks,
    stackNav,
    headerActions,
    people,
    pr,
    feed,
    onBack,
    toast,
    prs,
    onOpenLinked,
    act,
    url,
    job,
    busy,
    critDown,
    restartCrit,
    submit,
    setSubmit,
    flow,
    next,
    asks,
    askFirst,
    fixThreads,
    resumeCmd,
    below,
    smartRebase,
    chips,
    runFinalize,
    markRead,
    BIG,
    alsoLine,
    doNext,
  }
}

export const Meta = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <dt className="shrink-0 text-fg-3">{label}</dt>
    <dd className="min-w-0 text-right text-fg-2 ">{children}</dd>
  </div>
)

/**
 * A review that is ready: what to do with its findings is the decision. One verdict is suggested by the findings (a blocking
 * finding goes up as comments, else approve) as the button to press, the others
 * offered beside it. Each says what it publishes; the dialog that follows confirms it before anything reaches GitHub.
 */
function Findings({
  pr,
  critUrl,
  onSubmit,
  onRestartCrit,
}: {
  pr: PrView
  critUrl?: string
  onSubmit: (event: 'COMMENT' | 'APPROVE', drop?: boolean) => void
  onRestartCrit?: () => void
}) {
  const k = pr.crit?.aiComments ?? 0,
    b = pr.crit?.blocking ?? 0
  type Pick = {
    id: 'comment' | 'approve' | 'approve-quiet'
    icon: LucideIcon
    title: string
    sub: string
    go: () => void
    tone: string
  }
  const picks: Pick[] = [
    {
      id: 'comment',
      icon: Send,
      title: k ? `Post ${k === 1 ? 'it' : `the ${k}`} as comments` : 'Post a note',
      sub: k
        ? 'A comment review: your note first, each finding on its line. No verdict.'
        : 'A comment review with your note, no verdict.',
      go: () => onSubmit('COMMENT', !k),
      tone: 'text-accent-text',
    },
    {
      id: 'approve',
      icon: CheckCheck,
      title: k ? 'Approve, with the findings' : 'Approve',
      sub: k
        ? 'Approves and posts the findings as comments for the author.'
        : 'Nothing to flag: approve, with a note if you like.',
      go: () => onSubmit('APPROVE'),
      tone: 'text-ok-text',
    },
    ...(k
      ? [
          {
            id: 'approve-quiet' as const,
            icon: Check,
            title: 'Approve without them',
            sub: 'Approves with only your note. The findings stay in crit, unposted.',
            go: () => onSubmit('APPROVE', true),
            tone: 'text-fg-3',
          },
        ]
      : []),
  ]
  // the findings decide: a blocking one goes up as comments (the author changes it first), anything less is an approve
  const suggested = b ? 'comment' : 'approve'
  const [first, ...rest] = [...picks.filter((x) => x.id === suggested), ...picks.filter((x) => x.id !== suggested)]
  const reason = !k
    ? 'The review found nothing to flag.'
    : b
      ? `${b} of the ${k} ${b === 1 ? 'is' : 'are'} blocking: the author should change ${b === 1 ? 'it' : 'them'} before merge.`
      : `None of the ${k} is blocking.`
  const row =
    'group flex w-full items-center gap-3 rounded-ctl px-3 py-1.5 text-left transition-colors duration-150 hov'
  return (
    <div className="space-y-2">
      {/* what the review found; which of these to take is yours, or the review skill's next steps say */}
      <p className="px-1 text-meta text-fg-3">{reason}</p>
      <button
        onClick={first.go}
        title={first.sub}
        className="btn-primary flex w-full items-center justify-center gap-2"
      >
        <first.icon className="size-4 shrink-0" />
        {first.title}
      </button>
      <div>
        {rest.map((x) => (
          <button key={x.id} onClick={x.go} title={x.sub} className={row}>
            <x.icon className={`size-4 shrink-0 ${x.tone}`} />
            <span className="min-w-0 flex-1 truncate text-body font-medium text-fg-1">{x.title}</span>
          </button>
        ))}
        {k > 0 &&
          (critUrl ? (
            <a
              href={critUrl}
              target="_blank"
              rel="noreferrer"
              title="Resolve, edit or add comments, then come back to post."
              className={row}
            >
              <MessagesSquare className="size-4 shrink-0 text-fg-3" />
              <span className="min-w-0 flex-1 truncate text-body font-medium text-fg-1">
                Go through them in crit first
              </span>
              <ArrowUpRight className="size-3.5 shrink-0 text-fg-4" />
            </a>
          ) : (
            onRestartCrit && (
              <button onClick={onRestartCrit} title="Your comments are kept." className={row}>
                <RotateCcw className="size-4 shrink-0 text-fg-3" />
                <span className="min-w-0 flex-1 truncate text-body font-medium text-fg-1">
                  Restart crit to go through them
                </span>
              </button>
            )
          ))}
      </div>
    </div>
  )
}

const VERDICT = {
  APPROVED: { label: 'approved', badge: 'bg-ok', icon: Check },
  CHANGES_REQUESTED: { label: 'asked for changes', badge: 'bg-fail', icon: X },
  COMMENTED: { label: 'commented', badge: 'bg-fg-4', icon: MessageSquare },
  REQUESTED: { label: 'asked to review, not yet', badge: 'bg-wait', icon: Hourglass },
} as const

/** Who it waits on, as faces: on yours, each reviewer with a badge for their latest word; on theirs, its author. */
export function People({ pr }: { pr: PrView }) {
  const face = (who: string) => `https://github.com/${encodeURIComponent(who)}.png?size=64`
  if (!pr.mine)
    return (
      <a
        href={`https://github.com/${pr.author.login}`}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 text-small text-fg-3 transition-colors hov hover:text-fg-1"
        title={`Opened by ${pr.author.login}`}
      >
        <img src={pr.author.avatar} alt="" className="size-5 rounded-full ring-1 ring-line" />
        {pr.author.login}
      </a>
    )
  const v = pr.verdicts ?? []
  if (!v.length) return null
  const done = v.filter((x) => x.state === 'APPROVED').length
  return (
    <span className="flex items-center gap-2" title={v.map((x) => `${x.who}: ${VERDICT[x.state].label}`).join('\n')}>
      <span className="flex -space-x-1.5">
        {v.slice(0, 6).map((x) => {
          const m = VERDICT[x.state]
          return (
            <a
              key={x.who}
              href={`https://github.com/${x.who}`}
              target="_blank"
              rel="noreferrer"
              className="relative transition-transform duration-150 hover:z-10 hover:-translate-y-0.5"
            >
              <img
                src={face(x.who)}
                alt={x.who}
                className={`size-6 rounded-full ring-2 ring-surface-1 ${x.state === 'REQUESTED' ? 'opacity-60 grayscale' : ''}`}
              />
              <span
                className={`absolute -bottom-0.5 -right-0.5 flex size-3 items-center justify-center rounded-full ring-2 ring-surface-1 ${m.badge}`}
              >
                <m.icon className="size-2 text-white" strokeWidth={3.5} />
              </span>
            </a>
          )
        })}
      </span>
      {/* the word that decides it: changes asked for beat any approval count */}
      <span
        className={`text-small tabular-nums ${v.some((x) => x.state === 'CHANGES_REQUESTED') ? 'text-fail-text' : 'text-fg-3'}`}
      >
        {v.some((x) => x.state === 'CHANGES_REQUESTED')
          ? `${v
              .filter((x) => x.state === 'CHANGES_REQUESTED')
              .map((x) => x.who)
              .join(', ')} asked for changes`
          : `${done}/${v.length} approved`}
      </span>
    </span>
  )
}

export function SubmitDialog({
  pr,
  event,
  drop,
  onClose,
  toast,
}: {
  pr: PrView
  event: 'COMMENT' | 'APPROVE'
  drop?: boolean
  onClose: () => void
  toast: (msg: string, tone?: 'ok' | 'error') => void
}) {
  const [note, setNote] = useDraft(`submit:${pr.id}`)
  const [gif, setGif] = useState('')
  const [sending, setSending] = useState(false)
  const ref = useRef<HTMLDialogElement>(null)
  const approve = event === 'APPROVE'
  const findings = pr.crit?.aiComments ?? 0
  const send = () => {
    setSending(true)
    api(`/prs/${enc(pr.id)}/submit`, { event, note, gif, findings: drop ? 'drop' : 'post' }).then(
      () => {
        toast(approve ? 'Approving: the agent is posting it now' : 'Posting: the agent is submitting the review')
        onClose()
      },
      (e: Error) => {
        toast(e.message, 'error')
        setSending(false)
      },
    )
  }
  const field =
    'w-full rounded-ctl bg-fill/60 px-3 py-2 text-body outline-none ring-1 ring-line transition-all placeholder:text-fg-3 hover:ring-line-strong focus:bg-surface-1 focus:ring-2 focus:ring-accent/60'

  return (
    <dialog
      ref={(d) => {
        ref.current = d
        if (d && !d.open) d.showModal()
      }}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto w-[min(520px,calc(100vw/var(--z)-32px))] animate-[toast-in_200ms_var(--ease-snappy)] rounded-card bg-surface-1 p-0 text-fg-1 shadow-2xl ring-1 ring-line backdrop:bg-zinc-950/40 backdrop:backdrop-blur-sm "
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
        className="space-y-4 p-5"
      >
        <header className="flex items-start gap-3">
          <span
            className={`flex size-9 shrink-0 items-center justify-center rounded-ctl ${approve ? 'bg-ok/10 text-ok-text' : 'bg-accent/10 text-accent-text'}`}
          >
            {approve ? <CheckCheck className="size-5" /> : <Send className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">
              {approve
                ? drop && findings
                  ? 'Approve without the findings'
                  : 'Approve'
                : drop
                  ? 'Post a note'
                  : 'Post review'}{' '}
              · #{pr.number}
            </h2>
            <p className="mt-0.5 text-body text-fg-3">
              {drop || !findings ? (
                <>
                  Only your note goes to GitHub{approve ? ', as an approval' : ', as a comment review'}.
                  {findings > 0 && ` The ${findings} finding${findings === 1 ? '' : 's'} stay in crit.`}
                </>
              ) : (
                <>
                  The agent tidies the {findings} crit finding{findings === 1 ? '' : 's'} plus your notes, then submits
                  them to GitHub{approve ? ' as an approval' : ' as a comment review'}.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="rounded-ctl p-1 text-fg-3 transition-colors hov hover:text-fg-2"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </header>
        <label className="block space-y-1.5">
          <span className="text-small font-medium text-fg-2">
            Your note <span className="font-normal text-fg-3">(optional, opens the review body)</span>
          </span>
          <textarea
            autoFocus
            rows={4}
            maxLength={4000}
            required={drop && !approve}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={`${field} resize-y`}
            placeholder={
              approve
                ? 'Looks good, nice cleanup of the budget section.'
                : 'A few things to look at before this goes in.'
            }
          />
        </label>
        {approve && (
          <label className="block space-y-1.5">
            <span className="text-small font-medium text-fg-2">
              GIF URL <span className="font-normal text-fg-3">(optional)</span>
            </span>
            <input
              type="url"
              pattern="https://.*"
              value={gif}
              onChange={(e) => setGif(e.target.value)}
              className={field}
              placeholder="https://media.giphy.com/…"
            />
          </label>
        )}
        <footer className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={() => ref.current?.close()} className={ghost}>
            Cancel
          </button>
          <button type="submit" disabled={sending} className={approve ? `${btn} bg-ok text-white shadow-sm` : primary}>
            {sending ? (
              <Spinner size="md" />
            ) : approve ? (
              <CheckCheck className="size-4" />
            ) : (
              <Send className="size-4" />
            )}
            <Swap on={approve} alt="Approve on GitHub">
              Post to GitHub
            </Swap>
          </button>
        </footer>
      </form>
    </dialog>
  )
}

/** The stack this PR sits in, bottom to top, as StackNav rows: the tracked ones with how they stand; the rest open GitHub. */
export function stackItems(pr: PrView, prs: PrView[]): NavItem[] {
  const tracked = new Map(prs.map((p) => [`${p.repo}#${p.number}`, p]))
  return pr.stack!.map((s) => {
    const t = tracked.get(`${s.repo}#${s.number}`),
      m = t && statusMeta(t)
    return {
      id: t?.id ?? `${s.repo}#${s.number}`,
      kind: 'pr' as const,
      ref: `#${s.number}`,
      title: s.title,
      url: s.url,
      dot: m?.dot ?? 'bg-fill-strong',
      at: m?.state,
      state: m?.label ?? 'not requested from you; opens GitHub',
      threads: t?.mine ? t.unresolved : undefined,
    }
  })
}

const TURN = {
  changed: { label: 'Changed', tone: 'text-accent-text bg-accent/10' },
  held: { label: 'Held', tone: 'text-wait-text bg-wait/10' },
  dropped: { label: 'Dropped', tone: 'text-fg-2 bg-fg-3/10 ' },
} as const

/** How the PR changed direction, push by push, newest first: a few words a line, and whose ask it answers. */
export function Turns({ pr }: { pr: PrView }) {
  type T = { at: string; to: string; lines: { kind: keyof typeof TURN; text: string; who?: string; url?: string }[] }
  // cached per push: they only change when it does
  const q = useApi<{ turns: T[] }>(`/prs/${enc(pr.id)}/turns?at=${pr.headSha}`, { staleTime: Infinity })
  const turns = q.data?.turns ?? (q.isError ? [] : undefined)
  if (!turns) return <Skeleton lines={5} size="body" className="px-5 py-4" />
  if (!turns.length)
    return (
      <p className="px-5 py-6 text-small text-fg-3">
        No turns yet. Each push after a review lists here what changed direction, what was held and what was dropped.
      </p>
    )
  return (
    <ol className="space-y-4 px-5 py-4">
      {turns.map((t) => (
        <li key={t.at}>
          <p className="text-meta text-fg-3">
            <span className="font-mono">{t.to.slice(0, 7)}</span> ·{' '}
            {new Date(t.at).toLocaleString('en-GB', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
          <ul className="mt-1.5 space-y-1">
            {t.lines.map((l, i) => (
              <li key={i} className="flex items-baseline gap-2 text-body text-fg-1 ">
                <span
                  className={`w-[58px] shrink-0 rounded-chip px-1.5 py-px text-center text-micro font-semibold ${TURN[l.kind].tone}`}
                >
                  {TURN[l.kind].label}
                </span>
                <span className="min-w-0">
                  {l.text}
                  {l.who && (
                    <>
                      {' '}
                      ·{' '}
                      {l.url ? (
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-fg-3 hover:text-accent-text hover:underline"
                        >
                          {l.who}
                        </a>
                      ) : (
                        <span className="text-fg-3">{l.who}</span>
                      )}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  )
}
