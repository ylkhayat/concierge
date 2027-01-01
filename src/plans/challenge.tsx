import { ShieldQuestion } from 'lucide-react'
import { useAct } from '../act.ts'
import { Badge } from '../design/Badge.tsx'
import { Btn, Button } from '../design/Button.tsx'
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

/** What the one challenge of a new project came to (server/planChallenge.ts), over the agreement it is about. */
export function ChallengeCard({ p, say }: { p: Plan; say: (t: string) => unknown }) {
  const c = p.challenge
  if (!c) return null
  const k = c.conclusion
  if (!k)
    return (
      <Cluster gap={2} className="text-small text-fg-3">
        {c.state === 'running' ? <Spinner size="xs" /> : <ShieldQuestion aria-hidden className="size-4 shrink-0" />}
        <span className="min-w-0 flex-1">
          {c.state === 'running'
            ? c.asked
              ? 'Independent reviewers are challenging this plan.'
              : 'Independent reviewers are challenging this pitch. Tickets wait for their conclusion.'
            : `This pitch was not challenged${c.error ? `: ${c.error}` : '.'}`}
        </span>
        {c.state === 'running' && <SkipChallenge id={p.id} />}
      </Cluster>
    )
  const says = SAYS[k.verdict]
  const rows = [
    { label: 'Changes', items: k.changes },
    { label: 'Still open', items: k.open },
    { label: 'Set aside', items: k.aside },
  ].filter((r) => r.items.length)
  return (
    <section aria-label="The challenge" className="rounded-card p-3 ring-1 ring-line">
      <Stack gap={2}>
        <Cluster gap={2}>
          <Badge tone={says.tone}>{says.word}</Badge>
          <span className="text-meta text-fg-3">
            {k.independent
              ? `Challenged by ${k.reviewers} reviewer${k.reviewers === 1 ? '' : 's'}`
              : 'Challenged by one agent, so not independently'}
          </span>
        </Cluster>
        <p className="type-reading text-small text-fg-1">{k.why}</p>
        {rows.map((r) => (
          <div key={r.label}>
            <p className="label text-fg-4">{r.label}</p>
            <ul className="type-reading list-disc pl-4 text-small text-fg-2">
              {r.items.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        ))}
        {k.verdict === 'rethink' && !c.settled && (
          <Cluster gap={2}>
            <Button variant="primary" size="sm" disabled={p.busy} onClick={() => void say('Change the pitch')}>
              Change the pitch
            </Button>
            <Button variant="outline" size="sm" disabled={p.busy} onClick={() => void say('Go on anyway')}>
              Go on anyway
            </Button>
          </Cluster>
        )}
      </Stack>
    </section>
  )
}
