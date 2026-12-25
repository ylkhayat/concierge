import { ExternalLink } from 'lucide-react'
import { useAct } from '../act.ts'
import { api } from '../lib.ts'
import { refresh } from '../query.ts'
import type { Plan } from '../../server/plans.ts'
import { Md } from '../components/Md.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Skeleton, SkeletonBox } from '../design/Skeleton.tsx'
import { Slot } from '../design/Slot.tsx'
import { useApi } from '../query.ts'

/**
 * The plan's agreement (server: prd.ts), in place of the board: Product's part, which wins, and the engineering decisions
 * added as they are settled. The document lives on the plan's Linear project; a rewrite of Product's part waits in the draft.
 */
export function PrdPanel({ p, say }: { p: Plan; say: (t: string) => unknown }) {
  const q = useApi<{
    url?: string
    at?: string
    linear: boolean
    product: string
    eng: string
    repo?: string
    reads?: string
    held?: { product: boolean; code: boolean; decisions: number }
  }>(`/plans/${p.id}/prd?v=${encodeURIComponent(p.at)}`, { staleTime: 30_000 })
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
          {d?.linear && (d.held?.product || d.held?.code || !!d.held?.decisions) && (
            <p className="flex flex-wrap items-center gap-2 rounded-ctl bg-accent-soft/60 px-2.5 py-1.5 text-meta text-fg-2">
              <span className="min-w-0 flex-1">
                Held in Concierge, not in Linear yet:{' '}
                {[
                  d.held.product && 'Product’s part',
                  d.held.code && 'where the code stands',
                  d.held.decisions && `${d.held.decisions} decision${d.held.decisions === 1 ? '' : 's'}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
                . Nothing is written until you publish.
              </span>
              <ActBtn
                variant="outline"
                size="sm"
                run={() => api(`/plans/${p.id}/prd/publish`, {}).then(() => refresh('/plans'))}
                className="shrink-0"
              >
                Publish to Linear
              </ActBtn>
            </p>
          )}
          <section className="card px-3.5 py-3">
            <p className="mb-1.5 label text-fg-4">
              Product: what we agreed <span className="ml-1 normal-case tracking-normal text-fg-4">· wins</span>
            </p>
            {drafted?.op === 'prd' && (
              <p className="mb-2 rounded-ctl bg-accent-soft/60 px-2.5 py-1.5 text-meta text-fg-2">
                A rewrite is in the draft{drafted.why ? `: ${drafted.why}` : ''}. Apply puts it in the plan; it reaches
                Linear when you publish.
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
          <Ground p={p} say={say} repo={d?.repo} reads={d?.reads} />
          <section className="card px-3.5 py-3">
            <p className="mb-1.5 label text-fg-4">Engineering decisions</p>
            {d?.eng ? <Md text={d.eng} /> : <p className="text-small text-fg-3">None yet.</p>}
          </section>
        </Stack>
      </Slot>
    </div>
  )
}

const KIND = { exists: 'There', missing: 'Missing', blocks: 'In the way' } as const
/**
 * Where the code stands for this plan (server: planGround.ts): what the planner read before any ticket, each finding
 * with its files and the tickets that came from it, then the directions. Choosing one is what lets tickets be drafted.
 */
function Ground({ p, say, repo, reads }: { p: Plan; say: (t: string) => unknown; repo?: string; reads?: string }) {
  const g = p.ground
  const reread = useAct(
    async () => void (await say('The code moved since you read it. Read those files again and write where it stands.')),
  )
  const first = useAct(
    async () => void (await say('Read the repository for this brief and write where the code stands.')),
  )
  if (!g)
    return (
      <section className="card px-3.5 py-3">
        <p className="mb-1.5 label text-fg-4">Where the code stands</p>
        {reads ? (
          <p className="flex flex-wrap items-center gap-2 text-small text-fg-3">
            <span className="min-w-0">
              Not read yet. The planner reads <span className="font-mono text-fg-2">{reads}</span>; another repository
              is set in the plan&apos;s properties.
            </span>
            <Button variant="outline" size="sm" act={first} disabled={p.busy}>
              Read the code
            </Button>
          </p>
        ) : (
          <p className="text-small text-fg-3">
            {repo
              ? `${repo} is not checked out on this machine, so its code cannot be read here.`
              : 'This plan has no repository. Set one in its properties to plan from the code.'}
          </p>
        )}
      </section>
    )
  const tickets = (f: string) => p.nodes.filter((n) => n.from === f)
  return (
    <section className="card px-3.5 py-3">
      <p className="mb-1.5 label text-fg-4">
        Where the code stands{' '}
        <span className="ml-1 font-mono normal-case tracking-normal text-fg-4">· read at {g.sha.slice(0, 9)}</span>
      </p>
      {!!g.moved?.length && (
        <p className="mb-2 flex flex-wrap items-center gap-2 rounded-ctl bg-accent-soft/60 px-2.5 py-1.5 text-meta text-fg-2">
          <span className="min-w-0 flex-1">
            Changed since: <span className="font-mono">{g.moved.slice(0, 4).join(', ')}</span>
            {g.moved.length > 4 ? ` and ${g.moved.length - 4} more` : ''}
          </span>
          <Button variant="outline" size="sm" act={reread}>
            Read again
          </Button>
        </p>
      )}
      <Stack gap={3}>
        {(['exists', 'missing', 'blocks'] as const)
          .filter((k) => g.findings.some((f) => f.kind === k))
          .map((k) => (
            <div key={k}>
              <p className="mb-1 text-meta font-medium text-fg-3">{KIND[k]}</p>
              <ul className="flex flex-col gap-1.5">
                {g.findings
                  .filter((f) => f.kind === k)
                  .map((f) => (
                    <li key={f.id} className="text-small text-fg-2">
                      {f.text}
                      <span className="block font-mono text-meta break-all text-fg-4">{f.files.join(' · ')}</span>
                      {!!tickets(f.id).length && (
                        <span className="block text-meta text-fg-3">
                          Tickets:{' '}
                          {tickets(f.id)
                            .map((n) => n.short ?? n.title)
                            .join(' · ')}
                        </span>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        <div>
          <p className="mb-1 text-meta font-medium text-fg-3">
            {g.chosen ? 'Direction' : 'Choose a direction: tickets are drafted for it'}
          </p>
          <ul className="flex flex-col divide-y divide-line">
            {g.directions.map((d) => (
              <li key={d.id} className="flex flex-col items-start gap-1.5 py-2">
                <div className="min-w-0">
                  <p className="text-small font-medium text-fg-1">
                    {d.title}
                    {d.id === g.chosen && <span className="ml-2 text-meta font-medium text-accent-text">Chosen</span>}
                  </p>
                  <p className="text-meta text-fg-3">{d.how}</p>
                  {(d.cost || d.leaves) && (
                    <p className="text-meta text-fg-4">
                      {d.cost && `Cost: ${d.cost}`}
                      {d.cost && d.leaves ? ' · ' : ''}
                      {d.leaves && `Leaves: ${d.leaves}`}
                    </p>
                  )}
                </div>
                {d.id !== g.chosen && (
                  <ActBtn
                    variant={g.chosen ? 'ghost' : 'outline'}
                    run={() => api(`/plans/${p.id}/direction`, { direction: d.id }).then(() => refresh('/plans'))}
                    disabled={p.busy}
                  >
                    {g.chosen ? 'Switch to this' : 'Choose'}
                  </ActBtn>
                )}
              </li>
            ))}
          </ul>
        </div>
      </Stack>
    </section>
  )
}
