// The phone page's one step for a pull request (mobile/PrPage.tsx), but for Publish: that is the button under its title.
import { FIX_ROUND as FIX } from '../next/work/rowAct.ts'
import { CheckCheck, GitPullRequest, MessagesSquare, Play, Send, Wand } from 'lucide-react'
import type { ReactNode } from 'react'
import { critUrl, type PrView } from '../lib.ts'
import { useArm } from '../arm.tsx'
import { Button } from '../design/Button.tsx'

const big =
  'flex h-12 w-full items-center justify-center gap-2 rounded-card text-reading font-semibold transition-transform disabled:opacity-40'
const violet = `${big} bg-accent text-on-accent`
const green = `${big} bg-ok text-white`

/** The one step this PR waits on, as a big button (a second tap for anything that posts, pushes or approves). */
export function Step({
  pr,
  post,
}: {
  pr: PrView
  post: (path: string, body: object, msg: string) => Promise<unknown>
}) {
  const { armed, arm } = useArm()
  const confirm = (k: string, label: string) => (armed === k ? `Tap again: ${label.toLowerCase()}` : label)
  const url = critUrl(pr)
  const n = pr.awaiting ?? pr.unresolved ?? 0
  const BTN: Record<string, ReactNode> = {
    post: (
      <>
        <Button
          variant="bare"
          onClick={() => arm('approve', () => post('submit', { event: 'APPROVE' }, 'Approving: the agent submits it'))}
          className={green}
        >
          <CheckCheck className="size-5" />
          {confirm('approve', 'Approve')}
        </Button>
        <Button
          variant="outline"
          onClick={() => arm('comment', () => post('submit', { event: 'COMMENT' }, 'Posting the review as comments'))}
          className="shrink-0"
        >
          <Send className="size-4" />
          {confirm('comment', 'Post as comments')}
        </Button>
      </>
    ),
    fix: (
      <Button variant="bare" onClick={() => post('reply', { text: FIX }, 'Fix round started')} className={violet}>
        <Wand className="size-5" />
        {n ? `Fix the ${n === 1 ? 'thread' : `${n} threads`}` : 'Do the work left'}
      </Button>
    ),
    finalize: (
      <Button variant="bare" onClick={() => post('run', {}, 'Bringing the last comments into crit')} className={violet}>
        <Wand className="size-5" />
        Finish the last {n === 1 ? 'comment' : `${n} comments`}
      </Button>
    ),
    retry: (
      <Button
        variant="bare"
        onClick={() => post('run', {}, pr.mine ? 'Revise queued' : 'Review queued')}
        className={violet}
      >
        <Play className="size-5" />
        Try again
      </Button>
    ),
    rerequest: (
      <Button
        variant="bare"
        onClick={() => arm('rerequest', () => post('rerequest', {}, 'Asked them to review again'))}
        className={violet}
      >
        <Send className="size-5" />
        {confirm('rerequest', `Ask ${pr.reviewers?.join(', ') || 'them'} to re-review`)}
      </Button>
    ),
    merge: (
      <a href={pr.url} target="_blank" rel="noreferrer" className={green}>
        <GitPullRequest className="size-5" />
        Merge on GitHub
      </a>
    ),
    crit: url ? (
      <a href={url} target="_blank" rel="noreferrer" className={violet}>
        <MessagesSquare className="size-5" />
        {pr.mine ? 'Fix in crit' : 'Review in crit'}
      </a>
    ) : null,
  }
  const b = pr.flow.next && BTN[pr.flow.next]
  return b ? <div className="space-y-2">{b}</div> : null
}
