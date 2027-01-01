// A source's skills as one set (server/skillSet.ts): what the set shows by rule, the structure a model proposes from
// it, and the button that starts a proposal as a change across skills. Opened by the source's row in the list, as a
// stack's row opens its stack. Nothing is changed from here: a proposal becomes a change, drafted and reviewed there.
import { useState } from 'react'
import { Archive, GitMerge, Link2, PenLine, Split, type LucideIcon } from 'lucide-react'
import { ListRow, SectionLabel } from '../../next/kit/Row.tsx'
import { Button, Why } from '../../design/Button.tsx'
import { Chip } from '../../design/Chip.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Cluster } from '../../design/layout/Cluster.tsx'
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

const STATUS: Record<string, { word: string; tone: 'run' | 'wait' | 'ok' | 'fail' | 'idle' }> = {
  drafting: { word: 'Drafting', tone: 'run' },
  ready: { word: 'Review it', tone: 'wait' },
  committed: { word: 'Landed', tone: 'ok' },
  failed: { word: 'Failed', tone: 'fail' },
}

/** One move: a row that says it and does it; pressed, it opens to why, what could get worse, and its skills. */
function Move({
  p,
  place,
  open,
  onOpen,
  onChange,
  onPick,
}: {
  p: Proposal
  place: string
  open: boolean
  onOpen: () => void
  onChange: (c: { id: string }) => void
  onPick: (n: string) => void
}) {
  const draft = useAct(() =>
    api('/skills/set/draft', { key: place, id: p.id }).then((r: { error?: string }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/sets')
      refresh('/skills/changes')
    }),
  )
  const K = KIND[p.kind]
  const st = p.change ? (STATUS[p.changeStatus ?? ''] ?? { word: 'Open', tone: 'idle' as const }) : undefined
  return (
    <div>
      <ListRow
        lead={<K.icon className="size-3.5 text-fg-3" aria-hidden />}
        title={p.title}
        hint={
          <span className="text-fg-3">
            {K.word} · {p.skills.length > 3 ? `${p.skills.length} skills` : p.skills.join(', ')}
          </span>
        }
        current={open}
        onClick={onOpen}
        shown
        actions={
          st ? (
            <Button variant="ghost" size="sm" onClick={() => onChange({ id: p.change! })}>
              <Dot tone={st.tone} live={st.tone === 'run'} /> {st.word}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              act={draft}
              busyText="Starting"
              tip="An agent drafts it across the skills. You review every edit before anything lands"
            >
              Draft
            </Button>
          )
        }
      />
      {open && (
        <Stack gap={2} className="px-pane-pad pb-3 text-small">
          <p className="max-w-col-w text-fg-2">{p.why}</p>
          {p.risk && (
            <p className="max-w-col-w text-fg-3">
              <span className="text-fg-2">Could get worse.</span> {p.risk}
            </p>
          )}
          <Names names={p.skills} onPick={onPick} />
          <p className="text-fg-3">
            {p.by === 'rule' ? 'Found by rule, from what the runs loaded' : 'Proposed by the model'}
          </p>
          <Why>{draft.error}</Why>
        </Stack>
      )}
    </div>
  )
}

/** What the page's head offers for this set: Review the set until it is read, then Draft all while moves are left. */
export function SetPrimary({ set }: { set?: SetOf }) {
  const review = useSetReview(set?.place)
  const todo = set?.review?.proposals.filter((p) => !p.change) ?? []
  if (!set?.owned) return null
  if (!set.review)
    return (
      <Button variant="primary" size="sm" act={review} busy={set.reviewing || review.pending} busyText="Reviewing">
        Review the set
      </Button>
    )
  if (!todo.length) return null
  return (
    <Confirm
      variant="primary"
      size="sm"
      confirm={`Start ${todo.length} draft${todo.length === 1 ? '' : 's'}?`}
      detail="An agent drafts each one. Nothing lands until you review it"
      run={() =>
        api('/skills/set/draft-all', { key: set.place }).then((r: { error?: string }) => {
          if (r?.error) throw new Error(r.error)
          refresh('/skills/sets')
          refresh('/skills/changes')
        })
      }
    >
      Draft all {todo.length}
    </Confirm>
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
  const [open, setOpen] = useState<string>()
  const review = useSetReview(set?.place)
  const r = set?.review
  const going = !!set?.reviewing || review.pending
  if (set && !set.owned)
    return (
      <Empty
        icon={GitMerge}
        title="Someone else’s skills"
        hint="They are used as they are, never analysed. To change one, open it and fork it into yours."
      />
    )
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
  const todo = r.proposals.filter((p) => !p.change),
    started = r.proposals.filter((p) => p.change)
  const rows = (list: Proposal[]) =>
    list.map((p) => (
      <Move
        key={p.id}
        p={p}
        place={r.place}
        open={open === p.id}
        onOpen={() => setOpen(open === p.id ? undefined : p.id)}
        onChange={onChange}
        onPick={onPick}
      />
    ))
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
      {!r.proposals.length && (
        <Empty
          quiet
          title="Nothing to change"
          hint="Nothing repeats, collides or goes unused: the set fits as it is."
        />
      )}
      {todo.length > 0 && (
        <section className="card sk-list">
          <SectionLabel count={todo.length}>To do</SectionLabel>
          {rows(todo)}
        </section>
      )}
      {started.length > 0 && (
        <section className="card sk-list">
          <SectionLabel count={started.length}>Started</SectionLabel>
          {rows(started)}
        </section>
      )}
    </Stack>
  )
}
