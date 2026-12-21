// Pull requests: to review and yours, a segmented control between the two (each with what waits on you), then the
// groups: the agent asks you, waiting on you, at work, the rest, done (folded). A row swipes left for Stop, Merge,
// Explain or GitHub.
import { CircleEllipsis, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { short } from '../time.ts'
import { useSettled } from '../settle.ts'
import type { PrView } from '../lib.ts'
import { waiting } from '../components/PrList.tsx'
import { statusMeta } from '../components/StatusBadge.tsx'
import { Empty } from '../design/Empty.tsx'
import { Badge, Cell, Group, NavIcon, Screen, Segmented, SkeletonGroup } from './kit.tsx'
import { busyPr, keep, kept, repoOf, usePrActs, waitsOnYou, type Toast } from './parts.tsx'
import { on } from './TicketsTab.tsx'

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
  const m = statusMeta(p.status, p.mine)
  const acts = usePrActs(p, toast)
  const stack = p.stack ? ` · ${p.stack.findIndex((s) => s.number === p.number) + 1}/${p.stack.length}` : ''
  return (
    <Cell
      dot={busyPr(p) ? `${m.dot} animate-pulse` : m.dot}
      text={p.title}
      sub={`${repoOf(p)}#${p.number}${stack} · ${m.label}`}
      trail={
        <>
          {p.explain?.state === 'done' && <Sparkles className="text-accent" aria-label="explained" />}
          <span className="ios-num">{short(p.updatedAt, now)}</span>
        </>
      }
      onClick={() => onOpen(p.id)}
      acts={acts}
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
  const asks0 = list.filter((p) => !busyPr(p) && p.flow.state === 'asks')
  const needs0 = list.filter((p) => !busyPr(p) && !asks0.includes(p) && waiting(p))
  const work0 = list.filter(busyPr)
  const done0 = list.filter(
    (p) => !asks0.includes(p) && !needs0.includes(p) && !work0.includes(p) && ['reviewed', 'clear'].includes(p.status),
  )
  const rest0 = list.filter((p) => ![...asks0, ...needs0, ...work0, ...done0].includes(p))
  // as on the desktop list (settle.ts): rows keep their group while updates still come in, then move once, so the
  // list under your thumb doesn't reshuffle on every patch
  const [asks, needs, work, done, rest] = useSettled(
    [asks0, needs0, work0, done0, rest0].map((ps, i) => ({ t: String(i), units: ps.map((x) => [x]) })),
    (x: PrView) => x.id,
    (x) => x.t,
    side,
  ).map((x) => x.units.flat())
  const waits = open.filter(waitsOnYou).length
  const row = (p: PrView) => <PrRow key={p.id} p={p} now={now} toast={toast} onOpen={onOpen} />
  const count = (m: boolean) => open.filter((p) => !!p.mine === m)
  return (
    <Screen
      name="Pull requests"
      top={top}
      sub={
        prs
          ? `${waits ? `${waits} waiting on you` : open.length ? 'Nothing waiting on you' : '0 open'}${on(machine)}`
          : ' '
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
                {/* what waits on you on each side, so the other side's never hides */}
                <Badge n={count(v === 'mine').filter(waitsOnYou).length} />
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
          <Group head="The agent asks you" n={asks.length} folded={false}>
            {asks.map(row)}
          </Group>
          <Group head="Waiting on you" n={needs.length} folded={false}>
            {needs.map(row)}
          </Group>
          <Group head="Agents at work" n={work.length} folded={false}>
            {work.map(row)}
          </Group>
          <Group head={mine ? 'Waiting on others' : 'Not started'} n={rest.length} folded={false}>
            {rest.map(row)}
          </Group>
          <Group head="Done" n={done.length} folded>
            {done.map(row)}
          </Group>
        </>
      )}
    </Screen>
  )
}
