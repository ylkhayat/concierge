import { ExternalLink } from 'lucide-react'
import type { Plan } from '../../server/plans.ts'
import { Md } from '../components/Md.tsx'
import { Button } from '../design/Button.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Skeleton, SkeletonBox } from '../design/Skeleton.tsx'
import { Slot } from '../design/Slot.tsx'
import { useApi } from '../query.ts'

/**
 * The plan's agreement (server: prd.ts), in place of the board: Product's part, which wins, and the engineering decisions
 * added as they are settled. The document lives on the plan's Linear project; a rewrite of Product's part waits in the draft.
 */
export function PrdPanel({ p, say }: { p: Plan; say: (t: string) => unknown }) {
  const q = useApi<{ url?: string; at?: string; linear: boolean; product: string; eng: string }>(
    `/plans/${p.id}/prd?v=${encodeURIComponent(p.at)}`,
    { staleTime: 30_000 },
  )
  const d = q.data
  const drafted = p.scenario?.ops.findLast((o) => o.op === 'prd')
  // the page's own shape (its title line, the two cards), so what arrives lands on it
  const loading = (
    <Stack gap={3} aria-label="Loading the PRD">
      <div className="flex h-7 items-center">
        <SkeletonBox className="h-5 w-16" />
      </div>
      {[4, 3].map((lines) => (
        <section key={lines} className="card px-3.5 py-3">
          <SkeletonBox className="mb-2 h-3 w-48" />
          <Skeleton lines={lines} />
        </section>
      ))}
    </Stack>
  )
  return (
    <div className="h-full overflow-y-auto px-pane-pad py-4">
      {/* (the pane holds the place: only the state shown takes room) */}
      <Slot hold={false} state={q.isLoading ? 'loading' : 'ready'} loading={loading}>
        <Stack gap={3}>
          <div className="flex h-7 items-center gap-3">
            <h2 className="type-heading">Agreement</h2>
            <span className="min-w-0 truncate text-meta text-fg-3">
              {d?.url ? 'On the Linear project' : d?.linear ? 'Goes to Linear when first written' : 'Kept here for now'}
            </span>
            {d?.url && (
              <a
                href={d.url}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 text-meta font-medium text-accent-text hover:underline"
              >
                Open in Linear
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>
          <section className="card px-3.5 py-3">
            <p className="mb-1.5 label text-fg-4">
              Product: what we agreed <span className="ml-1 normal-case tracking-normal text-fg-4">· wins</span>
            </p>
            {drafted?.op === 'prd' && (
              <p className="mb-2 rounded-ctl bg-accent-soft/60 px-2.5 py-1.5 text-meta text-fg-2">
                A rewrite is in the draft{drafted.why ? `: ${drafted.why}` : ''}. Apply writes it.
              </p>
            )}
            {d?.product ? (
              <Md text={d.product} />
            ) : (
              <p className="text-small text-fg-3">
                Nothing agreed yet.{' '}
                <Button
                  variant="bare"
                  onClick={() => void say('Write down what we have agreed so far in the PRD.')}
                  className="font-medium text-accent-text hover:underline"
                >
                  Ask the planner to write it down
                </Button>
              </p>
            )}
          </section>
          <section className="card px-3.5 py-3">
            <p className="mb-1.5 label text-fg-4">Engineering decisions</p>
            {d?.eng ? <Md text={d.eng} /> : <p className="text-small text-fg-3">None yet.</p>}
          </section>
        </Stack>
      </Slot>
    </div>
  )
}
