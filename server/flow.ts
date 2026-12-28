import { pendingOf } from './reply.ts'
// Where a PR stands and what comes next, decided in one place from the facts. The rules are checked in order and the
// first that matches wins, so the same facts always give the same answer, and the page, the pipeline and the Next
// panel all read this one answer.
import type { Crit, Status } from './crit.ts'
import { isFollowUp, state, type Job, type Pr } from './store.ts'

export type FlowState =
  | 'closed'
  | 'no-checkout'
  | 'working'
  | 'failed'
  | 'asks'
  // your PR
  | 'ready-to-merge'
  | 'answered'
  | 'waiting'
  | 'feedback'
  | 'in-crit'
  | 'needs-fix'
  | 'fixed'
  | 'ci-failed'
  // someone else's
  | 'to-review'
  | 'ready-to-post'
  | 'reviewed'
  // a tool run on it
  | 'tool-running'
  | 'tool-failed'

export type FlowAction =
  | 'run'
  | 'finalize'
  | 'crit'
  | 'restart-crit'
  | 'fix'
  | 'publish'
  | 'post'
  | 'merge'
  | 'rerequest'
  | 'answer'
  | 'cancel'
  | 'retry'
  | 'fix-ci' // an agent reads the failing checks, fixes the cause and commits (Push & reply sends it)
  | 'read' // what waits on you needs no answer (a status note): counted as read, without a run
  | 'retry-op'
  | 'dismiss-op' // a tool run (Smart rebase, re-run checks…): run it again, or put the failure away

export type Flow = {
  state: FlowState
  step: number // 0–4 in the pipeline (yours: Feedback, Preparing, In crit, Fixing, All clear; theirs: Requested, Preparing, Ready, In review, Reviewed)
  broken?: boolean // the pipeline marks the current step as failed
  why: string // one sentence: what is true right now
  next?: FlowAction
  also: FlowAction[] // other moves that make sense here, quieter
  waits?: string // working, with no agent at it: what Concierge runs or watches for the agent ("CI", "a job")
  of?: FlowState // while a tool run shows (tool-running, tool-failed): where the PR itself is
}

