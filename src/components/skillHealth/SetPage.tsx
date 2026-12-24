// A source's skills as one set (server/skillSet.ts): what the set shows by rule, the structure a model proposes from
// it, and the button that starts a proposal as a change across skills. Opened by the source's row in the list, as a
// stack's row opens its stack. Nothing is changed from here: a proposal becomes a change, drafted and reviewed there.
import type { ReactNode } from 'react'
import { Archive, GitMerge, Link2, PenLine, Split, type LucideIcon } from 'lucide-react'
import { SectionLabel } from '../../next/kit/Row.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Button, Why } from '../../design/Button.tsx'
import { Chip } from '../../design/Chip.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Cluster } from '../../design/layout/Cluster.tsx'
import { Grid } from '../../design/layout/Grid.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { useAct } from '../../act.ts'
import { api, ago } from '../../lib.ts'
import { refresh } from '../../query.ts'
import type { SetsView } from '../../../server/skillSetRun.ts'
import type { SetKind } from '../../../server/skillSet.ts'

export type SetOf = SetsView[number]
type Proposal = NonNullable<SetOf['review']>['proposals'][number]
const KIND: Record<SetKind, { icon: LucideIcon; word: string }> = {
  merge: { icon: GitMerge, word: 'Merge' },
  split: { icon: Split, word: 'Split' },
  share: { icon: Link2, word: 'Share' },
  retire: { icon: Archive, word: 'Retire' },
  rename: { icon: PenLine, word: 'Rename' },
}

/** The review's action, for the page's head: reads every skill of the source together (about a dollar). */
export function useSetReview(place?: string) {
  return useAct(() =>
    api('/skills/set/review', { key: place }).then((r: { error?: string }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/sets')
    }),
  )
}

/** Skills as names to open, on one wrapping line. */
function Names({ names, onPick }: { names: string[]; onPick: (n: string) => void }) {
  return (
    <Cluster gap={1}>
      {names.map((n) => (
        <Chip key={n} tip={`Open ${n}`} onClick={() => onPick(n)}>
          {n}
        </Chip>
      ))}
    </Cluster>
  )
}

/** One kind of fact: what it is, how many, and its rows (two skills and the number that ties them). */
function Fact({ label, hint, children, n }: { label: string; hint: string; n: number; children: ReactNode }) {
  if (!n) return null
  return (
    <Stack gap={1} className="px-pane-pad pb-3">
      <p className="text-small text-fg-1">
        {label} <span className="text-fg-3">· {hint}</span>
      </p>
      {children}
    </Stack>
  )
}
function Pair({ a, b, say, onPick }: { a: string; b: string; say: string; onPick: (n: string) => void }) {
  return (
    <Cluster gap={2} wrap={false} className="text-small">
      <Names names={[a, b]} onPick={onPick} />
      <span className="nums text-fg-3">{say}</span>
    </Cluster>
  )
}

function ProposalCard({
  p,
  place,
  onChange,
  onPick,
}: {
  p: Proposal
  place: string
  onChange: (c: { id: string }) => void
  onPick: (n: string) => void
}) {
  const draft = useAct(() =>
    api('/skills/set/draft', { key: place, id: p.id }).then((r: { error?: string; result?: { id: string } }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/sets')
      refresh('/skills/changes')
      if (r.result) onChange(r.result)
    }),
  )
  const K = KIND[p.kind]
  return (
    <Stack as="article" gap={2} className="px-pane-pad py-3 text-small">
      <Cluster gap={2} wrap={false}>
        <Badge icon={K.icon}>{K.word}</Badge>
        <h3 className="min-w-0 truncate text-body text-fg-1">{p.title}</h3>
      </Cluster>
      <Names names={p.skills} onPick={onPick} />
      <p className="max-w-col-w text-fg-2">{p.why}</p>
      {p.risk && (
        <p className="max-w-col-w text-fg-3">
          <span className="text-fg-2">Could get worse.</span> {p.risk}
        </p>
      )}
      <Cluster gap={2}>
        {p.change ? (
          <Button variant="outline" size="sm" onClick={() => onChange({ id: p.change! })}>
            Open the change
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            act={draft}
            busyText="Starting"
            tip="An agent drafts it across the skills; you review every edit before anything lands"
          >
            Draft this change
          </Button>
        )}
        <Why>{draft.error}</Why>
      </Cluster>
    </Stack>
  )
}

