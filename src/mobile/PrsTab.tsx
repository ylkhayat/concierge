// Pull requests: to review and yours, a segmented control between the two (each with what waits on you), then the
// headings of the desktop's list, what is all clear folded. A row swipes left for Stop, Merge,
// Explain or GitHub.
import { CircleEllipsis, Layers, Sparkles } from 'lucide-react'
import { Fragment, useState } from 'react'
import { short } from '../time.ts'
import { useSettled } from '../settle.ts'
import type { PrView } from '../lib.ts'
import { headingOf, headings } from '../components/PrList.tsx'
import { Count } from '../design/Count.tsx'
import { useSignal } from '../signals.ts'
import { orderOf, stateOfPr } from '../../shared/workState.ts'
import { Empty } from '../design/Empty.tsx'
import { Badge, Cell, Group, NavIcon, Screen, Segmented, SkeletonGroup } from './kit.tsx'
import { StackPublish } from '../next/work/RowAct.tsx'
import { PublishButton } from '../design/PublishButton.tsx'
import { usePublishPr } from '../publishing.ts'
import { keep, kept, repoOf, usePrActs, type Toast } from './parts.tsx'
import { on } from './TicketsTab.tsx'

const inStack = (p: PrView) => (p.stack?.length ?? 0) > 1
const stackOf = (p: PrView) => (inStack(p) ? `${p.repo}#${p.stack![0].number}` : p.id)
/** Ready rows by what they are published with, a stack's together, in the order the list has them. */
function together(rows: PrView[]): PrView[][] {
  const by = new Map<string, PrView[]>()
  for (const p of rows) by.set(stackOf(p), [...(by.get(stackOf(p)) ?? []), p])
  return [...by.values()]
}

/** A stack's line over its ready rows: what its one Publish sends, and that button. Its rows say only what they hold. */
function StackLine({ of, prs, onOpen }: { of: PrView[]; prs: PrView[]; onOpen: (id: string) => void }) {
  const p = of[0]
  return (
    <Cell
      icon={Layers}
      text={`Stack of ${p.stack!.length}`}
      sub={`${repoOf(p)} · ${of.length} ready`}
      onClick={() => onOpen(p.id)}
      act={<StackPublish pr={p} prs={prs} ready size="md" />}
    />
  )
}

export function PrRow({
  p,
  now,
  toast,
  onOpen,
}: {
  p: PrView
  now: number
  toast: Toast
  onOpen: (id: string) => void
}) {
  const acts = usePrActs(p, toast),
    pub = usePublishPr(p, [p])
  const stack = p.stack ? ` · ${p.stack.findIndex((s) => s.number === p.number) + 1}/${p.stack.length}` : ''
  return (
    <Cell
      at={stateOfPr(p)}
      text={p.title}
      sub={`${repoOf(p)}#${p.number}${stack}`}
      trail={
        <>
          {p.explain?.state === 'done' && <Sparkles className="text-accent" aria-label="explained" />}
          <span className="ios-num">{short(p.updatedAt, now)}</span>
        </>
      }
      onClick={() => onOpen(p.id)}
      acts={acts}
      act={
        !p.closed && !inStack(p) && pub.on ? <PublishButton pub={pub} words="float" of={`#${p.number}`} /> : undefined
      }
    />
  )
}

export function PrsTab({
  prs,
  now,
  toast,
  onOpen,
  onMenu,
  onRefresh,
  machine,
  top,
}: {
  prs?: PrView[]
  now: number
  toast: Toast
  onOpen: (id: string) => void
  onMenu: () => void
  onRefresh: () => Promise<unknown>
  machine?: string
  top: number
}) {
  const [side, setSideState] = useState<'review' | 'mine'>(() => kept('m-side', 'review'))
  const setSide = (v: 'review' | 'mine') => {
    setSideState(v)
    keep('m-side', v)
  }
  const open = (prs ?? []).filter((p) => !p.closed)
  const mine = side === 'mine'
  const list = open.filter((p) => !!p.mine === mine)
  const press = (p: PrView) => orderOf(stateOfPr(p).state)
  // as on the desktop list (settle.ts): rows keep their group while updates still come in, then move once, so the
  // list under your thumb doesn't reshuffle on every patch
  const groups = useSettled(
    headings.map((t) => ({
      t,
      units: list
        .filter((p) => headingOf(p) === t)
        .sort((a, b) => press(a) - press(b))
        .map((x) => [x]),
    })),
    (x: PrView) => x.id,
    (x) => x.t,
    side,
  ).map((x) => ({ t: x.t, rows: x.units.flat() }))
  const waits = useSignal('waiting-on-you', { list: 'pr' })
  const row = (p: PrView) => <PrRow key={p.id} p={p} now={now} toast={toast} onOpen={onOpen} />
  const count = (m: boolean) => open.filter((p) => !!p.mine === m)
  return (
    <Screen
      name="Pull requests"
      top={top}
      sub={
        prs ? (
          <>
            {waits ? (
              <Count name="waiting-on-you" scope={{ list: 'pr' }} words />
            ) : open.length ? (
              'Nothing needs you'
            ) : (
              '0 open'
            )}
            {on(machine)}
          </>
        ) : (
          ' '
        )
      }
      trailing={<NavIcon icon={CircleEllipsis} label="More" onClick={onMenu} />}
      onRefresh={onRefresh}
    >
      <div className="px-4 pt-3">
        <Segmented
          value={side}
          onChange={setSide}
          options={(['review', 'mine'] as const).map((v) => ({
            id: v,
            label: (
              <>
                {v === 'review' ? 'To review' : 'Mine'}
                {prs && <span className="ios-num opacity-50">{count(v === 'mine').length}</span>}
                {/* what needs you on each side, so the other side's never hides */}
                <Badge name="waiting-on-you" scope={{ list: v }} />
              </>
            ),
          }))}
        />
      </div>
      {!prs ? (
        <>
          <SkeletonGroup rows={2} />
          <SkeletonGroup rows={4} />
        </>
      ) : !list.length ? (
        <Empty
          className="py-16"
          title={mine ? 'None of your pull requests is open' : 'No pull requests to review'}
          hint={
            mine
              ? 'Pull requests you open on GitHub show up here.'
              : 'Pull requests GitHub asks you to review show up here.'
          }
        />
      ) : (
        <>
          {groups.map((g) => (
            <Group key={g.t} head={g.t} n={g.rows.length} folded={g.t === 'All clear'}>
              {mine && g.t === 'Ready to publish'
                ? together(g.rows).map((of) =>
                    inStack(of[0]) ? (
                      <Fragment key={stackOf(of[0])}>
                        <StackLine of={of} prs={prs} onOpen={onOpen} />
                        {of.map(row)}
                      </Fragment>
                    ) : (
                      row(of[0])
                    ),
                  )
                : g.rows.map(row)}
            </Group>
          ))}
        </>
      )}
    </Screen>
  )
}
