// The one thing to do with a row of a list, without opening it: the same step its page's main button runs (the
// server's flow says which, PrView.flow.next), as the same write. Only steps that are safe unseen are here: one that
// asks for your eyes first (a review to post, a merge, an answer) is done on its page, so the row offers nothing and
// opening it is the step. Publish is here: it says what it sends before the press that sends it, and the button is the
// one of the page (RowAct.tsx). A stack's is at the stack's top, never on the rows in it. Pure: the row's data in, the write out (rowAct.test.ts).
import type { PrView, TicketView } from '../../../server/index.ts'
import { publishFor } from '../../../shared/publishFor.ts'

/** The fix round's brief to the agent, in the session it already has. */
export const FIX_ROUND =
  'Apply the fixes for the threads you classed as fix, commit them locally, and draft a reply on every open thread (crit if it is running, otherwise in your final message). Do not push and do not post anything to GitHub: that waits for Publish.'

export type RowDo = {
  key: 'run' | 'fix' | 'fix-ci' | 'retry' | 'rerequest' | 'start'
  label: string
  /** the same in a word or two, for a row: its line below already says how many */
  short: string
  /** what pressing it does, in one line */
  tip: string
  icon: 'play' | 'wand' | 'again' | 'ask'
  /** the write: a path of the API and its body */
  path: string
  body: Record<string, unknown>
  /** said once it is under way */
  told: string
  /** why it cannot be pressed now (tools missing on this machine) */
  off?: string
}

/** Publish: its button reads the pull request itself (publishing.ts). */
export type RowPublish = { key: 'publish'; pr: PrView }
const JUST = 6000 // a publish that ended this recently still says so on its button
const published = (p: PrView) =>
  p.op?.action === 'publish' && p.op.state === 'done' && Date.now() - Date.parse(p.op.endedAt ?? p.op.at) < JUST

const enc = encodeURIComponent
const BUSY = new Set(['preparing', 'queued', 'posting'])
const threads = (n: number) => `${n} thread${n === 1 ? '' : 's'}`

/** A pull request's step from its row; nothing while an agent has it, when it is closed, or when the step needs you. */
export function prRowDo(p: PrView, lacks?: string): RowDo | RowPublish | undefined {
  if (p.mine && !p.closed && (p.stack?.length ?? 0) < 2 && (publishFor(p, [p]) || published(p)))
    return { key: 'publish', pr: p }
  if (p.closed || BUSY.has(p.status)) return undefined
  const at = (path: string) => `/prs/${enc(p.id)}/${path}`
  const waiting = p.awaiting ?? p.unresolved ?? 0
  const stacked = (p.stack?.length ?? 0) > 1
  switch (p.flow.next) {
    case 'run':
    case 'finalize':
      return {
        key: 'run',
        label: p.mine ? (waiting ? `Revise ${threads(waiting)}` : 'Revise') : 'Review',
        short: p.mine ? 'Revise' : 'Review',
        tip: p.mine
          ? 'An agent reads the feedback, fixes what it can and drafts the replies. Nothing is pushed or posted'
          : 'An agent reads the pull request and drafts a review. Nothing is posted',
        icon: 'wand',
        path: at('run'),
        body: {},
        told: p.mine ? 'Revise queued' : 'Review queued',
        off: lacks,
      }
    case 'fix':
      return {
        key: 'fix',
        label: waiting ? `Fix ${threads(waiting)}` : 'Do the work left',
        short: 'Fix',
        tip: 'The agent applies the fixes it planned and drafts a reply on every open thread. Nothing is pushed',
        icon: 'wand',
        path: at('reply'),
        body: { text: FIX_ROUND },
        told: 'Fix round started',
      }
    case 'fix-ci':
      return {
        key: 'fix-ci',
        label: 'Fix CI',
        short: 'Fix CI',
        tip: stacked
          ? "The stack's agent reads the failing checks and fixes the cause. It lands with Publish"
          : 'An agent reads the failing checks and fixes the cause. It lands with Publish',
        icon: 'wand',
        path: at('fix-ci'),
        body: { ids: [p.id] },
        told: stacked ? "Fix CI: the stack's agent takes it" : 'Fix CI: an agent reads the failing checks',
      }
    case 'retry':
      // (a failed publish asks twice, a failed post opens its dialog: both on the page)
      if (p.job?.kind === 'publish' || p.job?.kind === 'post' || p.job?.kind === 'approve') return undefined
      return {
        key: 'retry',
        label: 'Try again',
        short: 'Retry',
        tip: 'The run that failed, again',
        icon: 'again',
        path: at('run'),
        body: {},
        told: p.mine ? 'Revise queued' : 'Review queued',
        off: lacks,
      }
    case 'rerequest':
      return {
        key: 'rerequest',
        label: 'Ask to re-review',
        short: 'Re-ask',
        tip: `Asks ${p.reviewers?.join(', ') || 'the reviewers'} to review again`,
        icon: 'ask',
        path: at('rerequest'),
        body: {},
        told: `Asked ${p.reviewers?.join(', ') || 'the reviewers'} to review again`,
      }
    default:
      return undefined
  }
}

/** A ticket's step from its row, by the group it sits in (ExecList groupOf): Run for one nobody started (todo,
 *  triage, backlog), Run again for one whose run failed, and for one gone quiet (in progress, untouched for a day)
 *  with no pull request yet: Run, or Run again when an agent had it. Nothing in any other group: an agent has it, it
 *  asks you, or its step is on its pull request (threads to answer, a review), which its page says. */
const STARTS = new Set(['todo', 'triage', 'backlog'])
export function ticketRowDo(t: TicketView, group: string): RowDo | undefined {
  if (t.busy || !t.repo || t.bucket === 'closed') return undefined
  const quiet = group === 'stalled' && !t.pr
  const again = group === 'failed' || (quiet && !!t.run)
  if (!again && !quiet && !STARTS.has(group)) return undefined
  return {
    key: 'start',
    label: again ? 'Run again' : 'Run',
    short: again ? 'Again' : 'Run',
    tip: quiet
      ? `Nothing moved on it for a day. Starts an agent on ${t.id}${again ? ' again' : ''}, unattended`
      : again
        ? `Its run failed. Starts an agent on ${t.id} again, unattended`
        : `Starts an agent on ${t.id}, unattended. It opens a pull request and comments on the ticket`,
    icon: again ? 'again' : 'play',
    path: '/exec',
    body: { ids: [t.id] },
    told: `Running ${t.id}`,
  }
}
