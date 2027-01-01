import { ShieldQuestion } from 'lucide-react'
import { useAct } from '../act.ts'
import { Inline } from '../components/ActivityFeed.tsx'
import { Badge } from '../design/Badge.tsx'
import { Btn, Button } from '../design/Button.tsx'
import { Dot } from '../design/Dot.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { api } from '../lib.ts'
import { remember } from '../query.ts'
import type { Plan } from '../../server/plans.ts'

/** Ends the challenge under way: the planner goes on without one (the strip's button and the card's). */
export function SkipChallenge({ id }: { id: string }) {
  const skip = useAct(() => api(`/plans/${id}/challenge/skip`, {}) as Promise<Plan>, {
    apply: (r) => remember(`/plans/${id}`, r),
  })
  return (
    <Btn
      variant="ghost"
      size="sm"
      act={skip}
      onClick={() => void skip.run()}
      tip="Go on without it"
      className="shrink-0"
    >
      Skip
    </Btn>
  )
}

const SAYS = {
  start: { tone: 'ok', word: 'Start' },
  change: { tone: 'accent', word: 'Start with changes' },
  rethink: { tone: 'wait', word: 'Rethink' },
} as const
const TOOK = {
  taken: { tone: 'ok', word: 'Taken' },
  asked: { tone: 'wait', word: 'Asked you' },
  left: { tone: 'idle', word: 'Left out' },
} as const
const waits = (c: NonNullable<Plan['challenge']>) => c.conclusion?.verdict === 'rethink' && !c.settled

/** Over the pitch, in one line, while it matters to it: under way, waiting for you, or its changes still in the draft. */
export function ChallengeLine({ p, open }: { p: Plan; open: () => void }) {
  const c = p.challenge,
    k = c?.conclusion
  if (!c || (c.told && !p.scenario?.ops.length)) return null
  if (!k) return <NoConclusion p={p} />
  const n = k.changes.length
  return (
    <Cluster wrap={false} gap={2} className="text-small">
      <Badge tone={SAYS[k.verdict].tone}>{SAYS[k.verdict].word}</Badge>
      <span className="min-w-0 flex-1 truncate text-fg-2">{k.why}</span>
      <Button variant="outline" size="sm" onClick={open} className="shrink-0">
        {waits(c) ? 'Choose the way' : n ? `See ${n} change${n === 1 ? '' : 's'}` : 'See why'}
      </Button>
    </Cluster>
  )
}

function NoConclusion({ p }: { p: Plan }) {
  const c = p.challenge!
  const on = c.state === 'running'
  return (
    <Cluster gap={2} className="text-small text-fg-3">
      {on ? <Spinner size="xs" /> : <ShieldQuestion aria-hidden className="size-4 shrink-0" />}
      <span className="min-w-0 flex-1">
        {on
          ? c.step === 'update'
            ? 'Bringing the plan up to date before it is challenged.'
            : 'Independent reviewers are challenging this plan.'
          : `This plan was not challenged${c.error ? `: ${c.error}` : '.'}`}
      </span>
      {on && <SkipChallenge id={p.id} />}
    </Cluster>
  )
}

/** What the challenge came to (server/planChallenge.ts), as a part of the agreement: why, what to change and what was
 *  done with it, what nobody could check; what did not hold up is folded. */
