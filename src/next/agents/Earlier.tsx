// Earlier: the agents no longer at work, under the ones that are (GET /agents/history, server/agentHistory.ts). One
// row per run that ended and per answer the guide gave. A row opens that agent in the inspector (PastPane.tsx): how it
// ended, what it left, and the one way on (continue it in its own session, or walk a guide's tour again).
import { Play } from 'lucide-react'
import type { Past } from '../../../server/agentHistory.ts'
import { IconButton } from '../../design/Button.tsx'
import { Coded } from '../../design/Coded.tsx'
import { plainWords } from '../../design/codeWords.ts'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { useApi, useLive } from '../../query.ts'
import { ListRow, SectionLabel } from '../kit/Row.tsx'
import { elapsed } from './agentRows.ts'
import { byWork } from './past.ts'

export const TONE: Record<Past['ended'], string> = {
  done: 'bg-ok',
  failed: 'bg-fail',
  cancelled: 'bg-fg-4',
  interrupted: 'bg-wait',
}
export const ENDED: Record<Past['ended'], string> = {
  done: 'Finished',
  failed: 'Failed',
  cancelled: 'Stopped',
  interrupted: 'Cut off',
}
const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`
export const mins = (ms: number) =>
  ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))}s` : `${Math.round(ms / 60_000)}m`

/** What a row says after its title: how it ended, then what is worth knowing of it, each once. */
export function pastHint(p: Past): string {
  if (p.kind === 'guide') return p.tour ? `Answered with a tour of ${n(p.tour, 'step')}` : 'Answered in words'
  return [
    `${ENDED[p.ended]}${p.ended === 'failed' && p.error ? `: ${p.error.split('\n')[0]}` : ''}`,
    p.ms && `ran ${mins(p.ms)}`,
    p.steers && `steered ${p.steers}×`,
    p.skills?.length && n(p.skills.length, 'skill'),
  ]
    .filter(Boolean)
    .join(' · ')
}
export const pastMatches = (p: Past, words: string) =>
  !words ||
  `${p.ref} ${p.title} ${p.what} ${pastHint(p)} ${p.repo ?? ''}`.toLowerCase().replace(/#/g, '').includes(words)

export function Earlier({
  now,
  basic,
  words,
  current,
  onPick,
  onReplay,
}: {
  now: number
  basic: boolean
  words: string
  /** the key of the one open in the inspector */
  current?: string
  onPick: (p: Past) => void
  onReplay: (repo: string, q: string, kept: string) => void
}) {
  const q = useApi<Past[]>('/agents/history')
  useLive(['/running'], () => q.refetch(), 60_000) // a run that ends leaves the list above and comes here
  if (!q.data)
    return q.isLoading ? (
      <section aria-label="Earlier" aria-busy>
        <SectionLabel>Earlier</SectionLabel>
        <SkeletonRows rows={3} />
      </section>
    ) : null
  // one row per piece of work: its latest run, with how many it had (the others are listed where it opens)
  const rows = byWork(q.data).filter((w) => w.runs.some((p) => pastMatches(p, words)))
  if (!rows.length) return null
  return (
    <section aria-label="Earlier">
      <SectionLabel count={rows.length}>Earlier</SectionLabel>
      {rows.map(({ latest: p, runs, costUsd }) => (
        <ListRow
          key={p.key}
          lead={<span aria-hidden className={`size-2 rounded-full ${TONE[p.ended]}`} />}
          {...{
            title: (
              <>
                <span className="mr-2 font-mono text-meta font-normal text-fg-3">{p.ref}</span>
                <Coded
                  text={p.title || (p.kind === 'pr' ? 'A pull request no longer listed' : 'A ticket no longer listed')}
                />
              </>
            ),
          }}
          label={plainWords(`${p.ref} ${p.title}`)}
          hint={p.kind === 'guide' ? pastHint(p) : undefined}
          slots={[
            // how it ended, in a column of its own: said whole on every row, whatever the title's length
            ...(p.kind === 'guide'
              ? []
              : [
                  {
                    w: 144,
                    node: (
                      <span className="ag-where">
                        {ENDED[p.ended]}
                        {runs.length > 1 && ` · ${runs.length} runs`}
                      </span>
                    ),
                    align: 'start' as const,
                    key: 'ended',
                  },
                ]),
            {
              w: 96,
              node: <span className="ag-where">{p.kind === 'guide' ? p.repo : p.what}</span>,
              align: 'start',
              key: 'what',
            },
            { w: 64, node: elapsed(p.at, now), key: 'when' },
            ...(basic ? [] : [{ w: 56, node: costUsd != null ? `$${costUsd.toFixed(2)}` : '', key: 'cost' }]),
          ]}
          current={runs.some((r) => r.key === current)}
          onClick={() => onPick(p)}
          actions={
            p.kind === 'guide' && p.tour ? (
              <IconButton
                size="sm"
                icon={Play}
                label="Walk its tour again"
                onClick={() => onReplay(p.repo ?? '', p.title, p.id)}
              />
            ) : (
              <span aria-hidden className="size-6" />
            )
          }
        />
      ))}
    </section>
  )
}
