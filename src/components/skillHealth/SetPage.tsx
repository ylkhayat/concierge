// A source's skills as one set (server/skillSet.ts): what the set shows by rule, the structure a model proposes from
// it, and the button that starts a proposal as a change across skills. Opened by the source's row in the list, as a
// stack's row opens its stack. Nothing is changed from here: a proposal becomes a change, drafted and reviewed there.
import { useState } from 'react'
import { Archive, GitMerge, Link2, PenLine, Split, type LucideIcon } from 'lucide-react'
import { ListRow, SectionLabel } from '../../next/kit/Row.tsx'
import { Button, Why } from '../../design/Button.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { useAct } from '../../act.ts'
import { api, ago } from '../../lib.ts'
import { refresh } from '../../query.ts'
import type { SetsView } from '../../../server/skillSetRun.ts'
import type { SetKind } from '../../../server/skillSet.ts'

export type SetOf = SetsView[number]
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

export function SetBody({ set, onChange }: { set?: SetOf; onChange: (c: { id: string }) => void }) {
  const [open, setOpen] = useState<string>()
  const review = useSetReview(set?.place)
  const draft = useAct((id: string) =>
    api('/skills/set/draft', { key: set?.place, id }).then((r: { error?: string; result?: { id: string } }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/sets')
      refresh('/skills/changes')
      if (r.result) onChange(r.result)
    }),
  )
  const r = set?.review
  const going = !!set?.reviewing || review.pending
  return (
    <Stack gap={4}>
      {r ? (
        <Stack gap={1}>
          <p className="max-w-col-w text-body text-fg-1">{r.verdict || 'The set was read.'}</p>
          <p className="nums text-small text-fg-3">
            {r.skills} skills read {ago(r.at)} · ${r.costUsd.toFixed(2)}
            {r.stale ? ' · the skills changed since: review again' : ''}
          </p>
        </Stack>
      ) : (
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
      )}
      <Why>{review.error ?? draft.error ?? set?.error}</Why>
      {r && (
        <section className="card sk-list">
          <SectionLabel count={r.proposals.length}>Proposed structure</SectionLabel>
          <Slot
            state={r.proposals.length ? 'ready' : 'empty'}
            empty={<Empty quiet title="No change to the structure proposed" />}
          >
            {r.proposals.map((p) => {
              const K = KIND[p.kind]
              return (
                <div key={p.id}>
                  <ListRow
                    lead={<K.icon className="size-3.5 text-fg-3" aria-hidden />}
                    title={p.title}
                    hint={
                      <span className="text-fg-3">
                        {K.word} · {p.skills.join(', ')}
                      </span>
                    }
                    current={open === p.id}
                    onClick={() => setOpen(open === p.id ? undefined : p.id)}
                  />
                  {open === p.id && (
                    <Stack gap={2} className="px-pane-pad pb-3 text-small">
                      <p className="max-w-col-w text-fg-2">{p.why}</p>
                      {p.evidence.length > 0 && (
                        <ul className="max-w-col-w text-fg-3">
                          {p.evidence.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      )}
                      {p.risk && <p className="max-w-col-w text-fg-3">Could get worse: {p.risk}</p>}
                      <div>
                        {p.change ? (
                          <Button variant="outline" size="sm" onClick={() => onChange({ id: p.change! })}>
                            Open the change
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            act={draft}
                            onClick={() => void draft.run(p.id)}
                            busyText="Starting"
                            tip="An agent drafts it across the skills; you review every edit before anything lands"
                          >
                            Draft this change
                          </Button>
                        )}
                      </div>
                    </Stack>
                  )}
                </div>
              )
            })}
          </Slot>
        </section>
      )}
      {r && r.facts.length > 0 && (
        <section className="card sk-list">
          <SectionLabel count={r.facts.length}>What the set shows</SectionLabel>
          <ul className="px-pane-pad pb-3 text-small text-fg-2">
            {r.facts.map((f) => (
              <li key={f} className="max-w-col-w py-0.5">
                {f}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Stack>
  )
}