export function ChallengePart({ p, say }: { p: Plan; say: (t: string) => unknown }) {
  const c = p.challenge,
    k = c?.conclusion
  if (!c) return null
  if (!k) return <NoConclusion p={p} />
  return (
    <div className="@container">
      <Stack gap={4}>
        <Stack gap={2}>
          <Cluster gap={2}>
            <Badge tone={SAYS[k.verdict].tone}>{SAYS[k.verdict].word}</Badge>
            <span className="text-meta text-fg-3">
              {k.independent
                ? `${k.reviewers} independent reviewer${k.reviewers === 1 ? '' : 's'}`
                : 'One agent, so not independent'}
              {c.read && ` · read ${c.read.branch} at ${c.read.sha.slice(0, 9)}`}
              {c.read?.old && ', which may be behind GitHub'}
              {!!c.read?.pulls.length && ` and ${c.read.pulls.join(', ')}`}
            </span>
          </Cluster>
          <p className="type-reading text-fg-1">{k.why}</p>
          {waits(c) && (
            <Cluster gap={2}>
              <Button variant="primary" size="sm" disabled={p.busy} onClick={() => void say('Change the plan')}>
                Change the plan
              </Button>
              <Button variant="outline" size="sm" disabled={p.busy} onClick={() => void say('Go on anyway')}>
                Go on anyway
              </Button>
            </Cluster>
          )}
          {!c.told && !waits(c) && !!k.changes.length && <NotIn p={p} say={say} />}
        </Stack>
        {ABOUT.map((a) => (
          <Points
            key={a.title}
            title={a.title}
            points={k.changes.map((x, i) => ({ x, did: c.took?.[i] })).filter(({ x }) => aboutOf(x) === a.id)}
          />
        ))}
        <Points title="Nobody could check" points={k.open.map((x) => ({ x }))} />
      </Stack>
    </div>
  )
}

/** Its changes are not in the plan yet: what they wait on (the planner at work, or your answers to it), else the button. */
function NotIn({ p, say }: { p: Plan; say: (t: string) => unknown }) {
  const n = p.asks?.length ?? 0
  return (
    <Cluster gap={2} className="min-h-ctl-sm text-small text-fg-2">
      {p.busy ? <Spinner size="xs" /> : <Dot tone="wait" />}
      <span>
        {p.busy
          ? 'The planner is at work. These are not in the plan yet.'
          : n
            ? `Not in the plan or its tickets yet. Answer the planner’s ${n === 1 ? 'question' : `${n} questions`} and it drafts them.`
            : 'Not in the plan or its tickets yet.'}
      </span>
      {!p.busy && !n && (
        <Button
          variant="primary"
          size="sm"
          onClick={() => void say('Change the plan from the challenge, as it is told above.')}
        >
          Draft them
        </Button>
      )}
    </Cluster>
  )
}

type Point = NonNullable<NonNullable<Plan['challenge']>['conclusion']>['changes'][number]
type Took = NonNullable<NonNullable<Plan['challenge']>['took']>[number]
const aboutOf = (x: Point) => (typeof x === 'string' ? undefined : x.about)
const ABOUT = [
  { id: 'idea', title: 'The idea' },
  { id: 'design', title: 'The design' },
  { id: 'tickets', title: 'The tickets' },
  { id: undefined, title: 'What to change' }, // one from before the points said what they are about
] as const
/** Points as rows: the point itself at the left, what it means beside it, what the planner did with it at the end. */
function Points({ title, points }: { title: string; points: { x: Point; did?: Took }[] }) {
  if (!points.length) return null
  return (
    <div>
      <p className="pb-1 text-meta font-medium text-fg-3">{title}</p>
      <ul className="flex flex-col divide-y divide-line border-y border-line text-small">
        {points.map(({ x, did }) => {
          const at = typeof x === 'string' ? { title: '', detail: x } : x
          return (
            <li key={at.title + at.detail} className="flex items-start gap-3 py-2">
              <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 @mid:flex-row">
                {at.title && <p className="type-reading text-small text-fg-1 @mid:w-1/3 @mid:shrink-0">{at.title}</p>}
                <div className={`type-reading min-w-0 flex-1 text-small ${at.title ? 'text-fg-3' : 'text-fg-2'}`}>
                  <p>
                    <Inline text={at.detail ?? ''} />
                  </p>
                  {did?.how && (
                    <p className="text-fg-2">
                      <Inline text={did.how} />
                    </p>
                  )}
                </div>
              </div>
              {/* (its own width, whatever it says: the columns beside it stay in line) */}
              <span className="flex w-20 shrink-0 justify-end">
                {did && <Badge tone={TOOK[did.did].tone}>{TOOK[did.did].word}</Badge>}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