export type FlowIn = {
  mine: boolean
  closed: boolean
  hasCheckout: boolean
  headSha: string
  reviewDecision?: string | null
  awaiting: number // open threads and PR comments whose last word isn't yours
  unresolved: number
  reviewers: number // people you can ask to review again
  feedbackAt?: string
  reviewed: boolean // theirs: your review stands (on this head, or on an earlier one and they haven't asked you again)
  myVerdict?: string // theirs: your last review's verdict (APPROVED, CHANGES_REQUESTED, COMMENTED)
  pushedSince?: boolean // theirs: the author pushed after your last review
  askedAgain?: boolean // theirs: they asked for your review again after it
  job?: Pick<Job, 'kind' | 'state' | 'headSha' | 'reviewDone' | 'roundAt'> & { asks: boolean }
  ciFailed?: boolean // your PR: the head commit's checks fail
  toPublish?: boolean // your PR: the last run left work only a push or post finishes (its publish steps, hidden as asks), nothing pushed since
  settled?: boolean // every comment waiting on you was seen by a run that found nothing to do (no new one since)
  crit?: { live: boolean; finishes: number; known: boolean; findings?: number; open?: number; blocking?: number } // known: there is a crit session to open or restart; findings: the AI review's comments, open: unresolved
  op?: { label: string; state: 'running' | 'done' | 'failed'; result?: string } // the latest tool run
  waits?: string // what Concierge runs for its agent now (a job, a watch): it is working, not waiting on you
  waitsFor?: string // the same in a word or two, for its state: "CI", "a job"
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const verdictWord = (v?: string) =>
  v === 'APPROVED'
    ? 'approved'
    : v === 'CHANGES_REQUESTED'
      ? 'requested changes on'
      : v === 'COMMENTED'
        ? 'commented on'
        : 'reviewed'

/**
 * Red CI that is still yours. The head's checks fail (ci.ts reads them check by check), and either no Fix CI took this
 * red (its signature), or the one that did is over and left nothing: no run on it now, and 10 minutes since it ended
 * (time for its patch to reach the ledger). A patch that did reach it makes the PR ready to publish whatever CI says
 * (index.ts, pending first), so this only decides what is left: red, or being fixed. A re-run that fails again, or a
 * new head's red, is another red: offered again.
 */
export const CI_GRACE = 10 * 60_000
export function ciRed(
  p: Pick<Pr, 'ci' | 'headSha' | 'ciFixedFor' | 'ciFixAt' | 'job' | 'byStack'>,
  now = Date.now(),
): boolean {
  if (p.ci?.state !== 'failure' || p.ci.sha !== p.headSha) return false
  if (!p.ci.sig || p.ciFixedFor !== p.ci.sig) return true
  const busy = p.job?.state === 'running' || p.job?.state === 'queued' || p.byStack?.state === 'working'
  if (busy) return false
  const ended = [p.job?.endedAt, p.byStack?.at, p.ciFixAt]
    .filter((x): x is string => !!x)
    .sort()
    .at(-1)
  return !ended || now - Date.parse(ended) > CI_GRACE
}

/** Red CI as the PR's state: Fix CI is the move (its fix goes to the ledger, Publish sends it). */
export const ciFlow = (awaiting = 0): Flow => ({
  state: 'ci-failed',
  step: 3,
  broken: true,
  why: `CI fails on the head commit.${awaiting ? ` ${n(awaiting, 'comment')} also ${awaiting === 1 ? 'waits' : 'wait'} on you.` : ''} Fix CI fixes the cause as a fix for Publish (a flaky failure it re-runs); nothing is pushed until you publish.`,
  next: 'fix-ci',
  also: awaiting ? ['fix'] : [],
})

type Said = { status: Status; flow: Flow }
/** A PR's state from what the stack's agent did on it; undefined: its own state stands (the agent works on it, or a check failed). */
export function stackFlow(b: NonNullable<Pr['byStack']>, pending: boolean): Said | undefined {
  // marked or checked: what Publish lands is the ledger, not the agent's word. Said, but nothing reached it: said so
  if ((b.state === 'marked' || b.state === 'checked') && pending)
    return {
      status: 'to-publish',
      flow: {
        state: 'fixed',
        step: 3,
        why: `The stack's agent ${b.state === 'checked' ? 'fixed and checked it' : 'committed the fixes'}; they wait for Publish. Publish lands them and posts the replies.`,
        next: 'publish',
        also: [],
      },
    }
  if (b.state === 'marked' || b.state === 'checked')
    return {
      status: 'in-review',
      flow: {
        state: 'waiting',
        step: 4,
        why: "Nothing of it waits for Publish: its fixes are on GitHub (or the one the agent named didn't reach Concierge; its history says). The reviewers have the next move.",
        also: [],
      },
    }
  if (b.state === 'clean')
    return {
      status: 'in-review',
      flow: {
        state: 'waiting',
        step: 4,
        why: "The stack's agent found nothing to change here: the reviewers have the next move.",
        also: [],
      },
    }
  if (b.state === 'yours')
    return {
      status: 'ready',
      flow: {
        state: 'asks',
        step: 3,
        why: `The stack's agent needs you: ${b.note ?? 'see its report'}`,
        next: 'answer',
        also: [],
      },
    }
}

/**
 * What is said about your PR before its own flow is asked (viewFlow orders it against red CI and the rest), from the
 * ledger and the stack agent's word. One place, in this order:
 *   1. feedback newer than everything held and than the agent's word: nothing is said, the PR's own state shows it
 *   2. something held for Publish (a fix, a drafted reply), unless the stack still works on it, a check of it failed,
 *      or it asks you: "waits for Publish"
 *   3. the stack agent's word on it, while it holds
 */
export function saidOf(o: {
  mine: boolean
  held: { at: string }[]
  feedbackAt?: string
  byStack?: Pr['byStack']
  wordHolds: boolean
}): { said?: Said; newer: boolean } {
  const newer = feedbackIsNewer(o.feedbackAt, o.held, o.byStack?.at)
  const pending =
    o.mine &&
    o.held.length > 0 &&
    !newer &&
    !(o.wordHolds && ['working', 'check-failed', 'yours'].includes(o.byStack!.state))
  const said = pending
    ? stackFlow({ ...o.byStack, state: 'marked' } as NonNullable<Pr['byStack']>, true)
    : o.mine && !newer && o.wordHolds
      ? stackFlow(o.byStack!, false)
      : undefined
  return { said, newer }
}

/** Work the agent of a PR in a stack left to do (not a decision): the stack's pass takes it (Drive), never "ready" on a guess. */
export const workLeft = (left: string[]): Said | undefined =>
  left.length
    ? {
        status: 'in-review',
        flow: {
          state: 'needs-fix',
          step: 3,
          why: `Work left for the stack's pass: ${left.join('; ').slice(0, 300)}`,
          next: 'fix',
          also: [],
        },
      }
    : undefined

/**
 * Your PR's state in the list, from what decides it, in this order (each rule has a test, flow.test.ts):
 *   1. a fix or reply in the ledger waits for Publish: purple, whatever CI or the threads say (Publish sends it, and
 *      re-runs CI on the new head)
 *   2. the stack's agent needs you on it, or still works on it: that
 *   3. red CI on a PR whose own state came from the stack's word or its leftovers: red, Fix CI
 *   4. the stack found nothing left and GitHub approved it: approved
 *   5. the stack's word; 6. work its agent left for the pass; 7. the PR's own flow (which orders red itself)
 */
/**
 * Feedback newer than everything held for Publish (fixes, drafted replies) and than the stack agent's word: the PR's
 * own state, threads waiting on you, wins over "waits for Publish". A PR read "Smart publish the stack" with ten new
 * threads waiting, because two older drafts were still held.
 */
export const feedbackIsNewer = (feedbackAt: string | undefined, held: { at: string }[], saidAt?: string) =>
  !!feedbackAt && held.every((x) => x.at < feedbackAt) && (!saidAt || saidAt < feedbackAt)

/** A PR of yours that conflicts with its base is never "all clear", "approved" or "with reviewers": nothing can land
 *  and no CI runs until it is rebased, so the list says that (it sat under All clear with a rebase waiting). */
export function viewFlow(o: Parameters<typeof viewFlow0>[0] & { conflict?: boolean }): Said {
  const v = viewFlow0(o)
  return o.conflict && (['clear', 'approved', 'answered'].includes(v.status) || v.flow.state === 'waiting')
    ? {
        status: 'conflict',
        flow: {
          ...v.flow,
          state: 'feedback',
          step: 3,
          broken: true,
          why: 'It conflicts with its base: nothing can land and no CI runs until it is rebased.',
          next: undefined,
          also: [],
        },
      }
    : v
}
function viewFlow0(o: {
  said?: Said
  red: boolean
  approved: boolean
  awaiting?: number
  work?: Said
  own: () => Said
  closed?: boolean
}): Said {
  const { said, red, work } = o
  // merged or closed outranks every word said before it (a stack's 'checked', the approval, a red): only a run on it still shows
  if (o.closed) {
    const own = o.own()
    if (own.flow.state === 'closed') return own
  }
  if (said && said.flow.state === 'fixed') return said
  if (said && said.flow.state !== 'waiting') return said
  if (red && (said || work)) return { status: 'ci-failed', flow: ciFlow(o.awaiting) }
  if (said && o.approved)
    return {
      status: 'approved',
      flow: {
        state: 'ready-to-merge',
        step: 4,
        why: 'Approved, and nothing waits on you: ready to merge.',
        next: 'merge',
        also: [],
      },
    }
  return said ?? work ?? o.own()
}

export function flowOf(f: FlowIn): Flow {
  const j = f.job
  const running = j && (j.state === 'queued' || j.state === 'running')
  // a follow-up asked of a merged or closed PR runs on it: while it does, it is working, not closed
  if (f.closed && !running) return { state: 'closed', step: 4, why: 'Merged or closed.', also: [] }
  if (!f.hasCheckout)
    return { state: 'no-checkout', step: 0, why: 'No local checkout of this repository is configured.', also: [] }
  if (!running && f.waits && !f.closed)
    return {
      state: 'working',
      step: 3,
      why: `Concierge runs ${f.waits} for the agent; it is woken when that ends.`,
      ...(f.waitsFor && { waits: f.waitsFor }),
      also: [],
    }
  if (running)
    return {
      state: 'working',
      step: j.kind === 'review' || j.kind === 'revise' ? 1 : 3,
      why: 'The agent is working. Follow it in Activity.',
      next: 'cancel',
      also: [],
    }
  if (j && (j.state === 'failed' || j.state === 'interrupted')) {
    return {
      state: 'failed',
      step: isFollowUp(j.kind) ? 3 : 1,
      broken: true,
      why: `The last run ${j.state === 'failed' ? 'failed' : 'was interrupted'}. Activity shows where it stopped.`,
      next: 'retry',
      also: [],
    }
  }
  // what the agent asked is moot once you've reviewed this head yourself
  if (j && j.state === 'done' && j.asks && j.kind !== 'publish' && (f.mine || !f.reviewed))
    return {
      state: 'asks',
      step: f.mine ? 3 : 2,
      why: 'The agent stopped to ask you something. Answer it below; it acts on your answer in the same session.',
      next: 'answer',
      also: [],
    }
  const flow = f.mine ? mine(f) : theirs(f)
  // a tool run comes first while it runs, and when it failed; the pipeline still says where the PR itself is
  if (f.op?.state === 'running')
    return {
      ...flow,
      state: 'tool-running',
      of: flow.state,
      why: `${f.op.label} is running. Follow it in Activity.`,
      next: undefined,
      also: [],
    }
  if (f.op?.state === 'failed')
    return {
      ...flow,
      state: 'tool-failed',
      of: flow.state,
      broken: true,
      why: `${f.op.label} failed: ${f.op.result ?? 'see Activity'}`,
      next: 'retry-op',
      also: ['dismiss-op', ...(flow.next ? [flow.next] : [])],
    }
  return flow
}

/** The facts flowOf reads, from a PR as state keeps it, its crit, and its latest tool run. */
export function flowInOf(
  p: Pr,
  crit:
    | (Pick<Crit, 'live' | 'finishes' | 'port' | 'sessionKey'> &
        Partial<Pick<Crit, 'aiComments' | 'unresolved' | 'blocking'>>)
    | undefined,
  hasCheckout: boolean,
  op?: FlowIn['op'],
  critOff = false,
): FlowIn {
  // crit turned off (reviews are read in Concierge): a session left from before is neither up nor one to restart
  if (critOff && crit) crit = { ...crit, live: false, port: undefined }
  const mineR =
    !p.mine && p.myReview && ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED'].includes(p.myReview.state)
      ? p.myReview
      : undefined
  const left = Object.values(state.watches ?? {}).find((w) => w.key === p.id)
  return {
    mine: !!p.mine,
    closed: !!p.closed,
    hasCheckout,
    headSha: p.headSha,
    reviewDecision: p.reviewDecision,
    awaiting: p.awaiting ?? p.unresolved ?? 0,
    unresolved: p.unresolved ?? 0,
    reviewers: p.reviewers?.length ?? 0,
    feedbackAt: p.feedbackAt,
    // a review you gave stands across later pushes (a rebase, a fix of what you said) until they ask you again
    reviewed: !!mineR && (mineR.commitId === p.headSha || !p.requested),
    myVerdict: mineR?.state,
    pushedSince: !!mineR && mineR.commitId !== p.headSha,
    askedAgain: !!mineR && mineR.commitId !== p.headSha && !!p.requested,
    job: p.job && { ...p.job, asks: pendingOf(p.job.next) > 0 },
    // a job or watch it left (or a go): the PR is busy with it, its asks wait
    ...(left && {
      waits: left.job ? `"${left.job.cmd.slice(0, 60)}"` : 'a watch',
      waitsFor: left.job ? 'a job' : left.cond?.kind === 'ci-green' ? 'CI' : left.cond ? 'a merge' : 'a check',
    }),
    toPublish:
      !!p.job &&
      p.job.state === 'done' &&
      p.job.kind !== 'publish' &&
      p.job.headSha === p.headSha &&
      (!!p.job.publishLeft || !!p.job.next?.steps?.some((x) => x.kind === 'publish' && x.checked)),
    ciFailed: ciRed(p),
    settled: !!p.waitingIds?.length && p.waitingIds.every((id) => p.settledIds?.includes(id)),
    crit: crit && {
      live: crit.live,
      finishes: crit.finishes,
      known: !!crit.port && !!crit.sessionKey,
      findings: crit.aiComments,
      open: crit.unresolved,
      blocking: crit.blocking,
    },
    op,
  }
}

/**
 * The list's word for a PR (its badge, its group), read off its flow: one set of rules decides where a PR stands, so
 * the badge, the pipeline and the next move can't disagree. Only what the flow doesn't say is added here: whether a
 * run is queued or posting, and whether you've touched the review in crit yet.
 */
export function statusOfFlow(flow: Flow, p: Pick<Pr, 'mine' | 'reviewDecision' | 'job'>, touched: boolean): Status {
  const j = p.job
  const s = flow.of ?? flow.state
  if (s === 'closed' || s === 'no-checkout') return s
  if (s === 'working')
    return j && (j.state === 'running' || j.state === 'queued') && isFollowUp(j.kind) && j.kind !== 'reply'
      ? 'posting'
      : j?.state === 'queued'
        ? 'queued'
        : 'preparing'
  if (s === 'failed') return j?.state === 'interrupted' ? 'interrupted' : 'failed'
  // what is held here for Publish comes before everything GitHub says of it, then a red head: neither is ready to merge
  if (s === 'fixed') return 'to-publish'
  if (s === 'ci-failed') return 'ci-failed'
  // approved on GitHub: ready for you to merge, whatever crit or open comments still say
  if (p.mine && p.reviewDecision === 'APPROVED') return 'approved'
  switch (s) {
    case 'ready-to-merge':
      return 'approved'
    case 'answered':
      return 'answered'
    case 'waiting':
      return 'clear'
    case 'feedback':
      return 'new'
    case 'in-crit':
      return 'in-review'
    case 'reviewed':
      return 'reviewed'
    case 'to-review':
      return 'new'
    default:
      return touched ? 'in-review' : 'ready' // asks, needs-fix, ready-to-post
  }
}

function mine(f: FlowIn): Flow {
  const j = f.job
  const critUp = !!f.crit?.live
  const finished = (f.crit?.finishes ?? 0) > 0
  // a fix (CI, a rebase) committed and waiting for its push: Publish, whether or not a comment waits
  if (f.toPublish)
    return {
      state: 'fixed',
      step: 3,
      why: 'The last run committed a fix that is not on GitHub yet. Push & reply publishes it.',
      next: 'publish',
      also: [],
    }
  // red CI comes before the threads: a reviewer reads a red PR last, and a fix of the threads would be pushed red
  if (f.ciFailed) return ciFlow(f.awaiting)
  if (f.awaiting === 0) {
    if (f.reviewDecision === 'APPROVED')
      return {
        state: 'ready-to-merge',
        step: 4,
        why: 'Approved, and nothing waits on you: ready to merge.',
        next: 'merge',
        also: [],
      }
    // changes asked for in the review itself, with no thread to answer: nothing of it is answered yet, so it's yours
    if (f.reviewDecision === 'CHANGES_REQUESTED' && f.unresolved === 0) {
      return {
        state: 'feedback',
        step: 0,
        why: 'Changes were requested in the review itself, with no thread to answer. A revise reads it.',
        next: 'run',
        also: [],
      }
    }
    if (f.unresolved > 0 || f.reviewDecision === 'CHANGES_REQUESTED' || f.reviewers) {
      return {
        state: 'answered',
        step: 4,
        why:
          f.reviewDecision === 'CHANGES_REQUESTED'
            ? 'Every thread is answered; the changes-requested verdict stands until they review again.'
            : f.unresolved
              ? `Every thread is answered; ${n(f.unresolved, 'thread')} wait for the reviewer to resolve.`
              : 'You answered their review: ask them to look again.',
        next: f.reviewers ? 'rerequest' : undefined,
        also: [],
      }
    }
    return { state: 'waiting', step: 4, why: 'Nothing waits on you. Reviewers have the next move.', also: [] }
  }
  // the run already saw every one of these and found nothing to do: no Fix again for the same comments (it looped),
  // the choice is yours: they need no answer, or say what you want done
  if (f.settled)
    return {
      state: 'answered',
      step: 4,
      why: `Nothing new since the last run: it saw ${n(f.awaiting, 'comment')} waiting and found nothing to do. If ${f.awaiting === 1 ? 'it needs' : 'they need'} no answer, say so; else tell the agent what you want.`,
      next: 'read',
      also: ['fix'],
    }
  // threads wait on you: has a revise round run since they arrived? (rounds from before rounds were stamped: same head)
  const prepared =
    !!j?.reviewDone &&
    (f.feedbackAt ? !!j.roundAt && j.roundAt >= f.feedbackAt : j.headSha === f.headSha || isFollowUp(j.kind))
  const waits = `${n(f.awaiting, 'comment')} ${f.awaiting === 1 ? 'waits' : 'wait'} on you`
  if (!prepared) {
    const approved = f.reviewDecision === 'APPROVED'
    return {
      state: 'feedback',
      step: 0,
      why: `${approved ? 'Approved, but' : f.reviewDecision === 'CHANGES_REQUESTED' ? 'Changes were requested:' : 'New feedback:'} ${waits}. A revise works through ${f.awaiting === 1 ? 'it' : 'them'}.`,
      next: approved ? 'finalize' : 'run',
      also: ['read'],
    }
  }
  // the round has them: fixed by a fix round (or Finish Review in crit), and not pushed since?
  // a reply you cancelled (or one that failed) fixed nothing: only one that finished counts
  const fixed = (j!.kind === 'reply' && j!.state === 'done') || (finished && j!.kind === 'revise')
  if (fixed)
    return {
      state: 'fixed',
      step: 3,
      why: 'The fixes are committed locally and the replies drafted. Nothing is on GitHub yet.',
      next: 'publish',
      also: ['fix'],
    }
  if (critUp && j!.kind === 'revise')
    return {
      state: 'in-crit',
      step: 2,
      why: `The threads are in crit: ${waits}. Fix or answer them there, then Finish Review.`,
      next: 'crit',
      also: ['fix'],
    }
  return {
    state: 'needs-fix',
    step: 3,
    why: `${j!.kind === 'publish' ? 'Nothing was fixed yet, so the push sent nothing. ' : f.crit?.known && !critUp ? 'crit is down. ' : ''}${waits}. The agent applies the fixes, commits locally and drafts the replies; nothing is pushed until you click Push & reply.`,
    next: 'fix',
    also: [...(f.crit?.known && !critUp ? ['restart-crit' as const] : critUp ? ['crit' as const] : []), 'read'],
  }
}

function theirs(f: FlowIn): Flow {
  const j = f.job
  const critUp = !!f.crit?.live
  const finished = (f.crit?.finishes ?? 0) > 0
  if (f.reviewed)
    return {
      state: 'reviewed',
      step: 4,
      why: `You ${verdictWord(f.myVerdict)} it${f.pushedSince ? ', and the author pushed since' : ''}. Nothing waits on you until they ask for your review again.`,
      also: [],
    }
  const current = !!j?.reviewDone && j.headSha === f.headSha
  if (!current)
    return {
      state: 'to-review',
      step: 0,
      why: f.askedAgain
        ? `They asked for your review again since you ${verdictWord(f.myVerdict)} it.`
        : j
          ? 'The author pushed since your review. A review of the new head, in the same session.'
          : 'Your review was requested.',
      next: 'run',
      also: [],
    }
  // the review is ready: what to do with its findings is the decision, so it is the next move whether or not crit is
  // open; which verdict is yours (or the review skill's next steps propose one)
  const k = f.crit?.findings ?? 0,
    open = f.crit?.open ?? 0,
    b = f.crit?.blocking ?? 0
  const found = k
    ? `The AI review left ${n(k, 'finding')}${b ? `, ${b} blocking` : ', none blocking'}${open > b ? ` (${open} unresolved)` : ''}.`
    : 'The AI review found nothing to flag.'
  const why = `${finished ? 'You finished the review in crit. ' : ''}${found} Post them as comments, approve, or approve without them.`
  return {
    state: 'ready-to-post',
    step: critUp && !finished ? 3 : 2,
    why,
    next: 'post',
    also: k ? [] : critUp ? ['crit'] : f.crit?.known ? ['restart-crit'] : [],
  } // with findings, crit is one of the choices
}