export function SetBody({
  set,
  onChange,
  onPick,
}: {
  set?: SetOf
  onChange: (c: { id: string }) => void
  onPick: (n: string) => void
}) {
  const review = useSetReview(set?.place)
  const r = set?.review
  const going = !!set?.reviewing || review.pending
  if (!r)
    return (
      <Stack gap={2}>
        <Slot
          state={!set ? 'loading' : 'empty'}
          empty={
            <Empty
              icon={GitMerge}
              title={going ? `Reading ${set?.skills ?? 'the'} skills together` : 'Not read as a set yet'}
              hint={
                going
                  ? 'A minute or two. The page fills in when it is done.'
                  : 'Each skill is checked alone. Read together, the set shows what repeats, what always loads together and what nothing uses, and a structure is proposed. About a dollar.'
              }
              action={
                <Button variant="primary" size="sm" act={review} busy={going} busyText="Reviewing">
                  Review the set
                </Button>
              }
            />
          }
        />
        <Why>{review.error ?? set?.error}</Why>
      </Stack>
    )
  const f = r.found
  const pct = (n: number) => `${Math.round(n * 100)}%`
  const facts = f ? f.overlap.length + f.together.length + f.alike.length + (f.unused.length ? 1 : 0) : r.facts.length
  return (
    <Stack gap={4}>
      <Stack gap={1}>
        <p className="max-w-col-w text-body text-fg-1">{r.verdict || 'The set was read.'}</p>
        <p className="nums text-small text-fg-3">
          {r.skills} skills read {ago(r.at)} · ${r.costUsd.toFixed(2)}
          {r.stale ? ' · the skills changed since: review again' : ''}
        </p>
        <Why>{review.error ?? set?.error}</Why>
      </Stack>
      <Grid gap={4} mid={2} align="start">
        <section className="card sk-list">
          <SectionLabel count={r.proposals.length}>Proposed structure</SectionLabel>
          {r.proposals.length ? (
            <div className="divide-y divide-line">
              {r.proposals.map((p) => (
                <ProposalCard key={p.id} p={p} place={r.place} onChange={onChange} onPick={onPick} />
              ))}
            </div>
          ) : (
            <Empty quiet title="No change to the structure proposed" hint="The set fits as it is." />
          )}
        </section>
        <section className="card sk-list">
          <SectionLabel count={facts}>What the set shows</SectionLabel>
          {!facts ? (
            <Empty quiet title="Nothing repeats, collides or goes unused" />
          ) : f ? (
            <>
              <Fact label="Repeats" hint="the same passages in both" n={f.overlap.length}>
                {f.overlap.map((x) => (
                  <Pair key={x.a + x.b} a={x.a} b={x.b} say={`${x.tokens} tokens`} onPick={onPick} />
                ))}
              </Fact>
              <Fact label="Loads together" hint="in the same runs" n={f.together.length}>
                {f.together.map((x) => (
                  <Pair key={x.a + x.b} a={x.a} b={x.b} say={`${x.runs} runs · ${pct(x.share)}`} onPick={onPick} />
                ))}
              </Fact>
              <Fact label="Hard to tell apart" hint="descriptions sharing most of their words" n={f.alike.length}>
                {f.alike.map((x) => (
                  <Pair key={x.a + x.b} a={x.a} b={x.b} say={pct(x.share)} onPick={onPick} />
                ))}
              </Fact>
              <Fact label="Unused" hint="no run in 30 days, and no skill names them" n={f.unused.length}>
                <Names names={f.unused} onPick={onPick} />
              </Fact>
            </>
          ) : (
            <ul className="px-pane-pad pb-3 text-small text-fg-2">
              {r.facts.map((x) => (
                <li key={x} className="max-w-col-w py-0.5">
                  {x}
                </li>
              ))}
            </ul>
          )}
        </section>
      </Grid>
    </Stack>
  )
}
